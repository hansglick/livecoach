"""Textes de lecture : data/texts.json et web/audio/texts/<leçon>.mp3, à partir de hebrew-app.

Un texte par leçon (91 leçons). Chaque phrase du texte garde son texte d'origine (avec le nom de l'interlocuteur, ex.
« איציק: ») et sa traduction ; « parts » relie la phrase aux phrases annotées du cours (data/course.json) :
[identifiant, position du début de la phrase annotée dans la phrase du texte]. Une phrase longue peut avoir été
découpée en plusieurs phrases annotées (« 0.01:1-1 », « 0.01:1-2 »).

Usage : python -m scripts.export_texts"""
import json
import os
import re
import shutil

from app.db import ROOT

HA = "C:/projets/hebrew-app/backend"
T = json.load(open(os.path.join(HA, "data", "item_text.json"), encoding="utf-8"))
P = json.load(open(os.path.join(HA, "data", "item_phrase.json"), encoding="utf-8"))
C = json.load(open(os.path.join(ROOT, "data", "course.json"), encoding="utf-8"))
S, LESSONS = C["sentences"], C["lessons"]
LI = {l: i for i, l in enumerate(LESSONS)}


def main():
    # phrases annotées du cours par (leçon, position dans item_phrase)
    by_pos = {}
    for sid in S:
        l, i = sid.split(":")
        by_pos.setdefault((l, int(i.split("-")[0])), []).append(sid)
    out, missing = {}, 0
    audio = os.path.join(ROOT, "web", "audio", "texts")
    os.makedirs(audio, exist_ok=True)
    for l in sorted(T, key=lambda x: LI[x]):
        t = T[l]
        # position, dans la liste item_phrase de la leçon, de chaque phrase du texte (origine « text », par index)
        pos = {p["index"]: k for k, p in enumerate(P[l]) if p["origin"] == "text"}
        phrases = []
        for ph in t["phrases"]:
            he = ph["hebrew"].strip()
            parts = []
            for sid in by_pos.get((l, pos.get(ph["index"], -1)), []):
                k = he.find(S[sid]["he"])
                if k < 0:
                    missing += 1
                    continue
                parts.append([sid, k])
            phrases.append({"he": he, "fr": ph["french"].strip(), "parts": parts})
        src = os.path.join(HA, t["voicepath"])
        shutil.copyfile(src, os.path.join(audio, f"{l}.mp3"))
        out[l] = {"l": l, "title": t["title"].strip(), "phrases": phrases}
    json.dump(out, open(os.path.join(ROOT, "data", "texts.json"), "w", encoding="utf-8"), ensure_ascii=False,
              indent=0)
    n = sum(len(x["phrases"]) for x in out.values())
    linked = sum(1 for x in out.values() for p in x["phrases"] if p["parts"])
    print(f"{len(out)} textes, {n} phrases, {linked} reliées aux phrases annotées, {missing} parties non retrouvées")


if __name__ == "__main__":
    main()
