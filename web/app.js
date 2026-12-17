// Prof d'hébreu : accueil (compte, PIN à 4 chiffres), menu, séance, mon parcours, ressources, correspondance.
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);
const heRun = /[֐-׿][֐-׿\s,.'"?!:;׳״\-־+·]*[֐-׿?]|[֐-׿]/g;
const mixed = s => esc(s).replace(heRun, m => `<bdi dir="rtl" class="he">${m}</bdi>`);
const pct = r => `${Math.round(r * 100)} %`;
const DAY = 86400;
const BINS = [["insuffisant", "Insuffisant", "< 50 %"], ["satisfaisant", "Satisfaisant", "50 – 85 %"],
  ["maitrise", "Maîtrise", "≥ 85 %"]];
const BIN_NAME = Object.fromEntries(BINS.map(b => [b[0], b[1]]));
const TYPE_NAME = {concept: "Concept", conjugaison: "Conjugaison", declinaison: "Déclinaison", interrogatif:
  "Interrogatif"};
// puce du type d'exercice, après la consigne
const CHIP_NAME = {conjugaison: "conjugaison", declinaison: "déclinaison", interrogatif: "poser une question",
  concept: "concept", vocabulaire: "vocabulaire"};
// kind : "focus" ou "creation" (tuile juxtaposée à celle du type) ; absent pour le vocabulaire
const chips = (type, kind) => `<span class="tchip t-${type}">${CHIP_NAME[type] || ""}</span>${kind
  ? `<span class="tchip kind ${kind}">${kind === "focus" ? "focus" : "création"}</span>` : ""}`;
// type null : consigne sans tuiles (exercice de la séance : les tuiles sont dans le cadre Informations)
const consigne = (html, type, kind) => `<div class="consigne"><span class="dot" aria-hidden="true"></span><span>${html}
  </span>${type ? chips(type, kind) : ""}</div>`;
const SUB_NAME = {conjugaison: "conjugaison", declinaison: "déclinaison", interrogatif: "question", concept: "concept",
  jdr: "expression libre guidée", cons: "construction", trad: "traduction"};

const S = {token: localStorage.getItem("prof-token"), me: null, course: null, timer: null};
// nombre de réussites (une réussite avec aide compte 0,5) : « 2,5 »
const nb = x => String(Math.round((x || 0) * 10) / 10).replace(".", ",");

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
  return `/fiches.html?embed=1&v=2#k=${encodeURIComponent(f.id)}|${rang || f.rang}`; };
function openFiche(id, rang) {
  $("drawer-title").innerHTML = itemLabel(id);
  $("drawer-frame").src = ficheUrl(id, rang);
  $("drawer").hidden = false;
}
$("drawer-close").onclick = () => { $("drawer").hidden = true; };

// Fiches concept : les mots clés qui peuvent prêter à confusion sont colorés, une couleur par sens (hors schéma et
// titre). Une lettre préfixe (ו, ב, ל…) devant le mot est reconnue ; une clé finissant par « ש » ou « ל » séparé
// s'accroche au mot suivant (אחרי שהם). Appliqué à chaque chargement d'une fiche, quel que soit le cadre.
const SENSE_COLORS = ["#6e5f9e", "#9a6a44", "#4f6f9a", "#4f7d72"];  // désaturées (prune, terre, ardoise, sauge)
function markSenses(fr) {
  let d;
  try { d = fr.contentDocument; } catch (e) { return; }
  if (!d || !/fiches\.html/.test(d.location.pathname) || !S.course || !S.course.senses) return;
  const k = decodeURIComponent((d.location.hash.match(/k=([^&]+)/) || [])[1] || "").split("|")[0];
  const groups = S.course.senses[k], sheet = d.querySelector(".sheet");
  if (!groups || !sheet || sheet.dataset.senses === k) return;
  sheet.dataset.senses = k;
  const HE = "\u05D0-\u05EA\u0591-\u05C7", NK = "[\u0591-\u05C7]*";
  const keys = groups.flatMap((g, i) => g.map(w => [w, i])).sort((a, b) => b[0].length - a[0].length);
  const pat = w => [...w].map(c => c === " " ? "\\s+" : c + NK).join("") +
    (/(^| )[של]$/.test(w) || w === "כש" ? "" : `(?![${HE}])`);
  const re = new RegExp(`(^|[^${HE}])([ובלמשהכ]${NK})??(?:${keys.map(([w]) => `(${pat(w)})`).join("|")})`, "g");
  const w = d.createTreeWalker(sheet, NodeFilter.SHOW_TEXT, {acceptNode: n =>
    n.parentElement.closest(".r-sch, h2, .kw, script, style") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT});
  const nodes = [];
  while (w.nextNode()) if (/[\u05D0-\u05EA]/.test(w.currentNode.nodeValue)) nodes.push(w.currentNode);
  for (const n of nodes) {
    const t = n.nodeValue, frag = d.createDocumentFragment();
    let last = 0, m;
    re.lastIndex = 0;
    while ((m = re.exec(t))) {
      const gi = m.slice(3).findIndex(x => x !== undefined), word = m[3 + gi];
      const start = m.index + m[1].length + (m[2] || "").length;
      frag.append(t.slice(last, start));
      const b = d.createElement("b");
      b.className = "kw"; b.style.color = SENSE_COLORS[keys[gi][1] % SENSE_COLORS.length]; b.textContent = word;
      b.style.fontWeight = "inherit";  // couleur seule, sans gras
      frag.append(b);
      last = start + word.length;
      if (re.lastIndex === m.index) re.lastIndex += 1;
    }
    if (last) { frag.append(t.slice(last)); n.replaceWith(frag); }
  }
}
document.addEventListener("load", e => {
  if (e.target.tagName !== "IFRAME") return;
  markSenses(e.target);
  try { e.target.contentWindow.addEventListener("hashchange", () => setTimeout(() => markSenses(e.target), 50)); }
  catch (err) { /* cadre d'une autre origine */ }
}, true);
document.addEventListener("click", e => {
  const b = e.target.closest("[data-fiche]");
  if (!b) return;
  if (b.dataset.inline !== undefined && SE.s && SE.s.exercise) {  // séance : fiche sous l'exercice
    SE.fiche = SE.fiche ? null : {id: b.dataset.fiche, rang: b.dataset.rang, anim: true};
    drawMain(SE.s);
    return;
  }
  openFiche(b.dataset.fiche, b.dataset.rang);
});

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
const SE = {s: null, hint: false, vq: 0, reveal: false, busy: false, info: !!localStorage.getItem("prof-info")};
async function renderSeance() {
  $("view").innerHTML = `<p class="muted">Préparation de la séance…</p>`;
  try { SE.s = await api("/session/start", {}); } catch (e) { $("view").innerHTML = `<p
    class="err">${esc(e.message)}</p>`; return; }
  SE.hint = hintDefault(); SE.reveal = false; SE.fiche = null;
  // à chaque entrée dans la séance, l'exercice affiché rejoue ses animations
  SE.intro = SE.streamed = SE.toolsShown = null;
  SE.t0 = Date.now(); SE.rem0 = SE.s.remaining;
  drawSeance();
  S.timer = setInterval(tick, 1000);
}
// séance pas encore commencée (programme affiché) : le chrono ne tourne pas
const remaining = () => SE.s && SE.s.begun === false ? SE.s.duration
  : Math.max(0, SE.rem0 - (Date.now() - SE.t0) / 1000);
