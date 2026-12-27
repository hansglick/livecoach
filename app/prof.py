"""Stratégie du prof : ouverture des leçons, bacs, tirage des exercices, vocabulaire, devoirs et commentaire.

Hyperparamètres : MAXIP (jauge : items travaillés à la fois dans une séance) et D (durée d'une séance)."""
import json
import random
import math
import time

from . import exercises, texts
from .course import (CREA_SIDS, FAM_SIDS, FOCUS_SIDS, ITEM_ORDER, ITEMS, LESSONS, LI, NEW_ITEMS, SENTENCES, SPECIAL,
                     VOCAB, VOCAB_BY_ID, sentence_items)
from .db import dumps
from .tracking import (DAY, RHO, S_INITIAL, M_INITIAL, SEUIL_MAITRISE, SEUIL_RETOUR, SEUIL_SATISFAISANT, bin_of,
                       bin_state, recall, update)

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


def item_bin(st, t):
    """insuffisant, satisfaisant (ciblables), veille (déjà maîtrisé, 50-85 %) ou maitrise."""
    return bin_state(r_of(st, t), st["mastered"])


def shown_bin(st, t):
    """Bac affiché à l'élève : « à éprouver » pour un ancien item de veille repassé sous 50 % (pour le prof, il reste
    insuffisant), sinon le bac de l'item."""
    return "eprouver" if veille_back(st, t) else item_bin(st, t)


def to_practice(st, t):
    return item_bin(st, t) in ("insuffisant", "satisfaisant")


def last_lesson(conn, uid):
    return conn.execute("SELECT last_lesson FROM users WHERE id = ?", (uid,)).fetchone()[0]


def below_count(sts, t):
    return sum(1 for st in sts.values() if to_practice(st, t))  # items en veille non comptés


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


# ---------- processus d'introduction ----------
# Jauge de la séance : MAXIP items travaillés à la fois (pool de révision + items en file d'introduction). Au début,
# puis à chaque place libérée (item passé à 85 % ou arrêté pour la séance), le prof fait entrer, dans l'ordre :
# 1. les anciens items de veille repassés sous 50 % ; 2. les autres items sous 85 % (R le plus faible d'abord ; un item
# jamais évalué, introduction interrompue, compte pour 0 et repasse par l'introduction) ; 3. quand ces deux classes
# sont épuisées, la ou les leçons suivantes, si tous leurs items tiennent dans les places libres. Les items d'une
# nouvelle leçon sont introduits fiche par fiche (ordre du cours) : lecture de la fiche, 2 focus, relecture,
# 1 création (focus si l'item n'a pas de création), puis rejoignent le pool.
INTRO_STEPS = ("fiche", "focus", "focus", "fiche", "creation")
INTRO_MIN_LEFT = 5 * 60  # pas de nouvelle ouverture dans les 5 dernières minutes de la séance


def next_lesson(ll):
    """Prochaine leçon qui apporte des items (les leçons sans item s'ouvrent avec elle)."""
    li = ll + 1
    while li < len(LESSONS) and not NEW_ITEMS[li]:
        li += 1
    return li if li < len(LESSONS) else None


def fiche_groups(items):
    """Items regroupés par fiche vidéo, dans l'ordre du cours."""
    out = {}
    for it in ITEM_ORDER:
        if it in items:
            out.setdefault(ITEMS[it]["fiche"]["id"], []).append(it)
    return [{"fiche": f, "items": xs} for f, xs in out.items()]


def get_intro(conn, sid):
    return json.loads(conn.execute("SELECT intro FROM sessions WHERE id = ?", (sid,)).fetchone()[0] or "{}")


def put_intro(conn, sid, intro):
    conn.execute("UPDATE sessions SET intro = ? WHERE id = ?", (dumps(intro), sid))


def veille_back(st, t):
    """Ancien item de veille repassé sous 50 % (le drapeau « maîtrisé » tombe à sa prochaine évaluation)."""
    return bool(st["mastered"] and st["n_eval"]) and r_of(st, t) < SEUIL_RETOUR


# Items « special » (exercices trop rares ou dispersés, voir course.intro_lesson) : une séance sur trois. Un tel item
# pratiqué dans une séance (au moins un exercice) n'est pas proposé dans les SPECIAL_REST séances suivantes.
SPECIAL_REST = 2


def resting(conn, uid, sid):
    """Items « special » au repos pour la séance sid : pratiqués dans l'une des SPECIAL_REST séances précédentes."""
    prev = [r[0] for r in conn.execute("SELECT id FROM sessions WHERE user_id = ? AND id < ? ORDER BY id DESC LIMIT ?",
                                       (uid, sid, SPECIAL_REST))]
    if not prev:
        return set()
    marks = ",".join("?" * len(prev))
    done = {r[0] for r in conn.execute(f"SELECT DISTINCT item_id FROM exercises WHERE session_id IN ({marks})", prev)}
    return done & SPECIAL


def candidates(sts, t, taken):
    """Items sous 85 % pas encore dans la séance (taken : déjà dans la séance ou au repos), par priorité : anciens items
    de veille repassés sous 50 %, puis les autres ; dans chaque classe, R le plus faible d'abord (jamais évalué : 0)."""
    xs = [it for it in ITEM_ORDER if it in sts and it not in taken and to_practice(sts[it], t)]
    return sorted(xs, key=lambda it: (not veille_back(sts[it], t), r_of(sts[it], t)))


def occupied(sts, pool, stopped, queued, t):
    """Places prises : items du pool encore sous 85 % et pas arrêtés, plus les items en file d'introduction."""
    act = {it for it in pool if it not in stopped and it in sts and to_practice(sts[it], t)}
    return len(act | queued)


