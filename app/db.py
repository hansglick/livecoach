"""Base SQLite. Chemin : variable DB_PATH (sur Render, un disque monté), sinon prof.sqlite3 à la racine du repo."""
import json
import os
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
  added_at REAL NOT NULL, n_eval INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, item_id));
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
CREATE INDEX IF NOT EXISTS idx_eval_user ON evaluations(user_id, item_id, at);
CREATE INDEX IF NOT EXISTS idx_ex_session ON exercises(session_id);
"""


def connect():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init():
    d = os.path.dirname(DB_PATH)
    if d:
        os.makedirs(d, exist_ok=True)
    with connect() as conn:
        conn.executescript(SCHEMA)


def dumps(x):
    return json.dumps(x, ensure_ascii=False)
