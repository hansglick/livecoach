"""Textes de lecture (data/texts.json, produit par scripts/export_texts.py) : distribution des items pédagogiques
par texte, tirage d'un texte pour l'exercice de lecture et vue d'un texte (passages surlignés, mots à racine)."""
import json
import os
import random
import re

from .course import ELEM_ITEM, FOCUS_SIDS, ITEMS, LI, SENTENCES
from .db import ROOT
from .exercises import ranges, root_ends

_P = os.path.join(ROOT, "data", "texts.json")
TEXTS = json.load(open(_P, encoding="utf-8")) if os.path.exists(_P) else {}
# titres traduits en français (hebrew-app n'a que le titre hébreu)
_F = os.path.join(ROOT, "data", "text_titles_fr.json")
TITLES_FR = json.load(open(_F, encoding="utf-8")) if os.path.exists(_F) else {}

# dialogues : « Nom : réplique ». Un préfixe d'au plus deux mots suivi de « : » en début de phrase est un nom de
# protagoniste s'il revient au moins deux fois dans le texte (écarte « il m'a répondu : », « avantages : »…) et
# que la traduction commence aussi par « Nom : ». SPEAKER[l][k] = (longueur hébreu, longueur français), deux-points
# compris, ou absent.
_PFX = re.compile(r"^\s*([^:.!?,()\"]{1,25}?)\s*:")


def _speakers(t):
    pre = [_PFX.match(ph["he"]) for ph in t["phrases"]]
    names = [m.group(1) if m and len(m.group(1).split()) <= 2 else None for m in pre]
    seen = {n for n in names if n and names.count(n) >= 2}
    out = {}
    for k, (ph, m, n) in enumerate(zip(t["phrases"], pre, names)):
        f = _PFX.match(ph["fr"])
        if n in seen and f:
            out[k] = (m.end(), f.end())
    return out


SPEAKER = {l: _speakers(t) for l, t in TEXTS.items()}
# textes à trous (« ____ », ex. 0.34 : un exercice rangé parmi les textes de hebrew-app) : jamais proposés en lecture
GAPPED = {l for l, t in TEXTS.items() if any("__" in ph["he"] for ph in t["phrases"])}
TEXT_ORDER = sorted((l for l in TEXTS if l not in GAPPED), key=lambda l: LI[l])
TYPES = ("conjugaison", "declinaison", "concept")
# passage surligné de chaque type : le verbe conjugué, la préposition déclinée, tous les mots du concept
ROLE = {"conjugaison": ("verbe",), "declinaison": ("forme",), "concept": None}
NOVELTY_NEW = 3  # poids d'un texte jamais proposé ; sinon 1 / nombre de fois où il a été proposé


def occurrences(l):
    """Occurrences des items (conjugaison, déclinaison, concept) dans le texte : (phrase, item, [début, fin])."""
    out = []
    for k, ph in enumerate(TEXTS[l]["phrases"]):
        for sid, base in ph["parts"]:
            s = SENTENCES[sid]
            for o in s["occ"]:
                it = ELEM_ITEM.get(o["element"])
                if not it or ITEMS[it]["type"] not in TYPES:
                    continue
                roles = o.get("roles") or {}
                keep = ROLE[ITEMS[it]["type"]]
                refs = [r for name, v in roles.items() if keep is None or name in keep for r in v]
                rs = [[a + base, b + base] for a, b in ranges(s, refs)]
                if rs:
                    out.append((k, it, rs))
    return out


# distribution : nombre d'occurrences de chaque item dans chaque texte (une occurrence = un verbe conjugué, une
# préposition déclinée, un emploi du concept)
COUNTS = {}
for _l in TEXT_ORDER:
    c = {}
    for _k, _it, _rs in occurrences(_l):
        c[_it] = c.get(_it, 0) + 1
    COUNTS[_l] = c