def open_lesson(conn, uid, li, t, sid):
    conn.execute("INSERT OR IGNORE INTO user_lessons VALUES (?, ?, ?, ?)", (uid, li, t, sid))
    for it in NEW_ITEMS[li]:
        conn.execute("INSERT OR IGNORE INTO item_state (user_id, item_id, m, s, last_at, added_at) "
                     "VALUES (?, ?, ?, ?, NULL, ?)", (uid, it, M_INITIAL, S_INITIAL, t))
    conn.execute("UPDATE users SET last_lesson = ? WHERE id = ?", (li, uid))



# ---------- niveau ----------
# Changer de niveau (choix du user, 2026-12-27/28) : l'élève repart du début d'un chapitre, en montant ou en
# descendant. Les leçons qui précèdent sont ouvertes ; leurs items (leçon d'introduction antérieure) passent à
# R = 99 %, comptés comme déjà maîtrisés, avec une stabilité tirée entre LEVEL_S jours pour qu'ils ne reviennent pas
# tous en même temps ; ils s'oublient ensuite comme les autres (veille, puis piqûre de rappel). En descendant, les
# leçons à partir du niveau choisi se referment et leurs items repartent de zéro (état effacé) : ils reviendront
# avec leurs leçons, au fil des séances.
LEVELS = ("0.01", "1.01", "2.01", "3.01", "4.01")  # Débutant, Faux débutant, Intermédiaire, Confirmé, Avancé
LEVEL_M = 0.99
LEVEL_S = (20.0, 60.0)


def set_level(conn, uid, lesson, rng=random):
    """Repart de lesson : leçons précédentes ouvertes et leurs items acquis ; en descendant, leçons suivantes
    refermées et leurs items effacés. Renvoie le nombre d'items marqués comme acquis."""
    if lesson not in LEVELS:
        raise ValueError("niveau inconnu")
    target, ll = LI[lesson], last_lesson(conn, uid)
    if target == ll + 1:
        raise ValueError("c'est déjà ton niveau")
    t = now(conn, uid)
    save_state(conn, uid, t)
    known = [it for li in range(target) for it in NEW_ITEMS[li]]
    dropped = set()
    if target <= ll:
        dropped = {it for li in range(target, len(LESSONS)) for it in NEW_ITEMS[li]}
        conn.executemany("DELETE FROM item_state WHERE user_id = ? AND item_id = ?", [(uid, it) for it in dropped])
        conn.execute("DELETE FROM user_lessons WHERE user_id = ? AND lesson_idx >= ?", (uid, target))
        conn.execute("UPDATE users SET last_lesson = ? WHERE id = ?", (target - 1, uid))
    for li in range(ll + 1, target):
        open_lesson(conn, uid, li, t, None)
    for it in known:
        conn.execute("INSERT INTO item_state (user_id, item_id, m, s, last_at, added_at, n_eval, mastered) "
                     "VALUES (?, ?, ?, ?, ?, ?, 1, 1) ON CONFLICT (user_id, item_id) DO UPDATE SET m = excluded.m, "
                     "s = excluded.s, last_at = excluded.last_at, n_eval = MAX(n_eval, 1), mastered = 1",
                     (uid, it, LEVEL_M, rng.uniform(*LEVEL_S), t, t))
    sync_sessions(conn, uid, set(known), dropped, t)
    return len(known)


def sync_sessions(conn, uid, done, dropped, t):
    """Après un changement de niveau ou un retour à un état sauvegardé, pour les séances ouvertes : les fiches des
    items acquis (done) ne sont plus à présenter, les items effacés (dropped) quittent le programme et leur exercice
    en attente est abandonné ; le prof complète aussitôt les places libérées."""
    for r in conn.execute("SELECT id, pool, stopped FROM sessions WHERE user_id = ? AND status != 'done'",
                          (uid,)).fetchall():
        if dropped:
            pool = {k: v for k, v in json.loads(r["pool"] or "{}").items() if k not in dropped}
            stopped = [k for k in json.loads(r["stopped"] or "[]") if k not in dropped]
            conn.execute("UPDATE sessions SET pool = ?, stopped = ? WHERE id = ?", (dumps(pool), dumps(stopped), r[0]))
            conn.executemany("UPDATE exercises SET answered_at = ? WHERE session_id = ? AND item_id = ? "
                             "AND result IS NULL AND answered_at IS NULL", [(t, r[0], it) for it in dropped])
        intro = get_intro(conn, r[0])
        q = intro.get("queue") or []
        keep = [g for g in q if not set(g["items"]) <= done and not set(g["items"]) & dropped]
        if len(keep) != len(q):
            if q and keep[:1] != q[:1]:
                intro["step"], intro["eid"] = 0, None
            intro["queue"] = keep
            put_intro(conn, r[0], intro)
        if dropped:
            maybe_fill(conn, uid, r[0])  # places libérées : le prof complète la séance (nouvelles leçons comprises)


# Sauvegardes (choix du user, 2026-12-28) : avant chaque changement de niveau ou retour en arrière, l'état complet de
# l'élève est gardé (items : M, S, dernière évaluation… ; leçons ouvertes ; dernière leçon), pour pouvoir y revenir.
SAVES_MAX = 30


def save_state(conn, uid, t):
    items = [dict(r) for r in conn.execute("SELECT item_id, m, s, last_at, added_at, n_eval, mastered FROM item_state "
                                           "WHERE user_id = ?", (uid,))]
    lessons = [list(r) for r in conn.execute("SELECT lesson_idx, added_at, session_id FROM user_lessons "
                                             "WHERE user_id = ?", (uid,))]
    conn.execute("INSERT INTO level_saves (user_id, at, last_lesson, lessons, items) VALUES (?, ?, ?, ?, ?)",
                 (uid, t, last_lesson(conn, uid), dumps(lessons), dumps(items)))
    conn.execute("DELETE FROM level_saves WHERE user_id = ? AND id NOT IN (SELECT id FROM level_saves "
                 "WHERE user_id = ? ORDER BY id DESC LIMIT ?)", (uid, uid, SAVES_MAX))


