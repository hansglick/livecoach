"""Exporte les données du cours (hebrew-app) vers data/course.json et la bibliothèque de fiches vers web/fiches.html.

python scripts/export_course.py <hebrew-app/backend/data> <fiches_app.html>

Sources : elements_ch0_4.json, sentence_data_ch0_4.json, fiches_video_ch0_4.json, creation_questions_ch0_4.json
(hebrew-app) ; scripts/sources/ : contraintes des fiches, contraintes retenues par phrase (concepts), verbes en
français.

Items pédagogiques (193) : concepts, moules de conjugaison, déclinaisons (un item par élément) et un seul item
« mots interrogatifs » (ses 9 familles = les 9 parties de la fiche « interrogatif »). Leçon d'un item = sa première
apparition dans une phrase du cours."""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA, FICHES_APP = sys.argv[1], sys.argv[2]


def load(path):
    return json.load(open(path, encoding="utf-8"))


E = load(os.path.join(DATA, "elements_ch0_4.json"))
S = load(os.path.join(DATA, "sentence_data_ch0_4.json"))
FV = load(os.path.join(DATA, "fiches_video_ch0_4.json"))
Q = load(os.path.join(DATA, "creation_questions_ch0_4.json"))
CT = {f: c["contraintes"] for f, c in load(os.path.join(HERE, "sources", "contraintes_fiches.json")).items()}
A = load(os.path.join(HERE, "sources", "attribution_contraintes.json"))
VF = load(os.path.join(HERE, "sources", "verbes_fr.json"))

pos = lambda l: tuple(map(int, l.split(".")))
LESSONS = sorted({s["lesson"] for s in S.values()}, key=pos)
LI = {l: i for i, l in enumerate(LESSONS)}
BINYAN = {"paal": "פעל", "piel": "פיעל", "hifil": "הפעיל", "nifal": "נפעל", "hitpael": "התפעל", "pual": "פועל",
          "houfal": "הופעל", "lihyot": "להיות"}
TENSE = {"present": "présent", "passe": "passé", "futur": "futur", "imperatif": "impératif"}
GRAM = ("concept", "conjugaison", "declinaison", "interrogatif")

# Familles d'interrogatifs : titre de chaque partie de la fiche « interrogatif ».
parts = FV["interrogatif"]["parties"]
FAMILLES = {}
for p in parts:
    m = re.match(r"Les mots interrogatifs \((\d+)/9\) : (.+?) —", p["titre"])
    FAMILLES[int(m.group(1))] = m.group(2).strip()
assert len(FAMILLES) == 9, FAMILLES


def item_of(el):
    """Item pédagogique d'un élément grammatical (None pour le vocabulaire)."""
    e = E.get(el)
    if not e or e["type"] not in GRAM:
        return None
    if e["type"] == "interrogatif":
        return "interrogatif"
    return el


def label(el):
    e = E[el]
    if e["type"] == "conjugaison":
        head = f"{BINYAN.get(e['binyan'], e['binyan'])} · {TENSE[e['temps']]}" if e.get("binyan") else "impératif"
        return head + (f" · {e['moule']}" if e.get("moule") else "")
    if e["type"] == "declinaison":
        return f"{e['base']} ({e['fr']})"
    if e["type"] == "concept":
        return f"{e['concept']} · {e['libelle']}"
    return f"{e['he']} ({e['fr']})"


# Première apparition des items, dans l'ordre des phrases.
first = {}
for sid, s in S.items():
    for o in s["occurrences"]:
        it = item_of(o["element"])
        if it and (it not in first or pos(s["lesson"]) < pos(first[it])):
            first[it] = s["lesson"]

