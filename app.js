/* Toward: app logic. Vanilla JS, no build step.
   All data is stored in this browser (localStorage) on this device only. */
(function () {
"use strict";

/* ================= state ================= */
var KEY = "hwc-data-v1";
var BLANK = function () {
  return {
    v: 1,
    setup: { p1: "", p2: "", therapist: "", me: "p1", updatedAt: 0 },
    results: {},          // p1/p2: {a, v, updatedAt}
    checks: {},           // small-move id -> true
    sessions: [],         // {id, date, worked, notes, updatedAt, deleted}
    followups: [],        // {id, sessionId, text, owner, done, updatedAt, deleted}
    log: [],              // {id, at, who, tag, text, flag, updatedAt, deleted}
    prep: { p1: {}, p2: {}, updatedAt: 0 },
    nextSession: "",
    history: [],          // every check-in: {id, who, a, v, at}
    course: { mod: "dt", start: "", updatedAt: 0 } // TheraHive: current module and the date of its week 1 class ("" until known)
  };
};
var S = BLANK();
var storageOk = true;
try {
  var raw = localStorage.getItem(KEY);
  if (raw) { var o = JSON.parse(raw); if (o && typeof o === "object") S = Object.assign(BLANK(), o); }
} catch (e) { storageOk = false; }
["sessions", "followups", "log"].forEach(function (k) { if (!Array.isArray(S[k])) S[k] = []; });
if (!S.course || typeof S.course !== "object" || !S.course.mod) S.course = BLANK().course;
if (S.courseV !== 2) { S.course = { mod: "dt", start: "", updatedAt: Date.now() }; S.courseV = 2; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
if (S.setup && (S.setup.pn1 || S.setup.pn2)) { delete S.setup.pn1; delete S.setup.pn2; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
if (!Array.isArray(S.history)) {
  S.history = [];
  ["p1", "p2"].forEach(function (k) {
    var r = S.results && S.results[k];
    if (r) S.history.push({ id: "seed-" + k, who: k, a: r.a, v: r.v, at: r.updatedAt || Date.now(), updatedAt: r.updatedAt || Date.now() });
  });
}

/* Private space: personal scenarios, personal notes, and worksheets.
   Kept under its own key, so it's never part of the backup shared with a partner. */
var PKEY = "toward-private-v1";
var P = { scenes: {}, why: {}, ws: [], situations: [], prefs: {} };
try {
  var praw = localStorage.getItem(PKEY);
  if (praw) { var po = JSON.parse(praw); if (po && typeof po === "object") P = Object.assign(P, po); }
} catch (e) {}
if (!Array.isArray(P.ws)) P.ws = [];
if (!Array.isArray(P.situations)) P.situations = [];
["scenes", "why", "prefs"].forEach(function (k) { if (!P[k] || typeof P[k] !== "object") P[k] = {}; });
var savePTimer = null;
function saveP() { try { localStorage.setItem(PKEY, JSON.stringify(P)); } catch (e) {} }
function savePSoon() { clearTimeout(savePTimer); savePTimer = setTimeout(saveP, 300); }

var saveTimer = null;
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); storageOk = true; }
  catch (e) { storageOk = false; toast("Couldn’t save on this device. Export a backup in Settings."); }
}
function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); }

var ui = { view: "prep", connect: "check", run: null, justDone: null, scene: SCENES[0].id, lens: null, usView: null,
  logTag: "note", logWho: null, logFlag: false, editLog: null, logFilter: "week", session: null };

/* ================= helpers ================= */
function $(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]; }); }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function now() { return Date.now(); }
function pad2(n) { return String(n).padStart(2, "0"); }
function ymd(d) { d = d || new Date(); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
function parseYmd(s) { var p = String(s).split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
function fmtDate(s) { if (!s) return ""; return parseYmd(s).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }); }
function fmtTime(ts) { return new Date(ts).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }); }
function live(arr) { return arr.filter(function (x) { return !x.deleted; }); }
function other(k) { return k === "p1" ? "p2" : "p1"; }
function N(k) { return (S.setup[k] || "").trim() || (k === "p1" ? "Partner 1" : "Partner 2"); }
function ME() { return S.setup.me === "p2" ? "p2" : "p1"; }
function isMe(k) { return k === ME(); }
function nm(k) { return isMe(k) ? "me" : N(k); }
/* Partner pronouns: skill text uses {sub} {obj} {pos} {poss} {refl} for the other partner. */
var PRON = { he: { sub: "he", obj: "him", pos: "his", poss: "his", refl: "himself" }, she: { sub: "she", obj: "her", pos: "her", poss: "hers", refl: "herself" } };
function pronKey(k) {
  var d = DEFAULT_PRONOUNS[(S.setup[k] || "").trim().toLowerCase()]; if (d) return d;
  return S.setup["pn" + (k === "p1" ? 1 : 2)] || "name";
}
function T(str) {
  if (typeof str !== "string" || str.indexOf("{") < 0) return str;
  var k = other(ME()), nm = N(k);
  var m = PRON[pronKey(k)] || { sub: nm, obj: nm, pos: nm + "’s", poss: nm + "’s", refl: nm };
  return str.replace(/\{(sub|obj|pos|poss|refl|Sub|Obj|Pos)\}/g, function (_, t) {
    var w = m[t.toLowerCase()];
    return t.charAt(0) !== t.charAt(0).toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1) : w;
  });
}
/* Which side of the pursue/withdraw loop this phone's person tends toward, from their check-in. */
function mySide() { var r = S.results[ME()]; return r ? STYLES[styleOf(r)].side : null; }
function V(v) {
  if (v == null) return "";
  if (typeof v === "string") return T(v);
  var sd = mySide();
  if (sd && v[sd]) return T(v[sd]);
  return T("If I tend to reach for closeness: " + v.reach + "\n\nIf I tend to pull back: " + v.pull);
}
function H(v) { return esc(V(v)).replace(/\n/g, "<br>"); }
function therapist() { return (S.setup.therapist || "").trim(); }
function COLOR(k) { return k === "p1" ? "var(--a)" : "var(--b)"; }
var toastTimer = null;
function toast(msg) {
  var t = document.querySelector(".toast"); if (t) t.remove();
  t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); t.textContent = msg;
  document.body.appendChild(t); clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.remove(); }, 2400);
}
function styleOf(p) { var hiA = p.a > 3, hiV = p.v > 3; return hiA && hiV ? "fearful" : hiA ? "anxious" : hiV ? "avoidant" : "secure"; }
function st(k) { return S.results[k] ? STYLES[styleOf(S.results[k])] : null; }
function codeOf(p) { var f = function (x) { return pad2(Math.round(x * 10)); }; return "A" + f(p.a) + "V" + f(p.v); }
function parseCode(c) {
  var m = String(c).trim().toUpperCase().replace(/\s/g, "").match(/^A(\d)(\d)V(\d)(\d)$/);
  if (!m) return null;
  var a = +(m[1] + "." + m[2]), v = +(m[3] + "." + m[4]);
  return (a < 1 || a > 5 || v < 1 || v > 5) ? null : { a: a, v: v };
}
function pairKey(x, y) {
  if (x === "secure" && y === "secure") return "secure|secure";
  if (x === "secure" || y === "secure") return "secure|X";
  return [x, y].sort().join("|");
}
function lastSession() {
  var s = live(S.sessions).slice().sort(function (a, b) { return b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt; });
  return s[0] || null;
}
function sinceTs() {
  var ls = lastSession();
  if (ls) return parseYmd(ls.date).getTime(); // from the start of the last session day
  return now() - 7 * 24 * 3600 * 1000;
}

