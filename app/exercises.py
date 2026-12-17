"""Énoncés des exercices, repris de l'explorateur de phrases (hebrew-app, exercices.js).

Focus (un item ciblé, une phrase) : conjugaison (changer le sujet), déclinaison (changer la personne), question (poser
la question dont la réponse est surlignée), concept (traduire la phrase, avec l'aide des verbes et des mots).
Création (phrases de création) : expression libre guidée (question + contraintes), construction (contraintes),
traduction pure. Une création couvre les items de ses contraintes (toute la phrase pour la traduction)."""
import json
import os
import random

from .course import CREATION, ELEM_ITEM, ELEMENTS, LI, ROOT, SENTENCES, sentence_items

PERS = [
    {"k": "je", "fr": "je", "he": "אני", "p": "je"}, {"k": "tu-m", "fr": "tu (masc.)", "he": "אתה", "p": "tu"},
    {"k": "tu-f", "fr": "tu (fém.)", "he": "את", "p": "tu"}, {"k": "il", "fr": "il", "he": "הוא", "p": "il"},
    {"k": "elle", "fr": "elle", "he": "היא", "p": "elle"}, {"k": "nous", "fr": "nous", "he": "אנחנו", "p": "nous"},
    {"k": "vous-m", "fr": "vous (masc.)", "he": "אתם", "p": "vous"},
    {"k": "vous-f", "fr": "vous (fém.)", "he": "אתן", "p": "vous"},
    {"k": "ils", "fr": "ils", "he": "הם", "p": "ils"}, {"k": "elles", "fr": "elles", "he": "הן", "p": "elles"}]
# genre du pronom (déclinaison : couleur du nouveau pronom) ; je et nous sont neutres en hébreu
GENRE = {"je": "n", "nous": "n", "tu-m": "m", "il": "m", "vous-m": "m", "ils": "m",
         "tu-f": "f", "elle": "f", "vous-f": "f", "elles": "f"}
_ALIGN = os.path.join(ROOT, "data", "hint_align.json")
# alignement des aides du focus concept sur la phrase française : {phrase: {"forme|base": [début, fin] | null}}
HINT_ALIGN = json.load(open(_ALIGN, encoding="utf-8")) if os.path.exists(_ALIGN) else {}
TENSE = {"present": "présent", "passe": "passé", "futur": "futur", "imperatif": "impératif"}


def pers_key(o):
    p = o.get("pronom")
    return f"{p}-{'f' if o.get('genre') == 'féminin' else 'm'}" if p in ("tu", "vous") else p


def refs_of(o):
    return [r for v in (o.get("roles") or {}).values() for r in v]


def tok_set(o):
    return {r if isinstance(r, int) else r[0] for r in refs_of(o)}


def offsets(s):
    off, p = [], 0
    for t in s["tok"]:
        i = s["he"].find(t, p)
        off.append(i)
        if i >= 0:
            p = i + len(t)
    return off


def ranges(s, refs):
    off, out = offsets(s), []
    for r in refs:
        if isinstance(r, int):
            if r < len(off) and off[r] >= 0:
                out.append([off[r], off[r] + len(s["tok"][r])])
        elif r[0] < len(off) and off[r[0]] >= 0:
            out.append([off[r[0]] + r[1], off[r[0]] + r[2]])
    return sorted(out)


def with_prep(he):
    inf, *rest = he.strip().split()
    p = " ".join(rest)
    if not p or p == "את":
        return inf
    return f"{inf} + {p}{'־' if p[-1:] in 'בלמכ' and len(p.split()[-1]) == 1 else ''}"


def etype(el):
    return (ELEMENTS.get(el) or {}).get("t")


