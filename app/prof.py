"""Stratégie du prof : ouverture des leçons, bacs, tirage des exercices, vocabulaire, devoirs et commentaire.

Hyperparamètres : MAXIP (items sous 85 % au plus) et D (durée d'une séance)."""
import json
import random
import time

from . import exercises
from .course import (CREA_SIDS, FAM_SIDS, FOCUS_SIDS, ITEM_ORDER, ITEMS, LESSONS, LI, NEW_ITEMS, SENTENCES, VOCAB,
                     VOCAB_BY_ID, sentence_items)
from .db import dumps
from .tracking import (S_INITIAL, M_INITIAL, SEUIL_MAITRISE, SEUIL_SATISFAISANT, bin_of, recall, update)

MAXIP = 6
D_SECONDS = 30 * 60
W_INSUFFISANT, W_SATISFAISANT = 2, 1
P_CREATION = 2 / 3
VOCAB_EVERY = 3  # une question de vocabulaire tous les 3 exercices classiques
VOCAB_MAX = 15  # au plus 15 questions de vocabulaire par séance
VOCAB_DRAWS = ("recence", "hasard", "difficulte")  # les trois règles de tirage, à tour de rôle (un tiers chacune)


# ---------- horloge (décalage de développement par élève) ----------
def now(conn, uid):
    off = conn.execute("SELECT clock_offset_days FROM users WHERE id = ?", (uid,)).fetchone()[0]
    return time.time() + off * 86400


# ---------- état ----------
def states(conn, uid):
    return {r["item_id"]: dict(r) for r in conn.execute("SELECT * FROM item_state WHERE user_id = ?", (uid,))}


def r_of(st, t):
    return recall(st["m"], st["s"], st["last_at"], t)


def last_lesson(conn, uid):
    return conn.execute("SELECT last_lesson FROM users WHERE id = ?", (uid,)).fetchone()[0]


def below_count(sts, t):
    return sum(1 for st in sts.values() if r_of(st, t) < SEUIL_MAITRISE)


def lessons_to_add(cur, below):
    """Leçons que le prof peut ajouter, dans l'ordre, tant que le nombre d'items sous 85 % reste <= MAXIP.
    Démarrage à froid (aucune leçon) : la leçon 0.01 est ajoutée d'office."""
    out = []
    if cur < 0:
        out.append(0)
        below += len(NEW_ITEMS[0])
        cur = 0
    while cur + 1 < len(LESSONS) and below + len(NEW_ITEMS[cur + 1]) <= MAXIP:
        cur += 1
        below += len(NEW_ITEMS[cur])
        out.append(cur)
    return out


def add_lessons(conn, uid, t, session_id):
    sts = states(conn, uid)
    add = lessons_to_add(last_lesson(conn, uid), below_count(sts, t))
    for li in add:
        conn.execute("INSERT OR IGNORE INTO user_lessons VALUES (?, ?, ?, ?)", (uid, li, t, session_id))
        for it in NEW_ITEMS[li]:
            conn.execute("INSERT OR IGNORE INTO item_state (user_id, item_id, m, s, last_at, added_at) "
                         "VALUES (?, ?, ?, ?, NULL, ?)", (uid, it, M_INITIAL, S_INITIAL, t))
    if add:
        conn.execute("UPDATE users SET last_lesson = ? WHERE id = ?", (add[-1], uid))
    return [LESSONS[i] for i in add]


def summary(conn, uid):
    t = now(conn, uid)
    sts = states(conn, uid)
    items = []
    for it in ITEM_ORDER:
        if it not in sts:
            continue
        st = sts[it]
        r = r_of(st, t)
        items.append({"id": it, "r": r, "bin": bin_of(r), "m": st["m"], "s": st["s"], "last_at": st["last_at"],
                      "n_eval": st["n_eval"], "added_at": st["added_at"]})
    bins = {"insuffisant": 0, "satisfaisant": 0, "maitrise": 0}
    for x in items:
        bins[x["bin"]] += 1
    ll = last_lesson(conn, uid)
    v = conn.execute("SELECT COUNT(*), SUM(success) FROM vocab_questions WHERE user_id = ? AND success IS NOT NULL",
                     (uid,)).fetchone()
    return {"now": t, "items": items, "bins": bins, "last_lesson": LESSONS[ll] if ll >= 0 else None,
            "n_lessons": ll + 1, "vocab": {"n": v[0], "ok": v[1] or 0, "score": (v[1] or 0) / v[0] if v[0] else None}}


