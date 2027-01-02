// Prof d'hébreu : accueil (compte, PIN à 4 chiffres), menu, séance, mon parcours, ressources.
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);
const heRun = /[֐-׿][֐-׿\s,.'"?!:;׳״\-־+·]*[֐-׿?]|[֐-׿]/g;
const mixed = s => esc(s).replace(heRun, m => `<bdi dir="rtl" class="he">${m}</bdi>`);
const pct = r => `${Math.round(r * 100)} %`;
const DAY = 86400;
// « en veille » : item déjà maîtrisé (≥ 85 %) redescendu entre 50 et 85 % ; il n'est plus ciblé (seulement pratiqué
// comme item annexe) et redevient à pratiquer sous 50 %
// « à éprouver » : item déjà maîtrisé repassé sous 50 % (prioritaire dans la jauge de la séance)
const BINS = [["eprouver", "À éprouver", "déjà maîtrisé, < 50 %"], ["insuffisant", "Insuffisant", "< 50 %"],
  ["satisfaisant", "Satisfaisant", "50 – 85 %"],
  ["veille", "En veille", "déjà maîtrisé, 50 – 85 %"], ["maitrise", "Maîtrise", "≥ 85 %"]];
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
  return `/fiches.html?embed=1&v=9#k=${encodeURIComponent(f.id)}|${rang || f.rang}`; };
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
    // ouverture / fermeture sur place : le reste de l'écran (exercice, évaluation en cours) n'est pas redessiné
    // les autres fiches (racines) restent ouvertes ; le livre ouvre ou referme la seule fiche pédagogique
    const old = document.querySelector('#view .fichewrap[data-key^="f:"]');
    if (old) { old.remove(); SE.fiche = null; b.classList.remove("on"); return; }
    SE.fiche = {id: b.dataset.fiche, rang: b.dataset.rang, anim: true};
    b.classList.add("on");
    const w = addFiche(document.querySelector("#view .evalp"), ficheBox());
    wireFiche(false, w.querySelector("iframe")); revealFiche(null, w); SE.fiche.anim = false;
    return;
  }
  // accueil (sous les logos) et programme de la séance (sous le programme) : fiche comme en séance (même largeur,
  // dévoilement de haut en bas, l'écran se place au début de la fiche)
  if (b.dataset.home !== undefined) {
    // les fiches déjà ouvertes restent ouvertes ; second clic sur la même tuile ou le même passage : sa fiche (et
    // la fiche racine ouverte avec elle) se referme
    const key = `h:${b.dataset.fiche}|${b.dataset.rang || ""}`;
    const rw = b.matches("mark") && b.querySelector(".rword");
    if (removeFiche(key)) {
      if (rw) removeFiche(`r:${rw.dataset.r}`);
      if (!b.matches("mark")) b.classList.remove("on");
      return;
    }
    b.classList.add("on");
    const col = addFiche(document.querySelector("#view .home, #view .panel.programme, #view .fanchor, #view .evalp"),
      `<div class="col homefiche" data-id="${esc(b.dataset.fiche)}"><div class="fichewrap" data-key="${esc(key)}"><div
      class="fichebox covered"><iframe title="Fiche vidéo" scrolling="no"
      src="${ficheUrl(b.dataset.fiche, b.dataset.rang)}"></iframe></div></div></div>`);
    // mot surligné d'un texte qui est aussi un mot de vocabulaire à racine : sa fiche racine suit la fiche de l'item
    if (rw && CUR_TEXT && !findFiche(`r:${rw.dataset.r}`)) {
      const [src, k] = rw.dataset.r.split(":"), r = (CUR_TEXT.phrases[+src.slice(1)] || {roots: []}).roots[+k];
      if (r) {
        SE.root = {key: rw.dataset.r, r};
        col.insertAdjacentHTML("afterend", `<div class="col homeroot">${noIds(rootBox(false))}</div>`);
      }
    }
    const w = col.querySelector(".fichewrap");
    wireFiche(false, w.querySelector("iframe")); revealFiche(null, w);
    return;
  }
  openFiche(b.dataset.fiche, b.dataset.rang);
});

// ---------- navigation ----------
function logout(silent) {
  if (S.onSeance) seancePause();  // séance en cours : mise en pause avant que le jeton ne disparaisse
  if (!silent && S.token) api("/logout", {}).catch(() => {});
  S.token = null; S.me = null; localStorage.removeItem("prof-token");
  location.hash = "#/";
}
$("logout").onclick = () => logout();

// réglages d'affichage, gardés dans le navigateur : taille du texte des fenêtres Exercice / Évaluation (s, m ou
// grande par défaut) et mode sombre
const FS = ["s", "m", ""];
function applyLook() {
  const fs = localStorage.getItem("prof-fs") || "", dark = !!localStorage.getItem("prof-dark");
  document.documentElement.classList.remove("fs-s", "fs-m");
  if (fs) document.documentElement.classList.add(`fs-${fs}`);
  document.documentElement.classList.toggle("dark", dark);
}
applyLook();
// largeur de l'écran sans la barre de défilement (--vw), pour centrer la légende d'un texte à droite de l'encadré
const setVw = () => document.documentElement.style.setProperty("--vw", `${document.documentElement.clientWidth}px`);
setVw(); new ResizeObserver(setVw).observe(document.documentElement);  // aussi quand la barre de défilement apparaît
const SUN = `<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2
  M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>`, MOON = `<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>`;
// taille du texte (option D : trois « Aa » empilés) et interrupteur clair / sombre (option E : la pastille blanche
// glisse et porte le soleil ou la lune), sous un second trait
function lookMenu() {
  const fs = localStorage.getItem("prof-fs") || "", dark = !!localStorage.getItem("prof-dark");
  const ic = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"
    stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  return `<hr class="smsep"><div class="smfs" role="group" aria-label="Taille du texte">${FS.map((k, i) =>
    `<button type="button" data-fs="${k}" class="${k === fs ? "on" : ""}" aria-pressed="${k === fs}"
      aria-label="Texte ${["petit", "moyen", "grand"][i]}">Aa</button>`).join("")}</div>
    <button class="smtheme${dark ? " dark" : ""}" id="smtheme" type="button" role="switch" aria-checked="${dark}"
      aria-label="Mode sombre"><i class="off">${ic(SUN)}</i><i class="off r">${ic(MOON)}</i><b>${ic(dark ? MOON
      : SUN)}</b></button>`;
}
function wireLook() {
  document.querySelectorAll(".smfs button").forEach(b => b.onclick = () => {
    localStorage.setItem("prof-fs", b.dataset.fs); applyLook();
    document.querySelectorAll(".smfs button").forEach(x => { const on = x === b;
      x.classList.toggle("on", on); x.setAttribute("aria-pressed", on); }); });
  const t = $("smtheme");
  if (t) t.onclick = () => { const dark = !localStorage.getItem("prof-dark");
    localStorage.setItem("prof-dark", dark ? "1" : ""); applyLook();
    t.classList.toggle("dark", dark); t.setAttribute("aria-checked", dark);
    setTimeout(() => { t.querySelector("b").innerHTML = t.querySelector(dark ? ".r svg" : ".off svg").outerHTML; },
      150); };
}
async function boot() {
  S.course = await api("/course");
  S.course.itemById = Object.fromEntries(S.course.items.map(x => [x.id, x]));
  window.addEventListener("hashchange", route);
  route();
}

async function refreshMe() {
  S.me = await api("/me");
  $("pseudo").textContent = S.me.pseudo;
}

