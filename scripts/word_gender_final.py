"""Fusion des deux passes de scripts/word_gender.py après relecture du user (2026-12-21) → data/word_gender.json.

Base : les champs de gpt-6.3-astra (les deux passes sont d'accord sur 552 mots sur 587) ; FIXES : choix validés par le
user pour les désaccords, les « pas sûr » et les pluriels divergents. Champ « observation » construit par le code :
« uniquement pluriel » ; « féminin : <forme> » si le mot a une forme féminine qui s'écrit autrement que le mot.
Sortie : {mot: {nature, genre, pluriel, only_pluriel, feminin, observation}}.

Usage (depuis prof/) : C:/projets/hebrew-app/backend/.venv/Scripts/python.exe -m scripts.word_gender_final
"""
import json
import os

from app.db import ROOT

NO_PLURAL = {"מוסיקה", "קולנוע", "לחות", "עצמאות", "תיאבון", "שיער", "נהיגה", "קליטה", "דם"}
FIXES = {
    "שלום": {"nature": "nom", "genre": "masculin"},
    "רווק": {"nature": "nom"},
    "כנסת": {"nature": "nom"},
    "מצין": {"nature": "adjectif", "genre": "masculin", "declinaison_feminin": True, "feminin": "מצוינת"},
    "פנים": {"genre": "les deux", "only_pluriel": True},
    "יהודי": {"feminin": "יהודייה"},
    "בלתי אפשרי": {"nature": "adjectif", "genre": "masculin", "declinaison_feminin": True, "feminin": "בלתי אפשרית"},
    "זקוק": {"feminin": "זקוקה"},
    "כלי נגינה": {"nature": "nom", "genre": "masculin"},
    "מר": {"declinaison_feminin": False, "feminin": ""},
    "כולם": {"nature": "pronom", "genre": "masculin", "only_pluriel": True},
    "כדאי": {"nature": "adverbe", "genre": "aucun"},
    "קבלה": {"pluriel": "קבלות"},
    "איטלקי": {"pluriel": "איטלקיים"},
    "עצמאי": {"pluriel": "עצמאיים"},
    "בלונדיני": {"pluriel": "בלונדיניים"},
}


def main() -> None:
    raw = json.load(open(os.path.join(ROOT, "data", "word_gender_astra.json"), encoding="utf-8"))
    out = {}
    for m, a in raw.items():
        a = {**a, **FIXES.get(m, {})}
        if m in NO_PLURAL:
            a["pluriel"] = ""
        fem = a["feminin"] if a["declinaison_feminin"] and a["feminin"] and a["feminin"] != m else ""
        obs = (["uniquement pluriel"] if a["only_pluriel"] else []) + ([f"féminin : {fem}"] if fem else [])
        out[m] = {"nature": a["nature"], "genre": a["genre"], "pluriel": a["pluriel"],
                  "only_pluriel": a["only_pluriel"], "feminin": fem, "observation": ", ".join(obs)}
    json.dump(out, open(os.path.join(ROOT, "data", "word_gender.json"), "w", encoding="utf-8"), ensure_ascii=False,
              indent=1)
    print(len(out), "mots ;", sum(1 for x in out.values() if x["observation"]), "avec observation")


if __name__ == "__main__":
    main()
