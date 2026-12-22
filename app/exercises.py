"""Énoncés des exercices, repris de l'explorateur de phrases (hebrew-app, exercices.js).

Focus (un item ciblé, une phrase) : conjugaison (changer le sujet), déclinaison (changer la personne), question (poser
la question dont la réponse est surlignée), concept (traduire la phrase, avec l'aide des verbes et des mots).
Création (phrases de création) : expression libre guidée (question + contraintes), construction (contraintes),
traduction pure. Une création couvre les items de ses contraintes (toute la phrase pour la traduction)."""
import json
import os
import random

from .course import CREATION, ELEM_ITEM, ELEMENTS, ITEMS, LI, ROOT, SENTENCES, sentence_items

PERS = [
    {"k": "je", "fr": "je", "he": "אני", "p": "je"}, {"k": "tu-m", "fr": "tu (masc.)", "he": "אתה", "p": "tu"},
    {"k": "tu-f", "fr": "tu (fém.)", "he": "את", "p": "tu"}, {"k": "il", "fr": "il", "he": "הוא", "p": "il"},
    {"k": "elle", "fr": "elle", "he": "היא", "p": "elle"}, {"k": "nous", "fr": "nous", "he": "אנחנו", "p": "nous"},
    {"k": "vous-m", "fr": "vous (masc.)", "he": "אתם", "p": "vous"},
    {"k": "vous-f", "fr": "vous (fém.)", "he": "אתן", "p": "vous"},
    {"k": "ils", "fr": "ils", "he": "הם", "p": "ils"}, {"k": "elles", "fr": "elles", "he": "הן", "p": "elles"}]
# genre du pronom (déclinaison : couleur du nouveau pronom) ; je et nous sont neutres en hébreu
GENRE = {"je": "n", "nous": "n", "tu-m": "m", "il": "m", "vous-m": "m", "ils": "m",
         "tu-f": "f", "elle": "f", "vous-f": "f", "elles": "f", "je-m": "m", "je-f": "f", "nous-m": "m", "nous-f": "f"}
# focus conjugaison au présent : je et nous ont un genre en hébreu (אני הולך / אני הולכת), donc proposés avec leur genre
PERS_GENRE = [{"k": "je-m", "fr": "je (masc.)", "he": "אני", "p": "je"},
              {"k": "je-f", "fr": "je (fém.)", "he": "אני", "p": "je"},
              {"k": "nous-m", "fr": "nous (masc.)", "he": "אנחנו", "p": "nous"},
              {"k": "nous-f", "fr": "nous (fém.)", "he": "אנחנו", "p": "nous"}]
# personnes qui partagent la même forme écrite du verbe, par temps (sans voyelles) ; une personne absente = forme propre
SAME_FORM = {
    "present": [{"je-m", "tu-m", "il"}, {"je-f", "tu-f", "elle"}, {"nous-m", "vous-m", "ils"},
                {"nous-f", "vous-f", "elles"}],
    "passe": [{"je-m", "je-f"}, {"tu-m", "tu-f"}, {"nous-m", "nous-f"}, {"ils", "elles"}],
    "futur": [{"je-m", "je-f"}, {"tu-m", "elle"}, {"nous-m", "nous-f"}, {"vous-m", "vous-f"}, {"ils", "elles"}],
    "imperatif": [{"vous-m", "vous-f"}]}


def conj_forms(temps, keys):
    """Classes de forme verbale (au temps donné) des personnes `keys` (je et nous : je-m / je-f, nous-m / nous-f)."""
    out = set()
    for k in keys:
        cls = next((frozenset(g) for g in SAME_FORM.get(temps, []) if k in g), frozenset([k]))
        out.add(cls)
    return out


def origin_keys(o):
    """Personne(s) du sujet d'origine ; un je / nous / tu / vous sans genre marqué vaut pour les deux genres."""
    p, g = o.get("pronom"), o.get("genre")
    if p not in ("je", "tu", "vous", "nous"):
        return {p}
    if g == "féminin":
        return {f"{p}-f"}
    return {f"{p}-m"} if g == "masculin" else {f"{p}-m", f"{p}-f"}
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


# racines référencées (hebrew-app) des mots de vocabulaire et des verbes du cours : data/roots.json (scripts/roots.py)
_ROOTS = os.path.join(ROOT, "data", "roots.json")
ROOTS = json.load(open(_ROOTS, encoding="utf-8")) if os.path.exists(_ROOTS) else {"mot": {}, "verbe": {}}
# nature, genre et observation des mots du vocabulaire rattachés à une racine (scripts/word_gender*.py)
_GENDER = os.path.join(ROOT, "data", "word_gender.json")
GENDER = json.load(open(_GENDER, encoding="utf-8")) if os.path.exists(_GENDER) else {}
GENRE_TXT = {"masculin": "masculin", "féminin": "féminin", "les deux": "masculin et féminin"}