items = {}
for el, e in E.items():
    it = item_of(el)
    if not it or it not in first:
        continue
    if e["type"] == "interrogatif":
        x = items.setdefault(it, {"id": it, "type": "interrogatif", "label": "Mots interrogatifs",
                                  "titre": FV["interrogatif"]["titre"], "fiche": {"id": "interrogatif", "rang": 1},
                                  "members": []})
        x["members"].append(el)
    else:
        fiche = e["fiche"]
        # titre de la fiche vidéo (programme de séance) ; conjugaison : suivi du moule
        titre = FV[fiche]["titre"] + (f" — {e['moule']}" if e["type"] == "conjugaison" and e.get("moule") else "")
        items[it] = {"id": it, "type": e["type"], "label": label(el), "titre": titre,
                     "fiche": {"id": fiche, "rang": 0}, "members": [el]}
TORD = {t: i for i, t in enumerate(GRAM)}
order = sorted(items.values(), key=lambda x: (pos(first[x["id"]]), TORD[x["type"]], x["id"]))
rank = {}
for x in order:
    l = first[x["id"]]
    rank[l] = rank.get(l, 0) + 1
    c, n = l.split(".")
    x["lesson"], x["index"] = l, f"{c}.{int(n)}.{rank[l]}"
assert len(order) == 193, len(order)


# Contraintes de création par phrase (même logique que l'explorateur : constraintsOf, contraintes retenues seulement).
def with_prep(he):
    inf, *rest = he.strip().split()
    p = " ".join(rest)
    if not p or p == "את":
        return inf
    return f"{inf} + {p}{'־' if re.search(r'(^|\s)[בלמכ]$', p) else ''}"


def groups_of(sid, s):
    out, seen, at, vf = [], set(), A.get(sid, {}), VF.get(sid, {})
    for o in s["occurrences"]:
        el = o["element"]
        e = E.get(el, {})
        if el in seen:
            continue
        seen.add(el)
        if e.get("type") == "mot":
            out.append({"el": el, "items": [{"c": f"Utilise le mot « {e['fr']} »", "v": f"Utilise le mot {e['he']}"}]})
            continue
        if e.get("type") == "verbe":
            out.append({"el": el, "items": [{"c": f"Utilise le verbe « {e['fr']} »",
                                              "v": f"Utilise le verbe {with_prep(e['he'])}"}]})
            continue
        lst = CT.get(e.get("fiche"), [])
        if not lst:
            continue
        if e["type"] == "conjugaison":
            verbs = {}
            for x in s["occurrences"]:
                if x["element"] == el and x.get("infinitif"):
                    fr = vf.get(x["infinitif"]) or re.split(r"[,;]", x.get("traduction", ""))[0].strip()
                    verbs[x["infinitif"]] = fr
            prep = {E[x["element"]]["he"].split()[0]: with_prep(E[x["element"]]["he"]) for x in s["occurrences"]
                    if E.get(x["element"], {}).get("type") == "verbe"}
            its = [{"c": f"{c['consigne']} avec le verbe « {fr} »"
                    if c["consigne"].startswith("Utilise le temps") and fr else c["consigne"],
                    "v": f"Utilise le verbe {prep.get(he, he)}"} for c in lst for he, fr in verbs.items()]
            if its:
                out.append({"el": el, "items": its})
            continue
        kept = at.get(el, [])
        its = [{"c": lst[k]["consigne"], "v": lst[k].get("variante")} for k in kept if k < len(lst)]
        if its:
            out.append({"el": el, "items": its})
    return out


def dedup(groups):
    """Contraintes en double dans une phrase : même aide (traduction hébraïque), ex. « inviter à » (verbe) et
    « inviter quelqu'un à quelque chose » (conjugaison). On garde celle dont la consigne française est la plus longue
    (à égalité, celle d'un élément grammatical) ; un groupe vidé disparaît."""
    best = {}
    for gi, g in enumerate(groups):
        for ii, it in enumerate(g["items"]):
            if not it.get("v"):
                continue
            key = (len(it["c"]), not g["el"].startswith(("verbe:", "mot:")))
            if it["v"] not in best or key > best[it["v"]][0]:
                best[it["v"]] = (key, gi, ii)
    keep = {(gi, ii) for _, gi, ii in best.values()}
    out = []
    for gi, g in enumerate(groups):
        its = [it for ii, it in enumerate(g["items"]) if not it.get("v") or (gi, ii) in keep]
        if its:
            out.append({**g, "items": its})
    return out


