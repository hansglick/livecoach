"""Racines (shoresh) des mots de vocabulaire et des verbes référencés, d'après hebrew-app.

Sources : backend/data/item_word.json (mot -> racine), item_verbe.json (infinitif -> racine), item_racine.json (sens
de la racine et mots exemples ; l'image n'est pas reprise). Seuls les mots et les verbes du cours (éléments « mot: »,
« verbe: » et infinitifs des « conjugaison ») sont gardés.
Sortie : data/roots.json = {"mot": {mot: racine}, "verbe": {infinitif: racine},
                            "racines": {racine: {"sens": …, "words": [{"hebrew", "french"}]}}}."""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.environ.get("HEBREW_DATA", "C:/projets/hebrew-app/backend/data")
W = json.load(open(os.path.join(DATA, "item_word.json"), encoding="utf-8"))
V = json.load(open(os.path.join(DATA, "item_verbe.json"), encoding="utf-8"))
R = json.load(open(os.path.join(DATA, "item_racine.json"), encoding="utf-8"))
C = json.load(open(os.path.join(ROOT, "data", "course.json"), encoding="utf-8"))

mots, verbes = {}, {}
for s in C["sentences"].values():
    for o in s["occ"]:
        el = o["element"]
        kind, _, name = el.partition(":")
        if kind == "mot" and name in W:
            mots[name] = W[name]["racine"]
        elif kind in ("verbe", "conjugaison"):
            inf = o.get("infinitif") if kind == "conjugaison" else name.split()[0]
            if inf in V:
                verbes[inf] = V[inf]["racine"]
racines = {r: {"sens": R[r]["sens"], "words": [{"hebrew": w["hebrew"], "french": w["french"]} for w in R[r]["words"]]}
           for r in sorted(set(mots.values()) | set(verbes.values())) if r in R}
out = open(os.path.join(ROOT, "data", "roots.json"), "w", encoding="utf-8")
json.dump({"mot": mots, "verbe": verbes, "racines": racines}, out, ensure_ascii=False, separators=(",", ":"),
          sort_keys=True)
print(f"{len(mots)} mots, {len(verbes)} verbes avec une racine référencée ({len(racines)} racines)")
