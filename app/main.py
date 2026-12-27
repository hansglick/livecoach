"""API du prof d'hébreu et pages statiques (web/)."""
import hashlib
import json
import os
import re
import secrets
import time
import urllib.parse
import urllib.request
from collections import OrderedDict

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import db, prof, texts, tracking
from .course import CREATION, ITEMS, LESSONS, LI, SENSES, SENTENCES, VOCAB_BY_ID
from .exercises import root_ends

ROOT = db.ROOT
WEB = os.path.join(ROOT, "web")
# Outils de développement (horloge simulée) : actifs en local, sur Render seulement avec DEV_TOOLS=1.
DEV = os.environ.get("DEV_TOOLS", "0" if os.environ.get("RENDER") else "1") == "1"

app = FastAPI(title="Prof d'hébreu")


@app.middleware("http")
async def no_stale_files(request, call_next):
    """Pages et fichiers (app.js, style.css…) : le navigateur revérifie à chaque chargement, pour ne jamais afficher
    une ancienne version gardée en cache."""
    resp = await call_next(request)
    if not request.url.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-cache"
    return resp
db.init()


def conn():
    c = db.connect()
    try:
        yield c
        c.commit()
    finally:
        c.close()


def hash_pin(pin, salt):
    return hashlib.pbkdf2_hmac("sha256", pin.encode(), bytes.fromhex(salt), 100_000).hex()


def user_id(authorization: str = Header(default=""), c=Depends(conn)):
    tok = authorization.removeprefix("Bearer ").strip()
    r = c.execute("SELECT user_id FROM tokens WHERE token = ?", (tok,)).fetchone() if tok else None
    if not r:
        raise HTTPException(401, "Non connecté")
    return r[0]


class Cred(BaseModel):
    pseudo: str
    pin: str


def check(cred):
    p = cred.pseudo.strip()
    if not p or len(p) > 40:
        raise HTTPException(400, "Identifiant invalide")
    if not re.fullmatch(r"\d{4}", cred.pin):
        raise HTTPException(400, "Le code PIN doit comporter 4 chiffres")
    return p


def new_token(c, uid):
    tok = secrets.token_urlsafe(32)
    c.execute("INSERT INTO tokens VALUES (?, ?, ?)", (tok, uid, time.time()))
    return tok


@app.post("/api/register")
def register(cred: Cred, c=Depends(conn)):
    p = check(cred)
    if c.execute("SELECT 1 FROM users WHERE pseudo = ?", (p,)).fetchone():
        raise HTTPException(409, "Cet identifiant existe déjà")
    salt = secrets.token_hex(16)
    uid = c.execute("INSERT INTO users (pseudo, pin_hash, salt, created_at) VALUES (?, ?, ?, ?)",
                    (p, hash_pin(cred.pin, salt), salt, time.time())).lastrowid
    return {"token": new_token(c, uid), "pseudo": p}


@app.post("/api/login")
def login(cred: Cred, c=Depends(conn)):
    p = check(cred)
    r = c.execute("SELECT * FROM users WHERE pseudo = ?", (p,)).fetchone()
    if not r or hash_pin(cred.pin, r["salt"]) != r["pin_hash"]:
        raise HTTPException(401, "Identifiant ou code PIN incorrect")
    return {"token": new_token(c, r["id"]), "pseudo": p}


@app.post("/api/logout")
def logout(authorization: str = Header(default=""), c=Depends(conn)):
    c.execute("DELETE FROM tokens WHERE token = ?", (authorization.removeprefix("Bearer ").strip(),))
    return {}


@app.get("/api/me")
def me(uid=Depends(user_id), c=Depends(conn)):
    r = c.execute("SELECT pseudo, clock_offset_days FROM users WHERE id = ?", (uid,)).fetchone()
    a, t = prof.active_session(c, uid), prof.now(c, uid)
    # séance commencée, non arrêtée, dont le temps n'est pas écoulé (une séance expirée n'est close qu'au retour
    # dans la séance : l'accueil ne la propose plus) ; durée déjà effectuée, pauses exclues
    done = max(0.0, prof.clock_now(a, t) - a["started_at"]) if a and a["begun"] else None
    live = done is not None and (a["status"] != "main" or done < a["duration"])
    return {"pseudo": r["pseudo"], "dev": DEV, "offset_days": r["clock_offset_days"], "now": t,
            "active_session": a["id"] if live else None, "active_seconds": done if live else None,
            "active_remaining": max(0.0, a["duration"] - done) if live else None}