creation = {}
for ps in Q.values():
    for p in ps:
        s = S.get(p["id"])
        if not s:
            continue
        g = dedup(groups_of(p["id"], {**s, "he": p["he"]}))
        creation[p["id"]] = {"q": p.get("question", ""), "qfr": p.get("traduction", ""), "fr": p["fr"], "groups": g}

KEEP = ("element", "roles", "forme", "infinitif", "traduction", "temps", "pronom", "genre", "indice", "question")
sentences = {sid: {"l": s["lesson"], "he": s["he"], "fr": s["fr"], "tok": s.get("tokens", []),
                   "occ": [{k: o[k] for k in KEEP if k in o} for o in s["occurrences"]]} for sid, s in S.items()}
elements = {el: {"t": e["type"], "label": label(el), "lv": e.get("level", ""),
                 **({"he": e["he"], "fr": e["fr"]} if "he" in e and "fr" in e else {}),
                 **({"p": e["partie"], "fam": FAMILLES[e["partie"]]} if e["type"] == "interrogatif" else {})}
            for el, e in E.items()}
vocab = [{"id": el, "he": with_prep(e["he"]) if e["type"] == "verbe" else e["he"], "fr": e["fr"], "lesson": e["level"]}
         for el, e in E.items() if e["type"] in ("mot", "verbe") and e.get("level") in LI]

has_crea = {item_of(g["el"]) for c in creation.values() for g in c["groups"]} - {None}
for x in order:
    x["creation"] = x["id"] in has_crea

course = {"lessons": LESSONS, "items": order, "elements": elements, "sentences": sentences, "creation": creation,
          "vocab": vocab}
os.makedirs(os.path.join(ROOT, "data"), exist_ok=True)
json.dump(course, open(os.path.join(ROOT, "data", "course.json"), "w", encoding="utf-8"), ensure_ascii=False,
          separators=(",", ":"))

# Bibliothèque de fiches : l'application des fiches, avec ouverture directe d'une fiche (#k=<id>|<rang>) et un mode
# intégré (?embed=1) sans la liste, pour l'aide de la séance et la page Ressources.
html = open(FICHES_APP, encoding="utf-8").read()
HOOK = """
<script>
(() => {
  const embed = new URLSearchParams(location.search).has("embed");
  // intégrée : seule la zone de lecture défile (pas de second ascenseur sur la page de la fiche)
  if (embed) { document.body.classList.add("embed"); document.documentElement.style.overflow = "hidden"; }
  const open = () => {
    const m = location.hash.match(/^#k=([^|]+)\\|(\\d+)$/);
    if (!m) return;
    const id = decodeURIComponent(m[1]), r = +m[2];
    const v = V.find(x => x.fusion && x.id === id && rank(x) === r) || V.find(x => x.id === id && rank(x) === r)
      || V.find(x => x.id === id);
    if (v) select(v.i, false);
  };
  window.addEventListener("hashchange", open);
  open();
})();
</script>
<style>
body.embed .bar, body.embed .list { display: none !important; }
body.embed { overflow: hidden; }
body.embed .main { grid-template-columns: 1fr !important; }
</style>
"""
html = html.rstrip() + "\n" + HOOK
open(os.path.join(ROOT, "web", "fiches.html"), "w", encoding="utf-8").write(html)

print(f"{len(LESSONS)} leçons, {len(order)} items ({sum(x['creation'] for x in order)} avec création), "
      f"{len(sentences)} phrases, {len(creation)} phrases de création, {len(vocab)} mots/verbes")