/* ================= router ================= */
var VIEWS = ["skills", "log", "sessions", "connect", "prep", "settings", "setup"];
function setView(v, push) {
  if (typeof v === "string" && v.indexOf("skills/") === 0) { openDeep(v.slice(7)); v = "skills"; }
  if (VIEWS.indexOf(v) < 0) v = "skills";
  var ready = !!(S.setup.p1 && S.setup.p2);
  if (!ready && !(v === "skills" && ui.deep)) v = "setup";
  if (ui.view === "skills" && v !== "skills" && ui.cards) endCards(true);
  ui.view = v;
  if (push !== false && location.hash !== "#" + v) history.replaceState(null, "", "#" + v);
  document.querySelectorAll("[data-act=nav]").forEach(function (b) {
    if (b.dataset.v === v) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  document.querySelector("nav.bottom").classList.toggle("hidden", v === "setup" || !ready);
  var g = document.getElementById("gear"); if (g) g.classList.toggle("hidden", v === "setup" || !ready);
  render(); window.scrollTo(0, 0);
}
window.addEventListener("hashchange", function () { var v = location.hash.slice(1); if (v && v !== "reset" && (v !== ui.view || v.indexOf("skills/") === 0)) setView(v, v.indexOf("skills/") === 0 ? true : false); });

/* ================= back navigation =================
   Every time the screen changes, the screen you left is remembered. Back (the header button,
   a swipe from the left edge, or the phone's own back) returns to it, scrolled where you were. */
var navStack = [], curRoute = null, navGoingBack = false, lastPop = 0;
var ROUTE_KEYS = ["view", "session", "connect", "skillsTab", "skill", "patterns", "wsEntry", "wsType", "mod", "skillQ", "deck", "ciStep", "sitId"];
function screenKey(r) { return [r.view, r.session || "", r.connect, r.skillsTab || "skills", r.skill == null ? "" : r.skill, r.patterns ? 1 : 0, r.wsEntry || "", r.wsType || "",
  r.skillsTab === "checkin" ? String(r.ciStep) + ":" + (r.sitId || "") : ""].join("|"); }
function snapRoute() { var r = {}; ROUTE_KEYS.forEach(function (k) { r[k] = ui[k]; }); r.scroll = window.scrollY; return r; }
function isEmptyWs(r) { if (!r || !r.wsEntry) return false; var e = wsFind(r.wsEntry); return !!e && !wsFilled(e); }
function dropWs(id) { P.ws = P.ws.filter(function (x) { return x.id !== id; }); saveP(); }
function trackRoute() {
  var r = snapRoute();
  if (curRoute && screenKey(curRoute) !== screenKey(r) && !navGoingBack) {
    var leaving = curRoute;
    if (isEmptyWs(leaving) && leaving.wsEntry !== r.wsEntry) dropWs(leaving.wsEntry); // an untouched worksheet isn't kept
    else if (leaving.view !== "setup" && r.view !== "setup") {
      navStack.push(leaving);
      if (navStack.length > 60) navStack.shift();
      try { history.pushState({ toward: navStack.length }, "", location.hash); } catch (e) {}
    }
  }
  curRoute = r;
  updateBackButton();
}
window.addEventListener("scroll", function () { if (curRoute) curRoute.scroll = window.scrollY; }, { passive: true });
function routeTitle(r) {
  if (!r) return "Back";
  if (r.view === "skills") {
    var t = r.skillsTab || "skills";
    if (t === "ws") { var e = r.wsEntry && wsFind(r.wsEntry); if (e) return wsDef(e.w).name; if (r.wsType && wsDef(r.wsType)) return wsDef(r.wsType).name; return "Worksheets"; }
    if (t === "cards") return "Cards";
    if (t === "history") return "History";
    if (t === "checkin") return r.ciStep === "result" ? "Your skills" : r.ciStep === "list" ? "Past check-ins" : r.ciStep === "sit" ? "Check-in" : "Check in";
    if (r.skill != null && DBT_SKILLS[r.skill]) return DBT_SKILLS[r.skill].name;
    if (r.patterns) return "Consequences";
    return plain(r.skillQ) ? "Search" : "Skills";
  }
  if (r.view === "sessions") return r.session ? "Session notes" : "Sessions";
  if (r.view === "connect") return { check: "Check-in", moments: "Moments", us: "Us" }[r.connect] || "Us";
  return { prep: "Prep", log: "Log", settings: "Settings" }[r.view] || "Back";
}
/* Where Back goes when there's no history: one level up, for detail screens. */
function parentRoute() {
  var r = snapRoute(); r.scroll = 0;
  if (ui.view === "skills") {
    if (ui.skillsTab === "ws" && ui.wsEntry) { r.wsEntry = null; return r; }
    if (ui.skillsTab === "ws" && ui.wsType) { r.wsType = null; return r; }
    if ((ui.skillsTab || "skills") === "skills" && ui.skill != null) { r.skill = null; return r; }
    if ((ui.skillsTab || "skills") === "skills" && ui.patterns) { r.patterns = false; return r; }
  }
  if (ui.view === "sessions" && ui.session) { r.session = null; return r; }
  if (ui.view === "skills" && ui.skillsTab === "checkin") {
    if (ui.ciStep === "sit") { r.ciStep = "list"; r.sitId = null; return r; }
    if (typeof ui.ciStep === "number" && ui.ciStep > 0) { r.ciStep = ui.ciStep - 1; return r; }
    r.skillsTab = "skills"; r.ciStep = null; return r;
  }
  if (ui.view === "settings") { r.view = "skills"; return r; }
  return null;
}
function canBack() { return ui.view !== "setup" && (navStack.length > 0 || !!parentRoute()); }
function updateBackButton() {
  var b = $("navback"), brand = $("brand"); if (!b) return;
  var target = navStack.length ? navStack[navStack.length - 1] : parentRoute();
  var show = ui.view !== "setup" && !!target;
  b.classList.toggle("hidden", !show); if (brand) brand.classList.toggle("hidden", show);
  var lab = $("navbackLabel"); if (lab) lab.textContent = routeTitle(target);
  b.setAttribute("aria-label", "Back to " + routeTitle(target));
}
function restoreRoute(r) {
  var leaving = curRoute;
  if (ui.cards && !(r.view === "skills" && r.skillsTab === "cards")) endCards(true);
  ROUTE_KEYS.forEach(function (k) { ui[k] = r[k]; });
  if (ui.wsEntry && !wsFind(ui.wsEntry)) ui.wsEntry = null;
  navGoingBack = true;
  setView(ui.view, true);
  navGoingBack = false;
  if (isEmptyWs(leaving) && leaving.wsEntry !== ui.wsEntry) dropWs(leaving.wsEntry);
  var y = r.scroll || 0;
  window.scrollTo(0, y); requestAnimationFrame(function () { window.scrollTo(0, y); if (curRoute) curRoute.scroll = y; });
}
var backTimer = null;
function goBack() {
  if (navStack.length) {
    /* Use the browser's own history so the phone's back gesture and back button stay in step. */
    var before = lastPop;
    history.back();
    clearTimeout(backTimer);
    backTimer = setTimeout(function () { if (lastPop === before && navStack.length) restoreRoute(navStack.pop()); }, 350);
    return;
  }
  var up = parentRoute(); if (up) restoreRoute(up);
}
window.addEventListener("popstate", function () {
  lastPop = Date.now();
  clearTimeout(backTimer);
  if (navStack.length) restoreRoute(navStack.pop());
});
/* Swipe from the left edge to go back, like iPhone apps. */
(function () {
  var sx = 0, sy = 0, st = 0, dx = 0, on = false, horiz = null, el = null, popAtStart = 0;
  document.addEventListener("touchstart", function (e) {
    if (e.touches.length !== 1 || !canBack() || document.querySelector(".sheetwrap")) return;
    var t = e.touches[0]; if (t.clientX > 28) return;
    sx = t.clientX; sy = t.clientY; st = Date.now(); dx = 0; on = true; horiz = null; el = $("app"); popAtStart = lastPop;
  }, { passive: true });
  document.addEventListener("touchmove", function (e) {
    if (!on) return;
    var t = e.touches[0], mx = t.clientX - sx, my = t.clientY - sy;
    if (horiz === null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) horiz = Math.abs(mx) > Math.abs(my) * 1.2;
    if (!horiz) { if (horiz === false) on = false; return; }
    dx = Math.max(0, mx);
    el.classList.add("swiping"); el.style.transform = "translateX(" + Math.min(dx, window.innerWidth) * 0.6 + "px)"; el.style.opacity = String(1 - Math.min(dx / window.innerWidth, 1) * 0.4);
  }, { passive: true });
  function settle(go) {
    if (!el) return;
    el.classList.remove("swiping"); el.classList.add("settle"); el.style.transform = ""; el.style.opacity = "";
    var node = el; setTimeout(function () { node.classList.remove("settle"); }, 220);
    if (go) setTimeout(function () { if (lastPop === popAtStart) goBack(); }, 120);
  }
  document.addEventListener("touchend", function () {
    if (!on) return; on = false;
    var fast = dx > 40 && Date.now() - st < 300;
    settle(horiz && (dx > Math.min(110, window.innerWidth * 0.3) || fast));
  }, { passive: true });
  document.addEventListener("touchcancel", function () { if (on) { on = false; settle(false); } }, { passive: true });
})();

var lastRendered = null;
function render() {
  var el = $("app");
  var fn = { prep: vPrep, log: vLog, sessions: vSessions, connect: vConnect, skills: vSkills, settings: vSettings, setup: vSetup }[ui.view];
  stopSkillTimer();
  el.innerHTML = fn();
  var key = ui.view + "|" + (ui.session || "") + "|" + ui.connect + "|" + ui.skillsTab + "|" + ui.skill + "|" + ui.mod + "|" + (ui.wsEntry || "") + "|" + (ui.patterns ? 1 : 0);
  if (key !== lastRendered) {
    el.classList.remove("enter", "back"); void el.offsetWidth; el.classList.add("enter"); if (navGoingBack) el.classList.add("back");
    lastRendered = key;
  }
  trackRoute();
  after();
}
function after() {
  var ta = document.querySelector("[data-autofocus]"); if (ta) ta.focus();
}

/* ================= setup ================= */
function vSetup() {
  var m = ui.setupMe || "p1";
  return '<div class="stack">' +
    '<h1>Welcome</h1>' +
    '<p class="lead">A private space for the two of you: a quick attachment check-in, notes from therapy, a running log of the week, and a simple way to prep before each session.</p>' +
    '<div class="panel stack">' +
      '<div><label for="s-p1">First partner’s name</label><input type="text" id="s-p1" maxlength="24" autocomplete="off" value="' + esc(S.setup.p1) + '"></div>' +
      '<div><label for="s-p2">Second partner’s name</label><input type="text" id="s-p2" maxlength="24" autocomplete="off" value="' + esc(S.setup.p2) + '"></div>' +
      '<div><p style="font-weight:700;margin-bottom:8px">Whose phone is this?</p><div class="seg" id="s-me">' +
        '<button data-act="setupMe" data-k="p1" aria-pressed="' + (m === "p1") + '">The first partner’s</button>' +
        '<button data-act="setupMe" data-k="p2" aria-pressed="' + (m === "p2") + '">The second partner’s</button></div></div>' +
      '<div><label for="s-th">Your therapist’s name <span class="small">(optional)</span></label><input type="text" id="s-th" maxlength="40" autocomplete="off" value="' + esc(S.setup.therapist) + '"></div>' +
      '<p class="err hidden" id="s-err">Add both first names to continue.</p>' +
      '<button class="btn" data-act="setupSave">Continue</button>' +
    '</div>' +
    '<p class="small">Setting this up on both phones? Enter the names in the same order on each one, so backups and codes line up.</p>' +
    '<p class="small">Everything stays in this browser on this phone. Nothing is sent anywhere, and there’s no account.</p>' +
  '</div>';
}

/* ================= settings ================= */
function vSettings() {
  var me = ME();
  return '<div class="stack">' +
    '<h1>Settings</h1>' +
    '<div class="panel stack">' +
      '<h2>Names</h2>' +
      '<div><label for="e-p1">Partner 1</label><input type="text" id="e-p1" data-bind="setup||p1" maxlength="24" value="' + esc(S.setup.p1) + '"></div>' +
      '<div><label for="e-p2">Partner 2</label><input type="text" id="e-p2" data-bind="setup||p2" maxlength="24" value="' + esc(S.setup.p2) + '"></div>' +
      '<div><label for="e-th">Therapist</label><input type="text" id="e-th" data-bind="setup||therapist" maxlength="40" value="' + esc(S.setup.therapist) + '"></div>' +
      '<div><p style="font-weight:700;margin-bottom:8px">Who usually uses this phone?</p><div class="seg">' +
        '<button data-act="setMe" data-k="p1" aria-pressed="' + (me === "p1") + '">' + esc(N("p1")) + '</button>' +
        '<button data-act="setMe" data-k="p2" aria-pressed="' + (me === "p2") + '">' + esc(N("p2")) + '</button></div>' +
        '<p class="small" style="margin-top:6px">This decides who “me” is in the app.</p></div>' +
    '</div>' +
    '<div class="panel stack">' +
      '<h2>Private on this phone</h2>' +
      '<p>Your worksheets and personal moments live in a separate private space on this phone. They’re never part of the backup you share with your partner, and they’re never in the app’s code.</p>' +
      '<p class="small">' + live(P.situations).length + ' check-in' + (live(P.situations).length === 1 ? '' : 's') + ' · ' + live(P.ws).length + ' worksheet' + (live(P.ws).length === 1 ? '' : 's') + ' · ' + Object.keys(P.scenes).reduce(function (n, k) { return n + (P.scenes[k] || []).length; }, 0) + ' personal moments</p>' +
      '<label class="btn ghost" for="importFile" style="margin:0;font-weight:700">Add a private file</label>' +
      '<div><label for="claudeUrl">Your DBT project in Claude</label><input type="url" id="claudeUrl" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="https://claude.ai/project/…" value="' + esc(P.prefs.claudeUrl || "") + '">' +
        '<p class="small">“Ask Claude” copies your check-in and opens this link. Paste it into a new chat there. Leave it blank to open a new chat instead.</p></div>' +
      '<button class="btn ghost" data-act="ciList">Past check-ins (' + live(P.situations).length + ')</button>' +
      '<button class="btn ghost" data-act="wsExportAll">Send all worksheets to Notion</button>' +
      '<button class="btn ghost" data-act="privateExport">Export a private backup</button>' +
      '<label class="check"><input type="checkbox" data-act="prefCourse"' + (P.prefs.hideCourse ? '' : ' checked') + '><span style="text-decoration:none;color:var(--ink)">Show the TheraHive “This week” card on this phone</span></label>' +
    '</div>' +
    '<div class="panel stack">' +
      '<h2>Backup and moving data</h2>' +
      '<p>Your data lives only in this browser. Export a backup now and then. To bring notes onto your partner’s phone, export here, send the file, and import it there. Importing merges: nothing already on the other phone gets erased.</p>' +
      '<button class="btn" data-act="export">Export backup file</button>' +
      '<label class="btn ghost" for="importFile" style="margin:0;font-weight:700">Import a backup file</label>' +
      '<input type="file" id="importFile" accept="application/json,.json" class="hidden">' +
      '<p class="small">On iPhone, add this app to your Home Screen (Share, then Add to Home Screen). Safari can clear website data after a week of not visiting, but Home Screen apps keep it.</p>' +
    '</div>' +
    '<div class="panel stack">' +
      '<h2>Notion</h2>' +
      '<p>Copy a tidy weekly summary to paste into your Weekly check-ins database in Notion.</p>' +
      '<button class="btn ghost" data-act="notion">Copy for Notion</button>' +
    '</div>' +
    '<div class="panel stack">' +
      '<h2>Start over</h2>' +
      '<p class="small">Erases everything in the app on this phone, including private worksheets, and takes you back to the welcome screen. Export both backups first if you might want them later.</p>' +
      '<button class="btn danger" data-act="erase">Erase and start over</button>' +
    '</div>' +
    (storageOk ? '' : '<p class="err">This browser isn’t letting the app save. Private browsing can cause this.</p>') +
  '</div>';
}

/* ================= prep ================= */
function vPrep() {
  var ls = lastSession(), since = sinceTs();
  var entries = live(S.log).filter(function (x) { return x.at >= since; }).sort(function (a, b) { return b.at - a.at; });
  var flagged = entries.filter(function (x) { return x.flag; });
  var open = live(S.followups).filter(function (f) { return !f.done; });
  var th = therapist();
  var counts = {};
  entries.forEach(function (x) { counts[x.tag] = (counts[x.tag] || 0) + 1; });
  var countLine = LOG_TAGS.filter(function (t) { return counts[t.id]; }).map(function (t) { return counts[t.id] + " " + t.label.toLowerCase(); }).join(", ");
  var moves = movesProgress();

  var prepFields = function (k) {
    var p = S.prep[k] || {};
    var f = function (key, lab) {
      return '<div><label for="pp-' + k + key + '">' + lab + '</label><textarea id="pp-' + k + key + '" data-bind="prep|' + k + '|' + key + '" rows="2">' + esc(p[key]) + '</textarea></div>';
    };
    return '<div class="stack tight"><span class="tag ' + k + '" style="align-self:flex-start">' + esc(N(k)) + '</span>' +
      f("appreciate", "One thing I appreciated") + f("hard", "One thing that was hard") + f("bring", "One thing I want to bring up") + '</div>';
  };

  return '<div class="stack">' + installCard() + checkinNudge() +
    '<div class="stack tight"><h1>Before your next session' + (th ? ' with ' + esc(th) : '') + '</h1>' +
    '<p class="lead">Sit down together for ten minutes. Read through, add your three lines, and you’re ready.</p></div>' +
    '<div class="panel"><label for="nextS">Next session</label><input type="date" id="nextS" data-bind="root||nextSession" data-rerender value="' + esc(S.nextSession) + '"></div>' +

    '<div class="panel stack tight"><h2>Last time</h2>' +
      (ls ? '<p class="small">' + fmtDate(ls.date) + '</p>' +
        (ls.worked ? '<p class="text" style="white-space:pre-wrap">' + esc(ls.worked) + '</p>' : '<p class="small">No “what we worked on” notes for this session.</p>') +
        '<button class="link" data-act="openSession" data-id="' + ls.id + '" style="align-self:flex-start">Open session notes</button>'
        : '<p class="small">No sessions yet. Add notes after your first one on the Sessions tab.</p>') +
    '</div>' +

    '<div class="panel stack tight"><h2>Open follow-ups</h2>' +
      (open.length ? open.map(fuRow).join("") : '<p class="small">Nothing open. Follow-ups you add to session notes show up here.</p>') +
    '</div>' +

    '<div class="panel stack tight"><h2>Since ' + (ls ? 'last session' : 'last week') + '</h2>' +
      (entries.length ? '<p>' + entries.length + ' log ' + (entries.length === 1 ? 'entry' : 'entries') + (countLine ? ': ' + esc(countLine) : '') + '.</p>' : '<p class="small">No log entries yet. Add moments as they happen on the Log tab.</p>') +
      (function () { var pr = entries.filter(function (x) { return x.tag === "practice"; }); return pr.length ? '<p>Skills practice: <strong>' + practiceMinutes(pr) + ' min</strong> across ' + pr.length + ' practice' + (pr.length === 1 ? '' : 's') + '.</p>' : ''; })() +
      (function () { var ws = P.prefs.hideCourse ? [] : weekSkills(); return ws.length ? '<p>TheraHive this week: ' + ws.map(function (k) { return '<button class="link" data-act="openSkill" data-i="' + skillIdx(k.id) + '">' + esc(k.name) + '</button>'; }).join(", ") + '</p>' : ''; })() +
      (flagged.length ? '<h3 style="margin-top:8px">To bring up</h3>' + flagged.map(logItem).join("") : '') +
      (entries.length > flagged.length ? '<button class="link" data-act="nav" data-v="log" style="align-self:flex-start">See everything in the log</button>' : '') +
    '</div>' +

    (S.results.p1 && S.results.p2 ? '<div class="panel stack tight"><h2>Small moves this week</h2>' +
      '<div class="meter"><div class="bar"><i style="width:' + moves.pct + '%"></i></div><span class="small">' + moves.done + ' of ' + moves.total + '</span></div>' +
      '<button class="link" data-act="goConnect" data-t="us" style="align-self:flex-start">See your moves</button></div>' : '') +

    '<div class="panel stack"><h2>Your three lines</h2>' + prepFields(ME()) + prepFields(other(ME())) + '</div>' +
    '<button class="btn" data-act="prepToSession">Start notes for this session</button>' +
    '<button class="btn ghost" data-act="notion">Copy for Notion</button>' +
    '<p class="small">This creates a session dated ' + esc(fmtDate(S.nextSession || ymd())) + ' with your three lines and the items to bring up already in it, then clears the lines for next time.</p>' +
  '</div>';
}
function fuRow(f) {
  var o = f.owner === "both" ? "both" : f.owner;
  var who = f.owner === "both" ? "Both" : N(f.owner);
  return '<div class="fu"><input type="checkbox" aria-label="Done" data-act="fuToggle" data-id="' + f.id + '"' + (f.done ? " checked" : "") + ' style="width:24px;height:24px;margin-top:2px;flex:none;accent-color:var(--ink)">' +
    '<div class="grow"><span' + (f.done ? ' style="text-decoration:line-through;color:var(--muted)"' : '') + '>' + esc(f.text) + '</span><span class="tag ' + o + '" style="align-self:flex-start">' + esc(who) + '</span></div></div>';
}

/* ================= log ================= */
function vLog() {
  var who = ui.logWho || ME();
  var since = ui.logFilter === "week" ? now() - 7 * 24 * 3600 * 1000 : ui.logFilter === "session" ? sinceTs() : 0;
  var list = live(S.log).filter(function (x) { return x.at >= since; }).sort(function (a, b) { return b.at - a.at; });
  var byDay = [], last = null;
  list.forEach(function (x) {
    var d = ymd(new Date(x.at));
    if (d !== last) { byDay.push('<p class="day">' + fmtDate(d) + '</p>'); last = d; }
    byDay.push(logItem(x));
  });
  return '<div class="stack">' +
    '<h1>Log</h1>' +
    '<div class="panel stack tight">' +
      '<label for="logText">What happened?</label>' +
      '<textarea id="logText" rows="3" placeholder="A moment, a feeling, something to remember"></textarea>' +
      '<p style="font-weight:700;margin-top:4px">Kind of moment</p>' +
      '<div class="chips">' + LOG_TAGS.map(function (t) { return '<button class="chip" data-act="logTag" data-t="' + t.id + '" aria-pressed="' + (ui.logTag === t.id) + '">' + t.label + '</button>'; }).join("") + '</div>' +
      '<p style="font-weight:700;margin-top:4px">From</p>' +
      '<div class="seg"><button data-act="logWho" data-k="p1" aria-pressed="' + (who === "p1") + '">' + esc(N("p1")) + '</button><button data-act="logWho" data-k="p2" aria-pressed="' + (who === "p2") + '">' + esc(N("p2")) + '</button></div>' +
      '<label class="check"><input type="checkbox" id="logFlag"' + (ui.logFlag ? " checked" : "") + ' data-act="logFlag"><span style="text-decoration:none;color:var(--ink)">Bring this up at our next session</span></label>' +
      '<button class="btn" data-act="logAdd">Add to log</button>' +
    '</div>' +
    '<div class="seg"><button data-act="logFilter" data-f="week" aria-pressed="' + (ui.logFilter === "week") + '">Past 7 days</button><button data-act="logFilter" data-f="session" aria-pressed="' + (ui.logFilter === "session") + '">Since session</button><button data-act="logFilter" data-f="all" aria-pressed="' + (ui.logFilter === "all") + '">All</button></div>' +
    (byDay.length ? '<div class="stack tight">' + byDay.join("") + '</div>' : '<p class="empty">Nothing here yet. Small moments count, like a hug, a hard text, or a repair.</p>') +
  '</div>';
}
function tagLabel(id) { var t = LOG_TAGS.filter(function (x) { return x.id === id; })[0]; return t ? t.label : "Note"; }
function logItem(x) {
  if (ui.editLog === x.id) {
    return '<div class="item"><label for="el-' + x.id + '">Edit entry</label><textarea id="el-' + x.id + '" data-bind="log|' + x.id + '|text" data-autofocus>' + esc(x.text) + '</textarea>' +
      '<div class="between"><button class="link danger" data-act="logDel" data-id="' + x.id + '">Delete</button><button class="btn inline" data-act="logDone">Done</button></div></div>';
  }
  return '<div class="item' + (x.flag ? " flagged" : "") + '">' +
    '<div class="meta"><span class="tag ' + x.who + '">' + esc(N(x.who)) + '</span><span class="tag plain">' + esc(tagLabel(x.tag)) + '</span>' + (x.flag ? '<span class="tag flag">To bring up</span>' : '') + '<span class="small">' + fmtTime(x.at) + '</span></div>' +
    '<p class="text">' + esc(x.text) + '</p>' +
    '<div class="row" style="gap:16px"><button class="link" style="flex:0 0 auto" data-act="logEdit" data-id="' + x.id + '">Edit</button><button class="link" style="flex:0 0 auto" data-act="logFlagItem" data-id="' + x.id + '">' + (x.flag ? "Unmark" : "Bring up next session") + '</button></div>' +
  '</div>';
}

/* ================= sessions ================= */
function vSessions() {
  if (ui.session) {
    var s = live(S.sessions).filter(function (x) { return x.id === ui.session; })[0];
    if (s) return sessionEditor(s);
    ui.session = null;
  }
  var list = live(S.sessions).slice().sort(function (a, b) { return b.date.localeCompare(a.date); });
  var th = therapist();
  return '<div class="stack">' +
    '<div class="between"><h1>Sessions</h1></div>' +
    '<p class="lead">Notes from therapy' + (th ? ' with ' + esc(th) : '') + ': what you worked on and what to follow up on.</p>' +
    '<button class="btn" data-act="sessionNew">Add session notes</button>' +
    (list.length ? '<div class="stack tight">' + list.map(function (s) {
      var fus = live(S.followups).filter(function (f) { return f.sessionId === s.id; });
      var openN = fus.filter(function (f) { return !f.done; }).length;
      return '<button class="cardbtn" data-act="openSession" data-id="' + s.id + '"><span style="font-weight:700">' + fmtDate(s.date) + '</span>' +
        (s.worked ? '<span class="clamp">' + esc(s.worked) + '</span>' : '<span class="small">No notes yet</span>') +
        (fus.length ? '<span class="small">' + fus.length + ' follow-up' + (fus.length === 1 ? '' : 's') + (openN ? ', ' + openN + ' open' : ', all done') + '</span>' : '') + '</button>';
    }).join("") + '</div>' : '<p class="empty">No sessions yet. After your next one, add what you worked on while it’s fresh.</p>') +
  '</div>';
}
function sessionEditor(s) {
  var fus = live(S.followups).filter(function (f) { return f.sessionId === s.id; });
  return '<div class="stack">' +

    '<h1>' + esc(fmtDate(s.date)) + '</h1>' +
    '<div class="panel stack">' +
      '<div><label for="sd">Date</label><input type="date" id="sd" data-bind="sessions|' + s.id + '|date" data-rerender value="' + esc(s.date) + '"></div>' +
      '<div><label for="sw">What we worked on</label><textarea id="sw" rows="4" data-bind="sessions|' + s.id + '|worked" placeholder="The main thing, in a sentence or two">' + esc(s.worked) + '</textarea></div>' +
      '<div><label for="sn">Notes and insights</label><textarea id="sn" rows="6" data-bind="sessions|' + s.id + '|notes" placeholder="Anything worth remembering">' + esc(s.notes) + '</textarea></div>' +
      '<p class="small">Saves as you type.</p>' +
    '</div>' +
    '<div class="panel stack tight">' +
      '<h2>Follow-ups</h2>' +
      (fus.length ? fus.map(function (f) { return '<div class="fu" style="align-items:center">' + fuRow(f).replace(/^<div class="fu">|<\/div>$/g, "") + '<button class="x" aria-label="Remove follow-up" data-act="fuDel" data-id="' + f.id + '">×</button></div>'; }).join("") : '<p class="small">Homework, things to try, or things to come back to.</p>') +
      '<label for="fuText" style="margin-top:8px">Add a follow-up</label>' +
      '<input type="text" id="fuText" placeholder="e.g. Try the pause signal once this week">' +
      '<div class="seg" id="fuOwner"><button data-act="fuOwner" data-k="p1" aria-pressed="' + (ui.fuOwner === "p1") + '">' + esc(N("p1")) + '</button><button data-act="fuOwner" data-k="p2" aria-pressed="' + (ui.fuOwner === "p2") + '">' + esc(N("p2")) + '</button><button data-act="fuOwner" data-k="both" aria-pressed="' + (!ui.fuOwner || ui.fuOwner === "both") + '">Both</button></div>' +
      '<button class="btn ghost" data-act="fuAdd" data-id="' + s.id + '">Add follow-up</button>' +
    '</div>' +
    '<button class="btn danger" data-act="sessionDel" data-id="' + s.id + '">Delete this session</button>' +
  '</div>';
}

/* ================= connect (check-in / moments / us) ================= */
function vConnect() {
  var t = ui.connect;
  var body = t === "check" ? vCheck() : t === "moments" ? vMoments() : vUs();
  return '<div class="stack">' +
    '<div class="seg"><button data-act="goConnect" data-t="check" aria-pressed="' + (t === "check") + '">Check-in</button><button data-act="goConnect" data-t="moments" aria-pressed="' + (t === "moments") + '">Moments</button><button data-act="goConnect" data-t="us" aria-pressed="' + (t === "us") + '">Us</button></div>' +
    body + '</div>';
}

function vCheck() {
  var r = ui.run;
  if (r) {
    var it = ITEMS[r.i];
    return '<div class="meter"><div class="bar"><i style="width:' + (r.i / ITEMS.length * 100) + '%"></i></div><span class="small">' + (r.i + 1) + ' of ' + ITEMS.length + '</span></div>' +
      '<p class="small">' + esc(N(r.who)) + ', how much is this like you in your relationship?</p>' +
      '<p class="q">' + esc(it.t) + '</p>' +
      '<div class="scale">' + SCALE.map(function (l, k) { return '<button data-act="answer" data-k="' + (k + 1) + '">' + l + '</button>'; }).join("") + '</div>' +
      (r.i > 0 ? '<button class="btn ghost" data-act="qBack">Back</button>' : '<button class="btn ghost" data-act="qCancel">Cancel</button>');
  }
  if (ui.justDone) return resultView(ui.justDone);
  var me = ME(), pt = other(me);
  if (!S.results[me]) {
    return '<h1>Start with you</h1>' +
      '<p class="lead">A quick check-in on how you handle closeness. Ten statements, one tap each, about two minutes. There are no right answers.</p>' +
      '<button class="btn ' + me + '" data-act="startQ" data-k="' + me + '">Start my check-in (' + esc(N(me)) + ')</button>' +
      '<button class="btn ghost" data-act="startQ" data-k="' + pt + '">Start for ' + esc(N(pt)) + ' instead</button>' +
      '<p class="small">A quick reflection based on attachment research, not a diagnosis.</p>';
  }
  if (!S.results[pt]) {
    return '<div class="panel stack"><h2>Now ' + esc(N(pt)) + '</h2>' +
      '<p>The rest works best with both of you. ' + esc(N(pt)) + ' can take it here, or on their own phone.</p>' +
      '<button class="btn ' + pt + '" data-act="startQ" data-k="' + pt + '">Pass the phone to ' + esc(N(pt)) + '</button></div>' +
      '<div class="panel stack"><h2>Or add ' + esc(N(pt)) + '’s code</h2>' +
      '<p class="small">If ' + esc(N(pt)) + ' checked in on their phone, they’ll see a short code to send you.</p>' +
      '<div><label for="cd">' + esc(N(pt)) + '’s code</label><input type="text" id="cd" placeholder="A34V21" autocomplete="off" autocapitalize="characters"></div>' +
      '<p class="err hidden" id="cdErr">That code doesn’t look right. It should look like A34V21.</p>' +
      '<button class="btn ghost" data-act="useCode" data-k="' + pt + '">Add code</button></div>' +
      '<p class="small">Your code: <strong>' + codeOf(S.results[me]) + '</strong></p>' +
      '<button class="btn ghost" data-act="startQ" data-k="' + me + '">Retake mine</button>';
  }
  return '<h1>You’re both in</h1>' +
    '<div class="panel">' + mapSVG(["p1", "p2"]) + '</div>' +
    '<p>' + esc(N("p1")) + ' leans <strong>' + st("p1").name.toLowerCase() + '</strong>. ' + esc(N("p2")) + ' leans <strong>' + st("p2").name.toLowerCase() + '</strong>.</p>' +
    '<button class="btn" data-act="goConnect" data-t="moments">See your moments</button>' +
    '<button class="btn ghost" data-act="goConnect" data-t="us">See how you fit together</button>' +
    '<div class="row"><button class="btn ghost" data-act="startQ" data-k="p1">Retake for ' + esc(N("p1")) + '</button><button class="btn ghost" data-act="startQ" data-k="p2">Retake for ' + esc(N("p2")) + '</button></div>' +
    '<p class="small">Codes: ' + esc(N("p1")) + ' <strong>' + codeOf(S.results.p1) + '</strong>, ' + esc(N("p2")) + ' <strong>' + codeOf(S.results.p2) + '</strong></p>';
}
function resultView(k) {
  var p = S.results[k], s = STYLES[styleOf(p)], code = codeOf(p);
  return '<p class="small">' + esc(N(k)) + ', you lean</p>' +
    '<h1 style="font-size:38px">' + s.name + '</h1>' +
    '<p style="font-family:Literata,Georgia,serif;font-size:19px;color:var(--muted)">' + s.nick + '</p>' +
    '<div class="panel">' + mapSVG([k]) + '</div>' +
    '<p>' + esc(s.desc) + '</p>' +
    '<div class="panel stack"><h2>Your code</h2><p class="small">If ' + esc(N(other(k))) + ' uses another phone, send this so they can add you.</p><div class="code">' + code + '</div><button class="btn ghost" data-act="copy" data-code="' + code + '">Copy code</button></div>' +
    '<button class="btn" data-act="resultDone">Continue</button>';
}
function mapSVG(keys) {
  var W = 340, pad = 44, inner = W - pad * 2;
  var pos = function (x) { return pad + 18 + (x - 1) / 4 * (inner - 36); };
  var mid = pad + inner / 2;
  var q = function (x, y, t) { return '<text x="' + x + '" y="' + y + '" text-anchor="middle" font-size="13" font-weight="700" fill="var(--muted)">' + t + '</text>'; };
  var shown = keys.filter(function (k) { return S.results[k]; });
  var body = shown.map(function (k) {
    var p = S.results[k], cx = pos(p.v), cy = W - pos(p.a);
    var label = (isMe(k) ? "You" : N(k)) + ", " + STYLES[styleOf(p)].name.toLowerCase() + ". Tap to see what this means.";
    return '<g class="dot" data-act="dotInfo" data-k="' + k + '" role="button" tabindex="0" aria-label="' + esc(label) + '">' +
      '<circle class="pulse" cx="' + cx + '" cy="' + cy + '" r="12" fill="' + COLOR(k) + '"/>' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="22" fill="transparent"/>' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="12" fill="' + COLOR(k) + '" stroke="var(--surface)" stroke-width="3"/></g>';
  }).join("");
  var legend = shown.map(function (k) {
    return '<button class="legend" data-act="dotInfo" data-k="' + k + '"><span class="sw" style="background:' + COLOR(k) + '"></span>' + esc(isMe(k) ? N(k) + " (you)" : N(k)) + '</button>';
  }).join("");
  return '<svg class="map" viewBox="0 0 ' + W + ' ' + W + '" role="group" aria-label="Attachment map: worry about closeness goes up, need for space goes right">' +
    '<rect x="' + pad + '" y="' + pad + '" width="' + inner + '" height="' + inner + '" rx="12" fill="var(--sunk)"/>' +
    '<line x1="' + mid + '" y1="' + pad + '" x2="' + mid + '" y2="' + (W - pad) + '" stroke="var(--line)" stroke-width="2"/>' +
    '<line x1="' + pad + '" y1="' + mid + '" x2="' + (W - pad) + '" y2="' + mid + '" stroke="var(--line)" stroke-width="2"/>' +
    q(pad + inner / 4, pad - 12, "Anxious") + q(pad + inner * 3 / 4, pad - 12, "Fearful") +
    q(pad + inner / 4, W - pad + 22, "Secure") + q(pad + inner * 3 / 4, W - pad + 22, "Avoidant") +
    '<text x="' + (W / 2) + '" y="' + (W - 4) + '" text-anchor="middle" font-size="12" fill="var(--muted)">Need for space →</text>' +
    '<text x="14" y="' + (W / 2) + '" text-anchor="middle" font-size="12" fill="var(--muted)" transform="rotate(-90 14 ' + (W / 2) + ')">Worry about closeness →</text>' +
    body + '</svg>' +
    '<div class="legendrow">' + legend + '</div>' +
    '<p class="small" style="text-align:center;margin-top:4px">Tap a dot to see what it means</p>';
}

var DOT_MEANING = {
  anxious: "When closeness feels shaky, you tend to reach for more of it: checking in, explaining, wanting reassurance.",
  avoidant: "When closeness gets intense, you tend to turn feelings down and need some space to feel okay.",
  fearful: "You want closeness and feel wary of it at the same time, so you may reach and then pull back.",
  secure: "Closeness and space both feel mostly okay. You can ask for what you need and give room."
};
var DOT_MEANING_THEM = {
  anxious: "When closeness feels shaky, they tend to reach for more of it: checking in, explaining, wanting reassurance.",
  avoidant: "When closeness gets intense, they tend to turn feelings down and need some space to feel okay.",
  fearful: "They want closeness and feel wary of it at the same time, so they may reach and then pull back.",
  secure: "Closeness and space both feel mostly okay for them. They can ask for what they need and give room."
};
function dotInfo(k) {
  var p = S.results[k]; if (!p) return;
  var sk = styleOf(p), s = STYLES[sk];
  var lean = Math.max(Math.abs(p.a - 3), Math.abs(p.v - 3));
  var strength = lean < 0.5 ? "a light lean, close to the middle" : lean < 1.2 ? "a clear lean" : "a strong lean";
  var you = isMe(k);
  var level = function (x) { return x <= 2 ? "low" : x <= 3 ? "moderate" : x <= 4 ? "high" : "very high"; };
  var html =
    '<p class="small">' + esc(you ? "You" : N(k)) + '</p>' +
    '<h2>' + s.name + '</h2>' +
    '<p>' + (you ? "You’re in" : esc(N(k)) + " is in") + ' the ' + s.name.toLowerCase() + ' corner, with ' + strength + '.</p>' +
    '<p>' + esc((you ? DOT_MEANING : DOT_MEANING_THEM)[sk]) + '</p>' +
    '<p class="small">Worry about closeness: ' + level(p.a) + ' (' + p.a + ' of 5). Need for space: ' + level(p.v) + ' (' + p.v + ' of 5).</p>' +
    '<p class="small">This is where things are now, not who anyone is forever.</p>' +
    '<button class="btn" data-sheet="close">Got it</button>';
  sheet(html);
}
function sheet(html) {
  var old = document.querySelector(".sheetwrap"); if (old) old.remove();
  var w = document.createElement("div");
  w.className = "sheetwrap";
  w.innerHTML = '<div class="sheet" role="dialog" aria-modal="true">' + html + '</div>';
  document.body.appendChild(w);
  var close = function () { w.remove(); document.removeEventListener("keydown", key); };
  var key = function (e) { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", key);
  w.addEventListener("click", function (e) { if (e.target === w || e.target.closest("[data-sheet=close]")) close(); });
  var b = w.querySelector("[data-sheet=close]"); if (b) b.focus();
}

/* Styles for the map dots and info sheet live here so styles.css doesn’t need to change. */
(function () {
  var css = '.dot{cursor:pointer;outline:none}' +
    '.dot:focus-visible circle:last-child{stroke:var(--focus);stroke-width:4}' +
    '.dot .pulse{transform-box:fill-box;transform-origin:center;animation:hwcPulse 2s ease-out infinite}' +
    '@keyframes hwcPulse{0%{transform:scale(1);opacity:.55}100%{transform:scale(2.6);opacity:0}}' +
    '@media (prefers-reduced-motion:reduce){.dot .pulse{animation:none;opacity:.25;transform:scale(1.6)}}' +
    '.legendrow{display:flex;justify-content:center;gap:10px;flex-wrap:wrap;margin-top:8px}' +
    '.legend{display:inline-flex;align-items:center;gap:8px;border:1.5px solid var(--line);background:transparent;border-radius:999px;padding:8px 14px;min-height:44px;font-weight:700;font-size:15px;cursor:pointer;color:var(--ink)}' +
    '.legend .sw{width:14px;height:14px;border-radius:50%;flex:none}' +
    '.sheetwrap{position:fixed;inset:0;z-index:30;background:rgba(10,12,24,.45);display:flex;align-items:flex-end;justify-content:center}' +
    '.sheet{background:var(--surface);color:var(--ink);width:100%;max-width:520px;border-radius:20px 20px 0 0;padding:22px 22px calc(22px + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;gap:12px;max-height:85vh;overflow:auto}' +
    '@media (min-width:600px){.sheetwrap{align-items:center}.sheet{border-radius:20px}}';
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
})();

function sideFor(k) {
  var s = st(k); if (s) return s.side;
  var o = st(other(k)); if (o) return o.side === "reach" ? "pull" : "reach";
  return k === ME() ? "reach" : "pull";
}
function vMoments() {
  var me = ME(), pt = other(me);
  if (!ui.lens) ui.lens = me;
  var lens = ui.lens, ls = st(lens), side = sideFor(lens);
  var lab = function (k) {
    var s = st(k);
    return (isMe(k) ? "Me" : esc(N(k))) + '<span class="sub">' + (s ? s.nick : (sideFor(k) === "reach" ? "The one who reaches" : "The one who pulls away")) + '</span>';
  };
  var notes = [];
  if (!S.results.p1 || !S.results.p2) notes.push("This gets more accurate once you’ve both checked in.");
  if (ls && ls.name === "Fearful") notes.push(N(lens) + " leans fearful, so both sides of each moment can fit. This shows the pulling-away side.");
  if (ls && ls.name === "Secure") notes.push(N(lens) + " leans secure, so these are milder versions of what may show up under stress.");
  if (S.results.p1 && S.results.p2 && sideFor("p1") === sideFor("p2")) notes.push("You two lean the same way, so both views look alike.");
  var sc = SCENES.filter(function (x) { return x.id === ui.scene; })[0][side];
  var who = nm(lens), target = nm(other(lens));
  return '<div class="stack tight"><h1>Same fear, opposite moves</h1><p class="lead">When closeness feels uncertain, some of us reach harder. Others turn feelings down and need space. Both are trying to stay safe.</p></div>' +
    '<div><p style="font-weight:700;margin-bottom:8px">Pick a moment</p><div class="chips">' +
      SCENES.map(function (s) { return '<button class="chip" data-act="scene" data-s="' + s.id + '" aria-pressed="' + (s.id === ui.scene) + '">' + esc(s.label) + '</button>'; }).join("") + '</div></div>' +
    '<div><p style="font-weight:700;margin-bottom:8px">See it through</p><div class="switch">' +
      '<button class="' + me + '" data-act="lens" data-k="' + me + '" aria-pressed="' + (lens === me) + '">' + lab(me) + '</button>' +
      '<button class="' + pt + '" data-act="lens" data-k="' + pt + '" aria-pressed="' + (lens === pt) + '">' + lab(pt) + '</button></div>' +
      (notes.length ? '<p class="small" style="margin-top:8px">' + esc(notes.join(" ")) + '</p>' : '') + '</div>' +
    '<div class="panel"><span class="tag ' + lens + '">' + esc(N(lens)) + '’s side</span>' +
      '<div class="sect" style="margin-top:10px"><h3>What’s happening in ' + esc(who) + '</h3><p>' + esc(sc.inside) + '</p></div>' +
      '<div class="sect"><h3>How it can land on ' + esc(target) + '</h3><p>' + esc(sc.lands) + '</p></div>' +
      '<div class="sect"><h3>One thing for ' + esc(who) + '</h3><p>' + esc(sc.self) + '</p></div>' +
      '<div class="sect"><h3>One thing for us</h3><p>' + esc(sc.us) + '</p></div></div>' +
    '<div class="panel stack tight"><h2>The loop</h2><p>One reaches. The other feels pressure and pulls back. The distance feels like rejection, so the reaching grows, and the pulling back grows too.</p>' +
      '<p style="font-family:Literata,Georgia,serif;font-size:19px">The cycle is the problem, not either person.</p>' +
      '<p class="small">The core idea of Emotionally Focused Therapy, from Dr. Sue Johnson.</p></div>' +
    '<button class="btn ghost" data-act="logFromMoment">Log a moment like this</button>';
}

function movesList() {
  if (!S.results.p1 || !S.results.p2) return null;
  var pr = PAIRS[pairKey(styleOf(S.results.p1), styleOf(S.results.p2))];
  var ours = TOGETHER.concat([pr.move]).map(function (m, k) { return { id: "us-" + k, t: m }; });
  var p1 = st("p1").moves.map(function (m, k) { return { id: "p1-" + k, t: m }; });
  var p2 = st("p2").moves.map(function (m, k) { return { id: "p2-" + k, t: m }; });
  return { p1: p1, p2: p2, us: ours, pair: pr };
}
function movesProgress() {
  var m = movesList(); if (!m) return { done: 0, total: 0, pct: 0 };
  var all = m.p1.concat(m.p2, m.us), done = all.filter(function (o) { return S.checks[o.id]; }).length;
  return { done: done, total: all.length, pct: done / all.length * 100 };
}
function vUs() {
  var me = ME(), pt = other(me);
  if (!S.results.p1 || !S.results.p2) {
    return '<h1>This fills in when you’re both in</h1><p class="lead">' + (S.results[me] ? 'You’re in. Add ' + esc(N(pt)) + ' on the Check-in tab.' : 'Start with the check-in. It takes about two minutes each.') + '</p>' +
      '<button class="btn" data-act="goConnect" data-t="check">Go to check-in</button>';
  }
  if (!ui.usView) ui.usView = me;
  var v = ui.usView, t = other(v), sv = st(v), stt = st(t), m = movesList(), mp = movesProgress();
  var ck = function (list) { return list.map(function (o) { return '<label class="check"><input type="checkbox" data-act="moveCheck" data-id="' + o.id + '"' + (S.checks[o.id] ? ' checked' : '') + '><span>' + esc(o.t) + '</span></label>'; }).join(""); };
  var I = isMe(v) ? "I" : esc(N(v));
  var verb = isMe(v) ? sv.move : sv.move.replace(/^reach/, "reaches").replace(/^go /, "goes ").replace(/ need /, " needs ").replace(/pull back/, "pulls back").replace(/^stay/, "stays");
  return '<h1>' + esc(N("p1")) + ' and ' + esc(N("p2")) + '</h1>' +
    '<div class="panel">' + mapSVG(["p1", "p2"]) + '</div>' +
    trendPanel() +
    '<div class="panel stack tight"><h2>How you weave together</h2><p>' + esc(m.pair.text) + '</p></div>' +
    '<div class="panel stack tight"><h2>Where it comes from</h2>' +
      '<div><span class="tag p1">' + esc(N("p1")) + '</span><p style="margin-top:6px">' + esc(st("p1").roots) + '</p></div>' +
      '<div><span class="tag p2">' + esc(N("p2")) + '</span><p style="margin-top:6px">' + esc(st("p2").roots) + '</p></div>' +
      '<p class="small">Patterns that started as protection can soften with time and safety.</p></div>' +
    '<div><p style="font-weight:700;margin-bottom:8px">See it through</p><div class="switch">' +
      '<button class="' + me + '" data-act="usView" data-k="' + me + '" aria-pressed="' + (v === me) + '">My eyes</button>' +
      '<button class="' + pt + '" data-act="usView" data-k="' + pt + '" aria-pressed="' + (v === pt) + '">' + esc(N(pt)) + '’s eyes</button></div></div>' +
    '<div class="panel">' +
      '<div class="sect"><h3>Under stress</h3><p>' + I + ' ' + verb + '.</p></div>' +
      '<div class="sect"><h3>How that can land on ' + esc(nm(t)) + '</h3><p>' + esc(sv.lands) + '</p></div>' +
      '<div class="sect"><h3>What helps ' + esc(nm(t)) + '</h3><p>' + esc(stt.helps) + '</p></div>' +
      '<div class="sect"><h3>What helps ' + esc(nm(v)) + '</h3><p>' + esc(sv.helps) + '</p></div></div>' +
    '<div class="panel stack tight"><h2>Small moves</h2>' +
      '<div class="meter"><div class="bar"><i style="width:' + mp.pct + '%"></i></div><span class="small">' + mp.done + ' of ' + mp.total + ' this week</span></div>' +
      '<h3 style="margin-top:6px">For ' + esc(N(v)) + '</h3>' + ck(m[v]) +
      '<h3 style="margin-top:6px">For both of you</h3>' + ck(m.us) +
      '<p class="small">Pick one. Doing it once counts. Flip above to see ' + esc(N(t)) + '’s moves.</p>' +
      '<button class="btn ghost" data-act="newWeek">Start a new week</button></div>' +
    '<p class="small">A quick reflection based on attachment research, not a diagnosis. To go deeper: <em>Attached</em> by Levine and Heller, and <em>Hold Me Tight</em> by Dr. Sue Johnson.</p>';
}

/* ================= native helpers ================= */
var isStandalone = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
var isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
var deferredInstall = null;
window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); deferredInstall = e; if (ui.view === "prep") render(); });
window.addEventListener("appinstalled", function () { deferredInstall = null; });
if (navigator.storage && navigator.storage.persist) { try { navigator.storage.persist(); } catch (e) {} }
window.addEventListener("scroll", function () {
  var h = document.querySelector("header.top"); if (h) h.classList.toggle("scrolled", window.scrollY > 4);
}, { passive: true });
function tap() { try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) {} }