def candidates(ll):
    """Textes que l'élève peut lire : ceux des leçons déjà ouvertes (index <= dernière leçon ajoutée)."""
    return [l for l in TEXT_ORDER if LI[l] <= ll]


def draw(tiers, ll, proposed, rng=random, exclude=()):
    """Tire (item, texte). tiers : listes d'items, de la plus prioritaire à la moins prioritaire. Dans chaque liste,
    les items sont essayés dans un ordre tiré au hasard ; pour le premier item présent dans au moins un texte
    candidat, le texte est tiré avec un poids = nombre d'occurrences de l'item × nouveauté (3 si le texte n'a jamais
    été proposé, sinon 1 / nombre de fois où il l'a été). exclude : textes interdits (déjà lus dans la séance).
    Renvoie None si aucun texte ne contient aucun de ces items."""
    cands = [l for l in candidates(ll) if l not in exclude]
    for tier in tiers:
        items = list(tier)
        rng.shuffle(items)
        for it in items:
            ts = [l for l in cands if COUNTS[l].get(it)]
            if not ts:
                continue
            w = [COUNTS[l][it] * (NOVELTY_NEW if not proposed.get(l) else 1 / proposed[l]) for l in ts]
            return it, rng.choices(ts, weights=w)[0]
    return None


def view(l, practice):
    """Texte à afficher : titre, audio, phrases (hébreu, traduction), passages surlignés des items à réviser
    (practice : items sous 85 % hors veille) et mots dont la racine est référencée (astérisque)."""
    t = TEXTS[l]
    marks = [[] for _ in t["phrases"]]
    for k, it, rs in occurrences(l):
        if it in practice:
            marks[k].extend({"s": a, "e": b, "t": ITEMS[it]["type"], "it": it} for a, b in rs)
    phrases = []
    for k, ph in enumerate(t["phrases"]):
        roots = []
        for sid, base in ph["parts"]:
            roots += [{**r, "s": r["s"] + base, "e": r["e"] + base} for r in root_ends(sid)]
        sh, sf = SPEAKER[l].get(k, (0, 0))  # nom du protagoniste (dialogue), en gras
        phrases.append({"he": ph["he"], "fr": ph["fr"], "marks": marks[k], "roots": roots, "sh": sh, "sf": sf})
    return {"lesson": l, "title": t["title"], "title_fr": TITLES_FR.get(l, ""), "audio": f"/audio/texts/{l}.mp3",
            "phrases": phrases, "chapter": l.split(".")[0]}


def listing(ll, proposed):
    """Textes candidats (leçons ouvertes), dans l'ordre du cours, avec le nombre de fois où chacun a été proposé et
    les items qu'il contient (filtre « À réviser » / « Rappel » des ressources)."""
    return [{"lesson": l, "title": TEXTS[l]["title"], "title_fr": TITLES_FR.get(l, ""), "n": proposed.get(l, 0),
             "items": sorted({it for _, it, _ in occurrences(l)})} for l in candidates(ll)]


def practice(items, ll):
    """Mise en pratique (écran « Items à réviser ») : phrases traduites des leçons ouvertes qui contiennent un de ces
    items, avec les passages de l'item à surligner (mêmes rôles que dans les textes) et les mots à racine."""
    out = {}
    for it in items:
        if it not in ITEMS:
            continue
        keep = ROLE.get(ITEMS[it]["type"])
        for sid in FOCUS_SIDS[it]:
            s = SENTENCES[sid]
            if LI[s["l"]] > ll or not s.get("fr"):
                continue
            refs = [r for o in s["occ"] if ELEM_ITEM.get(o["element"]) == it
                    for name, v in (o.get("roles") or {}).items() if keep is None or name in keep for r in v]
            x = out.setdefault(sid, {"id": sid, "l": s["l"], "he": s["he"], "fr": s["fr"], "marks": [],
                                     "roots": root_ends(sid)})
            x["marks"] = sorted(x["marks"] + ranges(s, refs))
    return list(out.values())