def list_saves(conn, uid):
    """Sauvegardes, la plus récente d'abord : date, dernière leçon ouverte, part des items du cours ouverts."""
    out = []
    for r in conn.execute("SELECT * FROM level_saves WHERE user_id = ? ORDER BY id DESC", (uid,)):
        n = len(json.loads(r["items"]))
        out.append({"id": r["id"], "at": r["at"], "last_lesson": LESSONS[r["last_lesson"]] if r["last_lesson"] >= 0
                    else None, "items": n, "pct": round(100 * n / len(ITEMS))})
    return out


def restore_state(conn, uid, save_id):
    r = conn.execute("SELECT * FROM level_saves WHERE id = ? AND user_id = ?", (save_id, uid)).fetchone()
    if not r:
        raise ValueError("sauvegarde introuvable")
    t = now(conn, uid)
    save_state(conn, uid, t)  # l'état quitté reste lui aussi récupérable
    items, lessons = json.loads(r["items"]), json.loads(r["lessons"])
    before = {x[0] for x in conn.execute("SELECT item_id FROM item_state WHERE user_id = ?", (uid,))}
    conn.execute("DELETE FROM item_state WHERE user_id = ?", (uid,))
    conn.executemany("INSERT INTO item_state (user_id, item_id, m, s, last_at, added_at, n_eval, mastered) "
                     "VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [(uid, x["item_id"], x["m"], x["s"], x["last_at"],
                                                          x["added_at"], x["n_eval"], x["mastered"]) for x in items])
    conn.execute("DELETE FROM user_lessons WHERE user_id = ?", (uid,))
    conn.executemany("INSERT INTO user_lessons VALUES (?, ?, ?, ?)", [(uid, *x) for x in lessons])
    conn.execute("UPDATE users SET last_lesson = ? WHERE id = ?", (r["last_lesson"], uid))
    done = {x["item_id"] for x in items if x["mastered"] or x["n_eval"]}
    sync_sessions(conn, uid, done, before - {x["item_id"] for x in items}, t)


def fill(conn, uid, sid, intro, t, announce, lessons=True):
    """Remplit les places libres de la jauge (voir plus haut). Met à jour le pool et les leçons ajoutées de la séance
    et la file d'introduction (intro, à enregistrer par l'appelant). Renvoie les items entrés dans le pool et le
    nombre d'anciens items de veille entrés."""
    row = conn.execute("SELECT pool, stopped, lessons_added FROM sessions WHERE id = ?", (sid,)).fetchone()
    pool, stopped = json.loads(row["pool"] or "{}"), set(json.loads(row["stopped"] or "[]"))
    sts = states(conn, uid)
    queue = intro.setdefault("queue", [])
    queued = {it for g in queue for it in g["items"]}
    room = MAXIP - occupied(sts, pool, stopped, queued, t)
    cands = candidates(sts, t, set(pool) | queued | resting(conn, uid, sid))
    take = cands[:max(0, room)]
    added = [it for it in take if sts[it]["n_eval"]]
    back = sum(1 for it in take if veille_back(sts[it], t))
    for it in added:
        pool[it] = item_bin(sts[it], t)
    reintro = [it for it in take if not sts[it]["n_eval"]]  # introduction interrompue : reprise par la fiche
    if reintro:
        groups = fiche_groups(set(reintro))
        groups[0]["announce"] = "reprise"
        queue.extend(groups)
    room -= len(take)
    # leçons suivantes : seulement quand les deux classes de révision sont épuisées
    opened = []
    if lessons and room > 0 and len(cands) <= len(take):
        ll = last_lesson(conn, uid)
        # items déjà connus (leçon d'introduction recalculée après leur ajout) : ni place prise, ni nouvelle intro
        fresh = lambda li: [it for it in NEW_ITEMS[li] if it not in sts]
        while True:
            nl = next_lesson(ll)
            if nl is None or len(fresh(nl)) > room:
                break
            for li in range(ll + 1, nl + 1):  # les leçons sans item s'ouvrent avec la suivante
                open_lesson(conn, uid, li, t, sid)
                opened.append(LESSONS[li])
            room -= len(fresh(nl))
            ll = nl
        new = [it for l in opened for it in fresh(LI[l])]
        if new:
            groups = fiche_groups(set(new))
            groups[0]["announce"] = announce
            groups[0]["lessons"] = opened
            queue.extend(groups)
    conn.execute("UPDATE sessions SET pool = ?, lessons_added = ? WHERE id = ?",
                 (dumps(pool), dumps(json.loads(row["lessons_added"]) + opened), sid))
    return added, back


def maybe_fill(conn, uid, sid):
    """Après une réponse ou l'arrêt d'un item : les places libérées sont remplies (pas de nouvelle leçon dans les
    5 dernières minutes). Renvoie les items entrés dans le pool."""
    s = conn.execute("SELECT * FROM sessions WHERE id = ?", (sid,)).fetchone()
    if s["status"] != "main":
        return []
    t = now(conn, uid)
    intro = get_intro(conn, sid)
    late = clock_now(s, t) - s["started_at"] > s["duration"] - INTRO_MIN_LEFT
    added, _ = fill(conn, uid, sid, intro, t, "progres", lessons=not late)
    put_intro(conn, sid, intro)
    return added