function installCard() {
  var hidden = false; try { hidden = localStorage.getItem(KEY + "-installhint") === "1"; } catch (e) {}
  if (isStandalone || hidden) return "";
  var body;
  if (isIOS) {
    body = '<p>Add Toward to your Home Screen so it opens full screen like an app and keeps your notes safe.</p>' +
      '<p class="small">In Safari, tap <span class="kbd" aria-label="Share"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span> Share, then <strong>Add to Home Screen</strong>. If you see <strong>Open as Web App</strong>, leave it on.</p>';
  } else if (deferredInstall) {
    body = '<p>Install Toward so it opens full screen like an app and keeps your notes safe.</p><button class="btn" data-act="installNow">Install app</button>';
  } else {
    body = '<p>Install Toward from your browser’s menu: look for <strong>Install app</strong> or <strong>Add to Home screen</strong>.</p>';
  }
  return '<div class="panel install install-card"><div class="mk"><img src="icons/icon-192.png" alt=""></div><div class="grow"><h2 style="font-size:19px">Make it an app</h2>' + body +
    '<button class="link" data-act="installHide" style="align-self:flex-start">Not now</button></div></div>';
}

function lastCheck(k) {
  var h = (S.history || []).filter(function (x) { return x.who === k && !x.deleted; }).sort(function (a, b) { return a.at - b.at; });
  return h.length ? h[h.length - 1] : null;
}
function checkinNudge() {
  if (!S.results.p1 || !S.results.p2) return "";
  var due = ["p1", "p2"].filter(function (k) { var l = lastCheck(k); return !l || now() - l.at > 28 * 24 * 3600 * 1000; });
  if (!due.length) return "";
  var names = due.map(function (k) { return N(k); }).join(" and ");
  return '<div class="panel stack tight"><h2 style="font-size:19px">Time for a monthly check-in</h2>' +
    '<p>It’s been about a month for ' + esc(names) + '. Retaking it every few weeks is how you’ll see things move.</p>' +
    '<button class="btn ghost" data-act="goConnect" data-t="check">Go to check-in</button></div>';
}

/* Check-in history chart */
function shortDate(ts) { return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" }); }
function trendSVG(k) {
  var h = (S.history || []).filter(function (x) { return x.who === k && !x.deleted; }).sort(function (a, b) { return a.at - b.at; });
  if (h.length < 2) return null;
  var W = 320, H = 170, L = 30, R = 12, T = 12, B = 28;
  var x = function (i) { return L + (h.length === 1 ? 0 : i * (W - L - R) / (h.length - 1)); };
  var y = function (v) { return T + (5 - v) / 4 * (H - T - B); };
  var grid = [1, 2, 3, 4, 5].map(function (v) {
    return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="var(--line)" stroke-width="1"/>' +
      '<text x="' + (L - 8) + '" y="' + (y(v) + 4) + '" font-size="11" text-anchor="end" fill="var(--muted)">' + v + '</text>';
  }).join("");
  var line = function (key, dash) {
    var d = h.map(function (p, i) { return (i ? "L" : "M") + x(i).toFixed(1) + " " + y(p[key]).toFixed(1); }).join(" ");
    var dots = h.map(function (p, i) { return '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(p[key]).toFixed(1) + '" r="3.5" fill="' + (dash ? "var(--muted)" : COLOR(k)) + '"/>'; }).join("");
    return '<path d="' + d + '" fill="none" stroke="' + (dash ? "var(--muted)" : COLOR(k)) + '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"' + (dash ? ' stroke-dasharray="5 5"' : '') + '/>' + dots;
  };
  var labels = '<text x="' + L + '" y="' + (H - 8) + '" font-size="11" fill="var(--muted)">' + shortDate(h[0].at) + '</text>' +
    '<text x="' + (W - R) + '" y="' + (H - 8) + '" font-size="11" text-anchor="end" fill="var(--muted)">' + shortDate(h[h.length - 1].at) + '</text>';
  return '<svg class="trend" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(N(k)) + '’s check-in scores over time">' + grid + line("v", true) + line("a", false) + labels + '</svg>';
}
function trendWords(k) {
  var h = (S.history || []).filter(function (x) { return x.who === k && !x.deleted; }).sort(function (a, b) { return a.at - b.at; });
  if (!h.length) return "";
  if (h.length === 1) return "One check-in so far (" + shortDate(h[0].at) + "). Retake in about a month to start a trend.";
  var f = h[0], l = h[h.length - 1];
  var dir = function (d, name) { return Math.abs(d) < 0.15 ? name + " about the same" : name + (d < 0 ? " down " : " up ") + Math.abs(d).toFixed(1); };
  return "Since " + shortDate(f.at) + ": " + dir(l.a - f.a, "worry") + ", " + dir(l.v - f.v, "need for space") + ". Lower over time means more settled.";
}
function trendPanel() {
  var parts = ["p1", "p2"].map(function (k) {
    var svg = trendSVG(k), words = trendWords(k);
    if (!words) return "";
    return '<div class="stack tight"><span class="tag ' + k + '" style="align-self:flex-start">' + esc(N(k)) + '</span>' +
      (svg ? svg + '<div class="keyrow"><span style="color:' + COLOR(k) + '"><i></i>Worry about closeness</span><span><i class="dash"></i>Need for space</span></div>' : '') +
      '<p class="small">' + esc(words) + '</p></div>';
  }).join("");
  return '<div class="panel stack"><h2>Over time</h2>' + parts +
    '<button class="btn ghost" data-act="goConnect" data-t="check">Retake the check-in</button></div>';
}

/* Copy for Notion */
function fmtLong(d) { return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }); }
function notionSummary(range) {
  var end = new Date(), start;
  if (range === "session") { start = new Date(sinceTs()); }
  else { start = new Date(); start.setDate(start.getDate() - 6); }
  start.setHours(0, 0, 0, 0);
  var s0 = start.getTime(), sYmd = ymd(start), eYmd = ymd(end);
  var entries = live(S.log).filter(function (x) { return x.at >= s0; }).sort(function (a, b) { return a.at - b.at; });
  var counts = {}; entries.forEach(function (x) { counts[x.tag] = (counts[x.tag] || 0) + 1; });
  var sessions = live(S.sessions).filter(function (s) { return s.date >= sYmd && s.date <= eYmd; }).sort(function (a, b) { return a.date.localeCompare(b.date); });
  var sIds = sessions.map(function (s) { return s.id; });
  var fus = live(S.followups).filter(function (f) { return !f.done || sIds.indexOf(f.sessionId) >= 0; });
  var mp = movesProgress();
  var L = [];
  L.push("**For the Notion row**");
  L.push("Week of: " + fmtLong(start));
  if (mp.total) L.push("Small moves done: " + mp.done + " · Small moves total: " + mp.total);
  L.push("Something good: " + (counts.win || 0) + " · Bids: " + (counts.bid || 0) + " · Hit the loop: " + (counts.loop || 0) + " · Repairs: " + (counts.repair || 0) + " · Hard moments: " + (counts.hard || 0) + " · Skill practices: " + (counts.practice || 0));
  var prac = entries.filter(function (x) { return x.tag === "practice"; });
  L.push("Practice minutes: " + practiceMinutes(prac));
  L.push("Session this week: " + (sessions.length ? "Yes (" + sessions.map(function (s) { return fmtDate(s.date); }).join(", ") + ")" : "No"));
  var sc = ["p1", "p2"].filter(function (k) { return S.results[k]; }).map(function (k) { return N(k) + " worry: " + S.results[k].a + " · " + N(k) + " space: " + S.results[k].v; });
  if (sc.length) L.push(sc.join(" · "));
  L.push("");
  if (sessions.length) {
    L.push("## Sessions");
    sessions.forEach(function (s) {
      L.push("### " + fmtDate(s.date));
      if (s.worked) L.push("**What we worked on:** " + s.worked.replace(/\n+/g, " "));
      if (s.notes) { L.push(""); L.push(s.notes.trim()); }
      L.push("");
    });
  }
  if (fus.length) {
    L.push("## Follow-ups");
    fus.forEach(function (f) { L.push("- [" + (f.done ? "x" : " ") + "] " + f.text + " (" + (f.owner === "both" ? "Both" : N(f.owner)) + ")"); });
    L.push("");
  }
  if (prac.length) {
    L.push("## Skills practice");
    prac.forEach(function (x) {
      L.push("- **" + fmtDate(ymd(new Date(x.at))) + "** · " + N(x.who) + " · " + practiceName(x) + (x.seconds ? " · " + fmtMin(x.seconds) : "") + (x.helpful != null ? " · helpful " + x.helpful + "/5" : "") + (x.short ? ": " + x.short : "") + (x.noticed ? " (noticed: " + x.noticed.replace(/\n+/g, " ") + ")" : ""));
    });
    L.push("");
  }
  var other = entries.filter(function (x) { return x.tag !== "practice"; });
  if (other.length) {
    L.push("## Log");
    other.forEach(function (x) { L.push("- **" + fmtDate(ymd(new Date(x.at))) + "** · " + N(x.who) + " · " + tagLabel(x.tag) + ": " + x.text.replace(/\n+/g, " ")); });
    L.push("");
  }
  var lines = ["p1", "p2"].map(function (k) {
    var p = S.prep[k] || {}, bits = [];
    if (p.appreciate) bits.push("Appreciated: " + p.appreciate);
    if (p.hard) bits.push("Hard: " + p.hard);
    if (p.bring) bits.push("Bring up: " + p.bring);
    return bits.length ? "**" + N(k) + ":** " + bits.join(" · ") : "";
  }).filter(Boolean);
  if (lines.length) { L.push("## Our three lines"); lines.forEach(function (x) { L.push(x); L.push(""); }); }
  L.push("## Notes");
  L.push("**" + N("p1") + ":** ");
  L.push("");
  L.push("**" + N("p2") + ":** ");
  return L.join("\n");
}
function openNotion() {
  var r = ui.notionRange || "week";
  var text = notionSummary(r);
  sheet('<h2>Copy for Notion</h2>' +
    '<div class="seg"><button data-act="notionRange" data-r="week" aria-pressed="' + (r === "week") + '">Past 7 days</button><button data-act="notionRange" data-r="session" aria-pressed="' + (r === "session") + '">Since last session</button></div>' +
    '<textarea id="notionText" class="preview" readonly aria-label="Summary to paste into Notion">' + esc(text) + '</textarea>' +
    '<p class="small">In Notion, open Weekly check-ins, tap New, and paste into the page. Copy the numbers under “For the Notion row” into the matching columns.</p>' +
    '<button class="btn" data-act="notionCopy">Copy</button>' +
    (navigator.share ? '<button class="btn ghost" data-act="notionShare">Share to the Notion app</button>' : '') +
    '<button class="btn ghost" data-sheet="close">Done</button>');
}
function openCopySheet(title, text, hint) {
  sheet('<h2>' + esc(title) + '</h2>' +
    '<textarea id="notionText" class="preview" readonly aria-label="Text to paste into Notion">' + esc(text) + '</textarea>' +
    '<p class="small">' + esc(hint) + '</p>' +
    '<button class="btn" data-act="notionCopy">Copy</button>' +
    (navigator.share ? '<button class="btn ghost" data-act="notionShare">Share to the Notion app</button>' : '') +
    '<button class="btn ghost" data-sheet="close">Done</button>');
}
function copyText(t, btn) {
  var done = function () { btn.textContent = "Copied"; tap(); setTimeout(function () { if (btn.isConnected) btn.textContent = "Copy"; }, 1800); };
  var fallback = function () {
    var ta = $("notionText"); if (!ta) return;
    ta.removeAttribute("readonly"); ta.focus(); ta.select(); ta.setSelectionRange(0, ta.value.length);
    var ok = false; try { ok = document.execCommand("copy"); } catch (e) {}
    ta.setAttribute("readonly", "");
    if (ok) done(); else toast("Select the text and copy it by hand.");
  };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, fallback);
  else fallback();
}