function tick() {
  if (!SE.s || SE.s.status !== "main" || !SE.s.begun) return;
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
  SE.t0 = Date.now(); SE.rem0 = SE.s.remaining;
  SE.hint = hintDefault(); SE.reveal = false; SE.fiche = null;
  drawSeance();
}
const endMain = () => post("/end_main", {});
// focus de traduction (concept) : les aides sous les mots français sont affichées d'office
const hintDefault = () => !!(SE.s && SE.s.exercise && (SE.s.exercise.fhint || []).length);

function drawSeance() {
  const s = SE.s;
  if (s.status === "main" && !s.begun) return drawProgramme(s);
  if (s.status === "main") return drawMain(s);
  if (s.status === "vocab") return drawVocab(s);
  drawRecap(s);
}

// Contrainte de création, en tuile : sans « Utilise le mot / le verbe » (« Utilise le mot « ami » » → ami ;
// « Utilise le temps présent avec le verbe « parler » » → parler (présent)) ; ctrHe : le mot hébreu de la variante
function ctrShort(c) {
  let m = /^Utilise le (?:mot|verbe) « (.+) »$/.exec(c);
  if (m) return m[1];
  if ((m = /^Utilise le temps (.+?) avec le verbe « (.+) »$/.exec(c))) return `${m[2]} (${m[1]})`;
  const s = c.replace(/^Utilise (?:(?:le|la|les|un|une|des) |l['’])?/, "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
const ctrHe = v => v.replace(/^Utilise (?:le mot |le verbe |l['’]expression israélienne |la combinaison )?/, "");

// Programme présenté en début de séance : une rubrique par groupe (titres des fiches vidéos des items, avec la tuile
// du type d'item), rubriques séparées par un trait, un trait aussi après la dernière
function drawProgramme(s) {
  const G = [["nouveau", "Nouveaux"], ["insuffisant", "Insuffisant"], ["satisfaisant", "En cours de maîtrise"]];
  // une tuile par item pédagogique (fiche vidéo), colorée selon son type ; tuiles en lignes qui passent à la ligne.
  // Les sous-items (moules d'une conjugaison) ne sont pas listés : leur nombre dans la séance est indiqué, ex.
  // « (x5 sous-items) », s'il y en a plusieurs.
  // Dans une rubrique, items regroupés par type (conjugaison, déclinaison, concept, question), ordre du cours sinon.
  const TYPE_ORDER = ["conjugaison", "declinaison", "concept", "interrogatif"];
  const lines = ids => {
    const byFiche = new Map();
    ids = [...ids].sort((a, b) => TYPE_ORDER.indexOf(item(a).type) - TYPE_ORDER.indexOf(item(b).type));
    for (const id of ids) { const f = item(id).fiche.id; byFiche.set(f, [...byFiche.get(f) || [], id]); }
    return [...byFiche.values()].map(g => {
      const [head, sub] = (item(g[0]).titre || item(g[0]).label).split(" — ");
      const n = sub && g.length > 1 ? ` <span class="nsub">(x${g.length} sous-items)</span>` : "";
      return `<span class="ptile t-${item(g[0]).type}">${mixed(head)}${n}</span>`;
    }).join("");
  };
  const groups = G.filter(([k]) => s.programme[k].length).map(([k, title]) => `<section><h3>${title}</h3>
    <div class="ptiles">${lines(s.programme[k])}</div></section>`);
  $("view").innerHTML = `<div class="col"><div class="panel programme"><h2>Programme de la séance</h2>
    ${groups.length ? `<div class="progbody">${groups.join('<hr class="sep">')}<hr class="sep"></div>`
      : `<p class="muted">Aucun item à travailler.</p>`}
    <div class="verdict"><button class="btn" id="begin" type="button">Commencez!</button></div></div></div>`;
  $("begin").onclick = () => post("/begin", {});
}

// below : aide affichée sous le premier passage surligné (couleur du trait de surlignage)
function sentenceHtml(he, marks, below) {
  let h = "", p = 0;
  for (const [a, b] of marks || []) {
    if (a < p) continue;
    const m = `<mark>${esc(he.slice(a, b))}</mark>`;
    h += esc(he.slice(p, a)) + (below && !p && !h.includes("<mark") ? `<span class="mk">${m}<span class="mhint"
      dir="ltr">${below}</span></span>` : m);
    p = b;
  }
  return h + esc(he.slice(p));
}

// focus concept : aide « forme (base) » ; forme en gras, base (infinitif ou forme de base) entre parenthèses
const fhintHtml = h => `<bdi dir="rtl" class="he"><b>${esc(h.f)}</b>${h.b ? ` (${esc(h.b)})` : ""}</bdi>`;
// aide sous un mot de la phrase française : la forme de la phrase, puis en dessous la base ou l'infinitif entre ()
const fhintStack = h => `<span class="hf he" dir="rtl">${esc(h.f)}</span>${h.b
  ? `<span class="hb he" dir="rtl">(${esc(h.b)})</span>` : ""}`;
// phrase française du focus concept avec, sous chaque passage aligné, son aide (couleur du trait de surlignage) ;
// renvoie aussi les aides sans passage (ou dont le passage chevauche un autre), affichées sous la phrase
function frenchHtml(fr, fh) {
  const placed = [], rest = [];
  for (const h of [...fh].sort((x, y) => (x.span ? x.span[0] : 1e9) - (y.span ? y.span[0] : 1e9))) {
    if (h.span && !placed.some(q => q.span[0] < h.span[1] && h.span[0] < q.span[1])) placed.push(h);
    else rest.push(h);
  }
  let out = "", p = 0;
  for (const h of placed) {
    const [a, b] = h.span;
    out += esc(fr.slice(p, a)) + `<span class="mk"><span class="fw">${esc(fr.slice(a, b))}</span><span
      class="mhint" dir="ltr">${fhintStack(h)}</span></span>`;
    p = b;
  }
  return {html: out + esc(fr.slice(p)), rest};
}

// aides de deux mots voisins qui se chevauchent : la seconde descend d'un cran (et d'un autre si besoin)
function unclash(box) {
  if (!box) return;
  const hs = [...box.querySelectorAll(".mhint")], done = [];
  for (const h of hs) {
    for (let lvl = 0; lvl < 3; lvl++) {
      h.style.marginTop = lvl ? `${lvl * (h.offsetHeight + 4)}px` : "";
      const r = h.getBoundingClientRect();
      if (!done.some(q => q.left < r.right + 6 && r.left < q.right + 6 && q.top < r.bottom && r.top < q.bottom)) break;
    }
    done.push(h.getBoundingClientRect());
  }
}

const svg = d => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON_BOOK = svg(`<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1
  3-3h7z"/>`);
const ICON_BULB = svg(`<path d="M9 18h6"/><path d="M10 22h4"/><path d="M15.1 14c.2-1 .7-1.7 1.4-2.5A6 6 0 1 0 6 8c0
  1.3.4 2.5 1.5 3.5.7.7 1.2 1.5 1.4 2.5"/>`);
// « surligné(e) » d'une consigne : même marque que le passage surligné de l'énoncé
// nouveau pronom d'un exercice de conjugaison ou de déclinaison (repris de la consigne pour les exercices enregistrés
// avant que le serveur ne l'envoie)
const GENRE = {"je": "n", "nous": "n", "je (masc.)": "m", "je (fém.)": "f", "nous (masc.)": "m", "nous (fém.)": "f",
  "tu (masc.)": "m", "il": "m", "vous (masc.)": "m", "ils": "m",
  "tu (fém.)": "f", "elle": "f", "vous (fém.)": "f", "elles": "f"};
const pronOf = e => {
  if (e.pron) return e.pron;
  const m = /(?:par|celle de) « ([^»]+) »/.exec(e.instruction || "");
  return m && GENRE[m[1]] ? {fr: m[1], g: GENRE[m[1]]} : null;
};
// conjugaison et déclinaison : le nouveau pronom en gras, couleur du genre (bleu masculin, rose féminin, noir neutre)
const instrHtml = (t, pron) => {
  let h = esc(t.replace(/\s*:$/, ".")).replace(/(surlign[ée]+)/, "<mark>$1</mark>");
  if (pron) h = h.replace(`« ${esc(pron.fr)} »`, `« <b class="g-${pron.g}">${esc(pron.fr)}</b> »`);
  return h;
};

function drawMain(s) {
  const e = s.exercise, r = remaining();
  const bar = `<div class="sbar"><div class="clock" id="clock">${String(Math.floor(r / 60)).padStart(2, "0")}:${
    String(Math.floor(r % 60)).padStart(2, "0")}</div>
    <label class="small infochk"><input type="checkbox" id="infochk" ${SE.info ? "checked" : ""}> Informations</label>
    <button class="btn ghost stop" id="stop" type="button">Arrêt de la séance</button></div>`;
  const added = s.lessons_added.length ? `<section><h3>Leçons ajoutées en début de séance</h3>
    ${esc(s.lessons_added.join(", "))}</section>` : "";
  const general = `<section><h3>Exercices posés</h3><b>${s.n_done}</b></section>
    <section><h3>Réussites / échecs</h3><b><span class="ok">${nb(s.n_ok)}</span> / <span class="ko">${s.n_ko}</span></b>
    </section>
    <section><h3>Items de la séance</h3>${s.pool.insuffisant} <span class="bin insuffisant">insuffisants</span>
      ${s.pool.satisfaisant} <span class="bin satisfaisant">satisfaisants</span>${s.pool.termine ? ` · ${
      s.pool.termine} terminé${s.pool.termine > 1 ? "s" : ""}` : ""}</section>${added}`;
  const wire = () => {
    // arrêt prématuré : la séance se clôt sans les questions de vocabulaire
    $("stop").onclick = () => post("/end_main", {early: true});
    $("infochk").onchange = ev => { SE.info = ev.target.checked; localStorage.setItem("prof-info", SE.info ? "1" : "");
      drawMain(SE.s); };
  };
  if (!e) {
    $("view").innerHTML = `<div class="col">${bar}${SE.info ? `<div class="panel info">${general}</div>` : ""}
      <div class="panel"><p>Aucun exercice à proposer : tous tes items sont maîtrisés ou n'ont pas d'exercice
      disponible.</p><button class="btn" id="tovocab">Passer au vocabulaire</button></div></div>`;
    wire(); $("tovocab").onclick = endMain;
    return;
  }
  const info = `<div class="panel info">${general}
    <section><h3>Item ciblé</h3><b>${itemLabel(e.item)}</b>${e.famille ? ` <span class="small muted">·
      ${esc(e.famille)}</span>` : ""}<div style="margin-top:4px"><span class="bin ${e.bin}">${BIN_NAME[e.bin]}</span>
      ${chips(item(e.item).type, e.kind)}<span class="small muted">${e.kind === "focus" ? "" :
        ` · ${SUB_NAME[e.sub]}`}${e.reprise ? " · reprise d'un exercice raté" : ""}</span></div></section>
    <section><h3>Cet item dans la séance</h3><span class="ok">${nb(e.counts.ok)} réussite${e.counts.ok > 1 ? "s" :
      ""}</span> · <span class="ko">${e.counts.ko} échec${e.counts.ko > 1 ? "s" : ""}</span></section>
    <section class="wide"><h3>Items annexes</h3>${e.annex.length ? `<div class="chips">${e.annex.map(a =>
      `<span class="chip">${itemLabel(a)}</span>`).join("")}</div>` : `<span class="small muted">aucun</span>`}
      ${e.kind === "creation" ? `<p class="small muted" style="margin:6px 0 0">En cas de réussite,
        ${e.covered.length > 1
        ? `les ${e.covered.length} items couverts par l'exercice sont crédités` : "l'item ciblé est crédité"} ;
        en cas d'échec, seul l'item ciblé reçoit l'échec.</p>` : ""}</section></div>`;
  // focus de conjugaison et de déclinaison : ni aide ni ampoule
  const noHint = e.kind === "focus" && ["conjugaison", "declinaison"].includes(item(e.item).type);
  const hints = !noHint && e.hint && e.hint.length, variants = (e.constraints || []).some(c => c.v);
  // énoncé : la phrase (hébreu surligné, question de l'expression guidée, ou phrase française à traduire)
  // icônes placées juste après la phrase : livre ouvert = fiche vidéo, ampoule = aide (indices, variantes)
  const ficheTitle = `Voir la fiche : ${item(e.item).label}${e.famille ? ` · ${e.famille}` : ""}`;
  // focus : la phrase s'écrit en streaming à l'arrivée de l'exercice, puis les icônes atterrissent
  // expression guidée (jdr) : la question s'écrit de même, après le dévoilement des contraintes
  const stream = (e.kind === "focus" || e.sub === "jdr") && e.he && SE.streamed !== e.id;
  // traduction (focus ou création) : la phrase française s'écrit de même, puis ses aides arrivent sous les mots
  const streamFr = (e.kind === "focus" || e.sub === "trad") && !e.he && e.fr && SE.streamed !== e.id;
  // aide : sous le passage surligné de la phrase hébraïque quand il y en a un, sinon sous la phrase ; toujours posée
  // (invisible tant qu'on ne la demande pas) pour que la fenêtre ait d'emblée sa hauteur finale
  const under = hints && e.he && e.sub !== "jdr" && (e.marks || []).length;
  // livre et ampoule : ils atterrissent dès que le dernier mot de la phrase est écrit
  // (sans phrase écrite : après le dévoilement des contraintes, sinon tout de suite)
  const toolsLater = SE.toolsShown !== e.id;
  const tools = `<span class="tools${toolsLater ? " later" : ""}" dir="ltr"><button
      class="icon${SE.fiche ? " on" : ""}" type="button"
      data-fiche="${esc(e.item)}" data-inline
      data-rang="${e.fiche_rang || ""}" title="${esc(ficheTitle)}" aria-label="${esc(ficheTitle)}">${ICON_BOOK}</button>
    ${(hints || variants) && !(e.fhint || []).length  // focus de traduction : aides d'office, pas d'ampoule
      ? `<button class="icon ${SE.hint ? "on" : ""}" id="hintbtn" type="button" title="${SE.hint
      ? "Masquer l'aide" : "Afficher l'aide"}" aria-label="${SE.hint ? "Masquer l'aide" : "Afficher l'aide"}"
      aria-pressed="${SE.hint}">${ICON_BULB}</button>` : ""}</span>`;
  const below = under ? e.hint.map(mixed).join("<br>") : "";
  SE.below = below;
  const fr = e.fhint && SE.hint ? frenchHtml(e.fr, e.fhint) : null;
  const enonce = e.he ? `<div class="sent" dir="rtl" lang="he"><span id="stxt">${stream ? "" : e.sub === "jdr"
    ? esc(e.he) : sentenceHtml(e.he, e.marks, below)}</span></div>` : e.fr ? `<div class="frs${fr
    ? " withhints" : ""}${streamFr ? " streaming" : ""}"><span id="stxt">${streamFr ? "" : fr ? fr.html
    : esc(e.fr)}</span></div>` : "";
  const hint = fr ? (fr.rest.length ? `<div class="hint${streamFr ? " wait" : ""}">${fr.rest.map(h =>
    `<div>${fhintHtml(h)}</div>`).join("")}
    </div>` : "") : hints && !under
    ? `<div class="hint">${e.hint.map((h, k) => `<div style="--i:${k}"><span class="vt">${mixed(h)}</span></div>`)
      .join("")}</div>` : "";
  // arrivée d'un exercice : surlignage et coloration de la consigne animés 1 s après l'affichage
  const intro = SE.intro !== e.id;
  SE.intro = e.id;
  const qhtml = instrHtml(e.instruction, pronOf(e));
  const animated = intro && /<mark>|<b class="g-/.test(qhtml);
  const question = `<div class="instr${intro ? " intro" : ""}">${consigne(qhtml, null)}</div>`;
  // création : à l'arrivée de l'exercice, les contraintes se dévoilent une à une
  // contraintes en tuiles sur une ligne (« pop » à l'arrivée) ; l'ampoule affiche le mot hébreu sous chaque tuile
  // aide qui vient d'être demandée : sous chaque tuile, trait tracé puis mot déroulé (comme le focus de traduction)
  const hintAnim = SE.hintAnim === e.id;
  SE.hintAnim = null;
  const ctr = e.constraints ? `<ul class="ctr${intro ? " intro" : ""}${hintAnim ? " hintanim" : ""}">${
    e.constraints.map((c, k) => `<li style="--i:${k}"><span class="ctile">${mixed(ctrShort(c.c))}</span>${c.v
    ? `<span class="var"><span class="vt">${mixed(ctrHe(c.v))}</span></span>` : ""}</li>`).join("")}</ul>` : "";
  // expression guidée : consigne, contraintes, puis la question ; sinon consigne, phrase, aide, contraintes
  // livre et ampoule en bas de la fenêtre, dans l'angle opposé au début de la phrase (hébreu : à gauche ; français ou
  // sans phrase : à droite), sous un petit trait gris
  const foot = `<div class="exofoot ${e.he ? "left" : "right"}"><div class="exotools">${tools}</div></div>`;
  const body = (e.sub === "jdr" ? question + ctr + enonce + hint : question + enonce + hint + ctr) + foot;
  // deux fenêtres : l'exercice (consigne, phrase, aides, livre et ampoule), puis l'évaluation (Réussite / Échec) ;
  // la fiche s'ouvre sous l'évaluation
  $("view").innerHTML = `<div class="col">${bar}${SE.info ? info : ""}<div class="panel exo${SE.hint ? ""
    : " hint-off"}${hintAnim ? " hintanim" : ""}">
      <div class="ptitle">Exercice</div>${body}</div>
    <div class="panel evalp"><div class="ptitle">Évaluation</div>
      <div class="verdict">${SMILEYS}</div>${e.answer ? `<div class="answer" id="answer">
        <hr class="anssep"><div class="ans-he" dir="rtl" lang="he" id="anshe">${esc(e.answer.he)}</div>
        <div class="ans-fr" id="ansfr">${esc(e.answer.fr)}</div></div>` : ""}</div>
    ${ficheBox()}</div>`;
  if (SE.fiche) { wireFiche(SE.fiche.anim); SE.fiche.anim = false; }
  if (fr && !streamFr) unclash(document.querySelector(".frs.withhints"));
  wire();
  // aide demandée (ampoule) pendant l'exercice : une réussite vaut 0,5 ; la fiche vidéo ne compte pas
  const hinted = SE.hintUsed === e.id;
  const verdict = success => {
    if (SE.busy) return;
    if (success) stampScore(hinted ? 0.5 : 1);
    return e.answer ? showAnswer(e, {exercise_id: e.id, success, hinted})
      : post("/answer", {exercise_id: e.id, success, hinted});
  };
  $("yes").onclick = () => verdict(true);
  $("no").onclick = () => verdict(false);
  // trait sous les boutons : de la largeur des deux boutons
  if (e.answer) document.querySelector(".anssep").style.width =
    `${$("no").getBoundingClientRect().right - $("yes").getBoundingClientRect().left}px`;
  if ($("hintbtn")) $("hintbtn").onclick = () => { SE.hint = !SE.hint; SE.hintAnim = SE.hint ? e.id : null;
    if (SE.hint) SE.hintUsed = e.id;
    drawMain(SE.s); };
  clearTimeout(SE.toolsTimer);
  if (toolsLater && !stream && !streamFr) {
    const ctrEnd = intro && e.constraints ? 400 + 500 * e.constraints.length : 0;
    if (ctrEnd) SE.toolsTimer = setTimeout(() => landTools(e.id), ctrEnd); else landTools(e.id);
  }
  // la phrase hébraïque commence à s'écrire après la dernière animation de la consigne (1 s + 0,6 s)
  clearTimeout(SE.introTimer);
  if (stream) {
    SE.streamed = e.id;
    const el = $("stxt");
    reserveHeight(el, e.sub === "jdr" ? esc(e.he) : sentenceHtml(e.he, e.marks, below));
    // expression guidée : après la dernière contrainte (dévoilées à 0,4 s puis toutes les 0,5 s, en 0,5 s chacune)
    const wait = e.sub === "jdr" ? 400 + 500 * (e.constraints || []).length + 100 : animated ? 1600 : 0;
    if (wait) SE.introTimer = setTimeout(() => streamSentence(el, e), wait); else streamSentence(el, e);
  }
  if (streamFr) {
    SE.streamed = e.id;
    reserveHeight($("stxt"), fr ? fr.html : esc(e.fr));
    streamFrench($("stxt"), e, fr);
  }
}

// Fiche vidéo de l'item, sous la fenêtre de l'exercice ; elle se dévoile de haut en bas à l'ouverture
// La fiche est affichée telle quelle (sans cadre autour), à la largeur de l'exercice et à sa hauteur réelle : seule
// la page défile. Le livre ouvert l'ouvre et la ferme.
function ficheBox() {
  const f = SE.fiche;
  if (!f) return "";
  return `<div class="fichebox" id="fichebox"><iframe id="ficheframe" title="Fiche vidéo" scrolling="no"
    src="${ficheUrl(f.id, f.rang)}"></iframe></div>`;
}
const FICHE_INLINE = `html, body { height: auto !important; overflow: visible !important; background: transparent;
    margin: 0; }
  .app { height: auto; display: block; } .main { display: block; }
  .read { overflow: visible; padding: 24px 28px 32px; background: var(--bg); border: 1px solid var(--line);
    border-radius: 8px; }
  .sheet { max-width: none; }
  /* en séance : seules les rubriques pédagogiques (pas de leçons, de post-it ni de contraintes de création) */
  .eyebrow, .meta, .versions, .r-old, .serie, .r-ctr, .r-post, .nav, details.refs, .from, .src, .cback, .maj
    { display: none !important; }
  /* tailles (un tiers sous celles de l'exercice) : français 17 px, hébreu 35 px */
  .sheet, .sheet p, .sheet li, .ex-fr, .ex-ph, .sch-fr, .sch-fr .key, .sch-der, .cases h4, .sheet h4, .pgrp,
  .ref td.txt,
  .ref td.who, .ref h4, .mould .n { font-size: 17px !important; line-height: 1.5 !important; }
  .sheet h3 { font-size: 13.5px !important; }
  .ref th { font-size: 12px !important; }
  .form, .form.sent, .ref td.who-he, .sch-he, .sch-he .key
    { font-size: 35px !important; line-height: 1.35 !important; }
  /* phrases d'exemple : un tiers plus petites que l'hébreu des tables (le schéma garde 35 px) */
  .ex-he { font-size: 23.5px !important; line-height: 1.35 !important; }
  .sch-he .wd { line-height: 1.35 !important; }
  /* paragraphes d'explication : sur toute la largeur de la fiche, justifiés */
  .sheet p { max-width: none !important; text-align: justify; }
  /* tables de référence : une seule taille d'hébreu pour toutes les tables ; retour à la ligne permis partout */
  .ref td .form, .ref td .ph, .ref td.who-he, .ref td.who, .old-t td .form { white-space: normal !important; }
  .ref td .form, .ref td.who-he, .old-t td .form { font-size: 35px !important; }
  /* titre : proportions de l'exercice (français = consigne 25,5 px, normal ; hébreu = phrase 52 px), centré */
  .sheet h2 { font-size: 25.5px !important; font-weight: 400 !important; text-align: center; line-height: 1.3; }
  .sheet h2 .he { font-size: 52px !important; font-weight: 600; }
  /* phrase mêlant français et hébreu : une seule taille, celle du français (sauf le titre) */
  .sheet :not(h2) > .he { font-size: inherit !important; }
  /* exemples, dans toutes les rubriques : puce à gauche (fin de la phrase hébraïque), puis, justifiées à gauche,
     la phrase hébraïque, la phonétique et la traduction */
  .sheet .exs li { display: flex !important; flex-direction: column !important; align-items: flex-start !important;
    padding: 0 0 0 20px !important; text-align: left !important; direction: ltr; }
  .sheet .exs li::before { left: 2px !important; right: auto !important; top: 12px !important; }
  .sheet .exs li > .ex-line { order: 1 !important; justify-content: flex-start !important; }
  .sheet .exs li > .ex-ph { order: 2 !important; text-align: left !important; }
  .sheet .exs li > .ex-fr { order: 3 !important; text-align: left !important; }`;
function wireFiche(anim) {
  const fr = $("ficheframe");
  if (!fr) return;
  fr.onload = () => {
    const d = fr.contentDocument;
    if (!d) return;
    const st = d.createElement("style");
    st.textContent = FICHE_INLINE;
    d.head.appendChild(st);
    // titre : sans le rang dans la série, ex. « (3/9) »
    d.querySelectorAll(".sheet h2").forEach(h => {
      const w = d.createTreeWalker(h, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) w.currentNode.nodeValue = w.currentNode.nodeValue.replace(/\s*\(\d+\s*\/\s*\d+\)/g, "");
    });
    const fit = () => { fr.style.height = d.documentElement.scrollHeight + "px"; };
    fit();
    new ResizeObserver(fit).observe(d.body);
    if (anim) $("fichebox").classList.add("unveil");
  };
}

// Affichage de la phrase caractère par caractère (comme la réponse d'un chatbot), passage surligné compris
// Avant l'écriture en streaming : la phrase complète est posée un instant pour mesurer la fenêtre Exercice, dont la
// hauteur est alors fixée, puis vidée ; la fenêtre ne grandit donc pas pendant l'écriture.
// livre et ampoule : atterrissage (après « delay » secondes), une seule fois par exercice
function landTools(id, delay = 0) {
  SE.toolsShown = id;
  document.querySelectorAll(".exo .tools.later .icon").forEach((b, i) => {
    b.style.animationDelay = `${delay + i * 0.12}s`; b.classList.add("arrive"); });
}
function reserveHeight(el, html) {
  const panel = el && el.closest(".panel");
  if (!panel) return;
  el.innerHTML = html;
  const box = el.closest(".frs.withhints");
  if (box) unclash(box);
  panel.style.minHeight = `${panel.offsetHeight}px`;
  el.innerHTML = "";
}
// Création : après Réussite / Échec, une réponse possible s'écrit sous les boutons (caractère par caractère), puis sa
// traduction se balaie en dessous ; 5 s après la fin des animations, l'exercice suivant arrive. Aucune place n'est
// réservée : au clic, la fenêtre Évaluation s'agrandit d'abord vers le bas, puis la réponse apparaît.
async function showAnswer(e, body) {
  if (SE.busy) return;
  SE.busy = true;
  $("yes").disabled = $("no").disabled = true;
  const box = $("answer"), he = $("anshe"), fr = $("ansfr");
  // la fenêtre Évaluation s'agrandit d'abord vers le bas (tirage), puis la réponse s'écrit
  const h = box.scrollHeight;
  box.classList.add("open"); box.style.height = `${h}px`;
  await new Promise(res => setTimeout(res, 450));
  he.innerHTML = `<span class="ghost">${esc(e.answer.he)}</span>`; box.classList.add("on");
  let next;
  const req = api(`/session/${SE.s.id}/answer`, body).then(r => { next = r; }, () => { next = null; });
  const n = e.answer.he.length;
  await new Promise(res => { let k = 0; const t = setInterval(() => { k += 1;
    // la phrase entière est posée (reste invisible) : centrée dès le départ, les lettres écrites ne bougent pas
    const rest = e.answer.he.slice(k);
    he.innerHTML = esc(e.answer.he.slice(0, k)) + (rest ? `<span class="ghost">${esc(rest)}</span>` : "");
    if (k >= n) { clearInterval(t); res(); } }, Math.min(45, 2200 / n)); });
  fr.classList.add("sweep");
  await new Promise(res => setTimeout(res, 700 + 5000));
  await req;
  SE.busy = false;
  if (!next) return post("/answer", body);
  SE.s = next; SE.t0 = Date.now(); SE.rem0 = SE.s.remaining;
  SE.hint = hintDefault(); SE.reveal = false; SE.fiche = null;
  drawSeance();
}
// réussite : le score gagné (+1, ou +0,5 si l'aide a été affichée) se pose comme un coup de tampon au-dessus des
// smileys, puis s'estompe (option D). Posé sur la page, il survit au passage à l'exercice suivant.
function stampScore(v) {
  const r = document.querySelector(".evalp .verdict").getBoundingClientRect();
  const el = document.createElement("div");
  el.className = `stamp ${v === 1 ? "full" : "half"}`;
  el.textContent = v === 1 ? "+1" : "+0,5";
  el.style.left = `${r.left + r.width / 2}px`;
  el.style.top = `${r.top + r.height / 2}px`;
  el.addEventListener("animationend", () => el.remove());
  document.body.appendChild(el);
}
// boutons Réussite / Échec : un smiley qui sourit et un smiley qui pleure, trait noir sur fond blanc
const FACE = mouth => `<svg viewBox="0 0 48 48" width="60" height="60" fill="none" stroke="currentColor"
  stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="24" cy="24" r="20"/>
  <circle cx="17.5" cy="19.5" r="1.6" fill="currentColor" stroke="none"/>
  <circle cx="30.5" cy="19.5" r="1.6" fill="currentColor" stroke="none"/>${mouth}</svg>`;
const SMILEYS = `<button class="face yes" id="yes" type="button" title="Réussite" aria-label="Réussite">${FACE(
  '<path d="M15.5 28.5q8.5 8 17 0"/>')}</button><button class="face no" id="no" type="button" title="Échec"
  aria-label="Échec">${FACE('<path d="M16 34q8-6.5 16 0"/>' // bouche triste
    + '<path d="M17.5 23.5q-1.6 3.4 0 5.4q1.6-2 0-5.4z"/>')}</button>`; // larme
function streamSentence(el, e) {
  clearInterval(SE.streamTimer);
  if (!el.isConnected) return;
  const n = e.he.length, HL = 0.5;  // HL : durée du surlignage (s), avant l'atterrissage des icônes
  let k = 0;
  SE.streamTimer = setInterval(() => {
    k += 1;
    if (!el.isConnected) return clearInterval(SE.streamTimer);
    if (k < n) { el.innerHTML = esc(e.he.slice(0, k)) + '<span class="caret"></span>'; return; }
    // phrase complète : le passage à modifier se surligne
    clearInterval(SE.streamTimer);
    el.innerHTML = (e.sub === "jdr" ? esc(e.he) : sentenceHtml(e.he, e.marks, SE.below))
      .replaceAll("<mark>", '<mark class="appear">');
    landTools(e.id, (e.marks || []).length ? HL : 0);
  }, Math.min(45, 2200 / n));
}

// Focus de traduction : la phrase française s'écrit caractère par caractère, puis les mots aidés se soulignent et
// leurs aides se déroulent dessous l'une après l'autre (option C : tracé puis déroulé), puis les icônes.
function streamFrench(el, e, fr) {
  clearInterval(SE.streamTimer);
  if (!el || !el.isConnected) return;
  const n = e.fr.length, box = el.closest(".frs");
  let k = 0;
  SE.streamTimer = setInterval(() => {
    k += 1;
    if (!el.isConnected) return clearInterval(SE.streamTimer);
    if (k < n) { el.innerHTML = esc(e.fr.slice(0, k)) + '<span class="caret"></span>'; return; }
    clearInterval(SE.streamTimer);
    el.innerHTML = fr ? fr.html : esc(e.fr);
    const mks = [...el.querySelectorAll(".mk")];
    mks.forEach((m, i) => m.style.setProperty("--d", `${(0.2 + i * 0.18).toFixed(2)}s`));
    if (fr) unclash(box);
    box.classList.add("on");
    const late = mks.length ? 0.2 + (mks.length - 1) * 0.18 + 0.75 : 0;  // fin du dernier déroulé
    const rest = box.parentNode.querySelector(".hint.wait");
    if (rest) setTimeout(() => rest.classList.add("shown"), late * 1000);
    landTools(e.id, late);
  }, Math.min(45, 2200 / n));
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
    <div class="q">${consigne(`Comment dit-on « ${esc(q.fr)} » ?`, "vocabulaire")}</div>
    ${SE.reveal ? `<div class="a" dir="rtl">${esc(q.he)}</div><div class="small muted">leçon ${esc(q.lesson)}</div>
      <div class="verdict" style="justify-content:center">${SMILEYS}</div>`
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
      <div class="tile"><div class="k">Réussites / échecs</div><div class="v"><span class="ok">${nb(s.n_ok)}</span> /
        <span class="ko">${s.n_ko}</span></div></div>
      <div class="tile"><div class="k">Vocabulaire</div><div class="v">${vq.filter(q => q.success).length} /
        ${vq.length}</div></div>
      <div class="tile"><div class="k">Leçons ajoutées</div><div class="v">${s.lessons_added.length}</div>
        <div class="small muted">${esc(s.lessons_added.join(", "))}</div></div></div>
    <div class="panel"><h2>Items révisés</h2>
      <table class="t"><thead><tr><th>Item</th><th>Type</th><th class="n">Réussites</th><th class="n">Échecs</th>
        <th class="n">dont ciblé</th></tr></thead><tbody>${s.recap.map(x => `<tr><td>${itemLabel(x.id)}</td>
        <td class="muted">${TYPE_NAME[item(x.id).type]}</td><td class="n ok">${nb(x.ok)}</td>
        <td class="n ko">${x.ko}</td>
        <td class="n muted">${x.targeted}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">Aucun
          exercice.</td></tr>`}
      </tbody><tfoot><tr><td colspan="2"><b>Total des évaluations</b></td><td class="n ok"><b>${nb(tot[0])}</b></td>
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

// ---------- mon parcours ----------
// Un seul graphique : maîtrise M (et projection de R sur 30 jours) ou stabilité S, pour les items choisis dans les
// cinq menus. Couleurs de série (validées daltonisme, ordre fixe), attribuées à l'item tant qu'il reste choisi.
const SERIES = ["#6b3fd4", "#e8741c", "#00a888", "#d28e05", "#e24d8b", "#008a17"];
const MENUS = [["conjugaison", "Conjugaison"], ["declinaison", "Déclinaison"], ["vocabulaire", "Vocabulaire"],
  ["concept", "Concept"], ["interrogatif", "Mots interrogatifs"]];
const VOC = "vocabulaire";
const PV = {sel: null, stab: false, xs: "date", open: null, sort: "chrono"};

async function renderParcours() {
  const h = await api("/history"), st = h.state, C = S.course.constants;
  const byItem = {};
  h.evaluations.forEach(e => (byItem[e.item_id] = byItem[e.item_id] || []).push(e));
  const stOf = Object.fromEntries(st.items.map(x => [x.id, x]));
  if (!PV.sel) {
    PV.sel = new Map();
    st.items.filter(x => x.bin !== "maitrise" && x.n_eval).slice(0, 3).forEach(x => pick(x.id));
  }
  function pick(id) {
    const used = new Set(PV.sel.values()), k = SERIES.findIndex((_, i) => !used.has(i));
    if (k >= 0) PV.sel.set(id, k);
  }
  const v = st.vocab;
  const keep = f => { const y = scrollY; f(); draw(); scrollTo(0, y); };
  const menuItems = t => t === VOC ? [{id: VOC, label: "Score de vocabulaire", r: v.score}]
    : st.items.filter(x => item(x.id).type === t);
  const draw = () => {
    const menus = MENUS.map(([t, name]) => {
      const xs = menuItems(t), n = xs.filter(x => PV.sel.has(x.id)).length;
      return `<div class="dd"><button class="ddbtn ${n ? "on" : ""}" data-dd="${t}" type="button">${name}${n
        ? ` (${n})` : ""} ▾</button>${PV.open === t ? `<div class="ddpanel">${xs.map(x => `<label><input
        type="checkbox" data-sel="${esc(x.id)}" ${PV.sel.has(x.id) ? "checked" : PV.sel.size >= SERIES.length
          ? "disabled" : ""}>${PV.sel.has(x.id) ? `<i style="background:${SERIES[PV.sel.get(x.id)]}"></i>` : ""}
        <span>${t === VOC ? esc(x.label) : itemLabel(x.id)}</span>${x.bin ? `<span class="bin ${x.bin}">${pct(x.r)}
        </span>` : x.r !== null && x.r !== undefined ? `<span class="small muted">${pct(x.r)}</span>` : ""}</label>`)
        .join("") || `<p class="small muted">Aucun item de ce type dans ta liste.</p>`}</div>` : ""}</div>`;
    }).join("");
    const sel = [...PV.sel.keys()];
    const legend = sel.map(id => `<span><b class="sw" style="background:${SERIES[PV.sel.get(id)]}"></b>${id === VOC
      ? "Score de vocabulaire" : itemLabel(id)}</span>`).join("");
    $("view").innerHTML = `<h1>Mon parcours</h1>
    <div class="tiles">${BINS.map(([k, n, r]) => `<div class="tile b-${k}"><div class="k">${n} (${r})</div>
      <div class="v">${st.bins[k]}</div></div>`).join("")}
      <div class="tile"><div class="k">Vocabulaire (questions de fin de séance)</div>
        <div class="v">${v.score === null ? "–" : pct(v.score)}</div><div class="small muted">${v.ok} / ${v.n}
          réussies</div></div></div>
    <div class="panel"><div class="toolbar menus">${menus}
      <label class="small stabchk"><input type="checkbox" id="stab" ${PV.stab ? "checked" : ""}> Stabilité</label>
      <span class="small muted">Axe</span><div class="seg" id="xs"><button data-v="date" class="${PV.xs === "date"
        ? "on" : ""}">Date</button><button data-v="index" class="${PV.xs === "index" ? "on" : ""}">N°
        d'évaluation</button></div>
      ${sel.length ? `<button class="link small" id="none" type="button">Tout effacer</button>` : ""}</div>
      ${sel.length ? `<div class="legend series">${legend}</div>
      <div class="legend"><span><i style="background:#1f6feb"></i>réussite</span><span><i
        style="background:#d62828"></i>échec</span>${!PV.stab && PV.xs === "date" ? `<span><svg width="22"
        height="8"><line x1="0" x2="22" y1="4" y2="4" stroke="#6e6e6e" stroke-width="2" stroke-dasharray="5 4"/></svg>
        projection de R(t) sur 30 jours sans exercice</span>` : ""}</div>
      ${bigChart(sel, byItem, stOf, h.vocab, st.now, C)}
      ${PV.stab && PV.sel.has(VOC) ? `<p class="small muted">Le vocabulaire n'a pas de stabilité : il n'apparaît
        qu'en mode maîtrise.</p>` : ""}${PV.xs === "index" && !PV.stab ? `<p class="small muted">La projection à 30
        jours n'apparaît qu'avec l'axe des dates.</p>` : ""}`
      : `<p class="muted">Choisis des items dans les menus pour afficher leurs courbes (${SERIES.length} au
        plus).</p>`}</div>
    ${vocabPanel(h.vocab, v)}
    ${itemsTable(st)}`;
    $("view").querySelectorAll("[data-dd]").forEach(b => b.onclick = ev => { ev.stopPropagation();
      keep(() => { PV.open = PV.open === b.dataset.dd ? null : b.dataset.dd; }); });
    $("view").querySelectorAll(".ddpanel").forEach(p => p.onclick = ev => ev.stopPropagation());
    $("view").querySelectorAll("[data-sel]").forEach(c => c.onchange = () => keep(() => {
      c.checked ? pick(c.dataset.sel) : PV.sel.delete(c.dataset.sel); }));
    $("stab").onchange = ev => keep(() => { PV.stab = ev.target.checked; });
    $("xs").onclick = e => { const b = e.target.closest("button"); if (b) keep(() => { PV.xs = b.dataset.v; }); };
    if ($("none")) $("none").onclick = () => keep(() => PV.sel.clear());
    if ($("sort")) $("sort").onclick = e => { const b = e.target.closest("button"); if (b) keep(() => {
      PV.sort = b.dataset.v; }); };
  };
  PV.closer = () => { if (PV.open && location.hash.startsWith("#/parcours")) { PV.open = null;
    const y = scrollY; draw(); scrollTo(0, y); } };
  draw();
}
document.addEventListener("click", () => PV.closer && PV.closer());

function bigChart(sel, byItem, stOf, vocab, now, C) {
  const W = 1000, H = 380, L = 50, R = 16, T = 12, B = 28;
  const series = [];
  for (const id of sel) {
    const color = SERIES[PV.sel.get(id)];
    if (id === VOC) {
      if (PV.stab) continue;
      let ok = 0;
      const pts = vocab.map((q, k) => { ok += q.success ? 1 : 0; return {x: PV.xs === "date" ? q.at : k + 1,
        y: ok / (k + 1), ok: !!q.success, tip: `Vocabulaire · question ${k + 1} · ${fmtDate(q.at)}<br>« ${esc(q.fr)} »
        · ${q.success ? "réussie" : "échouée"}<br>Score cumulé : ${pct(ok / (k + 1))}`}; });
      series.push({color, pts, line: pts.map(p => [p.x, p.y]), dash: []});
      continue;
    }
    const evs = byItem[id] || [], cur = stOf[id], lab = esc(item(id).label);
    const tipE = (e, k) => `${lab}<br>Évaluation ${k + 1} · ${fmtDate(e.at)}<br>${
      e.success ? (e.success < 1 ? "Réussite avec aide (0,5)" : "Réussite") : "Échec"} · ${e.kind}${
      e.target ? "" : " (créditée par une création)"}<br>M = ${pct(e.m)} · S = ${
      e.s.toFixed(1)} j`;
    const pts = evs.map((e, k) => ({x: PV.xs === "date" ? e.at : k + 1, y: PV.stab ? e.s : e.m, ok: !!e.success,
      tip: tipE(e, k)}));
    const start = PV.xs === "index" ? [[0, PV.stab ? C.S_INITIAL : 0]] : [];
    let dash = [];
    if (!PV.stab && PV.xs === "date" && cur && cur.last_at !== null) {
      // R(t) depuis la dernière évaluation jusqu'à dans 30 jours
      const t0 = cur.last_at, t1 = now + 30 * DAY;
      for (let k = 0; k <= 60; k++) { const t = t0 + (t1 - t0) * k / 60;
        dash.push([t, cur.m * Math.pow(C.RHO, ((t - t0) / DAY) / cur.s)]); }
      const r30 = dash[dash.length - 1][1];
      pts.push({x: t1, y: r30, ok: undefined, color, tip: `${lab}<br>Dans 30 jours sans exercice : R = ${pct(r30)}
        <br>Aujourd'hui : R = ${pct(cur.r)}`});
    }
    series.push({color, pts, line: [...start, ...pts.filter(p => p.ok !== undefined).map(p => [p.x, p.y])], dash});
  }
  const allX = series.flatMap(s => [...s.pts.map(p => p.x), ...s.line.map(p => p[0]), ...s.dash.map(p => p[0])]);
  if (!PV.stab && PV.xs === "date") allX.push(now);
  if (!allX.length) return `<p class="muted">Pas encore d'évaluation pour ces items.</p>`;
  let x0 = Math.min(...allX), x1 = Math.max(...allX);
  if (x1 === x0) x1 = x0 + (PV.xs === "date" ? DAY : 1);
  const ymax = PV.stab ? Math.max(10, ...series.flatMap(s => s.pts.map(p => p.y))) * 1.1 : 1;
  const X = x => L + (x - x0) / (x1 - x0) * (W - L - R), Y = y => T + (1 - y / ymax) * (H - T - B);
  const yt = PV.stab ? niceTicks(ymax) : [0, .25, .5, .75, 1];
  let g = yt.map(y => `<line x1="${L}" x2="${W - R}" y1="${Y(y)}" y2="${Y(y)}" stroke="#eee"/><text x="${L - 6}"
    y="${Y(y) + 4}" text-anchor="end">${PV.stab ? y + " j" : pct(y)}</text>`).join("");
  if (!PV.stab) [[C.SEUIL_SATISFAISANT, "50 %"], [C.SEUIL_MAITRISE, "85 %"]].forEach(([y, t]) => {
    g += `<line x1="${L}" x2="${W - R}" y1="${Y(y)}" y2="${Y(y)}" stroke="#141414" stroke-dasharray="3 3"/>
      <text x="${W - R}" y="${Y(y) - 4}" text-anchor="end">${t}</text>`; });
  for (let k = 0; k <= 6; k++) {
    const x = x0 + (x1 - x0) * k / 6;
    if (PV.xs !== "date" && k && Math.round(x) === Math.round(x0 + (x1 - x0) * (k - 1) / 6)) continue;
    g += `<text x="${X(x)}" y="${H - 8}" text-anchor="middle">${PV.xs === "date" ? fmtDay(x) : Math.round(x)}</text>`;
  }
  if (!PV.stab && PV.xs === "date") g += `<line x1="${X(now)}" x2="${X(now)}" y1="${T}" y2="${H - B}" stroke="#a3a3a3"
    stroke-width="1"/><text x="${X(now) + 4}" y="${T + 10}">aujourd'hui</text>`;
  g += `<line x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}" stroke="#bbb"/>`;
  const path = ps => ps.map((p, k) => `${k ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join("");
  for (const s of series) {
    if (s.dash.length > 1) g += `<path d="${path(s.dash)}" fill="none" stroke="${s.color}" stroke-width="2"
      stroke-dasharray="5 4" opacity=".8"/>`;
    if (s.line.length > 1) g += `<path d="${path(s.line)}" fill="none" stroke="${s.color}" stroke-width="2"/>`;
  }
  for (const s of series) g += s.pts.map(p => `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="${p.ok === undefined ? 4 : 5}"
    fill="${p.ok === undefined ? "#fff" : p.ok ? "#1f6feb" : "#d62828"}" stroke="${p.ok === undefined ? s.color :
    "#fff"}" stroke-width="2"/><circle cx="${X(p.x)}" cy="${Y(p.y)}" r="10" fill="transparent"
    data-tip="${esc(p.tip)}"/>`).join("");
  return `<div class="chart big"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${PV.stab ? "Stabilité S"
    : "Maîtrise M"} des items choisis">${g}</svg></div>`;
}

function vocabPanel(vocab, v) {
  const by = {};
  vocab.forEach(q => { const w = by[q.element] = by[q.element] || {fr: q.fr, he: q.he, lesson: q.lesson, ok: 0, ko: 0};
    q.success ? w.ok++ : w.ko++; w.last = q.success; w.at = q.at; });
  const rows = Object.values(by).sort((a, b) => b.at - a.at);
  return `<div class="panel" style="margin-top:18px"><h2>Vocabulaire</h2>
    <p class="small muted">Score : ${v.score === null ? "pas encore de question" : `${pct(v.score)} (${v.ok} / ${v.n}
      questions réussies)`} · ${rows.length} mot${rows.length > 1 ? "s" : ""} ou verbe${rows.length > 1 ? "s" : ""}
      déjà demandés</p>
    ${rows.length ? `<div class="itemlist"><table class="t"><thead><tr><th>Français</th><th>Hébreu</th><th>Leçon</th>
      <th class="n">Réussites</th><th class="n">Échecs</th><th>Dernière réponse</th></tr></thead><tbody>${rows.map(w =>
      `<tr><td>${esc(w.fr)}</td><td dir="rtl" class="he">${esc(w.he)}</td><td class="muted">${esc(w.lesson)}</td>
      <td class="n ok">${w.ok}</td><td class="n ko">${w.ko}</td><td class="small ${w.last ? "ok" : "ko"}">${w.last
        ? "réussie" : "échouée"} · ${fmtDate(w.at)}</td></tr>`).join("")}</tbody></table></div>` : ""}</div>`;
}

function itemsTable(st) {
  const order = [...st.items];
  if (PV.sort === "bac") order.sort((a, b) => a.r - b.r);
  return `<div class="panel" style="margin-top:18px"><div class="toolbar"><h2 style="margin:0">Détail des items
    (${st.items.length})</h2><span class="muted small">leçons ouvertes jusqu'à ${esc(st.last_lesson || "–")}</span>
    <div class="seg" id="sort" style="margin-left:auto"><button data-v="chrono" class="${PV.sort === "chrono" ? "on"
      : ""}">Chronologique</button><button data-v="bac" class="${PV.sort === "bac" ? "on" : ""}">Par
      maîtrise</button></div></div>
    <div class="itemlist"><table class="t"><thead><tr><th>Item</th><th>Bac</th><th class="n">R(t)</th><th
      class="n">M</th><th class="n">S (jours)</th><th class="n">Évaluations</th><th>Dernière</th></tr></thead><tbody>
    ${order.map(x => `<tr><td>${itemLabel(x.id)}</td><td><span class="bin ${x.bin}">${BIN_NAME[x.bin]}</span></td>
      <td class="n">${pct(x.r)}</td><td class="n">${x.m.toFixed(2)}</td><td class="n">${x.s.toFixed(1)}</td>
      <td class="n">${x.n_eval}</td><td class="small muted">${x.last_at ? fmtDate(x.last_at) : "jamais"}</td></tr>`)
      .join("")}</tbody></table></div></div>`;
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
        "insuffisant, moins de 50 % de réussite dans la séance"}</span></li>`).join("")}</ul>
    <label class="small"><input type="checkbox" data-done="${m.id}" ${m.done ? "checked" : ""}> fait</label></div>`;
  const comHtml = m => { const b = m.body, rate = b.exercices ? Math.round(100 * b.reussites / b.exercices) : 0;
    return `<div class="msg"><div class="when">${fmtDate(m.at)}</div><b>${esc(m.title)}</b>
    <p>${b.interrompue ? "La séance a été interrompue. " : ""}${b.exercices} exercice${b.exercices > 1 ? "s" : ""},
      ${nb(b.reussites)} réussi${b.reussites > 1 ? "s" : ""} (${rate} %).${b.vocab.n ? ` Vocabulaire : ${b.vocab.ok} /
        ${b.vocab.n}.` : ""}
      ${b.lecons.length ? ` Leçons ajoutées : ${esc(b.lecons.join(", "))}.` : ""}</p>
    ${b.progres.length ? `<p>Tes plus nets progrès :</p><ul>${b.progres.map(p => `<li>${itemLabel(p.item)} :
      ${pct(p.avant)} → ${pct(p.apres)}</li>`).join("")}</ul>` : ""}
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