def intro_info(conn, uid, sid):
    """Pour l'élève : la prochaine leçon, les places libres de la jauge et les items sous 85 % en attente."""
    s = conn.execute("SELECT * FROM sessions WHERE id = ?", (sid,)).fetchone()
    t = now(conn, uid)
    intro = get_intro(conn, sid)
    sts = states(conn, uid)
    pool, stopped = json.loads(s["pool"] or "{}"), set(json.loads(s["stopped"] or "[]"))
    queued = {it for g in intro.get("queue", []) for it in g["items"]}
    nl = next_lesson(last_lesson(conn, uid))
    return {"lesson": LESSONS[nl] if nl is not None else None,
            "room": max(0, MAXIP - occupied(sts, pool, stopped, queued, t)),
            "waiting": len(candidates(sts, t, set(pool) | queued | resting(conn, uid, sid))), "active": bool(queued)}


def intro_exercise(conn, uid, sid, g, kind, rng=random):
    """Exercice d'introduction sur un item de la fiche (à tour de rôle) : focus, ou création si l'item en a. Seulement
    sur une phrase pas encore servie dans la séance ; sinon None (l'étape est sautée)."""
    t = now(conn, uid)
    ll = last_lesson(conn, uid)
    ok_lesson = lambda x: LI[SENTENCES[x]["l"]] <= ll
    used = {r[0] for r in conn.execute("SELECT sentence_id FROM exercises WHERE session_id = ?", (sid,))}
    k = g.get("k", 0)
    order = g["items"][k % len(g["items"]):] + g["items"][:k % len(g["items"])]
    for want in ((kind, "focus") if kind == "creation" else ("focus",)):
        for it in order:
            fam = None
            if want == "creation":
                cands = [x for x in CREA_SIDS[it] if ok_lesson(x)]
            elif ITEMS[it]["type"] == "interrogatif":
                fams = {p: [x for x in xs if ok_lesson(x)] for p, xs in FAM_SIDS.items()}
                fams = {p: xs for p, xs in fams.items() if xs}
                if not fams:
                    continue
                fam = rng.choice(sorted(fams))
                cands = fams[fam]
            else:
                cands = [x for x in FOCUS_SIDS[it] if ok_lesson(x)]
            cands = [x for x in cands if x not in used]  # jamais deux fois la même phrase dans la séance
            if not cands:
                continue
            sent = rng.choice(cands)
            ex = exercises.creation(sent, it, rng) if want == "creation" else exercises.focus(sent, it, rng, fam)
            ex["item"] = it
            ex["bin"] = "insuffisant"
            ex["annex"] = [x for x in sentence_items(sent) if x != it]
            g["k"] = k + 1
            return conn.execute("INSERT INTO exercises (session_id, user_id, created_at, item_id, kind, sentence_id, "
                                "payload) VALUES (?, ?, ?, ?, ?, ?, ?)",
                                (sid, uid, t, it, want, sent, dumps(ex))).lastrowid
    return None


def intro_step(conn, uid, sid):
    """Étape en cours du processus d'introduction : ('fiche', vue), ('exercise', id) ou None (pas d'introduction).
    Une fiche terminée fait entrer ses items dans le pool de la séance."""
    intro = get_intro(conn, sid)
    q = intro.get("queue") or []
    out = None
    while q and out is None:
        g, step = q[0], intro.get("step", 0)
        if step >= len(INTRO_STEPS):  # fiche introduite : ses items rejoignent le pool
            s = conn.execute("SELECT pool FROM sessions WHERE id = ?", (sid,)).fetchone()
            pool = json.loads(s[0])
            for it in g["items"]:
                pool[it] = "insuffisant"
            conn.execute("UPDATE sessions SET pool = ? WHERE id = ?", (dumps(pool), sid))
            q.pop(0)
            intro["step"], intro["eid"] = 0, None
            continue
        if INTRO_STEPS[step] == "fiche":
            nth = INTRO_STEPS[:step + 1].count("fiche")
            out = ("fiche", {"items": g["items"], "item": g["items"][0], "read": nth,
                             "announce": g.get("announce") if nth == 1 else None, "lessons": g.get("lessons", []),
                             "left": len(q) - 1})
            break
        eid = intro.get("eid")
        if eid:
            # encore en attente : ni noté, ni passé sans note (mode IA)
            r = conn.execute("SELECT result, answered_at FROM exercises WHERE id = ?", (eid,)).fetchone()
            if r and r[0] is None and r[1] is None:
                out = ("exercise", eid)
                break
            intro["step"], intro["eid"] = step + 1, None
            continue
        eid = intro_exercise(conn, uid, sid, g, INTRO_STEPS[step])
        if eid is None:  # aucun exercice possible pour cette fiche : étape sautée
            intro["step"] = step + 1
            continue
        intro["eid"] = eid
        out = ("exercise", eid)
    intro["queue"] = q
    put_intro(conn, sid, intro)
    return out


def intro_next(conn, uid, sid):
    """« J'ai lu, continuer » : l'étape de lecture de fiche est terminée."""
    if not conn.execute("SELECT 1 FROM sessions WHERE id = ? AND user_id = ?", (sid, uid)).fetchone():
        return
    intro = get_intro(conn, sid)
    step = intro.get("step", 0)
    if intro.get("queue") and step < len(INTRO_STEPS) and INTRO_STEPS[step] == "fiche":
        # fiche lue : gardée (vue telle que présentée) pour pouvoir la revoir pendant la séance
        g, nth = intro["queue"][0], INTRO_STEPS[:step + 1].count("fiche")
        view = {"items": g["items"], "item": g["items"][0], "read": nth,
                "announce": g.get("announce") if nth == 1 else None, "lessons": g.get("lessons", []),
                "left": len(intro["queue"]) - 1}
        intro.setdefault("seen", []).append({"at": now(conn, uid), "q": view})
        intro["step"] = step + 1
        put_intro(conn, sid, intro)