/* In-app confirm, styled like a native alert */
function ask(msg, okLabel, onOk, onCancel) {
  var old = document.querySelector(".sheetwrap"); if (old) old.remove();
  var w = document.createElement("div");
  w.className = "sheetwrap";
  w.innerHTML = '<div class="sheet" role="alertdialog" aria-modal="true" aria-labelledby="askMsg"><p id="askMsg" style="font-size:18px">' + esc(msg) + '</p>' +
    '<button class="btn" data-ask="yes" style="background:var(--danger);color:var(--surface)">' + esc(okLabel) + '</button>' +
    '<button class="btn ghost" data-ask="no">Cancel</button></div>';
  document.body.appendChild(w);
  var close = function () { w.remove(); document.removeEventListener("keydown", key); };
  var key = function (e) { if (e.key === "Escape") { close(); if (onCancel) onCancel(); } };
  document.addEventListener("keydown", key);
  w.addEventListener("click", function (e) {
    var b = e.target.closest("[data-ask]");
    if (!b && e.target !== w) return;
    close();
    if (b && b.dataset.ask === "yes") onOk(); else if (onCancel) onCancel();
  });
  w.querySelector("[data-ask=no]").focus();
}

/* ================= skills (DBT coach, following the TheraHive course) ================= */
function skillIdx(id) {
  id = SKILL_ALIASES[id] || id;
  for (var i = 0; i < DBT_SKILLS.length; i++) if (DBT_SKILLS[i].id === id) return i;
  return -1;
}
function modOf(id) { return DBT_MODULES.filter(function (m) { return m.id === id; })[0] || DBT_MODULES[0]; }
function weekFrom(start) {
  if (!start) return 1;
  var days = Math.round((parseYmd(ymd()) - parseYmd(start)) / 86400000);
  return Math.floor(days / 7) + 1;
}
function courseWeek() { return weekFrom(S.course.start); }
/* Skills for the current course week (week 1 if the module hasn't started yet). */
function weekSkills() {
  var w = Math.max(1, courseWeek());
  return DBT_SKILLS.filter(function (s) { return s.mod === S.course.mod && s.wk === w; });
}
function curDeck() {
  if (ui.deck) return ui.deck;
  var m = S.course.mod === "mind" ? "concepts" : S.course.mod;
  return DBT_CARDS[m] ? m : "concepts";
}
function deckName(id) { var d = DBT_DECKS.filter(function (x) { return x.id === id; })[0]; return d ? d.name : "Mindfulness"; }
/* Deep links: #skills/<skill id>, #skills/week (this week's skill), #skills/cards */
function openDeep(sub) {
  ui.deep = true; ui.skillsTab = "skills"; ui.skill = null;
  if (sub === "cards") { ui.skillsTab = "cards"; return; }
  if (sub === "ws") { ui.skillsTab = "ws"; ui.wsEntry = null; return; }
  if (sub === "checkin") { ui.ci = { ans: {}, ctx: "" }; ui.skillsTab = "checkin"; ui.ciStep = 0; return; }
  if (sub === "week") {
    ui.mod = S.course.mod;
    var ws = weekSkills().filter(function (k) { return !/-(intro|block|goals)$/.test(k.id); });
    if (ws.length === 1) ui.skill = skillIdx(ws[0].id);
    return;
  }
  var i = skillIdx(sub);
  if (i >= 0) { ui.skill = i; ui.mod = DBT_SKILLS[i].mod; }
}
/* Timed practice: the timer is based on clock time, so it stays right if the phone locks or the app goes to the background. */
var TARGETS = [60, 180, 300, 600];
var ticker = null, wakeLock = null, audioCtx = null;
function stopSkillTimer() {} // kept for render(); the practice timer runs independently of screens

function fmtClock(sec) { sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 60) + ":" + pad2(sec % 60); }
function fmtMin(sec) { var m = sec / 60; return m < 1 ? Math.max(1, Math.round(sec)) + " sec" : (Math.round(m * 2) / 2).toString().replace(/\.0$/, "") + " min"; }
function practices(since) { return live(S.log).filter(function (x) { return x.tag === "practice" && x.at >= (since || 0); }); }
function practiceName(x) {
  if (x.kind === "cards") return "Flashcards: " + deckName(x.deck);
  var i = skillIdx(x.skill);
  return i >= 0 ? DBT_SKILLS[i].name : "Skill practice";
}
function practiceCount(id) { return practices(now() - 7 * 24 * 3600 * 1000).filter(function (x) { return (SKILL_ALIASES[x.skill] || x.skill) === id; }).length; }
function practiceMinutes(list) { return Math.round(list.reduce(function (t, x) { return t + (x.seconds || 0); }, 0) / 60); }

/* ===== Learning that grows with you =====
   Each skill has a three-level practice ladder (SKILL_LEVELS and SKILL_LEARN in content.js).
   A person moves up as they log practice of that skill on this phone (LEVEL_AT), and can move up
   or back themselves (kept in the private space). Their "Helpful?" ratings steer the hints. */
var LEVEL_AT = [0, 3, 8];
function learnOf(s) { return (typeof SKILL_LEARN !== "undefined" && SKILL_LEARN[s.id]) || {}; }
function myPracticesOf(id) {
  var me = ME();
  return practices(0).filter(function (x) { return x.kind !== "cards" && (SKILL_ALIASES[x.skill] || x.skill) === id && (x.who || me) === me; })
    .sort(function (a, b) { return a.at - b.at; });
}
function skillLevel(id) {
  var list = myPracticesOf(id), n = list.length;
  var nat = n >= LEVEL_AT[2] ? 2 : n >= LEVEL_AT[1] ? 1 : 0;
  var ov = P.prefs.lvl ? P.prefs.lvl[id] : null, set = ov === 0 || ov === 1 || ov === 2;
  var lvl = set ? ov : nat;
  var rated = list.filter(function (x) { return typeof x.helpful === "number"; }).slice(-3);
  var avg = rated.length ? rated.reduce(function (t, x) { return t + x.helpful; }, 0) / rated.length : null;
  return { lvl: lvl, set: set, n: n, toNext: !set && lvl < 2 ? Math.max(0, LEVEL_AT[lvl + 1] - n) : 0, avg: avg, rated: rated.length };
}
/* The practice to suggest next: it rotates through the current level's list as practice gets logged. */
function nextPractice(s, L) {
  L = L || skillLevel(s.id);
  var items = (learnOf(s).levels || [])[L.lvl] || [];
  return items.length ? items[L.n % items.length] : "";
}
function setLvl(id, d) {
  var v = Math.max(0, Math.min(2, skillLevel(id).lvl + d));
  P.prefs.lvl = P.prefs.lvl || {}; P.prefs.lvl[id] = v; saveP(); render();
  toast("Level: " + SKILL_LEVELS[v].name);
}
/* A practice plan for each TheraHive week. Ticked tasks are kept on this phone only. */
function weekPlanBlock(m, w, open) {
  if (typeof DBT_WEEKS === "undefined") return "";
  var key = m + "-" + w, p = DBT_WEEKS[key]; if (!p) return "";
  var done = (P.prefs.wk && P.prefs.wk[key]) || {};
  var nDone = p.tasks.filter(function (_, i) { return done[i]; }).length;
  var count = '<span class="small" data-wkc="' + key + '">' + nDone + ' of ' + p.tasks.length + ' done</span>';
  var inner = '<p><strong>Goal:</strong> ' + H(p.goal) + '</p><div>' + p.tasks.map(function (t, i) {
    return '<label class="check"><input type="checkbox" data-act="weekTask" data-k="' + key + '" data-n="' + i + '"' + (done[i] ? ' checked' : '') + '><span>' + H(t) + '</span></label>';
  }).join("") + '</div>';
  if (open) return '<div class="weekplan stack tight"><div class="between"><span style="font-weight:700">This week’s practice plan</span>' + count + '</div>' + inner + '</div>';
  return '<details class="weekplan"><summary><span>Week ' + w + ' practice plan</span>' + count + '</summary><div class="stack tight">' + inner + '</div></details>';
}
function learnBlock(s, L) {
  var lr = learnOf(s).learn; if (!lr || !lr.length) return "";
  var body = lr.map(function (x) { return '<p>' + H(x) + '</p>'; }).join("");
  if (L.n < LEVEL_AT[1]) return '<div class="panel learn stack tight"><h2 style="font-size:19px">Understand it</h2>' + body + '</div>';
  return '<details class="panel more learn"><summary>Understand it</summary><div class="stack tight">' + body + '</div></details>';
}
function tableBlock(t) {
  if (!t) return "";
  return '<div class="panel stack tight"><h2 style="font-size:19px">' + esc(t.title) + '</h2><div class="tablewrap"><table class="pairs"><thead><tr>' +
    t.head.map(function (h) { return '<th scope="col">' + esc(h) + '</th>'; }).join("") + '</tr></thead><tbody>' +
    t.rows.map(function (r) { return '<tr>' + r.map(function (c, j) { return j ? '<td>' + esc(c) + '</td>' : '<th scope="row">' + esc(c) + '</th>'; }).join("") + '</tr>'; }).join("") +
    '</tbody></table></div>' + (t.note ? '<p class="small">' + esc(t.note) + '</p>' : '') + '</div>';
}
function ladderBlock(s, L) {
  var lv = learnOf(s).levels; if (!lv) return "";
  var cur = SKILL_LEVELS[L.lvl];
  var status = L.n + ' practice' + (L.n === 1 ? '' : 's') + ' logged' +
    (L.toNext ? ', ' + L.toNext + ' more to reach ' + SKILL_LEVELS[L.lvl + 1].name : L.lvl === 2 && !L.set ? ', top level reached' : '') +
    (L.set ? '. You chose this level.' : '.');
  var note = '';
  if (L.rated >= 2 && L.avg <= 2) note = '<div class="note warn"><strong>This hasn’t felt very helpful lately.</strong> That’s useful to know. Look at “If it’s not working” below, go back to an easier practice, or bring it to your live session.</div>';
  else if (L.rated >= 2 && L.avg >= 4 && L.lvl < 2) note = '<div class="note"><strong>This is working for you.</strong> Ready for the next level? <button class="link" data-act="lvlUp" data-id="' + s.id + '">Move up to ' + esc(SKILL_LEVELS[L.lvl + 1].name) + '</button></div>';
  var rungs = lv.map(function (items, k) {
    var here = k === L.lvl;
    return '<details class="lvl' + (here ? ' here' : '') + '"' + (here ? ' open' : '') + '><summary><span>' + (k + 1) + '. ' + esc(SKILL_LEVELS[k].name) + '</span>' +
      (here ? '<span class="tag flag">You’re here</span>' : k < L.lvl ? '<span class="tag plain">Done</span>' : '') + '</summary>' +
      '<p class="small">' + esc(SKILL_LEVELS[k].hint) + '</p><ul class="ideas">' + items.map(function (x) { return '<li>' + H(x) + '</li>'; }).join("") + '</ul></details>';
  }).join("");
  return '<div class="panel ladder stack tight"><h2 style="font-size:19px">Your practice ladder</h2>' +
    '<div class="lvlbar" aria-hidden="true">' + [0, 1, 2].map(function (k) { return '<span' + (k <= L.lvl ? ' class="on"' : '') + '></span>'; }).join("") + '</div>' +
    '<p class="small"><strong>Level ' + (L.lvl + 1) + ' of 3: ' + esc(cur.name) + '.</strong> ' + esc(status) + '</p>' +
    '<div class="nextp"><span class="lab">Your next practice</span><p>' + H(nextPractice(s, L)) + '</p><p class="small">Do it, then log it below. The next suggestion changes each time you log.</p></div>' +
    note + '<div>' + rungs + '</div>' +
    '<div class="row">' + (L.lvl > 0 ? '<button class="btn ghost" data-act="lvlDown" data-id="' + s.id + '">Back a level</button>' : '<span></span>') +
      (L.lvl < 2 ? '<button class="btn ghost" data-act="lvlUp" data-id="' + s.id + '">Move up a level</button>' : '<span></span>') + '</div>' +
    (L.set ? '<button class="link" data-act="lvlAuto" data-id="' + s.id + '" style="align-self:center">Let my practice set the level again</button>' : '') +
    '<p class="small">You move up as you log this skill: ' + esc(SKILL_LEVELS[1].name) + ' after ' + LEVEL_AT[1] + ' practices, ' + esc(SKILL_LEVELS[2].name) + ' after ' + LEVEL_AT[2] + '. Your “Helpful?” ratings shape the tips here.</p></div>';
}
function stuckBlock(s, L) {
  var st = learnOf(s).stuck; if (!st || !st.length) return "";
  var open = L.rated >= 2 && L.avg <= 2;
  return '<details class="panel more"' + (open ? ' open' : '') + '><summary>If it’s not working</summary><ul class="ideas">' +
    st.map(function (x) { return '<li>' + H(x) + '</li>'; }).join("") + '</ul></details>';
}
function levelsPanel() {
  var rows = [];
  DBT_SKILLS.forEach(function (s, i) { var L = skillLevel(s.id); if (L.n || L.set) rows.push({ s: s, i: i, L: L }); });
  if (!rows.length) return "";
  rows.sort(function (a, b) { return b.L.lvl - a.L.lvl || b.L.n - a.L.n; });
  return '<div class="panel stack tight"><h2>Your skills</h2><p class="small">Where each skill stands, from your own practice on this phone. Tap one to see your next practice.</p>' + rows.map(function (r) {
    return '<button class="cardbtn" data-act="openSkill" data-i="' + r.i + '"><span class="between" style="width:100%"><span style="font-weight:700">' + r.s.ic + ' ' + esc(r.s.name) + '</span><span class="tag ' + (r.L.lvl === 2 ? 'flag' : 'plain') + '">' + esc(SKILL_LEVELS[r.L.lvl].name) + '</span></span>' +
      '<span class="small">' + r.L.n + ' practice' + (r.L.n === 1 ? '' : 's') + (r.L.avg != null ? ' · recent helpfulness ' + (Math.round(r.L.avg * 10) / 10) + ' of 5' : '') + '</span></button>';
  }).join("") + '</div>';
}

function chime() {
  try {
    if (!audioCtx) return;
    [0, 0.35].forEach(function (d) {
      var o = audioCtx.createOscillator(), g = audioCtx.createGain(), t = audioCtx.currentTime + d;
      o.type = "sine"; o.frequency.value = d ? 784 : 659;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
      o.connect(g); g.connect(audioCtx.destination); o.start(t); o.stop(t + 1.3);
    });
  } catch (e) {}
  try { if (navigator.vibrate) navigator.vibrate([80, 80, 80]); } catch (e) {}
}
function keepAwake(on) {
  try {
    if (on && "wakeLock" in navigator && !wakeLock) navigator.wakeLock.request("screen").then(function (l) { wakeLock = l; l.addEventListener("release", function () { wakeLock = null; }); }).catch(function () {});
    if (!on && wakeLock) { wakeLock.release(); wakeLock = null; }
  } catch (e) {}
}
document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible" && S.active) { keepAwake(true); tick(); } });

function startPractice(i) {
  var s = DBT_SKILLS[i];
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch (e) {}
  S.active = { skill: s.id, i: i, start: now(), target: ui.target || 60, chimed: false };
  save(); keepAwake(true); startTicker(); render(); tap();
}
function startTicker() { if (!ticker) ticker = setInterval(tick, 500); tick(); }
function tick() {
  var a = S.active, pill = document.getElementById("activePill");
  if (!a) { if (ticker) { clearInterval(ticker); ticker = null; } if (pill) pill.remove(); return; }
  var el = (now() - a.start) / 1000, left = a.target - el;
  if (left <= 0 && !a.chimed) { a.chimed = true; save(); chime(); toast("Goal reached. Keep going or finish."); }
  var out = $("timerOut"), arc = $("ringArc"), sub = $("timerSub");
  if (out) out.textContent = left > 0 ? fmtClock(left) : "+" + fmtClock(-left);
  if (arc) arc.style.strokeDashoffset = (119.4 * Math.max(0, left) / a.target).toFixed(1);
  if (sub) sub.textContent = left > 0 ? "Goal: " + fmtMin(a.target) + ". Elapsed " + fmtClock(el) + "." : "Goal reached. Total " + fmtClock(el) + ".";
  var onIt = ui.view === "skills" && (ui.skillsTab || "skills") === "skills" && ui.skill === a.i;
  if (onIt) { if (pill) pill.remove(); return; }
  if (!pill) {
    pill = document.createElement("button"); pill.id = "activePill"; pill.className = "activepill";
    pill.setAttribute("data-act", "openSkill"); pill.setAttribute("data-i", a.i);
    document.body.appendChild(pill);
  }
  pill.textContent = DBT_SKILLS[a.i].name + " · " + fmtClock(el);
}
function finishPractice() {
  var a = S.active; if (!a) return;
  var secs = Math.round((now() - a.start) / 1000);
  S.active = null; save(); keepAwake(false); tick(); render();
  openPracticeSheet({ kind: "skill", i: a.i, skill: a.skill, seconds: secs, at: a.start });
}
function cancelPractice() {
  ask("Stop this practice without logging it?", "Stop without logging", function () { S.active = null; save(); keepAwake(false); tick(); render(); });
}