def lemma_info(kind, lemma):
    """Parenthèse affichée après le mot de base dans la fiche racine : « nom, masculin, féminin : … »."""
    if kind != "mot":
        return "verbe"
    g = GENDER.get(lemma)
    if not g:
        return ""
    return ", ".join(x for x in (g["nature"], GENRE_TXT.get(g["genre"], ""), g["observation"]) if x)
ROOT_ROLE = {"mot": "forme", "verbe": "verbe", "conjugaison": "verbe"}


def root_ends(sid):
    """Mots de la phrase dont la racine est référencée, quand ce mot est un mot de vocabulaire ou un verbe référencé
    (forme fléchie comprise : c'est l'annotation qui donne le lemme), triés : [{"s": début, "e": fin (caractères),
    "w": mot de la phrase, "l": lemme, "r": racine, "sens": …, "words": mots exemples}]."""
    s = SENTENCES.get(sid)
    if not s:
        return []
    off, out = offsets(s), {}
    for o in s["occ"]:
        kind, _, name = o["element"].partition(":")
        if kind not in ROOT_ROLE:
            continue
        lemma = o.get("infinitif") if kind == "conjugaison" else name if kind == "mot" else name.split()[0]
        root = ROOTS["mot" if kind == "mot" else "verbe"].get(lemma)
        info = ROOTS.get("racines", {}).get(root)
        if not info:
            continue
        for r in (o.get("roles") or {}).get(ROOT_ROLE[kind], []):
            i = r if isinstance(r, int) else r[0]
            if i < len(off) and off[i] >= 0 and off[i] not in out:
                out[off[i]] = {"s": off[i], "e": off[i] + len(s["tok"][i]), "w": s["tok"][i], "l": lemma, "r": root,
                               "li": lemma_info(kind, lemma),
                               "tr": o.get("traduction") or (ELEMENTS.get(o["element"]) or {}).get("fr", ""), **info}
    return [out[k] for k in sorted(out)]


def word_root(he, fr):
    """Question de vocabulaire : le mot entier, quand c'est un mot de vocabulaire dont la racine est référencée (même
    forme que root_ends, pour l'astérisque et la fiche racine de la réponse)."""
    root = ROOTS["mot"].get(he)
    info = ROOTS.get("racines", {}).get(root)
    if not info:
        return []
    return [{"s": 0, "e": len(he), "w": he, "l": he, "r": root, "li": lemma_info("mot", he), "tr": fr, **info}]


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
        # nouveau sujet : seulement une personne dont la forme écrite du verbe ciblé change (selon son temps)
        tg = next(x for x in os_ if x["element"] == item)
        temps = tg.get("temps")
        cands = [q for q in PERS if q["p"] not in ("je", "nous")] + (
            PERS_GENRE if temps == "present" else [q for q in PERS if q["p"] in ("je", "nous")])
        before = conj_forms(temps, origin_keys(tg))
        key = lambda q: {q["k"] + "-m"} if q["k"] in ("je", "nous") else {q["k"]}
        pool = [q for q in cands if (not imperative or q["p"] in ("tu", "vous"))
                and not conj_forms(temps, key(q)) & before]
        pool = pool or [q for q in PERS if q["k"] != pers_key(o)]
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
    # au moins 3 contraintes quand c'est possible ; s'il en existe plus, nombre tiré au hasard entre 3 et le maximum
    # (au plus 6)
    most = 1 + len(others)
    n = (most if most <= 3 else rng.randint(3, min(6, most))) - 1  # plafond : 6 contraintes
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
    # pas d'aide sous la contrainte de l'item pratiqué (elle en donnerait la réponse) ;
    # les items annexes gardent la leur.
    # Exception : une conjugaison pratiquée garde son aide, qui n'est que l'infinitif (la forme reste à trouver).
    # t : type de la contrainte, pour la couleur de sa tuile (type de l'item pédagogique, sinon vocabulaire)
    ctr = [{"c": x["c"], "v": None if ELEM_ITEM.get(g["el"]) == item and etype(g["el"]) != "conjugaison"
            else x.get("v"), "t": ITEMS[ELEM_ITEM[g["el"]]]["type"] if ELEM_ITEM.get(g["el"]) else "vocabulaire"}
           for g, x in chosen]
    if sub == "jdr":
        return {**base, "title": "Expression libre guidée", "he": c["q"], "qfr": c["qfr"], "marks": [],
                "instruction": "Réponds à la question en utilisant les mots ou concepts suivants :", "constraints": ctr,
                "hint": [], "covered": covered}
    return {**base, "title": "Construction", "he": None, "marks": [],
            "instruction": "Invente une phrase en utilisant les mots ou concepts suivants :", "constraints": ctr,
            "hint": [], "covered": covered}
