"""Base SQLite. Chemin : variable DB_PATH (sur Render, un disque monté), sinon prof.sqlite3 à la racine du repo."""
import json
import os
import re
import sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.environ.get("DB_PATH") or os.path.join(ROOT, "prof.sqlite3")

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, pseudo TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, salt TEXT NOT NULL,
  created_at REAL NOT NULL, clock_offset_days REAL NOT NULL DEFAULT 0, last_lesson INTEGER NOT NULL DEFAULT -1);
CREATE TABLE IF NOT EXISTS tokens (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS user_lessons (
  user_id INTEGER NOT NULL, lesson_idx INTEGER NOT NULL, added_at REAL NOT NULL, session_id INTEGER,
  PRIMARY KEY (user_id, lesson_idx));
CREATE TABLE IF NOT EXISTS item_state (
  user_id INTEGER NOT NULL, item_id TEXT NOT NULL, m REAL NOT NULL, s REAL NOT NULL, last_at REAL,
  added_at REAL NOT NULL, n_eval INTEGER NOT NULL DEFAULT 0, mastered INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, item_id));
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, started_at REAL NOT NULL, ended_at REAL,
  status TEXT NOT NULL, duration REAL NOT NULL, lessons_added TEXT NOT NULL DEFAULT '[]',
  r_start TEXT NOT NULL DEFAULT '{}', pool TEXT NOT NULL DEFAULT '{}', interrupted INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS exercises (
  id INTEGER PRIMARY KEY, session_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at REAL NOT NULL,
  item_id TEXT NOT NULL, kind TEXT NOT NULL, sentence_id TEXT NOT NULL, payload TEXT NOT NULL,
  result INTEGER, answered_at REAL);
CREATE TABLE IF NOT EXISTS evaluations (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, item_id TEXT NOT NULL, session_id INTEGER, exercise_id INTEGER,
  at REAL NOT NULL, success INTEGER NOT NULL, kind TEXT NOT NULL, target INTEGER NOT NULL, m REAL NOT NULL,
  s REAL NOT NULL);
CREATE TABLE IF NOT EXISTS vocab_questions (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, session_id INTEGER NOT NULL, element_id TEXT NOT NULL,
  draw TEXT NOT NULL, success INTEGER, answered_at REAL);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, session_id INTEGER, at REAL NOT NULL, kind TEXT NOT NULL,
  title TEXT NOT NULL, body TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS readings (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, session_id INTEGER NOT NULL, lesson TEXT NOT NULL,
  item_id TEXT NOT NULL, created_at REAL NOT NULL, done_at REAL);