function vSkills() {
  var t = ui.skillsTab || "skills";
  if (t === "checkin") return '<div class="stack">' + vCheckin() + '</div>';
  var body = t === "cards" ? vCards() : t === "history" ? vPracticeHistory() : t === "ws" ? (wsFind(ui.wsEntry) ? vWsEntry(wsFind(ui.wsEntry)) : vWsList()) :
    (ui.skill != null ? vSkill(ui.skill) : ui.patterns ? vPatterns() : vSkillList());
  return '<div class="stack">' +
    '<div class="seg four">' + [["skills", "Skills"], ["ws", "Worksheets"], ["cards", "Cards"], ["history", "History"]].map(function (o) {
      return '<button data-act="skillsTab" data-t="' + o[0] + '" aria-pressed="' + (t === o[0]) + '">' + o[1] + '</button>';
    }).join("") + '</div>' +
    body + '</div>';
}
function skillCard(s, i) {
  var n = practiceCount(s.id);
  return '<button class="cardbtn skillcard" data-act="openSkill" data-i="' + i + '"><span class="tile" aria-hidden="true">' + s.ic + '</span>' +
    '<span class="grow"><span style="font-weight:700">' + esc(s.name) + '</span><span class="clamp">' + H(s.one) + '</span>' +
    tagsRow(s, n) + '</span></button>';
}
function tagsRow(s, n) {
  var L = skillLevel(s.id);
  var tags = (n ? '<span class="tag flag">Practiced ' + n + '× this week</span>' : '') + (L.n || L.set ? '<span class="tag plain">' + esc(SKILL_LEVELS[L.lvl].name) + '</span>' : '');
  return tags ? '<span style="display:flex;gap:6px;flex-wrap:wrap">' + tags + '</span>' : '';
}
function browserNote() {
  if (!ui.deep || isStandalone) return '';
  return '<div class="banner small">You opened this in the browser. Read and practice here, then log it in the Toward app on your Home Screen so it saves to your history.' +
    (S.setup.p1 && S.setup.p2 ? '' : ' (This browser copy isn’t set up.)') + '</div>';
}
/* Of this week's skills, the one practiced least, with its next practice. */
function nextForYou(ws) {
  var best = null;
  ws.forEach(function (k) { var L = skillLevel(k.id); if (learnOf(k).levels && (!best || L.n < best.L.n)) best = { k: k, L: L }; });
  if (!best) return "";
  return '<button class="cardbtn nextfor" data-act="openSkill" data-i="' + skillIdx(best.k.id) + '"><span class="small" style="font-weight:700">Next for you · ' + esc(best.k.name) + ' · ' + esc(SKILL_LEVELS[best.L.lvl].name) + '</span><span>' + H(nextPractice(best.k, best.L)) + '</span></button>';
}
function thisWeekCard() {
  if (P.prefs.hideCourse) return '';
  var cm = modOf(S.course.mod), has = !!S.course.start, cw = courseWeek(), ws = weekSkills();
  var days = has ? Math.round((parseYmd(S.course.start) - parseYmd(ymd())) / 86400000) : 0;
  var head = !has ? cm.name + ' · Week 1' : cw < 1 ? cm.name + ' · starts ' + fmtDate(S.course.start) : cw > cm.weeks ? cm.name + ' · finished' : cm.name + ' · Week ' + cw + ' of ' + cm.weeks;
  var cards = ws.length ? '<div class="stack tight">' + ws.map(function (k) { return skillCard(k, skillIdx(k.id)); }).join("") + '</div>' : '<p class="small">Nothing listed for this week.</p>';
  var pw = !has || cw < 1 ? 1 : cw;
  if (pw <= cm.weeks) cards += nextForYou(ws) + weekPlanBlock(S.course.mod, pw, true);
  var body = !has ? '<p class="small">No start date yet. Add your week 1 date when you know it, and this card moves forward on its own every week. Until then, here’s a preview of week 1.</p>' + cards +
      '<button class="btn ghost" data-act="courseEdit">Add the week 1 date</button>' :
    cw < 1 ? '<p class="small">Starts in ' + days + ' day' + (days === 1 ? '' : 's') + '. Here’s a preview of week 1.</p>' + cards :
    cw > cm.weeks ? '<p>That module is done. Tap Change to pick your next one.</p>' : cards;
  return '<div class="panel thisweek stack tight"><div class="between"><span class="small" style="font-weight:700">This week in TheraHive</span><button class="link" data-act="courseEdit">Change</button></div>' +
    '<h2>' + esc(head) + '</h2>' + body + '</div>';
}
/* Search across every skill: name, summary, when to use, steps, ideas, related behaviors, keywords, and private moments. */
function plain(t) { return String(t || "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim(); }
function skillText(s) {
  var parts = [s.name, V(s.one), SKILL_WHEN[s.id], V(s.tryit), V(s.check), s.g, modOf(s.mod).name, SKILL_KEYWORDS[s.id]];
  (s.steps || []).forEach(function (st) { parts.push(st[1] + " " + V(st[2])); });
  (s.how || []).concat(s.ideas || []).forEach(function (x) { parts.push(V(x)); });
  var lr = learnOf(s);
  (lr.learn || []).concat(lr.stuck || []).forEach(function (x) { parts.push(V(x)); });
  (lr.levels || []).forEach(function (a) { a.forEach(function (x) { parts.push(V(x)); }); });
  DBT_BEHAVIORS.forEach(function (b) { if (b.skills.indexOf(s.id) >= 0) parts.push(b.name); });
  (P.scenes[s.id] || []).forEach(function (m) { parts.push(m.t + " " + (m.sign || "")); });
  return plain(parts.join(" "));
}
function searchSkills(q) {
  q = plain(q); if (!q) return [];
  var words = q.split(" "), squash = q.replace(/ /g, "");
  var out = [];
  DBT_SKILLS.forEach(function (s, i) {
    var name = plain(s.name), kw = plain(SKILL_KEYWORDS[s.id]), txt = skillText(s);
    var nameSq = name.replace(/ /g, "");
    var hit = function (w) { return txt.indexOf(w) >= 0; };
    if (!(words.every(hit) || nameSq.indexOf(squash) >= 0)) return;
    var score = 0;
    if (name === q || nameSq === squash) score += 100; else if (name.indexOf(q) === 0 || nameSq.indexOf(squash) === 0) score += 60; else if (nameSq.indexOf(squash) >= 0) score += 40;
    words.forEach(function (w) {
      if (name.indexOf(w) >= 0) score += 10;
      if (kw.indexOf(w) >= 0) score += 8;
      if (plain(SKILL_WHEN[s.id]).indexOf(w) >= 0) score += 4;
      if (plain(V(s.one)).indexOf(w) >= 0) score += 3;
    });
    out.push({ i: i, s: s, score: score });
  });
  return out.sort(function (a, b) { return b.score - a.score || a.i - b.i; });
}
function searchHTML(q) {
  if (!plain(q)) return "";
  var res = searchSkills(q), w = plain(q);
  var wsHits = DBT_WORKSHEETS.filter(function (x) { return plain(x.name + " " + x.intro).indexOf(w) >= 0; });
  if (!res.length && !wsHits.length) return '<p class="small">No skills match “' + esc(q.trim()) + '”. Try a feeling, a situation, or part of a name, like “anger,” “breathing,” or “ask.”</p>';
  return (res.length ? '<p class="small">' + res.length + ' skill' + (res.length === 1 ? '' : 's') + '</p><div class="stack tight">' + res.map(function (r) {
      var m = modOf(r.s.mod);
      return '<button class="cardbtn skillcard" data-act="openSkill" data-i="' + r.i + '"><span class="tile" aria-hidden="true">' + r.s.ic + '</span>' +
        '<span class="grow"><span style="font-weight:700">' + esc(r.s.name) + '</span><span class="small">' + esc(m.name) + (r.s.wk ? ' · Week ' + r.s.wk : '') + '</span><span class="clamp">' + H(r.s.one) + '</span></span></button>';
    }).join("") + '</div>' : '') +
    (wsHits.length ? '<h3 class="grouplab">Worksheets</h3><div class="stack tight">' + wsHits.map(function (x) {
      return '<button class="cardbtn skillcard" data-act="wsNew" data-w="' + x.id + '"><span class="tile" aria-hidden="true">' + x.ic + '</span><span class="grow"><span style="font-weight:700">' + esc(x.name) + '</span><span class="clamp">' + esc(x.intro) + '</span></span></button>';
    }).join("") + '</div>' : '');
}
function onSkillSearch(t) {
  ui.skillQ = t.value;
  if (curRoute) curRoute.skillQ = t.value;
  var r = $("skillResults"), b = $("skillBrowse");
  if (r) r.innerHTML = searchHTML(t.value);
  if (b) b.hidden = !!plain(t.value);
}
function vSkillList() {
  var wk = practices(now() - 7 * 24 * 3600 * 1000);
  var m = ui.mod || S.course.mod, mod = modOf(m), cw = courseWeek();
  var q = ui.skillQ || "";
  var html = browserNote() +
    '<button class="cibtn" data-act="ciStart"><span class="ciic" aria-hidden="true">🫧</span><span class="grow"><span class="cit">Check in</span><span class="cis">A few taps to find the skill for this moment</span></span><span aria-hidden="true" class="chev">›</span></button>' +
    '<div class="searchbox"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="m20 20-3.5-3.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' +
      '<input type="search" id="skillQ" value="' + esc(q) + '" placeholder="Search skills: DEAR MAN, breathing, anger…" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search" aria-label="Search DBT skills"></div>' +
    '<div id="skillResults" class="stack tight">' + searchHTML(q) + '</div>' +
    '<div id="skillBrowse" class="stack"' + (plain(q) ? ' hidden' : '') + '>' +
    (ui.deep ? '' : installCard()) + '<div class="stack tight"><h1>DBT skills</h1><p class="lead">Your pocket coach for the TheraHive course. On a busy day, one minute of “Try it now” is the whole practice.</p></div>' +
    thisWeekCard() +
    (wk.length ? '<button class="cardbtn" data-act="skillsTab" data-t="history"><span style="font-weight:700">This week: ' + practiceMinutes(wk) + ' min across ' + wk.length + ' practice' + (wk.length === 1 ? '' : 's') + '</span><span class="small">See your history</span></button>' : '') +
    '<div class="modtabs" role="group" aria-label="Module">' + DBT_MODULES.map(function (d) {
      return '<button class="chip" data-act="mod" data-m="' + d.id + '" aria-pressed="' + (d.id === m) + '"><span aria-hidden="true">' + d.ic + '</span> ' + esc(d.short) + '</button>';
    }).join("") + '</div>' +
    '<div class="stack tight"><h2>' + esc(mod.name) + '</h2><p class="small">' + esc(mod.one) + '</p></div>' +
    (m === "ie" ? '<button class="cardbtn skillcard" data-act="patterns"><span class="tile" aria-hidden="true">⚖️</span><span class="grow"><span style="font-weight:700">Short- and long-term consequences</span><span class="clamp">11 common behaviors: what each gives you now, and what it can cost over time.</span></span></button>' : '');
  var last = null;
  DBT_SKILLS.forEach(function (s, i) {
    if (s.mod !== m) return;
    var grp = s.wk ? "w" + s.wk : "x" + s.g;
    if (grp !== last) {
      if (last) html += '</div>';
      var now_ = s.wk && m === S.course.mod && s.wk === cw;
      html += '<h3 class="grouplab">' + (s.wk ? 'Week ' + s.wk : esc(s.g)) + (now_ ? ' <span class="tag flag">This week</span>' : '') + '</h3>' + (s.wk ? weekPlanBlock(m, s.wk, false) : '') + '<div class="skillgrid">';
      last = grp;
    }
    html += skillCard(s, i);
  });
  return html + '</div>' + vSkillsHow() + '</div>';
}
function timerBlock(i) {
  var a = S.active, mine = a && a.i === i;
  if (a && !mine) {
    return '<div class="timer"><p style="flex:1">A ' + esc(DBT_SKILLS[a.i].name) + ' practice is running.</p><button class="btn inline" data-act="openSkill" data-i="' + a.i + '">Open it</button></div>';
  }
  var ring = '<div class="ring" aria-hidden="true"><svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="19" fill="none" stroke="var(--line)" stroke-width="4"/><circle id="ringArc" cx="22" cy="22" r="19" fill="none" stroke="var(--b)" stroke-width="4" stroke-linecap="round" stroke-dasharray="119.4" stroke-dashoffset="' + (mine ? "0" : "119.4") + '" transform="rotate(-90 22 22)"/></svg></div>';
  if (mine) {
    return '<div class="timer">' + ring + '<div class="grow"><span class="t" id="timerOut" aria-live="off">' + fmtClock(a.target) + '</span><span class="small" id="timerSub"></span></div></div>' +
      '<button class="btn" data-act="finishPractice">Finish and log</button>' +
      '<button class="link" data-act="cancelPractice" style="align-self:center">Stop without logging</button>';
  }
  var tg = ui.target || 60;
  return '<div class="chips" role="group" aria-label="How long">' + TARGETS.map(function (t) { return '<button class="chip" data-act="target" data-s="' + t + '" aria-pressed="' + (t === tg) + '">' + (t / 60) + ' min</button>'; }).join("") + '</div>' +
    '<div class="timer">' + ring + '<div class="grow"><span class="t" id="timerOut">' + fmtClock(tg) + '</span><span class="small">The timer keeps going after the goal, so you can stay longer.</span></div></div>' +
    '<button class="btn" data-act="startPractice" data-i="' + i + '">Start</button>';
}
function vSkill(i) {
  var s = DBT_SKILLS[i], mod = modOf(s.mod);
  var same = []; DBT_SKILLS.forEach(function (k, j) { if (k.mod === s.mod) same.push(j); });
  var at = same.indexOf(i), pi = at > 0 ? same[at - 1] : null, ni = at < same.length - 1 ? same[at + 1] : null;
  var n = practiceCount(s.id), LV = skillLevel(s.id);
  var h2 = function (t) { return '<h2 style="font-size:19px">' + t + '</h2>'; };
  var mine = P.scenes[s.id] || [];
  var beh = DBT_BEHAVIORS.filter(function (b) { return b.skills.indexOf(s.id) >= 0; });
  var wsId = SKILL_WS[s.id], wsD = wsId ? wsDef(wsId) : null, link = SKILL_LINKS[s.id];
  var wsN = wsD ? live(P.ws).filter(function (e) { return e.w === wsId; }).length : 0;
  return browserNote() +
    '<div class="skilltop"><span class="tile big" aria-hidden="true">' + s.ic + '</span><div><p class="small" style="font-weight:700">' + esc(mod.name) + (s.wk ? ' · Week ' + s.wk : '') + '</p><h1>' + esc(s.name) + '</h1></div></div>' +
    '<p class="lead" style="color:var(--ink)">' + H(s.one) + '</p>' +
    (s.states ? '<div class="minds"><div><strong>Reasonable</strong><span>Cool, logic only</span></div><div class="wise"><strong>Wise</strong><span>Both</span></div><div><strong>Emotion</strong><span>Hot, urges</span></div></div>' : '') +
    learnBlock(s, LV) +
    (SKILL_WHEN[s.id] ? '<div class="panel when stack tight">' + h2("When to use it") + '<p>' + H(SKILL_WHEN[s.id]) + '</p></div>' : '') +
    (mine.length ? '<div class="panel mine stack tight">' + h2("My moments") + '<p class="small">Private to this phone. Real times this skill fits, and the signs it’s needed.</p>' +
      mine.map(function (m) {
        return '<div class="moment"><strong>' + H(m.t) + '</strong>' +
          (m.sign ? '<p><span class="lab">The signs</span>' + H(m.sign) + '</p>' : '') +
          (m.use ? '<p><span class="lab">Use it</span>' + H(m.use) + '</p>' : '') + '</div>';
      }).join("") + '</div>' : '') +
    (s.steps ? '<div class="panel stack tight">' + h2("The steps") + '<div class="steps">' + s.steps.map(function (st) {
      return '<div class="step"><span class="key" aria-hidden="true">' + esc(st[0]) + '</span><div><strong>' + esc(st[1]) + '</strong><p>' + H(st[2]) + '</p></div></div>';
    }).join("") + '</div></div>' : '') +
    (s.how ? '<div class="panel stack tight">' + h2(s.steps ? "Also" : "How to do it") + '<ol class="ideas">' + s.how.map(function (x) { return '<li>' + H(x) + '</li>'; }).join("") + '</ol></div>' : '') +
    tableBlock(s.table) +
    (s.script ? '<div class="panel stack tight">' + h2("Example") + '<p class="script">' + H(s.script) + '</p></div>' : '') +
    (s.caution ? '<p class="caution">' + H(s.caution) + '</p>' : '') +
    (beh.length ? '<div class="panel stack tight">' + h2("Short- and long-term") + '<p class="small">What this skill can replace: what each behavior gives you now, and what it can cost over time.</p>' +
      beh.map(behaviorRow).join("") + '<button class="link" data-act="patterns" style="align-self:flex-start">See all 11 behaviors</button></div>' : '') +
    '<div class="panel try stack tight">' + h2("Try it now") + '<p>' + H(s.tryit) + '</p>' + timerBlock(i) + '</div>' +
    (wsD ? '<button class="btn" data-act="wsNew" data-w="' + wsD.id + '">' + esc(wsD.ic) + ' Fill out: ' + esc(wsD.name) + '</button>' +
      (wsN ? '<button class="link" data-act="wsShowType" data-w="' + wsD.id + '" style="align-self:center">' + wsN + ' saved</button>' : '') : '') +
    (link ? '<a class="btn ghost" href="' + esc(link.url) + '" target="_blank" rel="noopener">' + esc(link.label) + ' ↗</a>' : '') +
    ladderBlock(s, LV) +
    '<div class="panel stack tight">' + h2("Why it helps") + '<p>' + H(P.why[s.id] || s.why) + '</p></div>' +
    '<div class="panel stack tight">' + h2("Practice ideas") + '<ul class="ideas">' + s.ideas.map(function (x) { return '<li>' + H(x) + '</li>'; }).join("") + '</ul></div>' +
    stuckBlock(s, LV) +
    '<div class="panel stack tight">' + h2("Self-check") + '<p style="font-family:Literata,Georgia,serif;font-size:18px">' + H(s.check) + '</p></div>' +
    '<button class="btn ghost" data-act="logPractice" data-i="' + i + '">Already practiced? Log it without the timer</button>' +
    (n ? '<p class="small" style="text-align:center">Practiced ' + n + '× in the past week</p>' : '') +
    '<p class="small">Source: ' + esc(s.src) + '</p>' +
    '<div class="row">' + (pi != null ? '<button class="btn ghost" data-act="openSkill" data-i="' + pi + '">← ' + esc(DBT_SKILLS[pi].name) + '</button>' : '<span></span>') +
      (ni != null ? '<button class="btn ghost" data-act="openSkill" data-i="' + ni + '">' + esc(DBT_SKILLS[ni].name) + ' →</button>' : '<span></span>') + '</div>';
}

/* Short- and long-term consequences of common interpersonal behaviors */
function behaviorRow(b) {
  return '<div class="beh"><strong>' + esc(b.name) + '</strong>' +
    '<div class="nowlater"><div><span class="lab">Right now</span>' + esc(b.now) + '</div><div><span class="lab">Over time</span>' + esc(b.later) + '</div></div>' +
    (b.ok ? '<p class="small">' + esc(b.ok) + '</p>' : '') + '</div>';
}
function vPatterns() {
  return browserNote() +
    '<div class="stack tight"><p class="small" style="font-weight:700">Interpersonal Effectiveness</p><h1>Short- and long-term consequences</h1><p class="lead">' + esc(BEHAVIOR_INTRO) + '</p></div>' +
    '<button class="btn" data-act="wsNew" data-w="behaviors">⚖️ Fill out the worksheet</button>' +
    DBT_BEHAVIORS.map(function (b) {
      return '<div class="panel stack tight">' + behaviorRow(b) +
        '<div class="chips">' + b.skills.map(function (id) { var j = skillIdx(id); return j < 0 ? '' : '<button class="chip" data-act="openSkill" data-i="' + j + '">' + esc(DBT_SKILLS[j].name) + '</button>'; }).join("") + '</div>' +
        '<button class="link" data-act="wsNew" data-w="behaviors" data-b="' + b.id + '" style="align-self:flex-start">Notice this in myself → worksheet</button></div>';
    }).join("") +
    '<p class="caution">' + esc(BEHAVIOR_NOTE) + '</p>' +
    '<p class="small">Source: Pros and Cons of Specific Interpersonal Behaviors (DBT Interpersonal Effectiveness handout), in my own words.</p>';
}

/* ================= worksheets (private to this phone) ================= */
function wsDef(id) { return DBT_WORKSHEETS.filter(function (w) { return w.id === id; })[0]; }
function wsFind(id) { if (!id) return null; var e = P.ws.filter(function (x) { return x.id === id && !x.deleted; })[0]; return e && wsDef(e.w) ? e : null; }
function wsFilled(e) { return Object.keys(e.v || {}).filter(function (k) { return String(e.v[k] || "").trim(); }).length; }
function wsSnippet(e) {
  var d = wsDef(e.w), first = "";
  d.fields.some(function (f) {
    var v = e.v[f.id]; if (!v) return false;
    if (f.type === "behavior") { var b = DBT_BEHAVIORS.filter(function (x) { return x.id === v; })[0]; first = b ? b.name : ""; return !!first; }
    if (f.type === "text" || f.type === "area") { first = String(v).trim(); return !!first; }
    return false;
  });
  return first.length > 70 ? first.slice(0, 68) + "…" : first;
}
function wsSummary(d, e) {
  if (d.sum === "yes") {
    var q = d.fields.filter(function (f) { return f.type === "yesno"; }), y = q.filter(function (f) { return e.v[f.id] === "Yes"; }).length;
    return y + ' of ' + q.length + ' yes. ' + (y >= 7 ? 'Ask, or say no, firmly.' : y >= 4 ? 'A middle level: ask or say no clearly, and stay open.' : 'Keep it gentle, or hold off for now.');
  }
  if (d.sum === "please") {
    var p = d.fields.filter(function (f) { return f.type === "choice"; }), ok = p.filter(function (f) { return e.v[f.id] === "Yes"; }).length;
    return ok + ' of ' + p.length + ' letters covered today.';
  }
  return "";
}
function wsField(e, f) {
  var v = e.v[f.id], lab = '<label for="wf-' + f.id + '">' + esc(f.label) + '</label>';
  var chips = function (opts) {
    return '<div class="chips">' + opts.map(function (o) {
      var val = Array.isArray(o) ? o[0] : o, txt = Array.isArray(o) ? o[1] : o;
      return '<button class="chip" data-act="wsPick" data-f="' + f.id + '" data-v="' + esc(val) + '" aria-pressed="' + (String(v) === String(val)) + '">' + esc(txt) + '</button>';
    }).join("") + '</div>';
  };
  var hint = f.hint ? '<p class="small">' + esc(f.hint) + '</p>' : '';
  if (f.type === "text") return '<div>' + lab + '<input type="text" id="wf-' + f.id + '" data-wsf="' + f.id + '" value="' + esc(v || "") + '">' + hint + '</div>';
  if (f.type === "area") return '<div>' + lab + '<textarea id="wf-' + f.id + '" data-wsf="' + f.id + '" rows="3">' + esc(v || "") + '</textarea>' + hint + '</div>';
  var p = '<p style="font-weight:700;margin-bottom:8px">' + esc(f.label) + '</p>';
  if (f.type === "scale") return '<div>' + p + chips([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) + '</div>';
  if (f.type === "yesno") return '<div>' + p + chips(["Yes", "No"]) + '</div>';
  if (f.type === "choice") return '<div>' + p + chips(f.opts) + hint + '</div>';
  if (f.type === "behavior") {
    var b = DBT_BEHAVIORS.filter(function (x) { return x.id === v; })[0];
    return '<div>' + p + chips(DBT_BEHAVIORS.map(function (x) { return [x.id, x.name]; })) + (b ? '<div class="panel sunk">' + behaviorRow(b) + '</div>' : '') + '</div>';
  }
  return '';
}
function vWsEntry(e) {
  var d = wsDef(e.w), sk = skillIdx(d.skill), sum = wsSummary(d, e);
  return '' +
    '<div class="skilltop"><span class="tile big" aria-hidden="true">' + d.ic + '</span><div><p class="small" style="font-weight:700">' + esc(fmtDate(ymd(new Date(e.at)))) + ' · saves as you type</p><h1>' + esc(d.name) + '</h1></div></div>' +
    '<p class="lead" style="color:var(--ink)">' + esc(d.intro) + '</p>' +
    (sk >= 0 ? '<button class="link" data-act="openSkill" data-i="' + sk + '" style="align-self:flex-start">Open the ' + esc(DBT_SKILLS[sk].name) + ' skill</button>' : '') +
    '<div class="panel stack">' + d.fields.map(function (f) { return wsField(e, f); }).join("") + '</div>' +
    (sum ? '<p class="caution">' + esc(sum) + '</p>' : '') +
    (navigator.share ? '<button class="btn" data-act="wsShare">Send to Notion</button><button class="btn ghost" data-act="wsCopy">Copy</button>'
      : '<button class="btn" data-act="wsCopy">Copy for Notion</button>') +
    '<button class="btn ghost" data-act="wsBack">Done</button>' +
    '<button class="btn danger" data-act="wsDel">Delete this worksheet</button>' +
    '<p class="small">Private to this phone. ' + (navigator.share ? 'Send to Notion opens the share sheet: pick Notion, then your Worksheets database or any page.' : 'Copy, then paste into your Worksheets database in Notion.') + '</p>';
}
function vWsList() {
  var all = live(P.ws).filter(function (e) { return wsDef(e.w); }).sort(function (a, b) { return b.updatedAt - a.updatedAt; });
  var only = ui.wsType ? all.filter(function (e) { return e.w === ui.wsType; }) : all;
  var row = function (e) {
    var d = wsDef(e.w), sn = wsSnippet(e);
    return '<button class="cardbtn skillcard" data-act="wsOpen" data-id="' + e.id + '"><span class="tile" aria-hidden="true">' + d.ic + '</span>' +
      '<span class="grow"><span style="font-weight:700">' + esc(d.name) + '</span><span class="small">' + esc(fmtDate(ymd(new Date(e.at)))) + (sn ? ' · ' + esc(sn) : '') + '</span></span></button>';
  };
  var html = '<div class="stack tight"><h1>Worksheets</h1><p class="lead">Fill these out right on your phone. They save as you type and stay private to this phone.</p></div>';
  if (ui.wsType) {
    var d0 = wsDef(ui.wsType);
    html += '<div class="between"><h2>' + esc(d0 ? d0.name : "") + '</h2><button class="link" data-act="wsShowType" data-w="">Show all</button></div>' +
      '<button class="btn" data-act="wsNew" data-w="' + ui.wsType + '">New</button>' +
      (only.length ? '<div class="stack tight">' + only.map(row).join("") + '</div>' : '<p class="small">None saved yet.</p>');
    return html;
  }
  if (all.length) html += '<h2>Recent</h2><div class="stack tight">' + all.slice(0, 5).map(row).join("") + '</div>' +
    (all.length > 5 ? '<p class="small">' + (all.length - 5) + ' more below, by worksheet.</p>' : '');
  html += '<h2>Start a new one</h2>';
  DBT_MODULES.forEach(function (m) {
    var list = DBT_WORKSHEETS.filter(function (w) { return w.mod === m.id; });
    if (!list.length) return;
    html += '<h3 class="grouplab">' + esc(m.name) + '</h3><div class="skillgrid">' + list.map(function (w) {
      var c = all.filter(function (e) { return e.w === w.id; }).length;
      return '<div class="wsrow"><button class="cardbtn skillcard" data-act="wsNew" data-w="' + w.id + '"><span class="tile" aria-hidden="true">' + w.ic + '</span>' +
        '<span class="grow"><span style="font-weight:700">' + esc(w.name) + '</span><span class="clamp">' + esc(w.intro) + '</span></span></button>' +
        (c ? '<button class="link" data-act="wsShowType" data-w="' + w.id + '">' + c + ' saved</button>' : '') + '</div>';
    }).join("") + '</div>';
  });
  html += '<div class="panel stack tight"><h2>Send to Notion</h2><p class="small">Send every worksheet at once as a file you can add to Notion, or open any worksheet and tap Send to Notion.</p>' +
    '<button class="btn ghost" data-act="wsExportAll">Send all worksheets to Notion</button></div>';
  return html;
}
function wsMarkdown(e) {
  var d = wsDef(e.w), sk = skillIdx(d.skill), L = [];
  L.push("# " + d.name + " · " + fmtDate(ymd(new Date(e.at))));
  L.push("**Worksheet:** " + d.name + (sk >= 0 ? "  \n**Skill:** " + DBT_SKILLS[sk].name : "") + "  \n**Date:** " + ymd(new Date(e.at)), "");
  d.fields.forEach(function (f) {
    var v = e.v[f.id]; if (v == null || String(v).trim() === "") return;
    if (f.type === "behavior") {
      var b = DBT_BEHAVIORS.filter(function (x) { return x.id === v; })[0]; if (!b) return;
      L.push("**" + f.label + ":** " + b.name, "_Right now:_ " + b.now + "  \n_Over time:_ " + b.later, "");
      return;
    }
    var lab = /[?…:]$/.test(f.label) ? f.label : f.label + ":";
    if (f.type === "area") L.push("**" + f.label + "**", String(v).trim(), "");
    else L.push("**" + lab + "** " + String(v).trim(), "");
  });
  var sum = wsSummary(d, e); if (sum) L.push("_" + sum + "_", "");
  return L.join("\n").trim() + "\n";
}

/* ================= Check in: a few taps to find the skill for this moment ================= */
function ciQ(id) { return CHECKIN_QS.filter(function (q) { return q.id === id; })[0]; }
function ciLabel(qid, v) { var q = ciQ(qid); if (!q) return ""; var o = q.opts.filter(function (x) { return x[0] === v; })[0]; return o ? T(o[1]) : ""; }
function ciSuggest(ans, ctx) {
  var sc = {}, why = {};
  var add = function (id, w, r) { if (skillIdx(id) < 0) return; sc[id] = (sc[id] || 0) + w; (why[id] = why[id] || []).push([w, r]); };
  Object.keys(ans || {}).forEach(function (q) { (CHECKIN_RULES[q + ":" + ans[q]] || []).forEach(function (x) { add(x[0], x[1], x[2]); }); });
  if (plain(ctx)) searchSkills(ctx).slice(0, 3).forEach(function (r) { add(r.s.id, 2, "Fits what you wrote."); });
  var ids = Object.keys(sc).sort(function (a, b) { return sc[b] - sc[a] || skillIdx(a) - skillIdx(b); });
  if (!ids.length) ids = ["wise", "observe"];
  var pick = ids.slice(0, 2);
  if (ids[2] && sc[ids[2]] >= 4 && sc[ids[2]] >= 0.75 * sc[ids[1]]) pick.push(ids[2]);
  var first = null;
  if (ans.int === "max") first = "tip"; else if (ans.int === "high" && pick.indexOf("tip") < 0 && pick.indexOf("stop") < 0) first = "stop";
  if (first) { pick = [first].concat(pick.filter(function (x) { return x !== first; })).slice(0, 3); if (!why[first]) why[first] = [[1, "Strong feelings: start with your body."]]; }
  return pick.map(function (id) {
    var rs = (why[id] || []).slice().sort(function (a, b) { return b[0] - a[0]; });
    var seen = {}, lines = [];
    rs.forEach(function (x) { if (!seen[x[1]] && lines.length < 2) { seen[x[1]] = 1; lines.push(x[1]); } });
    return { id: id, i: skillIdx(id), why: lines, first: id === first };
  });
}
function sitFind(id) { return P.situations.filter(function (x) { return x.id === id && !x.deleted; })[0]; }
function ciSaveSituation() {
  var c = ui.ci; if (!c) return null;
  var sug = ciSuggest(c.ans, c.ctx).map(function (x) { return x.id; });
  var s0 = c.sid && sitFind(c.sid);
  if (s0) { s0.ans = Object.assign({}, c.ans); s0.ctx = c.ctx; s0.sug = sug; s0.updatedAt = now(); }
  else { s0 = { id: uid(), at: now(), updatedAt: now(), ans: Object.assign({}, c.ans), ctx: c.ctx || "", sug: sug, used: [], note: "" }; P.situations.push(s0); c.sid = s0.id; }
  saveP(); return s0;
}
function presenceCard() {
  return '<div class="panel presence stack tight"><h2 style="font-size:20px">' + esc(PRESENCE.title) + '</h2><ul class="ideas">' +
    PRESENCE.items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join("") + '</ul></div>';
}
function vCheckin() {
  var c = ui.ci || (ui.ci = { ans: {}, ctx: "" }), st = ui.ciStep;
  if (st === "list") return vSituations();
  if (st === "sit") return vSituation(sitFind(ui.sitId));
  if (st === "result") return vCiResult();
  var n = CHECKIN_QS.length, step = typeof st === "number" ? st : 0;
  var dots = '<div class="cidots" aria-hidden="true">' + CHECKIN_QS.concat([0]).map(function (_, k) { return '<i' + (k < step ? ' class="done"' : k === step ? ' class="on"' : '') + '></i>'; }).join("") + '</div>';
  if (step >= n) {
    return dots + '<h1>Anything else?</h1><p class="lead">Optional. A few words about what happened can sharpen the suggestions, and it’s saved with this check-in.</p>' +
      '<textarea id="ciCtx" rows="4" placeholder="What happened, what you’re telling yourself, who’s there…">' + esc(c.ctx || "") + '</textarea>' +
      '<button class="btn" data-act="ciShow">Show my skills</button>';
  }
  var q = CHECKIN_QS[step], cur = c.ans[q.id];
  return dots + '<p class="small" style="font-weight:700">Check in · ' + (step + 1) + ' of ' + n + '</p><h1>' + esc(q.q) + '</h1>' +
    '<div class="opts">' + q.opts.map(function (o) {
      return '<button class="opt" data-act="ciPick" data-q="' + q.id + '" data-v="' + o[0] + '" aria-pressed="' + (cur === o[0]) + '">' + esc(T(o[1])) + '</button>';
    }).join("") + '</div>' +
    '<button class="link" data-act="ciSkip" style="align-self:center">Skip this one</button>' +
    (step === 0 && live(P.situations).length ? '<button class="link" data-act="ciList" style="align-self:center">Past check-ins (' + live(P.situations).length + ')</button>' : '');
}
function vCiResult() {
  var c = ui.ci, sit = ciSaveSituation(), sug = ciSuggest(c.ans, c.ctx);
  return '<h1>Your skills for right now</h1>' +
    '<p class="lead">Tap a skill to open it. The point of every one is getting you back to the present.</p>' +
    sug.map(function (x, k) {
      var sk = DBT_SKILLS[x.i], wsId = SKILL_WS[sk.id], wsD = wsId ? wsDef(wsId) : null;
      return '<div class="panel cires stack tight">' +
        (x.first ? '<p class="small" style="font-weight:700;color:var(--b)">First</p>' : (k === 0 ? '<p class="small" style="font-weight:700">Best fit</p>' : '')) +
        '<button class="ciskill" data-act="ciSkill" data-i="' + x.i + '"><span class="tile" aria-hidden="true">' + sk.ic + '</span><span class="grow"><span class="cit">' + esc(sk.name) + '</span><span class="small">' + esc(modOf(sk.mod).name) + '</span></span><span aria-hidden="true" class="chev">›</span></button>' +
        x.why.map(function (w) { return '<p>' + esc(w) + '</p>'; }).join("") +
        '<p class="small"><strong>Try it now:</strong> ' + H(sk.tryit) + '</p>' +
        (wsD ? '<button class="link" data-act="wsNew" data-w="' + wsD.id + '" style="align-self:flex-start">' + esc(wsD.ic) + ' ' + esc(wsD.name) + ' worksheet</button>' : '') +
        '</div>';
    }).join("") +
    presenceCard() +
    '<button class="btn ghost" data-act="askClaude" data-id="' + sit.id + '">Ask Claude about this</button>' +
    '<button class="btn" data-act="ciDone">Done</button>' +
    '<p class="small">Saved to your private check-in log on this phone.</p>';
}
function sitTitle(x) { return ciLabel("feel", x.ans.feel) || ciLabel("what", x.ans.what) || "Check-in"; }
function vSituations() {
  var all = live(P.situations).sort(function (a, b) { return b.at - a.at; });
  return '<h1>Past check-ins</h1><p class="lead">Your log of situations and the skills that fit. Private to this phone.</p>' +
    '<button class="btn" data-act="ciStart">New check-in</button>' +
    (all.length ? '<div class="stack tight">' + all.map(function (x) {
      var names = (x.sug || []).map(function (id) { var j = skillIdx(id); return j < 0 ? "" : DBT_SKILLS[j].name; }).filter(Boolean).join(", ");
      var ctx = (x.ctx || "").trim(); if (ctx.length > 70) ctx = ctx.slice(0, 68) + "…";
      return '<button class="cardbtn" data-act="sitOpen" data-id="' + x.id + '"><span style="font-weight:700">' + esc(sitTitle(x)) + '</span>' +
        '<span class="small">' + esc(fmtDate(ymd(new Date(x.at)))) + ' · ' + fmtTime(x.at) + (names ? ' · ' + esc(names) : '') + '</span>' + (ctx ? '<span class="small">' + esc(ctx) + '</span>' : '') + '</button>';
    }).join("") + '</div>' : '<p class="small">No check-ins yet.</p>') +
    (all.length ? '<button class="btn ghost" data-act="sitExportAll">Send all to Notion</button>' : '');
}
function vSituation(x) {
  if (!x) return '<p>This check-in was deleted.</p>';
  var rows = CHECKIN_QS.map(function (q) { var l = ciLabel(q.id, x.ans[q.id]); return l ? '<div class="sitrow"><span class="lab">' + esc(T(q.q)) + '</span>' + esc(l) + '</div>' : ''; }).join("");
  return '<p class="small" style="font-weight:700">' + esc(fmtDate(ymd(new Date(x.at)))) + ' · ' + fmtTime(x.at) + '</p><h1>' + esc(sitTitle(x)) + '</h1>' +
    '<div class="panel stack tight">' + rows + (x.ctx ? '<div class="sitrow"><span class="lab">More context</span>' + esc(x.ctx).replace(/\n/g, "<br>") + '</div>' : '') + '</div>' +
    '<div class="panel stack tight"><h2 style="font-size:19px">Skills that fit</h2><div class="chips">' + (x.sug || []).map(function (id) {
      var j = skillIdx(id); return j < 0 ? '' : '<button class="chip" data-act="ciSkill" data-i="' + j + '" aria-pressed="' + ((x.used || []).indexOf(id) >= 0) + '">' + esc(DBT_SKILLS[j].name) + '</button>';
    }).join("") + '</div><p class="small">Highlighted: the ones you opened.</p></div>' +
    '<div><label for="sitNote">What helped?</label><textarea id="sitNote" data-sitnote="' + x.id + '" rows="3" placeholder="What you tried and how it went">' + esc(x.note || "") + '</textarea></div>' +
    '<button class="btn ghost" data-act="askClaude" data-id="' + x.id + '">Ask Claude about this</button>' +
    (navigator.share ? '<button class="btn ghost" data-act="sitShare" data-id="' + x.id + '">Send to Notion</button>' : '') +
    '<button class="btn ghost" data-act="sitCopy" data-id="' + x.id + '">Copy</button>' +
    '<button class="btn danger" data-act="sitDel" data-id="' + x.id + '">Delete this check-in</button>';
}
function sitLines(x) {
  var L = [];
  CHECKIN_QS.forEach(function (q) { var l = ciLabel(q.id, x.ans[q.id]); if (l) L.push("**" + T(q.q) + "** " + l); });
  if ((x.ctx || "").trim()) L.push("**More context:** " + x.ctx.trim());
  var names = function (arr) { return (arr || []).map(function (id) { var j = skillIdx(id); return j < 0 ? "" : DBT_SKILLS[j].name; }).filter(Boolean).join(", "); };
  if ((x.sug || []).length) L.push("**Toward suggested:** " + names(x.sug));
  if ((x.used || []).length) L.push("**Opened:** " + names(x.used));
  if ((x.note || "").trim()) L.push("**What helped:** " + x.note.trim());
  return L;
}
function sitMarkdown(x) {
  return "# Check-in · " + fmtDate(ymd(new Date(x.at))) + ", " + fmtTime(x.at) + "\n\n" + sitLines(x).join("  \n") + "\n";
}
function claudePrompt(x) {
  return "DBT check-in from Toward, " + fmtDate(ymd(new Date(x.at))) + " at " + fmtTime(x.at) + "\n\n" + sitLines(x).join("\n").replace(/\*\*/g, "") +
    "\n\nHelp me get back to the present. Confirm the best skill for this moment and walk me through it one step at a time. Then draft the matching worksheet for my log.";
}
function claudeLink() {
  var u = String(P.prefs.claudeUrl || "").trim();
  return /^https:\/\/claude\.ai\//.test(u) ? u : "https://claude.ai/new";
}
function copyNow(text) {
  /* Copy inside the tap itself, so the phone allows it before we open Claude. */
  var ok = false;
  try {
    var ta = document.createElement("textarea"); ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length); ok = document.execCommand("copy"); ta.remove();
  } catch (e) {}
  try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).catch(function () {}); ok = true; } } catch (e) {}
  return ok;
}