# ---------- séance ----------
def active_session(conn, uid):
    return conn.execute("SELECT * FROM sessions WHERE user_id = ? AND status != 'done' ORDER BY id DESC LIMIT 1",
                        (uid,)).fetchone()


def start(conn, uid):
    t = now(conn, uid)
    cur = active_session(conn, uid)
    if cur:
        if cur["status"] == "main" and t - cur["started_at"] < cur["duration"]:
            return cur["id"], False
        close(conn, uid, cur["id"], interrupted=cur["status"] == "main")
    # begun = 0 : le prof présente d'abord le programme ; le chrono part au clic sur « Commencez! » (begin)
    sid = conn.execute("INSERT INTO sessions (user_id, started_at, status, duration, begun) "
                       "VALUES (?, ?, 'main', ?, 0)", (uid, t, D_SECONDS)).lastrowid
    added = add_lessons(conn, uid, t, sid)
    sts = states(conn, uid)
    r_start = {it: r_of(st, t) for it, st in sts.items()}
    pool = {it: bin_of(r) for it, r in r_start.items() if bin_of(r) != "maitrise"}
    conn.execute("UPDATE sessions SET lessons_added = ?, r_start = ?, pool = ? WHERE id = ?",
                 (dumps(added), dumps(r_start), dumps(pool), sid))
    return sid, True


def begin(conn, uid, sid):
    """Clic sur « Commencez! » : le chrono de la séance part maintenant."""
    conn.execute("UPDATE sessions SET started_at = ?, begun = 1 WHERE id = ? AND user_id = ? AND begun = 0",
                 (now(conn, uid), sid, uid))


def programme(conn, s):
    """Programme présenté en début de séance : les items du pool, en trois groupes (nouveaux, puis R < 50 %, puis
    50-85 %), chacun dans l'ordre du cours."""
    r_start, pool = json.loads(s["r_start"]), json.loads(s["pool"])
    new = {it for l in json.loads(s["lessons_added"]) for it in NEW_ITEMS[LI[l]]}
    groups = {"nouveau": [], "insuffisant": [], "satisfaisant": []}
    for it in ITEM_ORDER:
        if it in pool:
            groups["nouveau" if it in new else bin_of(r_start.get(it, 0.0))].append(it)
    return groups


def session_view(conn, uid, sid):
    s = conn.execute("SELECT * FROM sessions WHERE id = ? AND user_id = ?", (sid, uid)).fetchone()
    t = now(conn, uid)
    ex = conn.execute("SELECT result FROM exercises WHERE session_id = ? AND result IS NOT NULL", (sid,)).fetchall()
    stopped = set(json.loads(s["stopped"] or "[]"))
    pool = {it: "stoppe" if it in stopped else current_bin(conn, uid, it, t) for it in json.loads(s["pool"])}
    begun = bool(s["begun"])
    vq = conn.execute("SELECT COUNT(*), SUM(success) FROM vocab_questions WHERE session_id = ? AND success IS NOT NULL",
                      (sid,)).fetchone()
    return {"id": sid, "status": s["status"], "started_at": s["started_at"], "duration": s["duration"],
            "remaining": max(0.0, s["duration"] - (t - s["started_at"])) if begun else s["duration"],
            "begun": begun, "programme": None if begun else programme(conn, s),
            "lessons_added": json.loads(s["lessons_added"]),
            "n_done": len(ex), "n_ok": sum(r[0] for r in ex), "n_ko": sum(1 for r in ex if not r[0]),
            "n_vocab": vq[0], "n_vocab_ok": vq[1] or 0,
            "pool": {"insuffisant": sum(1 for b in pool.values() if b == "insuffisant"),
                     "satisfaisant": sum(1 for b in pool.values() if b == "satisfaisant"),
                     "termine": sum(1 for b in pool.values() if b in ("stoppe", "maitrise"))}}