CREATE TABLE IF NOT EXISTS level_saves (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, at REAL NOT NULL, last_lesson INTEGER NOT NULL,
  lessons TEXT NOT NULL, items TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_eval_user ON evaluations(user_id, item_id, at);
CREATE INDEX IF NOT EXISTS idx_ex_session ON exercises(session_id);
"""


def connect():
    # FastAPI peut ouvrir la connexion (dépendance) et la fermer dans deux threads différents du pool : une connexion
    # ne sert qu'à une requête à la fois, le contrôle de thread de sqlite3 peut donc être levé.
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init():
    d = os.path.dirname(DB_PATH)
    if d:
        os.makedirs(d, exist_ok=True)
    with connect() as conn:
        conn.executescript(SCHEMA)
        add_columns(conn)
        merge_interrogatifs(conn)


def add_columns(conn):
    """Colonnes ajoutées après la création des bases existantes."""
    for table, col, decl in (("exercises", "retry_of", "INTEGER"),
                             ("sessions", "stopped", "TEXT NOT NULL DEFAULT '[]'"),
                             ("sessions", "begun", "INTEGER NOT NULL DEFAULT 1"),
                             ("sessions", "intro", "TEXT NOT NULL DEFAULT '{}'"),
                             ("item_state", "mastered", "INTEGER NOT NULL DEFAULT 0"),
                             ("sessions", "paused_at", "REAL"), ("sessions", "last_beat", "REAL")):
        if col not in [r[1] for r in conn.execute(f"PRAGMA table_info({table})")]:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {decl}")
            if col == "mastered":
                backfill_mastered(conn)


def backfill_mastered(conn):
    """Rejoue l'historique des évaluations : un item atteint la maîtrise à 85 % et la perd s'il passe sous 50 %."""
    from .tracking import SEUIL_MAITRISE, SEUIL_RETOUR, recall
    for st in conn.execute("SELECT user_id, item_id FROM item_state").fetchall():
        flag, prev = False, None
        for e in conn.execute("SELECT at, m, s FROM evaluations WHERE user_id = ? AND item_id = ? ORDER BY at, id",
                              (st["user_id"], st["item_id"])).fetchall():
            if flag and prev and recall(prev["m"], prev["s"], prev["at"], e["at"]) < SEUIL_RETOUR:
                flag = False
            flag = flag or e["m"] >= SEUIL_MAITRISE
            prev = e
        if flag:
            conn.execute("UPDATE item_state SET mastered = 1 WHERE user_id = ? AND item_id = ?",
                         (st["user_id"], st["item_id"]))


def merge_interrogatifs(conn):
    """Migration : les 9 items « interrogatif:<famille> » deviennent un seul item « interrogatif ». Les évaluations
    sont regroupées et M, S rejoués dans l'ordre chronologique."""
    from .tracking import M_INITIAL, S_INITIAL, update
    fam = "item_id LIKE 'interrogatif:%'"
    users = [r[0] for r in conn.execute(f"SELECT DISTINCT user_id FROM item_state WHERE {fam}")]
    for uid in users:
        added = conn.execute(f"SELECT MIN(added_at) FROM item_state WHERE user_id = ? AND {fam}", (uid,)).fetchone()[0]
        for table in ("evaluations", "exercises"):
            conn.execute(f"UPDATE {table} SET item_id = 'interrogatif' WHERE user_id = ? AND {fam}", (uid,))
        m, s, last = M_INITIAL, S_INITIAL, None
        evs = conn.execute("SELECT id, at, success FROM evaluations WHERE user_id = ? AND item_id = 'interrogatif' "
                           "ORDER BY at, id", (uid,)).fetchall()
        for e in evs:
            m, s = update(m, s, last, bool(e["success"]), e["at"])
            last = e["at"]
            conn.execute("UPDATE evaluations SET m = ?, s = ? WHERE id = ?", (m, s, e["id"]))
        conn.execute("DELETE FROM item_state WHERE user_id = ? AND item_id LIKE 'interrogatif%'", (uid,))
        conn.execute("INSERT INTO item_state (user_id, item_id, m, s, last_at, added_at, n_eval) "
                     "VALUES (?, 'interrogatif', ?, ?, ?, ?, ?)", (uid, m, s, last, added, len(evs)))
        for ss in conn.execute("SELECT id, r_start, pool FROM sessions WHERE user_id = ?", (uid,)).fetchall():
            r, pool = json.loads(ss["r_start"]), json.loads(ss["pool"])
            fam_r = [v for k, v in r.items() if k.startswith("interrogatif:")]
            fam_b = [v for k, v in pool.items() if k.startswith("interrogatif:")]
            r = {k: v for k, v in r.items() if not k.startswith("interrogatif:")}
            pool = {k: v for k, v in pool.items() if not k.startswith("interrogatif:")}
            if fam_r:
                r["interrogatif"] = sum(fam_r) / len(fam_r)
            if fam_b:
                pool["interrogatif"] = "insuffisant" if "insuffisant" in fam_b else fam_b[0]
            conn.execute("UPDATE sessions SET r_start = ?, pool = ? WHERE id = ?", (dumps(r), dumps(pool), ss["id"]))
        for table, col in (("messages", "body"), ("exercises", "payload")):
            for row in conn.execute(f"SELECT id, {col} FROM {table} WHERE user_id = ?", (uid,)).fetchall():
                if "interrogatif:" in row[col]:
                    x = _merge_items(json.loads(re.sub(r'"interrogatif:[a-z-]+"', '"interrogatif"', row[col])))
                    conn.execute(f"UPDATE {table} SET {col} = ? WHERE id = ?", (dumps(x), row["id"]))


def _merge_items(x):
    """Après fusion des familles : supprime les doublons d'une liste (entrées {"item": ...} ou identifiants)."""
    if isinstance(x, dict):
        return {k: _merge_items(v) for k, v in x.items()}
    if isinstance(x, list):
        seen, out = set(), []
        for v in x:
            key = v["item"] if isinstance(v, dict) and "item" in v else v if isinstance(v, str) else None
            if key is not None:
                if key in seen:
                    continue
                seen.add(key)
            out.append(_merge_items(v))
        return out
    return x


def dumps(x):
    return json.dumps(x, ensure_ascii=False)