/* Where you are in the TheraHive course */
function openCourseSheet() {
  ui.cmod = S.course.mod;
  sheet('<h2>Where are you in TheraHive?</h2>' +
    '<div><p style="font-weight:700;margin-bottom:8px">Module</p><div class="chips" id="cMod">' + DBT_MODULES.map(function (m) {
      return '<button class="chip" data-act="cMod" data-m="' + m.id + '" aria-pressed="' + (m.id === ui.cmod) + '">' + m.ic + ' ' + esc(m.name) + '</button>';
    }).join("") + '</div></div>' +
    '<div><label for="cStart">Week 1 starts on</label><input type="date" id="cStart" value="' + esc(S.course.start) + '"></div>' +
    '<div class="row"><button class="btn ghost" data-act="cShift" data-d="-7">← A week earlier</button><button class="btn ghost" data-act="cShift" data-d="7">A week later →</button></div>' +
    '<p class="small">Leave it blank until you know. Once it’s set, the week moves forward every 7 days on its own. <strong id="cWk">' + cWkText(S.course.start) + '</strong></p>' +
    '<button class="btn" data-act="courseSave">Save</button>' +
    '<button class="btn ghost" data-sheet="close">Cancel</button>');
}
function cWkText(start) {
  if (!start) return "No date yet: the card shows a week 1 preview.";
  var w = weekFrom(start), days = Math.round((parseYmd(start) - parseYmd(ymd())) / 86400000);
  return w < 1 ? "Week 1 starts in " + days + " day" + (days === 1 ? "" : "s") + "." : "Today that’s week " + w + ".";
}
function cWkLabel() {
  var el = $("cWk"), inp = $("cStart"); if (!el || !inp) return;
  el.textContent = cWkText(inp.value);
}

/* Flashcards: a session starts when you open the deck and is timed until you finish or leave */
function deckOrder() {
  var d = curDeck();
  if (!ui.order || ui.order.length !== DBT_CARDS[d].length) ui.order = DBT_CARDS[d].map(function (_, i) { return i; });
  return ui.order;
}
function cardSession() {
  if (!ui.cards) ui.cards = { start: now(), seen: {}, deck: curDeck() };
  return ui.cards;
}
function endCards(auto) {
  var c = ui.cards; ui.cards = null;
  if (!c) return;
  var secs = Math.round((now() - c.start) / 1000), n = Object.keys(c.seen).length;
  if (auto) {
    if (secs < 30 || n < 2) return;
    S.log.push({ id: uid(), at: c.start, who: ME(), tag: "practice", kind: "cards", deck: c.deck, skill: "cards-" + c.deck, seconds: secs, cards: n,
      text: practiceName({ kind: "cards", deck: c.deck }) + " · " + fmtMin(secs) + " · " + n + " cards", flag: false, updatedAt: now() });
    save(); toast("Logged " + fmtMin(secs) + " of flashcards");
    return;
  }
  openPracticeSheet({ kind: "cards", deck: c.deck, skill: "cards-" + c.deck, seconds: secs, cards: n, at: c.start });
}
function vCards() {
  var d = curDeck(), order = deckOrder(), pos = Math.min(ui.pos || 0, order.length - 1);
  var c = DBT_CARDS[d][order[pos]], sess = cardSession();
  sess.deck = d; sess.seen[d + order[pos]] = 1;
  var n = Object.keys(sess.seen).length;
  return '<div class="chips">' + DBT_DECKS.map(function (k) { return '<button class="chip" data-act="deck" data-d="' + k.id + '" aria-pressed="' + (d === k.id) + '">' + esc(k.name) + ' (' + DBT_CARDS[k.id].length + ')</button>'; }).join("") + '</div>' +
    '<button class="flip' + (ui.flipped ? ' on' : '') + '" data-act="flip" aria-label="Flip card"><span class="inner">' +
      '<span class="face"><span class="lab">' + (d === "life" ? "Which skill?" : "Question") + '</span><span class="fq">' + H(c[0]) + '</span><span class="hint">Tap to flip</span></span>' +
      '<span class="face back"><span class="lab">Answer</span><span class="fq">' + H(c[1]) + '</span><span class="hint">Tap to flip back</span></span>' +
    '</span></button>' +
    '<div class="between"><button class="btn ghost inline" data-act="cardPrev"' + (pos === 0 ? ' disabled' : '') + '>← Prev</button>' +
      '<span class="small" style="font-variant-numeric:tabular-nums">' + (pos + 1) + ' of ' + order.length + '</span>' +
      '<button class="btn inline" data-act="cardNext">' + (pos === order.length - 1 ? 'Start over' : 'Next →') + '</button></div>' +
    '<div class="row"><button class="btn ghost" data-act="shuffle">Shuffle</button><button class="btn ghost" data-act="finishCards">Finish and log (' + n + ' card' + (n === 1 ? '' : 's') + ')</button></div>' +
    '<p class="small">Answer in your head first, then flip. About 5 cards a day is plenty. Your time here is tracked, and if you leave after a few cards, it’s logged for you.</p>';
}

/* Practice history */
function vPracticeHistory() {
  var wk = practices(now() - 7 * 24 * 3600 * 1000), all = practices(0).sort(function (a, b) { return b.at - a.at; });
  if (!all.length) return '<div class="stack tight"><h1>Practice history</h1><p class="lead">Nothing logged yet. Open a skill, tap Start, and it shows up here with how long you practiced.</p></div>' +
    '<button class="btn" data-act="skillsTab" data-t="skills">Go to skills</button>';
  var by = {};
  wk.forEach(function (x) { var k = practiceName(x); by[k] = (by[k] || 0) + (x.seconds || 0); });
  var keys = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; }), max = keys.length ? by[keys[0]] : 1;
  var bars = keys.map(function (k) {
    return '<div class="hbar"><span class="hl">' + esc(k) + '</span><span class="ht"><i style="width:' + Math.max(4, by[k] / max * 100) + '%"></i></span><span class="hv">' + fmtMin(by[k]) + '</span></div>';
  }).join("");
  var list = [], last = null;
  all.slice(0, 60).forEach(function (x) {
    var d = ymd(new Date(x.at));
    if (d !== last) { list.push('<p class="day">' + fmtDate(d) + '</p>'); last = d; }
    list.push('<button class="cardbtn" data-act="practiceOpen" data-id="' + x.id + '"><span class="between" style="width:100%"><span style="font-weight:700">' + esc(practiceName(x)) + '</span><span class="small">' + (x.seconds ? fmtMin(x.seconds) : '') + '</span></span>' +
      '<span class="meta" style="display:flex;gap:6px;flex-wrap:wrap"><span class="tag ' + x.who + '">' + esc(N(x.who)) + '</span>' + (x.helpful != null ? '<span class="tag plain">Helpful ' + x.helpful + '/5</span>' : '') + (x.cards ? '<span class="tag plain">' + x.cards + ' cards</span>' : '') + (x.bring ? '<span class="tag flag">Bring to therapy</span>' : '') + '</span>' +
      (x.short ? '<span class="clamp">' + esc(x.short) + '</span>' : '') + '</button>');
  });
  return '<div class="stack tight"><h1>Practice history</h1></div>' +
    '<div class="panel stack tight"><h2>Past 7 days</h2><p><strong>' + practiceMinutes(wk) + ' min</strong> across ' + wk.length + ' practice' + (wk.length === 1 ? '' : 's') + '.</p>' + (bars || '<p class="small">Nothing this week yet.</p>') + '</div>' +
    levelsPanel() +
    '<div class="panel stack tight"><h2>Send to Notion</h2><p class="small">Copy your practice to paste into Notion, or export a file to add every entry as a row in your Practice Log database.</p>' +
      '<button class="btn" data-act="practiceCopy">Copy for Notion</button><button class="btn ghost" data-act="practiceCsv">Export CSV for Notion</button></div>' +
    '<div class="stack tight">' + list.join("") + '</div>';
}
function vSkillsHow() {
  return '<div class="panel stack"><h2>How to use this</h2><ol class="ideas">' +
    '<li><strong>This week</strong> shows the skill TheraHive is teaching now. It moves forward on its own every 7 days. Tap Change if you’re ahead or behind.</li>' +
    '<li><strong>Modules:</strong> tap a module to see all its skills by week. The steps, examples, and order follow the TheraHive course.</li>' +
    '<li><strong>Start with “Try it now.”</strong> Pick a length, tap Start, and do it. On a busy day, one minute is the whole practice, and it counts.</li>' +
    '<li><strong>Understand it</strong> explains each skill for a beginner: what it is, why it works, and when to use it.</li>' +
    '<li><strong>Your practice ladder</strong> has three levels: Start here, Everyday, and In the moment. You move up as you log a skill, and “Your next practice” changes each time. Low “Helpful?” ratings bring up tips; high ones suggest moving up.</li>' +
    '<li><strong>Practice plan:</strong> each TheraHive week has a goal and a short checklist. Tick tasks off as you go. They stay on this phone.</li>' +
    '<li><strong>Finish and log</strong> saves how long you practiced, plus a line on what you noticed and how helpful it was.</li>' +
    '<li><strong>Worksheets:</strong> fill them out right here. They save as you type, stay private to this phone, and Send to Notion puts them in Notion.</li>' +
    '<li><strong>Flashcards:</strong> tap a card to flip it. There’s a deck for each module, plus Real life, which asks which skill fits a moment. Your time is tracked too.</li>' +
    '<li><strong>History</strong> shows your minutes by skill and sends your practice to Notion.</li>' +
    '<li><strong>Source:</strong> each skill shows where it comes from in the TheraHive course.</li>' +
    '</ol><p class="small">The skills are written in plain words, in the first person. Worksheets and personal moments stay private to this phone.</p></div>';
}