@app.get("/api/course")
def course():
    return {"lessons": LESSONS, "items": list(ITEMS.values()), "senses": SENSES,
            "constants": {k: getattr(tracking, k) for k in ("ALPHA", "GAMMA", "DELTA", "S_MIN", "S_MAX", "S_INITIAL",
                                                             "RHO", "SEUIL_SATISFAISANT", "SEUIL_MAITRISE")},
            "params": {"MAXIP": prof.MAXIP, "D": prof.D_SECONDS}}


class Days(BaseModel):
    days: float


class Level(BaseModel):
    lesson: str


# changer de niveau : repartir du début d'un chapitre (leçons précédentes ouvertes, leurs items acquis)
@app.post("/api/level")
def level(a: Level, uid=Depends(user_id), c=Depends(conn)):
    try:
        n = prof.set_level(c, uid, a.lesson)
    except ValueError as e:
        raise HTTPException(400, str(e))
    ll = prof.last_lesson(c, uid)
    return {"items": n, "last_lesson": prof.LESSONS[ll] if ll >= 0 else None}


class Restore(BaseModel):
    id: int


# sauvegardes de l'état de l'élève, prises avant chaque changement de niveau ; retour à l'une d'elles
@app.get("/api/level/saves")
def level_saves(uid=Depends(user_id), c=Depends(conn)):
    return prof.list_saves(c, uid)


@app.post("/api/level/restore")
def level_restore(a: Restore, uid=Depends(user_id), c=Depends(conn)):
    try:
        prof.restore_state(c, uid, a.id)
    except ValueError as e:
        raise HTTPException(404, str(e))
    ll = prof.last_lesson(c, uid)
    return {"last_lesson": prof.LESSONS[ll] if ll >= 0 else None}


@app.post("/api/dev/advance")
def advance(d: Days, uid=Depends(user_id), c=Depends(conn)):
    if not DEV:
        raise HTTPException(403, "Outils de développement désactivés")
    c.execute("UPDATE users SET clock_offset_days = clock_offset_days + ? WHERE id = ?", (d.days, uid))
    return me(uid, c)


@app.get("/api/state")
def state(uid=Depends(user_id), c=Depends(conn)):
    return prof.summary(c, uid)


@app.get("/api/history")
def history(uid=Depends(user_id), c=Depends(conn)):
    ev = [dict(r) for r in c.execute("SELECT item_id, at, success, kind, target, m, s, session_id FROM evaluations "
                                     "WHERE user_id = ? ORDER BY at, id", (uid,))]
    ss = [{"id": r["id"], "started_at": r["started_at"], "r_start": json.loads(r["r_start"])}
          for r in c.execute("SELECT * FROM sessions WHERE user_id = ? ORDER BY id", (uid,))]
    vq = [{"element": r["element_id"], "at": r["answered_at"], "success": r["success"], "session_id": r["session_id"],
           "fr": VOCAB_BY_ID[r["element_id"]]["fr"], "he": VOCAB_BY_ID[r["element_id"]]["he"],
           "lesson": VOCAB_BY_ID[r["element_id"]]["lesson"]}
          for r in c.execute("SELECT * FROM vocab_questions WHERE user_id = ? AND success IS NOT NULL "
                             "ORDER BY answered_at, id", (uid,))]
    return {"evaluations": ev, "sessions": ss, "vocab": vq, "state": prof.summary(c, uid),
            "transitions": prof.transitions(c, uid, prof.now(c, uid)),
            "texts": texts.listing(prof.last_lesson(c, uid), prof.proposed_texts(c, uid))}


# ---------- séance ----------
def answer_of(row, p):
    """Réponse possible montrée après Réussite / Échec, pour les créations et le focus de traduction (concept) : la
    phrase du cours dont l'exercice est tiré, et sa traduction (traduction pure : la phrase française proposée)."""
    if (p.get("answer") or {}).get("he"):  # focus « poser une question » : la question du cours
        return p["answer"]
    sid = row["sentence_id"]
    translation = row["kind"] == "focus" and p.get("fr") and not p.get("he")
    if (row["kind"] != "creation" and not translation) or sid not in SENTENCES:
        return None
    fr = (CREATION.get(sid) or {}).get("fr") if p.get("sub") == "trad" else None
    return {"he": SENTENCES[sid]["he"], "fr": fr or SENTENCES[sid]["fr"], "roots": root_ends(sid)}


def exercise_view(c, row, sid):
    p = json.loads(row["payload"])
    sent = row["sentence_id"]
    # astérisque après les mots de vocabulaire et les verbes référencés dont la racine est référencée (phrase du cours)
    roots = root_ends(sent) if p.get("he") and p["he"] == (SENTENCES.get(sent) or {}).get("he") else []
    return {"id": row["id"], **p, "roots": roots, "answer": answer_of(row, p),  # après **p : remplace la réponse brute
            "counts": prof.item_session_counts(c, sid, row["item_id"])}


