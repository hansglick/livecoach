"""Nature, genre, pluriel et féminin des mots du vocabulaire rattachés à une racine (demande du user, 2026-12-21).

La fiche racine affiche le mot de base suivi de « (nature, genre, observation) ». Les données du cours n'ont pas le
genre : deux modèles l'annotent séparément (contrôle croisé), gpt-6.3-astra puis gpt-6.2-sol, raisonnement moyen,
par lots de BATCH mots. Pour chaque mot : forme avec voyelles si connue, traduction du vocabulaire, une phrase
d'exemple du cours. Chaque passe écrit data/word_gender_<passe>.json : {mot: {champs}} ; les mots déjà annotés par
cette passe sont gardés. La comparaison des deux passes (et la relecture) se fait ensuite, hors de ce script.
La clé OpenAI est lue dans le .env du backend de hebrew-app (jamais affichée).

Usage (depuis prof/) :
  C:/projets/hebrew-app/backend/.venv/Scripts/python.exe -m scripts.word_gender astra|sol [--max N] [--dry]
"""
import asyncio
import json
import os
import random
import sys
from typing import Literal

from dotenv import dotenv_values
from openai import AsyncOpenAI
from pydantic import BaseModel

from app.course import SENTENCES
from app.db import ROOT
from app.prof import VOCAB_BY_ID

ENV = "C:/projets/hebrew-app/backend/.env"
WORDS = "C:/projets/hebrew-app/backend/data/item_word.json"
PASSES = {  # passe : (modèle, effort, prix par jeton en entrée, en sortie)
    "astra": ("gpt-6.3-astra", "medium", 8 / 1e6, 40 / 1e6),
    "sol": ("gpt-6.2-sol", "medium", 2 / 1e6, 10 / 1e6),
}
BATCH, PARALLEL = 30, 6

PROMPT = """Tu es un linguiste spécialiste de l'hébreu moderne. Tu annotes le vocabulaire d'un cours d'hébreu pour \
francophones ; tes réponses s'affichent telles quelles devant des élèves : une erreur est grave. Pour chaque mot \
numéroté, on te donne sa forme de base (avec voyelles quand on les a), sa traduction dans le cours et, si possible, \
une phrase du cours où il apparaît (elle indique le sens voulu en cas d'homographe). Pour chaque mot, donne :
- nature : « nom », « adjectif » ou « autre » (pronom, adverbe, préposition, nom propre, groupe de mots, etc.) ; un \
participe employé comme nom ou adjectif prend cette nature ;
- genre : le genre grammatical de la forme de base donnée : « masculin », « féminin », « les deux » (nom qui \
s'emploie aux deux genres, comme סכין) ou « aucun » (nature « autre » sans genre). Un adjectif est donné au masculin \
singulier : « masculin ». Attention aux pièges : le genre ne se déduit pas de la terminaison du singulier ni de \
celle du pluriel (לילה est masculin malgré ־ה et le pluriel לילות ; עיר est féminin sans terminaison ; אב a pour \
pluriel אבות et reste masculin) ;
- pluriel : la forme du pluriel, sans voyelles (pour un adjectif : le masculin pluriel ; pour un nom qui n'existe \
qu'au pluriel : la forme donnée) ; chaîne vide si le mot n'a pas de pluriel en usage ;
- only_pluriel : true si le mot n'existe qu'au pluriel (מים, פנים, חיים…) ;
- declinaison_feminin : true si le mot a une forme féminine distincte qui s'emploie : adjectif (גדול → גדולה), nom \
de personne ou d'animal (תלמיד → תלמידה, כלב → כלבה) ; false pour un nom féminin, pour un nom de chose ou de notion \
sans contrepartie féminine (ספר, שולחן), et pour une nature « autre » ;
- feminin : si declinaison_feminin est true, la forme féminine singulière, sans voyelles ; sinon chaîne vide ;
- remarque : une phrase courte en français seulement si le cas est délicat (genre irrégulier, deux féminins \
possibles, sens qui change le genre…) ; sinon chaîne vide ;
- sur : false si tu as le moindre doute sur l'un des champs ci-dessus.
Écris les formes hébraïques sans voyelles (sans niqqoud). Réponds pour chaque numéro, une seule fois."""