def pending_exercise(conn, sid):
    return conn.execute("SELECT * FROM exercises WHERE session_id = ? AND result IS NULL ORDER BY id DESC LIMIT 1",
                        (sid,)).fetchone()


SEUIL_BOUCLE = 0.75


def current_bin(conn, uid, it, t):
    st = conn.execute("SELECT * FROM item_state WHERE user_id = ? AND item_id = ?", (uid, it)).fetchone()
    return bin_of(r_of(st, t)) if st else "insuffisant"


def first_pass(conn, sid, it):
    """Exercices distincts (hors boucle) ciblant l'item dans la séance, et leur meilleure note (exercice ou reprises) :
    {id: note > 0}. Une réussite avec aide (0,5) n'est pas reproposée ; elle compte pour 0,5 dans le taux."""
    rows = conn.execute("SELECT id, kind, sentence_id, payload, result, retry_of FROM exercises "
                        "WHERE session_id = ? AND item_id = ? AND result IS NOT NULL", (sid, it)).fetchall()
    orig = {r["id"]: r for r in rows if r["retry_of"] is None}
    ok = {}
    for r in rows:
        k = r["retry_of"] if r["retry_of"] is not None else r["id"]
        if r["result"]:
            ok[k] = max(ok.get(k, 0), r["result"])
    return orig, ok