def focus(sid, item, rng=random, fam=None):
    s, occ = SENTENCES[sid], SENTENCES[sid]["occ"]
    t = item.split(":")[0]
    base = {"kind": "focus", "sub": t, "sentence": sid}
    if t == "conjugaison":
        groups = {}
        for o in occ:
            if etype(o["element"]) != "conjugaison":
                continue
            subj = (o.get("roles") or {}).get("sujet") or []
            g = json.dumps(subj) if subj else "implicite:" + str(pers_key(o))
            groups.setdefault(g, []).append(o)
        os_ = next(g for g in groups.values() if any(o["element"] == item for o in g))
        o = os_[0]
        subj = (o.get("roles") or {}).get("sujet") or []
        imperative = all(x.get("temps") == "imperatif" for x in os_)
        pool = [p for p in PERS if p["k"] != pers_key(o) and (not imperative or p["p"] in ("tu", "vous"))]
        p = rng.choice(pool)
        verbs = [r for x in os_ for r in (x.get("roles") or {}).get("verbe", [])]
        who = "le sujet surligné" if subj else f"le sujet sous-entendu (« {o.get('pronom')} »)"
        return {**base, "title": "Focus conjugaison", "he": s["he"], "marks": ranges(s, subj or verbs),
                "instruction": f"Remplace {who} par « {p['fr']} » et adapte la phrase.",
                "pron": {"fr": p["fr"], "g": GENRE[p["k"]]},
                "hint": [f"« {p['fr']} » : {p['he']}"], "covered": [item]}
    if t == "declinaison":
        o = rng.choice([o for o in occ if o["element"] == item])
        pool = [p for p in PERS if p["k"] != pers_key(o)]
        p = rng.choice(pool)
        return {**base, "title": f"Focus déclinaison · {ELEMENTS[item]['label']}", "he": s["he"],
                "marks": ranges(s, (o.get("roles") or {}).get("forme", [])),
                "instruction": f"Remplace la forme surlignée par celle de « {p['fr']} ».",
                "pron": {"fr": p["fr"], "g": GENRE[p["k"]]},
                "hint": [f"« {p['fr']} » : {p['he']}"], "covered": [item]}
    if t == "interrogatif":
        qs = [o for o in occ if ELEM_ITEM.get(o["element"]) == item and (o.get("roles") or {}).get("cible")
              and (fam is None or ELEMENTS[o["element"]]["p"] == fam)]
        o = rng.choice(qs)
        base["fiche_rang"] = ELEMENTS[o["element"]]["p"]
        base["famille"] = ELEMENTS[o["element"]]["fam"]
        return {**base, "title": "Focus question", "he": s["he"], "marks": ranges(s, o["roles"]["cible"]),
                "instruction": "Pose la question dont la réponse est le passage surligné.",
                "hint": [f"{o.get('indice', '')} {o.get('forme', '')}".strip()], "covered": [item],
                # réponse possible (après Réussite / Échec) : la question du cours et sa traduction quand elle existe
                "answer": {"he": o.get("question") or "", "fr": o.get("traduction") or ""}}
    # concept : traduire la phrase ; aide = verbes conjugués et mots de vocabulaire hors des concepts de la phrase,
    # chacun placé sous son passage de la phrase française quand l'alignement (data/hint_align.json) le connaît
    al = HINT_ALIGN.get(sid, {})
    fh = [{**h, "span": al.get(hint_key(h))} for h in concept_hints(sid)]
    return {**base, "title": "Focus concept", "he": None, "marks": [], "instruction": TRADUIS,
            "fr": s["fr"], "fhint": fh, "hint": [h["f"] + (f" ({h['b']})" if h["b"] else "") for h in fh],
            "covered": [item]}


TRADUIS = "Traduis la phrase suivante en hébreu :"  # consigne du focus concept et de la traduction pure


def concept_hints(sid):
    """Aide du focus concept : [{f: forme de la phrase (conjuguée, fléchie ou inchangée), b: infinitif ou forme de
    base si elle diffère (sinon None), sens: traduction française (pour l'alignement)}]."""
    occ = SENTENCES[sid]["occ"]
    mine = {tk for o in occ if etype(o["element"]) == "concept" for tk in tok_set(o)}
    out, seen = [], set()
    for x in occ:
        ex = ELEMENTS.get(x["element"]) or {}
        if ex.get("t") not in ("mot", "verbe", "conjugaison") or tok_set(x) & mine:
            continue
        f = (x.get("forme") or "").strip()
        if ex["t"] == "conjugaison":
            b, sens = x.get("infinitif", ""), x.get("traduction", "")
        else:
            b, sens = (with_prep(ex["he"]) if ex["t"] == "verbe" else ex["he"]), ex["fr"]
        if not f:
            f, b = b, None
        elif f == b:
            b = None
        h = {"f": f, "b": b, "sens": sens}
        if hint_key(h) not in seen:
            seen.add(hint_key(h))
            out.append(h)
    return out


def hint_key(h):
    return f"{h['f']}|{h['b'] or ''}"


def lesson_pos(l):
    return LI.get(l, 0)


def creation(sid, item, rng=random):
    s, c = SENTENCES[sid], CREATION[sid]
    sub = rng.choice(["jdr", "cons", "trad"])
    base = {"kind": "creation", "sub": sub, "sentence": sid}
    if sub == "trad":
        return {**base, "title": "Traduction", "he": None, "marks": [], "instruction": TRADUIS,
                "fr": c["fr"], "hint": [], "covered": sentence_items(sid)}
    mine = [g for g in c["groups"] if ELEM_ITEM.get(g["el"]) == item]
    others = [g for g in c["groups"] if ELEM_ITEM.get(g["el"]) != item]
    tg = rng.choice(mine)
    chosen = [(tg, rng.choice(tg["items"]))]
    n = rng.randint(0, 2)
    w = lambda g: 1 / (1 + max(0, lesson_pos(s["l"]) - lesson_pos(ELEMENTS[g["el"]].get("lv") or s["l"])) / 5)
    pool = others[:]
    while len(chosen) < 1 + n and pool:
        tot = sum(w(g) for g in pool)
        r, k = rng.random() * tot, 0
        while k < len(pool) - 1:
            r -= w(pool[k])
            if r <= 0:
                break
            k += 1
        chosen.append((pool[k], rng.choice(pool[k]["items"])))
        pool.pop(k)
    rng.shuffle(chosen)
    covered = []
    for g, _ in chosen:
        it = ELEM_ITEM.get(g["el"])
        if it and it not in covered:
            covered.append(it)
    ctr = [{"c": x["c"], "v": x.get("v")} for _, x in chosen]
    if sub == "jdr":
        return {**base, "title": "Expression libre guidée", "he": c["q"], "qfr": c["qfr"], "marks": [],
                "instruction": "Réponds à la question en utilisant les mots ou concepts suivants :", "constraints": ctr,
                "hint": [], "covered": covered}
    return {**base, "title": "Construction", "he": None, "marks": [],
            "instruction": "Invente une phrase en utilisant les mots ou concepts suivants :", "constraints": ctr,
            "hint": [], "covered": covered}