def intro_position(conn, sid, eid):
    """Pour un exercice d'introduction : son rang parmi les 3 exercices de la fiche (1, 2 ou 3), sinon None."""
    intro = get_intro(conn, sid)
    if intro.get("eid") != eid:
        return None
    return INTRO_STEPS[:intro.get("step", 0) + 1].count("focus") + INTRO_STEPS[:intro.get("step", 0) + 1].count(
        "creation")


def summary(conn, uid):
    t = now(conn, uid)
    sts = states(conn, uid)
    items = []
    for it in ITEM_ORDER:
        if it not in sts:
            continue
        st = sts[it]
        r = r_of(st, t)
        items.append({"id": it, "r": r, "bin": shown_bin(st, t), "m": st["m"], "s": st["s"], "last_at": st["last_at"],
                      "n_eval": st["n_eval"], "added_at": st["added_at"]})
    bins = {"eprouver": 0, "insuffisant": 0, "satisfaisant": 0, "veille": 0, "maitrise": 0}
    for x in items:
        bins[x["bin"]] += 1
    ll = last_lesson(conn, uid)
    v = conn.execute("SELECT COUNT(*), SUM(success) FROM vocab_questions WHERE user_id = ? AND success IS NOT NULL",
                     (uid,)).fetchone()
    # accueil : temps de séance cumulé (durée réelle, arrêt prématuré compris), 3 items les plus faibles (mémoire
    # R(t) la plus basse, au moins 7 évaluations), 3 mots les plus durs (taux d'échec lissé, au moins un échec)
    secs = 0.0
    for r in conn.execute("SELECT * FROM sessions WHERE user_id = ? AND begun = 1", (uid,)):
        end = r["ended_at"] if r["status"] == "done" and r["ended_at"] else clock_now(r, t)
        secs += max(0.0, min(end, r["started_at"] + r["duration"]) - r["started_at"])
    # moyenne par jour depuis la création du compte (jour entamé compté, au moins un jour)
    created = conn.execute("SELECT created_at FROM users WHERE id = ?", (uid,)).fetchone()[0]
    days = max(1, math.ceil((t - created) / 86400))
    weak = sorted((x for x in items if x["n_eval"] >= 7), key=lambda x: x["r"])[:3]
    vs = vocab_stats(conn, uid)
    hard = sorted((k for k, (n, f) in vs.items() if f and k in VOCAB_BY_ID),
                  key=lambda k: -(vs[k][1] + 1) / (vs[k][0] + 2))[:3]
    return {"now": t, "items": items, "bins": bins, "last_lesson": LESSONS[ll] if ll >= 0 else None,
            "n_lessons": ll + 1, "vocab": {"n": v[0], "ok": v[1] or 0, "score": (v[1] or 0) / v[0] if v[0] else None},
            "seconds": secs, "per_day": secs / days, "weak": [{"id": x["id"], "r": x["r"]} for x in weak],
            "hard_vocab": [{"fr": VOCAB_BY_ID[k]["fr"], "he": VOCAB_BY_ID[k]["he"], "n": vs[k][0], "fails": vs[k][1]}
                           for k in hard]}


# ---------- séance ----------
# ---------- chronomètre : il ne tourne que lorsque l'élève est devant la séance ----------
# L'app signale toutes les 30 s que l'écran de séance est affiché (last_beat) et prévient quand l'élève le quitte
# (paused_at). Sans signal depuis plus de BEAT_GRACE secondes (navigateur fermé brutalement, ordinateur en veille),
# la séance est considérée en pause depuis le dernier signal. À la reprise, le début de la séance est décalé de la
# durée de la pause : le chronomètre repart où il s'était arrêté.
BEAT_GRACE = 75


def pause_point(s, t):
    """Instant où le chronomètre s'est arrêté, ou None s'il tourne."""
    if s["paused_at"] is not None:
        return s["paused_at"]
    if s["last_beat"] is not None and t - s["last_beat"] > BEAT_GRACE:
        return s["last_beat"]
    return None


def clock_now(s, t):
    """Heure de la séance : l'heure actuelle, figée pendant une pause."""
    p = pause_point(s, t)
    return t if p is None else min(t, p)


def pause(conn, uid, sid):
    s = conn.execute("SELECT * FROM sessions WHERE id = ? AND user_id = ?", (sid, uid)).fetchone()
    if not s or s["status"] != "main" or not s["begun"] or s["paused_at"] is not None:
        return
    conn.execute("UPDATE sessions SET paused_at = ? WHERE id = ? AND paused_at IS NULL",
                 (clock_now(s, now(conn, uid)), sid))


def resume(conn, uid, sid):
    """L'élève est (de retour) devant la séance : fin de la pause éventuelle, signal de présence."""
    s = conn.execute("SELECT * FROM sessions WHERE id = ? AND user_id = ?", (sid, uid)).fetchone()
    if not s or s["status"] != "main" or not s["begun"]:
        return
    t = now(conn, uid)
    # une seule requête : deux reprises simultanées (rechargement + signal, deux onglets) ne décalent le début
    # qu'une fois, la seconde trouve la pause déjà levée
    conn.execute("UPDATE sessions SET started_at = started_at + MAX(0, ? - COALESCE(paused_at, CASE WHEN ? - last_beat "
                 "> ? THEN last_beat END, ?)), paused_at = NULL, last_beat = ? WHERE id = ?",
                 (t, t, BEAT_GRACE, t, t, sid))


