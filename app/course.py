"""Données du cours (data/course.json, produit par scripts/export_course.py) et index utiles au prof."""
import json
import os

from .db import ROOT

C = json.load(open(os.path.join(ROOT, "data", "course.json"), encoding="utf-8"))
LESSONS = C["lessons"]
LI = {l: i for i, l in enumerate(LESSONS)}
ITEMS = {x["id"]: x for x in C["items"]}
ITEM_ORDER = [x["id"] for x in C["items"]]
ELEMENTS = C["elements"]
# Fiches concept : mots clés à colorer dans la fiche, un groupe par sens (choix du user, data/concept_senses.json)
_SENSES = os.path.join(ROOT, "data", "concept_senses.json")
SENSES = json.load(open(_SENSES, encoding="utf-8")) if os.path.exists(_SENSES) else {}
SENTENCES = C["sentences"]
CREATION = C["creation"]
VOCAB = C["vocab"]
VOCAB_BY_ID = {v["id"]: v for v in VOCAB}
GRAM = ("concept", "conjugaison", "declinaison", "interrogatif")

# Élément grammatical -> item pédagogique (les 45 mots interrogatifs forment un seul item)
ELEM_ITEM = {el: x["id"] for x in C["items"] for el in x["members"]}

def sentence_items(sid):
    """Items pédagogiques présents dans une phrase, dans l'ordre de la phrase. Sans les mots interrogatifs : dans une
    phrase du cours, leur annotation marque la partie qui répond à la question (« כל בוקר » pour « מתי »), pour le
    focus « poser une question », pas un mot interrogatif employé dans la phrase."""
    out = []
    for o in SENTENCES[sid]["occ"]:
        it = ELEM_ITEM.get(o["element"])
        if it and ITEMS[it]["type"] == "interrogatif":
            continue
        if it and it not in out:
            out.append(it)
    return out


# Phrases utilisables pour un focus / une création sur chaque item
# (mots interrogatifs : aussi par famille = partie de la fiche, FAM_SIDS[p])
FOCUS_SIDS = {i: [] for i in ITEMS}
FAM_SIDS = {}
CREA_SIDS = {i: [] for i in ITEMS}
for sid, s in SENTENCES.items():
    seen = set()
    for o in s["occ"]:
        it = ELEM_ITEM.get(o["element"])
        if not it or it in seen:
            continue
        if ITEMS[it]["type"] == "interrogatif":
            if not (o.get("roles") or {}).get("cible"):
                continue
            fs = FAM_SIDS.setdefault(ELEMENTS[o["element"]]["p"], [])
            if not fs or fs[-1] != sid:
                fs.append(sid)
        seen.add(it)
        FOCUS_SIDS[it].append(sid)
for sid, c in CREATION.items():
    for it in {ELEM_ITEM.get(g["el"]) for g in c["groups"]} - {None}:
        CREA_SIDS[it].append(sid)


# Leçon d'introduction : une fenêtre de INTRO_WINDOW leçons glisse dans le cours ; sa première position se termine à
# la leçon où l'item apparaît (« lesson_cours »). L'item est introduit à la dernière leçon de la première fenêtre qui
# cumule au moins 7 exercices de l'item (focus et création), sinon 6, puis 5, puis 4. Sous 4 exercices dans toutes les
# fenêtres, l'item garde sa leçon d'apparition et reçoit le tag « special » : ses exercices sont trop rares ou trop
# dispersés, le prof ne le propose qu'une séance sur trois (voir prof.resting).
INTRO_WINDOW = 10
INTRO_THRESHOLDS = (7, 6, 5, 4)


def item_sids(it):
    """Phrases d'exercice (focus et création) d'un item ; mots interrogatifs : celles de toutes les familles."""
    sids = set(FOCUS_SIDS[it]) | set(CREA_SIDS[it])
    if ITEMS[it]["type"] == "interrogatif":
        sids |= {sid for xs in FAM_SIDS.values() for sid in xs}
    return sids


def intro_lesson(it):
    """(indice de la leçon d'introduction, special)."""
    per = [0] * len(LESSONS)
    for sid in item_sids(it):
        per[LI[SENTENCES[sid]["l"]]] += 1
    first = LI[ITEMS[it]["lesson_cours"]]
    win = [sum(per[max(0, li - INTRO_WINDOW + 1):li + 1]) for li in range(len(LESSONS))]
    for k in INTRO_THRESHOLDS:
        li = next((li for li in range(first, len(LESSONS)) if win[li] >= k), None)
        if li is not None:
            return li, False
    return first, True


for x in C["items"]:
    x.setdefault("lesson_cours", x["lesson"])
for x in C["items"]:
    li, x["special"] = intro_lesson(x["id"])
    x["lesson"] = LESSONS[li]
SPECIAL = {x["id"] for x in C["items"] if x["special"]}

# Items nouveaux par leçon (leçon d'introduction ci-dessus)
NEW_ITEMS = [[] for _ in LESSONS]
for x in C["items"]:
    NEW_ITEMS[LI[x["lesson"]]].append(x["id"])
