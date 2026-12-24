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


# Leçon d'introduction de chaque item (choix du user, 2026-12-24). La leçon de première apparition dans le cours
# (gardée dans « lesson_cours ») n'offre parfois qu'une ou deux phrases d'exercice : l'item ne peut alors pas atteindre
# la maîtrise en une séance, faute d'exercices distincts. On regarde cette leçon et les INTRO_WINDOW suivantes :
# - la première où les phrases de l'item des leçons déjà ouvertes atteignent INTRO_MIN_EX (7 réussites d'affilée
#   font passer M de 0 à 87 %) ;
# - sinon, la leçon de la fenêtre qui a le plus de phrases de l'item (la plus ancienne en cas d'égalité).
INTRO_WINDOW = 10
INTRO_MIN_EX = 7


def item_sids(it):
    """Phrases d'exercice (focus et création) d'un item ; mots interrogatifs : celles de toutes les familles."""
    sids = set(FOCUS_SIDS[it]) | set(CREA_SIDS[it])
    if ITEMS[it]["type"] == "interrogatif":
        sids |= {sid for xs in FAM_SIDS.values() for sid in xs}
    return sids


def intro_lesson(it):
    first = LI[ITEMS[it]["lesson_cours"]]
    per = [0] * len(LESSONS)
    for sid in item_sids(it):
        per[LI[SENTENCES[sid]["l"]]] += 1
    window = range(first, min(len(LESSONS), first + INTRO_WINDOW + 1))
    cum = sum(per[:first])
    for li in window:
        cum += per[li]
        if cum >= INTRO_MIN_EX:
            return li
    return min(window, key=lambda li: (-per[li], li))


for x in C["items"]:
    x.setdefault("lesson_cours", x["lesson"])
for x in C["items"]:
    x["lesson"] = LESSONS[intro_lesson(x["id"])]

# Items nouveaux par leçon (leçon d'introduction ci-dessus)
NEW_ITEMS = [[] for _ in LESSONS]
for x in C["items"]:
    NEW_ITEMS[LI[x["lesson"]]].append(x["id"])
