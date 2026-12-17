"""Mots clés des fiches concept, à mettre en gras dans la fiche (demande explicite du user, 2026-12-17).

Pour chaque fiche concept, Sol (gpt-6.1-sol, par lots de BATCH fiches) lit le titre, la règle, les cas, les schémas et
quelques exemples, et rend les mots hébreux qui portent le concept (sans nikud), tels qu'ils s'écrivent dans les
phrases de la fiche. Les lettres-préfixes (ל de direction, ב, מ…) sont rendues à part : mises en gras partout, elles
feraient ressortir des lettres au milieu de nombreux mots.

Écrit data/concept_keys.json : {fiche: {"mots": [...], "prefixes": [...]}} ; les fiches déjà traitées sont gardées.
La clé OpenAI est lue dans le .env du backend de hebrew-app (jamais affichée).

Usage (depuis prof/) : C:/projets/hebrew-app/backend/.venv/Scripts/python.exe -m scripts.concept_keys [--dry]
"""
import asyncio
import json
import os
import re
import sys

from dotenv import dotenv_values
from openai import AsyncOpenAI
from pydantic import BaseModel

from app.course import ITEMS
from app.db import ROOT

OUT = os.path.join(ROOT, "data", "concept_keys.json")
FICHES = os.path.join(ROOT, "web", "fiches.html")
ENV = "C:/projets/hebrew-app/backend/.env"
MODEL, EFFORT = "gpt-6.1-sol", "low"
PRICE_IN, PRICE_OUT = 2 / 1e6, 10 / 1e6  # $ par jeton (gpt-6.1-sol)
BATCH, PARALLEL = 10, 8

PROMPT = """Tu aides à mettre en valeur les fiches de grammaire d'un cours d'hébreu moderne pour francophones. Chaque \
fiche présente un concept (une construction, une préposition, une expression…). Pour chaque fiche numérotée, donne \
les MOTS CLÉS hébreux qui portent ce concept : ceux qu'un élève doit repérer dans les explications et les exemples \
(par ex. pour « אחרי, אחרי ש et אחר כך » : אחר כך, אחרי, אחרי ש). Règles :
- écris-les sans nikud, exactement comme ils apparaissent dans les phrases de la fiche (orthographe sans voyelles) ;
- une expression de plusieurs mots reste une seule entrée (אחר כך) ;
- garde la forme de base et, si la fiche les présente comme faisant partie du concept, ses variantes (genre, nombre : \
בן, בת, בני, בנות) ; pas de forme conjuguée d'un verbe ordinaire tirée d'un exemple, pas de mot du contexte ;
- une lettre seule qui s'attache au mot suivant (ל, ב, מ, ה, ש, ו, כ) va dans « prefixes », jamais dans « mots » ;
- si le concept ne repose sur aucun mot précis (accord, ordre des mots…), laisse les deux listes vides."""


class Fiche(BaseModel):
    numero: int
    mots: list[str]
    prefixes: list[str]


class Answer(BaseModel):
    fiches: list[Fiche]


strip = lambda s: re.sub(r"[\u0591-\u05C7]", "", s or "")


def versions():
    h = open(FICHES, encoding="utf-8").read()
    data = json.loads(re.search(r'<script id="data" type="application/json">(.*?)</script>', h, re.S).group(1))
    out = {}
    for v in data["versions"]:  # la version fusionnée est celle affichée par l'app
        if v.get("fusion"):
            out.setdefault(v["id"], []).append(v["fiche"])
    return out


def describe(fid, fs):
    lines = [f"titre : {strip(fs[0].get('titre'))}"]
    for f in fs:
        r = f.get("regle") or {}
        if r.get("explication"):
            lines.append(f"règle : {strip(r['explication'])}")
        for c in (r.get("cas") or []) + (r.get("puces") or []):
            lines.append(f"- {strip(c.get('libelle') or c.get('intitule'))} : {strip(c.get('explication'))}")
        keys = [strip(s["he"]) for sc in f.get("schemas", []) for s in sc.get("segments", []) if s.get("cle")]
        if keys:
            lines.append("mots marqués clés dans les schémas : " + ", ".join(dict.fromkeys(keys)))
        exs = [e for e in (f.get("exemples") or [])][:3]
        lines += [f"exemple : {strip(e['he'])} — {e.get('fr', '')}" for e in exs]
    return "\n".join(lines)


def message(batch):
    return "\n\n".join(f"Fiche {n}\n{describe(fid, fs)}" for n, (fid, fs) in enumerate(batch, 1))


async def ask(client, limit, usage, batch):
    async with limit:
        try:
            r = await client.responses.parse(
                model=MODEL, reasoning={"effort": EFFORT},
                input=[{"role": "system", "content": PROMPT}, {"role": "user", "content": message(batch)}],
                text_format=Answer)
        except Exception as e:  # un lot en échec est simplement refait au prochain lancement
            print(f"lot en échec : {type(e).__name__}", flush=True)
            return {}
    usage[0] += r.usage.input_tokens
    usage[1] += r.usage.output_tokens
    by_n = {f.numero: f for f in r.output_parsed.fiches}
    clean = lambda xs: list(dict.fromkeys(strip(x).strip() for x in xs if strip(x).strip()))
    return {fid: {"mots": clean(by_n[n].mots), "prefixes": clean(by_n[n].prefixes)}
            for n, (fid, _) in enumerate(batch, 1) if n in by_n}


async def main(args):
    done = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else {}
    vs = versions()
    fids = list(dict.fromkeys(x["fiche"]["id"] for x in ITEMS.values() if x["type"] == "concept"))
    items = [(fid, vs[fid]) for fid in fids if fid in vs and fid not in done]
    print(f"{len(fids)} fiches concept, {len(items)} à traiter ({[f for f in fids if f not in vs]} sans version)")
    batches = [items[i:i + BATCH] for i in range(0, len(items), BATCH)]
    if "--dry" in args:
        print(f"\n===== prompt =====\n{PROMPT}\n\n----- message -----\n{message(batches[0]) if batches else ''}")
        return
    client = AsyncOpenAI(api_key=dotenv_values(ENV).get("OPENAI_API_KEY"))
    limit, usage = asyncio.Semaphore(PARALLEL), [0, 0]
    for res in await asyncio.gather(*(ask(client, limit, usage, b) for b in batches)):
        done.update(res)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(done, f, ensure_ascii=False, indent=1)
    print(f"{sum(1 for fid, _ in items if fid in done)} fiches traitées")
    print(f"{usage[0]} jetons en entrée, {usage[1]} en sortie, {usage[0] * PRICE_IN + usage[1] * PRICE_OUT:.2f} $")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    asyncio.run(main(sys.argv[1:]))