def session_payload(c, uid, sid):
    v = prof.session_view(c, uid, sid)
    if v["status"] == "main" and not v["begun"]:
        v["exercise"] = None
    elif v["status"] == "main":
        # exercices classiques entrelacés avec le vocabulaire (une question tous les 3 exercices)
        nq = prof.next_question(c, uid, sid)
        v["exercise"] = v["vocab_q"] = v["intro_q"] = v["reading_q"] = None
        if nq and nq[0] == "exercise":
            row = c.execute("SELECT * FROM exercises WHERE id = ?", (nq[1],)).fetchone()
            v["exercise"] = exercise_view(c, row, sid)
            v["exercise"]["intro"] = prof.intro_position(c, sid, nq[1])  # rang 1-3 dans l'introduction, sinon None
        elif nq and nq[0] == "fiche":
            v["intro_q"] = nq[1]
        elif nq and nq[0] == "reading":
            v["reading_q"] = prof.reading_view(c, uid, nq[1])
        elif nq:
            v["vocab_q"] = prof.vocab_view(c.execute("SELECT * FROM vocab_questions WHERE id = ?", (nq[1],)).fetchone())
    else:
        v["recap"] = prof.recap(c, sid)
        v["vocab"] = prof.vocab_list(c, sid)
    return v


# Lecture à voix haute : endpoint non officiel de Google Translate (gratuit, sans clé ; ~200 caractères au plus),
# relayé par le serveur pour les élèves connectés. Petit cache en mémoire.
GOOGLE_TTS_URL = "https://translate.google.com/translate_tts"
TTS_CACHE: "OrderedDict[str, bytes]" = OrderedDict()


@app.get("/api/tts")
def tts(text: str, uid=Depends(user_id)):
    text = text.strip()[:200]
    if not text:
        raise HTTPException(400, "Texte vide")
    if text not in TTS_CACHE:
        q = urllib.parse.urlencode({"ie": "UTF-8", "q": text, "tl": "he", "client": "tw-ob"})
        req = urllib.request.Request(f"{GOOGLE_TTS_URL}?{q}", headers={"User-Agent": "Mozilla/5.0"})
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                TTS_CACHE[text] = r.read()
        except Exception:
            raise HTTPException(502, "Échec de la synthèse vocale")
        while len(TTS_CACHE) > 500:
            TTS_CACHE.popitem(last=False)
    TTS_CACHE.move_to_end(text)
    return Response(content=TTS_CACHE[text], media_type="audio/mpeg")


@app.post("/api/session/start")
def session_start(uid=Depends(user_id), c=Depends(conn)):
    sid, new = prof.start(c, uid)
    return {**session_payload(c, uid, sid), "new": new}


@app.post("/api/session/{sid}/begin")
def session_begin(sid: int, uid=Depends(user_id), c=Depends(conn)):
    prof.begin(c, uid, sid)
    return session_payload(c, uid, sid)


# chronomètre : l'élève quitte l'écran de séance (pause) ; il y est (signal toutes les 30 s, ou retour : reprise)
@app.post("/api/session/{sid}/pause")
def session_pause(sid: int, uid=Depends(user_id), c=Depends(conn)):
    prof.pause(c, uid, sid)
    return {"ok": True}


@app.post("/api/session/{sid}/beat")
def session_beat(sid: int, uid=Depends(user_id), c=Depends(conn)):
    prof.resume(c, uid, sid)
    v = prof.session_view(c, uid, sid)
    return {"remaining": v["remaining"], "status": v["status"]}


class Answer(BaseModel):
    exercise_id: int
    success: bool
    hinted: bool = False  # l'élève a demandé l'aide (ampoule) : une réussite vaut 0,5


@app.post("/api/session/{sid}/answer")
def session_answer(sid: int, a: Answer, uid=Depends(user_id), c=Depends(conn)):
    prof.answer(c, uid, sid, a.exercise_id, a.success, a.hinted)
    return session_payload(c, uid, sid)


class Skip(BaseModel):
    exercise_id: int | None = None
    question_id: int | None = None


# mode IA (maquette) : passer à la suite sans note ni métrique modifiée
@app.post("/api/session/{sid}/skip")
def session_skip(sid: int, a: Skip, uid=Depends(user_id), c=Depends(conn)):
    prof.skip(c, uid, sid, a.exercise_id, a.question_id)
    return session_payload(c, uid, sid)