async function route() {
  clearInterval(S.timer); clearInterval(S.beat);
  // l'élève quitte l'écran de séance : le chronomètre s'arrête
  const pg = (location.hash.match(/^#\/(\w+)/) || [])[1] || "";
  if (S.onSeance && pg !== "seance") {
    seancePause(); SE.basket = false; SE.frozen = null;
    if (SE.past) { SE.s = SE.past.live; SE.streamed = SE.past.keep.streamed; SE.past = null; }
  }
  S.onSeance = pg === "seance";
  $("drawer").hidden = true;
  const page = (location.hash.match(/^#\/(\w+)/) || [])[1] || "";
  if (!S.token) { $("top").hidden = $("homelink").hidden = true; return renderLogin(); }
  try { await refreshMe(); } catch (e) { return; }
  $("top").hidden = true;  // plus de bande du haut : accueil à logos, lien « ← Accueil » sur les autres pages
  $("homelink").hidden = !page || page === "menu";
  document.querySelectorAll("#nav a").forEach(a => a.classList.toggle("on", a.getAttribute("href") === "#/" + page));
  const views = {menu: renderMenu, seance: renderSeance, parcours: renderParcours, ressources: renderRessources,
    reviser: renderReviser, lectures: renderLectures, niveau: renderNiveau};
  (views[page] || renderMenu)();
}

// ---------- sommaire de la séance ----------
// en séance, dans l'espace à droite des encadrés : une frise verticale fixe (centrée dans cet espace en largeur et en
// hauteur, longue de 87 % de l'écran, trait arrêté aux cercles), un cercle vide par encadré dans l'ordre de la page, le
// nom à droite. Elle suit les encadrés affichés (une fiche fermée disparaît) ; l'encadré en haut de l'écran a le
// cercle plein et son nom en blanc sur fond noir ; un clic amène le haut de l'écran sur le bas de l'encadré précédent
// (le 1er : page en haut). Pas assez de place à droite : pas de frise.
const TOC_ON = true;
let TOC_SIG = "", TOC_RAF = 0, TOC_ELS = [], TOC_SUB = [], TOC_W = 0, TOC_FIRST = null, TOC_ROOM = 0;
// position à l'écran d'un encadré, y compris une rubrique dans l'iframe de la fiche (qui ne défile pas)
function tocRect(el) {
  const r = el.getBoundingClientRect(), fr = el.ownerDocument.defaultView?.frameElement;
  if (!fr) return r;
  const f = fr.getBoundingClientRect();
  return {top: r.top + f.top, bottom: r.bottom + f.top};
}
function tocEl() {
  let t = $("stoc");
  if (t) return t;
  document.body.insertAdjacentHTML("beforeend",
    `<nav class="stoc" id="stoc" aria-label="Sommaire" hidden><ul id="stlist"></ul></nav>`);
  t = $("stoc");
  $("stlist").onclick = e => {
    const a = e.target.closest("[data-k]"), k = a ? +a.dataset.k : -1, el = TOC_ELS[k];
    if (!el || !el.isConnected) return;
    // page trop courte pour y arriver : on ajoute en bas la place qui manque (retirée au prochain changement
    // d'encadrés)
    // rubrique de fiche : bord inférieur de la rubrique précédente (ou 22 px au-dessus de la première) ;
    // encadré : bord inférieur de l'encadré précédent, rubriques de fiche ignorées
    let prev = TOC_ELS[k - 1], top;
    if (TOC_SUB[k]) {
      let ps = el.previousElementSibling;
      while (ps && !ps.offsetHeight) ps = ps.previousElementSibling;  // rubriques masquées en séance : ignorées
      top = ps && ps.matches(".part") ? tocRect(ps).bottom + scrollY : tocRect(el).top + scrollY - 22;
    } else {
      for (let j = k - 1; j >= 0 && TOC_SUB[j]; j--) prev = TOC_ELS[j - 1];
      top = !prev ? 0 : tocRect(prev).bottom + scrollY;
    }
    top = Math.round(top);
    const bd = document.body;
    const end = bd.getBoundingClientRect().bottom + scrollY - (parseFloat(bd.style.paddingBottom) || 0);
    const need = Math.ceil(top + innerHeight - end);
    bd.style.paddingBottom = prev && need > 0 ? `${need}px` : "";
    scrollTo({top: Math.max(0, top), behavior: "smooth"});
  };
  return t;
}
// encadrés de la séance, dans l'ordre de la page : [élément, titre, précision, précision en hébreu]
function tocEntries() {
  const name = id => (item(id).titre || item(id).label).split(" — ")[0];
  if (document.querySelector("#view .panel.programme")) return [];  // programme de la séance : pas de sommaire
  return [...document.querySelectorAll("#view .col > .panel, #view .col > .fichewrap, #view .homefiche > .fichewrap")]
    .filter(el => el.offsetHeight && !el.closest("[hidden]")).map(el => {
      if (el.matches(".fichewrap")) {
        const rt = el.querySelector(".rootbox .rtitle");
        if (rt) return [[el, "Fiche shoresh", rt.textContent.trim(), true]];
        const fr = el.querySelector("iframe"), k = fr && decodeURIComponent((fr.getAttribute("src") || "")
          .split("#k=")[1] || "").split("|");
        const its = k ? S.course.items.filter(x => x.fiche && x.fiche.id === k[0]) : [];
        const it = its.find(x => String(x.fiche.rang) === k[1]) || its[0];
        // rubriques de la fiche (branches sous la pastille de la fiche)
        let d = null;
        try { d = fr && fr.contentDocument; } catch (x) { d = null; }
        const subs = d ? [...d.querySelectorAll(".sheet > .part")].filter(p => p.offsetHeight)
          .map(p => [p, p.querySelector(":scope > h3")?.textContent.replace(/\s+/g, " ").trim() || ""])
          .filter(x => x[1]).map(([p, t]) => [p, t.charAt(0) + t.slice(1).toLowerCase(), "", false, true,
            getComputedStyle(p).borderLeftColor]) : [];  // couleur de la rubrique (sa bordure gauche)
        return [[el, "Fiche pédagogique", it ? name(it.id) : "", false], ...subs];
      }
      const t = el.querySelector(":scope > .ptitle");
      return t ? [[el, t.textContent.replace(/\s+/g, " ").trim(), "", false]] : null;
    }).filter(Boolean).flat();
}
function tocSync(force = false) {
  const t = tocEl(), es = S.onSeance && TOC_ON ? tocEntries() : [];
  t.hidden = !es.length;
  if (!es.length) { TOC_SIG = ""; TOC_ELS = []; TOC_SUB = []; document.body.style.paddingBottom = ""; return; }
  // milieu de l'espace entre le bord droit du premier encadré et le bord droit de l'écran (position sans le
  // décalage de la barre latérale, suivi en CSS)
  let x0 = 0;
  for (let el = es[0][0]; el; el = el.offsetParent) x0 += el.offsetLeft;
  const x1 = x0 + es[0][0].offsetWidth, room = document.documentElement.clientWidth - x1;
  t.classList.toggle("noroom", room < 150);
  const sig = es.map(e => [e[1], e[2], e[3], e[4], e[5]].join("|")).join("¦");
  TOC_ELS = es.map(e => e[0]); TOC_SUB = es.map(e => !!e[4]);
  let before = null;  // positions avant reconstruction (animation : voir tocFlip)
  if (sig !== TOC_SIG || force) {
    document.body.style.paddingBottom = "";
    if (TOC_SIG && !force && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      before = new Map();
      before.segs = [...$("stlist").querySelectorAll(".stbr:not(.ghost)")];
      before.ut = $("stlist").getBoundingClientRect().top;
      const ks = tocKeys(TOC_SIG);
      [...$("stlist").children].filter(x => x.matches("li:not(.ghost)")).forEach((li, k) => {
        const r = li.querySelector("i").getBoundingClientRect();
        before.set(ks[k], {li, cy: r.top + r.height / 2, r: li.getBoundingClientRect()});
      });
    }
    const old = new Set(TOC_SIG.split("¦"));
    const cls = (n, rub) => rub ? "sub" : n === "Fiche pédagogique" ? "fiche" : n === "Fiche shoresh" ? "shoresh" : "";
    $("stlist").innerHTML = es.map(([, n, sub, he, rub, col], k) => `<li class="${cls(n, rub)}${TOC_SIG
      && !old.has([n, sub, he, rub, col].join("|")) ? " new" : ""}"${col ? ` style="--rc:${col}"` : ""}><button
      type="button" data-k="${k}" aria-label="${esc(sub ? `${n} · ${sub}` : n)}"><i></i><b>${esc(n)}</b>${sub
      ? `<small${he ? ' class="he" dir="rtl"' : ""}>${esc(sub)}</small>` : ""}</button></li>`).join("");
    TOC_SIG = sig;
  }
  // police : 19 px au plus (celle des propositions d'habillage), réduite (jusqu'à 12 px) pour que le nom le plus
  // long tienne dans l'espace à droite (36 px de marge de chaque côté, pour respirer) ; les cercles (12 px + 7 px
  // d'écart) gardent leur taille
  const avail = room - 72, fix = 19;
  // (sans les noms d'items, coupés par « … » s'ils sont trop longs)
  t.style.maxWidth = ""; t.style.setProperty("--tocfs", "19px"); t.classList.add("measure");
  const w = t.offsetWidth;
  t.classList.remove("measure");
  const fs = w > avail ? Math.max(12, Math.floor(19 * (avail - fix) / Math.max(1, w - fix))) : 19;
  // puis 30 % plus grande, le tout divisé par deux, puis 33 % plus grande (16,4 px au plus, 10,4 px au moins)
  t.style.setProperty("--tocfs", `${Math.round(fs * 8.645) / 10}px`); t.style.maxWidth = `${Math.max(0, avail)}px`;
  // position : bloc centré dans l'espace à droite selon sa plus grande largeur depuis l'affichage de l'écran, pour
  // que les cercles ne se décalent pas quand une fiche se ferme (noms plus courts, bloc moins large)
  // (place réservée d'emblée pour une fiche ouverte : son nom et celui d'une longue rubrique)
  if (TOC_FIRST !== es[0][0] || TOC_ROOM !== room) {
    TOC_FIRST = es[0][0]; TOC_ROOM = room;
    const ul = $("stlist");
    ul.insertAdjacentHTML("beforeend", `<li class="fiche probe"><button type="button"><i></i><b>Fiche pédagogique</b>
      </button></li><li class="sub probe"><button type="button"><i></i><b>Exceptions et pièges</b></button></li>`);
    TOC_W = t.offsetWidth + 8;  // (+ 8 px : marge pour le nom de l'item sous la fiche)
    ul.querySelectorAll(".probe").forEach(x => x.remove());
  }
  TOC_W = Math.max(TOC_W, t.offsetWidth);
  t.style.left = `${Math.round(x1 + (room - TOC_W) / 2)}px`;
  // trait arrêté, par segments entre les cercles des encadrés (jamais par-dessus un cercle) ; rubriques d'une
  // fiche : branche décalée à droite, avec une encoche de sortie sous le nom de la fiche (qui reste lisible) et,
  // si un encadré suit, une encoche de retour au-dessus de son cercle (graphie inverse)
  const ul = $("stlist");
  ul.querySelectorAll(".stbr:not(.ghost)").forEach(x => x.remove());
  const R = el => el.querySelector("i").getBoundingClientRect();
  const lis = [...ul.children].filter(x => x.matches("li:not(.ghost)"));
  // longueur fixe : 2/3 de la hauteur de l'écran du premier au dernier cercle ; écart entre deux rubriques d'une
  // fiche deux fois plus petit qu'entre deux encadrés (ouvrir une fiche resserre donc les pastilles)
  const isSub = li => li.classList.contains("sub");
  const wt = lis.map((li, k) => !k ? 0 : isSub(li) && isSub(lis[k - 1]) ? 0.5 : 1);
  const tot = wt.reduce((x, y) => x + y, 0), unit = tot ? innerHeight * 2 / 3 / tot : 0;
  lis.forEach(li => { li.style.marginTop = ""; });
  let cum = 0, y0 = 0, end = 0;
  lis.forEach((li, k) => {
    const lt = li.getBoundingClientRect().top, ci = R(li).top - lt + R(li).height / 2;
    cum += wt[k];
    const yk = k ? y0 + unit * cum : ci;
    if (!k) y0 = ci;
    const top = yk - ci;
    li.style.marginTop = k ? `${top - end}px` : "";
    end = top + li.offsetHeight;
  });
  if (before) tocFlip(before, lis, tocKeys(sig));
  tocLines(performance.now() < TOC_VIS);
  tocSpy();
}
// traits de la frise. Positions mesurées sans les glissements en cours (offsetTop ignore les transformations),
// sinon un recalcul pendant une animation poserait des traits aux positions intermédiaires ; sauf pendant la
// fermeture d'une fiche (vis), où les traits suivent les pastilles image par image.
let TOC_VIS = 0;
function tocLines(vis = false) {
  const ul = $("stlist"), u = ul.getBoundingClientRect().top;
  ul.querySelectorAll(".stbr:not(.ghost)").forEach(x => x.remove());
  const off = vis ? el => el.getBoundingClientRect().top - u
    : el => { let y = 0; for (; el && el !== ul; el = el.offsetParent) y += el.offsetTop; return y; };
  const I = li => li.querySelector("i"), c = li => off(I(li)) + I(li).offsetHeight / 2;
  const lis = [...ul.children].filter(x => x.matches("li:not(.ghost)"));
  const main = lis.filter(x => !x.classList.contains("sub"));
  const seg = (cls, top, h) => h > 0
    ? `<span class="stbr ${cls}" style="top:${top}px;height:${h}px;--y:${top}px;--h:${h}px"></span>` : "";
  let html = "";
  main.forEach((m, k) => {
    const subs = [];
    for (let x = m.nextElementSibling; x && x.classList.contains("sub"); x = x.nextElementSibling) subs.push(x);
    const next = main[k + 1], a = off(I(m)) + I(m).offsetHeight, b = next ? off(I(next)) : null;
    const gw = next && next.classList.contains("grow") ? " grow" : "";  // trait vers une fiche shoresh qui arrive
    if (!subs.length) { if (next) html += seg("l" + gw, a, b - a); return; }
    const bt = m.querySelector("button"), y = Math.min(off(bt) + bt.offsetHeight + 4, c(subs[0]) - 10);
    const z = c(subs[subs.length - 1]);
    html += seg("a", a, y - a);
    if (!next) { html += seg("b", y, z - y); return; }
    const y2 = Math.max(z + 10, b - 10);
    html += seg("b", y, y2 - y) + seg("d" + gw, y2, b - y2);
  });
  ul.insertAdjacentHTML("beforeend", html);
}
// clé de chaque entrée du sommaire (signature + rang parmi les entrées identiques)
function tocKeys(sig) { const n = {}; return sig.split("¦").map(p => `${p}#${n[p] = (n[p] || 0) + 1}`); }
// ouverture / fermeture d'une fiche : les pastilles glissent vers leur nouvelle place, celles qui disparaissent se
// replient vers la précédente. Rubriques d'une fiche qui s'ouvre (comme la frise des milestones) : la branche
// violette se trace de haut en bas ; à chaque rubrique, son petit trait se dessine, puis sa pastille et son nom
// sortent en glissant depuis la gauche ; les noms restent un instant puis se replient.
let TOC_FX = [], TOC_TR = null;
function tocFlip(before, lis, keys) {
  const ul = $("stlist"), ur = ul.getBoundingClientRect(), EZ = "cubic-bezier(.4, 0, .2, 1)", M = 400;
  const OUT = "cubic-bezier(.2, .7, .2, 1)";
  const cy = li => { const r = li.querySelector("i").getBoundingClientRect(); return r.top + r.height / 2; };
  const isSub = li => li.classList.contains("sub");
  const fx = (ms, f) => TOC_FX.push(setTimeout(f, ms));
  // pendant un glissement : traits recalculés image par image pour suivre les pastilles
  const follow = ms => {
    TOC_VIS = performance.now() + ms + 30;
    const loop = () => { const v = performance.now() < TOC_VIS; tocLines(v); if (v) requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  };
  TOC_FX.forEach(clearTimeout); TOC_FX = []; TOC_TR?.cancel(); TOC_VIS = 0;
  ul.classList.remove("drawing", "growing");
  // mesures d'abord (une animation lancée fausserait les suivantes)
  const now = new Map(keys.map((k, i) => [k, lis[i]])), ys = lis.map(cy), gone = [];
  let keep = null;
  before.forEach((b, k) => { if (now.has(k)) keep = ys[lis.indexOf(now.get(k))]; else gone.push([b, keep]); });
  let shi = -1;
  const fresh = [], C5 = 500, closing = gone.length && lis.every((li, i) => before.has(keys[i]));
  lis.forEach((li, i) => {
    const b = before.get(keys[i]);
    if (b) {
      const d = b.cy - ys[i];
      if (Math.abs(d) > .5)
        li.animate([{transform: `translateY(${d}px)`}, {transform: "none"}], {duration: closing ? C5 : M, easing: EZ});
      return;
    }
    if (isSub(li)) { fresh.push(i); return; }
    if (li.classList.contains("shoresh") && i) { shi = i; return; }
    li.animate([{opacity: 0, transform: "translateX(-12px)"}, {opacity: 1, transform: "none"}],
      {delay: M - 100, duration: 450, easing: OUT, fill: "backwards"});
  });
  gone.forEach(([b, y]) => {
    const g = b.li;
    g.classList.add("ghost"); g.querySelectorAll("[data-k]").forEach(x => x.removeAttribute("data-k"));
    Object.assign(g.style, {position: "absolute", margin: "0", pointerEvents: "none", top: `${b.r.top - ur.top}px`,
      left: `${b.r.left - ur.left}px`, width: `${b.r.width}px`});
    ul.append(g);
    g.animate(closing ? [{opacity: 1}, {opacity: 0}] : [{opacity: 1, transform: "none"}, {opacity: 0,
      transform: `translateY(${y === null ? 0 : y - b.cy}px) scale(.3)`}], {duration: 300,
      easing: closing ? "ease" : "ease-in", fill: "forwards"}).onfinish = () => g.remove();
  });
  if (closing) {
    // fermeture (choix du user, C5 « fondu simultané ») : les pastilles qui partent et leurs traits s'estompent
    // sur place pendant que les autres s'écartent ; le trait suit les pastilles
    before.segs.forEach(x => {
      x.classList.add("ghost"); x.style.top = `${parseFloat(x.style.top) + before.ut - ur.top}px`; ul.append(x);
      x.animate([{opacity: 1}, {opacity: 0}], {duration: 300, fill: "forwards"}).onfinish = () => x.remove();
    });
    follow(C5);
    return;
  }
  if (shi >= 0 && !fresh.length) {
    // fiche shoresh (choix du user, S1 « prolongement ») : les pastilles se resserrent (le trait suit), puis le
    // trait descend jusqu'à la fiche shoresh, qui apparaît en grossissant ; son nom glisse depuis la gauche
    const li = lis[shi], end = li.querySelector("i").getBoundingClientRect().top - ur.top + 1;
    ul.classList.add("growing"); li.classList.add("grow");
    TOC_TR = ul.animate([{"--tr": `${ys[shi - 1] - ur.top}px`}, {"--tr": `${end}px`}],
      {delay: M, duration: 350, easing: "linear", fill: "both"});
    li.querySelector("i").animate([{transform: "scale(0)"}, {transform: "scale(1.15)", offset: .7},
      {transform: "none"}], {delay: M + 330, duration: 350, easing: "ease-out", fill: "backwards"});
    li.querySelectorAll("b, small").forEach(x => x.animate([{opacity: 0, transform: "translateX(-12px)"},
      {opacity: 1, transform: "none"}], {delay: M + 430, duration: 450, easing: OUT, fill: "backwards"}));
    follow(M);
    fx(M + 400, () => { ul.classList.remove("growing"); li.classList.remove("grow"); });
    return;
  }
  ul.classList.add("anim");  // traits cachés pendant le glissement
  fx(M, () => ul.classList.remove("anim"));
  if (!fresh.length) return;
  // tracé de la branche : du bas du cercle de la fiche jusqu'à la dernière rubrique
  const y0 = lis[fresh[0] - 1].querySelector("i").getBoundingClientRect().bottom - ur.top;
  const yc = fresh.map(i => ys[i] - ur.top), y1 = yc[yc.length - 1], D = Math.max(700, (y1 - y0) * 3);
  ul.style.setProperty("--tr", `${y0}px`); ul.classList.add("drawing");
  TOC_TR = ul.animate([{"--tr": `${y0}px`}, {"--tr": `${y1 + 2}px`}], {delay: M, duration: D, easing: "linear",
    fill: "both"});
  fresh.forEach((i, n) => {
    const li = lis[i], at = M + (yc[n] - y0) / Math.max(1, y1 - y0) * D;
    li.animate([{transform: "scaleX(0)"}, {transform: "scaleX(1)"}],
      {pseudoElement: "::before", delay: at, duration: 180, easing: "ease-out", fill: "backwards"});
    li.querySelector("button").animate([{opacity: 0, transform: "translateX(-12px)"}, {opacity: 1, transform: "none"}],
      {delay: at + 150, duration: 450, easing: OUT, fill: "backwards"});
    fx(at + 150, () => li.classList.add("flash"));
  });
  fx(M + D, () => ul.classList.remove("drawing"));
  fx(M + D + 1600, () => fresh.forEach(i => lis[i].classList.remove("flash")));
}
// élément sélectionné : l'encadré en haut de l'écran (le dernier si on a fait défiler la page jusqu'en bas)
function tocSpy() {
  const t = $("stoc");
  if (!t || t.hidden || !TOC_ELS[0]?.isConnected) return;
  const bs = [...document.querySelectorAll("#stlist [data-k]")];
  let cur = 0;
  TOC_ELS.forEach((el, k) => { if (el.isConnected && tocRect(el).top <= 40) cur = k; });
  if (scrollY > 0 && innerHeight + scrollY >= document.documentElement.scrollHeight - 4) cur = TOC_ELS.length - 1;
  bs.forEach((b, k) => b.classList.toggle("on", k === cur));
  // rubrique de fiche sélectionnée : les noms de toutes les rubriques de cette fiche s'affichent (gris, la
  // sélectionnée en noir)
  const lis = bs.map(b => b.parentElement), grp = new Set();
  if (lis[cur] && lis[cur].classList.contains("sub")) {
    for (let k = cur; k >= 0 && lis[k].classList.contains("sub"); k--) grp.add(lis[k]);
    for (let k = cur + 1; k < lis.length && lis[k].classList.contains("sub"); k++) grp.add(lis[k]);
  }
  lis.forEach(li => li.classList.toggle("grp", grp.has(li)));
  // en haut d'une fiche pédagogique ou sur une de ses rubriques : pastille de la fiche violette et pleine
  let f = cur;
  while (f > 0 && lis[f].classList.contains("sub")) f--;
  lis.forEach((li, k) => li.classList.toggle("fon", k === f && li.classList.contains("fiche")));
}
function tocLater() { cancelAnimationFrame(TOC_RAF); TOC_RAF = requestAnimationFrame(() => tocSync()); }
new MutationObserver(tocLater).observe($("view"), {childList: true, subtree: true, attributes: true,
  attributeFilter: ["hidden", "class"]});
addEventListener("scroll", tocSpy, {passive: true});
addEventListener("resize", tocLater);
new MutationObserver(tocLater).observe(document.documentElement, {attributes: true, attributeFilter: ["class"]});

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
// Accueil : à gauche le nom de l'élève sur un fond (image à venir), à droite quelques repères ; sous un trait, trois
// gros logos (ressources, séance plus gros et violet, progression) ; la porte de déconnexion en bas à droite.
const HOME_PLAY = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"
  stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="1"/><path d="M8 20l4-4 4 4"/>
  <path d="M6.5 8.5h6M6.5 11.5h9"/></svg>`;  // tableau de classe
// anneau de progression de l'accueil (leçons débloquées / leçons du cours) : arc fin de 270° ouvert à gauche, face à
// la leçon atteinte ; la partie atteinte passe du transparent au violet (segments d'opacité croissante) et se termine
// par une pastille lumineuse (halo)
function progressRing(v) {
  const C = 60, R = 50, A0 = -45, S = 270, N = 60, end = A0 + S * v;
  const pt = a => { const x = a * Math.PI / 180; return `${(C + R * Math.sin(x)).toFixed(2)} ${(C - R * Math.cos(x))
    .toFixed(2)}`; };
  const arc = (a, b) => `M ${pt(a)} A ${R} ${R} 0 ${b - a > 180 ? 1 : 0} 1 ${pt(b)}`;
  let segs = "";
  for (let i = 0; v > 0 && i < N; i++) {
    const a = A0 + (end - A0) * i / N, b = Math.min(end, A0 + (end - A0) * (i + 1) / N + 0.4);
    segs += `<path d="${arc(a, b)}" stroke-opacity="${(0.04 + 0.96 * ((i + 1) / N) ** 1.4).toFixed(3)}"/>`;
  }
  const [hx, hy] = pt(end).split(" ");
  return `<svg class="hring" viewBox="-6 -6 132 132" aria-hidden="true"><path d="${arc(A0, A0 + S)}" class="track"/>
    <g class="fill">${segs}</g>${v > 0 ? `<circle cx="${hx}" cy="${hy}" r="11" class="halo"/>
    <circle cx="${hx}" cy="${hy}" r="5" class="head"/>` : ""}</svg>`;
}
// durée au format « 00:17 » (heures:minutes)
// compte à rebours (temps restant de la séance en pause) : mm:ss, comme le minuteur de la séance
// accueil, séance en pause : « Il te reste N minutes à finir » (minutes entamées arrondies au-dessus)
const leftMsg = sec => { const m = Math.max(1, Math.ceil((sec || 0) / 60));
  return `Il te reste ${m} minute${m > 1 ? "s" : ""} à finir`; };
const mmss = sec => `${String(Math.floor((sec || 0) / 60)).padStart(2, "0")}:${
  String(Math.floor((sec || 0) % 60)).padStart(2, "0")}`;
const hhmm = sec => { const m = Math.floor((sec || 0) / 60);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
// noms des chapitres dans hebrew-app (habillage d'affichage) : chaque chapitre est un jalon de la quête
const CHAPTERS_HE = ["גור", "תלמיד", "בחור", "ותיק", "צבר"];
// items à réviser (accueil) : à éprouver, insuffisants et en cours de maîtrise (R(t) < 85 %, hors veille), une
// tuile par fiche ; noms propres à cet écran (REVISE_NAMES), les mêmes bacs que la page Progression
const REVISE_NAMES = {eprouver: "Piqûre de rappel", insuffisant: "En chantier", satisfaisant: "En bonne voie"};
const reviseGroups = st => ({nouveau: [], eprouver: st.items.filter(x => x.bin === "eprouver").map(x => x.id),
  insuffisant: st.items.filter(x => x.bin === "insuffisant").map(x => x.id),
  satisfaisant: st.items.filter(x => x.bin === "satisfaisant").map(x => x.id)});
const HOME_ICON = {
  prog: `<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>`,
  // cloche : c'est le professeur qui signale les items à réviser
  bell: `<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>`,
};
const homeIcon = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${HOME_ICON[k]}</svg>`;
// Accueil : une grande fenêtre blanche ; en haut à droite trois pastilles
// (progression, ressources, items à réviser) ; au centre « שלום X, מה שלומך? », la tuile pour rejoindre le
// professeur, puis la frise du chapitre en cours (« Prochain milestone » au-dessus du début, jalon au-dessus de
// l'encoche du bout, triangle à la position de la dernière leçon débloquée, pourcentage dessous)
async function renderMenu() {
  const st = await api("/state");
  const g = reviseGroups(st);
  const nrev = new Set([...g.eprouver, ...g.insuffisant, ...g.satisfaisant].map(id => item(id).fiche.id)).size;
  const name = /^[a-z]/.test(S.me.pseudo) ? S.me.pseudo[0].toUpperCase() + S.me.pseudo.slice(1) : S.me.pseudo;
  // chapitre en cours : celui de la dernière leçon débloquée ; progression = rang de cette leçon dans le chapitre
  const last = st.last_lesson, ch = last ? +last.split(".")[0] : 0;
  const chLessons = S.course.lessons.filter(l => +l.split(".")[0] === ch);
  const pct = last ? Math.round(100 * (chLessons.indexOf(last) + 1) / chLessons.length) : 0;
  const paused = !!S.me.active_session;
  $("view").innerHTML = `<div class="home hwin">
    <a class="hgoal" href="#/niveau" title="Les milestones du cours"
      aria-label="Progression vers ${esc(CHAPTERS_HE[ch] || "")} : ${pct} %. Ouvrir les milestones du cours">
      <b class="hgpct">${pct} %</b><span class="hgseg"><span style="width:${pct}%"></span></span><span
        class="hgnm he" lang="he">${CHAPTERS_HE[ch] || ""}</span></a>
    <div class="hpills">
      <a class="hpill" href="#/parcours" title="Progression" aria-label="Progression">${homeIcon("prog")}</a>
      <a class="hpill" href="#/ressources" title="Ressources" aria-label="Ressources">${smIcon("book")}</a>
      <a class="hpill" href="#/reviser" title="Items à réviser" aria-label="Items à réviser">${homeIcon("bell")}${
        nrev ? `<b class="hbadge">${nrev}</b>` : ""}</a></div>
    <div class="hcenter">
      <h1 class="hhello he${paused ? "" : " fresh"}" id="hhello" dir="rtl"
        aria-label="שלום ${esc(name)}, מה שלומך?"></h1>
      <div class="hstack">
      <a class="hjoin${paused ? " paused" : ""}" href="#/seance"><span class="hjt">${paused
        ? "Votre professeur vous attend !" : "Rejoignez votre Professeur !"}</span></a>${paused ? `
      <div class="hleft">${leftMsg(S.me.active_remaining)}</div>` : ""}</div></div>
    <button class="hquit" id="hquit" type="button" title="Déconnexion" aria-label="Déconnexion">${smIcon("door")}
    </button></div>`;
  $("hquit").onclick = () => logout();
  // salutation écrite, puis le prénom se surligne en orange comme dans les exercices (de gauche à droite en lettres
  // latines, de droite à gauche en hébreu), puis la tuile s'ouvre depuis le centre et son texte apparaît
  const stack = document.querySelector(".hstack");
  streamHello($("hhello"), name, () => {
    setTimeout(() => { const nm = document.querySelector("#hhello .hgname");
      if (nm) nm.classList.add("hl", /[\u0590-\u05FF]/.test(name) ? "rtl" : "ltr"); }, 200);
    setTimeout(() => stack.classList.add("go"), 900); });
}
// salutation de l'accueil écrite caractère par caractère, comme les énoncés. Ordre logique : « שלום », le nom (dans
// un <bdi>, donc de gauche à droite s'il est en lettres latines), puis la suite en hébreu de droite à gauche. Le reste
// est déjà posé en transparent pour que le titre centré ne bouge pas.
function streamHello(el, name, done) {
  const parts = [["שלום ", false], [name, true], [", מה שלומך?", false]];
  const n = parts.reduce((t, [x]) => t + x.length, 0);
  const draw = k => { let left = k, caret = k < n;
    el.innerHTML = parts.map(([x, isName]) => {
      const v = Math.max(0, Math.min(x.length, left)); left -= v;
      let h = esc(x.slice(0, v));
      if (caret && v < x.length) { h += '<span class="caret"></span>'; caret = false; }
      if (v < x.length) h += `<span class="ghost">${esc(x.slice(v))}</span>`;
      return isName ? `<bdi class="hgname">${h}</bdi>` : h; }).join(""); };
  // pendant l'écriture, pas de retour à la ligne (le curseur ferait sinon passer le titre sur deux lignes)
  let k = 0; el.classList.add("typing"); draw(0);
  const t = setInterval(() => { k += 1; if (el.isConnected) draw(k);
    if (!el.isConnected || k >= n) { clearInterval(t); el.classList.remove("typing"); if (el.isConnected) done(); } },
    Math.min(45, 2200 / n));
}
// mise en pratique (écran « Items à réviser ») : phrases traduites des leçons ouvertes contenant l'item, tirées au
// hasard sans répétition (un nouveau tour quand toutes ont été vues) ; « previous » revient aux phrases déjà vues
let PR = null;
async function openPractice(ids, btn) {
  const key = ids.join(","), same = PR && PR.key === key && document.querySelector("#view .practice");
  closeFiches();
  document.querySelectorAll("#view [data-practice].on").forEach(x => x.classList.remove("on"));
  if (same) { PR = null; return; }
  btn.classList.add("on");
  const list = await api(`/practice?items=${encodeURIComponent(key)}`);
  PR = {key, list, hist: [], pos: -1, seen: new Set()};
  document.querySelector("#view .panel.programme").insertAdjacentHTML("afterend", `<div class="col practice"><div
    class="panel exo pract"><div class="ptitle">En contexte</div>${list.length ? `<div class="prrow"><button
    class="prbtn" id="prprev" type="button" title="Phrase précédente" aria-label="Phrase précédente">${svg(
    `<path d="m15 6-6 6 6 6"/>`)}</button><div class="prmid"><div class="sent" dir="rtl" lang="he" id="prhe"></div>
    <div class="prfr" id="prfr"></div></div><button class="prbtn" id="prnext" type="button" title="Phrase suivante"
    aria-label="Phrase suivante">${ICON_CHEVRON}</button></div><div class="prn" id="prn"></div>`
    : `<p class="muted">Aucune phrase des leçons débloquées ne contient cet item.</p>`}</div></div>`);
  const box = document.querySelector("#view .practice");
  scrollTo({top: box.getBoundingClientRect().top + scrollY - 16, behavior: "smooth"});
  if (!list.length) return;
  $("prnext").onclick = () => practiceStep(1);
  $("prprev").onclick = () => practiceStep(-1);
  practiceStep(1);
}
// copie de la phrase dont les caractères à partir de k sont invisibles (span.ghost), curseur à la position k
function streamClone(tpl, k) {
  const c = tpl.cloneNode(true), walk = document.createTreeWalker(c, NodeFilter.SHOW_TEXT), nodes = [];
  while (walk.nextNode()) if (!walk.currentNode.parentNode.closest(".mhint")) nodes.push(walk.currentNode);
  let seen = 0, caret = false;
  for (const t of nodes) {
    const a = seen, b = seen + t.length;
    seen = b;
    if (b <= k) continue;
    const cut = Math.max(0, k - a), ghost = document.createElement("span");
    ghost.className = "ghost"; ghost.textContent = t.data.slice(cut);
    const frag = document.createDocumentFragment();
    if (cut) frag.append(t.data.slice(0, cut));
    if (!caret) { const s = document.createElement("span"); s.className = "caret"; frag.append(s); caret = true; }
    frag.append(ghost);
    t.replaceWith(frag);
  }
  return c;
}
function practiceStep(d) {
  const o = PR;
  if (d > 0 && o.pos === o.hist.length - 1) {  // nouvelle phrase : tirée parmi celles pas encore vues
    if (o.seen.size >= o.list.length) o.seen.clear();
    const rest = o.list.map((_, i) => i).filter(i => !o.seen.has(i) && i !== o.hist[o.hist.length - 1]);
    const i = rest.length ? rest[Math.floor(Math.random() * rest.length)] : 0;
    o.seen.add(i); o.hist.push(i);
  }
  o.pos = Math.max(0, Math.min(o.hist.length - 1, o.pos + d));
  const x = o.cur = o.list[o.hist[o.pos]];
  closeFiches(true);  // fiche racine ouverte depuis la phrase précédente : refermée
  // comme en séance : la phrase s'écrit caractère par caractère, puis les passages de l'item se surlignent ; la
  // traduction apparaît ensuite en fondu (place réservée pour que l'encadré ne saute pas)
  const he = $("prhe"), fr = $("prfr"), mid = he.parentNode, full = sentenceHtml(x.he, x.marks, null, x.roots, "x");
  clearInterval(o.timer);
  mid.style.minHeight = "";
  he.innerHTML = full; fr.textContent = x.fr; fr.classList.remove("in");
  mid.style.minHeight = `${mid.offsetHeight}px`;
  he.innerHTML = "";
  const n = x.he.length, tpl = document.createElement("div");
  tpl.innerHTML = sentenceHtml(x.he, x.marks, null, x.roots, "x");
  he.classList.add("streaming");
  let k = 0;
  o.timer = setInterval(() => {
    k += 1;
    if (!he.isConnected) return clearInterval(o.timer);
    // la phrase finale (surlignage et soulignements compris) est déjà en place, invisible au-delà du curseur : les
    // lettres s'ajoutent sans que la phrase se recentre
    if (k < n) { he.replaceChildren(...streamClone(tpl, k).childNodes); return; }
    clearInterval(o.timer);
    he.classList.remove("streaming");
    // puis surlignage comme les passages d'un texte en séance : trait tracé de droite à gauche, puis fond coloré
    he.innerHTML = sentenceHtml(x.he, x.marks, null, x.roots, "x", true);
    requestAnimationFrame(() => he.querySelectorAll("mark").forEach(m => m.classList.add("on")));
    setTimeout(() => fr.classList.add("in"), x.marks.length ? 700 : 0);
  }, Math.min(45, 2200 / n));
  $("prprev").disabled = o.pos === 0;
  $("prn").textContent = `${o.list.length} phrase${o.list.length > 1 ? "s" : ""}`;
}
// pastille « items à réviser » de l'accueil : écran construit comme les items à réviser de la séance
// ---------- milestones du cours / changer de niveau ----------
// Ouvert par la pastille de progression de l'accueil. Les cinq niveaux, chacun au début d'un chapitre ; à gauche, la
// frise : une encoche par niveau jusqu'au bouton rond de sa carte, le triangle orange au niveau actuel, la flèche
// vers צבר (fin du cours). En consultation, les niveaux pas encore atteints sont grisés ; « Changer de niveau »
// (cadenas ouvert) les rend sélectionnables (« Annuler » : cadenas fermé), « Valider » ouvre la confirmation.
// On peut monter ou descendre : tous les niveaux se choisissent, sauf celui d'où l'élève repartirait déjà.
const LEVELS = [
  {he: "", fr: "Débutant", lesson: "0.01", can: "Tu sais lire et écrire l’hébreu, mais tu commences tout juste la "
    + "langue. Le prof part du présent des verbes les plus simples, des mots interrogatifs et des premières "
    + "prépositions."},
  {he: "גור", fr: "Faux débutant", lesson: "1.01", can: "Tu conjugues au présent dans les cinq grandes familles de "
    + "verbes et tu as abordé le passé. Tu sais compter, comparer, dire ton âge et employer les prépositions "
    + "déclinées courantes (à moi, avec moi…)."},
  {he: "תלמיד", fr: "Intermédiaire", lesson: "2.01", can: "Tu racontes au passé dans toutes les familles de verbes "
    + "et tu abordes le futur. Tu dis l’heure, tu exprimes le devoir ou le regret, et tu emploies la plupart des "
    + "prépositions déclinées (chez moi, entre nous…)."},
  {he: "בחור", fr: "Confirmé", lesson: "3.01", can: "Tu parles au futur et à l’impératif, y compris aux formes "
    + "passives. Tu nuances ce que tu dis : obligation, réciprocité, cause, envie, relatives et connecteurs "
    + "logiques."},
  {he: "ותיק", fr: "Avancé", lesson: "4.01", can: "Tu maîtrises presque toute la grammaire du cours, jusqu’aux "
    + "formes verbales rares et au passage de l’actif au passif. Il te reste la fin du parcours pour consolider."},
];
const ORDINALS = ["premier", "deuxième", "troisième", "quatrième", "cinquième"];
const LOCK_OPEN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"
  stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/>
  <path d="M8 11V7a4 4 0 0 1 7.6-1.7"/></svg>`;
const LOCK_SHUT = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"
  stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/>
  <path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`;
async function renderNiveau(intro = true) {
  const st = await api("/state");
  const L = S.course.lessons, li = l => L.indexOf(l), last = st.last_lesson ? li(st.last_lesson) : -1;
  const total = S.course.items.length;
  const lv = LEVELS.map((x, i) => {
    const at = li(x.lesson), n = S.course.items.filter(it => li(it.lesson) < at).length;
    return {...x, i, at, n, pct: Math.round(100 * n / total), reached: at <= last + 1, open: at !== last + 1,
      down: at <= last};
  });
  // niveau actuel : entre le dernier niveau atteint et le suivant, au prorata des leçons ouvertes (comme la pastille
  // de l'accueil) ; au-delà d'Avancé, entre Avancé et la fin du cours
  const k = Math.max(0, lv.filter(x => x.at <= Math.max(last, 0)).length - 1);
  const nextAt = k + 1 < lv.length ? lv[k + 1].at : L.length;
  const frac = Math.min(1, Math.max(0, (last - lv[k].at + 1) / (nextAt - lv[k].at)));
  const V = {edit: false, pick: null};
  $("view").innerHTML = `<div class="lvpage"><section class="panel lvwin" id="lvwin">
    <div class="lvhead"><h1 id="lvt">Les milestones du cours</h1>
      <p class="lvsub" id="lvsub"></p></div>
    <div class="lvfrise" id="lvfrise">
      <fieldset class="lvlist"><legend class="sr">Niveau</legend>${lv.map(x => `<label class="lvcard" data-i="${x.i}">
        <input type="radio" name="lvl" value="${x.i}" disabled>
        <span class="lvtxt"><span class="lvname">${x.he ? `<span class="he" lang="he">${x.he}</span>` : ""}<i>${
          x.fr}</i></span><span class="lvcan">${x.can}</span></span>
        <span class="lvpct"><b>${x.pct} %</b><small>des items acquis</small></span></label>`).join("")}</fieldset>
      <div class="lvline" id="lvline" aria-hidden="true"></div>
      ${lv.map(x => `<div class="lvnotch" data-n="${x.i}" aria-hidden="true"></div>`).join("")}
      <svg class="lvarrow" id="lvarrow" viewBox="0 0 14 12" aria-hidden="true"><path d="M0 0 L14 0 L7 12 Z"/></svg>
      <div class="lvend" id="lvend"><b class="he" lang="he">צבר</b><i>Sabra</i></div>
      <svg class="lvcur" id="lvcur" viewBox="0 0 12 14" role="img" aria-label="Ton niveau actuel">
        <path d="M0 0 L12 7 L0 14 Z"/></svg>
      <span class="lvcurl" id="lvcurl">Ton niveau actuel</span>
      <div class="lvbtns" id="lvbtns"><button class="lvtoggle" id="lvtoggle" type="button">${LOCK_OPEN}
        <span>Changer de niveau</span></button><div class="lvvalw" id="lvvalw" aria-hidden="true"><button
        class="lvval" id="lvval" type="button" disabled tabindex="-1">Valider</button></div></div>
      <div class="lvsaves" id="lvsaves" hidden><div class="lvslist" id="lvslist" hidden></div>
        <button class="lvsbtn" id="lvsbtn" type="button" aria-expanded="false" aria-controls="lvslist">${FLOPPY}
        <span>Mes sauvegardes</span></button></div>
    </div></section></div>`;
  const fr = $("lvfrise"), cards = [...fr.querySelectorAll(".lvcard")];
  const paint = () => {
    const tt = V.edit ? "Changer de niveau" : "Les milestones du cours";
    if ($("lvt").getAttribute("aria-label") !== tt) {
      $("lvt").textContent = tt; $("lvt").setAttribute("aria-label", tt);
    }
    $("lvsub").textContent = V.edit ? "Choisis le niveau d'où tu veux repartir. Le prof considérera comme acquis "
      + "tout ce qui le précède dans le cours." : "";
    $("lvsub").hidden = !V.edit;
    cards.forEach((c, i) => {
      const x = lv[i], active = V.edit ? x.open : x.reached, radio = c.querySelector("input");
      c.classList.toggle("dim", !active); c.classList.toggle("on", V.edit && V.pick === i);
      c.classList.toggle("pickable", V.edit && x.open);
      radio.disabled = !(V.edit && x.open); radio.checked = V.edit && V.pick === i;
    });
    $("lvtoggle").innerHTML = V.edit ? `${LOCK_SHUT}<span>Annuler</span>`
      : `${LOCK_OPEN}<span>Changer de niveau</span>`;
    $("lvbtns").classList.toggle("edit", V.edit);
    $("lvsaves").hidden = !V.edit;
    if (!V.edit) { $("lvslist").hidden = true; $("lvsbtn").setAttribute("aria-expanded", "false"); }
    $("lvvalw").setAttribute("aria-hidden", !V.edit);
    const val = $("lvval");
    val.disabled = !V.edit || V.pick == null; val.tabIndex = V.edit ? 0 : -1;
    val.classList.toggle("ready", V.pick != null);
    place();
  };
  // positions de la frise, mesurées sur les boutons ronds des cartes
  let geo = null;
  const place = () => {
    if (!fr.isConnected) return;
    const f = fr.getBoundingClientRect();
    const pts = cards.map(c => { const b = c.querySelector("input").getBoundingClientRect();
      return [b.left + b.width / 2 - f.left, b.top + b.height / 2 - f.top]; });
    const y0 = pts[0][1], end = f.height - 116;
    geo = {pts, top: y0 - 24, len: end - y0 + 24};
    const y1 = k + 1 < pts.length ? pts[k + 1][1] : end, cur = pts[k][1] + frac * (y1 - pts[k][1]);
    Object.assign($("lvline").style, {top: `${y0 - 24}px`, height: `${end - y0 + 24}px`});
    fr.querySelectorAll(".lvnotch").forEach((n, i) => Object.assign(n.style,
      {top: `${pts[i][1] - 1}px`, width: `${pts[i][0] - 139}px`}));
    $("lvarrow").style.top = `${end - 2}px`;
    $("lvend").style.top = `${end + 14}px`;
    $("lvbtns").style.top = $("lvsaves").style.top = `${end + 56}px`;
    $("lvcur").style.top = `${cur - 7}px`;
    $("lvcurl").style.top = `${cur - 10}px`;
  };
  paint();
  if (intro && !matchMedia("(prefers-reduced-motion: reduce)").matches) levelIntro(geo);
  document.fonts?.ready.then(place);
  removeEventListener("resize", S.lvPlace || place); S.lvPlace = place; addEventListener("resize", place);
  $("lvtoggle").onclick = () => { V.edit = !V.edit; V.pick = null; paint(); };
  fr.querySelector(".lvlist").onchange = e => { if (e.target.name === "lvl") { V.pick = +e.target.value; paint(); } };
  // sauvegardes : chargées à l'ouverture de la liste, une par ligne (date, part du cours ouverte)
  $("lvsbtn").onclick = async () => {
    const box = $("lvslist"), open = box.hidden;
    $("lvsbtn").setAttribute("aria-expanded", String(open));
    if (!open) { box.hidden = true; return; }
    box.innerHTML = `<p class="lvsnone">Chargement…</p>`; box.hidden = false;
    const sv = await api("/level/saves").catch(() => null);
    box.innerHTML = !sv ? `<p class="lvsnone">Les sauvegardes n'ont pas pu être chargées.</p>`
      : !sv.length ? `<p class="lvsnone">Aucune sauvegarde pour l'instant : une sauvegarde est faite avant chaque
        changement de niveau.</p>`
      : `<ul>${sv.map(x => `<li><button type="button" data-id="${x.id}"><span>${esc(saveDate(x.at))}</span>
        <b>${x.pct} % du cours</b></button></li>`).join("")}</ul>`;
    box.onclick = e => { const b = e.target.closest("[data-id]");
      if (b) restoreConfirm(sv.find(x => x.id === +b.dataset.id)); };
  };
  $("lvval").onclick = () => {
    if (V.pick == null) return;
    const x = lv[V.pick], lost = st.items.filter(it => li(S.course.itemById[it.id]?.lesson) >= x.at).length;
    levelConfirm(x, lost);
  };
}
// animation d'ouverture (choix du user, 2026-12-28, démo comparée) : frise tracée de haut en bas ; à chaque encoche,
// la carte sort de l'encoche (glissement depuis la gauche + fondu) ; puis le bloc titre + sous-titre monte en
// apparaissant ; flèche, צבר, triangle orange,
// puis le contour du bouton « Changer de niveau » se dessine avant son cadenas et son texte. Seulement à l'ouverture
// de la page ; les animations ne laissent rien derrière elles (fill backwards).
function levelIntro(geo) {
  const A = (el, kf, o) => el.animate(kf, {fill: "backwards", easing: "ease", ...o});
  const fr = $("lvfrise");
  let t = 200;
  const D = 2000;
  // écran trop court pour toute la frise : la vue suit le tracé de la ligne, descend jusqu'au bouton « Changer de
  // niveau », qui se trace, puis remonte en haut de la frise pour la descente de la flèche orange. L'élève qui fait
  // défiler la page lui-même reprend la main.
  const pageY = el => el.getBoundingClientRect().top + scrollY;
  const btnBottom = () => pageY($("lvbtns")) + $("lvtoggle").offsetHeight + 24;
  const tall = btnBottom() > innerHeight;
  let own = true;
  const stop = () => { own = false; };
  ["wheel", "touchstart", "keydown"].forEach(ev => addEventListener(ev, stop, {once: true, passive: true}));
  const t0 = performance.now(), frTop = pageY(fr);
  const glide = (to, dur) => new Promise(done => {
    const from = scrollY, s0 = performance.now();
    const step = now => {
      if (!own || !fr.isConnected) return done();
      const k = Math.min(1, (now - s0) / dur), e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      scrollTo(0, from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step); else done();
    };
    requestAnimationFrame(step);
  });
  const later = (ms, f) => setTimeout(() => { if (own && fr.isConnected) f(); }, ms);
  if (tall) {
    const follow = now => {
      if (!own || !fr.isConnected) return;
      const k = Math.min(1, Math.max(0, (now - t0 - t) / D));
      const want = frTop + geo.top + k * geo.len + 160 - innerHeight;  // pointe du tracé + la carte qui en sort
      if (want > scrollY) scrollTo(0, want);
      if (k < 1) requestAnimationFrame(follow);
    };
    requestAnimationFrame(follow);
  }
  A($("lvline"), [{clipPath: "inset(0 0 100% 0)"}, {clipPath: "inset(0 0 0 0)"}],
    {delay: t, duration: D, easing: "linear"});
  const notches = [...fr.querySelectorAll(".lvnotch")];
  [...fr.querySelectorAll(".lvcard")].forEach((c, i) => {
    // l'encoche se trace, puis la carte en sort : glissement depuis la gauche et fondu
    const at = t + (geo.pts[i][1] - geo.top) / geo.len * D, op = getComputedStyle(c).opacity;
    A(notches[i], [{transform: "scaleX(0)"}, {transform: "scaleX(1)"}], {delay: at, duration: 220, easing: "ease-out"});
    A(c, [{opacity: 0, transform: "translateX(-28px)"}, {opacity: op, transform: "none"}],
      {delay: at + 180, duration: 520, easing: "cubic-bezier(.2,.7,.2,1)"});
  });
  t += D;
  A($("lvarrow"), [{opacity: 0, transform: "translateY(-4px)"}, {opacity: 1, transform: "none"}],
    {delay: t - 60, duration: 200});
  A($("lvend"), [{opacity: 0}, {opacity: 1}], {delay: t + 120, duration: 400});
  // ordre : écran court → bouton tracé, remontée, puis titre et flèche orange ; sinon flèche puis bouton
  const tb = tall ? t + 500 : t + 1700, tc = tall ? tb + 2100 : t;
  if (tall) {
    later(t + 150, () => glide(Math.max(scrollY, btnBottom() - innerHeight), 350));
    later(tb + 1300, () => glide(0, 800));
  }
  // titre et sous-titre, d'un bloc, une fois les cartes affichées : ils montent de quelques pixels en apparaissant
  A(document.querySelector(".lvhead"), [{opacity: 0, transform: "translateY(10px)"}, {opacity: 1, transform: "none"}],
    {delay: tc + 300, duration: 600, easing: "ease-out"});
  // triangle : apparaît en haut de la frise, face au haut de la ligne,
  // puis descend vers ton niveau en ralentissant
  const cu = $("lvcur"), dy = geo.top - (parseFloat(cu.style.top) + 7);
  A(cu, [{opacity: 0, transform: `translateY(${dy}px)`}, {opacity: 1, transform: `translateY(${dy}px)`}],
    {delay: tc + 200, duration: 250, easing: "linear"});
  A(cu, [{transform: `translateY(${dy}px)`}, {transform: "none"}],
    {delay: tc + 450, duration: 1200, easing: "cubic-bezier(.15,.6,.25,1)", composite: "replace"});
  A($("lvcurl"), [{opacity: 0}, {opacity: 1}], {delay: tc + 1550, duration: 450});
  // contour tracé : un tracé SVG par-dessus le bord du bouton, retiré à la fin
  const b = $("lvtoggle"), w = b.offsetWidth, hh = b.offsetHeight;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true"); svg.setAttribute("class", "lvtrace");
  Object.assign(svg.style, {left: `${b.offsetLeft}px`, top: `${b.offsetTop}px`, width: `${w}px`, height: `${hh}px`});
  svg.innerHTML = `<rect x=".75" y=".75" width="${w - 1.5}" height="${hh - 1.5}" rx="${(hh - 1.5) / 2}"
    pathLength="1"/>`;
  $("lvbtns").append(svg);
  A(b, [{borderColor: "transparent"}, {borderColor: "transparent"}], {duration: tb + 900});
  A(svg, [{opacity: 0}, {opacity: 0}], {duration: tb});
  A(svg.firstChild, [{strokeDasharray: 1, strokeDashoffset: 1}, {strokeDasharray: 1, strokeDashoffset: 0}],
    {delay: tb, duration: 900, easing: "ease-in-out"}).finished.then(() => svg.remove(), () => svg.remove());
  [...b.children].forEach(c => A(c, [{opacity: 0}, {opacity: 1}], {delay: tb + 750, duration: 400}));
  // fin de l'animation : on ne surveille plus les gestes de l'élève
  setTimeout(() => ["wheel", "touchstart", "keydown"].forEach(ev => removeEventListener(ev, stop)), tc + 2100);
}

const FLOPPY = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"
  stroke-linejoin="round" aria-hidden="true"><path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/>
  <path d="M7 3v5h8V3"/><rect x="7" y="13" width="10" height="8" rx="1"/></svg>`;
const saveDate = at => new Date(at * 1000).toLocaleString("fr-FR", {day: "numeric", month: "long", year: "numeric",
  hour: "2-digit", minute: "2-digit"});
// fenêtre de l'app commune aux deux confirmations (changement de niveau, retour à une sauvegarde)
function lvDialog(title, body, run) {
  const box = document.createElement("div");
  box.className = "lvdlgw";
  box.innerHTML = `<div class="lvdlg" role="dialog" aria-modal="true" aria-labelledby="lvdt">
    <p class="ptitle">Changer de niveau</p><h2 id="lvdt">${title}</h2>${body}
    <p class="err" id="lvderr"></p>
    <div class="lvdbtns"><button class="btn ghost" id="lvdno" type="button">Annuler</button>
      <button class="btn violet" id="lvdyes" type="button">Confirmer</button></div></div>`;
  document.body.append(box);
  const close = () => box.remove();
  $("lvdno").onclick = close;
  box.onclick = e => { if (e.target === box) close(); };
  box.onkeydown = e => { if (e.key === "Escape") close(); };
  $("lvdyes").focus();
  $("lvdyes").onclick = async () => {
    $("lvdyes").disabled = true;
    try { await run(); } catch (e) {
      $("lvderr").textContent = e.message || "L'opération a échoué.";
      $("lvdyes").disabled = false; return;
    }
    close(); renderNiveau(false);
  };
}
function restoreConfirm(x) {
  lvDialog(`Revenir à l'état du ${esc(saveDate(x.at))} ?`, `<p>Tes items et tes leçons ouvertes reprennent
    exactement l'état qu'ils avaient à cette date (<b>${x.pct} % du cours</b>, ${x.items} items).</p>
    <ul><li>Ton état actuel est sauvegardé avant : tu pourras y revenir.</li>
      <li>Si une séance est ouverte, le prof l'ajuste aussitôt (il peut ouvrir les leçons suivantes).</li></ul>`,
    () => api("/level/restore", {id: x.id}));
}

// confirmation (fenêtre de l'app, pas de boîte du navigateur) puis changement de niveau
function levelConfirm(x, lost) {
  const ch = x.i;  // nombre de chapitres acquis
  const chaps = ch === 1 ? "du premier chapitre" : `des ${["", "", "deux", "trois", "quatre"][ch]} premiers chapitres`;
  const known = ch ? `<p>Le prof partira du principe que tu connais <b>${x.pct} % des items du cours</b> (${x.n} sur
      ${S.course.items.length}) : tous ceux ${chaps}.</p>` : "<p>Le prof reprendra le cours depuis le début.</p>";
  const bullets = x.down ? [
    ch ? `Tu reprends à la première leçon du ${ORDINALS[ch]} chapitre ; les leçons suivantes se rouvriront au fil
      des séances.` : "Tu reprends à la toute première leçon ; les suivantes se rouvriront au fil des séances.",
    `${lost ? `<b>${lost} item${lost > 1 ? "s" : ""}</b> de ces leçons repart${lost > 1 ? "ent" : ""} de zéro : ta
      progression sur ${lost > 1 ? "eux" : "lui"} est effacée.` : "Aucun item déjà travaillé n'est effacé."}`,
    ...(ch ? [`Les items ${chaps} comptent comme maîtrisés, puis s'oublient avec le temps : le prof te les fera
      revoir en piqûre de rappel.`] : []),
    "Tu pourras de nouveau changer de niveau plus tard.",
  ] : [
    `Les leçons ${chaps} s'ouvrent, avec leur vocabulaire et leurs textes : tu reprends à la première leçon du ${
      ORDINALS[ch]} chapitre.`,
    "Ces items comptent comme maîtrisés, puis s'oublient avec le temps : le prof te les fera revoir en piqûre de "
      + "rappel.",
    "Tu pourras de nouveau changer de niveau plus tard.",
  ];
  lvDialog(`Repartir du niveau ${x.he ? `<span class="he" lang="he">${x.he}</span> · ` : ""}${x.fr} ?`,
    `${known}<ul>${bullets.map(b => `<li>${b}</li>`).join("")}</ul>`, () => api("/level", {lesson: x.lesson}));
}

async function renderReviser() {
  const st = await api("/state");
  PR = null;
  // « Lectures ciblées » : dernière rubrique (titre cliquable, livre ouvert noir à sa droite)
  // sur la même ligne que le bouton « Piqûre de rappel » s'il existe, sinon en dernière rubrique
  const link = `<h3><a class="ppract" id="ppract" href="#/lectures"><span>Lectures
    ciblées</span>${smIcon("book")}</a></h3>`, read = `<section class="pread">${link}</section>`;
  const pg = progGroups(reviseGroups(st), REVISE_NAMES, "eprouver", "pick");
  $("view").innerHTML = `<div class="col"><div class="panel programme reviser"><h2>Items à réviser</h2>
    ${pg.includes('class="pfoldbtn"')
    ? pg.replace(/(class="pfoldbtn"[\s\S]*?<\/button>)/, `$1<div class="pread">${link}</div>`)
    : pg.includes('class="progbody"') ? pg.replace(/<\/div>\s*$/, `${read}</div>`)
    : `${pg}<div class="progbody">${read}</div>`}</div></div>`;
  // tuile : « Fiche » (fiche pédagogique, comme en séance) ou « Phrases » (mise en pratique) sous la tuile
  document.querySelector(".reviser").addEventListener("click", ev => {
    const tile = ev.target.closest("[data-pick]"), pb = ev.target.closest("[data-practice]");
    if (pb) { openPractice(pb.dataset.practice.split(","), pb); return; }
    if (!tile) return;
    const was = tile.classList.contains("picked");
    document.querySelectorAll(".reviser .pacts").forEach(x => x.remove());
    document.querySelectorAll(".reviser .picked").forEach(x => x.classList.remove("picked"));
    if (was) return;
    tile.classList.add("picked");
    tile.insertAdjacentHTML("afterend", `<div class="pacts"><button class="pact" type="button" data-home
      data-fiche="${esc(tile.dataset.pf)}">${ICON_BOOK}<span>Fiche</span></button><button class="pact" type="button"
      data-practice="${esc(tile.dataset.pick)}">${ICON_QUOTE}<span>Phrases</span></button></div>`);
    // les deux boutons sous la tuile, centrés sur elle
    const pa = tile.nextElementSibling, box = pa.getBoundingClientRect(), tr = tile.getBoundingClientRect();
    // largeur des boutons sans l'effet « pop » (offset* ignore la mise à l'échelle de l'animation)
    const f = pa.firstElementChild, l = pa.lastElementChild, w = l.offsetLeft + l.offsetWidth - f.offsetLeft;
    pa.style.paddingLeft = `${Math.max(0, Math.min(box.width - w, tr.left - box.left + tr.width / 2 - w / 2))}px`;
  });
  // piqûres de rappel : repliées, le bouton les déplie / replie
  const fb = document.querySelector(".pfoldbtn");
  if (fb) fb.onclick = () => {
    const open = fb.getAttribute("aria-expanded") !== "true";
    const box = fb.parentElement.querySelector(".ptiles");  // « Lectures ciblées » est entre le bouton et les tuiles
    fb.setAttribute("aria-expanded", open); box.hidden = !open;
    if (open && !NOMOTION()) popTiles([...box.querySelectorAll(".ptile")], 0); };
  if (!NOMOTION()) reviserIntro();
}

// tuiles qui apparaissent une à une (pop rapide), à partir de t (ms) ; rend la durée de la série (+ une pause)
function popTiles(tiles, t) {
  if (!tiles.length) return 0;
  const step = Math.min(130, 2600 / tiles.length);
  tiles.forEach((el, i) => el.animate([{opacity: 0, transform: "scale(.4)"},
    {opacity: 1, transform: "scale(1.08)", offset: .7}, {opacity: 1, transform: "none"}],
    {fill: "backwards", delay: t + i * step, duration: 520, easing: "ease-out"}));
  return (tiles.length - 1) * step + 520 + 130;
}

// arrivée sur « Items à réviser » : titre écrit lettre à lettre ; chaque rubrique glisse, puis ses tuiles (pop),
// puis « Piqûre de rappel » glisse un peu depuis la gauche en apparaissant, puis le trait noir et « Lectures
// ciblées » se dévoilent ensemble de gauche à droite
// arrivée des items à réviser (plateforme de révision) et du programme de la séance (root : leur fenêtre)
function reviserIntro(root = document.querySelector(".reviser")) {
  const A = (el, kf, o) => el.animate(kf, {fill: "backwards", ...o});
  const slide = [{opacity: 0, transform: "translateX(-14px)"}, {opacity: 1, transform: "none"}];
  // titre écrit lettre à lettre : le texte entier est posé (invisible), les lettres apparaissent une à une,
  // rien ne bouge pendant l'écriture
  const CH = root.querySelector("#begin") ? 20 : 40;  // programme : écriture deux fois plus rapide
  const write = (el, t0) => {  // renvoie la fin de l'écriture
    const txt = el.textContent.replace(/\s+/g, " ").trim();
    el.setAttribute("aria-label", txt);
    el.innerHTML = [...txt].map(c => `<span aria-hidden="true">${esc(c)}</span>`).join("");
    [...el.children].forEach((sp, i) => A(sp, [{opacity: 0}, {opacity: 0}], {delay: 0, duration: t0 + i * CH}));
    return t0 + txt.length * CH;
  };
  let t = write(root.querySelector("h2"), 150) + 100;
  // programme : la phrase du prof s'écrit de la même façon, après le titre
  const say = root.querySelector(".progsay");
  if (say) t = write(say, t) + 150;
  // chaque rubrique : son nom glisse un peu depuis la gauche en apparaissant (comme « Piqûre de rappel »),
  // puis ses tuiles
  for (const sec of root.querySelectorAll(".progbody section:not(.pfold):not(.pread)")) {
    const h3 = sec.querySelector("h3");
    if (h3) {
      A(h3, slide, {delay: t, duration: 600, easing: "ease-out"});
      t += 450;
    }
    t += popTiles([...sec.querySelectorAll(".ptile")], t);
  }
  const fb = root.querySelector(".pfoldbtn"), tf = t;  // tf : départ de « Piqûre de rappel »
  if (fb) {
    A(fb, slide, {delay: t, duration: 600, easing: "ease-out"});
    t += 600;
  }
  const hr = root.querySelector(".progbody .sep:last-child"), D = 900;
  // programme : le dernier trait se découvre de gauche à droite, puis « Commencez! » monte un peu en apparaissant
  // (de même pour « Retour à la séance » des items à réviser de la séance)
  const go = root.querySelector("#begin, #unbasket");
  if (go) {
    if (hr) { A(hr, [{clipPath: "inset(-4px 100% -4px 0)"}, {clipPath: "inset(-4px 0 -4px 0)"}],
      {delay: t, duration: D, easing: "linear"}); t += D * .6; }
    A(go, [{opacity: 0, transform: "translateY(12px)"}, {opacity: 1, transform: "none"}],
      {delay: t, duration: 600, easing: "ease-out"});
    return;
  }
  // plateforme de révision : « Lectures ciblées » glisse en même temps que « Piqûre de rappel » (sur sa ligne),
  // sinon après les rubriques ; chaque pilule glisse d'un bloc, son logo avec elle
  const pr = root.querySelector(".pread h3");
  if (pr && fb && fb.parentElement.contains(pr)) t = tf;
  if (pr) A(pr, slide, {delay: t, duration: 600, easing: "ease-out"});
}

// ---------- séance ----------
const SE = {menu: false,
  s: null, hint: false, vq: 0, reveal: false, busy: false, noteN: 0,
  info: false};
async function renderSeance() {
  $("view").innerHTML = `<p class="muted">Préparation de la séance…</p>`;
  try { SE.s = await api("/session/start", {}); } catch (e) { $("view").innerHTML = `<p
    class="err">${esc(e.message)}</p>`; return; }
  SE.hint = hintDefault(); SE.reveal = false; SE.fiche = SE.root = null;
  SE.menu = false;  // séance lancée ou reprise : barre latérale toujours repliée
  // à chaque entrée dans la séance, l'exercice affiché rejoue ses animations
  SE.intro = SE.streamed = SE.toolsShown = null;
  SE.t0 = Date.now(); SE.rem0 = SE.s.remaining;
  drawSeance();
  S.timer = setInterval(tick, 1000);
  S.beat = setInterval(seanceBeat, 30000);
}
// chronomètre arrêté hors de l'écran de séance : pause quand l'élève le quitte (autre page, onglet caché, fenêtre
// réduite ou fermée), signal de présence toutes les 30 s et au retour (le serveur reprend là où il s'était arrêté)
const ticking = () => SE.s && SE.s.status === "main" && SE.s.begun && S.token;
function seancePause() {
  if (!ticking()) return;
  fetch(`/api/session/${SE.s.id}/pause`, {method: "POST", keepalive: true, body: "{}",
    headers: {"Content-Type": "application/json", Authorization: "Bearer " + S.token}}).catch(() => {});
}
async function seanceBeat() {
  if (!ticking() || !S.onSeance || document.hidden || held()) return;  // programme ou étape passée : en pause
  try { const r = await api(`/session/${SE.s.id}/beat`, {});
    if (r.status === "main") { SE.t0 = Date.now(); SE.rem0 = r.remaining; } } catch (e) { /* signal suivant */ }
}
document.addEventListener("visibilitychange", () => {
  if (!S.onSeance) return;
  if (document.hidden) seancePause(); else seanceBeat();
});
window.addEventListener("pagehide", () => { if (S.onSeance) seancePause(); });
// séance pas encore commencée (programme affiché) : le chrono ne tourne pas
// programme des items affiché (SE.basket) ou étape passée revue (SE.past) : chrono en pause, figé à la valeur du
// moment de l'ouverture
const held = () => SE.basket || !!SE.past;
const remaining = () => SE.s && SE.s.begun === false ? SE.s.duration : held() && SE.frozen != null ? SE.frozen
  : Math.max(0, SE.rem0 - (Date.now() - SE.t0) / 1000);
function tick() {
  if (!SE.s || SE.s.status !== "main" || !SE.s.begun || held()) return;
  const r = remaining(), el = $("clock");
  if (el) { el.textContent = `${String(Math.floor(r / 60)).padStart(2, "0")}:${String(Math.floor(r % 60)).padStart(2,
    "0")}`;
    el.classList.toggle("low", r < 120); }
  if (r <= 0 && !SE.busy) endMain();
  else if (SE.toolsAt && SE.s.exercise && SE.toolsShown === SE.s.exercise.id && !SE.busy
    && Date.now() - SE.toolsAt >= 10000) nudgeTools();
}
async function post(path, body) {
  if (SE.busy) return;
  SE.busy = true;
  try { SE.s = await api(`/session/${SE.s.id}${path}`, body); } finally { SE.busy = false; }
  SE.t0 = Date.now(); SE.rem0 = SE.s.remaining;
  SE.hint = hintDefault(); SE.reveal = false; SE.fiche = SE.root = null;
  drawSeanceSlide();
}
const endMain = () => post("/end_main", {});
// focus de traduction (concept) : les aides sous les mots français sont affichées d'office
const hintDefault = () => !!(SE.s && SE.s.exercise && (SE.s.exercise.fhint || []).length);

// Passage d'un écran de séance au suivant (option A) : les fenêtres de l'écran (exercice, évaluation, fiche…)
// sortent par la gauche pendant que celles du nouvel écran entrent par la droite, collées comme un carrousel. La barre
// du haut (chrono, arrêt) reste fixe. Pas de glissement vers ou depuis le programme et le récapitulatif.
const SLIDE = {duration: 650, easing: "cubic-bezier(.65, 0, .35, 1)"};
function drawSeanceSlide() {
  const had = !!document.querySelector("#view .sbar");
  const ghosts = had ? [...document.querySelectorAll("#view .col > :not(.sbar)")].map(el => {
    // la copie garde l'état atteint par les animations (smileys estompés, check mark tracé, tuiles apparues) : il est
    // écrit dans les styles avant la copie, et les animations de la copie ne repartent pas
    el.getAnimations({subtree: true}).forEach(a => { try { a.commitStyles(); } catch (e) { /* élément caché */ } });
    const r = el.getBoundingClientRect(), g = el.cloneNode(true);
    [g, ...g.querySelectorAll("*")].forEach(x => { x.style.animation = "none"; x.style.transition = "none"; });
    g.removeAttribute("id"); g.querySelectorAll("[id]").forEach(x => x.removeAttribute("id"));
    Object.assign(g.style, {position: "fixed", top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`,
      height: `${r.height}px`, margin: "0", zIndex: "5", pointerEvents: "none"});
    return g;
  }) : [];
  drawSeance();
  const fresh = [...document.querySelectorAll("#view .col > :not(.sbar)")];
  if (!ghosts.length || !document.querySelector("#view .sbar") || matchMedia("(prefers-reduced-motion: reduce)")
    .matches) return;
  const root = document.documentElement, ox = root.style.overflowX;
  root.style.overflowX = "hidden";
  ghosts.forEach(g => document.body.appendChild(g));
  const push = SE.menu ? "112px" : "0px";  // menu ouvert : les fenêtres sont poussées à droite
  const anims = [
    ...ghosts.map(g => g.animate([{transform: "translateX(0)"}, {transform: "translateX(-110vw)"}],
      {...SLIDE, fill: "forwards"})),
    ...fresh.map(el => el.animate([{transform: `translateX(calc(110vw + ${push}))`},
      {transform: `translateX(${push})`}], SLIDE)),
  ];
  Promise.all(anims.map(a => a.finished)).finally(() => {
    ghosts.forEach(g => g.remove()); root.style.overflowX = ox; });
}
function drawSeance() {
  const s = SE.s;
  // « ← Accueil » habituel en haut à gauche, exercices compris : visible languette repliée, recouvert par la barre
  // ouverte ; quitter la séance la met en pause
  $("homelink").hidden = false;
  if (s.status === "main" && !s.begun) return drawProgramme(s);
  if (s.status === "main") return drawMain(s);
  if (s.status === "vocab") return post("/close", {});  // ancienne séance avec une phase de vocabulaire finale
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

// tuiles d'items pédagogiques (une par fiche vidéo, colorée selon le type, regroupées par type) : programme de la
// séance et introduction de la lecture
const TYPE_ORDER = ["conjugaison", "declinaison", "concept", "interrogatif"];
// star : un astérisque précède le nom des items « special » (exercices rares ou dispersés, une séance sur trois)
function ficheTiles(ids, click = true, star = false) {
  const byFiche = new Map();
  ids = [...ids].sort((a, b) => TYPE_ORDER.indexOf(item(a).type) - TYPE_ORDER.indexOf(item(b).type));
  for (const id of ids) { const f = item(id).fiche.id; byFiche.set(f, [...byFiche.get(f) || [], id]); }
  return [...byFiche.values()].map(g => {
    let [head, sub] = (item(g[0]).titre || item(g[0]).label).split(" — ");
    if (star && g.some(id => item(id).special)) head = `*${head}`;
    const n = sub && g.length > 1 ? ` <span class="nsub">(x${g.length} sous-items)</span>` : "";
    // pastille (réponse d'une traduction libre) : disque de la couleur du type ; le clic la déplie en tuile (nom de
    // l'item) et ouvre la fiche sous l'évaluation, un second clic la replie et ferme la fiche
    if (click === "dot") return `<button class="ptile dot t-${item(g[0]).type}" type="button" data-home
      data-fiche="${esc(g[0])}" aria-label="${esc(head)}"><span class="lbl">${mixed(head)}${n}</span></button>`;
    // items à réviser : le clic propose « Fiche » ou « Phrases » sous la tuile
    if (click === "pick") return `<button class="ptile t-${item(g[0]).type}" type="button"
      data-pick="${esc(g.join(","))}" data-pf="${esc(g[0])}">${mixed(head)}${n}</button>`;
    // clic : la fiche s'ouvre sous le programme, comme en séance
    if (!click) return `<span class="ptile t-${item(g[0]).type}">${mixed(head)}${n}</span>`;
    return `<button class="ptile t-${item(g[0]).type}" type="button" data-home data-fiche="${esc(g[0])}"
      data-ids="${esc(g.join(","))}" title="Ouvrir la fiche">${mixed(head)}${n}</button>`;
  }).join("");
}

// corbeille (barre latérale) : les items que le prof cherche encore à faire réviser, construits comme le programme
const PROG_GROUPS = [["nouveau", "Nouveaux"], ["eprouver", "À éprouver"], ["insuffisant", "Insuffisant"],
  ["satisfaisant", "En cours de maîtrise"]];
// fold : rubrique placée en dernier et repliée, dépliée par un bouton (titre et chevron)
function progGroups(g, names = {}, fold = null, tiles = true) {
  const order = [...PROG_GROUPS.filter(([k]) => k !== fold), ...PROG_GROUPS.filter(([k]) => k === fold)];
  const groups = order.filter(([k]) => g[k] && g[k].length).map(([k, t]) => k === fold
    ? `<section class="pfold"><button class="pfoldbtn" type="button" aria-expanded="false"><span>${names[k] || t}</span>
      ${ICON_CHEVRON}</button>
      <div class="ptiles" hidden>${ficheTiles(g[k], tiles, true)}</div></section>`
    : `<section><h3>${names[k] || t}</h3><div class="ptiles">${ficheTiles(g[k], tiles, true)}</div></section>`);
  return groups.length ? `<div class="progbody">${groups.join('<hr class="sep">')}<hr class="sep"></div>`
    : `<p class="muted">Aucun item à travailler.</p>`;
}
// ouvrir le programme met la séance en pause (chrono figé) ; le refermer la reprend là où elle s'était arrêtée
// Évaluation déjà donnée (réponse en cours d'affichage, en attente de « next », ou note en cours d'envoi) : la fenêtre
// Évaluation est gardée telle quelle pendant la consultation et remise en place au retour ; sinon les smileys
// redessinés restaient sans effet (évaluation toujours « en cours ») et la séance était bloquée
function basketToggle(s) {
  if (!SE.basket) {
    SE.evKeep = SE.busy ? {el: document.querySelector("#view .evalp"), k: repKey(SE.s)} : null;
    SE.frozen = remaining(); SE.basket = true; SE.basketAnim = true; seancePause();
  } else { SE.basket = false; SE.t0 = Date.now(); SE.rem0 = SE.frozen; SE.frozen = null; seanceBeat(); }
  scrollTo(0, 0); drawMain(SE.s || s);  // la séance a pu avancer pendant la consultation (note envoyée)
  const keep = SE.evKeep;
  if (!SE.basket && keep) {
    SE.evKeep = null;
    const ev = document.querySelector("#view .evalp");
    if (keep.el && ev && SE.busy && repKey(SE.s) === keep.k) ev.replaceWith(keep.el);
  }
}
// Revoir les étapes déjà passées de la séance (flèche de la barre latérale), de la plus récente à la première :
// exercices, questions de vocabulaire, lectures et fiches présentées. Consultation seule (rien n'est réévalué),
// chrono en pause ; « Retour à la séance » ramène à la question en cours.
const PAST_KEY = {exercise: "exercise", vocab: "vocab_q", reading: "reading_q", fiche: "intro_q"};
async function pastBack() {
  // réponse affichée, en attente de « next » : la séance passe à la question suivante (sans la dessiner)
  if (!SE.past && SE.answerWait) {
    SE.quiet = true; SE.answerWait();
    for (let k = 0; k < 120 && SE.busy; k++) await new Promise(r => setTimeout(r, 50));
  }
  if (SE.busy) return;
  if (!SE.past) {
    if (SE.basket) basketToggle(SE.s);
    let r;
    try { r = await api(`/session/${SE.s.id}/past`); } catch (e) { return; }
    if (!r.steps.length || SE.past) return;
    SE.frozen = remaining(); seancePause();
    SE.past = {steps: r.steps, i: r.steps.length, live: SE.s,
      keep: {streamed: SE.streamed, hint: SE.hint, hintUsed: SE.hintUsed}};
  }
  if (!SE.past.i) return;
  SE.past.i -= 1;
  const st = SE.past.steps[SE.past.i], q = st[PAST_KEY[st.type]];
  clearInterval(SE.streamTimer); clearTimeout(SE.introTimer);
  SE.s = {...SE.past.live, exercise: null, vocab_q: null, intro_q: null, reading_q: null, [PAST_KEY[st.type]]: q};
  // déjà affichée : pas d'écriture en streaming ni de dévoilement
  SE.streamed = {exercise: q.id, vocab: `v${q.id}`, reading: `read:${q.id}`,
    fiche: `intro:${q.item}:${q.read}`}[st.type];
  SE.hint = hintDefault(); SE.reveal = false; SE.fiche = SE.root = null;
  scrollTo(0, 0); drawMain(SE.s);
}
function pastExit(draw = true) {
  const p = SE.past;
  if (!p) return;
  SE.past = null;
  clearInterval(SE.streamTimer); clearTimeout(SE.introTimer);
  SE.s = p.live; Object.assign(SE, p.keep); SE.reveal = false; SE.fiche = SE.root = null;
  SE.t0 = Date.now(); SE.rem0 = SE.frozen; SE.frozen = null; seanceBeat();
  if (draw) { scrollTo(0, 0); drawMain(SE.s); }
}
// écran d'une étape passée : bandeau « n / N », boutons de l'étape remplacés par « Retour à la séance » ; exercice
// et vocabulaire : note donnée figée (check mark ou smiley qui pleure), réponse affichée d'emblée
function freezePast() {
  const p = SE.past, st = p.steps[p.i], col = document.querySelector("#view .col");
  if (!col) return;
  col.querySelector(".sbar").insertAdjacentHTML("afterend", `<div class="pastbar">Question précédente ·
    ${p.i + 1} / ${p.steps.length}</div>`);
  // le bouton de l'étape disparaît ; lecture : son repère reste (les fiches ouvertes depuis le texte se placent après)
  const go = $("introgow");
  if (go && go.matches(".fanchor")) {
    go.replaceWith(Object.assign(document.createElement("div"), {className: "fanchor"}));
  }
  else go?.remove();
  col.insertAdjacentHTML("beforeend", `<div class="verdict pastgo"><button class="btn" id="pastback"
    type="button">Retour à la séance</button></div>`);
  $("pastback").onclick = () => pastExit();
  if (st.type !== "exercise" && st.type !== "vocab") return;
  const yes = $("yes"), no = $("no");
  if (!yes) return;
  yes.disabled = no.disabled = true;
  yes.style.opacity = 0; no.style.opacity = 1;  // échec : le smiley qui pleure reste, net
  if (st.result > 0) {
    no.style.opacity = 0;
    const box = $("vnote");
    box.style.left = `${no.offsetLeft + no.offsetWidth / 2 - 65}px`;
    box.innerHTML = checkSvg(0);
  }
  $("vnext").style.visibility = "hidden";
  const v = st.vocab_q, ans = v ? {he: v.he, fr: v.fr.charAt(0).toUpperCase() + v.fr.slice(1), roots: v.roots}
    : st.exercise.answer;
  const box = $("answer");
  if (!box || !ans) return;
  box.classList.add("open", "on"); box.style.height = "auto";
  $("anshe").innerHTML = sentenceHtml(ans.he, [], null, ans.roots, "a");
  popSpk(box); $("ansfr").classList.add("sweep");
  const at = $("atiles");
  if (at) { at.querySelectorAll(".ptile").forEach((x, i) => x.style.setProperty("--i", i)); at.classList.add("go"); }
}
function drawBasket(s, bar, wire) {
  $("view").innerHTML = `<div class="col">${bar}<div class="panel programme basket"><h2>Items à réviser</h2>
    ${progGroups(s.basket)}
    <div class="verdict"><button class="btn" id="unbasket" type="button">Retour à la séance</button></div></div></div>`;
  wire();
  $("unbasket").onclick = () => basketToggle(s);
  // à l'ouverture : mêmes animations que la plateforme de révision (titre écrit, rubriques, tuiles en pop), puis le
  // bouton monte en apparaissant
  if (SE.basketAnim) { SE.basketAnim = false; if (!NOMOTION()) reviserIntro(document.querySelector("#view .basket")); }
  // clic sur une tuile : d'abord, sous la tuile, les statistiques de l'item (de tous ses sous-items pour une tuile
  // qui en regroupe) : réussites / évaluations dans la séance, taux de réussite dans la séance, maîtrise R(t) sur tout
  // le parcours ; 3 s plus tard, la fiche s'ouvre (gestion commune, relancée par un clic simulé). Un second clic
  // referme tout.
  let pending = null;
  document.querySelector("#view .panel.programme").addEventListener("click", e => {
    const tile = e.target.closest(".ptile[data-fiche]");
    if (!tile) return;
    if (tile.dataset.go) { delete tile.dataset.go; return; }  // clic simulé : la fiche s'ouvre
    clearTimeout(SE.statTimer);
    const was = tile.classList.contains("on"), wasPending = pending === tile;
    pending = null;
    document.querySelectorAll("#view .pstats").forEach(x => x.remove());
    if (was && !wasPending) return;  // fiche ouverte : la gestion commune la referme
    e.stopPropagation();
    closeFiches();
    if (wasPending) return;
    tile.classList.add("on"); pending = tile;
    SE.statTimer = setTimeout(() => {
      if (!tile.isConnected || pending !== tile) return;
      pending = null; tile.classList.remove("on"); tile.dataset.go = "1"; tile.click();
    }, 3000);
    const ids = tile.dataset.ids.split(","), st = s.item_stats || {};
    const n = ids.reduce((a, id) => a + ((st[id] || [])[0] || 0), 0);
    const ok = ids.reduce((a, id) => a + ((st[id] || [])[1] || 0), 0);
    const rs = ids.map(id => (st[id] || [])[2]).filter(x => x != null);
    const r = rs.length ? Math.round(100 * rs.reduce((a, x) => a + x, 0) / rs.length) : null;
    tile.insertAdjacentHTML("afterend", `<div class="pstats">${homeIcon("prog")}<span><b>${nb(ok)} / ${n}</b>
      réussites dans la séance</span><span><b>${n ? `${Math.round(100 * ok / n)} %` : "–"}</b> de réussite</span>
      <span>maîtrise <b>${r === null ? "–" : `${r} %`}</b></span></div>`);
    const pa = tile.nextElementSibling, box = pa.getBoundingClientRect(), tr = tile.getBoundingClientRect();
    const f = pa.firstElementChild, l = pa.lastElementChild, w = l.offsetLeft + l.offsetWidth - f.offsetLeft;
    pa.style.paddingLeft = `${Math.max(0, Math.min(box.width - w, tr.left - box.left + tr.width / 2 - w / 2))}px`;
  });
}

// Programme présenté en début de séance : une rubrique par groupe (titres des fiches vidéos des items, avec la tuile
// du type d'item), rubriques séparées par un trait, un trait aussi après la dernière ; une tuile par fiche vidéo,
// les sous-items (moules d'une conjugaison) comptés « (x5 sous-items) » ; items regroupés par type
function drawProgramme(s) {
  // plus de 3 anciens items de veille repassés sous 50 % au programme : le prof l'annonce
  $("view").innerHTML = `<div class="col"><div class="panel programme"><h2>Programme de la séance</h2>
    ${s.revue ? `<p class="progsay">On va réviser d'anciens items pour voir si tout est en place.</p>` : ""}
    ${progGroups(s.programme)}
    <div class="verdict"><button class="btn" id="begin" type="button">Commencez!</button></div></div></div>`;
  $("begin").onclick = () => post("/begin", {});
  // à la première arrivée sur le programme : même animation que les items à réviser
  if (SE.streamed !== `prog:${s.id}`) {
    SE.streamed = `prog:${s.id}`;
    if (!NOMOTION()) reviserIntro(document.querySelector("#view .programme"));
  }
}

// below : aide affichée sous le premier passage surligné (couleur du trait de surlignage)
// fin soulignement gris sous un mot de vocabulaire ou un verbe référencé dont la racine est référencée ; le mot est
// cliquable et ouvre la fiche de la racine. roots : [{s, e, w, l, r, …}] (positions en caractères) ; src : « q »
// (énoncé) ou « a » (réponse possible) ; pop : les soulignements se tracent de droite à gauche, l'un après l'autre
// (à la fin de l'écriture de la phrase)
function sentenceHtml(he, marks, below, roots, src = "q", pop = false) {
  const ms = [];
  for (const m of marks || []) if (!ms.length || m[0] >= ms[ms.length - 1][1]) ms.push(m);
  const rs = roots || [];
  const pts = [...new Set([0, he.length, ...ms.flat(), ...rs.flatMap(r => [r.s, r.e])])].sort((a, b) => a - b);
  let h = "";
  for (let n = 0; n + 1 < pts.length; n++) {
    const x = pts[n], y = pts[n + 1];
    const mi = ms.findIndex(m => m[0] <= x && x < m[1]), wi = rs.findIndex(r => r.s <= x && x < r.e);
    const wk = rs.filter((r, j) => j < wi && r.e > 0).length;  // rang du mot souligné (décalage du tracé)
    // mot déjà surligné (même en partie) : pas de soulignement en plus ; un clic ouvre la fiche puis la fiche racine
    const hot = wi >= 0 && ms.some(m => m[0] < rs[wi].e && rs[wi].s < m[1]);
    const mk = below && mi === 0;  // première passage surligné : l'aide s'affiche dessous
    if (mk && ms[0][0] === x) h += '<span class="mk">';
    let t = esc(he.slice(x, y));
    if (mi >= 0) t = `<mark>${t}</mark>`;
    if (wi >= 0 && hot) t = `<span class="rword" data-r="${src}:${wi}">${t}</span>`;
    else if (wi >= 0) t = `<span class="rword rline${pop ? " pop" : ""}" data-r="${src}:${wi}"${pop
      ? ` style="--rd:${(wk * 0.1).toFixed(1)}s"` : ""}>${t}</span>`;
    h += t;
    if (mk && ms[0][1] === y) h += `<span class="mhint" dir="ltr">${below}</span></span>`;
  }
  return h;
}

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

// aides de mots voisins qui se chevauchent : sur une même ligne, elles s'écartent horizontalement le moins possible
// (paquets d'aides côte à côte, chacun centré au mieux sous ses mots, dans les limites du cadre) ; si la ligne n'a
// pas la place, retour à l'ancien rangement : l'aide gênante descend d'un cran (et d'un autre si besoin)
function unclash(box) {
  if (!box) return;
  const GAP = 8, hs = [...box.querySelectorAll(".mhint")];
  hs.forEach(h => { h.style.marginTop = ""; h.style.transform = ""; h.parentNode.style.paddingBottom = "";
    h.style.top = `${h.parentNode.offsetHeight + 10}px`; });  // aide ~17 px sous le trait du mot
  const B = box.getBoundingClientRect(), lines = new Map();
  for (const h of hs) {
    const k = Math.round(h.parentNode.getBoundingClientRect().top);
    lines.set(k, [...lines.get(k) || [], h]);
  }
  for (const line of lines.values()) {
    const it = line.map(h => { const r = h.getBoundingClientRect(); return {h, x: r.left, w: r.width}; })
      .sort((a, b) => a.x - b.x);
    const need = it.reduce((n, q) => n + q.w, 0) + GAP * (it.length - 1);
    if (need > B.width) { stackDown(line); continue; }
    // paquets : chacun posé à la moyenne des positions idéales de ses aides, fusionnés tant qu'ils se chevauchent
    const cl = [];
    for (const q of it) {
      let c = {items: [q], w: q.w, sum: q.x, n: 1};
      c.x = c.sum / c.n;
      while (cl.length) {
        const p = cl[cl.length - 1];
        if (p.x + p.w + GAP <= c.x) break;
        cl.pop();
        const m = {items: [...p.items, ...c.items], w: p.w + GAP + c.w, n: p.n + c.n,
          sum: p.sum + c.sum - c.n * (p.w + GAP)};
        m.x = m.sum / m.n; c = m;
      }
      cl.push(c);
    }
    // dans le cadre : poussée depuis la gauche, puis depuis la droite
    let edge = B.left;
    for (const c of cl) { c.x = Math.max(c.x, edge); edge = c.x + c.w + GAP; }
    edge = B.right;
    for (const c of [...cl].reverse()) { c.x = Math.min(c.x, edge - c.w); edge = c.x - GAP; }
    for (const c of cl) {
      let x = c.x;
      for (const q of c.items) {
        const dx = Math.round(x - q.x);
        if (dx) q.h.style.transform = `translateX(calc(-50% + ${dx}px))`;
        x += q.w + GAP;
      }
    }
  }
  // place sous le mot pour son aide (descendue d'un cran compris) : seule sa ligne s'agrandit, les autres gardent
  // l'interligne de la phrase
  for (const h of hs) {
    h.parentNode.style.paddingBottom = `${h.offsetHeight + parseFloat(h.style.marginTop || 0) + 16}px`;
  }
}
function stackDown(hs) {
  const done = [];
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
// mise en pratique : des lignes de texte (phrases)
const ICON_QUOTE = svg(`<path d="M4 6h16M4 12h16M4 18h10"/>`);
const ICON_BULB = svg(`<path d="M9 18h6"/><path d="M10 22h4"/><path d="M15.1 14c.2-1 .7-1.7 1.4-2.5A6 6 0 1 0 6 8c0
  1.3.4 2.5 1.5 3.5.7.7 1.2 1.5 1.4 2.5"/>`);
const ICON_SPEAKER = svg(`<path d="M11 5 6 9H2v6h4l5 4z" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/>
  <path d="M19 5a10 10 0 0 1 0 14"/>`);
// haut-parleur (noir) à la fin d'une phrase ou d'un mot hébreu : lecture par la synthèse vocale de Google (relayée
// par le serveur)
// wait : caché pendant l'écriture de la phrase ; popSpk le fait surgir 0,5 s après le dernier caractère
const speaker = (he, wait) => `<button class="spk${wait ? " wait" : ""}" type="button" data-say="${esc(he)}"
  title="Écouter" aria-label="Écouter">${ICON_SPEAKER}</button>`;
const popSpk = box => { const b = box && box.querySelector(".spk.wait"); if (b) b.classList.replace("wait", "pop"); };
let SPK_AUDIO = null;
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-say]");
  if (!b) return;
  try {
    const r = await fetch(`/api/tts?text=${encodeURIComponent(b.dataset.say)}`,
      {headers: {Authorization: "Bearer " + S.token}});
    if (!r.ok) throw new Error();
    if (SPK_AUDIO) SPK_AUDIO.pause();
    SPK_AUDIO = new Audio(URL.createObjectURL(await r.blob()));
    b.classList.add("on"); SPK_AUDIO.onended = () => b.classList.remove("on");
    SPK_AUDIO.play();
  } catch (err) { b.classList.add("fail"); setTimeout(() => b.classList.remove("fail"), 1200); }
});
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
// conjugaison et déclinaison : le nouveau pronom en gras (noir) ; la précision du genre entre parenthèses, non grasse
const instrHtml = (t, pron) => {
  let h = esc(t.replace(/\s*:$/, ".")).replace(/(surlign[ée]+)/, "<mark>$1</mark>");
  if (pron) {
    const [, w, g] = /^(.*?)(\s*\(.*\))?$/.exec(pron.fr);
    h = h.replace(`« ${esc(pron.fr)} »`, `« <b class="g-${pron.g}">${esc(w)}</b>${esc(g || "")} »`);
  }
  return h;
};

// barre latérale de la séance (remplace la barre du haut) : fond noir, fixée à gauche, affichée ou masquée par la
// languette en demi-lune. Séance (chrono, arrêt, score) | fiches, progression, professeur | déconnexion.
const SM_ICON = {
  // programme de la séance : presse-papiers (planchette à pince et lignes)
  basket: `<rect x="5" y="4" width="14" height="17" rx="2"/><rect x="9" y="2.5" width="6" height="3.5" rx="1"/>
    <path d="M8.5 10.5h7M8.5 14h7M8.5 17.5h4"/>`,
  book: `<path d="M2 5h6a4 4 0 0 1 4 4v11a3 3 0 0 0-3-3H2z"/><path d="M22 5h-6a4 4 0 0 0-4 4v11a3 3 0 0 1 3-3h7z"/>`,
  prog: `<path d="M3 20h18"/><path d="M6 16v-4M11 16V8M16 16v-6M21 16V5"/>`,
  prof: `<circle cx="12" cy="7" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/><path d="M2 9l10-5 10 5"/>`,
  door: `<path d="M4 21h16"/><path d="M6 21V4h9v17"/><path d="M15 4l4 2v15"/>
    <circle cx="12.5" cy="12.5" r=".9" fill="currentColor"/>`,
};
const smIcon = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SM_ICON[k]}</svg>`;
// nombre d'items de la corbeille : une tuile par fiche vidéo (sous-items d'une conjugaison comptés une fois)
const basketN = s => s.basket ? Object.values(s.basket).reduce((n, xs) => n
  + new Set(xs.map(id => item(id).fiche.id)).size, 0) : 0;
// mode d'évaluation : AE (l'élève s'auto-évalue, par défaut) ou IA (des modèles évaluent ; pas encore branché)
const evalMode = () => localStorage.getItem("prof-eval") === "ia" ? "ia" : "ae";
function evalToggle() {
  const ia = evalMode() === "ia";
  return `<div class="smeval"><span>AE</span><button class="smevsw${ia ? " ia" : ""}" id="smeval" type="button"
    role="switch" aria-checked="${ia}" aria-label="Évaluation par l'IA (sinon auto-évaluation)"
    title="AE : auto-évaluation · IA : évaluation par l'IA"><b></b></button><span>IA</span></div>`;
}
function sideMenu(s, r) {
  const max = s.score_max || 0, pct = max ? Math.round(100 * s.score / max) : null;
  return `<nav class="sbar smenu${SE.menu ? " open" : ""}" id="smenu" aria-label="Menu de la séance">
    <button class="smtab" id="smtab" type="button" aria-label="Afficher ou masquer le menu">${ICON_CHEVRON}</button>
    <div class="clock" id="clock">${String(Math.floor(r / 60)).padStart(2, "0")}:${
      String(Math.floor(r % 60)).padStart(2, "0")}</div><i class="smgap"></i>
    <div class="smctl"><button class="smprev" id="smprev" type="button" aria-label="Question précédente"
      title="Revoir la question précédente"${SE.past && !SE.past.i ? " disabled" : ""}>${ICON_BACK}</button>
      <button class="smstop" id="stop" type="button" aria-label="Mettre la séance en pause"
      title="Mettre la séance en pause"><i></i><i></i></button>
      <button class="smprev" id="smnow" type="button" aria-label="Revenir à la question en cours"
      title="Revenir à la question en cours"${SE.past ? "" : " disabled"}>${ICON_NOW}</button></div>
    ${evalToggle()}
    <div class="smscore" title="Score de la séance"><b>${pct === null ? "–" : `${pct} %`}</b>
      <span>${nb(s.score || 0)} / ${max}</span></div>
    <button class="smico smbasket${SE.basket ? " on" : ""}" id="smbasket" type="button"
      title="Programme : items à réviser dans la séance">${smIcon("basket")}<b class="smbadge">${basketN(s)}</b>
    </button>
    <hr class="smsep">
    <a class="smico" href="#/ressources" title="Fiches vidéo">${smIcon("book")}</a>
    <a class="smico" href="#/parcours" title="Ma progression">${smIcon("prog")}</a>
    <button class="smico" type="button" title="Professeur (bientôt)" disabled>${smIcon("prof")}</button>
    ${lookMenu()}<i class="smgap"></i>
    <button class="smico" id="smquit" type="button" title="Déconnexion">${smIcon("door")}</button></nav>`
    // la hauteur libre se répartit en espaces égaux : de part et d'autre de chaque trait, entre le chronomètre et
    // la pause, entre le mode sombre et la porte
    .replaceAll('<hr class="smsep">', '<i class="smgap"></i><hr class="smsep"><i class="smgap"></i>');
}

// étape passée revue : même écran que pendant la séance, sans animation, figé (voir freezePast)
function drawMain(s) {
  drawMain0(s);
  if (SE.past && !SE.basket) freezePast();
  else repMount();
}

// Mode IA (maquette, design seulement) : fenêtre « Réponse » entre l'exercice et l'évaluation. Le micro « enregistre »
// (rien n'est capté), puis une réponse factice s'écrit et sa piste (voix de synthèse) se dévoile. Rien n'est évalué ni
// envoyé : la séance continue avec les smileys de l'évaluation, comme en AE.
const REP_FAKE = "אני לומד עברית כל יום בבוקר עם המורה שלי.";
const repRtl = t => /[\u0590-\u05FF]/.test(t);
const ICON_MIC = svg(`<rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/>
  <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8.5 21h7"/>`);
const REC_LBL = ["Enregistrer ma réponse", "Arrêter l'enregistrement"];
const repKey = s => s.exercise ? s.exercise.id : s.vocab_q ? `v${s.vocab_q.id || s.vocab_q.fr}` : null;
const repTime = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
function repMount() {
  const ev = document.querySelector("#view .evalp"), s = SE.s;
  if (evalMode() !== "ia" || !ev || SE.basket || !s || !repKey(s) || ev.classList.contains("ia")) return;
  const done = SE.rep && SE.rep.key === repKey(s), rtl = repRtl(REP_FAKE);
  // mode IA : une seule fenêtre, rubrique Réponse puis rubrique Évaluation (sans smileys) ; le bouton « next » passe
  // à la suite sans note
  ev.classList.add("ia");
  const evt = ev.querySelector(".ptitle"); if (evt) evt.textContent = "Évaluation";  // rubrique des remarques du prof
  ev.classList.toggle("evshow", !!done);  // rubrique Évaluation : seulement une fois la réponse affichée
  $("vrow")?.remove();
  ev.insertAdjacentHTML("beforeend", `<div class="ianext" id="ianext"><button
    class="nextbtn" id="nextbtn" type="button" aria-label="Question suivante" disabled>${ICON_CHEVRON}</button><span
    class="lab">next</span></div>`);
  ev.insertAdjacentHTML("afterbegin", `<div class="ptitle">Réponse</div>
    <div class="rep${done ? " done" : ""}" id="rep"><p class="reptxt${rtl ? " he" : ""}" id="reptxt"
      dir="${rtl ? "rtl" : "ltr"}">${done ? esc(REP_FAKE) : ""}</p>
      <div class="repaud${done ? " in" : ""}" id="repaud"><div class="repbody"><button class="repplay"
        id="repplay" type="button" aria-label="Écouter la réponse" title="Écouter la réponse">${ICON_PLAY}</button>
        <div class="reptrack" id="reptrack"><i id="repfill"></i><b id="repknob"></b></div>
        <span class="reptime" id="reptime">${done ? `0:00 / ${repTime(REP_DUR)}` : ""}</span></div></div>
      <div class="repmic" id="repmic"><button class="recmic" id="recmic" type="button"
        aria-label="Enregistrer la réponse"
        title="Enregistrer la réponse">${ICON_MIC}</button><span class="reclbl" id="reclbl"
        aria-hidden="true">${REC_LBL[0]}</span></div>
    </div><hr class="repsep">`);
  // le même bouton enregistre (micro) puis arrête (carré rouge) ; la mention dessous suit
  $("recmic").onclick = () => $("rep").classList.contains("rec") ? repStop() : repRecord();
  $("repplay").onclick = repPlay;
  // écran redessiné (ampoule, programme, changement de mode…) après l'enregistrement : la réponse est remise en place
  // directement, et la suite (rubrique Évaluation, réponse plausible, « next ») aussi
  if (done) {
    repDock(true, false);
    if (SE.iaDone === repKey(s)) iaRestore(); else iaFinish();
  }
  repProgress(REP_AUDIO && REP_AUDIO.duration ? REP_AUDIO.currentTime / REP_AUDIO.duration : 0);
}
// après un enregistrement, le micro (réduit de moitié) quitte le centre et se range à gauche du bouton lecture de la
// piste (déplacement animé) ; il revient au centre pour un nouvel enregistrement
function repDock(on, anim = true) {
  const b = $("recmic"), box = $("rep");
  if (!b || !box) return;
  const r0 = b.getBoundingClientRect();
  if (on) $("repaud").prepend(b); else $("repmic").prepend(b);
  box.classList.toggle("docked", on);
  if (anim) repFly(b, r0);
}
// déplacement animé du micro, en ligne droite, de son ancienne place r0 à sa place actuelle
function repFly(b, r0) {
  const r1 = b.getBoundingClientRect();
  b.style.transition = "none";
  b.style.transform = `translate(${r0.left + r0.width / 2 - r1.left - r1.width / 2}px, ${
    r0.top + r0.height / 2 - r1.top - r1.height / 2}px) scale(${r0.width / r1.width})`;
  b.getBoundingClientRect();
  b.style.transition = "transform .55s cubic-bezier(.4, 0, .2, 1)"; b.style.transform = "";
  setTimeout(() => { b.style.transition = ""; }, 600);
}
function repRecord() {
  const box = $("rep");
  if (box.classList.contains("rec") || box.classList.contains("busy")) return;
  repDock(false, false);
  if (REP_AUDIO) { REP_AUDIO.pause(); REP_AUDIO.currentTime = 0; }
  clearInterval(SE.repTimer); clearTimeout(SE.repTimer2); SE.rep = null;
  box.classList.remove("done", "stopped"); box.style.height = "";
  box.closest(".evalp")?.classList.remove("evshow");
  $("reptxt").textContent = ""; $("reptxt").style.minHeight = ""; $("repaud").classList.remove("in");
  $("reptime").textContent = "";
  repProgress(0);
  box.classList.add("rec");
  $("reclbl").textContent = REC_LBL[1];
  const b = $("recmic"); b.setAttribute("aria-label", "Arrêter l'enregistrement"); b.title = "Arrêter l'enregistrement";
}
// arrêt : le carré rouge redevient le micro ; la fenêtre s'agrandit vers le bas pendant que le micro glisse jusqu'à sa
// place finale (sous la réponse et la piste, dont la place est réservée) ; puis la réponse s'écrit et la piste se
// dévoile
function repStop() {
  const box = $("rep"), mic = $("repmic"), txt = $("reptxt"), b = $("recmic");
  if (!box.classList.contains("rec")) return;
  box.classList.remove("rec"); box.classList.add("busy");
  SE.rep = {key: repKey(SE.s)};  // réponse enregistrée : un redessin l'affiche aussitôt en entier
  $("reclbl").textContent = REC_LBL[0];
  b.setAttribute("aria-label", "Enregistrer la réponse"); b.title = "Enregistrer la réponse";
  repLoad().catch(() => {});
  setTimeout(() => {
    const h0 = box.offsetHeight, m0 = b.getBoundingClientRect();
    txt.textContent = REP_FAKE;                 // mesure de la place finale de la réponse
    box.classList.add("stopped");
    repDock(true, false);                       // le micro va tout de suite à gauche du (futur) bouton lecture
    const th = txt.offsetHeight, h1 = box.offsetHeight;
    txt.style.minHeight = `${th}px`; txt.textContent = "";
    box.style.height = `${h0}px`;
    repFly(b, m0);
    box.classList.add("grow");
    box.style.height = `${h1}px`;
    setTimeout(() => {
      box.classList.remove("grow"); box.style.height = "";
      // le verbatim s'écrit pendant que la piste se dévoile ; la suite (rubrique Évaluation, « next ») attend les deux
      SE.repWait = 2;
      repShowAudio();
      const n = REP_FAKE.length; let k = 0;
      SE.repTimer = setInterval(() => {
        k += 1;
        if (!txt.isConnected) return clearInterval(SE.repTimer);
        if (k < n) { txt.innerHTML = esc(REP_FAKE.slice(0, k)) + '<span class="caret"></span><span class="ghost">'
          + esc(REP_FAKE.slice(k)) + "</span>"; return; }
        clearInterval(SE.repTimer);
        txt.textContent = REP_FAKE;
        SE.rep = {key: repKey(SE.s)};
        repPart();
      }, 45);
    }, 600);
  }, 300);
}
// dévoilement de la piste : balayage de gauche à droite du bloc bouton lecture + piste + durée
function repShowAudio() {
  const aud = $("repaud"); if (!aud) return;
  aud.classList.add("in");
  // l'encadré Réponse remonte en haut de l'écran : l'encadré Évaluation (remarques du prof) devient visible dessous
  const rp = aud.closest(".evalp");
  if (rp) scrollTo({top: rp.getBoundingClientRect().top + scrollY - 16, behavior: "smooth"});
  // la durée est écrite d'emblée (puis corrigée si la piste n'est pas encore chargée) : le balayage (CSS, 0,8 s)
  // dévoile bouton, piste et durée ensemble
  const setT = () => { const t = $("reptime"); if (t) t.textContent = `0:00 / ${repTime(REP_DUR)}`; };
  setT();
  if (!REP_DUR) {
    const iv = setInterval(() => { if (!$("reptime") || REP_DUR) { setT(); clearInterval(iv); } }, 100);
    setTimeout(() => clearInterval(iv), 15000);
  }
  SE.repTimer2 = setTimeout(() => { if (aud.isConnected) repPart(); }, 800);
}
// fin d'une des deux parties (verbatim, piste) ; les deux finies : la réponse est affichée
function repPart() {
  if (--SE.repWait > 0) return;
  $("rep")?.classList.remove("busy"); iaFinish();
}
// mode IA, enregistrement terminé : la réponse plausible s'écrit (comme après une évaluation), puis le bouton
// « next » apparaît et passe à la suite sans note (aucune métrique modifiée)
function iaFinish() {
  // réponse affichée (verbatim + piste) : le trait et la rubrique « Évaluation » apparaissent
  document.querySelector("#view .evalp.ia")?.classList.add("evshow");
  const s = SE.s, key = s && repKey(s);
  if (!key || SE.past || SE.iaDone === key) return;
  SE.iaDone = key;
  const body = s.exercise ? {exercise_id: s.exercise.id} : {question_id: s.vocab_q.id};
  const ans = s.exercise ? s.exercise.answer : {he: s.vocab_q.he, fr: s.vocab_q.fr, roots: s.vocab_q.roots};
  if (ans && $("answer")) return showAnswer({answer: ans}, body, "/skip");
  const b = $("nextbtn"); $("ianext").classList.add("in"); iaScroll(); b.disabled = false;
  b.onclick = () => { b.disabled = true; post("/skip", body); };
}
// séance : Entrée = « next » quand le bouton est affiché et actif (pas pendant une saisie, pas si le bouton a déjà
// le focus : Entrée le clique alors tout seul)
addEventListener("keydown", e => {
  if (e.key !== "Enter" || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || !S.onSeance) return;
  const b = $("nextbtn"), a = document.activeElement;
  if (!b || b.disabled || !b.offsetParent || a === b || a?.matches("input, textarea, select, [contenteditable]"))
    return;
  e.preventDefault(); b.click();
});
// après un redessin : remet la réponse plausible déjà affichée et rebranche « next » (attente de showAnswer, ou
// passage direct sans note) ; si showAnswer est encore en train d'écrire, il trouvera lui-même le nouveau bouton
function iaRestore() {
  const s = SE.s, b = $("nextbtn"), ia = $("ianext");
  if (!s || !b || !ia) return;
  if (SE.answerWait) {
    const ans = s.exercise ? s.exercise.answer : {he: s.vocab_q.he, fr: s.vocab_q.fr, roots: s.vocab_q.roots};
    const box = $("answer");
    if (box && ans) {
      box.classList.add("open", "on"); box.style.height = "auto";
      $("anshe").innerHTML = sentenceHtml(ans.he, [], null, ans.roots, "a"); $("ansfr")?.classList.add("sweep");
    }
    ia.classList.add("in"); b.disabled = false;
    b.onclick = () => { b.disabled = true; SE.answerWait(); };
  } else if (!SE.busy) {
    const body = s.exercise ? {exercise_id: s.exercise.id} : {question_id: s.vocab_q.id};
    ia.classList.add("in"); b.disabled = false;
    b.onclick = () => { b.disabled = true; post("/skip", body); };
  }
}
// la fenêtre a grandi (réponse plausible, « next ») : on descend juste assez pour la voir en entier, sans faire
// sortir le haut de la rubrique Réponse
function iaScroll() {
  const ev = document.querySelector("#view .evalp.ia"); if (!ev) return;
  const r = ev.getBoundingClientRect(), dy = Math.min(r.top - 16, r.bottom + 16 - innerHeight);
  if (dy > 0) scrollTo({top: scrollY + dy, behavior: "smooth"});
}
// piste factice : la phrase lue par la voix de synthèse ; barre de progression, curseur rond et durée
let REP_AUDIO = null, REP_DUR = 0;
async function repLoad() {
  if (REP_AUDIO) return;
  const r = await fetch(`/api/tts?text=${encodeURIComponent(REP_FAKE)}`,
    {headers: {Authorization: "Bearer " + S.token}});
  if (!r.ok) throw new Error("tts");
  const a = new Audio(URL.createObjectURL(await r.blob()));
  REP_AUDIO = a;
  a.onloadedmetadata = () => { REP_DUR = a.duration; repProgress(0); };
  a.onplay = () => { const p = $("repplay"); if (p) p.innerHTML = ICON_PAUSE; };
  a.onpause = a.onended = () => { const p = $("repplay"); if (p) p.innerHTML = ICON_PLAY;
    if (a.ended) { a.currentTime = 0; repProgress(0); } };
  a.ontimeupdate = () => repProgress(a.duration ? a.currentTime / a.duration : 0);
}
function repProgress(f) {
  const fill = $("repfill"), knob = $("repknob"), t = $("reptime");
  if (!fill) return;
  fill.style.width = `${f * 100}%`; knob.style.left = `${f * 100}%`;
  if (t && (f || !$("rep").classList.contains("busy")) && t.textContent)
    t.textContent = `${repTime(f * REP_DUR)} / ${repTime(REP_DUR)}`;
}
async function repPlay() {
  const b = $("repplay");
  if (REP_AUDIO && !REP_AUDIO.paused) { REP_AUDIO.pause(); return; }
  try { await repLoad(); } catch (err) { b.classList.add("fail"); setTimeout(() => b.classList.remove("fail"), 1200);
    return; }
  REP_AUDIO.play();
}
function drawMain0(s) {
  const e = s.exercise, r = remaining();
  const bar = sideMenu(s, r);
  const added = s.lessons_added.length ? `<section><h3>Leçons ajoutées en début de séance</h3>
    ${esc(s.lessons_added.join(", "))}</section>` : "";
  const general = `<section><h3>Exercices posés</h3><b>${s.n_done}</b></section>
    <section><h3>Réussites / échecs</h3><b><span class="ok">${nb(s.n_ok)}</span> / <span class="ko">${s.n_ko}</span></b>
    </section>${nextLesson(s)}<section><h3>Vocabulaire</h3>
    <b>${s.n_vocab_ok} réussie${s.n_vocab_ok > 1 ? "s" : ""} / ${s.n_vocab}</b>
    </section>
    <section><h3>Items de la séance</h3>${s.pool.insuffisant} <span class="bin insuffisant">insuffisants</span>
      ${s.pool.satisfaisant} <span class="bin satisfaisant">satisfaisants</span>${s.pool.termine ? ` · ${
      s.pool.termine} terminé${s.pool.termine > 1 ? "s" : ""}` : ""}</section>${added}`;
  const wire = () => {
    // arrêt prématuré : la séance se clôt directement
    // pause (la séance ne s'abandonne pas) : retour à l'accueil, qui propose de la reprendre
    $("stop").onclick = () => { location.hash = "#/"; };
    $("smtab").onclick = () => { SE.menu = !SE.menu;
      $("smenu").classList.toggle("open", SE.menu); };
    $("smquit").onclick = () => logout();
    $("smeval").onclick = () => { const ia = evalMode() !== "ia";
      localStorage.setItem("prof-eval", ia ? "ia" : ""); $("smeval").classList.toggle("ia", ia);
      $("smeval").setAttribute("aria-checked", ia);
      // l'écran en cours se redessine dans le nouveau mode (smileys en AE, fenêtre Réponse + Évaluation en IA)
      if (!SE.past && !SE.busy && SE.s) drawMain(SE.s); };
    $("smbasket").onclick = () => { if (SE.past) pastExit(false); basketToggle(SE.s); };
    $("smprev").onclick = () => pastBack();
    $("smnow").onclick = () => pastExit();
    wireLook();
  };
  if (SE.basket) return drawBasket(s, bar, wire);
  if (s.vocab_q) return drawVocabQ(s, bar, general, wire);
  if (s.intro_q) return drawIntro(s, bar, general, wire);
  if (s.reading_q) return drawReading(s, bar, general, wire);
  if (!e) {
    $("view").innerHTML = `<div class="col">${bar}${SE.info ? `<div class="panel info">${general}</div>` : ""}
      <div class="panel"><p>Plus rien à proposer : tes items n'ont plus d'exercice disponible et le vocabulaire de
      la séance est terminé (15 questions au plus).</p>
      <button class="btn" id="toend">Terminer la séance</button></div></div>`;
    wire(); $("toend").onclick = () => post("/close", {});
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
  // livre et ampoule : à la suite de la phrase (hébreu : après le haut-parleur ; français : après le dernier mot) ;
  // sans phrase, en bas de la fenêtre
  // (haut-parleur, livre et ampoule forment un bloc insécable : tous sur la même ligne)
  const inl = e.he || e.fr ? `<span class="exotools inl">${tools}</span>` : "";
  const enonce = e.he ? `<div class="sent" dir="rtl" lang="he"><span id="stxt">${stream ? "" : e.sub === "jdr"
    ? esc(e.he) : sentenceHtml(e.he, e.marks, below, e.roots)}</span><span class="sentend">${speaker(e.he, stream)}${inl
    }</span></div>`
    : e.fr ? `<div class="frs${fr
    ? " withhints" : ""}${streamFr ? " streaming" : ""}"><span id="stxt">${streamFr ? "" : fr ? fr.html
    : esc(e.fr)}</span>${inl}</div>` : "";
  // traduction assistée : une aide qui n'a pas pu être placée sous un mot français (pas de passage repéré, ou passage
  // qui chevauche celui d'une autre aide) n'est pas affichée
  const hint = fr ? "" : hints && !under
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
    e.constraints.map((c, k) => `<li style="--i:${k}"><span class="ctile${c.t ? ` t-${c.t}` : ""}">${
      mixed(ctrShort(c.c))}</span>${c.v
    ? `<span class="var"><span class="vt">${mixed(ctrHe(c.v))}</span></span>` : ""}</li>`).join("")}</ul>` : "";
  // expression guidée : consigne, contraintes, puis la question ; sinon consigne, phrase, aide, contraintes
  // livre et ampoule en bas de la fenêtre, dans l'angle opposé au début de la phrase (hébreu : à gauche ; français ou
  // sans phrase : à droite), sous un petit trait gris
  const foot = inl ? "" : `<div class="exofoot right"><div class="exotools">${tools}</div></div>`;
  const body = (e.sub === "jdr" ? question + ctr + enonce + hint : question + enonce + hint + ctr) + foot;
  // deux fenêtres : l'exercice (consigne, phrase, aides, livre et ampoule), puis l'évaluation (Réussite / Échec) ;
  // la fiche s'ouvre sous l'évaluation
  $("view").innerHTML = `<div class="col">${bar}${SE.info ? info : ""}<div class="panel exo${SE.hint ? ""
    : " hint-off"}${hintAnim ? " hintanim" : ""}${e.sub === "declinaison" ? " decl" : ""}">
      <div class="ptitle">Exercice</div>${body}</div>
    <div class="panel evalp"><div class="ptitle">Évaluation</div>
      ${VERDICT}${e.answer ? answerHtml(e.answer.he, e.answer.fr, e.sub === "trad" ? e.covered : null) : ""}</div>
    ${ficheBox()}${rootBox()}</div>`;
  if (SE.fiche) { wireFiche(false); if (SE.fiche.anim) revealFiche(); SE.fiche.anim = false; }
  if (fr && !streamFr) unclash(document.querySelector(".frs.withhints"));
  wire();
  // aide demandée (ampoule) pendant l'exercice : une réussite vaut 0,5 ; la fiche vidéo ne compte pas
  const hinted = SE.hintUsed === e.id;
  const verdict = async success => {
    if (SE.busy || $("yes").disabled) return;
    const note = success ? stampScore(hinted ? 0.5 : 1) : null;
    if (!success) fadeFaces(FADE_FAIL);
    if (e.answer) return showAnswer(e, {exercise_id: e.id, success, hinted});
    // sans réponse possible : on laisse la note s'écrire avant de passer à l'écran suivant
    $("yes").disabled = $("no").disabled = true;
    await (note || new Promise(r => setTimeout(r, FADE_FAIL)));
    await new Promise(r => setTimeout(r, success ? 600 : 200));
    return post("/answer", {exercise_id: e.id, success, hinted});
  };
  $("yes").onclick = () => verdict(true);
  $("no").onclick = () => verdict(false);
  // trait sous les boutons : de la largeur des deux boutons
  if (e.answer && $("no")) document.querySelector(".anssep").style.width =
    `${$("no").getBoundingClientRect().right - $("yes").getBoundingClientRect().left}px`;
  // ampoule : aussi après l'évaluation, pendant l'affichage de la réponse ; la fenêtre Évaluation (réponse, note,
  // bouton « next ») est alors gardée telle quelle et remise en place après le redessin de l'exercice
  if ($("hintbtn")) $("hintbtn").onclick = () => {
    const answering = $("answer")?.classList.contains("on");
    // évaluation en cours d'envoi (mode IA : pas de smileys, seul SE.busy compte)
    if (!answering && (SE.busy || $("yes")?.disabled)) return;
    SE.hint = !SE.hint; SE.hintAnim = SE.hint ? e.id : null;
    if (SE.hint && !answering) SE.hintUsed = e.id;  // après l'évaluation, la note est déjà donnée
    const ev = answering ? document.querySelector("#view .evalp") : null;
    drawMain(SE.s);
    if (ev) document.querySelector("#view .evalp").replaceWith(ev);
  };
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
    reserveHeight(el, e.sub === "jdr" ? esc(e.he) : sentenceHtml(e.he, e.marks, below, e.roots));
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
// fiche d'une racine (clic sur un mot suivi d'un astérisque) : mêmes dimensions et même ouverture que la fiche vidéo
// (dévoilement de haut en bas) ; titre : la racine (centrée, en gras), dessous le mot cliqué sous sa forme de base
// (gris, −33 %) ; le sens de la racine (texte justifié, racine en gras, même taille que la description de la règle
// d'une fiche pédagogique : 17 px), puis les mots exemples (comme dans hebrew-app, sans l'image)
function rootBox(anim = false) {
  const o = SE.root;
  if (!o) return "";
  const r = o.r;
  const k = r.sens.indexOf(r.r), sens = k < 0 ? esc(r.sens)
    : `${esc(r.sens.slice(0, k))}<b>${esc(r.r)}</b>${esc(r.sens.slice(k + r.r.length))}`;
  // sous la fiche pédagogique (mot surligné) : c'est elle qui porte l'identifiant (dévoilement)
  return `<div class="fichewrap" data-key="r:${esc(o.key)}"><div class="fichebox rootbox${anim ? " covered" : ""}"${
    SE.fiche ? "" : ' id="fichebox"'}>
    <button class="rclose" type="button" title="Fermer" aria-label="Fermer la fiche">×</button>
    <div class="rlemma"><b class="he" dir="rtl">${esc(r.l)}</b>${r.li ? ` <i>– ${mixed(r.li)}</i>` : ""}</div>
    ${r.tr ? `<div class="rtr">${esc(r.tr[0].toUpperCase() + r.tr.slice(1))}</div>` : ""}
    <div class="rtitle he" dir="rtl">${esc(r.r)}</div>
    <p class="rsens">${sens}</p><hr>
    <ul class="rwords">${r.words.map(w => `<li>${speaker(w.hebrew)}<div><div class="he" dir="rtl">${esc(w.hebrew)}</div>
      <div class="rfr">${esc(w.french)}</div></div></li>`).join("")}</ul></div>
    </div>`;
}
// plusieurs fiches ouvertes à la fois (le sommaire permet d'y naviguer) : chacune a une clé (data-key) ;
// f: fiche pédagogique de l'exercice, h: fiche d'une tuile ou d'un passage de texte, r: fiche racine
const noIds = h => h.replace(' id="fichebox"', "").replace(' id="ficheframe"', "");
const findFiche = key => [...document.querySelectorAll("#view .fichewrap[data-key]")]
  .find(w => w.dataset.key === key);
function removeFiche(key) {
  const w = findFiche(key);
  if (w) (w.closest(".homefiche, .homeroot") || w).remove();
  return !!w;
}
// nouvelle fiche : après l'ancre et les fiches déjà ouvertes à sa suite ; renvoie le premier élément ajouté
function addFiche(anchor, html) {
  let last = anchor;
  while (last.nextElementSibling && last.nextElementSibling.matches(".fichewrap, .homefiche, .homeroot"))
    last = last.nextElementSibling;
  last.insertAdjacentHTML("afterend", noIds(html));
  return last.nextElementSibling;
}
function closeRoot() {
  document.querySelector("#view .rootbox")?.closest(".fichewrap")?.remove();
  SE.root = null;
}
// pastilles repliées : au survol, le nom de l'item s'affiche dans une bulle au-dessus (rien sur une tuile dépliée)
document.addEventListener("mouseover", ev => {
  const d = ev.target.closest(".ptile.dot"), old = document.querySelector(".dottip");
  if (old && old.owner === d && d && !d.classList.contains("on")) return;  // même pastille : la bulle reste
  old?.remove();
  if (!d || d.classList.contains("on")) return;
  const r = d.getBoundingClientRect(), tip = document.createElement("div");
  tip.className = `dottip t-${[...d.classList].find(c => c.startsWith("t-")).slice(2)}`;
  tip.innerHTML = d.querySelector(".lbl").innerHTML; tip.owner = d;
  document.body.appendChild(tip);
  tip.style.left = `${r.left + r.width / 2 + scrollX - tip.offsetWidth / 2}px`;
  tip.style.top = `${r.top + scrollY - tip.offsetHeight - 8}px`;
});
document.addEventListener("click", ev => {
  if (ev.target.closest(".ptile.dot")) document.querySelector(".dottip")?.remove();
});
function closeFiches(keepPractice = false) {
  if (!keepPractice) { document.querySelector("#view .practice")?.remove();
    document.querySelectorAll("#view [data-practice].on").forEach(x => x.classList.remove("on")); }
  document.querySelector("#view .homefiche")?.remove();
  document.querySelector("#view .homeroot")?.remove();
  // tuile ou item de légende replié ; pas les passages surlignés d'un texte (« on » = surlignage visible)
  document.querySelectorAll("#view [data-home].on:not(mark)").forEach(x => x.classList.remove("on"));
  document.querySelectorAll("#view .fichewrap").forEach(x => x.remove());
  if (SE.fiche) { SE.fiche = null; document.querySelector("#view [data-fiche][data-inline]")?.classList.remove("on"); }
  SE.root = null;
}
document.addEventListener("click", ev => {
  if (ev.target.closest(".rclose")) {  // croix : seule cette fiche racine se referme
    const w = ev.target.closest(".fichewrap");
    if (SE.root && w && w.dataset.key === `r:${SE.root.key}`) SE.root = null;
    w && (w.closest(".homeroot") || w).remove();
    return;
  }
  const el = ev.target.closest("[data-r]");
  if (!el || !el.closest("#view") || ev.target.closest("mark[data-fiche]")) return;
  // question de vocabulaire : seule la réponse (le mot) a une astérisque
  const [src, k] = el.dataset.r.split(":"), v = SE.s && SE.s.vocab_q;
  const e = SE.s && (SE.s.exercise || (v && {answer: {roots: v.roots}}));
  // texte (lecture en séance ou ressources) : « p<phrase>:<mot> » ; exercice : « q » énoncé, « a » réponse
  // mise en pratique (items à réviser) : « x:<mot> », phrase affichée
  const r = src === "x" ? ((PR && PR.cur) || {roots: []}).roots[+k]
    : src[0] === "p" ? ((CUR_TEXT && CUR_TEXT.phrases[+src.slice(1)]) || {roots: []}).roots[+k]
    : e ? ((src === "a" ? (e.answer || {}).roots : e.roots) || [])[+k] : null;
  if (!r) return;
  // les autres fiches restent ouvertes ; second clic sur le même mot : sa fiche racine se referme
  if (removeFiche(`r:${el.dataset.r}`)) { if (SE.root && SE.root.key === el.dataset.r) SE.root = null; return; }
  const book = document.querySelector("#view [data-fiche][data-inline]");
  const anchor = document.querySelector(src === "x" ? "#view .practice" : src[0] === "p" ? "#view .fanchor"
    : "#view .evalp");
  if (el.querySelector("mark") && book && (src === "q" || src === "a")) {
    // mot surligné de l'exercice : la fiche pédagogique (comme le livre ouvert, si elle n'est pas déjà ouverte),
    // puis dessous la fiche racine
    const open = document.querySelector('#view .fichewrap[data-key^="f:"]');
    if (!open) { SE.fiche = {id: book.dataset.fiche, rang: book.dataset.rang, anim: true}; book.classList.add("on"); }
    SE.root = {key: el.dataset.r, r};
    const w = addFiche(anchor, (open ? "" : ficheBox()) + rootBox(!!open));
    if (!open) { wireFiche(false, w.querySelector("iframe")); SE.fiche.anim = false; }
    revealFiche(null, w);
    return;
  }
  SE.root = {key: el.dataset.r, r};
  revealFiche(null, addFiche(anchor, rootBox(true)));
});
// déclinaison : le passage surligné est la forme déclinée travaillée ; un clic ouvre (ou referme) la fiche
// pédagogique de l'item, comme le livre ouvert (un mot à racine ouvre en plus sa fiche racine, voir plus haut)
document.addEventListener("click", ev => {
  const m = ev.target.closest("#view .exo.decl .sent mark");
  if (!m || ev.target.closest("[data-r]")) return;
  document.querySelector("#view [data-fiche][data-inline]")?.click();
});
function ficheBox() {
  const f = SE.fiche;
  if (!f) return "";
  return `<div class="fichewrap" data-key="f:${esc(f.id)}|${esc(f.rang || "")}"><div class="fichebox${f.anim
    ? " covered" : ""}" id="fichebox"><iframe id="ficheframe" title="Fiche vidéo" scrolling="no"
    src="${ficheUrl(f.id, f.rang)}"></iframe></div></div>`;
}
// ouverture d'une fiche (livre ouvert, mot à racine ou introduction) : l'écran se place au début de la fiche, qui se
// dévoile de haut en bas ; then : appelé à la fin du dévoilement
async function revealFiche(then, w0) {
  // l'écran se place au début de la fiche (une fois la fiche chargée, pour que la page soit assez haute) ;
  // w0 : la fiche à dévoiler (sinon la première de la page)
  const fr = w0 ? w0.querySelector("iframe") : $("ficheframe");
  for (let i = 0; i < 30 && fr && fr.isConnected && !fr.offsetHeight; i++) await new Promise(r => setTimeout(r, 50));
  const w = w0 || document.querySelector(".fichewrap");
  if (!w || !w.isConnected) return;
  scrollTo({top: w.getBoundingClientRect().top + scrollY - 16, behavior: "smooth"});
  const box = w0 ? w0.querySelector(".fichebox") : $("fichebox");
  if (!box) return;
  box.classList.replace("covered", "uncover");
  if (then) setTimeout(then, 2400);
}
const FICHE_INLINE = `html, body { height: auto !important; overflow: visible !important; background: transparent;
    margin: 0; }
  .app { height: auto; display: block; } .main { display: block; }
  @media (prefers-color-scheme: light) { :root { --line: #dedede; } }  /* gris neutre : bordures et fond */
  /* rubriques : titre du gris des titres d'encadrés, bordure gauche violet désaturé, couleurs en violet */
  .sheet .part { --rc: #6b3fd4; --sk: #6b3fd4; --mould: #6b3fd4; --accent: #6b3fd4; --r-post: #6b3fd4;
    border-left-color: #7a6aa6 !important; }
  .sheet .part > h3, .sheet .part > summary { color: #a3a3a3 !important; }
.sheet .part:not(.r-sch) li > h4, .sheet .part:not(.r-sch) li > b, .bschema { color: #7a6aa6 !important; }
.sheet .part:not(.r-sch) { --rc: #7a6aa6; --sk: #7a6aa6; --mould: #7a6aa6; --accent: #7a6aa6; --r-post: #7a6aa6; }
.sheet .part .ref td:not(.who, .who-he) { --rc: #6b3fd4; --sk: #6b3fd4; --mould: #6b3fd4; --accent: #6b3fd4;
  --r-post: #6b3fd4; }
/* seuls violets désaturés : les puces (pas les petites puces grises des exemples) et la bordure gauche */
.sheet .part li:not(.cases .exs li, .mould .exs li, .puces .exs li, .ctr-v > li)::before {
  background-color: #7a6aa6 !important; }
  .read { overflow: visible; padding: 24px 28px 32px; background: #ededed; border: 1px solid var(--line);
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
const VIOLET = "#6b3fd4", SOFT = "#7a6aa6";  // violet de la page d'accueil, violet désaturé des fiches
// fiches : intitulés en gras après une puce (hors schéma) et « Schéma des binyanim » (en violet)
const SOFT_SEL = ".part:not(.r-sch) li > h4, .part:not(.r-sch) li > b, .bschema";
function wireFiche(anim, fr = $("ficheframe")) {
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
    // rubriques : titre gris, toute autre couleur (hors noir et gris) en violet désaturé, sauf la rubrique schéma
    // et les cases des tables de référence (violet normal) et les pastilles .sw (vraies couleurs)
    const chroma = c => { const m = c.match(/\d+(\.\d+)?/g); return !!m && (m[3] === undefined || +m[3] > 0)
      && Math.max(+m[0], +m[1], +m[2]) - Math.min(+m[0], +m[1], +m[2]) > 24; };
    d.querySelectorAll(".sheet .part *").forEach(x => {
      if (x.closest(".sw, .bgrid")) return;  // (pastilles et schéma des binyanim : couleurs d'origine)
      const cs = d.defaultView.getComputedStyle(x);
      // (intitulés après puce et tout texte en gras, hors titres, compris)
      // (cases des tables de référence, hors noms des colonnes et des lignes : violet vif)
      const col = x.closest(".r-sch") || x.closest(".ref table") && !x.closest("th, td.who, td.who-he") ? VIOLET : SOFT;
      const vio = x.closest(SOFT_SEL) || +cs.fontWeight >= 600 && !x.closest("h3, summary");
      if (vio || chroma(cs.color)) x.style.setProperty("color", col, "important");
      for (const side of ["Top", "Right", "Bottom", "Left"])
        if (parseFloat(cs[`border${side}Width`]) && chroma(cs[`border${side}Color`]))
          x.style.setProperty(`border-${side.toLowerCase()}-color`, col, "important");
    });
    const fit = () => { fr.style.height = d.documentElement.scrollHeight + "px"; tocLater(); };
    fit();
    new ResizeObserver(fit).observe(d.body);
    if (anim) fr.closest(".fichebox").classList.add("unveil");
  };
}

// Affichage de la phrase caractère par caractère (comme la réponse d'un chatbot), passage surligné compris
// Avant l'écriture en streaming : la phrase complète est posée un instant pour mesurer la fenêtre Exercice, dont la
// hauteur est alors fixée, puis vidée ; la fenêtre ne grandit donc pas pendant l'écriture.
// livre et ampoule : atterrissage (après « delay » secondes), une seule fois par exercice
function landTools(id, delay = 0) {
  SE.toolsShown = id;
  SE.toolsAt = Date.now() + delay * 1000;
  document.querySelectorAll(".exo .tools.later .icon").forEach((b, i) => {
    b.style.animationDelay = `${delay + i * 0.12}s`; b.classList.add("arrive"); });
}
// toutes les 10 s, livre et ampoule rejouent leur atterrissage : un rappel discret que de l'aide est disponible
function nudgeTools() {
  SE.toolsAt = Date.now();
  document.querySelectorAll(".exo .tools .icon").forEach((b, i) => {
    b.classList.remove("arrive", "nudge"); void b.offsetWidth;
    b.style.animationDelay = `${i * 0.12}s`; b.classList.add("nudge"); });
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
// Réponse possible : bloc (phrase + traduction) suivi d'un trait vertical ; le bouton « next » est posé derrière le
// bloc, qui le découvre en glissant vers la gauche
const ICON_CHEVRON = svg(`<path d="m9 6 6 6-6 6"/>`);
const ICON_BACK = svg(`<path d="M19 12H5M11 6l-6 6 6 6"/>`);
const ICON_NOW = svg(`<path d="M4 12h12M11 6l6 6-6 6M20 5v14"/>`);
// traduction libre : sous la traduction, les tuiles des items pédagogiques de la phrase (place réservée dès le départ,
// elles surgissent une à une en « pop », comme les contraintes, après la traduction)
const answerHtml = (he, fr, items) => `<div class="answer" id="answer"><hr class="anssep"><div class="ansblock"><div
  class="ans-he" dir="rtl" lang="he"><span id="anshe">${esc(he)}</span>${speaker(he, true)}</div><div class="ans-fr"
  id="ansfr">${esc(fr)}</div>${items && items.length
  ? `<div class="atiles" id="atiles">${ficheTiles(items, "dot")}</div>` : ""}</div></div>`;
async function showAnswer(e, body, path = "/answer") {
  if (SE.busy) return;
  SE.busy = true;
  if ($("yes")) $("yes").disabled = $("no").disabled = true;
  const box = $("answer"), he = $("anshe"), fr = $("ansfr");
  // la fenêtre Évaluation s'agrandit d'abord vers le bas (tirage), puis la réponse s'écrit
  const h = box.scrollHeight;
  box.classList.add("open"); box.style.height = `${h}px`;
  await new Promise(res => setTimeout(res, 450));
  he.innerHTML = `<span class="ghost">${esc(e.answer.he)}</span>`; box.classList.add("on");
  let next;
  const req = api(`/session/${SE.s.id}${path}`, body).then(r => { next = r; }, () => { next = null; });
  // en même temps : la réponse s'écrit (puis haut-parleur et traduction) et, à droite du smiley qui pleure, le trait
  // vertical se trace puis les smileys glissent à gauche et découvrent le bouton « next »
  const n = e.answer.he.length;
  const writing = new Promise(res => { let k = 0; const t = setInterval(() => { k += 1;
    // la phrase entière est posée (reste invisible) : centrée dès le départ, les lettres écrites ne bougent pas
    const rest = e.answer.he.slice(k);
    he.innerHTML = esc(e.answer.he.slice(0, k)) + (rest ? `<span class="ghost">${esc(rest)}</span>` : "");
    if (k >= n) {
      clearInterval(t); he.innerHTML = sentenceHtml(e.answer.he, [], null, e.answer.roots, "a", true); res(); } },
    Math.min(45, 2200 / n)); })
    .then(() => { box.style.height = `${box.scrollHeight}px`;  // astérisques ajoutés : la réponse peut prendre une
      popSpk(he.parentNode); fr.classList.add("sweep");        // ligne de plus, le haut-parleur reste visible
      const at = $("atiles");
      if (at) {
        at.querySelectorAll(".ptile").forEach((x, i) => x.style.setProperty("--i", i)); at.classList.add("go"); }
    });
  const row = $("vrow"), slide = $("vslide"), nx = $("vnext");
  if (row) {
    row.classList.add("line");
    await new Promise(res => setTimeout(res, 500));
    const shift = nx.offsetWidth + 46;
    nx.style.left = `${slide.offsetLeft + slide.offsetWidth - shift + 28}px`;
    slide.style.transform = `translateX(-${shift}px)`;
    row.classList.add("slid");
  } else { await writing; $("ianext")?.classList.add("in"); iaScroll(); }
  // l'écran reste sur la réponse jusqu'au clic sur « next »
  // (la flèche « question précédente » peut aussi lever cette attente : la séance passe alors à la question
  // suivante sans la dessiner, l'écran affichant la question revue)
  await new Promise(res => { const b = $("nextbtn"); b.disabled = false;
    SE.answerWait = res; b.onclick = () => { b.disabled = true; res(); }; });
  SE.answerWait = null;
  await writing;
  await req;
  SE.busy = false;
  const quiet = SE.quiet;
  SE.quiet = false;
  if (!next) return post(path, body);
  SE.s = next; SE.t0 = Date.now(); SE.rem0 = SE.s.remaining;
  SE.hint = hintDefault(); SE.reveal = false; SE.fiche = SE.root = null;
  if (!quiet) drawSeanceSlide();
}
// réussite (+1 ou +0,5) : le prof trace à la main un check mark noir par-dessus le smiley qui pleure, pendant que
// les deux smileys s'estompent (même durée). Il glisse avec les smileys et reste.
const CHECK_MS = 650;
const checkSvg = off => `<svg viewBox="0 0 130 64" width="130" height="64" role="img" aria-label="Réussi"><path
  class="check" d="M44 33 C47 36 52 41 57 47 C59 49 60 49 61 47 C68 33 78 20 92 9" pathLength="1"
  stroke-dasharray="1" stroke-dashoffset="${off}"/></svg>`;
function stampScore() {
  const box = $("vnote");
  if (!box) return Promise.resolve();
  const no = $("no"), still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  box.style.left = `${no.offsetLeft + no.offsetWidth / 2 - 65}px`;
  fadeFaces(CHECK_MS);
  // trait de feutre un peu irrégulier : petite descente, puis longue remontée légèrement courbe
  box.innerHTML = checkSvg(still ? 0 : 1);
  if (still) return Promise.resolve();
  const a = box.querySelector(".check").animate([{strokeDashoffset: 1}, {strokeDashoffset: 0}],
    {duration: CHECK_MS, easing: "cubic-bezier(.5, 0, .3, 1)", fill: "forwards"});
  return a.finished.catch(() => {});
}
// les deux smileys s'estompent (réussite : pendant le tracé du check mark ; échec : même durée)
const FADE_FAIL = 760;
function fadeFaces(dur) {
  const faces = [$("yes"), $("no")].filter(Boolean);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { faces.forEach(f => { f.style.opacity = 0; }); return; }
  for (const f of faces) f.animate([{opacity: getComputedStyle(f).opacity}, {opacity: 0}],
    {duration: dur, easing: "ease-in-out", fill: "forwards"});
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
// rangée d'évaluation : smileys + trait vertical (glissent ensemble à gauche) et, caché derrière, le bouton « next »
const VERDICT = `<div class="verdict vrow" id="vrow"><div class="vslide" id="vslide"><div class="vnote"
  id="vnote"></div>${SMILEYS}<div class="vline">
  </div></div><div class="vnext" id="vnext"><button class="nextbtn" id="nextbtn" type="button"
  aria-label="Question suivante" disabled>${ICON_CHEVRON}</button><span class="lab">next</span></div></div>`;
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
    el.innerHTML = (e.sub === "jdr" ? esc(e.he) : sentenceHtml(e.he, e.marks, SE.below, e.roots, "q", true))
      .replaceAll("<mark>", '<mark class="appear">');
    landTools(e.id, (e.marks || []).length ? HL : 0);
    popSpk(el.parentNode);
  }, Math.min(45, 2200 / n));
}

// Focus de traduction : la phrase française s'écrit caractère par caractère, puis les mots aidés se soulignent et
// leurs aides se déroulent dessous l'une après l'autre (option C : tracé puis déroulé), puis les icônes.
function streamFrench(el, e, fr) {
  clearInterval(SE.streamTimer);
  if (!el || !el.isConnected) return;
  const n = e.fr.length, box = el.closest(".frs");
  // phrase finale (aides placées) posée d'avance, invisible au-delà du curseur : les lignes ne bougent pas
  el.innerHTML = fr ? fr.html : esc(e.fr);
  if (fr) unclash(box);
  const tpl = el.cloneNode(true);
  el.innerHTML = "";
  let k = 0;
  SE.streamTimer = setInterval(() => {
    k += 1;
    if (!el.isConnected) return clearInterval(SE.streamTimer);
    if (k < n) { el.replaceChildren(...streamClone(tpl, k).childNodes); return; }
    clearInterval(SE.streamTimer);
    el.replaceChildren(...tpl.cloneNode(true).childNodes);
    const mks = [...el.querySelectorAll(".mk")];
    mks.forEach((m, i) => m.style.setProperty("--d", `${(0.2 + i * 0.18).toFixed(2)}s`));
    box.classList.add("on");
    const late = mks.length ? 0.2 + (mks.length - 1) * 0.18 + 0.75 : 0;  // fin du dernier déroulé
    const rest = box.parentNode.querySelector(".hint.wait");
    if (rest) setTimeout(() => rest.classList.add("shown"), late * 1000);
    landTools(e.id, late);
  }, Math.min(45, 2200 / n));
}

// prochaine leçon : elle s'ouvre quand plus aucun item sous 85 % n'attend et que ses items tiennent dans les places
// libres de la jauge
function nextLesson(s) {
  const n = s.next_lesson;
  if (!n || !n.lesson) return `<section><h3>Prochaine leçon</h3><span class="small muted">toutes ouvertes</span>
    </section>`;
  return `<section><h3>Prochaine leçon : ${esc(n.lesson)}</h3><b>${n.room} place${n.room > 1 ? "s" : ""}
    libre${n.room > 1 ? "s" : ""}</b> <span class="small muted">· ${n.waiting} item${n.waiting > 1 ? "s" : ""} sous
    85 % en attente</span></section>`;
}

// processus d'introduction : lecture (puis relecture) de la fiche vidéo du nouvel item, avant ses exercices
const INTRO_SAY = {
  debut: "On commence par quelque chose de nouveau.",
  progres: "Tu as bien progressé, on va essayer quelque chose de nouveau !",
  reprise: "On reprend l'introduction commencée la dernière fois.",
};
// À la première arrivée d'une étape : le message du prof s'écrit caractère par caractère ; 3 s après le
// dernier caractère (le temps de lire la consigne), la fiche se dévoile de haut en bas (2,4 s, comme une couverture
// qu'on retire) ; enfin le bouton « J'ai lu, continuer » apparaît.
function drawIntro(s, bar, general, wire) {
  const q = s.intro_q, key = `intro:${q.item}:${q.read}`, anim = SE.streamed !== key;
  const say = q.read === 2 ? "Relis une dernière fois la fiche pédagogique avant de créer ta propre phrase."
    : `${q.announce ? `${INTRO_SAY[q.announce]} ` : ""}Lis cette fiche, puis tu feras deux exercices dessus.`;
  const les = q.announce && q.lessons.length ? `<div class="small muted ilater">Leçon${q.lessons.length > 1 ? "s"
    : ""} ajoutée${q.lessons.length > 1 ? "s" : ""} : ${esc(q.lessons.join(", "))}</div>` : "";
  $("view").innerHTML = `<div class="col">${bar}${SE.info ? `<div class="panel info">${general}</div>` : ""}
    <div class="panel exo intro${anim ? " anim" : ""}" id="introp"><div class="ptitle">Introduction ·
      ${q.read === 2 ? "relecture" : "lecture"}</div><p class="say" id="say">${anim ? "" : esc(say)}</p>${les}</div>
    <div class="fichewrap"><div class="fichebox${anim ? " covered" : ""}" id="fichebox"><iframe id="ficheframe"
      title="Fiche vidéo" scrolling="no" src="${ficheUrl(q.item)}"></iframe></div>
    </div>
    <div class="verdict introgo${anim ? " ilater" : ""}" id="introgow">
      <button class="btn" id="introgo" type="button">J'ai lu, continuer</button></div></div>`;
  wire();
  wireFiche(false);
  $("introgo").onclick = () => { scrollTo(0, 0); post("/intro_next", {}); };
  if (!anim) return;
  SE.streamed = key;
  clearInterval(SE.streamTimer); clearTimeout(SE.introTimer);
  const el = $("say"), n = say.length;
  let k = 0;
  SE.streamTimer = setInterval(() => {
    k += 1;
    if (!el.isConnected) return clearInterval(SE.streamTimer);
    el.innerHTML = esc(say.slice(0, k)) + (k < n ? '<span class="caret"></span>' : "");
    if (k < n) return;
    clearInterval(SE.streamTimer);
    $("introp").classList.add("said");
    // la consigne reste seule 1,5 s, le temps de la lire, puis la fiche se dévoile
    SE.introTimer = setTimeout(() => { if ($("fichebox")) revealFiche(() => {
      const w = $("introgow"); if (w) w.classList.add("shown"); }); }, 1500);
  }, Math.min(35, 2200 / n));
}

// ---------- lecture d'un texte (séance et ressources) ----------
// Fenêtre « Texte » : le titre en gras au centre, bouton lecture (audio du texte) à sa droite, puis le texte, une
// phrase par ligne ; le tout défile dans son cadre (titre compris). À la fin : un trait gris, le drapeau français et
// le titre traduit ; le drapeau affiche la traduction dessous. Taille et largeur : réglages de la fenêtre Exercice
// (texte = 2/3 de la phrase d'exercice, titre = texte + 33 %). Passages surlignés : items à réviser (sous 85 %, hors
// veille), une couleur par type, un clic ouvre la fiche de l'item ; les mots dont la racine est référencée sont
// cliquables (fiche de la racine), sans astérisque.
let CUR_TEXT = null, TEXT_AUDIO = null;
const ICON_PLAY = svg(`<path d="M7 4v16l13-8z" fill="currentColor"/>`);
const ICON_PAUSE = svg(`<path d="M7 4h3v16H7zM14 4h3v16h-3z" fill="currentColor"/>`);
const ICON_STOP = svg(`<path d="M6 6h12v12H6z" fill="currentColor"/>`);
const FLAG_FR = `<svg viewBox="0 0 30 20" width="36" height="24" aria-hidden="true"><rect width="10" height="20"
  fill="#0055a4"/><rect x="10" width="10" height="20" fill="#fff"/><rect x="20" width="10" height="20"
  fill="#ef4135"/><rect width="30" height="20" fill="none" stroke="#c8c8c8"/></svg>`;
// Ressources : une couleur par item surligné (palette catégorielle validée, dans l'ordre d'apparition dans le texte)
const ITEM_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
function phraseHtml(ph, k, pre = false, col = null) {
  // une marque par caractère : conjugaison, puis déclinaison, puis concept quand des passages se chevauchent
  const P = {conjugaison: 0, declinaison: 1, concept: 2};
  const ms = [...ph.marks].sort((x, y) => P[x.t] - P[y.t]), rs = ph.roots || [];
  const pts = [...new Set([0, ph.he.length, ph.sh || 0, ...ms.flatMap(m => [m.s, m.e]),
    ...rs.flatMap(r => [r.s, r.e])])]
    .filter(x => x >= 0 && x <= ph.he.length).sort((a, b) => a - b);
  let h = "";
  for (let n = 0; n + 1 < pts.length; n++) {
    const x = pts[n], y = pts[n + 1];
    const m = ms.find(q => q.s <= x && x < q.e), wi = rs.findIndex(r => r.s <= x && x < r.e);
    let t = esc(ph.he.slice(x, y));
    if (x < (ph.sh || 0)) t = `<b class="tspk">${t}</b>`;  // dialogue : nom du protagoniste en gras
    if (wi >= 0) t = `<span class="rword" data-r="p${k}:${wi}">${t}</span>`;
    const c = col && m ? col[m.it] : "";
    const cs = c ? ` style="--tc:${c};--tbg:color-mix(in srgb, ${c} 18%, transparent)"` : "";
    if (m) t = `<mark class="tm ${col ? "ci" : `t-${m.t}`}${pre ? " pre" : ""}"${cs} data-g="${k}:${ms.indexOf(m)}"
      data-home data-fiche="${esc(m.it)}" title="${esc(item(m.it).titre
      || item(m.it).label)}">${t}</mark>`;
    h += t;
  }
  return h;
}
// wait : séance, avant le dévoilement (bouton lecture et fin du texte cachés, passages pas encore surlignés)
// seance : texte de l'exercice de lecture, sans légende (les tuiles de l'énoncé donnent déjà les items) ;
// la légende reste dans Ressources
// allow (Ressources) : seuls les items de ces bacs sont surlignés, une couleur par item, légende « Items à réviser » ;
// rappel : items « piqûre de rappel », surlignés seulement quand le bouton de la légende les déplie (open)
let TEXT_OPTS = null;
function textParts(t, wait, seance, allow, rappel, open, nofiche = false) {
  const its0 = ids => [...new Set(t.phrases.flatMap(ph => ph.marks.map(m => m.it)))].filter(id => ids.has(id));
  const its = allow ? its0(allow) : [...new Set(t.phrases.flatMap(ph => ph.marks.map(m => m.it)))];
  const ext = allow && rappel ? its0(rappel) : [];
  const shown = new Set([...its, ...(open ? ext : [])]);
  const phs = allow ? t.phrases.map(ph => ({...ph, marks: ph.marks.filter(m => shown.has(m.it))})) : t.phrases;
  // une couleur par item (Ressources, révision, séance) ; sinon une couleur par type
  const col = allow || seance
    ? Object.fromEntries([...its, ...ext].map((id, i) => [id, ITEM_COLORS[i % ITEM_COLORS.length]])) : null;
  const lab = id => `<span>${mixed((item(id).titre || item(id).label).split(" — ")[0])}</span>`;
  // item de la légende : un clic affiche sa fiche pédagogique sous le texte (Lectures ciblées comprises)
  const lg = id => `<button type="button" class="tlg${col ? "" : ` t-${item(id).type}`}" data-home
    title="${esc((item(id).titre || item(id).label).split(" — ")[0])}" data-fiche="${esc(id)}"><i${
    col ? ` style="background:${col[id]}"` : ""}></i>${lab(id)}</button>`;
  // légende dans l'encadré, sous le texte, entre deux traits (avant la traduction) ; les items se suivent sur
  // plusieurs lignes ; rubriques « Items à réviser », « Piqûre de rappel » (repliable) ; en séance, les items seuls
  const fold = ext.length ? `${its.length ? "<hr>" : ""}<button class="pfoldbtn" id="trappel" type="button"
    aria-expanded="${open}"><span>Piqûre de rappel</span>${ICON_CHEVRON}</button>${open
    ? `<hr>${ext.map(lg).join("")}` : ""}`
    : "";
  const legend = !(its.length || ext.length) ? "" : `<div class="tlegend" id="tlegend"><div
    class="tlin">${allow
    ? `${its.length ? `<div class="tlcap">Items à réviser</div>${its.map(lg).join("")}` : ""}${fold}`
    : its.map(lg).join("")}</div></div>`;
  const body = phs.map((ph, k) => `<p>${phraseHtml(ph, k, wait, col)}</p>`).join("");
  return {legend, body};
}
// bouton « Piqûre de rappel » de la légende : le texte et la légende sont redessinés sur place (lecture non coupée)
function wireRappel() {
  const b = $("trappel");
  if (!b || !TEXT_OPTS) return;
  b.onclick = () => {
    const o = TEXT_OPTS; o.open = !o.open;
    const p = textParts(CUR_TEXT, false, false, o.allow, o.rappel, o.open, o.nofiche);
    $("ttext").innerHTML = p.body; $("tlegend").outerHTML = p.legend;
    wireRappel();
  };
}
// tag : HTML affiché après « Texte » (Ressources, Lectures ciblées), ex. « גור · 07 » (voir textTag)
function textHtml(t, wait = false, seance = false, allow = null, rappel = null, openR = false, nofiche = false,
  tag = "") {
  CUR_TEXT = t;
  TEXT_OPTS = allow ? {allow, rappel, open: openR, nofiche} : null;
  const {legend, body} = textParts(t, wait, seance, allow, rappel, openR, nofiche);
  return `<div class="ptitle">Texte${tag ? ` · ${tag}` : ""}</div><div class="tbody" id="tbody">
    <div class="thead"><span></span><h3 class="ttitle he" id="ttitle" dir="rtl">${esc(t.title)}</h3><button
      class="tplay${wait ? " wait" : ""}" id="tplay" type="button" data-audio="${esc(t.audio)}" title="Écouter le texte"
      aria-label="Écouter le texte">${ICON_PLAY}</button></div>
    <div class="tplayer" id="tplayer"><div class="tpin"><div class="tprow"><button class="repplay" id="tpbtn"
      type="button" aria-label="Écouter le texte" title="Écouter le texte">${ICON_PLAY}</button>
      <div class="reptrack" id="tptrack"><i id="tpfill"></i><b id="tpknob"></b></div><span class="reptime"
      id="tptime"></span></div></div></div>
    <div class="ttext" id="ttext" dir="rtl" lang="he">${body}</div>
    <div class="tend${wait ? " later" : ""}" id="tend"><hr class="tbar">${
      legend ? `${legend}<hr class="tbar">` : ""}<div class="tflag"><button type="button" id="tflag"
      title="Afficher la traduction" aria-label="Afficher la traduction" aria-pressed="false">${FLAG_FR}
      </button>${t.title_fr ? `<b class="tfrtitle">${esc(t.title_fr)}</b>` : ""}</div>
      <div class="tfr" id="tfr" hidden>${t.phrases.map(ph => `<p>${ph.sf
        ? `<b class="tspk">${esc(ph.fr.slice(0, ph.sf))}</b>` : ""}${
        esc(ph.fr.slice(ph.sf || 0))}</p>`).join("")}</div></div>
    </div>`;
}
// après le titre hébreu d'un texte (barres latérales) : le titre français, en gris italique, coupé par « … » là où
// la ligne serait pleine (les pastilles gardent leur place au bout)
const tfr = x => x.title_fr ? `<span class="rfr"> - ${esc(x.title_fr)}</span>` : "";
// sous la liste des textes, à gauche du nombre de textes : ce que signifient les pastilles
const TDKEY = `<span class="tdkey"><i class="tdot tdany" aria-hidden="true"></i>item à réviser</span>`;
// après le titre d'un texte (barres latérales) : une pastille par item du texte présent dans `set`
// (couleur de son type), son nom au survol
function tdots(x, set) {
  const its = (x.items || []).filter(id => set.has(id) && item(id).type);
  return its.length ? `<span class="tdots">${its.map(id => `<i class="tdot t-${item(id).type}" title="${
    esc((item(id).titre || item(id).label).split(" — ")[0])}"></i>`).join("")}</span>` : "";
}
function wireText() {
  if (TEXT_AUDIO) { TEXT_AUDIO.pause(); TEXT_AUDIO = null; }
  // lecture : le lecteur (celui de la réponse du mode IA) s'ouvre sous le titre en poussant le texte vers le bas ;
  // pendant la lecture, le bouton du titre et celui du lecteur deviennent « stop » (arrêt sur place, reprise au
  // même endroit), puis redeviennent « lecture »
  const b = $("tplay"), pb = $("tpbtn"), pl = $("tplayer");
  if (!b || !pb) return;
  const icons = on => {
    for (const x of [b, pb]) {
      x.innerHTML = on ? ICON_STOP : ICON_PLAY; x.classList.toggle("on", on);
      x.title = on ? "Arrêter la lecture" : "Écouter le texte"; x.setAttribute("aria-label", x.title);
    }
  };
  const show = () => {
    const a = TEXT_AUDIO, f = a && a.duration ? a.currentTime / a.duration : 0;
    $("tpfill").style.width = $("tpknob").style.left = `${f * 100}%`;
    if (a && a.duration) $("tptime").textContent = `${repTime(a.currentTime)} / ${repTime(a.duration)}`;
  };
  const audio = () => {
    if (TEXT_AUDIO) return TEXT_AUDIO;
    const a = TEXT_AUDIO = new Audio(b.dataset.audio);
    a.onplay = () => icons(true);
    a.onpause = () => icons(false);
    a.onended = () => { a.currentTime = 0; show(); };
    a.ontimeupdate = a.onloadedmetadata = show;
    return a;
  };
  const toggle = () => { const a = audio(); if (a.paused) a.play().catch(() => {}); else a.pause(); };
  b.onclick = () => {
    if (!pl.classList.contains("open")) {
      pl.classList.add("open"); setTimeout(() => pl.classList.add("in"), 450);
    }
    toggle();
  };
  pb.onclick = toggle;
  $("tptrack").onclick = ev => {  // clic sur la piste : la lecture se place à cet endroit
    const a = audio(), r = ev.currentTarget.getBoundingClientRect();
    if (a.duration) { a.currentTime = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * a.duration; show(); }
  };
  const f = $("tflag");
  if (f) f.onclick = () => {
    const box = $("tfr"), show = box.hidden;
    box.hidden = !show; f.setAttribute("aria-pressed", show); f.classList.toggle("on", show);
    f.parentNode.classList.toggle("open", show);  // drapeau seul à gauche ; ouvert : drapeau + titre au milieu
    if (show) box.scrollIntoView({behavior: "smooth", block: "nearest"});
  };
}
// surlignage des passages, un par un du premier au dernier (le soulignement se trace de droite à gauche, puis le fond
// se colore, comme les aides de la traduction assistée) ; la page défile pour montrer chaque passage hors de l'écran,
// puis revient au début du texte
function highlightText(onEnd) {
  const tb = $("tbody"), groups = [];
  document.querySelectorAll("#ttext mark.tm.pre").forEach(m => {
    const g = groups.at(-1);
    if (g && g[0].dataset.g === m.dataset.g) g.push(m); else groups.push([m]);
  });
  const step = Math.max(100, Math.min(220, 3600 / (groups.length || 1)));  // 2,5 × plus rapide
  let i = 0, moved = false;
  const next = () => {
    if (!tb.isConnected) return;
    if (i >= groups.length) {
      SE.introTimer = setTimeout(() => {
        if (moved) tb.closest(".panel").scrollIntoView({behavior: "smooth", block: "start"});
        onEnd(); }, 500);
      return;
    }
    const g = groups[i++], r = g[0].getBoundingClientRect();
    const out = r.top < 20 || r.bottom > innerHeight - 20;  // passage hors de l'écran : la page défile d'abord
    if (out) { moved = true; scrollBy({top: r.top - innerHeight / 3, behavior: "smooth"}); }
    SE.introTimer = setTimeout(() => {
      g.forEach(m => m.classList.add("on"));
      SE.introTimer = setTimeout(next, step);
    }, out ? 400 : 0);
  };
  next();
}
// séance : le prof introduit la lecture (phrase écrite caractère par caractère), puis la fenêtre Texte se dévoile de
// haut en bas (comme une fiche) et les passages se surlignent un par un ; « J'ai lu, continuer » passe à la suite
// (la lecture n'est pas évaluée)
// tuiles sous la phrase du prof : l'item pour lequel le texte a été choisi, puis les items annexes (autres fiches
// dont des passages sont surlignés)
function readTiles(q, anim) {
  const fiche = id => item(id).fiche.id, f0 = fiche(q.item);
  const ann = [...new Set(q.phrases.flatMap(ph => ph.marks.map(m => m.it)))].filter(id => fiche(id) !== f0);
  const sec = (title, ids) => `<section><h3>${title}</h3><div class="ptiles">${ficheTiles(ids)}</div></section>`;
  return `<div class="rtiles${anim ? " ilater" : ""}" id="rtiles">${sec("Item ciblé", [q.item])}${ann.length
    ? sec(ann.length > 1 ? "Items annexes" : "Item annexe", ann) : ""}</div>`;
}
const READ_SAY = "On va maintenant faire un petit exercice de lecture.";
function drawReading(s, bar, general, wire) {
  const q = s.reading_q, key = `read:${q.id}`, anim = SE.streamed !== key;
  $("view").innerHTML = `<div class="col">${bar}${SE.info ? `<div class="panel info">${general}</div>` : ""}
    <div class="panel exo intro${anim ? " anim" : ""}" id="introp"><div class="ptitle">Lecture</div>
      <p class="say" id="say">${anim ? "" : esc(READ_SAY)}</p>${readTiles(q, anim)}</div>
    <div class="panel exo reading${anim ? " covered" : ""}" id="readp">${textHtml(q, anim, true)}</div>
    <div class="verdict introgo fanchor${anim ? " ilater" : ""}" id="introgow">
      <button class="btn" id="readgo" type="button">J'ai lu, continuer</button></div></div>`;
  wire();
  wireText();
  $("readgo").onclick = () => { if (TEXT_AUDIO) TEXT_AUDIO.pause(); scrollTo(0, 0);
    post("/read_done", {reading_id: q.id}); };
  if (!anim) return;
  SE.streamed = key;
  clearInterval(SE.streamTimer); clearTimeout(SE.introTimer);
  const el = $("say"), n = READ_SAY.length;
  let k = 0;
  SE.streamTimer = setInterval(() => {
    k += 1;
    if (!el.isConnected) return clearInterval(SE.streamTimer);
    el.innerHTML = esc(READ_SAY.slice(0, k)) + (k < n ? '<span class="caret"></span>' : "");
    if (k < n) return;
    clearInterval(SE.streamTimer);
    // les tuiles surgissent une à une (pop), puis la fenêtre Texte se dévoile
    const tiles = document.querySelectorAll("#rtiles .ptile");
    tiles.forEach((t, i) => t.style.setProperty("--i", i));
    $("rtiles")?.classList.add("shown");
    SE.introTimer = setTimeout(() => {
      const rp = $("readp");
      if (!rp) return;
      scrollTo({top: rp.getBoundingClientRect().top + scrollY - 16, behavior: "smooth"});
      rp.classList.replace("covered", "uncover");
      SE.introTimer = setTimeout(() => {
        $("tplay")?.classList.replace("wait", "pop");
        highlightText(() => {
          document.querySelectorAll("#readp .later").forEach(x => x.classList.add("shown"));
          $("introgow")?.classList.add("shown");
        });
      }, 2400);
    }, 300 + 350 * tiles.length + 200);
  }, Math.min(35, 2200 / n));
}

// question de vocabulaire, entrelacée avec les exercices (une tous les 3 exercices classiques) : même présentation
// (fenêtre Exercice, mot français écrit caractère par caractère ; fenêtre Évaluation avec les smileys, tampon +1,
// puis la réponse qui s'écrit dessous)
const DRAW_NAME = {recence: "récence", hasard: "hasard", difficulte: "difficulté"};
function drawVocabQ(s, bar, general, wire) {
  const q = {...s.vocab_q}, e = {id: `v${s.vocab_q.id}`, answer: {he: q.he, fr: q.fr, roots: q.roots}};
  q.fr = q.fr.charAt(0).toUpperCase() + q.fr.slice(1);  // le mot à traduire commence par une majuscule
  const info = `<div class="panel info">${general}<section><h3>Question de vocabulaire</h3><b>Tirage :
    ${DRAW_NAME[q.draw] || q.draw}</b> <span class="small muted">· leçon ${esc(q.lesson)}</span></section></div>`;
  $("view").innerHTML = `<div class="col">${bar}${SE.info ? info : ""}<div class="panel exo">
      <div class="ptitle">Exercice</div><div class="instr">${consigne("Traduis le mot suivant en hébreu :", null)}</div>
      <div class="frs vword"><span id="vw"></span></div></div>
    <div class="panel evalp"><div class="ptitle">Évaluation</div>${VERDICT}
      ${answerHtml(q.he, q.fr)}</div></div>`;
  wire();
  document.querySelector(".anssep").style.width =
    `${$("no").getBoundingClientRect().right - $("yes").getBoundingClientRect().left}px`;
  // le mot français s'écrit caractère par caractère (une seule fois par question)
  const vw = $("vw"), n = q.fr.length;
  clearInterval(SE.streamTimer);
  if (SE.streamed === e.id) vw.textContent = q.fr;
  else {
    SE.streamed = e.id;
    let k = 0;
    SE.streamTimer = setInterval(() => { k += 1; if (!vw.isConnected) return clearInterval(SE.streamTimer);
      vw.innerHTML = esc(q.fr.slice(0, k)) + (k < n ? '<span class="caret"></span>' : "");
      if (k >= n) clearInterval(SE.streamTimer); }, Math.min(45, 2200 / n));
  }
  const verdict = success => { if (SE.busy) return; if (success) stampScore(1); else fadeFaces(FADE_FAIL);
    showAnswer(e, {question_id: q.id, success}, "/vocab"); };
  $("yes").onclick = () => verdict(true);
  $("no").onclick = () => verdict(false);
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
      <p><a class="btn ghost" href="#/menu">Retour au menu</a></p></div>`;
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
// Tuiles (niveau, vocabulaire, trois bacs), diagramme en bâtons de R(maintenant) pour chaque item (ordre du cours,
// couleur = type d'item, palette validée daltonisme), puis le détail de l'item cliqué : M, S ou R(t), un point par
// séance où l'item a été pratiqué (valeur en fin de séance), courbe d'oubli de R entre les séances.
const TYPE_COLOR = {conjugaison: "#6b3fd4", declinaison: "#e8741c", concept: "#00a888", interrogatif: "#8a6d00"};
const TYPE_LEGEND = [["conjugaison", "Conjugaison"], ["declinaison", "Déclinaison"], ["concept", "Concept"],
  ["interrogatif", "Mots interrogatifs"]];
const BAC = {eprouver: "À éprouver", insuffisant: "Insuffisant", satisfaisant: "En cours", veille: "En veille",
  maitrise: "Maîtrise"};
const ZOOMS = [1, 2, 3, 4, 6];
const PV = {filter: "tous", zoom: 1, sel: null, metric: "r", pin: null, data: null};

// textes que le prof peut proposer (leçons ouvertes) : nombre de fois où chacun a été proposé en lecture, du plus
// souvent proposé au moins souvent (puis du plus récent au plus ancien)
function textsPanel() {
  const ts = [...PV.data.texts].reverse().sort((a, b) => b.n - a.n);
  if (!ts.length) return "";
  const max = Math.max(1, ...ts.map(x => x.n)), tot = ts.reduce((a, x) => a + x.n, 0);
  return `<div class="panel" style="margin-top:18px"><div class="toolbar bartop"><span></span><h2>Textes proposés en
    lecture</h2><span></span></div><p class="small muted" style="text-align:center;margin:0">${ts.length} texte${
    ts.length > 1 ? "s" : ""} disponible${ts.length > 1 ? "s" : ""} · ${tot} lecture${tot > 1 ? "s" : ""}
    proposée${tot > 1 ? "s" : ""}</p><div class="trows">${ts.map(x => `<div class="trow${x.n ? "" : " zero"}"><div
    class="tl"><span class="idx">${esc(x.lesson)}</span>${mixed(x.title)}</div><div class="tb"><div class="tf"
    style="width:${x.n / max * 88}%"></div><span class="tn">${x.n}</span></div></div>`).join("")}</div></div>`;
}
async function renderParcours() {
  const h = await api("/history");
  const evBy = {};
  h.evaluations.forEach(e => (evBy[e.item_id] = evBy[e.item_id] || []).push(e));
  const sess = Object.fromEntries(h.sessions.map((s, k) => [s.id, {...s, n: k + 1}]));
  PV.data = {st: h.state, evBy, sess, C: S.course.constants, texts: h.texts || [], tr: h.transitions || []};
  PV.trk = PV.data.tr.length;  // transitions : on part de l'état actuel
  if (PV.sel && !h.state.items.some(x => x.id === PV.sel)) PV.sel = null;
  drawParcours();
}

// récipient sobre, rempli au tiers, aux deux tiers ou en entier selon le bac
const jar = level => { const id = `jc${Math.round(level * 100)}`; return `<svg viewBox="0 0 36 44" width="36"
  height="44" aria-hidden="true"><clipPath id="${id}"><path d="M8 10h20v26a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4z"/></clipPath>
  <rect x="6" y="${40 - 30 * level}" width="24" height="${30 * level}" fill="#d6d6d6" clip-path="url(#${id})"/>
  <path d="M8 10h20v26a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4z" fill="none" stroke="#111" stroke-width="2"
    stroke-linejoin="round"/><path d="M5 6h26" stroke="#111" stroke-width="2" stroke-linecap="round"/></svg>`; };

function drawParcours() {
  const {st} = PV.data, v = st.vocab, scrollX = $("bars") ? $("bars").scrollLeft : 0, y = scrollY;
  const radio = (k, name) => `<label class="rad"><input type="radio" name="bac" value="${k}" ${PV.filter === k
    ? "checked" : ""}> ${name}</label>`;
  $("view").innerHTML = `<h1>Mon parcours</h1>
  <div class="ktiles">
    <div class="ktile"><div class="k">Niveau</div><div class="v">${st.last_lesson ? `Leçon ${esc(st.last_lesson)}`
      : "–"}</div><div class="small muted">dernière leçon ajoutée</div></div>
    <div class="ktile"><div class="k">Vocabulaire</div><div class="v">${v.score === null ? "–" : pct(v.score)}</div>
      <div class="small muted">${v.n ? `${nb(v.ok)} / ${v.n} réussies` : "pas encore de question"}</div></div>
    ${[["eprouver", 1 / 6], ["insuffisant", 1 / 3], ["satisfaisant", 2 / 3], ["veille", 5 / 6], ["maitrise", 1]]
      .map(([k, lv]) => `<div
      class="ktile bac">
      ${jar(lv)}<div><div class="k">${BAC[k]}</div><div class="v">${st.bins[k]}</div></div></div>`).join("")}
  </div>
  <div class="panel"><div class="toolbar bartop"><span></span><h2>Items pédagogiques</h2>
    <div class="zoom"><span class="small muted">Zoom</span><button type="button" id="zout" ${PV.zoom ===
      ZOOMS[0] ? "disabled" : ""}>−</button><span class="small">×${PV.zoom}</span><button type="button" id="zin"
      ${PV.zoom === ZOOMS[ZOOMS.length - 1] ? "disabled" : ""}>+</button></div></div>
    ${st.items.length ? `<div class="legend barlegend">${TYPE_LEGEND.map(([t, n]) => `<span><i
      style="background:${TYPE_COLOR[t]}"></i>${n}</span>`).join("")}</div>
    <div class="barchart"><svg class="yaxis" id="yaxis"></svg><div class="bars" id="bars"></div></div>`
      : `<p class="muted">Aucun item dans ton parcours pour l'instant : lance une séance.</p>`}
    <div class="rads centered" id="filt">${radio("tous", "Tous")}${Object.entries(BAC).map(([k, n]) => radio(k, n))
      .join("")}</div></div>
  <div id="detailp"></div><div class="panel trpanel" id="trp"></div>${textsPanel()}`;
  if (st.items.length) { drawBars(); $("bars").scrollLeft = scrollX; }
  drawTransitions();
  drawDetail();
  scrollTo(0, y);
  $("filt").onchange = e => { PV.filter = e.target.value; drawParcours(); };
  const zoomTo = d => { const k = ZOOMS.indexOf(PV.zoom) + d; if (ZOOMS[k]) { PV.zoom = ZOOMS[k]; drawParcours(); } };
  $("zin").onclick = () => zoomTo(1);
  $("zout").onclick = () => zoomTo(-1);
}

// Transitions entre bacs : un nœud par bac, une pastille par item (couleur de son bac). prev / next rejouent les
// changements de bac un par un (ajout, évaluation, oubli), dans l'ordre chronologique ; la pastille concernée glisse
// d'un nœud à l'autre en changeant de couleur.
const TR_NODES = [["insuffisant", "Insuffisant", "< 50 %", 170, 120],
  ["satisfaisant", "En cours de maîtrise", "50 – 85 %", 450, 95], ["maitrise", "Maîtrise", "≥ 85 %", 730, 120],
  ["veille", "En veille", "ex-maîtrise, 50 – 85 %", 620, 335],
  ["eprouver", "À éprouver", "ex-maîtrise, < 50 %", 280, 335]];
const TR_COLOR = {eprouver: "#c0267e", insuffisant: "#e8741c", satisfaisant: "#6b3fd4", maitrise: "#127a4a",
  veille: "#3b9be8"};
const TR_CAUSE = {ajout: "ajout au parcours", evaluation: "après une évaluation", oubli: "par l'oubli"};
const TR_R = 70;  // rayon d'un nœud
const trNode = Object.fromEntries(TR_NODES.map(n => [n[0], {x: n[3], y: n[4]}]));
function drawTransitions() {
  const box = $("trp"), tr = PV.data.tr;
  if (!box) return;
  if (!tr.length) { box.innerHTML = ""; return; }
  const ids = [...new Set(tr.map(x => x.item))];
  box.innerHTML = `<div class="toolbar bartop"><span></span><h2>Transitions entre bacs</h2><span></span></div>
    <svg class="trsvg" viewBox="0 0 900 450" role="img" aria-label="Graphe des bacs et des items">
      <defs><marker id="trhead" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7"
        orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#111"/></marker></defs>
      ${TR_NODES.map(([k, name, rng, x, y]) => `<circle class="trnode" cx="${x}" cy="${y}" r="${TR_R}"
        style="stroke:${TR_COLOR[k]}"/><text class="trname" x="${x}" y="${y + TR_R + 22}" text-anchor="middle">${
        esc(name)} · <tspan id="trn-${k}">0</tspan></text><text class="trrng" x="${x}" y="${y + TR_R + 40}"
        text-anchor="middle">${esc(rng)}</text>`).join("")}
      <path id="trarrow" class="trarrow" d="" marker-end="url(#trhead)"/>
      ${ids.map(id => `<circle class="trdot" data-it="${esc(id)}" r="5"><title>${esc(item(id).titre
        || item(id).label)}</title></circle>`).join("")}
    </svg>
    ${trTimeline(tr)}
    <div class="trctl"><button class="btn" id="trprev" type="button" aria-label="Transition précédente">‹
      prev</button><div class="trcap" id="trcap" aria-live="polite"></div><button class="btn" id="trnext"
      type="button" aria-label="Transition suivante">next ›</button></div>`;
  // clic sur la timeline : on saute à la transition la plus proche
  $("trline").onclick = ev => {
    const r = $("trline").getBoundingClientRect(), x = (ev.clientX - r.left) / r.width * TL_W;
    let best = 0;
    tr.forEach((t, i) => { if (Math.abs(trX(t.at) - x) < Math.abs(trX(tr[best].at) - x)) best = i; });
    PV.trk = best + 1; trStep(); };
  $("trprev").onclick = () => { if (PV.trk > 0) { PV.trk -= 1; trStep(); } };
  $("trnext").onclick = () => { if (PV.trk < tr.length) { PV.trk += 1; trStep(); } };
  trStep(true);
}
// timeline : une encoche par transition, à sa date (de la première à la dernière) ; l'encoche en cours est noire
const TL_W = 900, TL_PAD = 40;
let trX = () => 0;
function trTimeline(tr) {
  const t0 = tr[0].at, t1 = tr[tr.length - 1].at, span = Math.max(1, t1 - t0);
  trX = at => TL_PAD + (at - t0) / span * (TL_W - 2 * TL_PAD);
  return `<svg class="trline" id="trline" viewBox="0 0 ${TL_W} 52" role="img" aria-label="Timeline des transitions">
    <line x1="${TL_PAD}" x2="${TL_W - TL_PAD}" y1="20" y2="20" class="tlaxis"/>
    ${tr.map((t, i) => `<line class="tlnotch" data-i="${i}" x1="${trX(t.at)}" x2="${trX(t.at)}" y1="14" y2="26"
      style="stroke:${TR_COLOR[t.to]}"/>`).join("")}
    <path id="tlcur" class="tlcur" d=""/>
    <text x="${TL_PAD}" y="46" class="tldate">${fmtDay(t0)}</text>
    <text x="${TL_W - TL_PAD}" y="46" text-anchor="end" class="tldate">${fmtDay(t1)}</text></svg>`;
}
function trStep(first = false) {
  const tr = PV.data.tr, k = PV.trk, bins = {};
  for (let i = 0; i < k; i++) bins[tr[i].item] = tr[i].to;
  const inBin = {};
  Object.entries(bins).forEach(([id, b]) => (inBin[b] = inBin[b] || []).push(id));
  const pos = {};
  Object.entries(inBin).forEach(([b, xs]) => {
    // pastilles en tournesol dans le nœud (angle d'or), resserrées quand le bac est plein
    const sp = Math.min(9, (TR_R - 10) / Math.sqrt(xs.length)), c = trNode[b];
    xs.forEach((id, i) => { const a = i * 2.39996, d = sp * Math.sqrt(i + .5);
      pos[id] = [c.x + d * Math.cos(a), c.y + d * Math.sin(a)]; });
  });
  TR_NODES.forEach(([b]) => { $(`trn-${b}`).textContent = (inBin[b] || []).length; });
  const cur = k ? tr[k - 1] : null;
  document.querySelectorAll("#trp .trdot").forEach(el => {
    const id = el.dataset.it, b = bins[id];
    if (first) el.style.transition = "none";
    if (b) { const [x, y] = pos[id];
      el.style.transform = `translate(${x}px, ${y}px)`; el.style.fill = TR_COLOR[b]; el.style.opacity = 1; }
    else { const c = trNode.insuffisant;
      el.style.transform = `translate(${c.x}px, ${c.y}px)`; el.style.opacity = 0; }
    el.classList.toggle("on", !!cur && cur.item === id);
    if (first) { void el.getBoundingClientRect(); el.style.transition = ""; }
  });
  // flèche du bac de départ vers le bac d'arrivée (légèrement courbée), entre les bords des nœuds
  const ar = $("trarrow");
  if (cur && cur.from) {
    const a = trNode[cur.from], b = trNode[cur.to], dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
    const ux = dx / L, uy = dy / L, x1 = a.x + ux * (TR_R + 6), y1 = a.y + uy * (TR_R + 6);
    const x2 = b.x - ux * (TR_R + 8), y2 = b.y - uy * (TR_R + 8);
    const mx = (x1 + x2) / 2 - uy * 30, my = (y1 + y2) / 2 + ux * 30;
    ar.setAttribute("d", `M${x1},${y1}Q${mx},${my} ${x2},${y2}`);
  } else ar.setAttribute("d", "");
  const name = id => TR_NODES.find(n => n[0] === id)[1];
  // légende dans un seul bloc (centré verticalement dans la zone de hauteur fixe)
  $("trcap").innerHTML = `<span>${cur ? `<b>${k} / ${tr.length}</b> · ${fmtDate(cur.at)} · ${mixed(item(cur.item).titre
    || item(cur.item).label)}<br>${cur.from ? `${esc(name(cur.from))} → ` : ""}${esc(name(cur.to))}
    <span class="muted">(${TR_CAUSE[cur.cause] || cur.cause})</span>` : `<b>0 / ${tr.length}</b> · avant le premier
    ajout`}</span>`;
  $("trprev").disabled = k === 0; $("trnext").disabled = k === tr.length;
  // timeline : encoches jusqu'à la transition en cours pleines, les suivantes pâles ; triangle sous l'encoche en cours
  document.querySelectorAll("#trline .tlnotch").forEach(n => n.classList.toggle("past", +n.dataset.i < k));
  const tc = $("tlcur");
  if (cur) { const x = trX(cur.at); tc.setAttribute("d", `M${x},28l-6,9h12z`); } else tc.setAttribute("d", "");
}

const BH = 312, BT = 22, BB = 26;  // hauteur du diagramme, marge haute, marge basse (graduation des leçons)
const by = r => BT + (1 - r) * (BH - BT - BB);
function drawBars() {
  const {st} = PV.data, items = st.items, wrap = $("bars");
  // le zoom élargit le diagramme (×2 : deux fois la largeur visible, parcourue avec l'ascenseur horizontal)
  // groupes : items ajoutés ensemble (mêmes leçons ouvertes au même moment), numérotés à partir de 1 ; un écart et une
  // bande grisée alternée séparent les groupes
  const adds = [...new Set(items.map(x => x.added_at))].sort((a, b) => a - b);
  const grp = items.map(x => adds.indexOf(x.added_at) + 1), GAP = .8;
  // bâtons d'un même groupe accolés (simple interstice) ; leur largeur est plafonnée quand il y a peu d'items
  const avail = Math.max(wrap.clientWidth - 1, 200), units = items.length + GAP * (adds.length - 1);
  const slot = Math.min(avail * PV.zoom / units, 10 + 12 * PV.zoom), W = Math.max(avail, slot * units);
  const xs = [];
  items.forEach((x, k) => xs.push(k ? xs[k - 1] + slot + (grp[k] !== grp[k - 1] ? GAP * slot : 0) : 0));
  const bw = Math.max(1, slot - (slot > 4 ? 1.5 : slot > 2 ? 1 : 0));
  const rad = Math.min(4, bw / 2);
  const ticks = [0, .5, .85, 1];
  $("yaxis").setAttribute("viewBox", `0 0 46 ${BH}`);
  $("yaxis").innerHTML = `<text x="40" y="11" text-anchor="end" class="ylab">R(t)</text>` + ticks.map(t =>
    `<text x="40" y="${by(t) + 4}" text-anchor="end">${pct(t)}</text>`).join("");
  let g = [0, .25, .5, .75, 1].map(t => `<line x1="0" x2="${W}" y1="${by(t)}" y2="${by(t)}" stroke="#f0f0f0"/>`)
    .join("");
  for (let k = 0, j = 0; k < items.length; k = j) {
    while (j < items.length && grp[j] === grp[k]) j++;
    const a = xs[k] - (k ? GAP * slot / 2 : 0), b = xs[j - 1] + slot + (j < items.length ? GAP * slot / 2 : 0);
    if (grp[k] % 2 === 0) g += `<rect x="${a}" y="${BT}" width="${b - a}" height="${BH - BT - BB}" fill="#f6f6f6"/>`;
    if (b - a >= 16) g += `<text x="${(a + b) / 2}" y="${BT - 6}" text-anchor="middle">${grp[k]}</text>`;
  }
  // graduation : une étiquette par leçon où commence un nouvel item (si la place le permet)
  let prev = null, lastX = -99;
  items.forEach((x, k) => {
    const l = item(x.id).lesson, px = xs[k];
    if (l !== prev && px - lastX >= 36) {
      g += `<line x1="${px}" x2="${px}" y1="${BH - BB}" y2="${BH - BB + 4}" stroke="#bbb"/><text x="${px + 1}"
        y="${BH - 8}">${esc(l)}</text>`;
      lastX = px;
    }
    prev = l;
  });
  items.forEach((x, k) => {
    const it = item(x.id), x0 = xs[k] + (slot - bw) / 2, h = Math.max(2, x.r * (BH - BT - BB));
    const off = PV.filter !== "tous" && x.bin !== PV.filter, top = BH - BB - h;
    const col = off ? "#e4e4e4" : TYPE_COLOR[it.type] || "#888", r = Math.min(rad, h);
    const d = `M${x0},${BH - BB}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + bw - r}Q${x0 + bw},${top} ${x0 + bw},${
      top + r}V${BH - BB}Z`;
    const tipHtml = `<b>${mixed(it.titre || it.label)}</b><br>Index ${esc(it.index)} · leçon ${esc(it.lesson)}
      · groupe ${grp[k]}<br>
      Dans ton parcours depuis le ${fmtDate(x.added_at)}<br>R(t) = ${pct(x.r)} · M = ${pct(x.m)} · S = ${nb(x.s)} j
      <br>${BAC[x.bin]} · ${x.n_eval} évaluation${x.n_eval > 1 ? "s" : ""}${x.last_at ? ` · dernière le ${
      fmtDate(x.last_at)}` : ""}`;
    g += `<path d="${d}" fill="${col}"${PV.sel === x.id ? ` stroke="#111" stroke-width="1.5"` : ""}/>`;
    g += `<rect x="${xs[k]}" y="0" width="${slot}" height="${BH - BB}" fill="transparent" data-item="${esc(x.id)}"
      data-tip="${esc(tipHtml)}" style="cursor:pointer"/>`;
  });
  [[.5, "#9a9a9a"], [.85, "#9a9a9a"]].forEach(([t, c]) => {
    g += `<line x1="0" x2="${W}" y1="${by(t)}" y2="${by(t)}" stroke="${c}" stroke-dasharray="4 4"/>`; });
  g += `<line x1="0" x2="${W}" y1="${BH - BB}" y2="${BH - BB}" stroke="#bbb"/>`;
  wrap.innerHTML = `<svg width="${W}" height="${BH}" viewBox="0 0 ${W} ${BH}" role="img"
    aria-label="R(t) de chaque item, dans l'ordre du cours">${g}</svg>`;
  wrap.onclick = e => { const b = e.target.closest("[data-item]"); if (!b) return;
    PV.sel = PV.sel === b.dataset.item ? null : b.dataset.item; PV.pin = null; drawParcours();
    if (PV.sel) $("detailp").scrollIntoView({behavior: "smooth", block: "nearest"}); };
}

// séances où l'item a été pratiqué : réussites (une réussite avec aide compte 0,5), échecs, valeurs en fin de séance
function itemSessions(id) {
  const out = [];
  for (const e of PV.data.evBy[id] || []) {
    let s = out[out.length - 1];
    if (!s || s.sid !== e.session_id) out.push(s = {sid: e.session_id, ok: 0, ko: 0, n: 0, nt: 0});
    s.ok += e.success; s.ko += e.success ? 0 : 1; s.n += 1; s.nt += e.target ? 1 : 0;
    s.at = e.at; s.m = e.m; s.s = e.s;
  }
  return out;
}

// bulle fixée sur un point (fx, fy : position relative dans le graphique) : placée pour rester dans le cadre
function pinHtml(fx, fy, html) {
  const tx = fx < .2 ? "0%" : fx > .8 ? "-100%" : "-50%", ty = fy < .4 ? "14px" : "calc(-100% - 14px)";
  return `<div class="pin" style="left:${fx * 100}%;top:${fy * 100}%;transform:translate(${tx}, ${ty})">${html}</div>`;
}
function drawDetail() {
  const box = $("detailp");
  if (!PV.sel) { box.innerHTML = ""; return; }
  const {st, sess, C} = PV.data, x = st.items.find(i => i.id === PV.sel), it = item(PV.sel);
  const color = TYPE_COLOR[it.type] || "#555", ss = itemSessions(PV.sel), now = st.now, M = PV.metric;
  const opt = (k, n) => `<label class="rad"><input type="radio" name="metric" value="${k}" ${M === k ? "checked"
    : ""}> ${n}</label>`;
  const W = 1000, H = 320, L = 54, R = 20, T = 14, B = 28;
  const t0 = Math.min(x.added_at, ...ss.map(s => s.at)), t1 = Math.max(now, t0 + DAY);
  const val = s => M === "s" ? s.s : s.m;  // R en fin de séance = M (l'item vient d'être évalué)
  const ymax = M === "s" ? Math.max(10, ...ss.map(s => s.s), C.S_INITIAL) * 1.1 : 1;
  const X = t => L + (t - t0) / (t1 - t0) * (W - L - R), Y = v => T + (1 - v / ymax) * (H - T - B);
  // courbe : M et S changent à chaque séance (marches) ; R décroît entre les séances
  const pts = [[t0, M === "s" ? C.S_INITIAL : 0]];
  let cur = pts[0][1];
  ss.forEach((s, k) => {
    if (M === "r" && k) {
      const p = ss[k - 1];
      for (let j = 1; j <= 40; j++) { const t = p.at + (s.at - p.at) * j / 40;
        pts.push([t, p.m * Math.pow(C.RHO, (t - p.at) / DAY / p.s)]); }
    } else pts.push([s.at, cur]);
    pts.push([s.at, val(s)]); cur = val(s);
  });
  const last = ss[ss.length - 1];
  if (M === "r" && last) for (let j = 1; j <= 40; j++) { const t = last.at + (t1 - last.at) * j / 40;
    pts.push([t, last.m * Math.pow(C.RHO, (t - last.at) / DAY / last.s)]); }
  else pts.push([t1, cur]);
  const yt = M === "s" ? niceTicks(ymax) : [0, .25, .5, .75, 1];
  let g = yt.map(v => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#f0f0f0"/><text x="${L - 6}"
    y="${Y(v) + 4}" text-anchor="end">${M === "s" ? `${v} j` : pct(v)}</text>`).join("");
  if (M === "r") [[C.SEUIL_SATISFAISANT, "50 %"], [C.SEUIL_MAITRISE, "85 %"]].forEach(([v, t]) => {
    g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#9a9a9a" stroke-dasharray="4 4"/>
      <text x="${L + 6}" y="${Y(v) - 4}" fill="#6b6b6b">${t}</text>`; });
  let prevDay = "";
  for (let k = 0; k <= 5; k++) { const t = t0 + (t1 - t0) * k / 5, d = fmtDay(t);
    if (d !== prevDay) g += `<text x="${X(t)}" y="${H - 8}" text-anchor="middle">${d}</text>`;
    prevDay = d; }
  g += `<line x1="${X(now)}" x2="${X(now)}" y1="${T}" y2="${H - B}" stroke="#bbb"/><text x="${X(now) - 4}"
    y="${T + 10}" text-anchor="end" fill="#6b6b6b">aujourd'hui</text>`;
  g += `<line x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}" stroke="#bbb"/>`;
  g += `<path d="${pts.map((p, k) => `${k ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join("")}"
    fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`;
  const tipOf = s => { const se = sess[s.sid] || {}; return `<b>Séance ${se.n || ""}</b> · ${fmtDate(se.started_at
    || s.at)}<br>Réussites : ${nb(s.ok)} · échecs : ${s.ko}<br>Taux de réussite : ${pct(s.ok / s.n)} sur ${s.n}
    exercice${s.n > 1 ? "s" : ""}<br>${s.nt} ciblé${s.nt > 1 ? "s" : ""} · ${s.n - s.nt} en annexe (création)<br>
    En fin de séance : M = ${pct(s.m)} · S = ${nb(s.s)} j`; };
  ss.forEach((s, k) => { const cx = X(s.at), cy = Y(val(s));
    g += `<circle cx="${cx}" cy="${cy}" r="5" fill="${PV.pin === k ? color : "#fff"}" stroke="${color}"
      stroke-width="2"/><circle cx="${cx}" cy="${cy}" r="12" fill="transparent" data-pin="${k}"
      data-tip="${esc(tipOf(s))}" style="cursor:pointer"/>`; });
  box.innerHTML = `<div class="panel detail"><div class="toolbar bartop"><span></span><div class="dtitle"><h2>${
      mixed(it.titre || it.label)}</h2><div class="small muted">${esc(it.index)} · ${TYPE_NAME[it.type] || ""}</div>
    </div><button class="link" id="dclose" type="button" aria-label="Fermer">✕</button></div>
    ${ss.length ? "" : `<p class="small muted">Cet item n'a pas encore été pratiqué.</p>`}
    <div class="chart dchart" id="dchart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${M === "s"
      ? "Stabilité" : M === "m" ? "Maîtrise" : "Maîtrise effective"} de l'item, séance par séance">${g}</svg>
      ${PV.pin !== null && ss[PV.pin] ? pinHtml(X(ss[PV.pin].at) / W, Y(val(ss[PV.pin])) / H, tipOf(ss[PV.pin]))
        : ""}</div>
    <div class="rads centered" id="metric">${opt("m", "Maîtrise M")}${opt("s", "Stabilité S (jours)")}${
      opt("r", "Maîtrise effective R(t)")}</div></div>`;
  $("metric").onchange = e => { PV.metric = e.target.value; PV.pin = null; drawDetail(); };
  $("dclose").onclick = () => { PV.sel = null; PV.pin = null; drawParcours(); };
  $("dchart").onclick = e => { const p = e.target.closest("[data-pin]");
    PV.pin = p && PV.pin !== +p.dataset.pin ? +p.dataset.pin : null; drawDetail(); };
}
addEventListener("resize", () => { if (location.hash.startsWith("#/parcours") && PV.data && $("bars")) drawBars(); });

function niceTicks(max) {
  const step = [1, 2, 5, 10, 20, 50, 100].find(s => max / s <= 5) || 100;
  const out = [];
  for (let v = 0; v <= max; v += step) out.push(v);
  return out;
}

// arrivée sur Ressources / Lectures ciblées : seule la languette est visible ; elle s'ouvre (la barre pousse la page à
// droite), la fiche se dévoile de haut en bas comme en séance (son bord droit sort de l'écran), puis elle se referme.
// Un clic sur la languette pendant l'animation l'interrompt (la fiche s'affiche d'un coup).
function railIntro(box, list = null) {
  const m = $("rmenu"), T = [], live = () => m && m.isConnected && box.isConnected;
  if (!m || !box) return;
  const wait = (ms, f = () => {}) => new Promise(r => T.push(setTimeout(() => { if (live()) f(); r(); }, ms)));
  // la liste animée (textes) : tout est caché d'emblée (animations en attente), avant même l'ouverture
  const shown = list ? list.prepare(m, [...m.querySelectorAll(".rtoggle")]) : null;
  // clic sur la languette pendant l'animation : tout se termine d'un coup (sauf le dépliage de la barre lui-même) ;
  // l'écoute s'arrête à la fin de l'animation, pour que les clics suivants déplient la barre normalement
  const skip = () => {
    T.forEach(clearTimeout); box.classList.remove("covered", "uncover");
    m.getAnimations({subtree: true}).filter(a => !(a instanceof CSSTransition)).forEach(a => a.finish()); };
  $("rtab").addEventListener("click", skip, {once: true});
  (async () => {
    await wait(350, () => { RV.menu = true; m.classList.add("open"); });
    if (list) await list.run(m, wait, shown, true);
    const fr = box.querySelector("iframe");  // fiche pédagogique : attendre qu'elle ait sa hauteur
    for (let i = 0; i < 40 && fr && live() && !fr.offsetHeight; i++) await wait(50);
    await wait(list ? 0 : 500, () => box.classList.replace("covered", "uncover"));
    await wait(2400 + 400, () => {
      RV.menu = false; localStorage.setItem("prof-rmenu", "0"); m.classList.remove("open"); });
    $("rtab")?.removeEventListener("click", skip);
  })();
}
// déplieurs « + » de la liste de Ressources (milestones repliés, « Plus anciennes ») : tous de la largeur du plus
// large, contenu calé à gauche (les « + » alignés les uns sous les autres), ce bloc centré dans la barre
function chapAlign() {
  const cs = [...document.querySelectorAll("#rlist .rchap")];
  cs.forEach(c => { c.style.width = "max-content"; });
  const w = Math.max(0, ...cs.map(c => c.offsetWidth));
  cs.forEach(c => { c.style.width = `${w}px`; });
}
// animation de la liste de Ressources (textes ou fiches), à l'arrivée (barre qui s'ouvre presque vide, « ← Accueil »
// seul) ou en passant de Fiches à Textes et réciproquement : dans l'ordre de la liste, chaque titre (milestone, bac)
// fait un pop et chaque ligne arrive (puce en pop, puis numéro et titre), la liste suivant les lignes si elle déborde ;
// le nombre apparaît ; la liste remonte, les interrupteurs font un pop ; la ligne choisie passe en surbrillance
// (balayage de gauche à droite)
const LIST_INTRO = {
  prepare(m, toggles) {
    const hold = el => el && el.animate([{opacity: 0}, {opacity: 0}], {duration: 1e6});
    const items = [...m.querySelectorAll("#rlist > *")], on = m.querySelector("#rlist .rit.on");
    // interrupteurs : leurs éléments (mentions, rail), l'interrupteur lui-même ne s'affichant pas (grille du haut)
    toggles = toggles.map(t => [...t.children]);
    const els = [...toggles.flat(), ...items.flatMap(x => x.matches(".rit, .rchap") ? [...x.children] : [x])];
    const holds = els.map(hold).filter(Boolean);
    // surbrillance retenue : ligne sans fond, texte des autres lignes (couleurs de la barre, voir --rm-*)
    const ink = getComputedStyle(m).getPropertyValue("--rm-ink").trim() || "#e8e8e8";
    const hl = on && on.animate([{backgroundColor: "transparent", color: ink},
      {backgroundColor: "transparent", color: ink}], {duration: 1e6});
    return {items, on, holds, hl, toggles};
  },
  async run(m, wait, {items, on, holds, hl, toggles}, opening) {
    const free = el => holds.filter(a => a.effect.target === el).forEach(a => a.cancel());
    const A = (el, kf, o) => { free(el); return el.animate(kf, {fill: "backwards", easing: "ease-out", ...o}); };
    const pop = (el, d) => el && A(el, [{opacity: 0, transform: "scale(.6)"},
      {opacity: 1, transform: "scale(1.08)", offset: .6}, {opacity: 1, transform: "none"}], {duration: d});
    const list = $("rlist");
    const follow = el => {  // la liste suit ce qui apparaît
      const bottom = el.offsetTop + el.offsetHeight + 8;
      if (bottom > list.scrollTop + list.clientHeight) list.scrollTo({top: bottom - list.clientHeight});
    };
    if (opening) await wait(450);  // barre ouverte
    for (const x of items) {
      follow(x);
      if (x.matches(".rit, .rchap")) {
        // puce (ou « + » d'un milestone replié) en pop, puis numéro et titre glissent depuis la gauche
        const [first, ...rest] = x.children;
        if (first) A(first, [{opacity: 0, transform: "scale(0)"}, {opacity: 1, transform: "scale(1.8)", offset: .6},
          {opacity: 1, transform: "none"}], {duration: 200});
        rest.forEach(c => A(c, [{opacity: 0, transform: "translateX(-8px)"}, {opacity: 1, transform: "none"}],
          {delay: 110, duration: 240, easing: "cubic-bezier(.2,.7,.2,1)"}));
        await wait(45);
      } else if (x.matches(".rcount")) {
        await wait(300);
        A(x, [{opacity: 0}, {opacity: 1}], {duration: 300});
        await wait(400);
      } else { pop(x, 320); await wait(260); }  // titre de milestone ou de bac
    }
    // fiches : un « train » remonte la liste du bas vers le haut ; chaque puce qu'il touche s'allume 0,3 s dans la
    // couleur de son type, et la liste remonte avec lui jusqu'à la fiche la plus récente
    const typed = items.filter(x => x.matches(".rit.rtype"));
    if (typed.length) {
      const C = {conjugaison: "--c-conj", declinaison: "--c-decl", concept: "--c-concept", interrogatif: "--c-interr",
        vocabulaire: "--c-vocab"}, LIT = 300, STEP = 30, up = [...typed].reverse();
      up.forEach((x, i) => {
        const k = (x.className.match(/\bt-(\w+)/) || [])[1], c = getComputedStyle(x).getPropertyValue(C[k]).trim();
        if (c) x.querySelector(".rdot").animate([{backgroundColor: c}, {backgroundColor: c}],
          {delay: i * STEP, duration: LIT});
      });
      const t0 = performance.now(), from = list.scrollTop;
      const ride = now => {  // la liste suit la tête du train (en remontant seulement)
        if (!list.isConnected) return;
        const i = Math.min(up.length - 1, Math.max(0, Math.floor((now - t0) / STEP))), head = up[i];
        const want = Math.min(from, Math.max(0, head.offsetTop - list.offsetTop - 8));
        if (want < list.scrollTop) list.scrollTop = want;
        if (i < up.length - 1) requestAnimationFrame(ride); else list.scrollTo({top: 0, behavior: "smooth"});
      };
      if (from > 0) requestAnimationFrame(ride);
      await wait((up.length - 1) * STEP + LIT);
    } else if (list.scrollTop > 0) { list.scrollTo({top: 0, behavior: "smooth"}); await wait(550); }
    for (const t of toggles) { t.forEach(c => pop(c, 320)); await wait(120); }
    if (toggles.length) await wait(300);
    if (on) {  // balayage : le fond de la sélection gagne la ligne de gauche à droite, le texte change de couleur
      if (hl) hl.cancel();
      const v = k => getComputedStyle(m).getPropertyValue(k).trim();
      const ink = v("--rm-ink") || "#e8e8e8", bg = `linear-gradient(${v("--rm-on-bg") || "#fff"}, ${
        v("--rm-on-bg") || "#fff"})`, ink2 = v("--rm-on-ink") || "#111";
      on.animate([{backgroundColor: "transparent", backgroundImage: bg,
        backgroundRepeat: "no-repeat", backgroundSize: "0% 100%", color: ink},
        {backgroundColor: "transparent", backgroundImage: bg,
          backgroundRepeat: "no-repeat", backgroundSize: "100% 100%", color: ink2}],
        {duration: 400, easing: "cubic-bezier(.4, 0, .2, 1)"});
      await wait(550);
    }
  },
};
// passage Fiches ↔ Textes : la liste s'anime (l'interrupteur de tri en pop s'il apparaît), puis le texte ou la fiche
// se dévoile de haut en bas ; à la fin, la barre latérale se replie (comme à l'arrivée sur Ressources)
function listSwap(box) {
  const m = $("rmenu"), T = [], live = () => m && m.isConnected;
  if (!m) return;
  const wait = ms => new Promise(r => T.push(setTimeout(r, ms)));
  const st = LIST_INTRO.prepare(m, [$("sort")].filter(Boolean));
  const skip = () => {  // comme railIntro : clic pendant l'animation, écoute retirée à la fin
    T.forEach(clearTimeout); m.getAnimations({subtree: true}).filter(a => !(a instanceof CSSTransition))
      .forEach(a => a.finish());
    box?.classList.remove("covered", "uncover"); };
  $("rtab").addEventListener("click", skip, {once: true});
  (async () => {
    await LIST_INTRO.run(m, wait, st, false);
    if (live() && box) await unveilText(box.matches(".fichebox"));
    // fin du dévoilement de la fiche ou du texte : la barre latérale se replie (comme à l'arrivée sur Ressources)
    await wait(2400 + 400);
    if (live()) { RV.menu = false; localStorage.setItem("prof-rmenu", "0"); m.classList.remove("open"); }
    $("rtab")?.removeEventListener("click", skip);
  })();
}
// texte ou fiche pédagogique choisi dans la liste : dévoilé de haut en bas (2,4 s), comme en séance
async function unveilText(fiche = false) {
  const box = document.querySelector(fiche ? ".fichebox.covered" : ".exo.reading.covered");
  if (!box) return;
  const fr = box.querySelector("iframe");  // fiche : attendre qu'elle ait sa hauteur
  for (let i = 0; i < 40 && fr && fr.isConnected && !fr.offsetHeight; i++) await new Promise(r => setTimeout(r, 50));
  requestAnimationFrame(() => box.classList.replace("covered", "uncover"));
}
const NOMOTION = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// textes rangés par milestone (chapitre 0 → גור, 1 → תלמיד, … 4 → צבר) et numérotés pour l'élève dans leur ordre
// d'apparition au sein du milestone, sur deux chiffres (5e texte de גור : « 05 »)
const milestone = lesson => `<bdi lang="he">${CHAPTERS_HE[+lesson.split(".")[0]] || ""}</bdi>`;
function textNums(tl) {
  const n = {}, out = {};
  for (const x of tl) {
    const c = x.lesson.split(".")[0];
    n[c] = (n[c] || 0) + 1; out[x.lesson] = String(n[c]).padStart(2, "0");
  }
  return out;
}
const textTag = (lesson, nums) => `${milestone(lesson)} · ${nums[lesson] || ""}`;

// interrupteur (rail gris, bouton blanc) entre deux mentions grises ; ses éléments se placent dans la grille du haut
// de la barre (.rtopgrid) : les rails des interrupteurs empilés sont alignés
const toggle = (id, v1, l1, v2, l2, on, aria) => `<div class="rtoggle" id="${id}"><span
  data-v="${v1}">${l1}</span><button type="button" role="switch" aria-checked="${on}" aria-label="${aria}"
  class="${on ? "on" : ""}"><i></i></button><span
  data-v="${v2}">${l2}</span></div>`;

// ---------- lectures ciblées (plateforme de révision) ----------
// barre de gauche : « ← Accueil », filtre « À réviser » / « Rappel », liste des textes (leçons débloquées) qui
// contiennent un item de ce filtre, sans chapitres ; à droite le texte (un mot surligné ouvre sa fiche pédagogique
// puis, s'il en a une, sa fiche racine ; un item de la légende ouvre sa fiche pédagogique)
const LV = {filter: localStorage.getItem("prof-lfilter") || "reviser", text: null};
async function renderLectures() {
  const [st, tl] = await Promise.all([api("/state"), api("/texts")]);
  const allow = new Set(st.items.filter(x => x.bin === "insuffisant" || x.bin === "satisfaisant").map(x => x.id));
  const rappel = new Set(st.items.filter(x => x.bin === "eprouver").map(x => x.id));
  const tall = [...tl].reverse(), nums = textNums(tl);
  // « ← Accueil » habituel en haut à gauche : visible languette repliée, recouvert par la barre ouverte
  let intro = !NOMOTION();  // animation d'arrivée, au premier affichage seulement
  LV.text = null;  // à l'arrivée : le texte le plus récent
  let pick = false;  // texte choisi dans la liste : dévoilé de haut en bas, comme en séance
  const draw = async () => {
    const list = tall.filter(x => (x.items || []).some(i => (LV.filter === "rappel" ? rappel : allow).has(i)));
    if (!list.some(x => x.lesson === LV.text)) LV.text = list.length ? list[0].lesson : null;
    const t = LV.text ? await api(`/text/${encodeURIComponent(LV.text)}`) : null;
    const row = x => `<button class="rit${x.lesson === LV.text ? " on" : ""}" type="button"
      data-t="${esc(x.lesson)}"><span class="rdot" aria-hidden="true"></span><span class="tnum">${nums[x.lesson]}</span>
      <span class="rlab">${mixed(x.title)}</span>${tfr(x)}${
      tdots(x, LV.filter === "rappel" ? rappel : allow)}</button>`;
    const first = intro && t, shown = pick && t; intro = false; pick = false;
    $("view").innerHTML = `<div class="col"><nav class="sbar smenu rmenu${RV.menu && !first ? " open" : ""}" id="rmenu"
      aria-label="Lectures ciblées"><button class="smtab" id="rtab" type="button"
      aria-label="Afficher ou masquer la liste">${ICON_CHEVRON}</button>
      <div class="rtop"><a class="rhome" href="#/">← Accueil</a><div class="rseg" id="lfilter">${[["reviser",
        "À réviser"], ["rappel", "Rappel"]].map(([v, lab]) => `<button data-v="${v}" type="button"
        class="${LV.filter === v ? "on" : ""}">${lab}</button>`).join("")}</div></div>
      <div class="rlist" id="rlist">${list.length ? list.map(row).join("") + `<p class="rcount">${TDKEY}<span>${
        list.length} texte${list.length > 1 ? "s" : ""}</span></p>`
        : `<p class="rcap">Aucun texte ne contient ces items.</p>`}</div>
      </nav>${t ? `<div class="rtextw"><div
      class="panel exo reading${first || shown ? " covered" : ""}">${textHtml(t, false, false, allow, rappel,
      LV.filter === "rappel", true, textTag(LV.text, nums))}</div></div>
      <div class="fanchor"></div>` : ""}</div>`;
    $("rtab").onclick = () => { RV.menu = !RV.menu; localStorage.setItem("prof-rmenu", RV.menu ? "1" : "0");
      $("rmenu").classList.toggle("open", RV.menu); };
    $("lfilter").onclick = e => { const b = e.target.closest("button");
      if (b && b.dataset.v !== LV.filter) {
        LV.filter = b.dataset.v; localStorage.setItem("prof-lfilter", LV.filter); draw(); } };
    $("rlist").onclick = e => { const b = e.target.closest("[data-t]");
      if (b) { LV.text = b.dataset.t; SE.root = null; pick = true; draw(); scrollTo({top: 0}); } };
    if (t) { wireText(); wireRappel(); }
    if (first) railIntro(document.querySelector(".exo.reading"));
    if (shown) unveilText();
  };
  draw();
}

// ---------- ressources ----------
// Barre latérale noire rétractable (languette, comme en séance) : la liste des fiches de l'élève ; le chapitre en
// cours est déplié, les chapitres précédents sont repliés derrière un « + ». La fiche choisie s'affiche comme en
// séance (même largeur, rubriques pédagogiques seules). Tri « Par bac » : groupes par bac, sans repli.
// Sélecteur « Fiches | Textes » en haut de la barre : les textes des leçons ouvertes, du plus récent au plus ancien,
// repliés par chapitre comme les fiches ; le texte s'affiche à la largeur des fiches, passages à réviser surlignés.
const RV = {sort: "chrono", cur: null, open: {}, menu: localStorage.getItem("prof-rmenu") !== "0",
  mode: localStorage.getItem("prof-rmode") || "fiches", text: null, topen: {}};
async function renderRessources() {
  const [st, tl] = await Promise.all([api("/state"), api("/texts")]);
  const tall = [...tl].reverse(), tchap = x => x.lesson.split(".")[0], nums = textNums(tl);
  // surlignage : items à réviser (en chantier, en bonne voie) ; piqûres de rappel sur demande dans la légende
  const allow = new Set(st.items.filter(x => x.bin === "insuffisant" || x.bin === "satisfaisant").map(x => x.id));
  const rappel = new Set(st.items.filter(x => x.bin === "eprouver").map(x => x.id));
  // tous les textes des leçons ouvertes : les filtres « À réviser » / « Rappel » sont dans la plateforme de révision
  const tlist = tall;
  let tcur = "0";
  const trow = x => `<button class="rit${x.lesson === RV.text ? " on" : ""}" type="button"
    data-t="${esc(x.lesson)}"><span class="rdot" aria-hidden="true"></span><span class="tnum">${nums[x.lesson]}</span>
    <span class="rlab">${mixed(x.title)}</span>${tfr(x)}${tdots(x, allow)}</button>`;
  const tlistHtml = () => {
    const by = {};
    for (const x of tlist) (by[tchap(x)] ||= []).push(x);
    let h = `<div class="rcap rms">MILESTONE ${milestone(tcur)}</div>${(by[tcur] || []).map(trow).join("")}`;
    for (const c of Object.keys(by).filter(c => c !== tcur).sort().reverse()) {
      const o = RV.topen[c], n = by[c].length;
      h += `<button class="rchap" type="button" data-tc="${c}"><span class="rpm">${o ? "−" : "+"}</span><span
        class="rms">MILESTONE
        ${milestone(c)}</span><span class="rn">${n} texte${n > 1 ? "s" : ""}</span></button>${o
        ? by[c].map(trow).join("") : ""}`;
    }
    // nombre de textes : en bas à droite, à la fin de la liste
    return h + `<p class="rcount">${TDKEY}<span>${tlist.length} texte${tlist.length > 1 ? "s" : ""}</span></p>`;
  };
  // « ← Accueil » habituel en haut à gauche : visible languette repliée, recouvert par la barre ouverte
  let intro = !NOMOTION();  // animation d'arrivée, au premier affichage seulement
  RV.text = null; RV.cur = null;  // à l'arrivée : le texte ou la fiche la plus récente
  let pick = false;  // texte choisi dans la liste : dévoilé de haut en bas, comme en séance
  let swap = false;  // passage Fiches ↔ Textes : liste animée, puis texte ou fiche dévoilé
  // du plus récent au plus ancien (ordre du cours inversé), dans les deux tris
  const items = [...st.items].reverse(), chap = x => (item(x.id).lesson || "0").split(".")[0];
  const cur = items.length ? chap(items[0]) : "0";
  if (!RV.cur && items.length) RV.cur = items[0].id;
  // comme les textes : fiches rangées par milestone, numérotées pour l'élève dans leur ordre d'apparition au sein
  // du milestone (« 05 »), puce + numéro en italique + titre
  const inum = {}, icnt = {};
  for (const x of st.items) {
    const c = chap(x);
    icnt[c] = (icnt[c] || 0) + 1; inum[x.id] = String(icnt[c]).padStart(2, "0");
  }
  const row = x => `<button class="rit rtype t-${item(x.id).type}${x.id === RV.cur ? " on" : ""}" type="button"
    data-i="${esc(x.id)}"><span
    class="rdot" aria-hidden="true"></span><span class="tnum">${inum[x.id]}</span><span
    class="rlab">${mixed(item(x.id).label.replace(/^\d+\.\d+[a-z]?\s*·\s*/, "")
      .replace(/^([«"\s]*)(\p{Ll})/u, (m, a, c) => a + c.toUpperCase()))}</span></button>`;
  // titre sans l'identifiant de leçon (« 1.43 · »), majuscule au premier mot français ; pas de R(t)
  const fcount = `<p class="rcount">${items.length} fiche${items.length > 1 ? "s" : ""}</p>`;
  const list = () => {
    if (RV.sort === "bac") return BINS.map(([k, n]) => [n, items.filter(x => x.bin === k)]).filter(g => g[1].length)
      .map(([n, xs]) => `<div class="rcap">${esc(n)}</div>${xs.map(row).join("")}`).join("") + fcount;
    const byChap = {};
    for (const x of items) (byChap[chap(x)] ||= []).push(x);
    // milestone en cours : les 15 fiches les plus récentes, les plus anciennes derrière un « + »
    const now = byChap[cur] || [], old = now.slice(15), oo = RV.open.old;
    let h = `<div class="rcap rms">MILESTONE ${milestone(cur)}</div>${now.slice(0, 15).map(row).join("")}`;
    if (old.length) {
      h += `<button class="rchap rold" type="button" data-c="old"><span class="rpm">${oo ? "−" : "+"}</span><span
        class="rms">Plus anciennes</span><span class="rn">${old.length} fiche${old.length > 1 ? "s" : ""}</span>
        </button>`;
      if (oo) h += old.map(row).join("");
    }
    for (const c of Object.keys(byChap).filter(c => c !== cur).sort().reverse()) {
      const o = RV.open[c], n = byChap[c].length;
      h += `<button class="rchap" type="button" data-c="${c}"><span class="rpm">${o ? "−" : "+"}</span><span
        class="rms">MILESTONE ${milestone(c)}</span><span class="rn">${n} fiche${n > 1 ? "s" : ""}</span></button>${o
        ? byChap[c].map(row).join("") : ""}`;
    }
    return h + fcount;
  };
  const draw = async () => {
    const sc = document.querySelector("#rlist")?.scrollTop || 0, texts = RV.mode === "textes";
    tcur = tlist.length ? tchap(tlist[0]) : "0";
    if (!tlist.some(x => x.lesson === RV.text)) RV.text = tlist.length ? tlist[0].lesson : null;
    const t = texts && RV.text ? await api(`/text/${encodeURIComponent(RV.text)}`) : null;
    const n = texts ? tlist.length : items.length;
    const has = texts ? !!t : !!RV.cur, first = intro && has, shown = pick && has, swapped = swap && !NOMOTION();
    intro = false; pick = false; swap = false;
    const cov = first || shown || swapped && has ? " covered" : "";  // texte ou fiche
    const content = texts ? (t ? `<div class="rtextw"><div class="panel exo reading${cov}">${
      textHtml(t, false, false,
      allow, rappel, false, false, textTag(RV.text, nums))}</div></div>
      <div class="fanchor"></div>` : "") : RV.cur ? `<div class="fichewrap"><div
        class="fichebox${cov}" id="fichebox"><iframe
        id="ficheframe" scrolling="no" title="Fiche vidéo" src="${ficheUrl(RV.cur)}"></iframe></div></div>` : "";
    $("view").innerHTML = `<div class="col"><nav class="sbar smenu rmenu${RV.menu && !first ? " open" : ""}" id="rmenu"
      aria-label="Ressources"><button class="smtab" id="rtab" type="button"
      aria-label="Afficher ou masquer la liste">${ICON_CHEVRON}</button>
      <div class="rtop"><div class="rtopgrid"><a class="rhome" href="#/">← Accueil</a>
      ${toggle("mode", "fiches", "Fiches", "textes", "Textes", texts, "Afficher les textes")}
      ${texts ? "" : toggle("sort", "chrono", "Ordre du cours", "bac", "Par bac", RV.sort === "bac",
        "Trier par bac")}</div>
      </div><div class="rlist" id="rlist">${n ? texts ? tlistHtml() : list()
        : `<p class="rcap">Ta liste est vide : lance une première séance.</p>`}</div></nav>${content}</div>`;
    $("rlist").scrollTop = sc;
    $("rtab").onclick = () => { RV.menu = !RV.menu; localStorage.setItem("prof-rmenu", RV.menu ? "1" : "0");
      $("rmenu").classList.toggle("open", RV.menu); };
    // interrupteur Fiches / Textes : clic sur le rail (bascule) ou sur une mention ; le bouton glisse, puis la liste
    $("mode").onclick = e => {
      const v = e.target.closest("[data-v]")?.dataset.v || (RV.mode === "textes" ? "fiches" : "textes");
      if (v === RV.mode) return;
      RV.mode = v; localStorage.setItem("prof-rmode", v);
      const sw = $("mode").querySelector("button");
      sw.classList.toggle("on", v === "textes"); sw.setAttribute("aria-checked", v === "textes");
      swap = true; setTimeout(draw, NOMOTION() ? 0 : 220); };
    // interrupteur de tri : Ordre du cours / Par bac (le bouton glisse, puis la liste)
    if ($("sort")) $("sort").onclick = e => {
      const v = e.target.closest("[data-v]")?.dataset.v || (RV.sort === "bac" ? "chrono" : "bac");
      if (v === RV.sort) return;
      RV.sort = v;
      const sw = $("sort").querySelector("button");
      sw.classList.toggle("on", v === "bac"); sw.setAttribute("aria-checked", v === "bac");
      setTimeout(draw, NOMOTION() ? 0 : 220); };
    $("rlist").onclick = e => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.c) { RV.open[b.dataset.c] = !RV.open[b.dataset.c]; draw(); return; }
      if (b.dataset.tc) { RV.topen[b.dataset.tc] = !RV.topen[b.dataset.tc]; draw(); return; }
      if (b.dataset.t) { RV.text = b.dataset.t; SE.root = null; pick = true; draw(); scrollTo({top: 0}); return; }
      RV.cur = b.dataset.i; pick = true; draw(); scrollTo({top: 0});
    };
    chapAlign();
    if (texts) { wireText(); wireRappel(); }
    else wireFiche(false);  // même présentation qu'en séance (rubriques pédagogiques seules, sans post-it ni leçons)
    if (first) {
      railIntro(texts ? document.querySelector(".exo.reading") : $("fichebox"), LIST_INTRO);
    }
    if (shown) unveilText(!texts);
    if (swapped) listSwap(texts ? document.querySelector(".exo.reading") : $("fichebox"));
  };
  draw();
}

boot();