def pick_exercise(conn, uid, sid, rng=random):
    """Tire un item du pool de la séance, puis le type d'exercice et une phrase d'une leçon ouverte.

    Le bac d'un item est recalculé avant chaque tirage à partir de R(t) : R ≥ 85 % → l'item n'est plus pratiqué ;
    50-85 % → satisfaisant (poids 1, création 2/3 si l'item en a) ; < 50 % → insuffisant (poids 2, focus seulement).
    Quand tous les exercices possibles de l'item ont été proposés dans la séance : si son taux de réussite dans la
    séance (exercices distincts réussis, au premier passage ou en reprise / exercices distincts) atteint 75 %, l'item
    s'arrête pour la séance ; sinon le prof repropose un des exercices encore ratés, jusqu'à atteindre 75 %."""
    s = conn.execute("SELECT * FROM sessions WHERE id = ?", (sid,)).fetchone()
    t = now(conn, uid)
    stopped = set(json.loads(s["stopped"] or "[]"))
    pool = {}
    for it in json.loads(s["pool"]):
        b = current_bin(conn, uid, it, t)
        if it not in stopped and b != "maitrise":
            pool[it] = b
    ll = last_lesson(conn, uid)
    used = {r[0] for r in conn.execute("SELECT sentence_id FROM exercises WHERE session_id = ?", (sid,))}
    ok_lesson = lambda x: LI[SENTENCES[x]["l"]] <= ll
    while pool:
        ids = list(pool)
        it = rng.choices(ids, weights=[W_INSUFFISANT if pool[i] == "insuffisant" else W_SATISFAISANT for i in ids])[0]
        orig, ok = first_pass(conn, sid, it)
        seen = {(r["kind"], r["sentence_id"]) for r in orig.values()}
        fams = {}
        if ITEMS[it]["type"] == "interrogatif":  # mots interrogatifs : famille tirée uniformément, puis une phrase
            for p, xs in FAM_SIDS.items():
                xs = [x for x in xs if ok_lesson(x) and ("focus", x) not in seen]
                if xs:
                    fams[p] = xs
            foc = sorted({x for xs in fams.values() for x in xs})
        else:
            foc = [x for x in FOCUS_SIDS[it] if ok_lesson(x) and ("focus", x) not in seen]
        crea = [x for x in CREA_SIDS[it] if ok_lesson(x) and ("creation", x) not in seen] \
            if pool[it] == "satisfaisant" else []
        if not foc and not crea:  # tous les exercices de l'item ont été proposés
            if not orig or sum(ok.values()) / len(orig) >= SEUIL_BOUCLE:
                stopped.add(it)
                conn.execute("UPDATE sessions SET stopped = ? WHERE id = ?", (dumps(sorted(stopped)), sid))
                del pool[it]
                continue
            src = orig[rng.choice(sorted(set(orig) - set(ok)))]
            ex = json.loads(src["payload"])
            ex["bin"] = pool[it]
            ex["reprise"] = True
            return conn.execute("INSERT INTO exercises (session_id, user_id, created_at, item_id, kind, sentence_id, "
                                "payload, retry_of) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                                (sid, uid, t, it, src["kind"], src["sentence_id"], dumps(ex), src["id"])).lastrowid
        kind = "creation" if crea and (not foc or rng.random() < P_CREATION) else "focus"
        fam = None
        if kind == "focus" and fams:
            fam = rng.choice(sorted(fams))
            cands = fams[fam]
        else:
            cands = crea if kind == "creation" else foc
        fresh = [x for x in cands if x not in used] or cands
        sent = rng.choice(fresh)
        ex = (exercises.creation(sent, it, rng) if kind == "creation" else exercises.focus(sent, it, rng, fam))
        ex["item"] = it
        ex["bin"] = pool[it]
        ex["annex"] = [x for x in sentence_items(sent) if x != it]
        return conn.execute("INSERT INTO exercises (session_id, user_id, created_at, item_id, kind, sentence_id, "
                            "payload) VALUES (?, ?, ?, ?, ?, ?, ?)",
                            (sid, uid, t, it, kind, sent, dumps(ex))).lastrowid
    return None


def evaluate(conn, uid, item, score, kind, target, sid, eid, t):
    st = conn.execute("SELECT * FROM item_state WHERE user_id = ? AND item_id = ?", (uid, item)).fetchone()
    if not st:  # item hors de la liste (ne devrait pas arriver : les phrases sont des leçons ouvertes)
        return
    m, s = update(st["m"], st["s"], st["last_at"], score, t)
    conn.execute("UPDATE item_state SET m = ?, s = ?, last_at = ?, n_eval = n_eval + 1 "
                 "WHERE user_id = ? AND item_id = ?",
                 (m, s, t, uid, item))
    conn.execute("INSERT INTO evaluations (user_id, item_id, session_id, exercise_id, at, success, kind, target, m, s) "
                 "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                 (uid, item, sid, eid, t, score, kind, int(target), m, s))


def answer(conn, uid, sid, eid, success, hinted=False):
    """Note : 1 réussite, 0,5 réussite après avoir demandé l'aide (ampoule), 0 échec. Réussite : tous les items
    couverts par l'exercice (création) reçoivent la même note ; échec : seul l'item ciblé reçoit un échec."""
    score = (0.5 if hinted else 1.0) if success else 0.0
    ex = conn.execute("SELECT * FROM exercises WHERE id = ? AND session_id = ? AND user_id = ?",
                      (eid, sid, uid)).fetchone()
    if not ex or ex["result"] is not None:
        return
    t = now(conn, uid)
    p = json.loads(ex["payload"])
    conn.execute("UPDATE exercises SET result = ?, answered_at = ? WHERE id = ?", (score, t, eid))
    evaluate(conn, uid, ex["item_id"], score, ex["kind"], True, sid, eid, t)
    if score and ex["kind"] == "creation":
        for it in p.get("covered", []):
            if it != ex["item_id"]:
                evaluate(conn, uid, it, score, ex["kind"], False, sid, eid, t)


def item_session_counts(conn, sid, item):
    r = conn.execute("SELECT SUM(success), SUM(success = 0) FROM evaluations WHERE session_id = ? AND item_id = ?",
                     (sid, item)).fetchone()
    return {"ok": r[0] or 0, "ko": r[1] or 0}


# ---------- vocabulaire ----------
def vocab_stats(conn, uid):
    """Historique de l'élève par mot (ou verbe + préposition) : {element_id: (questions, échecs)}."""
    return {r[0]: (r[1], r[2]) for r in conn.execute(
        "SELECT element_id, COUNT(*), SUM(success = 0) FROM vocab_questions WHERE user_id = ? AND success IS NOT NULL "
        "GROUP BY element_id", (uid,))}


def draw_vocab(conn, uid, sid, rng=random):
    """Tire une question de vocabulaire. Les trois règles alternent (un tiers chacune) : récence (poids = rang de la
    leçon, 1 = 0.01), hasard, difficulté (mots déjà ratés, poids = taux d'échec lissé (échecs + 1) / (questions + 2)).
    Sans mot raté, la difficulté cède la place à la récence. Un mot n'est posé qu'une fois par séance.
    Renvoie None quand la séance a déjà eu 15 questions ou que tous les mots des leçons ouvertes ont été posés."""
    ll = last_lesson(conn, uid)
    asked = {r[0] for r in conn.execute("SELECT element_id FROM vocab_questions WHERE session_id = ?", (sid,))}
    if len(asked) >= VOCAB_MAX:
        return None
    cand = [v for v in VOCAB if LI[v["lesson"]] <= ll and v["id"] not in asked]
    if not cand:
        return None
    draw = VOCAB_DRAWS[len(asked) % len(VOCAB_DRAWS)]
    if draw == "difficulte":
        st = vocab_stats(conn, uid)
        hard = [v for v in cand if st.get(v["id"], (0, 0))[1]]
        if hard:
            v = rng.choices(hard, weights=[(st[x["id"]][1] + 1) / (st[x["id"]][0] + 2) for x in hard])[0]
        else:
            draw = "recence"
    if draw == "recence":
        v = rng.choices(cand, weights=[LI[x["lesson"]] + 1 for x in cand])[0]
    elif draw == "hasard":
        v = rng.choice(cand)
    return conn.execute("INSERT INTO vocab_questions (user_id, session_id, element_id, draw) VALUES (?, ?, ?, ?)",
                        (uid, sid, v["id"], draw)).lastrowid


def pending_vocab(conn, sid):
    return conn.execute("SELECT * FROM vocab_questions WHERE session_id = ? AND success IS NULL ORDER BY id DESC "
                        "LIMIT 1", (sid,)).fetchone()


def vocab_due(conn, sid):
    """Vrai après 3 exercices classiques répondus depuis la dernière question de vocabulaire (ou le début)."""
    last = conn.execute("SELECT MAX(answered_at) FROM vocab_questions WHERE session_id = ? AND success IS NOT NULL",
                        (sid,)).fetchone()[0]
    n = conn.execute("SELECT COUNT(*) FROM exercises WHERE session_id = ? AND result IS NOT NULL AND answered_at > ?",
                     (sid, last or 0)).fetchone()[0]
    return n >= VOCAB_EVERY


def next_question(conn, uid, sid):
    """Question suivante de la séance : ('exercise', id), ('vocab', id) ou None. Une question de vocabulaire tous les
    3 exercices classiques ; quand il n'y a plus d'exercice classique, le vocabulaire s'enchaîne."""
    q = pending_vocab(conn, sid)
    if q:
        return "vocab", q["id"]
    ex = pending_exercise(conn, sid)
    if ex:
        return "exercise", ex["id"]
    if vocab_due(conn, sid):
        qid = draw_vocab(conn, uid, sid)
        if qid:
            return "vocab", qid
    eid = pick_exercise(conn, uid, sid)
    if eid:
        return "exercise", eid
    qid = draw_vocab(conn, uid, sid)
    return ("vocab", qid) if qid else None


def end_main(conn, uid, sid):
    """Fin des 30 minutes : la séance se clôt (le vocabulaire est déjà entrelacé avec les exercices)."""
    close(conn, uid, sid)


def vocab_view(r):
    v = VOCAB_BY_ID[r["element_id"]]
    return {"id": r["id"], "fr": v["fr"], "he": v["he"], "lesson": v["lesson"], "draw": r["draw"],
            "success": r["success"]}


def vocab_list(conn, sid):
    out = []
    for r in conn.execute("SELECT * FROM vocab_questions WHERE session_id = ? AND success IS NOT NULL ORDER BY id",
                          (sid,)):
        v = VOCAB_BY_ID[r["element_id"]]
        out.append({"id": r["id"], "fr": v["fr"], "he": v["he"], "lesson": v["lesson"], "draw": r["draw"],
                    "success": r["success"]})
    return out


def vocab_answer(conn, uid, sid, qid, success):
    conn.execute("UPDATE vocab_questions SET success = ?, answered_at = ? "
                 "WHERE id = ? AND session_id = ? AND user_id = ?",
                 (int(success), now(conn, uid), qid, sid, uid))


# ---------- fin de séance ----------
def recap(conn, sid):
    # ok : somme des notes (une réussite avec aide compte 0,5) ; ko : nombre d'échecs ; n : nombre d'évaluations
    rows = conn.execute("SELECT item_id, SUM(success) ok, SUM(success = 0) ko, COUNT(*) n, SUM(target) nt "
                        "FROM evaluations WHERE session_id = ? GROUP BY item_id", (sid,)).fetchall()
    out = [{"id": r["item_id"], "ok": r["ok"], "ko": r["ko"], "n": r["n"], "targeted": r["nt"]} for r in rows]
    out.sort(key=lambda x: ITEM_ORDER.index(x["id"]))
    return out


def close(conn, uid, sid, interrupted=False):
    s = conn.execute("SELECT * FROM sessions WHERE id = ? AND user_id = ?", (sid, uid)).fetchone()
    if s["status"] == "done":
        return
    t = now(conn, uid)
    conn.execute("DELETE FROM exercises WHERE session_id = ? AND result IS NULL", (sid,))
    conn.execute("DELETE FROM vocab_questions WHERE session_id = ? AND success IS NULL", (sid,))
    conn.execute("UPDATE sessions SET status = 'done', ended_at = ?, interrupted = ? WHERE id = ?",
                 (min(t, s["started_at"] + s["duration"]) if interrupted else t, int(interrupted), sid))
    sts = states(conn, uid)
    rc = recap(conn, sid)
    # Devoirs : fiches des items insuffisants (R < 50 %) pratiqués dans la séance avec moins de 50 % de réussite, et
    # des items des leçons que le prof s'apprête à ajouter (places libres). Un item insuffisant non pratiqué dans la
    # séance ne reçoit pas de devoir.
    rate = {x["id"]: x["ok"] / x["n"] for x in rc if x["n"]}
    weak = [it for it in ITEM_ORDER if it in sts and it in rate and r_of(sts[it], t) < SEUIL_SATISFAISANT
            and rate[it] < SEUIL_SATISFAISANT]
    nxt = lessons_to_add(last_lesson(conn, uid), below_count(sts, t))
    new = [(LESSONS[li], it) for li in nxt for it in NEW_ITEMS[li]]
    devoirs = [{"item": it, "raison": "insuffisant"} for it in weak] + \
              [{"item": it, "raison": "nouveau", "lesson": l} for l, it in new]
    if devoirs:
        conn.execute("INSERT INTO messages (user_id, session_id, at, kind, title, body) "
                     "VALUES (?, ?, ?, 'devoir', ?, ?)",
                     (uid, sid, t, f"Fiches à lire avant la prochaine séance ({len(devoirs)})", dumps(devoirs)))
    # Commentaire du prof (généré à partir des résultats)
    r_start = json.loads(s["r_start"])
    n_ex = conn.execute("SELECT COUNT(*), SUM(result) FROM exercises WHERE session_id = ?", (sid,)).fetchone()
    up = [(it, r_start.get(it, 0), r_of(sts[it], t)) for it in (x["id"] for x in rc) if it in sts]
    progres = sorted([x for x in up if x[2] - x[1] > 0.005], key=lambda x: x[1] - x[2])[:5]
    vq = conn.execute("SELECT COUNT(*), SUM(success) FROM vocab_questions WHERE session_id = ? AND success IS NOT NULL",
                      (sid,)).fetchone()
    body = {"exercices": n_ex[0], "reussites": n_ex[1] or 0, "interrompue": bool(interrupted),
            "lecons": json.loads(s["lessons_added"]),
            "progres": [{"item": a, "avant": b, "apres": c} for a, b, c in progres],
            "vocab": {"n": vq[0], "ok": vq[1] or 0},
            "prochaines": [LESSONS[li] for li in nxt]}
    conn.execute("INSERT INTO messages (user_id, session_id, at, kind, title, body) "
                 "VALUES (?, ?, ?, 'commentaire', ?, ?)",
                 (uid, sid, t, "Commentaire du prof sur la séance", dumps(body)))