def active_session(conn, uid):
    return conn.execute("SELECT * FROM sessions WHERE user_id = ? AND status != 'done' ORDER BY id DESC LIMIT 1",
                        (uid,)).fetchone()


def start(conn, uid):
    t = now(conn, uid)
    cur = active_session(conn, uid)
    if cur:
        if cur["status"] == "main" and clock_now(cur, t) - cur["started_at"] < cur["duration"]:
            resume(conn, uid, cur["id"])
            return cur["id"], False
        close(conn, uid, cur["id"], interrupted=cur["status"] == "main")
    # begun = 0 : le prof présente d'abord le programme ; le chrono part au clic sur « Commencez! » (begin)
    sid = conn.execute("INSERT INTO sessions (user_id, started_at, status, duration, begun) "
                       "VALUES (?, ?, 'main', ?, 0)", (uid, t, D_SECONDS)).lastrowid
    # jauge remplie d'emblée (anciens items de veille sous 50 %, autres items sous 85 %, puis nouvelles leçons) ;
    # « revue » : nombre d'anciens items de veille au programme (plus de 3 : le prof l'annonce)
    intro = {"queue": [], "step": 0}
    _, back = fill(conn, uid, sid, intro, t, "debut")
    intro["revue"] = back
    if intro["queue"] and not intro["queue"][0].get("announce"):
        intro["queue"][0]["announce"] = "debut"
    sts = states(conn, uid)
    r_start = {it: r_of(st, t) for it, st in sts.items()}
    conn.execute("UPDATE sessions SET r_start = ?, intro = ? WHERE id = ?", (dumps(r_start), dumps(intro), sid))
    return sid, True


def begin(conn, uid, sid):
    """Clic sur « Commencez! » : le chrono de la séance part maintenant."""
    t = now(conn, uid)
    conn.execute("UPDATE sessions SET started_at = ?, last_beat = ?, begun = 1 WHERE id = ? AND user_id = ? "
                 "AND begun = 0", (t, t, sid, uid))


def programme(conn, s):
    """Programme présenté en début de séance : les items à introduire (nouveaux), puis ceux du pool (R < 50 %, puis
    50-85 %), chacun dans l'ordre du cours."""
    r_start, pool = json.loads(s["r_start"]), json.loads(s["pool"])
    intro = json.loads(s["intro"] or "{}")
    new = {it for g in intro.get("queue", []) for it in g["items"]}
    sts = states(conn, s["user_id"])
    groups = {"nouveau": [], "eprouver": [], "insuffisant": [], "satisfaisant": []}
    for it in ITEM_ORDER:
        if it in new:
            groups["nouveau"].append(it)
        elif it in pool:
            back = it in sts and sts[it]["mastered"] and r_start.get(it, 0.0) < SEUIL_RETOUR
            groups["eprouver" if back else bin_of(r_start.get(it, 0.0))].append(it)
    return groups


def basket(conn, uid, s, t):
    """Corbeille : les items que le prof cherche encore à faire réviser dans la séance, à l'instant t. Nouveaux = en
    file d'introduction (leçon ajoutée, fiche pas encore présentée) ; puis les items du pool selon leur bac actuel
    (insuffisant < 50 %, à éprouver compris ; satisfaisant 50-85 %), hors items arrêtés pour la séance ou passés en
    maîtrise / veille."""
    pool, stopped = json.loads(s["pool"]), set(json.loads(s["stopped"] or "[]"))
    new = {it for g in json.loads(s["intro"] or "{}").get("queue", []) for it in g["items"]}
    groups = {"nouveau": [], "insuffisant": [], "satisfaisant": []}
    for it in ITEM_ORDER:
        if it in new:
            groups["nouveau"].append(it)
        elif it in pool and it not in stopped:
            st = conn.execute("SELECT * FROM item_state WHERE user_id = ? AND item_id = ?", (uid, it)).fetchone()
            b = item_bin(dict(st), t) if st else "insuffisant"
            if b in groups:
                groups[b].append(it)
    return groups


def item_stats(conn, uid, sid, t):
    """Pour le programme de la séance : {item: [évaluations dans la séance, somme des notes, R(t) actuel]}, pour les
    items évalués dans la séance ou présents dans le programme."""
    ev = {r[0]: [r[1], r[2] or 0] for r in conn.execute(
        "SELECT item_id, COUNT(*), SUM(success) FROM evaluations WHERE session_id = ? AND user_id = ? GROUP BY item_id",
        (sid, uid))}
    out = {}
    for st in conn.execute("SELECT * FROM item_state WHERE user_id = ?", (uid,)):
        n, ok = ev.get(st["item_id"], [0, 0])
        out[st["item_id"]] = [n, ok, round(r_of(dict(st), t), 3)]
    return out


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
            "remaining": max(0.0, s["duration"] - (clock_now(s, t) - s["started_at"])) if begun else s["duration"],
            "begun": begun, "programme": None if begun else programme(conn, s), "basket": basket(conn, uid, s, t),
            "item_stats": item_stats(conn, uid, sid, t),
            "revue": json.loads(s["intro"] or "{}").get("revue", 0) > 3,
            "next_lesson": intro_info(conn, uid, sid),
            "lessons_added": json.loads(s["lessons_added"]),
            "n_done": len(ex), "n_ok": sum(r[0] for r in ex), "n_ko": sum(1 for r in ex if not r[0]),
            "n_vocab": vq[0], "n_vocab_ok": vq[1] or 0,
            # score de la séance : somme des notes (exercices 0 / 0,5 / 1, vocabulaire 0 / 1) sur le maximum possible
            "score": sum(r[0] for r in ex) + (vq[1] or 0), "score_max": len(ex) + vq[0],
            "pool": {"insuffisant": sum(1 for b in pool.values() if b == "insuffisant"),
                     "satisfaisant": sum(1 for b in pool.values() if b == "satisfaisant"),
                     "termine": sum(1 for b in pool.values() if b in ("stoppe", "maitrise", "veille"))}}