# étapes déjà passées de la séance, dans l'ordre, pour les revoir (consultation seule : rien n'est réévalué)
@app.get("/api/session/{sid}/past")
def session_past(sid: int, uid=Depends(user_id), c=Depends(conn)):
    if not c.execute("SELECT 1 FROM sessions WHERE id = ? AND user_id = ?", (sid, uid)).fetchone():
        raise HTTPException(404)
    steps = []
    for row in c.execute("SELECT * FROM exercises WHERE session_id = ? AND result IS NOT NULL", (sid,)).fetchall():
        v = exercise_view(c, row, sid)
        v["intro"] = None
        steps.append({"at": row["answered_at"], "type": "exercise", "exercise": v, "result": row["result"]})
    for row in c.execute("SELECT * FROM vocab_questions WHERE session_id = ? AND success IS NOT NULL",
                         (sid,)).fetchall():
        steps.append({"at": row["answered_at"], "type": "vocab", "vocab_q": prof.vocab_view(row),
                      "result": 1.0 if row["success"] else 0.0})
    for row in c.execute("SELECT * FROM readings WHERE session_id = ? AND done_at IS NOT NULL", (sid,)).fetchall():
        steps.append({"at": row["done_at"], "type": "reading", "reading_q": prof.reading_view(c, uid, row["id"])})
    for x in prof.get_intro(c, sid).get("seen", []):
        steps.append({"at": x["at"], "type": "fiche", "intro_q": x["q"]})
    steps.sort(key=lambda x: x["at"])
    return {"steps": steps}


class EndMain(BaseModel):
    early: bool = False  # « Arrêt de la séance » : clôture directe, séance marquée comme interrompue


@app.post("/api/session/{sid}/end_main")
def session_end_main(sid: int, a: EndMain = EndMain(), uid=Depends(user_id), c=Depends(conn)):
    if a.early:
        prof.close(c, uid, sid)
    else:
        prof.end_main(c, uid, sid)
    return session_payload(c, uid, sid)


@app.post("/api/session/{sid}/intro_next")
def session_intro_next(sid: int, uid=Depends(user_id), c=Depends(conn)):
    prof.intro_next(c, uid, sid)
    return session_payload(c, uid, sid)


class ReadDone(BaseModel):
    reading_id: int


@app.post("/api/session/{sid}/read_done")
def session_read_done(sid: int, a: ReadDone, uid=Depends(user_id), c=Depends(conn)):
    prof.reading_done(c, uid, sid, a.reading_id)
    return session_payload(c, uid, sid)


# ---------- textes (ressources, progression) ----------
@app.get("/api/texts")
def text_list(uid=Depends(user_id), c=Depends(conn)):
    return texts.listing(prof.last_lesson(c, uid), prof.proposed_texts(c, uid))


@app.get("/api/practice")
def practice(items: str, uid=Depends(user_id), c=Depends(conn)):
    return texts.practice([x for x in items.split(",") if x], prof.last_lesson(c, uid))


@app.get("/api/text/{lesson}")
def text_view(lesson: str, uid=Depends(user_id), c=Depends(conn)):
    if lesson not in texts.TEXTS or LI[lesson] > prof.last_lesson(c, uid):
        raise HTTPException(404, "Texte inconnu ou pas encore débloqué")
    return texts.view(lesson, prof.practice_items(c, uid, prof.now(c, uid)))


class VocabAnswer(BaseModel):
    question_id: int
    success: bool


@app.post("/api/session/{sid}/vocab")
def session_vocab(sid: int, a: VocabAnswer, uid=Depends(user_id), c=Depends(conn)):
    prof.vocab_answer(c, uid, sid, a.question_id, a.success)
    return session_payload(c, uid, sid)


@app.post("/api/session/{sid}/close")
def session_close(sid: int, uid=Depends(user_id), c=Depends(conn)):
    prof.close(c, uid, sid)
    return session_payload(c, uid, sid)


# ---------- correspondance ----------
@app.get("/api/messages")
def messages(uid=Depends(user_id), c=Depends(conn)):
    return [{**dict(r), "body": json.loads(r["body"])}
            for r in c.execute("SELECT * FROM messages WHERE user_id = ? ORDER BY at DESC, id DESC", (uid,))]


class Done(BaseModel):
    done: bool


@app.post("/api/messages/{mid}/done")
def message_done(mid: int, d: Done, uid=Depends(user_id), c=Depends(conn)):
    c.execute("UPDATE messages SET done = ? WHERE id = ? AND user_id = ?", (int(d.done), mid, uid))
    return {}


# ---------- pages ----------
@app.get("/")
def index():
    return FileResponse(os.path.join(WEB, "index.html"))


app.mount("/", StaticFiles(directory=WEB), name="web")
