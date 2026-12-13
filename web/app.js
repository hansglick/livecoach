// Prof d'hébreu : accueil (compte, PIN à 4 chiffres), menu, séance, mon parcours, ressources, correspondance.
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);
const heRun = /[֐-׿][֐-׿\s,.'"?!:;׳״\-־+·]*[֐-׿?]|[֐-׿]/g;
const mixed = s => esc(s).replace(heRun, m => `<bdi dir="rtl" class="he">${m}</bdi>`);
const pct = r => `${Math.round(r * 100)} %`;
const DAY = 86400;
const BINS = [["insuffisant", "Insuffisant", "< 65 %"], ["satisfaisant", "Satisfaisant", "65 – 85 %"],
  ["maitrise", "Maîtrise", "≥ 85 %"]];
const BIN_NAME = Object.fromEntries(BINS.map(b => [b[0], b[1]]));
const TYPE_NAME = {concept: "Concept", conjugaison: "Conjugaison", declinaison: "Déclinaison", interrogatif:
  "Interrogatif"};
const SUB_NAME = {conjugaison: "conjugaison", declinaison: "déclinaison", interrogatif: "question", concept: "concept",
  jdr: "expression libre guidée", cons: "construction", trad: "traduction"};

const S = {token: localStorage.getItem("prof-token"), me: null, course: null, timer: null};

async function api(path, body) {
  const r = await fetch("/api" + path, {method: body === undefined ? "GET" : "POST",
    headers: {"Content-Type": "application/json", ...(S.token ? {Authorization: "Bearer " + S.token} : {})},
    body: body === undefined ? undefined : JSON.stringify(body)});
  if (r.status === 401 && path !== "/login") { logout(true); throw new Error("Non connecté"); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.detail || `Erreur ${r.status}`);
  return j;
}
const item = id => S.course.itemById[id] || {id, label: id, index: "", type: ""};
const itemLabel = id => `<span class="idx">${esc(item(id).index)}</span> ${mixed(item(id).label)}`;
const fmtDate = t => new Date(t * 1000).toLocaleString("fr-FR", {day: "2-digit", month: "2-digit", hour: "2-digit",
  minute: "2-digit"});
const fmtDay = t => new Date(t * 1000).toLocaleDateString("fr-FR", {day: "2-digit", month: "2-digit"});

// ---------- fiche (tiroir) ----------
// rang : partie de la fiche à ouvrir (mots interrogatifs : la famille du mot travaillé), sinon celle de l'item
const ficheUrl = (id, rang) => { const f = item(id).fiche;
  return `/fiches.html?embed=1#k=${encodeURIComponent(f.id)}|${rang || f.rang}`; };
function openFiche(id, rang) {
  $("drawer-title").innerHTML = itemLabel(id);
  $("drawer-frame").src = ficheUrl(id, rang);
  $("drawer").hidden = false;
}
$("drawer-close").onclick = () => { $("drawer").hidden = true; };
document.addEventListener("click", e => { const b = e.target.closest("[data-fiche]"); if (b)
  openFiche(b.dataset.fiche, b.dataset.rang); });

// ---------- navigation ----------
function logout(silent) {
  if (!silent && S.token) api("/logout", {}).catch(() => {});
  S.token = null; S.me = null; localStorage.removeItem("prof-token");
  location.hash = "#/";
}
$("logout").onclick = () => logout();

async function boot() {
  S.course = await api("/course");
  S.course.itemById = Object.fromEntries(S.course.items.map(x => [x.id, x]));
  window.addEventListener("hashchange", route);
  route();
}

async function refreshMe() {
  S.me = await api("/me");
  $("pseudo").textContent = S.me.pseudo;
  const dc = $("devclock");
  dc.hidden = !S.me.dev;
  if (S.me.dev) {
    dc.innerHTML = `Horloge simulée : ${esc(new Date(S.me.now * 1000).toLocaleString("fr-FR"))}
      ${S.me.offset_days ? `(+${Math.round(S.me.offset_days * 10) / 10} j)` : ""}
      <button data-adv="1">+1 j</button><button data-adv="7">+7 j</button><button data-adv="30">+30 j</button>`;
  }
  const msgs = await api("/messages");
  const n = msgs.filter(m => m.kind === "devoir" && !m.done).length;
  $("badge").hidden = !n; $("badge").textContent = n;
}
$("devclock").addEventListener("click", async e => {
  const b = e.target.closest("[data-adv]"); if (!b) return;
  await api("/dev/advance", {days: +b.dataset.adv});
  route();
});

async function route() {
  clearInterval(S.timer);
  $("drawer").hidden = true;
  const page = (location.hash.match(/^#\/(\w+)/) || [])[1] || "";
  if (!S.token) { $("top").hidden = true; return renderLogin(); }
  try { await refreshMe(); } catch (e) { return; }
  $("top").hidden = false;
  document.querySelectorAll("#nav a").forEach(a => a.classList.toggle("on", a.getAttribute("href") === "#/" + page));
  const views = {menu: renderMenu, seance: renderSeance, parcours: renderParcours, ressources: renderRessources,
    correspondance: renderCorrespondance};
  (views[page] || renderMenu)();
}

// ---------- accueil ----------
function renderLogin() {
  let mode = "login";
  const draw = () => {
    $("view").innerHTML = `<div class="login panel"><h1>Prof d'hébreu</h1>
      <div class="tabs"><button data-m="login" class="${mode === "login" ? "on" : ""}">Se connecter</button>
        <button data-m="register" class="${mode === "register" ? "on" : ""}">Créer un compte</button></div>
      <form id="f"><label class="field">Identifiant<input id="u" autocomplete="username" required
        maxlength="40"></label>
        <label class="field">Code PIN (4 chiffres)<input id="p" class="pin" type="password" inputmode="numeric"
          pattern="[0-9]{4}" maxlength="4" autocomplete="${mode === "login" ? "current-password" : "new-password"}"
          required></label>
        <div class="err" id="err"></div>
        <button class="btn violet" type="submit">${mode === "login" ? "Se connecter" :
          "Créer mon compte"}</button></form></div>`;
    $("view").querySelectorAll("[data-m]").forEach(b => b.onclick = () => { mode = b.dataset.m; draw(); });
    $("f").onsubmit = async e => {
      e.preventDefault();
      try {
        const r = await api(mode === "login" ? "/login" : "/register", {pseudo: $("u").value, pin: $("p").value});
        S.token = r.token; localStorage.setItem("prof-token", r.token);
        location.hash = "#/menu"; route();
      } catch (x) { $("err").textContent = x.message; }
    };
    $("u").focus();
  };
  draw();
}

// ---------- menu ----------
async function renderMenu() {
  const st = await api("/state");
  $("view").innerHTML = `<h1>Bonjour ${esc(S.me.pseudo)}</h1>
    <div class="tiles">${BINS.map(([k, n, r]) => `<div class="tile b-${k}"><div class="k">${n} (${r})</div>
      <div class="v">${st.bins[k]}</div></div>`).join("")}
      <div class="tile"><div class="k">Leçons ouvertes</div><div class="v">${st.n_lessons}</div>
      <div class="small muted">${st.last_lesson ? "jusqu'à " + st.last_lesson :
        "aucune : la première séance ouvrira 0.01"}</div></div></div>
    <div class="menu">
      <a href="#/seance"><b>Séance</b><span>${S.me.active_session ? "Reprendre la séance en cours" :
        "Lancer une séance de 30 minutes avec le prof"}</span></a>
      <a href="#/parcours"><b>Mon parcours</b><span>Maîtrise de chaque item, bacs, courbes M, S et R(t)</span></a>
      <a href="#/ressources"><b>Ressources</b><span>Les fiches vidéos de tes items</span></a>
      <a href="#/correspondance"><b>Correspondance</b><span>Devoirs et commentaires du prof</span></a></div>`;
}

// ---------- séance ----------
const SE = {s: null, hint: false, vq: 0, reveal: false, busy: false};
async function renderSeance() {
  $("view").innerHTML = `<p class="muted">Préparation de la séance…</p>`;
  try { SE.s = await api("/session/start", {}); } catch (e) { $("view").innerHTML = `<p
    class="err">${esc(e.message)}</p>`; return; }
  SE.hint = false; SE.reveal = false;
  SE.t0 = Date.now(); SE.rem0 = SE.s.remaining;
  drawSeance();
  S.timer = setInterval(tick, 1000);
}
const remaining = () => Math.max(0, SE.rem0 - (Date.now() - SE.t0) / 1000);
function tick() {
  if (!SE.s || SE.s.status !== "main") return;
  const r = remaining(), el = $("clock");
  if (el) { el.textContent = `${String(Math.floor(r / 60)).padStart(2, "0")}:${String(Math.floor(r % 60)).padStart(2,
    "0")}`;
    el.classList.toggle("low", r < 120); }
  if (r <= 0 && !SE.busy) endMain();
}
async function post(path, body) {
  if (SE.busy) return;
  SE.busy = true;
  try { SE.s = await api(`/session/${SE.s.id}${path}`, body); } finally { SE.busy = false; }
  SE.hint = false; SE.reveal = false;
  drawSeance();
}
const endMain = () => post("/end_main", {});

function drawSeance() {
  const s = SE.s;
  if (s.status === "main") return drawMain(s);
  if (s.status === "vocab") return drawVocab(s);
  drawRecap(s);
}

function sentenceHtml(he, marks) {
  let h = "", p = 0;
  for (const [a, b] of marks || []) { if (a < p) continue; h += esc(he.slice(p, a)) + `<mark>${esc(he.slice(a,
    b))}</mark>`; p = b; }
  return h + esc(he.slice(p));
}

function drawMain(s) {
  const e = s.exercise, r = remaining();
  const bar = `<div class="sbar"><div class="clock" id="clock">${String(Math.floor(r / 60)).padStart(2, "0")}:${
    String(Math.floor(r % 60)).padStart(2, "0")}</div>
    <div class="stat">Exercices posés<b>${s.n_done}</b></div>
    <div class="stat">Réussites / échecs<b><span class="ok">${s.n_ok}</span> / <span
      class="ko">${s.n_ko}</span></b></div>
    <div class="stat">Items de la séance<b>${s.pool.insuffisant} <span class="bin insuffisant">insuffisants</span>
      ${s.pool.satisfaisant} <span class="bin satisfaisant">satisfaisants</span></b></div>
    <button class="btn ghost stop" id="stop" type="button">Arrêt de la séance</button></div>`;
  const added = s.lessons_added.length && s.n_done === 0 ? `<div class="panel small" style="margin-bottom:14px">
    Nouvelles leçons ajoutées à ta liste : <b>${s.lessons_added.join(", ")}</b></div>` : "";
  if (!e) {
    $("view").innerHTML = bar + added + `<div class="panel"><p>Aucun exercice à proposer : tous tes items sont maîtrisés
      ou n'ont pas d'exercice disponible.</p><button class="btn" id="tovocab">Passer au vocabulaire</button></div>`;
    $("stop").onclick = endMain; $("tovocab").onclick = endMain;
    return;
  }
  const hints = e.hint && e.hint.length, variants = (e.constraints || []).some(c => c.v);
  const body = [
    e.he && e.sub !== "jdr" ? `<div class="sent" dir="rtl" lang="he">${sentenceHtml(e.he, e.marks)}</div>` : "",
    e.sub === "jdr" ? `<div class="sent" dir="rtl" lang="he">${esc(e.he)}</div>${e.qfr ? `<div
      class="qfr">${esc(e.qfr)}</div>` : ""}` : "",
    `<div class="instr">${esc(e.instruction)}</div>`,
    e.fr ? `<div class="frs">${esc(e.fr)}</div>` : "",
    e.constraints ? `<ul class="ctr">${e.constraints.map(c => `<li>${mixed(c.c)}${SE.hint && c.v
      ? `<div class="var">${mixed(c.v)}</div>` : ""}</li>`).join("")}</ul>` : "",
    hints && SE.hint ? `<div class="hint">${e.hint.map(h => `<div>${mixed(h)}</div>`).join("")}</div>` : "",
  ].join("");
  $("view").innerHTML = bar + added + `<div class="exo"><div class="panel">
      <div class="exo-head"><span class="kind ${e.kind}">${e.kind === "focus" ? "Focus" : "Création"}</span>
        <span class="sub">${esc(SUB_NAME[e.sub] || e.sub)}</span>
        ${hints || variants ? `<button class="link small" id="hintbtn" type="button" style="margin-left:auto">
          ${SE.hint ? "Masquer l'aide" : "Afficher l'aide"}</button>` : ""}</div>
      ${body}
      <div class="verdict"><button class="btn yes" id="yes" type="button">Réussite</button>
        <button class="btn no" id="no" type="button">Échec</button></div></div>
    <div class="panel side">
      <section><h3>Item ciblé</h3><div class="target"><span>${itemLabel(e.item)}${e.famille
          ? ` <span class="small muted">· ${esc(e.famille)}</span>` : ""}</span>
        <button class="helpbtn" type="button" data-fiche="${esc(e.item)}" data-rang="${e.fiche_rang || ""}"
          title="Voir la fiche vidéo"
          aria-label="Voir la fiche vidéo">?</button></div>
        <div style="margin-top:6px"><span class="bin ${e.bin}">${BIN_NAME[e.bin]}</span>
          <span class="small muted">· ${TYPE_NAME[item(e.item).type] || ""}</span></div></section>
      <section><h3>Cet item dans la séance</h3><span class="ok">${e.counts.ok} réussite${e.counts.ok > 1 ? "s" :
        ""}</span>
        · <span class="ko">${e.counts.ko} échec${e.counts.ko > 1 ? "s" : ""}</span></section>
      <section><h3>Items annexes</h3>${e.annex.length ? `<div class="chips">${e.annex.map(a =>
        `<span class="chip">${itemLabel(a)}</span>`).join("")}</div>` : `<span class="small muted">aucun</span>`}
        ${e.kind === "creation" ? `<p class="small muted" style="margin-top:8px">En cas de réussite,
          ${e.covered.length > 1
          ? `les ${e.covered.length} items couverts par l'exercice sont crédités` : "l'item ciblé est crédité"} ;
          en cas d'échec, seul l'item ciblé reçoit l'échec.</p>` : ""}</section>
    </div></div>`;
  $("stop").onclick = endMain;
  $("yes").onclick = () => post("/answer", {exercise_id: e.id, success: true});
  $("no").onclick = () => post("/answer", {exercise_id: e.id, success: false});
  if ($("hintbtn")) $("hintbtn").onclick = () => { SE.hint = !SE.hint; drawMain(SE.s); };
}

function drawVocab(s) {
  clearInterval(S.timer);
  const qs = s.vocab, i = qs.findIndex(q => q.success === null);
  const prog = `<div class="progress">${qs.map((q, k) => `<i class="${q.success === 1 ? "y" : q.success === 0 ? "n"
    : k === i ? "cur" : ""}"></i>`).join("")}</div>`;
  if (i < 0 || !qs.length) {
    $("view").innerHTML = `<div class="panel vocab"><h2>Vocabulaire</h2>${prog}
      <p>${qs.length ? `${qs.filter(q => q.success).length} / ${qs.length} réussies.` : "Pas de mot à réviser."}</p>
      <button class="btn violet" id="close" type="button">Terminer la séance</button></div>`;
    $("close").onclick = () => post("/close", {});
    return;
  }
  const q = qs[i];
  $("view").innerHTML = `<div class="panel vocab"><h2>Vocabulaire · question ${i + 1} sur ${qs.length}</h2>${prog}
    <div class="q">Comment dit-on « ${esc(q.fr)} » ?</div>
    ${SE.reveal ? `<div class="a" dir="rtl">${esc(q.he)}</div><div class="small muted">leçon ${esc(q.lesson)}</div>
      <div class="verdict" style="justify-content:center"><button class="btn yes" id="yes">Réussite</button>
      <button class="btn no" id="no">Échec</button></div>`
      : `<button class="btn" id="reveal" type="button">Voir la réponse</button>`}
    <p style="margin-top:26px"><button class="link small muted" id="skip" type="button">Terminer sans finir le
      vocabulaire</button></p></div>`;
  if ($("reveal")) $("reveal").onclick = () => { SE.reveal = true; drawVocab(s); };
  if ($("yes")) { $("yes").onclick = () => post("/vocab", {question_id: q.id, success: true});
    $("no").onclick = () => post("/vocab", {question_id: q.id, success: false}); }
  $("skip").onclick = () => post("/close", {});
}

function drawRecap(s) {
  clearInterval(S.timer);
  const tot = s.recap.reduce((a, x) => [a[0] + x.ok, a[1] + x.ko], [0, 0]);
  const vq = s.vocab.filter(q => q.success !== null);
  $("view").innerHTML = `<h1>Séance terminée</h1>
    <div class="tiles"><div class="tile"><div class="k">Exercices</div><div class="v">${s.n_done}</div></div>
      <div class="tile"><div class="k">Réussites / échecs</div><div class="v"><span class="ok">${s.n_ok}</span> /
        <span class="ko">${s.n_ko}</span></div></div>
      <div class="tile"><div class="k">Vocabulaire</div><div class="v">${vq.filter(q => q.success).length} /
        ${vq.length}</div></div>
      <div class="tile"><div class="k">Leçons ajoutées</div><div class="v">${s.lessons_added.length}</div>
        <div class="small muted">${esc(s.lessons_added.join(", "))}</div></div></div>
    <div class="panel"><h2>Items révisés</h2>
      <table class="t"><thead><tr><th>Item</th><th>Type</th><th class="n">Réussites</th><th class="n">Échecs</th>
        <th class="n">dont ciblé</th></tr></thead><tbody>${s.recap.map(x => `<tr><td>${itemLabel(x.id)}</td>
        <td class="muted">${TYPE_NAME[item(x.id).type]}</td><td class="n ok">${x.ok}</td><td class="n ko">${x.ko}</td>
        <td class="n muted">${x.targeted}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">Aucun
          exercice.</td></tr>`}
      </tbody><tfoot><tr><td colspan="2"><b>Total des évaluations</b></td><td class="n ok"><b>${tot[0]}</b></td>
        <td class="n ko"><b>${tot[1]}</b></td><td></td></tr></tfoot></table>
      <p class="small muted">Une création réussie crédite aussi les autres items qu'elle couvre : ces évaluations
        comptent dans les réussites mais pas dans « dont ciblé ».</p>
      <p><a class="btn orange" href="#/correspondance">Voir les devoirs et le commentaire du prof</a>
        <a class="btn ghost" href="#/menu">Retour au menu</a></p></div>`;
  refreshMe();
}

// ---------- graphiques (SVG) ----------
const tip = document.createElement("div");
tip.className = "tip"; tip.hidden = true; document.body.appendChild(tip);
document.addEventListener("mousemove", e => {
  const c = e.target.closest && e.target.closest("[data-tip]");
  if (!c) { tip.hidden = true; return; }
  tip.innerHTML = c.dataset.tip; tip.hidden = false;
  tip.style.left = Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8) + "px"; tip.style.top = (e.clientY + 14)
    + "px";
});

// chart({pts: [{x, y, ok, tip}], line: [[x, y]], dash: [[x, y]], xs: "date"|"index", ymax, yfmt, refs: [y], refLabels})
function chart(o) {
  const W = 360, H = 170, L = 38, R = 10, T = 8, B = 24;
  const xs = [...o.pts.map(p => p.x), ...(o.line || []).map(p => p[0]), ...(o.dash || []).map(p => p[0])];
  let x0 = Math.min(...xs), x1 = Math.max(...xs);
  if (!xs.length) { x0 = 0; x1 = 1; }
  if (x1 === x0) { x1 = x0 + (o.xs === "date" ? DAY : 1); x0 -= o.xs === "date" ? 0 : 0; }
  const ymax = o.ymax, X = x => L + (x - x0) / (x1 - x0) * (W - L - R), Y = y => T + (1 - y / ymax) * (H - T - B);
  const ticksY = o.yticks;
  let g = ticksY.map(v => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#eee"/>
    <text x="${L - 5}" y="${Y(v) + 3}" text-anchor="end">${o.yfmt(v)}</text>`).join("");
  (o.refs || []).forEach((v, k) => { g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#141414"
    stroke-dasharray="3 3" stroke-width="1"/><text x="${W - R}" y="${Y(v) - 3}"
      text-anchor="end">${o.refLabels[k]}</text>`; });
  const nt = 4;
  for (let k = 0; k <= nt; k++) {
    const v = x0 + (x1 - x0) * k / nt;
    const lab = o.xs === "date" ? fmtDay(v) : Math.round(v);
    if (o.xs !== "date" && k > 0 && Math.round(v) === Math.round(x0 + (x1 - x0) * (k - 1) / nt)) continue;
    g += `<text x="${X(v)}" y="${H - 6}" text-anchor="middle">${lab}</text>`;
  }
  g += `<line x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}" stroke="#bbb"/>`;
  const path = pts => pts.map((p, k) => `${k ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join("");
  if (o.line && o.line.length > 1) g += `<path d="${path(o.line)}" fill="none" stroke="#6e6e6e" stroke-width="2"/>`;
  if (o.dash && o.dash.length > 1) g += `<path d="${path(o.dash)}" fill="none" stroke="#6b3fd4" stroke-width="2"
    stroke-dasharray="5 4"/>`;
  g += o.pts.map(p => `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="4.5" fill="${p.ok === undefined ? "#141414" : p.ok
    ? "#1f6feb" : "#d62828"}" stroke="#fff" stroke-width="2"/><circle cx="${X(p.x)}" cy="${Y(p.y)}" r="9"
    fill="transparent" data-tip="${esc(p.tip)}"/>`).join("");
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label)}">${g}</svg>`;
}

// ---------- mon parcours ----------
const PV = {sel: null, xs: "index", sort: "chrono"};
async function renderParcours() {
  const h = await api("/history"), st = h.state, C = S.course.constants;
  const byItem = {};
  h.evaluations.forEach(e => (byItem[e.item_id] = byItem[e.item_id] || []).push(e));
  const stOf = Object.fromEntries(st.items.map(x => [x.id, x]));
  if (!PV.sel) PV.sel = new Set(st.items.filter(x => x.bin !== "maitrise").slice(0, 3).map(x => x.id));
  const order = [...st.items];
  if (PV.sort === "bac") order.sort((a, b) => a.r - b.r);
  const v = st.vocab;
  const draw = () => {
    $("view").innerHTML = `<h1>Mon parcours</h1>
    <div class="tiles">${BINS.map(([k, n, r]) => `<div class="tile b-${k}"><div class="k">${n} (${r})</div>
      <div class="v">${st.bins[k]}</div></div>`).join("")}
      <div class="tile"><div class="k">Vocabulaire (questions de fin de séance)</div>
        <div class="v">${v.score === null ? "–" : pct(v.score)}</div><div class="small muted">${v.ok} / ${v.n}
          réussies</div></div></div>
    <div class="panel"><div class="toolbar"><h2 style="margin:0">Items (${st.items.length})</h2>
      <span class="muted small">leçons ouvertes jusqu'à ${esc(st.last_lesson || "–")}</span>
      <span style="margin-left:auto" class="small muted">Trier</span>
      <div class="seg" id="sort"><button data-v="chrono" class="${PV.sort === "chrono" ? "on" :
        ""}">Chronologique</button>
        <button data-v="bac" class="${PV.sort === "bac" ? "on" : ""}">Par maîtrise</button></div>
      <button class="link small" id="all">Tout cocher</button><button class="link small" id="none">Tout
        décocher</button></div>
      <div class="itemlist"><table class="t"><thead><tr><th></th><th>Item</th><th>Bac</th><th class="n">R(t)</th>
        <th class="n">M</th><th class="n">S (jours)</th><th
          class="n">Évaluations</th><th>Dernière</th></tr></thead><tbody>
        ${order.map(x => `<tr class="${PV.sel.has(x.id) ? "sel" : ""}"><td><input type="checkbox"
          data-sel="${esc(x.id)}"
          ${PV.sel.has(x.id) ? "checked" : ""} aria-label="Afficher les courbes"></td><td>${itemLabel(x.id)}</td>
          <td><span class="bin ${x.bin}">${BIN_NAME[x.bin]}</span></td><td class="n">${pct(x.r)}</td>
          <td class="n">${x.m.toFixed(2)}</td><td class="n">${x.s.toFixed(1)}</td><td class="n">${x.n_eval}</td>
          <td class="small muted">${x.last_at ? fmtDate(x.last_at) :
            "jamais"}</td></tr>`).join("")}</tbody></table></div></div>
    <div class="toolbar" style="margin-top:20px"><h2 style="margin:0">Courbes des items cochés</h2>
      <span class="small muted" style="margin-left:18px">Axe de M et S</span>
      <div class="seg" id="xs"><button data-v="index" class="${PV.xs === "index" ? "on" : ""}">N° d'évaluation</button>
        <button data-v="date" class="${PV.xs === "date" ? "on" : ""}">Date</button></div>
      <div class="legend" style="margin-left:auto"><span><i style="background:#1f6feb"></i>réussite</span>
        <span><i style="background:#d62828"></i>échec</span><span><i style="background:#141414"></i>R au début d'une
          séance</span>
        <span><svg width="22" height="8"><line x1="0" x2="22" y1="4" y2="4" stroke="#6b3fd4" stroke-width="2"
          stroke-dasharray="5 4"/></svg> projection à 30 jours sans exercice</span></div></div>
    <div class="charts">${[...PV.sel].filter(id => stOf[id]).sort((a, b) => S.course.items.indexOf(item(a))
      - S.course.items.indexOf(item(b))).map(id => rowCharts(id, byItem[id] || [], stOf[id], h.sessions, st.now,
        C)).join("")
      || `<p class="muted">Coche des items dans le tableau pour afficher leurs courbes.</p>`}</div>`;
    $("view").querySelectorAll("[data-sel]").forEach(c => c.onchange = () => {
      c.checked ? PV.sel.add(c.dataset.sel) : PV.sel.delete(c.dataset.sel); const y = scrollY; draw(); scrollTo(0, y);
        });
    $("xs").onclick = e => { const b = e.target.closest("button"); if (b) { PV.xs = b.dataset.v; const y = scrollY;
      draw(); scrollTo(0, y); } };
    $("sort").onclick = e => { const b = e.target.closest("button"); if (b) { PV.sort = b.dataset.v; renderParcours();
      } };
    $("all").onclick = () => { st.items.forEach(x => PV.sel.add(x.id)); draw(); };
    $("none").onclick = () => { PV.sel.clear(); draw(); };
  };
  draw();
}

function rowCharts(id, evs, cur, sessions, now, C) {
  const X = (e, k) => PV.xs === "index" ? k + 1 : e.at;
  const tipE = (e, k) => `Évaluation ${k + 1} · ${fmtDate(e.at)}<br>${e.success ? "Réussite" : "Échec"} · ${e.kind}${
    e.target ? "" : " (créditée par une création)"}<br>M = ${e.m.toFixed(3)} · S = ${e.s.toFixed(2)} j`;
  const mPts = evs.map((e, k) => ({x: X(e, k), y: e.m, ok: !!e.success, tip: tipE(e, k)}));
  const sPts = evs.map((e, k) => ({x: X(e, k), y: e.s, ok: !!e.success, tip: tipE(e, k)}));
  const start = PV.xs === "index" ? [[0, C.S_INITIAL]] : [];
  const sMax = Math.max(10, ...evs.map(e => e.s)) * 1.1;
  const m = chart({pts: mPts, line: [...(PV.xs === "index" ? [[0, 0]] : []), ...mPts.map(p => [p.x, p.y])], xs: PV.xs,
    ymax: 1,
    yticks: [0, .25, .5, .75, 1], yfmt: v => v.toFixed(2), label: "Maîtrise M"});
  const sc = chart({pts: sPts, line: [...start, ...sPts.map(p => [p.x, p.y])], xs: PV.xs, ymax: sMax,
    yticks: niceTicks(sMax), yfmt: v => v + " j", label: "Stabilité S"});
  // R(t) : valeurs au début de chaque séance où l'item était dans la liste, puis projection sur 30 jours
  const rPts = sessions.filter(s => id in s.r_start).map(s => ({x: s.started_at, y: s.r_start[id],
    tip: `Début de séance · ${fmtDate(s.started_at)}<br>R = ${pct(s.r_start[id])}`}));
  const proj = [];
  for (let d = 0; d <= 30; d += 0.5) {
    const t = now + d * DAY;
    proj.push([t, cur.last_at === null ? 0 : cur.m * Math.pow(C.RHO, ((t - cur.last_at) / DAY) / cur.s)]);
  }
  const r30 = proj[proj.length - 1][1];
  const rc = chart({pts: [...rPts, {x: now, y: cur.r, ok: undefined, tip: `Maintenant · R = ${pct(cur.r)}<br>Dans 30
    jours sans
    exercice : ${pct(r30)}`}], dash: proj, xs: "date", ymax: 1, yticks: [0, .5, 1], yfmt: v => pct(v),
    refs: [C.SEUIL_SATISFAISANT, C.SEUIL_MAITRISE], refLabels: ["65 %", "85 %"], label: "Maîtrise effective R(t)"});
  return `<div class="chartrow"><h3>${itemLabel(id)} <span class="bin ${cur.bin}">${BIN_NAME[cur.bin]}</span>
    <button class="helpbtn" type="button" data-fiche="${esc(id)}" title="Voir la fiche" aria-label="Voir la
      fiche">?</button></h3>
    <div class="chartgrid"><div class="chart"><div class="ct">Maîtrise M(i)</div>${m}</div>
      <div class="chart"><div class="ct">Stabilité S(i), en jours</div>${sc}</div>
      <div class="chart"><div class="ct">R(t) au début des séances · aujourd'hui ${pct(cur.r)} · dans 30 jours
        ${pct(r30)}</div>${rc}</div>
    </div></div>`;
}
function niceTicks(max) {
  const step = [1, 2, 5, 10, 20, 50, 100].find(s => max / s <= 5) || 100;
  const out = [];
  for (let v = 0; v <= max; v += step) out.push(v);
  return out;
}

// ---------- ressources ----------
const RV = {sort: "chrono", cur: null};
async function renderRessources() {
  const st = await api("/state");
  const items = st.items;
  const draw = () => {
    let groups;
    if (RV.sort === "bac") groups = BINS.map(([k, n, r]) => [`${n} (${r})`, items.filter(x => x.bin === k)]);
    else groups = [["Ordre du cours", items]];
    if (!RV.cur && items.length) RV.cur = items[0].id;
    $("view").innerHTML = `<div class="toolbar"><h1 style="margin:0">Ressources</h1>
      <span class="muted small">Les fiches vidéos des ${items.length} items de ta liste</span>
      <div class="seg" id="sort" style="margin-left:auto"><button data-v="chrono" class="${RV.sort === "chrono" ? "on"
        : ""}">
        Ordre croissant</button><button data-v="bac" class="${RV.sort === "bac" ? "on" : ""}">Par
          bac</button></div></div>
      <div class="res"><div class="panel list">${groups.map(([t, xs]) => `<h4>${esc(t)}</h4>${xs.map(x =>
        `<button data-i="${esc(x.id)}" class="${x.id === RV.cur ? "on" : ""}"><span>${itemLabel(x.id)}</span>
        <span class="bin ${x.bin}" style="margin-left:auto">${pct(x.r)}</span></button>`).join("") ||
        `<p class="small muted" style="margin:4px 6px">aucun</p>`}`).join("")}</div>
      ${RV.cur ? `<iframe title="Fiche vidéo" src="${ficheUrl(RV.cur)}"></iframe>` : `<p class="muted">Ta liste est
        vide :
        lance une première séance.</p>`}</div>`;
    $("sort").onclick = e => { const b = e.target.closest("button"); if (b) { RV.sort = b.dataset.v; draw(); } };
    $("view").querySelectorAll("[data-i]").forEach(b => b.onclick = () => { RV.cur = b.dataset.i; draw(); });
  };
  draw();
}

// ---------- correspondance ----------
async function renderCorrespondance() {
  const ms = await api("/messages");
  const dev = ms.filter(m => m.kind === "devoir"), com = ms.filter(m => m.kind === "commentaire");
  const devHtml = m => `<div class="msg ${m.done ? "done" : ""}"><div class="when">${fmtDate(m.at)}</div>
    <b>${esc(m.title)}</b><ul>${m.body.map(d => `<li><a href="#" data-fiche="${esc(d.item)}">${itemLabel(d.item)}</a>
      <span class="small muted">· ${d.raison === "nouveau" ? `nouvelle leçon ${esc(d.lesson)}` :
        "item insuffisant"}</span></li>`).join("")}</ul>
    <label class="small"><input type="checkbox" data-done="${m.id}" ${m.done ? "checked" : ""}> fait</label></div>`;
  const comHtml = m => { const b = m.body, rate = b.exercices ? Math.round(100 * b.reussites / b.exercices) : 0;
    return `<div class="msg"><div class="when">${fmtDate(m.at)}</div><b>${esc(m.title)}</b>
    <p>${b.interrompue ? "La séance a été interrompue. " : ""}${b.exercices} exercice${b.exercices > 1 ? "s" : ""},
      ${b.reussites} réussi${b.reussites > 1 ? "s" : ""} (${rate} %).${b.vocab.n ? ` Vocabulaire : ${b.vocab.ok} /
        ${b.vocab.n}.` : ""}
      ${b.lecons.length ? ` Leçons ajoutées : ${esc(b.lecons.join(", "))}.` : ""}</p>
    ${b.progres.length ? `<p>Tes plus nets progrès :</p><ul>${b.progres.map(p => `<li>${itemLabel(p.item)} :
      ${pct(p.avant)} → ${pct(p.apres)}</li>`).join("")}</ul>` : ""}
    ${b.difficultes.length ? `<p>À retravailler (sous 65 %) :</p><ul>${b.difficultes.map(i =>
      `<li>${itemLabel(i)}</li>`).join("")}</ul>`
      : "<p>Aucun item sous 65 %.</p>"}
    <p>${b.prochaines.length ? `Si tout se passe bien, la prochaine séance ouvrira : ${esc(b.prochaines.join(", "))}.`
      : "Pas de nouvelle leçon à la prochaine séance : on consolide d'abord."}</p></div>`; };
  $("view").innerHTML = `<h1>Correspondance</h1><div class="mail">
    <div class="panel"><h2>Devoirs</h2>${dev.map(devHtml).join("") || `<p class="muted">Aucun devoir pour
      l'instant.</p>`}</div>
    <div class="panel"><h2>Commentaires du prof</h2>${com.map(comHtml).join("") || `<p class="muted">Aucun
      commentaire.</p>`}</div></div>`;
  $("view").querySelectorAll("[data-done]").forEach(c => c.onchange = async () => {
    await api(`/messages/${c.dataset.done}/done`, {done: c.checked}); renderCorrespondance(); refreshMe(); });
  $("view").querySelectorAll("a[data-fiche]").forEach(a => a.addEventListener("click", e => e.preventDefault()));
}

boot();