def pending_exercise(conn, sid):
    # un exercice passé sans note (mode IA) a une date de réponse mais pas de note : il n'est plus en attente
    return conn.execute("SELECT * FROM exercises WHERE session_id = ? AND result IS NULL AND answered_at IS NULL "
                        "ORDER BY id DESC LIMIT 1", (sid,)).fetchone()


SEUIL_BOUCLE = 0.75


def current_bin(conn, uid, it, t):
    st = conn.execute("SELECT * FROM item_state WHERE user_id = ? AND item_id = ?", (uid, it)).fetchone()
    return item_bin(st, t) if st else "insuffisant"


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

    Le bac d'un item est recalculé avant chaque tirage à partir de R(t) : R ≥ 85 % (ou en veille : déjà maîtrisé et
    encore ≥ 50 %) → l'item n'est plus ciblé ;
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
        if it not in stopped and b not in ("maitrise", "veille"):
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
                # place libérée : l'item suivant de la liste de priorité entre dans la séance
                for x in maybe_fill(conn, uid, sid):
                    pool[x] = current_bin(conn, uid, x, t)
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
    # veille : l'item l'a quittée s'il est passé sous 50 % ; il y entre (ou y reste) en atteignant 85 %
    mastered = int(m >= SEUIL_MAITRISE or (bool(st["mastered"]) and r_of(st, t) >= SEUIL_RETOUR))
    conn.execute("UPDATE item_state SET m = ?, s = ?, last_at = ?, n_eval = n_eval + 1, mastered = ? "
                 "WHERE user_id = ? AND item_id = ?",
                 (m, s, t, mastered, uid, item))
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
    maybe_fill(conn, uid, sid)


def skip(conn, uid, sid, eid=None, qid=None):
    """Mode IA (maquette) : passe l'exercice ou la question de vocabulaire en attente sans note. Aucune évaluation,
    aucune métrique modifiée ; la ligne garde une date de réponse sans note (hors scores, hors étapes revues)."""
    t = now(conn, uid)
    if eid is not None:
        conn.execute("UPDATE exercises SET answered_at = ? WHERE id = ? AND session_id = ? AND user_id = ? "
                     "AND result IS NULL AND answered_at IS NULL", (t, eid, sid, uid))
    if qid is not None:
        conn.execute("UPDATE vocab_questions SET answered_at = ? WHERE id = ? AND session_id = ? AND user_id = ? "
                     "AND success IS NULL AND answered_at IS NULL", (t, qid, sid, uid))


def transitions(conn, uid, t):
    """Changements de bac de chaque item, du plus ancien au plus récent : ajout (entrée en insuffisant), évaluations,
    et passages sous 85 % ou sous 50 % dus à l'oubli entre deux évaluations (instants calculés à partir de M et S).
    Bacs affichés : eprouver, insuffisant, satisfaisant, maitrise, veille. [{at, item, from, to, cause}]"""
    def shown(r, mastered):
        return "eprouver" if mastered and r < SEUIL_RETOUR else bin_state(r, mastered)

    out = []
    for st in conn.execute("SELECT item_id, added_at FROM item_state WHERE user_id = ?", (uid,)).fetchall():
        it = st["item_id"]
        cur = "insuffisant"
        out.append({"at": st["added_at"], "item": it, "from": None, "to": cur, "cause": "ajout"})
        m = s_ = last = None
        mastered = False

        def decay(until):
            """Passages de seuil par l'oubli entre la dernière évaluation et until."""
            nonlocal cur
            if last is None:
                return
            for th in (SEUIL_MAITRISE, SEUIL_RETOUR):
                if m <= th:
                    continue
                x = last + DAY * s_ * math.log(th / m) / math.log(RHO)
                if last < x < until:
                    b = shown(recall(m, s_, last, x + 1), mastered)
                    if b != cur:
                        out.append({"at": x, "item": it, "from": cur, "to": b, "cause": "oubli"})
                        cur = b

        for e in conn.execute("SELECT at, m, s FROM evaluations WHERE user_id = ? AND item_id = ? ORDER BY at, id",
                              (uid, it)).fetchall():
            decay(e["at"])
            r_before = recall(m, s_, last, e["at"]) if last is not None else 0.0
            mastered = e["m"] >= SEUIL_MAITRISE or (mastered and r_before >= SEUIL_RETOUR)
            m, s_, last = e["m"], e["s"], e["at"]
            b = shown(m, mastered)
            if b != cur:
                out.append({"at": e["at"], "item": it, "from": cur, "to": b, "cause": "evaluation"})
                cur = b
        decay(t)
    out.sort(key=lambda x: (x["at"], x["item"]))
    return out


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
    return conn.execute("SELECT * FROM vocab_questions WHERE session_id = ? AND success IS NULL "
                        "AND answered_at IS NULL ORDER BY id DESC LIMIT 1", (sid,)).fetchone()


def vocab_due(conn, sid):
    """Vrai après 3 exercices classiques répondus depuis la dernière question de vocabulaire (ou le début)."""
    last = conn.execute("SELECT MAX(answered_at) FROM vocab_questions WHERE session_id = ?", (sid,)).fetchone()[0]
    n = conn.execute("SELECT COUNT(*) FROM exercises WHERE session_id = ? AND answered_at > ?",
                     (sid, last or 0)).fetchone()[0]
    return n >= VOCAB_EVERY