/* Log sheet: shared by timed practice, flashcards, and logging without the timer */
function openPracticeSheet(p) {
  ui.pending = p; ui.practiceWho = ME(); ui.helpful = null;
  var name = p.kind === "cards" ? practiceName(p) : DBT_SKILLS[p.i].name;
  var mins = p.seconds ? Math.max(0.5, Math.round(p.seconds / 30) / 2) : "";
  sheet('<h2>Log practice</h2><p><strong>' + esc(name) + '</strong>' + (p.cards ? ' · ' + p.cards + ' cards' : '') + '</p>' +
    '<div><label for="pMin">Minutes</label><input type="text" id="pMin" inputmode="decimal" value="' + mins + '" placeholder="e.g. 3"></div>' +
    '<div><label for="pShort">In short <span class="small">(optional)</span></label><input type="text" id="pShort" maxlength="120" placeholder="One line, like 10 breaths with morning coffee"></div>' +
    '<div><label for="pNote">What I noticed <span class="small">(body, feeling, thought)</span></label><textarea id="pNote" rows="3"></textarea></div>' +
    '<div><p style="font-weight:700;margin-bottom:8px">Helpful? <span class="small">(0 to 5)</span></p><div class="chips" id="pHelp">' +
      [0, 1, 2, 3, 4, 5].map(function (n) { return '<button class="chip" data-act="helpful" data-n="' + n + '" aria-pressed="false" style="min-width:48px;text-align:center">' + n + '</button>'; }).join("") + '</div></div>' +
    '<label class="check"><input type="checkbox" id="pBring"><span style="text-decoration:none;color:var(--ink)">Bring this to therapy</span></label>' +
    '<div><p style="font-weight:700;margin-bottom:8px">Who practiced</p><div class="seg" id="practiceWho"><button data-act="practiceWho" data-k="p1" aria-pressed="' + (ME() === "p1") + '">' + esc(N("p1")) + '</button><button data-act="practiceWho" data-k="p2" aria-pressed="' + (ME() === "p2") + '">' + esc(N("p2")) + '</button></div></div>' +
    '<button class="btn" data-act="practiceSave">Save</button>' +
    '<button class="btn ghost" data-sheet="close">Cancel</button>');
}
function savePractice() {
  var p = ui.pending; if (!p) return;
  var m = parseFloat(String(($("pMin") || {}).value || "").replace(",", "."));
  var secs = isFinite(m) && m > 0 ? Math.round(m * 60) : (p.seconds || 0);
  var short = (($("pShort") || {}).value || "").trim(), noticed = (($("pNote") || {}).value || "").trim(), bring = !!(($("pBring") || {}).checked);
  var entry = { id: uid(), at: p.at || now(), who: ui.practiceWho || ME(), tag: "practice", kind: p.kind, skill: p.skill || (DBT_SKILLS[p.i] || {}).id, deck: p.deck,
    seconds: secs, cards: p.cards, short: short, noticed: noticed, helpful: ui.helpful, bring: bring, flag: false, updatedAt: now() };
  entry.text = practiceName(entry) + (secs ? " · " + fmtMin(secs) : "") + (short ? ": " + short : "") + (noticed ? "\nNoticed: " + noticed : "");
  var before = entry.kind === "skill" && entry.skill && entry.who === ME() ? skillLevel(entry.skill) : null;
  S.log.push(entry); ui.pending = null;
  var msg = "Logged" + (secs ? " " + fmtMin(secs) : "");
  if (before && !before.set) { var after = skillLevel(entry.skill); if (after.lvl > before.lvl) msg = "Level up: " + practiceName(entry) + " is now " + SKILL_LEVELS[after.lvl].name; }
  save(); var w = document.querySelector(".sheetwrap"); if (w) w.remove(); tap(); render(); toast(msg);
}
function openPracticeDetail(id) {
  var x = find("log", id); if (!x) return;
  sheet('<h2>' + esc(practiceName(x)) + '</h2>' +
    '<p class="small">' + esc(fmtDate(ymd(new Date(x.at)))) + ' at ' + fmtTime(x.at) + ' · ' + esc(N(x.who)) + '</p>' +
    '<p><strong>' + (x.seconds ? fmtMin(x.seconds) : 'No time logged') + '</strong>' + (x.cards ? ' · ' + x.cards + ' cards' : '') + (x.helpful != null ? ' · Helpful ' + x.helpful + '/5' : '') + '</p>' +
    (x.short ? '<p>' + esc(x.short) + '</p>' : '') + (x.noticed ? '<p><strong>Noticed:</strong> ' + esc(x.noticed) + '</p>' : '') +
    (x.bring ? '<p><span class="tag flag">Bring to therapy</span></p>' : '') +
    '<button class="btn danger" data-act="practiceDel" data-id="' + x.id + '">Delete</button>' +
    '<button class="btn ghost" data-sheet="close">Done</button>');
}