class Word(BaseModel):
    numero: int
    nature: Literal["nom", "adjectif", "autre"]
    genre: Literal["masculin", "féminin", "les deux", "aucun"]
    pluriel: str
    only_pluriel: bool
    declinaison_feminin: bool
    feminin: str
    remarque: str
    sur: bool


class Answer(BaseModel):
    mots: list[Word]


def words() -> list[dict]:
    """Mots rattachés à une racine et présents dans le vocabulaire référencé, dans l'ordre du cours."""
    roots = json.load(open(os.path.join(ROOT, "data", "roots.json"), encoding="utf-8"))["mot"]
    niqqud = json.load(open(WORDS, encoding="utf-8"))
    vocab = {v["he"]: v for v in VOCAB_BY_ID.values() if v["id"].startswith("mot:")}
    example = {}
    for s in SENTENCES.values():
        for o in s.get("occ", []):
            if o["element"].startswith("mot:"):
                example.setdefault(o["element"][4:], s)
    out = []
    for m in roots:
        if m not in vocab:
            continue
        ex = example.get(m)
        out.append({"mot": m, "voyelles": niqqud.get(m, {}).get("original", ""), "fr": vocab[m]["fr"],
                    "lecon": vocab[m]["lesson"], "ex_he": ex["he"] if ex else "", "ex_fr": ex["fr"] if ex else ""})
    return sorted(out, key=lambda w: [int(x) for x in w["lecon"].split(".")])


def message(items: list[dict]) -> str:
    lines = []
    for n, w in enumerate(items, 1):
        lines.append(f"{n}. {w['voyelles'] or w['mot']} — {w['fr']}")
        if w["ex_he"]:
            lines.append(f"   exemple : {w['ex_he']} ({w['ex_fr']})")
    return "\n".join(lines)


async def ask(client, limit, usage, model, effort, items) -> dict:
    async with limit:
        r = await client.responses.parse(model=model, reasoning={"effort": effort}, text_format=Answer,
                                         input=[{"role": "system", "content": PROMPT},
                                                {"role": "user", "content": message(items)}])
    usage[0] += r.usage.input_tokens
    usage[1] += r.usage.output_tokens
    got = {w.numero: w for w in r.output_parsed.mots}
    return {it["mot"]: got[n].model_dump(exclude={"numero"}) for n, it in enumerate(items, 1) if n in got}


async def main() -> None:
    args = sys.argv[1:]
    name = args[0]
    model, effort, p_in, p_out = PASSES[name]
    n_max = int(args[args.index("--max") + 1]) if "--max" in args else None
    out = os.path.join(ROOT, "data", f"word_gender_{name}.json")
    done = json.load(open(out, encoding="utf-8")) if os.path.exists(out) else {}
    todo = [w for w in words()[:n_max] if w["mot"] not in done]
    if name == "sol":  # seconde passe : autre ordre, donc d'autres lots
        random.Random(7).shuffle(todo)
    print(f"{name} ({model}, {effort}) : {len(todo)} mots à annoter, {len(done)} déjà faits")
    if "--dry" in args:
        print(message(todo[:3]))
        return
    client = AsyncOpenAI(api_key=dotenv_values(ENV).get("OPENAI_API_KEY"))
    limit, usage = asyncio.Semaphore(PARALLEL), [0, 0]
    lots = [todo[i:i + BATCH] for i in range(0, len(todo), BATCH)]
    for res in await asyncio.gather(*(ask(client, limit, usage, model, effort, lot) for lot in lots)):
        done.update(res)
    missing = [w["mot"] for w in todo if w["mot"] not in done]
    json.dump(done, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"{len(done)} mots enregistrés ; sans réponse : {missing}")
    print(f"{usage[0]} jetons en entrée, {usage[1]} en sortie, {usage[0] * p_in + usage[1] * p_out:.2f} $")


if __name__ == "__main__":
    asyncio.run(main())