# ---------- lecture ----------
# Le prof suit les items en cours (50-85 %, hors veille). Dès qu'il y en a au moins deux, il peut faire lire un texte
# (deux lectures au plus par séance, jamais pendant l'introduction d'une fiche, au moins READ_EVERY exercices classiques
# répondus depuis le début de la séance ou la lecture précédente). Il tire un item en cours, puis un texte d'une leçon
# ouverte qui le contient (poids : occurrences de l'item × nouveauté du texte, voir texts.draw). Si aucun texte ne
# contient d'item en cours : items insuffisants, puis en veille, puis maîtrisés. La lecture n'est pas évaluée.
READ_MAX = 2
READ_EVERY = 6


def pending_reading(conn, sid):
    return conn.execute("SELECT * FROM readings WHERE session_id = ? AND done_at IS NULL ORDER BY id DESC LIMIT 1",
                        (sid,)).fetchone()


def proposed_texts(conn, uid):
    """Nombre de fois où chaque texte a été proposé à l'élève : {leçon: n}."""
    return {r[0]: r[1] for r in conn.execute("SELECT lesson, COUNT(*) FROM readings WHERE user_id = ? GROUP BY lesson",
                                             (uid,))}


def practice_items(conn, uid, t):
    """Items à réviser (sous 85 %, hors veille) : ceux que la lecture surligne."""
    return {it for it, st in states(conn, uid).items() if to_practice(st, t)}


def reading_due(conn, uid, sid, t):
    rs = conn.execute("SELECT COUNT(*), MAX(done_at) FROM readings WHERE session_id = ?", (sid,)).fetchone()
    if rs[0] >= READ_MAX:
        return False
    n = conn.execute("SELECT COUNT(*) FROM exercises WHERE session_id = ? AND answered_at > ?",
                     (sid, rs[1] or 0)).fetchone()[0]
    if n < READ_EVERY:
        return False
    sts = states(conn, uid)
    return sum(1 for it, st in sts.items() if ITEMS[it]["type"] in texts.TYPES
               and item_bin(st, t) == "satisfaisant") >= 2


def draw_reading(conn, uid, sid, t, rng=random):
    sts = states(conn, uid)
    tiers = [[it for it, st in sts.items() if ITEMS[it]["type"] in texts.TYPES and item_bin(st, t) == b]
             for b in ("satisfaisant", "insuffisant", "veille", "maitrise")]
    # jamais deux fois le même texte dans une séance
    done = {r[0] for r in conn.execute("SELECT lesson FROM readings WHERE session_id = ?", (sid,))}
    got = texts.draw(tiers, last_lesson(conn, uid), proposed_texts(conn, uid), rng, done)
    if not got:
        return None
    it, l = got
    return conn.execute("INSERT INTO readings (user_id, session_id, lesson, item_id, created_at) "
                        "VALUES (?, ?, ?, ?, ?)", (uid, sid, l, it, t)).lastrowid


def reading_view(conn, uid, rid):
    r = conn.execute("SELECT * FROM readings WHERE id = ?", (rid,)).fetchone()
    # surlignés : les items à réviser, et toujours l'item ciblé (même s'il a été tiré en repli, en veille ou maîtrisé)
    return {"id": r["id"], "item": r["item_id"],
            **texts.view(r["lesson"], practice_items(conn, uid, now(conn, uid)) | {r["item_id"]})}


def reading_done(conn, uid, sid, rid):
    """« J'ai lu, continuer » : la lecture est terminée."""
    conn.execute("UPDATE readings SET done_at = ? WHERE id = ? AND session_id = ? AND user_id = ? AND done_at IS NULL",
                 (now(conn, uid), rid, sid, uid))


def next_question(conn, uid, sid):
    """Question suivante de la séance : ('exercise', id), ('vocab', id), ('reading', id) ou None. Une question de
    vocabulaire tous les 3 exercices classiques ; quand il n'y a plus d'exercice classique, le vocabulaire
    s'enchaîne. Une lecture quand elle est due (voir reading_due), hors introduction."""
    q = pending_vocab(conn, sid)
    if q:
        return "vocab", q["id"]
    st = intro_step(conn, uid, sid)  # processus d'introduction en cours : il passe avant tout le reste
    if st:
        return st
    ex = pending_exercise(conn, sid)
    if ex:
        return "exercise", ex["id"]
    rd = pending_reading(conn, sid)
    if rd:
        return "reading", rd["id"]
    if reading_due(conn, uid, sid, now(conn, uid)):
        rid = draw_reading(conn, uid, sid, now(conn, uid))
        if rid:
            return "reading", rid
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
            "success": r["success"], "roots": exercises.word_root(v["he"], v["fr"])}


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
                 (min(clock_now(s, t), s["started_at"] + s["duration"]) if interrupted else t, int(interrupted),
                  sid))
    sts = states(conn, uid)
    rc = recap(conn, sid)
    # Devoirs : fiches des items insuffisants (R < 50 %) pratiqués dans la séance avec moins de 50 % de réussite. Un
    # item insuffisant non pratiqué dans la séance ne reçoit pas de devoir. Les fiches des nouveaux items sont lues
    # pendant le processus d'introduction, en séance.
    rate = {x["id"]: x["ok"] / x["n"] for x in rc if x["n"]}
    weak = [it for it in ITEM_ORDER if it in sts and it in rate and r_of(sts[it], t) < SEUIL_SATISFAISANT
            and rate[it] < SEUIL_SATISFAISANT]
    nxt = lessons_to_add(last_lesson(conn, uid), below_count(sts, t))
    devoirs = [{"item": it, "raison": "insuffisant"} for it in weak]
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