/* Practice for Notion: text to paste, or a CSV whose columns match the Practice Log database */
function practiceText() {
  var since = now() - 7 * 24 * 3600 * 1000, list = practices(since).sort(function (a, b) { return a.at - b.at; });
  var L = ["**Practice, past 7 days:** " + practiceMinutes(list) + " min across " + list.length + " practices", ""];
  list.forEach(function (x) {
    L.push("### " + practiceName(x) + " · " + fmtDate(ymd(new Date(x.at))));
    L.push("- **Minutes:** " + (x.seconds ? Math.round(x.seconds / 6) / 10 : ""));
    if (x.short) L.push("- **In short:** " + x.short);
    if (x.noticed) L.push("- **What I noticed:** " + x.noticed.replace(/\n+/g, " "));
    if (x.helpful != null) L.push("- **Helpful (0–5):** " + x.helpful);
    if (x.cards) L.push("- **Cards:** " + x.cards);
    if (x.bring) L.push("- **Bring to therapy:** Yes");
    L.push("");
  });
  return L.join("\n");
}
function csvCell(v) { v = v == null ? "" : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
function practiceCsv() {
  var rows = [["In short", "Date", "Skill", "Type", "Minutes", "Helpful", "What I noticed", "Bring to therapy", "Logged by"]];
  practices(0).sort(function (a, b) { return a.at - b.at; }).forEach(function (x) {
    rows.push([x.short || practiceName(x), ymd(new Date(x.at)), practiceName(x), x.kind === "cards" ? "Flashcards" : "Skill practice",
      x.seconds ? Math.round(x.seconds / 6) / 10 : "", x.helpful != null ? x.helpful : "", x.noticed || "", x.bring ? "Yes" : "No", N(x.who)]);
  });
  return rows.map(function (r) { return r.map(csvCell).join(","); }).join("\n");
}
function shareOrDownload(filename, text, type) {
  var file;
  try { file = new File([text], filename, { type: type }); } catch (e) { file = null; }
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    navigator.share({ files: [file], title: filename }).catch(function () {});
    return;
  }
  var a = document.createElement("a"), blob = new Blob([text], { type: type });
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

(function () {
  var css = '.grouplab{font-family:"Atkinson Hyperlegible",Arial,sans-serif;font-size:14px;font-weight:700;color:var(--muted);margin:8px 2px -4px}' +
    '.skillgrid{display:grid;grid-template-columns:1fr;gap:10px}' +
    '@media (min-width:560px){.skillgrid{grid-template-columns:1fr 1fr}}' +
    '.skillcard{flex-direction:row;align-items:flex-start;gap:14px}' +
    '.skillcard .grow{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1}' +
    '.tile{flex:none;width:44px;height:44px;border-radius:12px;background:var(--sunk);display:grid;place-items:center;font-size:24px;line-height:1}' +
    '.tile.big{width:60px;height:60px;border-radius:16px;font-size:34px}' +
    '.skilltop{display:flex;gap:14px;align-items:center}' +
    '.minds{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;text-align:center}' +
    '.minds div{background:var(--surface);border-radius:14px;padding:12px 6px;display:flex;flex-direction:column;gap:2px;font-size:15px}' +
    '.minds span{font-size:13px;color:var(--muted)}' +
    '.minds .wise{background:var(--a-soft);box-shadow:inset 0 0 0 2px var(--a)}' +
    '.minds .wise strong{color:var(--a)}' +
    '.panel.try{background:var(--b-soft)}' +
    '.timer{display:flex;align-items:center;gap:14px;margin-top:4px}' +
    '.ring{width:44px;height:44px;flex:none}.ring svg{width:44px;height:44px;display:block}' +
    '#ringArc{transition:stroke-dashoffset 1s linear}' +
    '.timer .t{font-variant-numeric:tabular-nums;font-weight:700;font-size:22px;min-width:64px}' +
    '.timer .btn{margin-left:auto;min-width:110px}' +
    '.ideas{margin:0;padding-left:22px;display:flex;flex-direction:column;gap:8px}' +
    '.flip{display:block;width:100%;border:0;padding:0;background:transparent;perspective:1000px;cursor:pointer;height:300px;color:inherit;font:inherit;text-align:center}' +
    '.flip .inner{display:block;position:relative;width:100%;height:100%;transition:transform .45s;transform-style:preserve-3d}' +
    '.flip.on .inner{transform:rotateY(180deg)}' +
    '.flip .face{position:absolute;inset:0;backface-visibility:hidden;-webkit-backface-visibility:hidden;border-radius:20px;background:var(--surface);display:flex;flex-direction:column;justify-content:center;align-items:center;padding:28px 22px;box-shadow:0 1px 3px rgba(20,20,40,.08)}' +
    '.flip .face.back{transform:rotateY(180deg);background:var(--a-soft);box-shadow:inset 0 0 0 2px var(--a)}' +
    '.flip .lab{position:absolute;top:16px;left:20px;font-size:14px;font-weight:700;color:var(--muted)}' +
    '.flip .fq{font-family:Literata,Georgia,serif;font-size:21px;line-height:1.4;font-weight:600}' +
    '.flip .back .fq{font-family:"Atkinson Hyperlegible",Arial,sans-serif;font-weight:400;font-size:18px}' +
    '.flip .hint{position:absolute;bottom:14px;font-size:13px;color:var(--muted)}' +
    '.btn[disabled]{opacity:.4;pointer-events:none}' +
    '.timer .grow{display:flex;flex-direction:column;gap:2px;flex:1}' +
    '.hbar{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 10px;align-items:center;font-size:15px}' +
    '.hbar .hl{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.hbar .ht{grid-column:1/-1;grid-row:2}' +
    '.hbar .ht{height:10px;background:var(--sunk);border-radius:99px;overflow:hidden}.hbar .ht i{display:block;height:100%;background:var(--b);border-radius:99px}' +
    '.hbar .hv{font-variant-numeric:tabular-nums;color:var(--muted);font-size:14px}' +
    '.activepill{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(72px + env(safe-area-inset-bottom,0px));z-index:6;border:0;border-radius:999px;background:var(--b);color:var(--surface);font-weight:700;font-size:15px;padding:10px 18px;min-height:44px;box-shadow:0 4px 14px rgba(20,20,40,.25);cursor:pointer;font-variant-numeric:tabular-nums}' +
    '.modtabs{display:flex;gap:8px;overflow-x:auto;margin:0 -2px;padding:2px;scrollbar-width:none;-webkit-overflow-scrolling:touch}.modtabs::-webkit-scrollbar{display:none}.modtabs .chip{flex:none;white-space:nowrap}' +
    '.thisweek{background:var(--a-soft)}.thisweek h2{font-size:20px}.thisweek .cardbtn{background:var(--surface)}' +
    '.steps{display:flex;flex-direction:column;gap:12px}.step{display:flex;gap:12px;align-items:flex-start}' +
    '.step .key{flex:none;min-width:40px;height:40px;padding:0 6px;border-radius:12px;background:var(--a-soft);color:var(--a);display:grid;place-items:center;font-family:Literata,Georgia,serif;font-weight:600;font-size:20px}' +
    '.step p{margin:2px 0 0;color:var(--muted)}' +
    '.script{font-family:Literata,Georgia,serif;font-size:17px;line-height:1.55;background:var(--sunk);border-radius:12px;padding:14px 16px;margin:0}' +
    '.caution{background:var(--b-soft);border-radius:12px;padding:12px 14px;font-size:15px;margin:0}' +
    '.banner{background:var(--b-soft);border-radius:12px;padding:12px 14px}' +
    '.seg.four button{font-size:14px;padding:0 4px}' +
    '.cibtn{display:flex;align-items:center;gap:14px;width:100%;text-align:left;border:0;border-radius:18px;padding:16px 18px;background:var(--a);color:#fff;font:inherit;cursor:pointer;min-height:72px}' +
    '.cibtn .ciic{font-size:28px;line-height:1}.cibtn .grow{display:flex;flex-direction:column;gap:2px}.cibtn .cit{font-weight:700;font-size:19px}.cibtn .cis{font-size:15px;opacity:.9}.cibtn .chev{font-size:28px;opacity:.8}' +
    '.cibtn:active{transform:scale(.99);opacity:.92}' +
    '.cidots{display:flex;gap:6px}.cidots i{flex:1;height:4px;border-radius:2px;background:var(--line)}.cidots i.done{background:var(--a)}.cidots i.on{background:var(--b)}' +
    '.opts{display:flex;flex-direction:column;gap:10px}' +
    '.opt{width:100%;text-align:left;border:1.5px solid var(--line);background:var(--surface);color:var(--ink);font:inherit;font-size:17px;border-radius:14px;padding:14px 16px;min-height:56px;cursor:pointer}' +
    '.opt[aria-pressed=true]{border-color:var(--a);background:var(--a-soft);font-weight:700}' +
    '.opt:active{background:var(--sunk)}' +
    '.ciskill{display:flex;align-items:center;gap:12px;width:100%;text-align:left;border:0;background:transparent;font:inherit;color:var(--ink);padding:0;cursor:pointer}' +
    '.ciskill .grow{display:flex;flex-direction:column}.ciskill .cit{font-weight:700;font-size:20px;color:var(--a)}.ciskill .chev{font-size:26px;color:var(--muted)}' +
    '.cires p{margin:0}.presence{background:var(--b-soft)}' +
    '.sitrow{display:flex;flex-direction:column;gap:2px;padding:8px 0;border-top:1px solid var(--line)}.sitrow:first-child{border-top:0;padding-top:0}' +
    '.searchbox{display:flex;align-items:center;gap:10px;background:var(--surface);border:1.5px solid var(--line);border-radius:14px;padding:0 14px;min-height:52px;color:var(--muted)}' +
    '.searchbox:focus-within{border-color:var(--focus);box-shadow:0 0 0 3px var(--focus-soft, transparent)}' +
    '.searchbox input{flex:1;border:0;background:transparent;font:inherit;font-size:17px;color:var(--ink);padding:12px 0;outline:none;min-width:0;-webkit-appearance:none;appearance:none}' +
    '[hidden]{display:none !important}' +
    '.when{background:var(--sunk)}.mine{background:var(--b-soft)}' +
    '.moment{display:flex;flex-direction:column;gap:6px;padding:12px 0;border-top:1px solid var(--line)}.moment:first-of-type{border-top:0;padding-top:4px}.moment p{margin:0}' +
    '.lab{display:block;font-size:13px;font-weight:700;letter-spacing:.02em;text-transform:uppercase;color:var(--muted);margin-bottom:2px}' +
    '.beh{display:flex;flex-direction:column;gap:8px}.nowlater{display:grid;grid-template-columns:1fr 1fr;gap:10px}.nowlater>div{background:var(--sunk);border-radius:10px;padding:10px 12px;font-size:15px}' +
    '.panel.sunk{background:var(--sunk);margin-top:10px}.panel.sunk .nowlater>div{background:var(--surface)}' +
    '.wsrow{display:flex;flex-direction:column;gap:4px}.wsrow .link{align-self:flex-end}' +
    '@media (prefers-reduced-motion:reduce){.flip .inner{transition:none}#ringArc{transition:none}}';
  var el = document.createElement("style"); el.textContent = css; document.head.appendChild(el);
})();

/* ================= actions ================= */
var A = {
  nav: function (b) {
    var v = b.dataset.v;
    if (v === ui.view) {
      /* Tap the tab you're already on: back to its first screen, like iPhone apps. */
      if (v === "skills") { if (ui.cards) endCards(true); ui.skillsTab = "skills"; ui.skill = null; ui.patterns = false; ui.wsEntry = null; ui.wsType = null; }
      if (v === "sessions") ui.session = null;
      render(); window.scrollTo({ top: 0, behavior: "smooth" }); return;
    }
    setView(v);
  },
  back: function () { goBack(); },
  ciStart: function () {
    ui.ci = { ans: {}, ctx: "" }; ui.skillsTab = "checkin"; ui.ciStep = 0; ui.sitId = null;
    if (ui.view !== "skills") setView("skills"); else { render(); window.scrollTo(0, 0); }
  },
  ciPick: function (b) {
    if (!ui.ci) ui.ci = { ans: {}, ctx: "" };
    ui.ci.ans[b.dataset.q] = b.dataset.v; tap();
    b.setAttribute("aria-pressed", "true");
    setTimeout(function () { ui.ciStep = (typeof ui.ciStep === "number" ? ui.ciStep : 0) + 1; render(); window.scrollTo(0, 0); }, 120);
  },
  ciSkip: function () {
    var q = CHECKIN_QS[ui.ciStep]; if (q && ui.ci) delete ui.ci.ans[q.id];
    ui.ciStep = (typeof ui.ciStep === "number" ? ui.ciStep : 0) + 1; render(); window.scrollTo(0, 0);
  },
  ciShow: function () { var t = $("ciCtx"); if (t && ui.ci) ui.ci.ctx = t.value; ui.ciStep = "result"; render(); window.scrollTo(0, 0); },
  ciDone: function () { ui.ci = null; ui.ciStep = null; ui.skillsTab = "skills"; ui.skill = null; render(); window.scrollTo(0, 0); toast("Saved to your check-ins"); },
  ciList: function () { ui.skillsTab = "checkin"; ui.ciStep = "list"; ui.sitId = null; if (ui.view !== "skills") setView("skills"); else { render(); window.scrollTo(0, 0); } },
  ciSkill: function (b) {
    var i = +b.dataset.i, id = DBT_SKILLS[i] && DBT_SKILLS[i].id;
    var x = ui.ciStep === "sit" ? sitFind(ui.sitId) : (ui.ci && ui.ci.sid ? sitFind(ui.ci.sid) : null);
    if (x && id && (x.used || (x.used = [])).indexOf(id) < 0) { x.used.push(id); x.updatedAt = now(); saveP(); }
    ui.skillsTab = "skills"; ui.patterns = false; ui.skill = i; render(); window.scrollTo(0, 0);
  },
  sitOpen: function (b) { ui.skillsTab = "checkin"; ui.ciStep = "sit"; ui.sitId = b.dataset.id; render(); window.scrollTo(0, 0); },
  sitDel: function (b) {
    var x = sitFind(b.dataset.id); if (!x) return;
    ask("Delete this check-in? This can’t be undone.", "Delete", function () { x.deleted = true; x.ans = {}; x.ctx = ""; x.note = ""; x.updatedAt = now(); saveP(); goBack(); toast("Deleted"); });
  },
  sitShare: function (b) { var x = sitFind(b.dataset.id); if (!x) return; navigator.share({ title: "Check-in · " + fmtDate(ymd(new Date(x.at))), text: sitMarkdown(x) }).catch(function () {}); },
  sitCopy: function (b) { var x = sitFind(b.dataset.id); if (!x) return; openCopySheet("Copy for Notion", sitMarkdown(x), "Paste into your Situations database in Notion, or any page."); },
  sitExportAll: function () {
    var all = live(P.situations).sort(function (a, b) { return a.at - b.at; });
    if (!all.length) { toast("No check-ins yet"); return; }
    shareOrDownload("toward-check-ins-" + ymd() + ".md", all.map(sitMarkdown).join("\n---\n\n"), "text/markdown");
  },
  askClaude: function (b) {
    var x = sitFind(b.dataset.id); if (!x) return;
    var text = claudePrompt(x), url = claudeLink();
    var copied = copyNow(text);
    var w = null; try { w = window.open(url, "_blank"); } catch (e) {}
    if (!w) location.href = url;
    toast(copied ? "Copied. Paste it into the new chat." : "Opening Claude…");
  },
  setupSave: function () {
    var p1 = $("s-p1").value.trim(), p2 = $("s-p2").value.trim();
    if (!p1 || !p2) { $("s-err").classList.remove("hidden"); return; }
    S.setup.p1 = p1; S.setup.p2 = p2; S.setup.therapist = $("s-th").value.trim(); S.setup.me = ui.setupMe || "p1"; S.setup.updatedAt = now();
    save(); setView("skills");
  },
  setupMe: function (b) { ui.setupMe = b.dataset.k; document.querySelectorAll("#s-me button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); }); },
  setMe: function (b) { S.setup.me = b.dataset.k; S.setup.updatedAt = now(); ui.lens = null; ui.usView = null; save(); render(); },
  export: function () {
    var data = JSON.stringify(Object.assign({ exportedAt: new Date().toISOString(), app: "how-we-connect" }, S), null, 2);
    var blob = new Blob([data], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "how-we-connect-backup-" + ymd() + ".json";
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast("Backup exported");
  },
  erase: function () {
    ask("Erase everything in the app on this phone and start over? This can’t be undone.", "Erase and start over", function () {
      try { localStorage.removeItem(KEY); localStorage.removeItem(PKEY); } catch (e) {}
      P = { scenes: {}, why: {}, ws: [], situations: [], prefs: {} };
      S = BLANK(); ui.run = null; ui.justDone = null; setView("setup");
    });
  },

  /* prep */
  prepToSession: function () {
    var date = S.nextSession || ymd();
    var since = sinceTs();
    var flagged = live(S.log).filter(function (x) { return x.flag && x.at >= since; });
    var lines = [];
    ["p1", "p2"].forEach(function (k) {
      var p = S.prep[k] || {}, part = [];
      if (p.appreciate) part.push("Appreciated: " + p.appreciate);
      if (p.hard) part.push("Hard: " + p.hard);
      if (p.bring) part.push("Bring up: " + p.bring);
      if (part.length) lines.push(N(k) + "\n" + part.join("\n"));
    });
    if (flagged.length) lines.push("From the log\n" + flagged.map(function (x) { return "• " + x.text + " (" + N(x.who) + ")"; }).join("\n"));
    var s = { id: uid(), date: date, worked: "", notes: lines.length ? "Prep\n\n" + lines.join("\n\n") + "\n\n" : "", updatedAt: now() };
    S.sessions.push(s);
    flagged.forEach(function (x) { x.flag = false; x.updatedAt = now(); });
    S.prep = { p1: {}, p2: {}, updatedAt: now() };
    S.nextSession = "";
    save(); ui.session = s.id; setView("sessions");
  },
  goConnect: function (b) { ui.connect = b.dataset.t; if (ui.view !== "connect") setView("connect"); else { render(); window.scrollTo(0, 0); } },

  /* follow-ups */
  fuToggle: function (b) { var f = find("followups", b.dataset.id); if (f) { f.done = b.checked; f.updatedAt = now(); save(); render(); } },
  fuOwner: function (b) { ui.fuOwner = b.dataset.k; document.querySelectorAll("#fuOwner button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); }); },
  fuAdd: function (b) {
    var t = $("fuText").value.trim(); if (!t) { $("fuText").focus(); return; }
    S.followups.push({ id: uid(), sessionId: b.dataset.id, text: t, owner: ui.fuOwner || "both", done: false, updatedAt: now() });
    save(); render(); var i = $("fuText"); if (i) i.focus();
  },
  fuDel: function (b) { var f = find("followups", b.dataset.id); if (f) { f.deleted = true; f.updatedAt = now(); save(); render(); } },

  /* log */
  logTag: function (b) { ui.logTag = b.dataset.t; document.querySelectorAll("[data-act=logTag]").forEach(function (x) { x.setAttribute("aria-pressed", x === b); }); },
  logWho: function (b) { ui.logWho = b.dataset.k; document.querySelectorAll("[data-act=logWho]").forEach(function (x) { x.setAttribute("aria-pressed", x === b); }); },
  logFlag: function (b) { ui.logFlag = b.checked; },
  logAdd: function () {
    var t = $("logText").value.trim(); if (!t) { $("logText").focus(); return; }
    S.log.push({ id: uid(), at: now(), who: ui.logWho || ME(), tag: ui.logTag, text: t, flag: !!ui.logFlag, updatedAt: now() });
    ui.logFlag = false; save(); render(); toast("Added to log");
  },
  logFilter: function (b) { ui.logFilter = b.dataset.f; render(); },
  logEdit: function (b) { ui.editLog = b.dataset.id; render(); },
  logDone: function () { ui.editLog = null; save(); render(); },
  logDel: function (b) { var x = find("log", b.dataset.id); if (x) ask("Delete this entry?", "Delete", function () { x.deleted = true; x.updatedAt = now(); ui.editLog = null; save(); render(); }); },
  logFlagItem: function (b) { var x = find("log", b.dataset.id); if (x) { x.flag = !x.flag; x.updatedAt = now(); save(); render(); } },
  logFromMoment: function () { var s = SCENES.filter(function (x) { return x.id === ui.scene; })[0]; ui.logTag = "loop"; setView("log"); var ta = $("logText"); if (ta) { ta.value = s.label + ": "; ta.focus(); } },

  /* sessions */
  sessionNew: function () { var s = { id: uid(), date: ymd(), worked: "", notes: "", updatedAt: now() }; S.sessions.push(s); save(); ui.session = s.id; render(); window.scrollTo(0, 0); },
  openSession: function (b) { ui.session = b.dataset.id; if (ui.view !== "sessions") setView("sessions"); else { render(); window.scrollTo(0, 0); } },
  sessionBack: function () { goBack(); },
  sessionDel: function (b) {
    var s = find("sessions", b.dataset.id); if (!s) return;
    ask("Delete this session and its follow-ups?", "Delete", function () {
      s.deleted = true; s.updatedAt = now();
      S.followups.forEach(function (f) { if (f.sessionId === s.id) { f.deleted = true; f.updatedAt = now(); } });
      ui.session = null; save(); render();
    });
  },

  /* check-in */
  startQ: function (b) { ui.run = { who: b.dataset.k, i: 0, ans: [] }; ui.justDone = null; render(); window.scrollTo(0, 0); },
  answer: function (b) {
    var r = ui.run; r.ans[r.i] = +b.dataset.k; r.i++;
    if (r.i >= ITEMS.length) {
      var a = 0, v = 0, na = 0, nv = 0;
      ITEMS.forEach(function (it, k) { if (it.d === "a") { a += r.ans[k]; na++; } else { v += r.ans[k]; nv++; } });
      S.results[r.who] = { a: +(a / na).toFixed(1), v: +(v / nv).toFixed(1), updatedAt: now() };
      S.history.push({ id: uid(), who: r.who, a: S.results[r.who].a, v: S.results[r.who].v, at: now(), updatedAt: now() });
      ui.justDone = r.who; ui.run = null; save();
    }
    render(); window.scrollTo(0, 0);
  },
  qBack: function () { ui.run.i--; render(); },
  qCancel: function () { ui.run = null; render(); },
  resultDone: function () { ui.justDone = null; render(); window.scrollTo(0, 0); },
  useCode: function (b) {
    var p = parseCode($("cd").value);
    if (!p) { $("cdErr").classList.remove("hidden"); return; }
    p.updatedAt = now(); S.results[b.dataset.k] = p;
    S.history.push({ id: uid(), who: b.dataset.k, a: p.a, v: p.v, at: now(), updatedAt: now(), fromCode: true });
    save(); render(); toast("Added");
  },
  copy: function (b) {
    var c = b.dataset.code;
    try { navigator.clipboard.writeText(c).then(function () { b.textContent = "Copied"; }, function () { b.textContent = "Copy didn’t work. Code: " + c; }); }
    catch (e) { b.textContent = "Copy didn’t work. Code: " + c; }
  },
  skillsTab: function (b) { if ((ui.skillsTab || "skills") === "cards" && b.dataset.t !== "cards") endCards(true); ui.skillsTab = b.dataset.t; if (b.dataset.t === "skills") { ui.skill = null; ui.patterns = false; } if (b.dataset.t === "ws") { ui.wsEntry = null; ui.wsType = null; } render(); window.scrollTo(0, 0); },
  openSkill: function (b) { if (ui.skillsTab === "cards") endCards(true); ui.skillsTab = "skills"; ui.patterns = false; ui.skill = +b.dataset.i; if (ui.view !== "skills") setView("skills"); else { render(); window.scrollTo(0, 0); } },
  skillBack: function () { goBack(); },
  mod: function (b) { ui.mod = b.dataset.m; render(); },
  lvlUp: function (b) { setLvl(b.dataset.id, 1); },
  lvlDown: function (b) { setLvl(b.dataset.id, -1); },
  lvlAuto: function (b) { if (P.prefs.lvl) delete P.prefs.lvl[b.dataset.id]; saveP(); render(); toast("Your practice sets the level again"); },
  weekTask: function (t) {
    var k = t.dataset.k, n = t.dataset.n, p = DBT_WEEKS[k]; if (!p) return;
    P.prefs.wk = P.prefs.wk || {}; var d = P.prefs.wk[k] = P.prefs.wk[k] || {};
    if (t.checked) d[n] = now(); else delete d[n];
    saveP();
    document.querySelectorAll('[data-act="weekTask"][data-k="' + k + '"][data-n="' + n + '"]').forEach(function (x) { x.checked = t.checked; });
    var c = p.tasks.filter(function (_, i) { return d[i]; }).length;
    document.querySelectorAll('[data-wkc="' + k + '"]').forEach(function (x) { x.textContent = c + ' of ' + p.tasks.length + ' done'; });
    if (t.checked && c === p.tasks.length) toast("Week plan done. Nice work.");
  },
  patterns: function () { ui.skillsTab = "skills"; ui.skill = null; ui.patterns = true; if (ui.view !== "skills") setView("skills"); else { render(); window.scrollTo(0, 0); } },
  patternsBack: function () { goBack(); },
  setPron: function (b) { S.setup["pn" + b.dataset.n] = b.dataset.v; S.setup.updatedAt = now(); save(); render(); },
  prefCourse: function (b) { P.prefs.hideCourse = !b.checked; saveP(); render(); },
  wsNew: function (b) {
    var e = { id: uid(), w: b.dataset.w, at: now(), updatedAt: now(), v: {} };
    if (b.dataset.b) e.v.b = b.dataset.b;
    P.ws.push(e); saveP();
    if (ui.skillsTab === "cards") endCards(true);
    ui.skillsTab = "ws"; ui.wsEntry = e.id; ui.wsType = null;
    if (ui.view !== "skills") setView("skills"); else { render(); window.scrollTo(0, 0); }
  },
  wsOpen: function (b) { ui.skillsTab = "ws"; ui.wsEntry = b.dataset.id; render(); window.scrollTo(0, 0); },
  wsShowType: function (b) { ui.skillsTab = "ws"; ui.wsEntry = null; ui.wsType = b.dataset.w || null; if (ui.view !== "skills") setView("skills"); else { render(); window.scrollTo(0, 0); } },
  wsBack: function () { goBack(); },
  wsPick: function (b) {
    var e = wsFind(ui.wsEntry); if (!e) return;
    var f = b.dataset.f, v = b.dataset.v;
    if (String(e.v[f]) === v) delete e.v[f]; else e.v[f] = v;
    e.updatedAt = now(); saveP(); tap();
    var y = window.scrollY; render(); window.scrollTo(0, y);
  },
  wsShare: function () {
    var e = wsFind(ui.wsEntry); if (!e) return;
    var d = wsDef(e.w), md = wsMarkdown(e);
    navigator.share({ title: d.name + " · " + fmtDate(ymd(new Date(e.at))), text: md }).catch(function () {});
  },
  wsCopy: function () {
    var e = wsFind(ui.wsEntry); if (!e) return;
    openCopySheet("Copy for Notion", wsMarkdown(e), "Paste into a new page in your Worksheets database in Notion, or any page.");
  },
  wsDel: function () {
    var e = wsFind(ui.wsEntry); if (!e) return;
    ask("Delete this worksheet? This can’t be undone.", "Delete", function () { e.deleted = true; e.updatedAt = now(); e.v = {}; saveP(); goBack(); toast("Deleted"); });
  },
  wsExportAll: function () {
    var all = live(P.ws).filter(function (e) { return wsDef(e.w) && wsFilled(e); }).sort(function (a, b) { return a.at - b.at; });
    if (!all.length) { toast("No filled-in worksheets yet"); return; }
    shareOrDownload("toward-worksheets-" + ymd() + ".md", all.map(wsMarkdown).join("\n---\n\n"), "text/markdown");
  },
  privateExport: function () {
    var data = JSON.stringify({ app: "toward-private", v: 1, exportedAt: new Date().toISOString(), scenes: P.scenes, why: P.why, ws: P.ws, situations: P.situations, prefs: { claudeUrl: P.prefs.claudeUrl || "" } }, null, 2);
    shareOrDownload("toward-private-" + ymd() + ".json", data, "application/json");
  },
  courseEdit: function () { openCourseSheet(); },
  cMod: function (b) { ui.cmod = b.dataset.m; document.querySelectorAll("#cMod button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); }); },
  cShift: function (b) {
    var inp = $("cStart"); if (!inp) return;
    var d = parseYmd(inp.value || ymd()); if (inp.value) d.setDate(d.getDate() + (+b.dataset.d)); inp.value = ymd(d); cWkLabel();
  },
  courseSave: function () {
    var v = ($("cStart") || {}).value;
    S.course = { mod: ui.cmod || S.course.mod, start: v || "", updatedAt: now() };
    ui.mod = S.course.mod; ui.deck = null; ui.order = null; ui.pos = 0;
    save(); var w = document.querySelector(".sheetwrap"); if (w) w.remove(); render(); toast("Saved");
  },
  target: function (b) { ui.target = +b.dataset.s; render(); },
  startPractice: function (b) { startPractice(+b.dataset.i); },
  finishPractice: function () { finishPractice(); },
  cancelPractice: function () { cancelPractice(); },
  logPractice: function (b) { var i = +b.dataset.i; openPracticeSheet({ kind: "skill", i: i, skill: DBT_SKILLS[i].id, seconds: 0, at: now() }); },
  practiceWho: function (b) { ui.practiceWho = b.dataset.k; document.querySelectorAll("#practiceWho button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); }); },
  helpful: function (b) { ui.helpful = +b.dataset.n; document.querySelectorAll("#pHelp button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); }); },
  practiceSave: function () { savePractice(); },
  practiceOpen: function (b) { openPracticeDetail(b.dataset.id); },
  practiceDel: function (b) {
    var x = find("log", b.dataset.id); if (!x) return;
    ask("Delete this practice?", "Delete", function () { x.deleted = true; x.updatedAt = now(); save(); render(); });
  },
  finishCards: function () { endCards(false); },
  practiceCopy: function () { openCopySheet("Practice for Notion", practiceText(), "Paste into your DBT page in Notion, or into a row of your Practice Log."); },
  practiceCsv: function () { shareOrDownload("toward-practice-" + ymd() + ".csv", practiceCsv(), "text/csv"); },
  deck: function (b) { if (ui.cards && ui.cards.deck !== b.dataset.d) endCards(true); ui.deck = b.dataset.d; ui.order = null; ui.pos = 0; ui.flipped = false; render(); },
  flip: function () { ui.flipped = !ui.flipped; var f = document.querySelector(".flip"); if (f) f.classList.toggle("on", ui.flipped); },
  cardPrev: function () { if ((ui.pos || 0) > 0) { ui.pos--; ui.flipped = false; render(); } },
  cardNext: function () { var o = deckOrder(); ui.pos = (ui.pos || 0) >= o.length - 1 ? 0 : (ui.pos || 0) + 1; ui.flipped = false; render(); },
  shuffle: function () {
    var o = deckOrder().slice();
    for (var i = o.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = o[i]; o[i] = o[j]; o[j] = t; }
    ui.order = o; ui.pos = 0; ui.flipped = false; render(); toast("Shuffled");
  },
  dotInfo: function (b) { dotInfo(b.dataset.k); },
  notion: function () { ui.notionRange = ui.notionRange || "week"; openNotion(); },
  notionRange: function (b) { ui.notionRange = b.dataset.r; openNotion(); },
  notionCopy: function (b) { copyText($("notionText").value, b); },
  notionShare: function () {
    var t = $("notionText").value;
    navigator.share({ title: "Toward weekly summary", text: t }).catch(function () {});
  },
  installNow: function () {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    deferredInstall.userChoice.finally(function () { deferredInstall = null; render(); });
  },
  installHide: function () { try { localStorage.setItem(KEY + "-installhint", "1"); } catch (e) {} render(); },
  scene: function (b) { ui.scene = b.dataset.s; render(); },
  lens: function (b) { ui.lens = b.dataset.k; render(); },
  usView: function (b) { ui.usView = b.dataset.k; render(); },
  moveCheck: function (b) { S.checks[b.dataset.id] = b.checked; save(); render(); },
  newWeek: function () { S.checks = {}; save(); render(); toast("New week started"); }
};
function find(coll, id) { return S[coll].filter(function (x) { return x.id === id; })[0]; }

document.addEventListener("click", function (e) {
  var b = e.target.closest("[data-act]");
  if (!b) return;
  var act = b.dataset.act;
  if (b.type === "checkbox") return; // handled on change
  if (A[act]) { e.preventDefault(); if (act === "answer" || act === "logAdd" || act === "fuAdd" || act === "nav") tap(); A[act](b); }
});
document.addEventListener("keydown", function (e) {
  var g = e.target.closest && e.target.closest(".dot");
  if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); dotInfo(g.dataset.k); }
});
document.addEventListener("change", function (e) {
  var t = e.target;
  if (t.type === "checkbox" && t.dataset.act && A[t.dataset.act]) A[t.dataset.act](t);
  if (t.id === "importFile" && t.files && t.files[0]) importFile(t.files[0]);
  if (t.dataset.bind && t.hasAttribute("data-rerender")) { bindValue(t); save(); render(); }
});
document.addEventListener("input", function (e) {
  var t = e.target;
  if (t.id === "cStart") cWkLabel();
  if (t.id === "skillQ") { onSkillSearch(t); return; }
  if (t.id === "ciCtx" && ui.ci) { ui.ci.ctx = t.value; return; }
  if (t.dataset.sitnote) { var sx = sitFind(t.dataset.sitnote); if (sx) { sx.note = t.value; sx.updatedAt = now(); savePSoon(); } return; }
  if (t.id === "claudeUrl") { P.prefs.claudeUrl = t.value.trim(); savePSoon(); return; }
  if (t.dataset.wsf) { var we = wsFind(ui.wsEntry); if (we) { we.v[t.dataset.wsf] = t.value; we.updatedAt = now(); savePSoon(); } }
  if (t.dataset.bind) { bindValue(t); saveSoon(); }
});
window.addEventListener("pagehide", function () { saveP(); });

function bindValue(t) {
  var parts = t.dataset.bind.split("|"), kind = parts[0], id = parts[1], field = parts[2], val = t.value;
  if (kind === "root") { S[field] = val; return; }
  if (kind === "setup") { S.setup[field] = val; S.setup.updatedAt = now(); return; }
  if (kind === "prep") { S.prep[id] = S.prep[id] || {}; S.prep[id][field] = val; S.prep.updatedAt = now(); return; }
  var x = find(kind, id); if (x) { x[field] = val; x.updatedAt = now(); }
}

/* ================= import / merge ================= */
function importFile(file) {
  var r = new FileReader();
  r.onload = function () {
    var inc;
    try { inc = JSON.parse(r.result); } catch (e) { toast("That file isn’t a How We Connect backup."); return; }
    if (inc && inc.app === "toward-private") { mergeP(inc); saveP(); render(); return; }
    if (!inc || inc.app !== "how-we-connect") { toast("That file isn’t a Toward backup."); return; }
    merge(inc); save(); render(); toast("Backup imported and merged");
  };
  r.onerror = function () { toast("Couldn’t read that file. Try exporting it again."); };
  r.readAsText(file);
}
/* A private file replaces your personal moments and notes, and merges worksheets. */
function mergeP(inc) {
  var nScenes = 0;
  if (inc.scenes && typeof inc.scenes === "object") { P.scenes = inc.scenes; Object.keys(P.scenes).forEach(function (k) { nScenes += (P.scenes[k] || []).length; }); }
  if (inc.why && typeof inc.why === "object") P.why = inc.why;
  var map = {}; P.ws.forEach(function (x) { map[x.id] = x; });
  (Array.isArray(inc.ws) ? inc.ws : []).forEach(function (x) {
    if (!x || !x.id) return;
    if (!map[x.id] || (x.updatedAt || 0) > (map[x.id].updatedAt || 0)) map[x.id] = x;
  });
  P.ws = Object.keys(map).map(function (id) { return map[id]; });
  var smap = {}; P.situations.forEach(function (x) { smap[x.id] = x; });
  (Array.isArray(inc.situations) ? inc.situations : []).forEach(function (x) {
    if (x && x.id && (!smap[x.id] || (x.updatedAt || 0) > (smap[x.id].updatedAt || 0))) smap[x.id] = x;
  });
  P.situations = Object.keys(smap).map(function (id) { return smap[id]; });
  if (inc.prefs && inc.prefs.claudeUrl && !P.prefs.claudeUrl) P.prefs.claudeUrl = inc.prefs.claudeUrl;
  toast("Private file added" + (nScenes ? ": " + nScenes + " personal moments" : ""));
}
function merge(inc) {
  if (!Array.isArray(inc.history)) inc.history = [];
  ["sessions", "followups", "log", "history"].forEach(function (k) {
    var map = {};
    S[k].forEach(function (x) { map[x.id] = x; });
    (Array.isArray(inc[k]) ? inc[k] : []).forEach(function (x) {
      if (!x || !x.id) return;
      if (!map[x.id] || (x.updatedAt || 0) > (map[x.id].updatedAt || 0)) map[x.id] = x;
    });
    S[k] = Object.keys(map).map(function (id) { return map[id]; });
  });
  if (inc.results) ["p1", "p2"].forEach(function (k) {
    var a = S.results[k], b = inc.results[k];
    if (b && (!a || (b.updatedAt || 0) > (a.updatedAt || 0))) S.results[k] = b;
  });
  if (inc.prep && (inc.prep.updatedAt || 0) > (S.prep.updatedAt || 0)) S.prep = inc.prep;
  if (inc.checks) Object.keys(inc.checks).forEach(function (k) { if (inc.checks[k]) S.checks[k] = true; });
  if (!S.nextSession && inc.nextSession) S.nextSession = inc.nextSession;
  if (inc.course && inc.course.mod && inc.courseV === 2 && (inc.course.updatedAt || 0) > (S.course.updatedAt || 0)) S.course = inc.course;
  if (inc.setup) {
    ["p1", "p2", "therapist"].forEach(function (k) { if (!S.setup[k] && inc.setup[k]) S.setup[k] = inc.setup[k]; });
  }
}

/* ================= start ================= */
/* Emergency reset: open the app's link with #reset at the end to erase this phone and start over. */
function hardReset() {
  try { localStorage.removeItem(KEY); localStorage.removeItem(PKEY); } catch (e) {}
  P = { scenes: {}, why: {}, ws: [], situations: [], prefs: {} };
  S = BLANK(); ui.run = null; ui.justDone = null; ui.session = null;
  history.replaceState(null, "", "#setup");
}
if (S.active) { var ai = skillIdx(S.active.skill); if (ai < 0) S.active = null; else S.active.i = ai; }
if (S.active) startTicker();
document.addEventListener("visibilitychange", function () {
  if (document.visibilityState === "hidden" && ui.cards) { endCards(true); }
  if (document.visibilityState === "visible" && ui.view === "skills" && ui.skillsTab === "cards" && !ui.cards) cardSession();
});
function askReset() {
  ask("Start over? This erases everything saved in this app on this phone.", "Erase and start over",
    function () { hardReset(); setView("setup", false); },
    function () { setView("skills"); });
}
window.addEventListener("hashchange", function () { if (location.hash === "#reset") askReset(); });
if (location.hash === "#reset") { history.replaceState(null, "", "#skills"); setView("skills", false); askReset(); }
else {
  /* Always open on Skills. A Home Screen icon added earlier may still launch with #prep, so that opens Skills too.
     The Prep shortcut uses #goprep. */
  var startAt = (location.hash || "").slice(1);
  if (!startAt || startAt === "prep") startAt = "skills";
  if (startAt === "goprep") startAt = "prep";
  setView(startAt, true);
}
})();
