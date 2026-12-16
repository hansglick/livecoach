"""Alignement des aides du focus concept sur la phrase française (demande explicite du user, 2026-12-16).

Le focus concept fait traduire une phrase française ; l'aide (verbes conjugués, mots fléchis, cf.
app.exercises.concept_hints) doit s'afficher sous le passage français correspondant. Les données du cours relient
chaque aide aux mots hébreux, pas aux mots français : Sol (gpt-6.1-sol, par lots de BATCH phrases) indique pour chaque
aide le passage de la phrase française qui la traduit, recopié mot pour mot. Le code vérifie que le passage figure
dans la phrase et en garde la position ; sinon l'aide reste sans position (affichée sous la phrase).

Écrit data/hint_align.json : {phrase: {"forme|base": [début, fin] | null}} ; les phrases déjà alignées sont gardées.
La clé OpenAI est lue dans le .env du backend de hebrew-app (jamais affichée).

Usage (depuis prof/) : C:/projets/hebrew-app/backend/.venv/Scripts/python.exe -m scripts.align_hints [--dry] [--max N]
"""
import asyncio
import json
import os
import re
import sys

from dotenv import dotenv_values
from openai import AsyncOpenAI
from pydantic import BaseModel

from app.course import FOCUS_SIDS, ITEMS, SENTENCES
from app.db import ROOT
from app.exercises import concept_hints, hint_key

OUT = os.path.join(ROOT, "data", "hint_align.json")
ENV = "C:/projets/hebrew-app/backend/.env"
MODEL, EFFORT = "gpt-6.1-sol", "low"
PRICE_IN, PRICE_OUT = 2 / 1e6, 10 / 1e6  # $ par jeton (gpt-6.1-sol)
BATCH, PARALLEL = 20, 8

PROMPT = """Tu prépares les aides d'un exercice de traduction (français → hébreu moderne) pour francophones. Pour \
chaque phrase numérotée, on te donne la phrase française et une liste d'aides numérotées : un mot hébreu de la \
traduction (forme de la phrase, parfois suivie de sa forme de base) et son sens. Pour chaque aide, recopie le passage \
de la phrase française qui le traduit, MOT POUR MOT, avec la même casse et les mêmes accents : le plus court passage \
qui correspond (« aimez » pour אוהבים, « au cinéma » seulement si le mot hébreu contient la préposition, sinon \
« cinéma »). Pour un verbe, prends le verbe conjugué (et l'auxiliaire au passé composé : « a mangé »), sans le \
pronom sujet. Les passages de deux aides d'une même phrase ne se chevauchent jamais : un adjectif qui a sa propre \
aide n'entre pas dans le passage du nom (« fruits » pour ופירות quand טובים traduit « bons »). Si aucun \
passage ne correspond (mot sous-entendu en français, traduction trop libre), laisse passage \
vide."""


class Aide(BaseModel):
    numero: int
    passage: str


class Phrase(BaseModel):
    numero: int
    aides: list[Aide]


class Answer(BaseModel):
    phrases: list[Phrase]


def todo(done):
    sids = sorted({sid for i, v in FOCUS_SIDS.items() if ITEMS[i]["type"] == "concept" for sid in v})
    return [(sid, concept_hints(sid)) for sid in sids if sid not in done]


def message(items):
    out = []
    for n, (sid, hs) in enumerate(items, 1):
        out.append(f"{n}. {SENTENCES[sid]['fr']}")
        out += [f"   {k}. {h['f']}" + (f" ({h['b']})" if h["b"] else "") + f" : {h['sens']}"
                for k, h in enumerate(hs, 1)]
    return "\n".join(out)


def locate(fr, passage):
    """Position [début, fin] du passage dans la phrase (mots entiers, casse ignorée), ou None."""
    p = passage.strip(" .,;:!?«»\"'")
    if not p:
        return None
    m = re.search(r"(?<!\w)" + re.escape(p) + r"(?!\w)", fr, re.IGNORECASE)
    return [m.start(), m.end()] if m else None


def spread(fr, spans):
    """Un même mot répété (« a mangé … a mangé ») : chaque aide prend l'occurrence suivante encore libre."""
    used = []
    for k, s in spans.items():
        if s and any(a < s[1] and s[0] < b for a, b in used):
            t = fr[s[0]:s[1]]
            for m in re.finditer(r"(?<!\w)" + re.escape(t) + r"(?!\w)", fr):
                if not any(a < m.end() and m.start() < b for a, b in used):
                    spans[k] = s = [m.start(), m.end()]
                    break
        if s:
            used.append(tuple(s))
    return spans


async def ask(client, limit, usage, items):
    async with limit:
        try:
            r = await client.responses.parse(
                model=MODEL, reasoning={"effort": EFFORT},
                input=[{"role": "system", "content": PROMPT}, {"role": "user", "content": message(items)}],
                text_format=Answer)
        except Exception as e:  # un lot en échec est simplement refait au prochain lancement
            print(f"lot en échec : {type(e).__name__}", flush=True)
            return {}
    usage[0] += r.usage.input_tokens
    usage[1] += r.usage.output_tokens
    res = {}
    by_n = {p.numero: {a.numero: a.passage for a in p.aides} for p in r.output_parsed.phrases}
    for n, (sid, hs) in enumerate(items, 1):
        if n not in by_n:
            continue
        fr = SENTENCES[sid]["fr"]
        res[sid] = spread(fr, {hint_key(h): locate(fr, by_n[n].get(k, "")) for k, h in enumerate(hs, 1)})
    return res


async def main(args):
    done = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else {}
    items = [x for x in todo(done) if x[1]]
    empty = [sid for sid, hs in todo(done) if not hs]
    for sid in empty:
        done[sid] = {}
    if "--max" in args:
        items = items[:int(args[args.index("--max") + 1])]
    batches = [items[i:i + BATCH] for i in range(0, len(items), BATCH)]
    print(f"{len(items)} phrases à aligner ({sum(len(h) for _, h in items)} aides), {len(batches)} appels", flush=True)
    if "--dry" in args:
        print(f"\n===== prompt =====\n{PROMPT}\n\n----- message -----\n{message(batches[0]) if batches else ''}")
        return
    client = AsyncOpenAI(api_key=dotenv_values(ENV).get("OPENAI_API_KEY"))
    limit, usage = asyncio.Semaphore(PARALLEL), [0, 0]
    for res in await asyncio.gather(*(ask(client, limit, usage, b) for b in batches)):
        done.update(res)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(done, f, ensure_ascii=False, indent=0)
    got = [v for sid, _ in items if sid in done for v in done[sid].values()]
    print(f"{sum(1 for sid, _ in items if sid in done)} phrases alignées ; aides placées : "
          f"{sum(v is not None for v in got)} / {len(got)}")
    print(f"{usage[0]} jetons en entrée, {usage[1]} en sortie, {usage[0] * PRICE_IN + usage[1] * PRICE_OUT:.2f} $")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    asyncio.run(main(sys.argv[1:]))
