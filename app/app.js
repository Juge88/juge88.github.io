'use strict';
/* Bench — piece log, stories, listings, QR tags, template catalog, board and bowl designers, wood stock. */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pad = n => String(n).padStart(3, '0');
const today = () => { const d = new Date(), two = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };   // the date where you are (toISOString is London's, a day ahead every evening)
const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
const clone = o => JSON.parse(JSON.stringify(o));
const bridge = window.Android || null;
const APP_VERSION = '2.1.12';

/* ---------- Storage ---------- */
const KEY = 'bench.v1';
let S;
function load() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
  S = raw || {};
  S.pieces ??= [];
  S.templates ??= [];
  S.finishes ??= structuredClone(DEFAULT_FINISHES);
  S.settings = Object.assign(structuredClone(DEFAULT_SETTINGS), S.settings || {});
  S.printed ??= {};
  S.tplEdits ??= {};
  S.hiddenTpls ??= [];
  S.hiddenGroups ??= [];
  S.woodEdits ??= {};
  S.kinds ??= structuredClone(DEFAULT_KINDS);
  S.stock ??= {};
  S.projects ??= [];
  migrate();
  tidyTemplates();
}
/* Some templates have been redrawn: A2 is Frame now, A5 has a new shape. The new shape has an id of its own, and the old
   one keeps its id and steps out of the Catalog (RETIRED_TEMPLATES). So a piece logged with the old shape keeps its drawing
   and its story here, on the computer, on its web page and on a tag already printed.
   This moves what you had on the old one over to the new one. It runs at every start and does nothing once that's done,
   so it also tidies up after a computer that was still on the older app. */
const RETIRED = typeof RETIRED_TEMPLATES !== 'undefined' ? RETIRED_TEMPLATES : [];
const loggedAt = p => parseInt(String(p.id).slice(0, 8), 36) || Date.parse(p.date || '') || 0;   // a piece's id starts with the moment it was logged
function tidyTemplates() {
  let did = false;
  const move = (from, to, when = () => true) => S.pieces.forEach(p => { for (const k in p.templates || {}) if (p.templates[k] === from && when(p)) p.templates[k] = to; });
  const under = t => { for (let i = 0; t && t.replaces && i < 99; i++) { const up = S.templates.find(x => x.id === t.replaces); if (!up) return t.replaces; t = up; } return ''; };   // the built-in one your versions sit on
  for (const old of [...RETIRED].sort((a, b) => Date.parse(b.until) - Date.parse(a.until))) {   // the latest change first, so your latest notes win
    const now = BUILTIN_TEMPLATES.find(t => t.code === old.code); if (!now) continue;
    // You imported the new one yourself? The built-in one takes its place. Pieces logged since it existed go along; earlier ones were the old shape.
    const mine = S.templates.find(t => t.id === old.id);
    if (mine) {
      const same = G.sameShape(mine, old), from = Date.parse(old.until);
      if (!same) move(old.id, now.id, p => loggedAt(p) >= from);
      swapMine(mine, now.id); did = true;
    }
    // Versions you put on top of the old one yourself: if it's the same shape as the new built-in one, that takes over. Any other steps out and stays with its pieces.
    for (const t of S.templates.filter(t => under(t) === old.id)) {
      if (G.sameShape(t, now)) { move(t.id, now.id); if (S.printed[t.id]) S.printed[now.id] ||= S.printed[t.id]; delete S.printed[t.id]; swapMine(t, now.id); }
      else if (!t.retired) { moveNotes(t, now.id); retireOwn(t); } else continue;
      did = true;
    }
    // Notes and colors come along. A new name or story text only stays with the old one when the template itself was renamed.
    if (S.tplEdits[old.id]) {
      const keep = { ...S.tplEdits[old.id] }; if (old.renamed) { delete keep.name; delete keep.inspiration; }
      for (const k in keep) if ((S.tplEdits[now.id] || {})[k] === undefined) { (S.tplEdits[now.id] ||= {})[k] = keep[k]; did = true; }
    }
    if (S.printed[old.id]) { if (old.tick && !S.printed[now.id]) S.printed[now.id] = S.printed[old.id]; delete S.printed[old.id]; did = true; }
    if (S.hiddenTpls.includes(old.id)) { S.hiddenTpls = S.hiddenTpls.filter(x => x !== old.id); did = true; }
  }
  if (did) save();
}
// Takes out a template you imported now that Bench has it built in. Your notes and colors move to the built-in one.
function moveNotes(mine, id) {
  const keep = {}; ['notes', 'printColor', 'print'].forEach(k => { if (mine[k] !== undefined && mine[k] !== '') keep[k] = mine[k]; });
  if (Object.keys(keep).length) S.tplEdits[id] = { ...(S.tplEdits[id] || {}), ...keep };
}
function swapMine(mine, id) {
  moveNotes(mine, id);
  S.templates = S.templates.filter(t => t !== mine);
  photoDel('stl:' + mine.id);
}
function migrate() {
  const v = S.version || 1;
  if (v < 2) {
    // 1.0 kept every wood in S.woods. Library woods move to the shop list; custom ones stay.
    const libIds = new Set(WOOD_LIBRARY.map(w => w[0]));
    const old = S.woods || [];
    S.shop = old.length ? old.filter(w => libIds.has(w.id)).map(w => w.id) : DEFAULT_SHOP.slice();
    S.woods = old.filter(w => !libIds.has(w.id)).map(w => ({ ...w, custom: true }));
    S.woods.forEach(w => S.shop.includes(w.id) || S.shop.push(w.id));
    // Spoon and spatula become one "Kitchen tool" type named by its head
    const custom = (S.types || []).filter(t => !DEFAULT_TYPES.some(d => d.id === t.id) && !['spoon', 'spatula'].includes(t.id));
    S.types = [...structuredClone(DEFAULT_TYPES), ...custom];
    S.pieces.forEach(p => {
      if (p.type === 'spoon' || p.type === 'spatula') p.type = 'kitchen';
      p.buildPhotos ??= []; p.special ??= '';
    });
    const oldGroups = (S.groups || []).filter(g => !DEFAULT_GROUPS.some(d => d.id === g.id));
    S.groups = [...structuredClone(DEFAULT_GROUPS), ...oldGroups];
    if (S.previewWoods) S.previewWoods = S.previewWoods.filter(id => woodById(id));
    S.version = 2; save();
  }
  if ((S.version || 1) < 3) {
    const k = (S.types || []).find(t => t.id === 'knife'), d = DEFAULT_TYPES.find(t => t.id === 'knife');
    if (k && k.care === OLD_DEFAULTS.knifeCare) k.care = d.care;
    if (k && k.build === OLD_DEFAULTS.knifeBuild) k.build = d.build;
    S.version = 3; save();
  }
  if ((S.version || 1) < 4) {
    const d = DEFAULT_TYPES.find(t => t.id === 'bowl');
    if (d && !(S.types || []).some(t => t.id === 'bowl')) { S.types ||= []; const i = S.types.findIndex(t => t.id === 'pushpull'); S.types.splice(i < 0 ? S.types.length : i, 0, structuredClone(d)); }
    S.version = 4; save();
  }
  if ((S.version || 1) < 5) {
    S.types ??= structuredClone(DEFAULT_TYPES);
    S.settings.grain ??= true;
    S.version = 5; save();
  }
  if ((S.version || 1) < 6) {
    // 1.7: boards snap to whole blocks, brick gets real mortar, two-step boards are end grain
    S.types ??= structuredClone(DEFAULT_TYPES);
    S.pieces.forEach(p => {
      if (!typeById(p.type).board) return;
      const old = p.board || null;
      p.board = BD.upgrade(old, p.woods || []);
      if (old && old.done) p.board.done = BD.doneIds(old, BD.cutList(p.board).steps);
      p.woods = BD.woods(p.board);
    });
    S.stock ??= {};
    S.version = 6; save();
  }
  if ((S.version || 1) < 7) {
    // The dovetail is only in the 3D-printed templates, not in the wood, so the story no longer says it
    const k = (S.types || []).find(t => t.id === 'kitchen'), d = DEFAULT_TYPES.find(t => t.id === 'kitchen');
    if (k && d && k.build === OLD_DEFAULTS.kitchenBuild) k.build = d.build;
    S.version = 7; save();
  }
  if ((S.version || 1) < 9) {
    // 2.0: the new master set. New sections and the spurtle join the lists, unless you removed a section yourself.
    for (const g of DEFAULT_GROUPS) if (!S.groups?.some(x => x.id === g.id)) { S.groups ||= []; const at = S.groups.findIndex(x => x.id === 'shop-extras'); S.groups.splice(at < 0 ? S.groups.length : at, 0, structuredClone(g)); }
    for (const k of DEFAULT_KINDS) if (!S.kinds.some(x => x.id === k.id)) S.kinds.push(structuredClone(k));
  }
  if ((S.version || 1) < 10) {
    // Templates you imported that are now built in (drill guide, blade guard, and in 2.0.1 the side views) give way to the built-in ones. Your notes, colors and printed dates carry over.
    S.templates = S.templates.filter(t => {
      const b = BUILTIN_TEMPLATES.find(x => x.id === t.id);
      if (!b || !G.sameShape(t, b)) return true;
      const keep = {}; ['notes', 'printColor', 'print', 'inspiration'].forEach(k => { if (t[k] !== undefined && t[k] !== '' && t[k] !== b[k]) keep[k] = t[k]; });
      if (Object.keys(keep).length) S.tplEdits[t.id] = { ...(S.tplEdits[t.id] || {}), ...keep };
      photoDel('stl:' + t.id);
      return false;
    });
  }
  if ((S.version || 1) < 8) {
    // 2.0: sold pieces keep the story their buyer has, from here on, even when Bench learns new wording
    S.pieces.forEach(p => { if (p.status === 'sold' && !p.storyEdited && !p.storyLocked) { try { p.story = genStory(p); p.storyLocked = true; } catch (e) {} } });
  }
  if ((S.version || 1) < 11) {
    // Every knife is $50: the knife type remembers it, and unsold knives without a price pick it up
    const kn = S.types.find(t => t.id === 'knife'); if (kn && kn.price == null) kn.price = '50';
    for (const p of S.pieces) { const t = S.types.find(x => x.id === p.type); if (p.status !== 'sold' && !String(p.price || '').trim() && t && t.price) p.price = t.price; }
    if (!S.settings.area) S.settings.area = 'Pioneer';
  }
  if ((S.version || 1) < 12) {
    // 2.1.9: A6 Rake is new, A2 is Frame, A5 and the wall hanger were redrawn. Any of them you imported yourself gives way to the built-in one.
    // (A2 and A5 are handled in tidyTemplates, because their old shapes stay with the pieces that used them.)
    for (const id of ['A6', 'X1']) {
      const mine = S.templates.find(t => t.id === id); if (!mine) continue;
      swapMine(mine, id);
      if (id === 'A6') delete S.printed.A6;   // new shape, not printed yet
    }
    for (const id of ['A2.2', 'A5.2', 'A6', 'X1']) {   // imported under a number of your own
      const b = BUILTIN_TEMPLATES.find(t => t.id === id); if (!b) continue;
      for (const mine of S.templates.filter(t => !RETIRED.some(o => o.id === t.id) && G.sameShape(t, b))) {
        S.pieces.forEach(p => { for (const k in p.templates || {}) if (p.templates[k] === mine.id) p.templates[k] = id; });
        if (S.printed[mine.id] && (id === 'A2.2' || id === 'X1') && !S.printed[id]) S.printed[id] = S.printed[mine.id];
        delete S.printed[mine.id]; swapMine(mine, id);
      }
    }
    if (S.tplEdits.X1) delete S.tplEdits.X1.inspiration;   // the new hanger comes with its own text
    S.hiddenTpls = S.hiddenTpls.filter(x => x !== 'X1');
    S.version = 12; save();
  }
  GR.on = S.settings.grain !== false;
  S.shop ??= DEFAULT_SHOP.slice();
  S.woods ??= [];
  S.types ??= structuredClone(DEFAULT_TYPES);
  S.groups ??= structuredClone(DEFAULT_GROUPS);
  S.previewWoods = (S.previewWoods && S.previewWoods.length) ? S.previewWoods : ['walnut', 'maple', 'walnut', 'cherry', 'walnut', 'maple', 'walnut'];
}
let planCache = new Map();   // story wording choices, worked out once per change
function save() {
  planCache = new Map();
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch (e) { toast('Could not save. Storage is full; back up and remove old photos.'); }
}

const db = new Promise((res, rej) => {
  const r = indexedDB.open('bench-photos', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('p');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
async function photoPut(id, dataUrl) { const d = await db; return new Promise((res, rej) => { const t = d.transaction('p', 'readwrite'); t.objectStore('p').put(dataUrl, id); t.oncomplete = res; t.onerror = rej; }); }
async function photoGet(id) { const d = await db; return new Promise(res => { const r = d.transaction('p').objectStore('p').get(id); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }); }
async function photoDel(id) { const d = await db; return new Promise(res => { const t = d.transaction('p', 'readwrite'); t.objectStore('p').delete(id); t.oncomplete = res; t.onerror = res; }); }
async function fillPhotos(root = document) {
  for (const img of $$('img[data-photo]', root)) { const src = await photoGet(img.dataset.photo); if (src) img.src = src; else img.remove(); }
}

/* ---------- Lookups ---------- */
const LIB = WOOD_LIBRARY.map(([id, name, color, color2, origin, story]) => ({ id, name, color, color2, origin, story, janka: (typeof WOOD_JANKA !== 'undefined' && WOOD_JANKA[id]) || null }));
const lbf = n => n ? Number(n).toLocaleString('en-US') + ' lbf' : '';
function woodById(id) {
  const c = (S.woods || []).find(w => w.id === id); if (c) return c;
  const l = LIB.find(w => w.id === id); return l ? { ...l, ...(S.woodEdits?.[id] || {}) } : null;
}
const woodName = id => woodById(id)?.name || id;
function editDist(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j), cur = new Array(n + 1);
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    [prev, cur] = [cur, prev];
  }
  return prev[n];
}
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
// Search woods by name, other names and origin; when nothing matches, offer close spellings ("did you mean").
function findWoods(q, pool = allWoods()) {
  q = norm(q); if (!q) return { hits: pool, guesses: [] };
  const names = w => [w.name, ...((typeof WOOD_ALIASES !== 'undefined' && WOOD_ALIASES[w.id]) || [])].map(norm);
  const hits = pool.filter(w => names(w).some(n => n.includes(q)) || norm(w.origin).includes(q));
  hits.sort((a, b) => (norm(a.name).startsWith(q) ? 0 : 1) - (norm(b.name).startsWith(q) ? 0 : 1) || a.name.localeCompare(b.name));
  if (hits.length) return { hits, guesses: [] };
  if (/\s?wood$/.test(q) && q.replace(/\s?wood$/, '').length > 2) { const r = findWoods(q.replace(/\s?wood$/, ''), pool); if (r.hits.length) return r; }
  const scored = pool.map(w => {
    let best = Infinity;
    for (const n of names(w)) {
      best = Math.min(best, editDist(q, n), editDist(q, n.slice(0, q.length + 1)) + 0.5);
      for (const word of n.split(' ')) if (word.length > 3) best = Math.min(best, editDist(q, word) + 0.3);
    }
    return { w, d: best };
  }).filter(x => x.d <= Math.max(1.5, q.length * 0.34)).sort((a, b) => a.d - b.d);
  return { hits: [], guesses: scored.slice(0, 4).map(x => x.w) };
}
const woodSub = w => [w.origin, w.janka ? lbf(w.janka) : '', stockOf(w.id).bf != null ? `${fmtBf(stockOf(w.id).bf)} bd ft on hand` : ''].filter(Boolean).join(', ');
const swatch = (w, size = 32, r = 9) => `<span class="sw" style="width:${size}px;height:${size}px;border-radius:${r}px;flex:none;background:linear-gradient(90deg,${w.color},${w.color2 || w.color});box-shadow:inset 0 0 0 1px #0005"></span>`;
const woodRow = (w, extra = '') => `${swatch(w)}<div class="grow"><div class="t">${esc(w.name)}</div><div class="s">${esc(woodSub(w))}</div></div>${extra}`;
const allWoods = () => [...LIB.map(w => woodById(w.id)), ...S.woods].sort((a, b) => a.name.localeCompare(b.name));
const shopWoods = () => S.shop.map(woodById).filter(Boolean);
// The Catalog. When you bring in a new version of a template it gets an id of its own and says which one it replaces, so only
// the newest shows, in the same spot. withHidden adds the built-in ones you removed.
function allTemplates(withHidden) {
  const own = S.templates.filter(t => !t.retired), ids = new Set(own.map(t => t.id)), next = new Map(own.filter(t => t.replaces).map(t => [t.replaces, t]));
  const newest = t => { for (let i = 0; next.has(t.id) && i < 99; i++) t = next.get(t.id); return t; };
  const out = [], put = t => { if (!out.includes(t)) out.push(t); };
  for (const b of BUILTIN_TEMPLATES) {
    if (ids.has(b.id)) continue;
    const t = newest(b);
    if (t !== b) put(t); else if (withHidden || !S.hiddenTpls.includes(b.id)) out.push({ ...b, ...(S.tplEdits[b.id] || {}) });
  }
  own.forEach(t => put(newest(t)));
  return out;
}
// Any template a piece was logged with, also one that was removed or replaced since, so the piece still draws
const tplById = id => allTemplates(true).find(t => t.id === id) || S.templates.find(t => t.id === id) || builtinTpl(id);
const builtinTpl = id => { const t = BUILTIN_TEMPLATES.find(x => x.id === id) || RETIRED.find(x => x.id === id); return t && { ...t, ...(S.tplEdits[id] || {}) }; };
const isOldTpl = t => !!t && (!!t.retired || !allTemplates(true).some(x => x.id === t.id));
// The template a number stands for today. Files are named by number (A5_arm_reverse_steep.stl), and a number can have older versions.
const currentTpl = code => allTemplates().find(t => t.code === code) || allTemplates(true).find(t => t.code === code);
const usesOf = id => S.pieces.filter(p => Object.values(p.templates || {}).includes(id));
const nPieces = n => `${n} logged piece${n === 1 ? '' : 's'}`;
const typeById = id => S.types.find(t => t.id === id) || { id, name: 'Piece', noun: 'piece', slots: [], join: 'none', build: '', care: '' };
const liveGroups = () => S.groups.filter(g => !(S.hiddenGroups || []).includes(g.id));
const groupById = id => S.groups.find(g => g.id === id) || { id, name: id, prefix: '' };
const kindById = id => S.kinds.find(k => k.id === id);
const finishByName = n => S.finishes.find(f => f.name === n);
// widths (inches, one per strip) make strips their real thickness; without them strips share the blank evenly
const colorsOf = (ids, widths, cols) => { const ws = (ids && ids.length ? ids : ['maple']).map((id, i) => { const w = woodById(id); let o = w && widths && widths[i] > 0 ? { ...w, w: widths[i] } : w; if (o && cols && cols[i]) o = { ...o, color: cols[i][0], color2: cols[i][1] || cols[i][0] }; return o; }).filter(Boolean); return ws.length ? ws : [{ color: '#c9a57a', color2: '#d4b088' }]; };
// Colors taken from a photo of the real piece. They only count while the strips are still the ones that photo made.
const colsValid = p => p.cols && p.cols.length === p.woods.length && p.colsSig === p.woods.join(',');
const colsOf = p => colorsOf(p.woods, stripW(p), colsValid(p) ? p.cols : null);
const stripW = p => p.widths && p.widths.length === p.woods.length ? p.widths : null;
const pieceTpls = p => typeById(p.type).slots.map(s => tplById((p.templates || {})[s.name])).filter(Boolean);

function headKind(p) {
  const t = typeById(p.type); if (!t.byKind) return null;
  const head = pieceTpls(p).find(x => x.group === 'kitchen-head' || x.kind);
  return head && head.kind ? (kindById(head.kind) || { id: head.kind, name: cap(head.kind), noun: head.kind, care: '' }) : null;
}
function typeName(p) { const k = headKind(p); return k ? k.name : typeById(p.type).name; }
function nounOf(p) { const k = headKind(p); return k ? k.noun : typeById(p.type).noun; }
function careOf(p) {
  const t = typeById(p.type), k = headKind(p);
  if (k && k.care) return k.care;
  if (t.board && p.board && (p.board.style === 'end' || p.board.style === 'multi') && t.care === CARE.board) return CARE['board-end'];
  if (t.bowl && p.bowl && p.bowl.kind === 'epoxy' && t.care === CARE.bowl) return CARE['bowl-epoxy'];
  return t.care;
}
const pieceTitle = p => `${typeName(p)} No. ${pad(p.no)}`;

/* ---------- Wood stock and money ---------- */
const ROUGH = 1.3;   // rough lumber to milled stock: about 30% goes to jointing, planing and ripping
const stockOf = id => (S.stock && S.stock[id]) || {};
const fmtBf = n => (Math.round(n * 10) / 10).toLocaleString('en-US');
const num$ = v => { const n = parseFloat(String(v ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) ? n : null; };
const fmt$ = n => '$' + Math.round(n).toLocaleString('en-US');
// Milled board feet the piece needs per wood, from its cut list
function woodNeeds(p) {
  const t = typeById(p.type);
  if (t.board && p.board) return BD.cutList(p.board).woods.map(e => ({ wood: e.wood, bf: e.bf }));
  if (t.bowl && p.bowl && p.bowl.kind === 'seg') {
    const c = B.cutList(p.bowl), out = c.woods.map(e => ({ wood: e.wood, bf: e.length * e.width * e.thick / 144 }));
    if (c.base) { const e = out.find(x => x.wood === c.base.wood); const bf = c.base.size * c.base.size * c.base.thick / 144; if (e) e.bf += bf; else out.push({ wood: c.base.wood, bf }); }
    return out;
  }
  return [];
}
// Wood cost: what you entered, or an estimate from the cut list when every wood has a price
function woodCost(p) {
  const typed = num$(p.cost); if (typed != null && String(p.cost).trim() !== '') return { v: typed, est: false };
  const needs = woodNeeds(p); if (!needs.length) return null;
  let sum = 0; for (const n of needs) { const c = stockOf(n.wood).cost; if (!(c > 0)) return null; sum += n.bf * ROUGH * c; }
  return { v: sum, est: true };
}

// Woods that read well together: keep the first, then whichever contrasts most with it
function contrastPair(ids) {
  const ws = (ids || []).map(woodById).filter(Boolean); if (ws.length < 2) return ids || [];
  const a = ws[0]; let best = ws[1], d = -1;
  for (const w of ws.slice(1, 8)) { const x = Math.abs(lum(w.color) - lum(a.color)); if (x > d) { d = x; best = w; } }
  return [a.id, best.id, ...ids.filter(i => i !== a.id && i !== best.id)];
}
const newBoard = () => BD.defaults(contrastPair(S.shop));

/* ---------- Fractions ---------- */
function fracParts(x, den = 16) { x = +x || 0; let w = Math.floor(x + 1e-9), n = Math.round((x - w) * den), d = den; if (n === d) { w++; n = 0; } while (n && n % 2 === 0) { n /= 2; d /= 2; } return { w, n, d }; }
const onGrid = (x, den = 16) => Math.abs(x * den - Math.round(x * den)) < 1e-6;
// 16.5 -> 16½″ set as a real fraction; values off the 1/16 grid show as decimals
function fracHTML(x, unit = '″') {
  x = +x || 0;
  if (!onGrid(x)) return `${+x.toFixed(3)}${unit}`;
  const { w, n, d } = fracParts(x);
  return `${w || !n ? w : ''}${n ? `<span class="fr${w ? '' : ' solo'}"><span class="nu">${n}</span><span class="sl">⁄</span><span class="de">${d}</span></span>` : ''}${unit}`;
}
const measBtn = (id, label, v, cls = '') => `<button class="meas ${cls}" id="${id}"><span class="ml">${esc(label)}</span><span class="mv">${fracHTML(v)}</span></button>`;

/* ---------- Drawing ---------- */
function pieceArt(p, mode = 'finished') {
  const t = typeById(p.type);
  if (t.bowl) return p.bowl ? B.side(p.bowl, woodById) : '';
  if (t.board) return p.board ? BD.draw(p.board, woodById, seedOf(p)) : '';
  const ts = pieceTpls(p); if (!ts.length) return '';
  return D.piece(D.assemble(ts), colsOf(p), mode, p.angle || 0);
}
// A part you print (not cut from wood) is drawn as solid plastic in its filament color
// Every template is a 3D print unless you switch it to wood. wood = true draws it in the piece's woods instead (used while building a piece).
const FIL_DEFAULT = '#00ae42';
const FILAMENTS = [['#00ae42', 'Bambu Green'], ['#3d4147', 'Black'], ['#8e9399', 'Gray'], ['#e8e4dc', 'White'], ['#223626', 'Dark green'], ['#c8643c', 'Orange'], ['#2f5f8a', 'Blue'], ['#a8322d', 'Red'], ['#d8b43c', 'Yellow']];
const tplArt = (t, ids, widths, wood, cols) => t && t.print !== false && !wood ? D.single(t, [{ color: t.printColor || FIL_DEFAULT, print: true }]) : D.single(t, colorsOf(ids, widths, cols));
const stripHTML = (ids, widths) => `<div class="strip">${colorsOf(ids, widths).map(w => `<i style="background:${w.color};flex:${w.w || 1}"></i>`).join('')}</div>`;
function seedOf(p) { let h = 2166136261; for (const c of String(p.id) + p.no) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; }

/* ---------- Story ---------- */
const joinList = a => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
function uniqWoods(ids) { const seen = new Set(); return ids.filter(i => !seen.has(i) && seen.add(i)).map(woodById).filter(Boolean); }
function monthYear(d) { try { return new Date(d + 'T12:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' }); } catch (e) { return ''; } }
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? '');
const lum = hex => { const n = parseInt(hex.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); };
const ordinal = n => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const an = w => /^[aeiou]/i.test(w || '') ? 'an' : 'a';

// Bench only knows about pieces you logged. If your numbering starts above 1, earlier pieces are missing,
// so it can't promise a combination is a first. You say so for each piece instead.
function historyKnown() { const nos = S.pieces.map(q => q.no); return nos.length ? Math.min(...nos) <= 1 : (S.settings.nextNumber || 1) <= 1; }
function comboKey(ids) { return [...new Set(ids)].sort().join('+'); }
function comboBefore(p) { const key = comboKey(p.woods); return S.pieces.filter(q => q.id !== p.id && q.no < p.no && comboKey(q.woods) === key).length; }
// What Bench knows about this combination: 'repeat' (logged before), 'first' (sure, or you said so),
// 'ask' (nothing logged before, but pieces from before Bench could exist) or 'no' (you said it isn't)
function comboState(p) {
  if (p.woods.length < 2) return 'none';
  if (p.firstCombo === false) return 'no';
  if (comboBefore(p) > 0) return 'repeat';
  if (p.firstCombo === true || historyKnown()) return 'first';
  return 'ask';
}
function comboIsFirst(p) { return comboState(p) === 'first'; }
// The board's own sentences: how it's laid out, its size, and its finishing touches
function boardStory(bd) {
  const out = [], lc = s => String(s).toLowerCase(), size = `${BD.frac(BD.lengthOf(bd))} × ${BD.frac(BD.widthOf(bd))}`;
  const key = bd.style === 'end' ? (bd.pattern === 'chaos' ? 'chaos' : 'end') : bd.style === 'multi' ? 'end' : bd.style;
  const st = BOARD_STYLES.find(x => x.id === key); if (st) out.push(st.story);
  if (bd.style === 'multi') out.push(`It was built in two glue-ups: strips glued into panels, then sliced, turned end grain up and reassembled into ${an(bd.name || 'custom')} ${lc(bd.name || 'custom')} pattern, ${BD.blocks(bd)} pieces of wood in all, about ${size}.`);
  else if (bd.style === 'end' && bd.pattern === 'brick') {
    const bricks = [...new Set(bd.strips.map(s => s.wood))].map(id => lc(woodName(id)));
    out.push(bd.joint > 0 ? `Its bricks of ${joinList(bricks)} are set in a running bond with ${lc(woodName(bd.mortar))} mortar lines, ${BD.blocks(bd)} pieces of wood in all, about ${size}.` : `Its bricks of ${joinList(bricks)} are laid in a running bond, ${BD.blocks(bd)} pieces of wood in all, about ${size}.`);
  }
  else if (bd.style === 'end' && bd.pattern !== 'chaos') out.push(`Its ${BD.blocks(bd)} end-grain blocks are laid out in ${an(BD.PATTERNS[bd.pattern].name)} ${lc(BD.PATTERNS[bd.pattern].name)} pattern, about ${size}.`);
  else out.push(`It is about ${size} and ${BD.frac(bd.T)} thick.`);
  const touches = [];
  if (bd.groove) touches.push('A juice groove runs around the top to catch drips.');
  if (bd.grips) touches.push('Finger grips are routed into the ends so it is easy to pick up.');
  if (bd.feet) touches.push('Rubber feet keep it from sliding on the counter and let air reach the bottom.');
  if (bd.profile === 'round') touches.push('Its edges are rounded over, so it is comfortable to handle.');
  if (bd.profile === 'chamfer') touches.push('Its edges are chamfered for a crisp, clean look.');
  if (touches.length) out.push(touches.join(' '));
  return out;
}

/* The story generator. Everything it says comes from the piece's own details: its number, date, woods in strip order,
   strip thicknesses, templates, finish and type. Several wordings exist for each part, picked by a seed so a piece
   keeps its story, and never the same wording as the piece numbered just before it, so stories don't go stale. */
const NUM_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const numWord = n => NUM_WORDS[n] || String(n);
function rng(seed) { let r = (seed >>> 0) || 1; return () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 4294967296; }
const prevPiece = p => S.pieces.filter(q => q.id !== p.id && q.no < p.no).sort((a, b) => b.no - a.no)[0] || null;
function storyPlan(p, depth = 0) {
  const key = p.id + ':' + p.no + ':' + depth;
  if (planCache.has(key)) return planCache.get(key);
  const R = rng(seedOf(p)), plan = {};
  for (const k of ['open', 'unique', 'shape', 'list', 'obs', 'pair', 'build', 'fin', 'close', 'combo', 'when', 'pattern', 'look', 'pure']) plan[k] = R();
  const prev = depth < 6 ? prevPiece(p) : null;
  if (prev) plan._prev = storyPlan(prev, depth + 1);
  planCache.set(key, plan); return plan;
}
// Which wording to use for one part: the seed's choice, moved along one if the piece before used the same one
function pickOf(plan, key, list) {
  const len = list.length; if (len <= 1) return list[0];
  const at = pl => { const i = Math.floor(pl[key] * len) % len; if (!pl._prev) return i; const j = at(pl._prev); return i === j ? (i + 1) % len : i; };
  return list[at(plan)];
}
function hsl(hex) {
  const n = parseInt(String(hex || '#888888').slice(1, 7), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s2 = d / (1 - Math.abs(2 * l - 1)); let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s2, l];
}
// A word for how a wood looks: from the short list for common woods, otherwise from its color
function toneOf(w) {
  if (WOOD_LOOK[w.id]) return WOOD_LOOK[w.id];
  const [h, sat, l] = hsl(w.color), L = lum(w.color || '#888888');
  if (L < 70) return 'dark'; if (L > 200) return 'pale';
  if (sat > .45 && (h < 15 || h > 340)) return 'red'; if (sat > .45 && h >= 260 && h <= 340) return 'purple';
  if (sat > .5 && h >= 15 && h < 38) return 'orange'; if (sat > .45 && h >= 38 && h < 65) return 'golden';
  return L > 150 ? 'light' : 'warm';
}
const lcName = w => w.name.toLowerCase();
// The sentences about the woods: what they are, then a couple of things worth noticing in how they were laid out
function woodParagraph(p, plan) {
  const type = typeById(p.type), woods = uniqWoods(p.woods), lc = lcName, out = [];
  if (!woods.length) return '';
  const names = joinList(woods.map(lc));
  const combo = () => {
    const st = comboState(p);
    if (st === 'first') return pickOf(plan, 'combo', PHRASES.first);
    if (st === 'repeat') { const n = comboBefore(p) + 1; return n === 2 ? pickOf(plan, 'combo', PHRASES.second) : fill(PHRASES.nth[0], { nth: ordinal(n) }); }
    return '';
  };
  if (type.bowl && p.bowl) {
    const bw = p.bowl;
    if (bw.kind === 'seg') out.push(fill(PHRASES.bowlSeg[0], { count: B.pieceCount(bw), woods: names, rings: bw.rings.length }));
    else if (bw.kind === 'epoxy') out.push(fill(PHRASES.bowlEpoxy[0], { woods: names, epoxy: bw.epoxy ? bw.epoxy.toLowerCase() + ' ' : '' }));
    else out.push(fill(PHRASES.bowlSolid[0], { woods: names }));
    out.push(fill(PHRASES.bowlShape[0], { shape: (B.SHAPES[bw.shape] || B.SHAPES.open).phrase, size: bowlSize(bw) }));
    return out.filter(Boolean).join(' ');
  }
  if (type.board && p.board) {
    const bd = p.board;
    out.push(bd.style === 'end' ? `It is built from blocks of ${names}.` : `It is made from ${names}.`);
    out.push(combo());
    return out.filter(Boolean).join(' ');
  }
  const seq = p.woods.filter(id => woodById(id)), n = seq.length, k = woods.length;
  if (n <= 1 || k === 1 && n === 1) { out.push(fill(pickOf(plan, 'list', PHRASES.solid), { wood: lc(woods[0]) })); return out.join(' '); }
  out.push(fill(pickOf(plan, 'list', k < n && k > 1 ? PHRASES.stripsMixed : PHRASES.strips), { n: numWord(n), N: cap(numWord(n)), k: numWord(k), woods: names }));
  const c = combo(); if (c) out.push(c);
  if (k < 2) return out.join(' ');
  // Things worth noticing, grouped so one of each kind can show up. Each remembers which woods it talks about.
  const count = id => seq.filter(x => x === id).length, W = seq.length === p.woods.length ? stripW(p) : null, widthOf = i => W ? W[i] : 1;
  const pattern = [], look = [], trivia = [], say = (g, text, ids = []) => g.push({ text, ids });
  const mirror = n >= 3 && seq.every((x, i) => x === seq[n - 1 - i]);
  if (mirror) say(pattern, pickOf(plan, 'pattern', PHRASES.mirror));
  else if (k === 2 && n >= 4 && seq.every((x, i) => !i || x !== seq[i - 1])) say(pattern, pickOf(plan, 'pattern', PHRASES.alternate));
  const mid = seq[(n - 1) / 2];
  if (!mirror && n % 2 === 1 && n >= 5 && k < n && count(mid) === 1) say(pattern, fill(pickOf(plan, 'pattern', PHRASES.center), { wood: lc(woodById(mid)) }), [mid]);
  const total = seq.reduce((a, id, i) => a + widthOf(i), 0), share = {};
  seq.forEach((id, i) => share[id] = (share[id] || 0) + widthOf(i) / total);
  const top = Object.entries(share).sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] > .55 && k >= 2 && k <= 3) say(pattern, fill(pickOf(plan, 'pattern', PHRASES.mostly), { wood: lc(woodById(top[0])), others: joinList(woods.filter(w => w.id !== top[0]).map(lc)) }), [top[0]]);
  if (W) {
    const wide = Math.max(...W), thinAt = seq.map((id, i) => W[i] <= .25 + 1e-6 ? id : null).filter(Boolean), thin = [...new Set(thinAt)];
    if (thin.length && wide >= .5) say(pattern, thinAt.length === 1
      ? fill(pickOf(plan, 'pattern', PHRASES.pinstripe1), { wood: lc(woodById(thin[0])) })
      : fill(pickOf(plan, 'pattern', PHRASES.pinstripe), { woods: joinList(thin.map(id => lc(woodById(id)))) }), thin);
  }
  const pop = woods.filter(w => WOOD_POP.includes(w.id)).sort((a, b) => count(a.id) - count(b.id))[0];
  if (pop) say(look, fill(pickOf(plan, 'look', count(pop.id) === 1 ? PHRASES.pop : PHRASES.pops), { tone: toneOf(pop), wood: lc(pop) }), [pop.id]);
  const byLum = [...woods].sort((a, b) => lum(a.color) - lum(b.color)), dk = byLum[0], lt = byLum[byLum.length - 1];
  if (dk && lt && dk !== lt && lum(lt.color) - lum(dk.color) >= 100)
    say(look, fill(pickOf(plan, 'look', PHRASES.contrast), { Tone1: cap(toneOf(dk)), tone1: toneOf(dk), wood1: lc(dk), tone2: toneOf(lt), wood2: lc(lt) }), [dk.id, lt.id]);
  const conts = new Set(woods.map(w => continentOf(w.origin)).filter(Boolean));
  if (conts.size >= 3) say(trivia, fill(pickOf(plan, 'obs', PHRASES.continents), { k: numWord(conts.size) }));
  const hardest = [...woods].sort((a, b) => (b.janka || 0) - (a.janka || 0))[0];
  if (hardest && hardest.janka >= 2500) say(trivia, fill(pickOf(plan, 'obs', PHRASES.hard), { wood: lc(hardest), janka: Number(hardest.janka).toLocaleString('en-US'), cmp: hardest.janka >= 2900 ? 'about twice as hard as hard maple' : 'far harder than hard maple' }), [hardest.id]);
  // Up to two of them, never two about the same wood, and which kinds get the spot changes from piece to piece
  const groups = [pattern, look, trivia], order = pickOf(plan, 'obs', [[0, 1, 2], [1, 0, 2], [0, 2, 1], [2, 0, 1], [1, 2, 0]]), chosen = [], used = new Set();
  for (const gi of order) {
    const pickd = groups[gi].find(o => !o.ids.some(id => used.has(id)));
    if (pickd && chosen.length < 2) { chosen.push(pickd.text); pickd.ids.forEach(id => used.add(id)); }
  }
  out.push(...chosen);
  return out.filter(Boolean).join(' ');
}
// The templates it was cut from, and where each shape came from
function designParagraph(p, plan) {
  const type = typeById(p.type);
  if (type.board && p.board) return boardStory(p.board).join(' ');
  const parts = type.slots.map(s => ({ slot: s.name.toLowerCase(), t: tplById((p.templates || {})[s.name]) })).filter(x => x.t);
  if (!parts.length) return '';
  if (parts.length === 2) {
    const [a, b] = parts;
    return [fill(pickOf(plan, 'pair', PHRASES.pair), { a: a.t.name, sa: a.slot, b: b.t.name, sb: b.slot }), a.t.inspiration, b.t.inspiration].filter(Boolean).join(' ');
  }
  return parts.map(x => [fill(pickOf(plan, 'pair', PHRASES.part), { a: x.t.name, sa: x.slot }), x.t.inspiration].filter(Boolean).join(' ')).join(' ');
}
function buildLine(p, plan) {
  const t = typeById(p.type), d = DEFAULT_TYPES.find(x => x.id === t.id);
  if (!t.build) return '';
  if (d && t.build === d.build && BUILD_ALTS[t.id]) return pickOf(plan, 'build', [d.build, ...BUILD_ALTS[t.id]]);
  return t.build;
}
function finishLine(p, plan) {
  const f = finishByName(p.finish); if (!f || !f.story) return '';
  const d = DEFAULT_FINISHES.find(x => x.name === f.name);
  if (d && f.story === d.story && FINISH_ALTS[f.name]) return pickOf(plan, 'fin', [d.story, ...FINISH_ALTS[f.name]]);
  return f.story;
}
function closingLine(p, plan, depth = 0) {
  const key = 'close:' + p.id + ':' + p.no; if (planCache.has(key)) return planCache.get(key);
  const t = typeById(p.type), extra = t.id === 'knife' || t.id === 'lame' ? PHRASES.closeKnife : t.board ? PHRASES.closeBoard : t.bowl ? PHRASES.closeBowl : t.byKind ? PHRASES.closeTool : [];
  const list = [...PHRASES.closing, ...extra];
  let i = Math.floor(plan.close * list.length) % list.length;
  // never the same last line as the piece numbered just before it, even when it's a different kind of piece
  const prev = depth < 6 ? prevPiece(p) : null;
  if (prev && closingLine(prev, storyPlan(prev), depth + 1) === list[i]) i = (i + 1) % list.length;
  planCache.set(key, list[i]); return list[i];
}
// What the buyer reads about each wood. These fold away under "Tell me more about the woods" on the story page.
function woodNotes(p) {
  return uniqWoods(p.woods).filter(w => w.story).map(w => LIB.some(l => l.id === w.id) && w.story === LIB.find(l => l.id === w.id).story ? w.story : `About the ${w.name.toLowerCase()}: ${w.story}`);
}
// What the piece can honestly promise: natural color (no stains or dyes) and a food-safe finish.
// Both can be switched off in Shop → Story page; a finish can be marked not food safe in Shop → Finishes.
const finishFoodSafe = name => { const f = (S.finishes || []).find(x => x.name === name); return f && f.foodSafe != null ? !!f.foodSafe : !name || /unfinished|rubio|mineral|butter|food|beeswax|wax|tung|walnut oil/i.test(name); };
function promisesOf(p) {
  const st = S.settings, t = typeById(p.type), epoxy = t.bowl && p.bowl && p.bowl.kind === 'epoxy';
  return { wood: st.promiseWood !== false, food: st.promiseFood !== false && !epoxy && finishFoodSafe(p.finish) };
}
function pureLine(p, plan) {
  const pr = promisesOf(p), list = pr.wood && pr.food ? PHRASES.pureBoth : pr.wood ? PHRASES.pureWood : pr.food ? PHRASES.pureFood : null;
  return list ? pickOf(plan, 'pure', list) : '';
}
function genStory(p) {
  const st = S.settings, plan = storyPlan(p), lc = s => s.toLowerCase();
  const maker = (st.maker || '').trim(), shop = (st.shop || '').trim();
  const made = maker && shop ? `made by ${maker} at ${shop}` : maker ? `made by ${maker}` : shop ? `made at ${shop}` : 'made by hand';
  const noun = lc(typeName(p));
  const openT = pickOf(plan, 'open', PHRASES.open);
  let open = fill(openT, { no: pad(p.no), noun, a: an(noun), made, when: p.date ? ` in ${monthYear(p.date)}` : '' });
  if (!/only one|Every piece/.test(openT) && plan.unique < .55) open += ' ' + pickOf(plan, 'unique', PHRASES.unique);
  const special = p.special && p.special.trim() ? p.special.trim().replace(/([^.!?"”])$/, '$1.') : '';
  const wood = woodParagraph(p, plan), design = designParagraph(p, plan);
  const making = [buildLine(p, plan), finishLine(p, plan), pureLine(p, plan)].filter(Boolean).join(' ');
  const care = careOf(p) ? 'Care: ' + careOf(p) : '';
  const close = closingLine(p, plan) + (maker ? `\n— ${maker}` : '');
  const shapes = [
    [open, special, wood, design, making],
    [open, special, design, wood, making],
    [[open, wood].filter(Boolean).join(' '), special, design, making],
    [open, [wood, design].filter(Boolean).join(' '), special, making]
  ];
  const body = pickOf(plan, 'shape', shapes);
  return [...body, ...woodNotes(p), care, close].filter(x => x && x.trim()).join('\n\n');
}
// A piece's story stays put once it's sold, so a buyer's page doesn't change under them. You can still edit it or rewrite it.
const storyOf = p => (p.storyEdited || p.storyLocked) && p.story ? p.story : genStory(p);

const featList = bd => [bd.groove && 'juice groove', bd.grips && 'finger grips', bd.feet && 'rubber feet', bd.profile === 'round' && 'rounded edges', bd.profile === 'chamfer' && 'chamfered edges'].filter(Boolean);
function claudePrompt(p) {
  const t = typeById(p.type), lines = [];
  lines.push(`Write the story card for a handmade ${nounOf(p)} I'm selling. It's for the buyer, who will read it after scanning a QR tag. Warm and specific, about 150 to 220 words, short paragraphs, no headings or bullet points. Only use the facts below; don't invent any. Keep the care instructions at the end, starting with "Care:". Sign it from ${S.settings.maker || 'the maker'}.`);
  lines.push('');
  lines.push(`Piece: ${typeName(p)} No. ${pad(p.no)}${p.date ? ', made ' + monthYear(p.date) : ''}`);
  if (p.woods.length) lines.push(`${t.board || t.bowl ? 'Woods' : 'Strips, in order'}: ${p.woods.map((i, k) => woodById(i)?.name + (stripW(p) && !t.board && !t.bowl ? ` (${BD.frac(p.widths[k])})` : '')).join(', ')}`);
  uniqWoods(p.woods).forEach(w => w.story && lines.push(`About ${w.name}: ${w.story}`));
  t.slots.forEach(s => { const x = tplById((p.templates || {})[s.name]); if (x) lines.push(`${s.name}: ${x.name}${x.inspiration ? ' — ' + x.inspiration : ''}`); });
  if (t.board && p.board) { lines.push(`Board: ${boardTitle(p.board)}, ${BD.frac(BD.lengthOf(p.board))} x ${BD.frac(BD.widthOf(p.board))} x ${BD.frac(p.board.T)}`); const f = featList(p.board); if (f.length) lines.push(`Finishing touches: ${f.join(', ')}`); }
  if (t.bowl && p.bowl) lines.push(`Bowl: ${p.bowl.kind === 'seg' ? `segmented, ${B.pieceCount(p.bowl)} pieces in ${p.bowl.rings.length} rings` : p.bowl.kind === 'epoxy' ? 'solid with epoxy fill' : 'turned from one solid blank'}, about ${bowlSize(p.bowl)}`);
  if (p.special) lines.push(`What's special about it: ${p.special}`);
  if (p.finish) lines.push(`Finish: ${p.finish}`);
  lines.push(`Care: ${careOf(p)}`);
  lines.push('');
  lines.push('Here is my current draft for reference:');
  lines.push(storyOf(p));
  return lines.join('\n');
}

// Listings: a title, a price and a description, written from the piece's details
function listingTitles(p) {
  const t = typeName(p), lc = t.toLowerCase(), ws = uniqWoods(p.woods).map(w => w.name.toLowerCase()), type = typeById(p.type);
  const few = ws.length > 3 ? `${ws.slice(0, 2).join(', ')} & ${ws.length - 2} more woods` : ws.length ? ws.join(', ').replace(/, ([^,]*)$/, ' & $1') : '';
  const out = [
    `Handmade ${lc}${few ? ` – ${few}` : ''}`,
    `${t} No. ${pad(p.no)}, handmade${ws.length > 1 && !type.board && !type.bowl ? ` from ${p.woods.length} strips` : ''}`,
    ws.length ? `${cap(ws[0])} ${ws.length > 1 ? `& ${ws[1]} ` : ''}${lc}, one of a kind` : `One of a kind ${lc}`
  ];
  return [...new Set(out.map(x => x.length > 99 ? x.slice(0, 98) + '…' : x))];
}
function genListing(p, style = 'full') {
  const st = S.settings, t = typeById(p.type), woods = uniqWoods(p.woods).map(w => w.name.toLowerCase()), L = [];
  const what = typeName(p).toLowerCase(), lam = p.woods.length > 1 && !t.bowl && !t.board;
  L.push(`Handmade ${what}, No. ${pad(p.no)}. ${lam ? `Laminated from ${numWord(p.woods.length)} strips of ${joinList(woods)}, so no two are alike.` : woods.length ? `Made from ${joinList(woods)}. One of a kind.` : 'One of a kind.'}`);
  if (p.special && p.special.trim()) L.push(p.special.trim().replace(/([^.!?"”])$/, '$1.'));
  if (style === 'short') { if (st.listingEnd) { L.push(''); L.push(st.listingEnd); } return L.join('\n'); }
  L.push('');
  const parts = t.slots.map(s => { const x = tplById((p.templates || {})[s.name]); return x ? `${x.name} ${s.name.toLowerCase()}` : ''; }).filter(Boolean);
  if (parts.length) L.push(`• ${cap(joinList(parts))}`);
  if (t.id === 'knife' && /stainless/i.test(t.build || '')) L.push('• Stainless steel bread blade');
  if (t.bowl && p.bowl) {
    L.push(`• ${p.bowl.kind === 'seg' ? `Segmented: ${B.pieceCount(p.bowl)} pieces in ${p.bowl.rings.length} rings` : p.bowl.kind === 'epoxy' ? `Solid wood with ${p.bowl.epoxy ? p.bowl.epoxy.toLowerCase() + ' ' : ''}epoxy` : 'Turned from one solid piece'}`);
    L.push(`• About ${B.frac(p.bowl.D)} across and ${B.frac(p.bowl.H)} tall`);
  }
  if (t.board && p.board) {
    const bd = p.board;
    L.push(`• ${boardTitle(bd)}${bd.style !== 'edge' ? `, ${BD.blocks(bd)} pieces` : ''}`);
    L.push(`• ${BD.frac(BD.lengthOf(bd))} × ${BD.frac(BD.widthOf(bd))} × ${BD.frac(bd.T)}`);
    const f = featList(bd); if (f.length) L.push(`• ${cap(joinList(f))}`);
  }
  if (p.size) L.push(`• About ${p.size} long`);
  if (p.finish && p.finish !== 'Unfinished') L.push(`• Finished with ${p.finish.toLowerCase().replace('rubio monocoat', 'Rubio Monocoat')}${promisesOf(p).food ? ' (100% food safe)' : ''}`);
  if (promisesOf(p).wood) L.push('• No stains or dyes. Every color is the natural color of the wood');
  if (st.pageUrl) L.push(`• Comes with a tag. Scan it to read this ${nounOf(p)}'s story`);
  const care = careOf(p); if (care) { L.push(''); L.push('Care: ' + care.split('. ')[0].replace(/\.$/, '') + '.'); }
  if (st.listingEnd) { L.push(''); L.push(st.listingEnd); }
  return L.join('\n');
}

/* ---------- QR ---------- */
const b64url = bytes => { let s = ''; bytes.forEach(b => s += String.fromCharCode(b)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
async function deflate(str) {
  const out = new Response(new Blob([new TextEncoder().encode(str)]).stream().pipeThrough(new CompressionStream('deflate-raw')));
  return new Uint8Array(await out.arrayBuffer());
}
function pagePayload(p) {
  const t = typeById(p.type), st = S.settings, ts = pieceTpls(p);
  const o = {
    v: 2, n: p.no, t: typeName(p),
    w: p.woods.map((id, i) => { const w = woodById(id); if (!w) return null; if (colsValid(p)) return [w.name, p.cols[i][0], p.cols[i][1] || p.cols[i][0]]; return LIB.some(l => l.id === id) && !S.woodEdits[id] ? id : [w.name, w.color, w.color2 || w.color]; }).filter(Boolean),
    d: p.date ? monthYear(p.date) : '', f: p.finish === 'Unfinished' ? '' : (p.finish || ''),
    m: st.maker || '', sh: st.shop || '', s: packStory(storyOf(p))
  };
  const shown = (p.buildPhotos || []).filter(b => !b.hide).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  if (shown.length) o.ph = shown.map(b => [b.id, b.caption || '', b.date ? new Date(b.date + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '']);
  const pr = promisesOf(p), prs = (pr.wood ? 'n' : '') + (pr.food ? 'f' : ''); if (prs) o.pr = prs;
  if (st.pagePhoto !== false && (p.photos || []).length) o.mp = p.photos[0];
  const ix = id => Math.max(0, p.woods.indexOf(id)).toString(36);
  if (ts.length && ts.every(x => x.d)) {
    o.tp = ts.map(x => x.id); if (p.angle) o.ag = p.angle;
    // the page knows the built-in templates; one you imported brings its outline along
    const own = ts.filter(x => !x.builtin).map(x => ({ id: x.id, group: x.group, w: x.w, h: x.h, d: x.d, hollowD: x.hollowD, joint: x.joint, punches: x.punches, holeDia: x.holeDia })); if (own.length) o.tx = own;
  }
  const sw = stripW(p); if (sw && new Set(sw).size > 1) o.sw = sw.map(x => +x.toFixed(4));
  if (t.board && p.board) o.bd = { ...BD.pack(p.board, ix), ds: seedOf(p) };   // ds: drawing seed; sd stays the chaos shuffle
  if (t.bowl && p.bowl) {
    const bw = p.bowl;
    o.bw = { k: bw.kind, s: bw.shape, D: bw.D, H: bw.H, rh: bw.ringH, wl: bw.wall };
    if (bw.kind === 'seg') { o.bw.b = ix(bw.base); o.bw.r = bw.rings.map(r => [r.off ? 1 : 0, B.segWoods(r).map(row => row.map(ix).join('')).join('|')]); }
    else o.bw.w = ix(bw.wood);
  }
  return o;
}
async function pageHash(p) { const o = pagePayload(p); delete o.ph; delete o.mp; if (o.tx) { delete o.tx; delete o.tp; delete o.ag; } return '#' + b64url(await deflate(JSON.stringify(o))); }   // photos and your own outlines only travel with the short link
async function pageLink(p) {
  const base = (S.settings.pageUrl || '').trim().replace(/#.*$/, ''); if (!base) return null;
  if (ghOn() && p.pubId && p.pubHash === pubHash(p)) return base + '#' + p.pubId;   // short link: the details live on the page
  return base + await pageHash(p);   // long link: the details ride inside the QR
}
function qrCanvas(text, px = 900, logo = null) {
  // Short links make small codes with room for the logo (strongest error correction rebuilds the covered squares); long links stay plain
  let qr = qrcode(0, logo ? 'H' : 'L'); qr.addData(text); qr.make();
  if (logo && qr.getModuleCount() > 49) { logo = null; qr = qrcode(0, 'L'); qr.addData(text); qr.make(); }
  const n = qr.getModuleCount(), q = 4, cell = Math.floor(px / (n + 2 * q));
  const o = Math.floor((px - cell * n) / 2), c = document.createElement('canvas'); c.width = c.height = px;   // whole pixels per square; the margin takes the slack
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#1a1410';
  let hole = null;
  if (logo) {   // a white window in the center, about a third of the code wide
    const ar = logo.height / logo.width, bw = Math.round(n * 0.36) | 1, bh = Math.max(5, Math.round(bw * ar + 2) | 1);
    hole = { x0: (n - bw) / 2 | 0, y0: (n - bh) / 2 | 0, bw, bh };
  }
  const inHole = (r, k) => hole && k >= hole.x0 && k < hole.x0 + hole.bw && r >= hole.y0 && r < hole.y0 + hole.bh;
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k) && !inHole(r, k)) g.fillRect(o + k * cell, o + r * cell, cell, cell);
  if (hole) {
    const x = o + hole.x0 * cell, y = o + hole.y0 * cell, w = hole.bw * cell, h = hole.bh * cell, pad = cell * 0.7;
    const lw = w - 2 * pad, lh = Math.min(h - 2 * pad, lw * logo.height / logo.width), lw2 = lh * logo.width / logo.height;
    g.drawImage(logo, x + (w - lw2) / 2, y + (h - lh) / 2, lw2, lh);
  }
  return c;
}
/* ---------- Story page hosting: Bench keeps a free GitHub Pages site up to date by itself ---------- */
const ghOn = () => !!(S.settings.gh && S.settings.gh.token && S.settings.gh.repo);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function gh(path, opt = {}, token = S.settings.gh && S.settings.gh.token) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), opt.timeout || 25000);
  try {
    const r = await fetch('https://api.github.com' + path, { method: opt.method || 'GET', signal: ctl.signal, cache: 'no-store',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', ...(opt.body ? { 'Content-Type': 'application/json' } : {}) },
      body: opt.body ? JSON.stringify(opt.body) : undefined });
    const data = r.status === 204 ? null : await r.json().catch(() => null);
    if (!r.ok) { const e = new Error((data && data.message) || ('HTTP ' + r.status)); e.status = r.status; throw e; }
    return data;
  } finally { clearTimeout(t); }
}
async function storyPageHtml() {
  const logo = await logoDataUrl(); let html = await (await fetch('story.html')).text();
  if (logo) html = html.replace('<head>', `<head><script>window.SHOP_LOGO=${JSON.stringify(logo)}</script>`);
  html = html.replace('<head>', `<head><script>window.SHOP_EMAIL=${JSON.stringify(S.settings.email || '')}</script>`);
  return html;
}
const strHash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
const pubHash = p => strHash(JSON.stringify(pagePayload(p)));
const pageVersion = () => APP_VERSION + ':' + strHash(logoSrc() + '|' + (S.settings.email || ''));
function newPubId(used) {
  const abc = '23456789abcdefghjkmnpqrstuvwxyz'; let id;
  do { id = Array.from(crypto.getRandomValues(new Uint8Array(5)), b => abc[b % abc.length]).join(''); } while (used.has(id));
  used.add(id); return id;
}
// Everything goes up in one commit, so the site rebuilds once
async function ghCommit(files, message) {
  const g = S.settings.gh, base = `/repos/${g.owner}/${g.repo}`;
  let ref; for (let k = 0; ; k++) { try { ref = await gh(`${base}/git/ref/heads/${g.branch}`); break; } catch (e) { if (k > 4 || ![404, 409].includes(e.status)) throw e; await sleep(1500); } }
  const head = ref.object.sha, commit = await gh(`${base}/git/commits/${head}`);
  const entries = [];
  for (const f of files) {
    if (f.b64) { const bl = await gh(`${base}/git/blobs`, { method: 'POST', body: { content: f.b64, encoding: 'base64' } }); entries.push({ path: g.dir + f.path, mode: '100644', type: 'blob', sha: bl.sha }); }
    else entries.push({ path: g.dir + f.path, mode: '100644', type: 'blob', content: f.content });
  }
  const tree = await gh(`${base}/git/trees`, { method: 'POST', body: { base_tree: commit.tree.sha, tree: entries } });
  const c = await gh(`${base}/git/commits`, { method: 'POST', body: { message, tree: tree.sha, parents: [head] } });
  await gh(`${base}/git/refs/heads/${g.branch}`, { method: 'PATCH', body: { sha: c.sha } });
}
// The app itself, so it opens in a computer's browser (no data in it; pieces come through the private sync)
async function appMirrorFiles() {
  const out = [];
  try {
    const list = await (await fetch('files.json', { cache: 'no-store' })).json();
    for (const name of list) {
      const r = await fetch(name); if (!r.ok) continue;
      if (/\.(png|jpe?g|woff2?|ico)$/i.test(name)) { const u = new Uint8Array(await r.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); out.push({ path: 'app/' + name, b64: btoa(s) }); }
      else out.push({ path: 'app/' + name, content: await r.text() });
    }
  } catch (e) {}
  return out;
}
// Progress photos go on the web page smaller than they sit on the phone, so the page loads fast
function webPhoto(dataUrl, max = 1100) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.8).split(',')[1]); };
    img.onerror = rej; img.src = dataUrl;
  });
}
let ghQueue = Promise.resolve();
function publishPieces(list) {
  const run = async () => {
    const st0 = S.settings, g = S.settings.gh, files = [], done = [], used = new Set(S.pieces.map(q => q.pubId).filter(Boolean)), sent = new Set(g.sent || []), sending = new Set();
    if (g.pageVer !== pageVersion()) files.push({ path: 'index.html', content: await storyPageHtml() }, { path: '.nojekyll', content: '\n' }, ...await appMirrorFiles());
    for (const p of list) {
      const json = JSON.stringify(pagePayload(p)), h = strHash(json);
      if (p.pubId && p.pubHash === h) continue;
      const id = p.pubId || newPubId(used);
      files.push({ path: `p/${id}.json`, content: json }); done.push([p, id, h]);
      const mp = st0.pagePhoto !== false && (p.photos || [])[0];
      if (mp && !sent.has(mp) && !sending.has(mp)) { const d = await photoGet(mp); if (d) { files.push({ path: `ph/${mp}.jpg`, b64: await webPhoto(d, 1400) }); sending.add(mp); } }
      for (const b of (p.buildPhotos || [])) {
        if (b.hide || sent.has(b.id) || sending.has(b.id)) continue;
        const d = await photoGet(b.id); if (!d) continue;
        files.push({ path: `ph/${b.id}.jpg`, b64: await webPhoto(d) }); sending.add(b.id);
      }
    }
    if (!files.length) return;
    await ghCommit(files, done.length ? 'Story for ' + done.map(([p]) => 'No. ' + pad(p.no)).join(', ') : 'Update the story page');
    if (files.some(f => f.path === 'index.html')) g.pageVer = pageVersion();
    done.forEach(([p, id, h]) => { p.pubId = id; p.pubHash = h; });
    if (sending.size) g.sent = [...sent, ...sending];
    save();
  };
  return ghQueue = ghQueue.catch(() => {}).then(run);
}
// Keeps pages that are already out there matching the app, a few seconds after you change something
let apT;
function autoPublish(delay = 0) {
  clearTimeout(apT);
  apT = setTimeout(() => { if (!ghOn()) return; publishPieces(S.pieces.filter(p => p.pubId && p.pubHash !== pubHash(p))).catch(() => {}); }, delay);
}
// Upload what's needed, then hand back the links. No internet? The long link still works.
async function readyLinks(list) {
  if (ghOn() && (list.some(p => !p.pubId || p.pubHash !== pubHash(p)) || S.settings.gh.pageVer !== pageVersion())) {
    try { await publishPieces(list); }
    catch (e) { toast(e.status === 401 ? 'The GitHub code stopped working. Set it up again in Shop, Story page and QR codes. Using the long QR for now.' : 'Couldn’t upload (no internet?). Using the long QR, which still works.'); }
  }
  return Promise.all(list.map(pageLink));
}
async function connectGitHub(token, say) {
  say('Checking the code…');
  let u; try { u = await gh('/user', {}, token); } catch (e) { throw new Error(e.status === 401 ? 'That code didn’t work. Copy it again from GitHub (it starts with ghp_).' : 'Couldn’t reach GitHub. Check your internet and try again.'); }
  const owner = u.login, repo = (owner + '.github.io').toLowerCase();
  let r, fresh = false;
  try { r = await gh(`/repos/${owner}/${repo}`, {}, token); }
  catch (e) {
    if (e.status !== 404) throw e;
    say('Making your website…');
    try { r = await gh('/user/repos', { method: 'POST', body: { name: repo, description: 'Stories of my handmade pieces', auto_init: true, has_issues: false, has_wiki: false, has_projects: false } }, token); fresh = true; }
    catch (e2) { throw new Error(e2.status === 403 || e2.status === 404 ? 'That code doesn’t have permission. Make a new one with the Get code button and leave the boxes as they are.' : e2.message); }
  }
  // an existing site with something else on it keeps its page; ours goes in its own folder
  let dir = '';
  if (!fresh) { try { const f = await gh(`/repos/${owner}/${repo}/contents/index.html`, {}, token); if (!/bench-story/.test(atob((f.content || '').replace(/\s/g, '')))) dir = 'story/'; } catch (e) { if (e.status !== 404) throw e; } }
  S.settings.gh = { token, owner, repo, branch: r.default_branch || 'main', dir, pageVer: '' };
  say('Putting your story page up…');
  try { await publishPieces([]); } catch (e) { S.settings.gh = null; throw new Error('Couldn’t upload the page: ' + e.message); }
  try { await gh(`/repos/${owner}/${repo}/pages`, { method: 'POST', body: { source: { branch: S.settings.gh.branch, path: '/' } } }); } catch (e) { /* already on */ }
  S.settings.pageUrl = `https://${repo}/${dir}`; save();
}
function pageSetupSheet(then) {
  openSheet(`<h2>Set up your story page</h2>
    <p class="muted">One time, about 5 minutes. After this Bench puts each piece online by itself, and you won’t need to open GitHub again.</p>
    <ol class="steps">
      <li><b>Sign in to GitHub</b>, or make a free account. Your username becomes your page address, so a short shop-style name works well.<div class="row" style="margin-top:8px"><button class="btn small" id="gsU">Open GitHub</button></div></li>
      <li><b>Get a code for Bench.</b> Tap the button. On that page set <b>Expiration</b> to <b>No expiration</b>, scroll down and tap <b>Generate token</b>, then tap the copy icon next to the code.<div class="row" style="margin-top:8px"><button class="btn small" id="gsT">Get code</button></div></li>
      <li><b>Paste it here.</b><div class="row" style="margin-top:8px"><input id="gsK" placeholder="ghp_…" autocomplete="off" autocapitalize="off" spellcheck="false"><button class="btn small" id="gsP" style="flex:none">Paste</button></div></li>
    </ol>
    <p class="note" id="gsMsg" style="min-height:1.4em"></p>
    <button class="btn primary wide" id="gsGo">Connect</button>`, { over: true });
  const say = t => $('#gsMsg').textContent = t;
  $('#gsU').onclick = () => openUrl('https://github.com/login');
  $('#gsT').onclick = () => openUrl('https://github.com/settings/tokens/new?scopes=repo&description=Bench%20story%20page');
  $('#gsP').onclick = async () => { let t = ''; try { t = bridge ? bridge.readClipboard() : await navigator.clipboard.readText(); } catch (e) {} if (t) $('#gsK').value = t.trim(); else say('Nothing copied yet. Copy the code on GitHub first.'); };
  $('#gsGo').onclick = async () => {
    const token = $('#gsK').value.trim(); if (!token) return say('Paste the code from GitHub first.');
    const b = $('#gsGo'); b.disabled = true;
    try { await connectGitHub(token, say); closeSheet(); toast('Story page is set up. The first time it can take a few minutes to open.'); then ? then() : render(); }
    catch (e) { say(e.message); b.disabled = false; }
  };
}
function askPrint(p) {
  openSheet(`<h2>No. ${pad(p.no)} is finished</h2><p class="muted">Print a card for it? Your logo and email on one side, and a QR that opens the story of this ${esc(nounOf(p))}.</p>
    <div class="row" style="margin-top:18px"><button class="btn" id="apNo">Not now</button><button class="btn primary" id="apYes">Print card</button></div>`);
  $('#apNo').onclick = () => closeSheet();
  $('#apYes').onclick = () => { closeSheet(); S.settings.pageUrl ? printCardsSheet(p) : pageSetupSheet(() => printCardsSheet(p)); };
}

/* ---------- Printed cards: logo + email + this piece's QR ---------- */
const DPI = 300;
function fitText(g, text, font, maxW, size, stretch = 'normal') { do { g.font = font.replace('#', size); g.fontStretch = stretch; } while (g.measureText(text).width > maxW && --size > 10); }
function cardFace(g, x, y, w, h, logo, big) {   // logo and email
  const st = S.settings, email = (st.email || '').trim();
  g.fillStyle = '#223626'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const cy = y + h / 2 - (email ? 28 : 0);
  if (logo) { const lw = Math.min(w * (big ? .78 : .86), (h * (big ? .5 : .42)) * logo.width / logo.height), lh = lw * logo.height / logo.width; g.drawImage(logo, x + (w - lw) / 2, cy - lh / 2, lw, lh); }
  else { fitText(g, st.shop || st.maker || 'Handmade', '760 #px Archivo, sans-serif', w * .85, 64, 'expanded'); g.fillText(st.shop || st.maker || 'Handmade', x + w / 2, cy + 20); }
  if (email) { g.fillStyle = '#3e4c44'; fitText(g, email, '500 #px Archivo, sans-serif', w * .88, big ? 38 : 33); g.fillText(email, x + w / 2, y + h - (big ? 120 : 92)); }
}
function cardQR(g, x, y, w, h, p, link, logo) {   // this piece's QR
  const size = Math.min(w - 40, h - 170), q = qrCanvas(link, size, logo);
  g.drawImage(q, Math.round(x + (w - q.width) / 2), Math.round(y + 34 + (size - q.width) / 2));   // whole pixels per square keeps the edges sharp
  g.fillStyle = '#15211a'; g.textAlign = 'center';
  fitText(g, `No. ${pad(p.no)}`, '760 #px Archivo, sans-serif', w - 40, 40, 'expanded'); g.fillText(`No. ${pad(p.no)}`, x + w / 2, y + size + 80); g.fontStretch = 'normal';
  g.fillStyle = '#4e5c54'; const cap = `Scan for the story of your ${nounOf(p)}`; fitText(g, cap, '500 #px Archivo, sans-serif', w - 40, 27); g.fillText(cap, x + w / 2, y + size + 114);
}
// One card, 3.5 x 2 in (side by side) or 3.5 x 4 in (folds to 3.5 x 2: logo on the front, QR on the back)
function cardCanvas(p, link, logo, style) {
  const W = 3.5 * DPI, H = (style === 'fold' ? 4 : 2) * DPI, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  if (style === 'fold') {
    cardFace(g, 0, H / 2, W, H / 2, logo, true);
    // the back panel is printed upside down so it reads right once folded
    g.save(); g.setTransform(-1, 0, 0, -1, W, H / 2); cardQR(g, 0, 0, W, H / 2, p, link, logo); g.restore();
  } else {
    cardFace(g, 0, 0, W * .5, H, logo, false);
    g.strokeStyle = '#dde3dc'; g.lineWidth = 2; g.beginPath(); g.moveTo(W * .5, 70); g.lineTo(W * .5, H - 70); g.stroke();
    cardQR(g, W * .5, 0, W * .5, H, p, link, logo);
  }
  return c;
}
// Letter pages full of cards, with light cut lines (and a dashed fold line on fold-overs)
function cardSheets(cards, style) {
  const PW = 8.5 * DPI, PH = 11 * DPI, cw = 3.5 * DPI, ch = (style === 'fold' ? 4 : 2) * DPI, cols = 2, rows = style === 'fold' ? 2 : 5, per = cols * rows;
  const mx = (PW - cols * cw) / 2, my = (PH - rows * ch) / 2, pages = [];
  for (let i = 0; i < cards.length; i += per) {
    const c = document.createElement('canvas'); c.width = PW; c.height = PH; const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, PW, PH);
    const chunk = cards.slice(i, i + per);
    chunk.forEach((card, k) => g.drawImage(card, mx + (k % cols) * cw, my + Math.floor(k / cols) * ch));
    const usedRows = Math.ceil(chunk.length / cols);
    g.strokeStyle = '#c4cdc5'; g.lineWidth = 2;
    const xs = [0, 1, 2].map(k => mx + k * cw), ys = [...Array(usedRows + 1)].map((_, k) => my + k * ch);
    for (const x of xs) { g.beginPath(); g.moveTo(x, my - 90); g.lineTo(x, ys[usedRows] + 90); g.stroke(); }
    for (const y of ys) { g.beginPath(); g.moveTo(mx - 90, y); g.lineTo(mx + cols * cw + 90, y); g.stroke(); }
    if (style === 'fold') { g.setLineDash([14, 12]); g.strokeStyle = '#a9b4ab'; for (let r = 0; r < usedRows; r++) { const y = my + r * ch + ch / 2; g.beginPath(); g.moveTo(mx, y); g.lineTo(mx + cols * cw, y); g.stroke(); } g.setLineDash([]); }
    g.fillStyle = '#7f8b83'; g.font = '500 30px Archivo, sans-serif'; g.textAlign = 'left';
    g.fillText(style === 'fold' ? 'Cut on the solid lines, fold on the dashed line. Print at 100% / actual size.' : 'Cut on the lines. Print at 100% / actual size.', mx, PH - 70);
    pages.push(c);
  }
  return pages;
}
function printPages(pages, job) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:8.5in 11in;margin:0}html,body{margin:0;padding:0;background:#fff}img{display:block;width:8.5in;height:11in;page-break-after:always;break-after:page}img:last-child{page-break-after:auto;break-after:auto}</style></head><body>${pages.map(c => `<img src="${c.toDataURL('image/png')}">`).join('')}</body></html>`;
  if (bridge && bridge.printHtml) { bridge.printHtml(html, job); return; }
  const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0'; document.body.appendChild(f);
  f.contentDocument.open(); f.contentDocument.write(html); f.contentDocument.close();
  f.onload = () => { f.contentWindow.print(); setTimeout(() => f.remove(), 60000); };
}
async function printCardsSheet(first) {
  const st = S.settings, logo = await loadImg(logoSrc());
  try { await document.fonts.load('760 40px Archivo'); await document.fonts.load('500 30px Archivo'); } catch (e) {}
  const others = S.pieces.filter(q => q.id !== first.id && q.status !== 'building' && !q.printed).sort((a, b) => b.no - a.no).slice(0, 40), picked = new Set([first.id]);
  let firstLink = null;
  let style = st.cardStyle === 'fold' ? 'fold' : 'side';
  const per = () => style === 'fold' ? 4 : 10;
  const draw = async () => {
    if (!firstLink) { $('#cprev').innerHTML = '<p class="muted" style="padding:30px;text-align:center;color:#666">Getting the QR ready…</p>'; firstLink = (await readyLinks([first]))[0]; }
    const card = cardCanvas(first, firstLink, logo, style);
    $('#cprev').innerHTML = `<img src="${card.toDataURL()}" alt="Card preview">`;
    const n = picked.size, sheets = Math.ceil(n / per());
    $('#ccount').textContent = `${n} card${n === 1 ? '' : 's'} on ${sheets} sheet${sheets === 1 ? '' : 's'}, room for ${sheets * per() - n} more`;
  };
  openSheet(`<h2>Print cards</h2>
    <div class="seg" id="cstyle"><button data-s="side" class="${style === 'side' ? 'on' : ''}">One side, 10 a page</button><button data-s="fold" class="${style === 'fold' ? 'on' : ''}">Fold-over, 4 a page</button></div>
    <div class="cardprev" id="cprev" style="margin-top:14px;${style === 'fold' ? 'max-width:220px;margin-left:auto;margin-right:auto' : ''}"></div>
    <p class="note" id="cnote">${style === 'fold' ? 'Fold on the dashed line: logo and email on the front, QR on the back.' : 'Logo and email on the left, this piece&rsquo;s QR on the right.'}${(st.email || '').trim() ? '' : ' Add your email in Settings to print it on the card.'}</p>
    ${others.length ? `<div class="tray-h" style="margin-top:16px">Fill the page with more pieces</div><div id="cmore">${others.map(q => `<button class="pickrow" data-pk="${q.id}"><span class="box"></span><span class="grow">${esc(typeName(q))} <span class="muted">No. ${pad(q.no)}</span></span></button>`).join('')}</div>` : ''}
    <p class="muted small" id="ccount" style="margin-top:14px"></p>
    <div class="row" style="margin-top:8px"><button class="btn" id="csave">Save as picture</button><button class="btn primary" id="cprint">Print</button></div>`, { over: true });
  $$('#cstyle button').forEach(b => b.onclick = () => {
    style = b.dataset.s; st.cardStyle = style; save(); $$('#cstyle button').forEach(x => x.classList.toggle('on', x === b));
    $('#cprev').style.cssText = 'margin-top:14px;' + (style === 'fold' ? 'max-width:220px;margin-left:auto;margin-right:auto' : '');
    $('#cnote').firstChild.textContent = style === 'fold' ? 'Fold on the dashed line: logo and email on the front, QR on the back.' : 'Logo and email on the left, this piece’s QR on the right.';
    draw();
  });
  $$('[data-pk]').forEach(b => b.onclick = () => { const id = b.dataset.pk; picked.has(id) ? picked.delete(id) : picked.add(id); b.classList.toggle('on', picked.has(id)); draw(); });
  const build = async () => {
    const list = [first, ...others.filter(q => picked.has(q.id))], links = await readyLinks(list);
    list.forEach(q => q.printed = today()); save();
    return cardSheets(list.map((q, i) => cardCanvas(q, links[i], logo, style)), style);
  };
  $('#cprint').onclick = async () => { const pages = await build(); printPages(pages, `Cards No. ${pad(first.no)}`); };
  $('#csave').onclick = async () => { const pages = await build(); pages.forEach((c, i) => saveImage(c, `bench-cards-${pad(first.no)}${pages.length > 1 ? '-' + (i + 1) : ''}.png`, false)); };
  draw();
}

function tagCanvas(p, url, logo) {
  const st = S.settings, W = 1000, H = 1300, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  const ws = colsOf(p), tot = ws.reduce((a, w) => a + (w.w || 1), 0); let x0 = 0;
  ws.forEach(w => { const bw = W * (w.w || 1) / tot; g.fillStyle = w.color; g.fillRect(x0, 0, bw + 1, 46); x0 += bw; });
  g.textAlign = 'center';
  if (logo) { const lw = Math.min(W * .62, 150 * logo.width / logo.height), lh = lw * logo.height / logo.width; g.drawImage(logo, (W - lw) / 2, 92, lw, lh); }
  else { g.fillStyle = '#223626'; g.font = '600 44px Archivo, sans-serif'; g.fillText(st.shop || (st.maker ? `Made by ${st.maker}` : 'Handmade'), W / 2, 150); }
  g.fillStyle = '#15211a'; g.font = '760 80px Archivo, sans-serif'; g.fontStretch = 'expanded'; g.fillText(`No. ${pad(p.no)}`, W / 2, 330); g.fontStretch = 'normal';
  const q = qrCanvas(url, 680, logo); g.drawImage(q, Math.round((W - q.width) / 2), Math.round(370 + (680 - q.width) / 2));
  g.font = '560 38px Archivo, sans-serif'; g.fillStyle = '#223626'; g.fillText(`Scan to read the story of your ${nounOf(p)}`, W / 2, 1125);
  g.font = '450 31px Archivo, sans-serif'; g.fillStyle = '#5a675f'; g.fillText(uniqWoods(p.woods).map(w => w.name).join(', '), W / 2, 1185);
  return c;
}

/* ---------- Shop logo ---------- */
const logoSrc = () => S.settings.logo || '';
const loadImg = src => new Promise(res => { if (!src) return res(null); const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
async function logoDataUrl() {
  const src = logoSrc(); if (!src || src.startsWith('data:')) return src;
  try { const bl = await (await fetch(src)).blob(); return await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(bl); }); } catch (e) { return ''; }
}
// A photo or scan of a logo: knock out the paper so only the ink is left
async function logoFromFile(file) {
  const url = await resizePhoto(file, 1400), img = await loadImg(url); if (!img) throw new Error('unreadable');
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, c.width, c.height), px = d.data;
  const corner = []; for (const [x, y] of [[2, 2], [c.width - 3, 2], [2, c.height - 3], [c.width - 3, c.height - 3]]) { const k = (y * c.width + x) * 4; corner.push([px[k], px[k + 1], px[k + 2]]); }
  const bg = [0, 1, 2].map(j => corner.map(q => q[j]).sort((a, b) => a - b)[1]);
  let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    const k = (y * c.width + x) * 4, dist = Math.hypot(px[k] - bg[0], px[k + 1] - bg[1], px[k + 2] - bg[2]);
    const a = Math.max(0, Math.min(255, (dist - 30) * 2.4)); px[k + 3] = a;
    if (a > 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  if (x1 <= x0) throw new Error('no logo found');
  g.putImageData(d, 0, 0);
  const pad = 8, o = document.createElement('canvas'); o.width = Math.min(c.width, x1 - x0 + 2 * pad); o.height = Math.min(c.height, y1 - y0 + 2 * pad);
  o.getContext('2d').drawImage(c, Math.max(0, x0 - pad), Math.max(0, y0 - pad), o.width, o.height, 0, 0, o.width, o.height);
  return o.toDataURL('image/png');
}

/* ---------- Native bridge ---------- */
function shareText(text, subject = '') { if (bridge) bridge.shareText(text, subject); else if (navigator.share) navigator.share({ text }).catch(() => {}); else navigator.clipboard?.writeText(text).then(() => toast('Copied')); }
function copyText(text, msg = 'Copied') { if (bridge) { bridge.copyText(text); toast(msg); } else navigator.clipboard?.writeText(text).then(() => toast(msg)).catch(() => toast(msg)); }
function saveImage(canvas, name, share) {
  const b64 = canvas.toDataURL('image/png').split(',')[1];
  if (bridge) { const ok = share ? bridge.shareImage(b64, name) : bridge.saveImage(b64, name); if (!share) toast(ok ? 'Saved to Pictures/Bench' : 'Could not save'); }
  else { const a = document.createElement('a'); a.href = canvas.toDataURL(); a.download = name; a.click(); }
}
function saveFile(text, name, mime) {
  if (bridge) { const ok = bridge.saveFile(text, name, mime); toast(ok ? `Saved to Downloads: ${name}` : 'Could not save'); }
  else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name; a.click(); }
}
// A file straight from the app's own folder (the template STLs), saved to Downloads
function saveBytes(buf, name, mime = 'application/octet-stream') {
  if (bridge && bridge.saveBlob) {
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    const ok = bridge.saveBlob(btoa(s), name, mime); toast(ok ? `Saved to Downloads: ${name}` : 'Could not save');
  } else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buf], { type: mime })); a.download = name; a.click(); }
}
async function saveAsset(path, name, mime) {
  try { const r = await fetch(path); if (!r.ok) throw new Error('missing'); saveBytes(new Uint8Array(await r.arrayBuffer()), name, mime); }
  catch (e) { toast('Could not get that file'); }
}
const NO_FILE = () => ghOn() ? 'That file hasn’t come over from your other device yet' : 'That file is not stored here';
async function saveStored(key, name, mime) {   // a file kept in the phone's own storage
  const u = await photoGet(key); if (!u) return toast(NO_FILE());
  const b = atob(u.slice(u.indexOf(',') + 1)); saveBytes(Uint8Array.from(b, c => c.charCodeAt(0)), name, mime);
}
let stlIndex = null;
const stlLoad = () => stlIndex ? Promise.resolve(stlIndex) : fetch('stl/index.json').then(r => r.ok ? r.json() : {}).catch(() => ({})).then(j => stlIndex = j);
function openUrl(u) { if (bridge) bridge.openUrl(u); else window.open(u, '_blank'); }
const haptic = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} };
function pickFiles(accept, multiple = false) {
  return new Promise(res => {
    const inp = $('#filePick'); inp.value = ''; inp.accept = accept; inp.multiple = multiple;
    inp.onchange = () => res([...inp.files]);
    inp.click();
  });
}
const readText = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsText(f); });
const bufToDataUrl = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return 'data:model/stl;base64,' + btoa(s); };
const readBuf = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsArrayBuffer(f); });
function resizePhoto(file, max = 1400) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = rej; img.src = url;
  });
}
async function addPhotos(list) {
  const files = await pickFiles('image/*', true), added = [];
  for (const f of files) { try { const id = uid(); await photoPut(id, await resizePhoto(f)); list.push(id); added.push(id); } catch (e) { toast('Could not read that photo'); } }
  return added;
}

/* ---------- Light and dark ---------- */
// "Match phone" follows the phone's dark mode; Light and Dark stay put. The status bar follows along.
function systemDark() { try { return bridge && bridge.systemDark ? !!bridge.systemDark() : matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) { return false; } }
function applyTheme() {
  const t = S.settings.theme || 'auto', dark = t === 'dark' || (t === 'auto' && systemDark()), root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';
  const css = getComputedStyle(root), bg = css.getPropertyValue('--bg').trim(), bar = css.getPropertyValue('--surface').trim();
  $('meta[name=theme-color]')?.setAttribute('content', bg);
  try { if (bridge && bridge.setBars) bridge.setBars(bg, bar, !dark); } catch (e) {}
}
window.benchSystemTheme = () => { if ((S.settings.theme || 'auto') === 'auto') applyTheme(); };
try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => window.benchSystemTheme()); } catch (e) {}

/* ---------- Shell ---------- */
let tab = 'pieces', stack = [];
// Snackbar, with an optional action like Undo
function toast(msg, o = {}) {
  const t = $('#toast'); clearTimeout(t._h);
  t.innerHTML = `<span>${esc(msg)}</span>${o.action ? `<button id="tAct">${esc(o.action)}</button>` : ''}`;
  t.classList.toggle('top', !$('#sheet').hidden);
  t.hidden = false; t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
  if (o.action) $('#tAct').onclick = () => { t.hidden = true; clearTimeout(t._h); o.onAction && o.onAction(); };
  t._h = setTimeout(() => { t.hidden = true; o.onTimeout && o.onTimeout(); }, o.action ? 5000 : 2600);
}
function setTop(title, actions = '', back = stack.length > 1) { $('#title').textContent = title; $('#topActions').innerHTML = actions; $('#backBtn').hidden = !back; $('#top').classList.toggle('sub', !!back); }
function go(view, params = {}) { stack.push({ view, params }); render(true); scrollTo(0, 0); }
function back() {
  if (CAM) { CAM.close(); return true; }
  if (typeof V3 !== 'undefined' && V3.close()) return true;
  if (!$('#sheet').hidden) { closeSheet(); return true; }
  if (stack.length > 1) { const top = stack[stack.length - 1]; if (top.guard && !top.guard()) return true; stack.pop(); render(true); return true; }
  if (tab !== 'pieces') { switchTab('pieces'); return true; }
  return false;
}
window.benchBack = () => back();
function switchTab(t) { tab = t; stack = [{ view: t, params: {} }]; $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); render(true); scrollTo(0, 0); }
function render(anim) {
  const cur = stack[stack.length - 1], v = $('#view');
  v.innerHTML = ''; $$('.fab').forEach(f => f.remove());
  v.classList.remove('enter'); if (anim) { void v.offsetWidth; v.classList.add('enter'); }
  VIEWS[cur.view](cur.params, cur);
  onScroll();
}
// Sheets stack: one can open over another (the keypad over a form) and closing returns to the one below
const sheetStack = [];
function openSheet(html, o = {}) {
  const sh = $('#sheet'), card = $('#sheetCard'), open = !sh.hidden, t = $('#toast');
  if (!t.hidden && !t.classList.contains('top')) { t.hidden = true; clearTimeout(t._h); }
  if (open && o.over) { const frag = document.createDocumentFragment(); while (card.firstChild) frag.appendChild(card.firstChild); sheetStack.push({ frag, top: card.scrollTop }); }
  else if (!open) sheetStack.length = 0;
  card.innerHTML = `<div class="grab"><i></i></div>${html}`;
  card.style.animation = open && !o.over ? 'none' : '';
  if (!open || o.over) { void card.offsetWidth; card.style.animation = ''; if (o.over) card.scrollTop = 0; }
  sh.hidden = false; card.style.transform = '';
  bindGrab();
}
function closeSheet() {
  const sh = $('#sheet'), card = $('#sheetCard');
  if (sheetStack.length) { const prev = sheetStack.pop(); card.innerHTML = ''; card.appendChild(prev.frag); card.scrollTop = prev.top; card.style.transform = ''; return; }
  sh.hidden = true; card.innerHTML = ''; card.style.transform = '';
}
function closeAllSheets() { sheetStack.length = 0; closeSheet(); }
// Pull the sheet down by its handle to dismiss it
function bindGrab() {
  const g = $('#sheetCard .grab'), card = $('#sheetCard'); if (!g) return;
  let y0 = null;
  g.onpointerdown = e => { y0 = e.clientY; g.setPointerCapture(e.pointerId); card.style.transition = 'none'; };
  g.onpointermove = e => { if (y0 == null) return; const dy = Math.max(0, e.clientY - y0); card.style.transform = `translateY(${dy}px)`; };
  g.onpointerup = g.onpointercancel = e => {
    if (y0 == null) return; const dy = e.clientY - y0; y0 = null; card.style.transition = 'transform .35s var(--spring)';
    if (dy > 90) { card.style.transform = 'translateY(100%)'; setTimeout(() => { card.style.transition = ''; closeSheet(); }, 180); }
    else card.style.transform = '';
  };
}
function fab(onClick, label = 'Add', extended = false, icon = '', keep = false) {
  const b = document.createElement('button'); b.className = 'fab' + (keep ? ' keep' : ''); b.setAttribute('aria-label', label);
  b.innerHTML = `${icon || '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>'}${extended ? `<span>${esc(label)}</span>` : ''}`;
  if (!extended) b.style.padding = '0';
  b.onclick = onClick; document.body.appendChild(b); onScroll();
}
function confirmSheet(msg, yes, onYes, detail = '') {
  openSheet(`<h2>${esc(msg)}</h2>${detail ? `<p class="note" style="margin-top:-6px">${esc(detail)}</p>` : ''}<div class="row" style="margin-top:18px"><button class="btn" id="cNo">Cancel</button><button class="btn primary" id="cYes">${esc(yes)}</button></div>`);
  $('#cNo').onclick = closeSheet; $('#cYes').onclick = () => { closeSheet(); onYes(); };
}
function onScroll() {
  const y = scrollY, top = $('#top');
  if (y > 18) top.classList.add('scrolled'); else if (y < 4) top.classList.remove('scrolled');
  $$('.fab:not(.keep)').forEach(f => f.classList.toggle('fold', y > 60));
  // On a piece, the bar title shows once the big number has scrolled under it
  const ph = $('.pd-head'); top.classList.toggle('notitle', !!ph && ph.getBoundingClientRect().bottom > top.getBoundingClientRect().bottom);
}
addEventListener('scroll', onScroll, { passive: true });
const ICON = {
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M12 3v12M7 8l5-5 5 5M5 14v6h14v-6"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="3"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  qr: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2M18 14h2M14 18v2h2M18 18h2v2"/></svg>',
  cube: '<svg viewBox="0 0 24 24"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/></svg>',
  list: '<svg viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><path d="M9.5 14.5l5-5"/><path d="M11 6.5l1.6-1.6a4.2 4.2 0 0 1 6 6L17 12.5M13 17.5l-1.6 1.6a4.2 4.2 0 0 1-6-6L7 11.5"/></svg>',
  unlock: '<svg viewBox="0 0 24 24"><path d="M11 6.5l1.6-1.6a4.2 4.2 0 0 1 6 6L17 12.5M13 17.5l-1.6 1.6a4.2 4.2 0 0 1-6-6L7 11.5"/><path d="M5 5l2 2M19 19l-2-2"/></svg>',
  grip: '<svg viewBox="0 0 24 24"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  download: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14"/></svg>',
  bolt: '<svg viewBox="0 0 24 24"><path d="M13 2.5L5 13.5h6l-1 8 8-11h-6z"/></svg>',
  calc: '<svg viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8.5 7h7"/><path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01M8.5 15h.01M12 15h.01M15.5 15h.01M8.5 18h.01M12 18h.01M15.5 18h.01" stroke-width="2.6"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  tag: '<svg viewBox="0 0 24 24"><path d="M3.5 12.5V4.5h8l9 9-8 8z"/><circle cx="8" cy="9" r="1.5"/></svg>',
  card: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M12 6v12" stroke-dasharray="2 2"/><path d="M5.5 10h4M5.5 13h3"/><rect x="14.5" y="9" width="4" height="4" rx=".5"/></svg>',
  page: '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M4 8h3l1.5-2.5h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  combo: '<svg viewBox="0 0 24 24"><path d="M2.5 14.2c0-1.6 1.2-2.7 2.6-2.7 1.1 0 1.8.6 2.4 1.2h10.6l3.4-4.4"/><path d="M7.5 15.3c-.6.6-1.3 1.2-2.4 1.2-1.4 0-2.6-1.1-2.6-2.3"/><path d="M7.5 15.3h11.2l2.8-6.5"/><circle cx="5.1" cy="14" r=".9"/></svg>',
  user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/></svg>',
  globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.6 3.8 5.4 3.8 8.5S14.6 17.9 12 20.5M12 3.5C9.4 6.1 8.2 8.9 8.2 12s1.2 5.9 3.8 8.5"/></svg>',
  shapes: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7" rx="1.5"/><circle cx="16.5" cy="7.5" r="3.5"/><path d="M4 20l3.5-6 3.5 6zM13 13.5h7v6.5h-7z"/></svg>',
  drop: '<svg viewBox="0 0 24 24"><path d="M12 3.5c3.5 4.4 5.5 7.6 5.5 10.2a5.5 5.5 0 0 1-11 0C6.5 11.1 8.5 7.9 12 3.5z"/></svg>',
  sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M12 3v11M7.5 9.5L12 14l4.5-4.5M5 16v4h14v-4"/></svg>',
  store: '<svg viewBox="0 0 24 24"><path d="M4 9.5l1.6-5h12.8L20 9.5"/><path d="M4 9.5c0 1.5 1.2 2.5 2.7 2.5s2.6-1 2.6-2.5c0 1.5 1.2 2.5 2.7 2.5s2.7-1 2.7-2.5c0 1.5 1.1 2.5 2.6 2.5S20 11 20 9.5"/><path d="M5.5 12v7.5h13V12"/></svg>',
  text: '<svg viewBox="0 0 24 24"><path d="M5 6h14M5 10h14M5 14h9M5 18h6"/></svg>',
  photo: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18l5-5 4 4 3-3 4 4"/></svg>',
  open: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5H5V6h5"/></svg>'
};
const statusWordOf = s => s === 'sold' ? 'Sold' : s === 'available' ? 'Finished' : 'Building';
const statusChip = s => s === 'sold' ? '<span class="chip sold">Sold</span>' : s === 'available' ? '<span class="chip avail">Finished</span>' : '<span class="chip">Building</span>';
const statusTag = s => `<span class="status ${s === 'sold' ? 'sold' : s === 'available' ? 'ready' : ''}">${statusWordOf(s)}</span>`;
function spinner() {
  let d = ''; for (let i = 0; i <= 280; i += 4) { const t = i * Math.PI / 180, r = 15 + 1.8 * Math.sin(10 * t); d += (i ? 'L' : 'M') + (22 + r * Math.cos(t)).toFixed(2) + ' ' + (22 + r * Math.sin(t)).toFixed(2); }
  return `<svg class="spin" viewBox="0 0 44 44"><path d="${d}" fill="none" stroke="var(--accent)" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
let viewMode = 'finished';
function open3D(p) {
  const t = typeById(p.type), title = esc(p.no ? pieceTitle(p) : typeName(p));
  if (t.bowl) {
    if (!p.bowl) return;
    return V3.open(() => { const g = B.mesh3d(p.bowl, woodById); const size = new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3()); return { group: g, size }; }, null, title);
  }
  if (t.board) { if (!p.board) return; return V3.open(() => V3.board(p.board, woodById, seedOf(p)), null, title, { rotX: .62, rotY: -.45 }); }
  const ts = pieceTpls(p); if (!ts.length) return toast('Pick the parts first'); V3.open(D.assemble(ts), colsOf(p), title, { angle: p.angle || 0 });
}
/* ---------- Measuring keypad ---------- */
// o: { title, value, min, max, quick: [inches], info: v => html, onSet: v, zero: allow 0, fine: start in sixteenths }
function measure(o) {
  const min = o.min ?? 0, max = o.max ?? 48, ppi = max <= 3 ? 120 : max <= 10 ? 84 : 44;
  const fromVal = v => { v = Math.max(0, +v || 0); if (onGrid(v)) { const p = fracParts(v); return { w: String(p.w), n: p.n, d: p.d, dec: null }; } const [a, b] = String(+v.toFixed(3)).split('.'); return { w: a, n: 0, d: 16, dec: b || '' }; };
  let st = fromVal(o.value), fresh = true, six = !!o.fine || !onGrid(+o.value || 0, 8);
  const val = () => (+st.w || 0) + (st.dec != null ? (st.dec ? +('0.' + st.dec) : 0) : (st.n ? st.n / st.d : 0));
  const FR8 = [[1, 8], [5, 8], [1, 4], [3, 4], [3, 8], [7, 8], [1, 2], [0, 0]];
  const FR16 = [[1, 16], [9, 16], [3, 16], [11, 16], [5, 16], [13, 16], [7, 16], [15, 16]];
  const quick = (o.quick || []).map(q => `<button data-q="${q}">${fracHTML(q, '')}</button>`).join('');
  openSheet(`<div class="kp-title"><h2>${esc(o.title)}</h2></div>
    <div class="kp-val" id="kpv"></div><div class="kp-info" id="kpi"></div>
    <div class="ruler" id="kpr"><canvas></canvas><div class="mark"></div></div>
    ${quick ? `<div class="kp-quick">${quick}</div>` : ''}
    <div class="kp-mode"><div class="seg" id="kpm"><button data-six="0">Eighths</button><button data-six="1">16ths</button></div></div>
    <div class="kp" id="kpk"></div>
    <div class="kp-go"><button class="btn" id="kpc">Cancel</button><button class="btn primary" id="kpok">Set</button></div>`, { over: true });
  const keys = () => {
    const fr = six ? FR16 : FR8, digit = k => `<button data-k="${k}">${k}</button>`;
    const fkey = i => { const [n, d] = fr[i]; if (!n) return `<button class="fn" data-f="0" aria-label="No fraction, whole inches"><span class="fn2">no<br>fraction</span></button>`; const on = st.dec == null && st.n === n && st.d === d; return `<button class="fk ${on ? 'on' : ''}" data-f="${n}/${d}">${fracHTML(n / d, '')}</button>`; };
    $('#kpk').innerHTML = [[1, 2, 3, 0, 1], [4, 5, 6, 2, 3], [7, 8, 9, 4, 5]].map(r => digit(r[0]) + digit(r[1]) + digit(r[2]) + '<i class="div"></i>' + fkey(r[3]) + fkey(r[4])).join('')
      + `<button data-k=".">.</button>${digit(0)}<button class="fn" data-k="bk" aria-label="Backspace">⌫</button><i class="div"></i>${fkey(6)}${fkey(7)}`;
    $$('#kpm [data-six]').forEach(b => b.classList.toggle('on', +b.dataset.six === +six));
  };
  const cv = $('#kpr canvas');
  const ruler = () => {
    const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight; if (!W) return;
    cv.width = W * dpr; cv.height = H * dpr; const g = cv.getContext('2d'); g.scale(dpr, dpr);
    const v = val(), c = W / 2;
    for (let k = Math.ceil((v - c / ppi) * 16); k <= (v + c / ppi) * 16; k++) {
      if (k < 0) continue;
      const x = c + (k / 16 - v) * ppi, lvl = k % 16 === 0 ? 4 : k % 8 === 0 ? 3 : k % 4 === 0 ? 2 : k % 2 === 0 ? 1 : 0;
      if (ppi < 60 && lvl === 0) continue;
      const h = [8, 12, 17, 23, 32][lvl];
      g.strokeStyle = '#1f2a23'; g.globalAlpha = lvl === 4 ? 1 : .78; g.lineWidth = lvl >= 3 ? 1.8 : 1.2;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); g.globalAlpha = 1;
      if (lvl === 4) { g.fillStyle = k / 16 % 12 === 0 && k ? '#b3261e' : '#1f2a23'; g.font = '700 16px Archivo, sans-serif'; g.textAlign = 'center'; g.fillText(String(k / 16), x, 50); }
    }
  };
  const show = () => {
    const v = val(), bad = !(v >= min && v <= max) || (!o.zero && !(v > 0));
    $('#kpv').innerHTML = st.dec != null ? `${st.w || 0}.${st.dec}″` : fracHTML(v);
    $('#kpv').classList.toggle('fresh', fresh);
    $('#kpi').innerHTML = bad ? `<span style="color:var(--danger)">Use ${esc(BD.frac(o.zero ? min : Math.max(min, 1 / 16)))} to ${esc(BD.frac(max))}</span>` : (o.info ? o.info(v) : '');
    $('#kpok').disabled = bad;
    $$('.kp-quick [data-q]').forEach(b => b.classList.toggle('on', Math.abs(+b.dataset.q - v) < 1e-6));
    keys(); ruler();
  };
  $('#kpk').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const k = b.dataset.k, f = b.dataset.f;
    if (k === 'bk') { if (st.dec != null) { if (st.dec) st.dec = st.dec.slice(0, -1); else st.dec = null; } else if (st.n) st.n = 0; else st.w = st.w.slice(0, -1) || '0'; }
    else if (k === '.') { if (fresh) st = { w: '0', n: 0, d: 16, dec: '' }; else if (st.dec == null) { st.dec = ''; st.n = 0; } }
    else if (k !== undefined) {
      if (fresh) st = { w: k, n: 0, d: 16, dec: null };
      else if (st.dec != null) { if (st.dec.length < 3) st.dec += k; }
      else if (st.w.length < 3) st.w = st.w === '0' ? k : st.w + k;
    } else if (f !== undefined) {
      st.dec = null;
      if (f === '0') st.n = 0; else { const [n, d] = f.split('/').map(Number); st.n = n; st.d = d; }
    }
    fresh = false; show();
  };
  $$('#kpm [data-six]').forEach(b => b.onclick = () => { six = !!+b.dataset.six; show(); });
  $$('.kp-quick [data-q]').forEach(b => b.onclick = () => { closeSheet(); o.onSet(+b.dataset.q); });
  // Scrub the tape: drag left or right, it snaps to the eighth (or sixteenth)
  const rl = $('#kpr'); let drag = null;
  rl.onpointerdown = e => { rl.setPointerCapture(e.pointerId); drag = { x: e.clientX, v: val() }; };
  rl.onpointermove = e => {
    if (!drag) return; const step = six ? 1 / 16 : 1 / 8;
    let nv = Math.round((drag.v - (e.clientX - drag.x) / ppi) / step) * step; nv = Math.max(Math.max(0, min), Math.min(max, nv));
    if (Math.abs(nv - val()) > 1e-9) { st = fromVal(nv); fresh = false; haptic(onGrid(nv, 1) ? 14 : 4); show(); }
  };
  rl.onpointerup = rl.onpointercancel = () => { drag = null; };
  $('#kpc').onclick = closeSheet;
  $('#kpok').onclick = () => { const v = +val().toFixed(4); closeSheet(); o.onSet(v); };
  requestAnimationFrame(show); show();
}

/* ---------- Drag to reorder ---------- */
function dragList(box, onMove) {
  $$('.hdl', box).forEach(h => {
    h.onpointerdown = e => {
      e.preventDefault();
      const row = h.closest('[data-i]'), rows = $$('[data-i]', box), from = rows.indexOf(row);
      const rects = rows.map(r => r.getBoundingClientRect()), y0 = e.clientY, Hh = rects[from].height;
      let to = from; h.setPointerCapture(e.pointerId); row.classList.add('dragging'); haptic(8);
      h.onpointermove = ev => {
        const dy = ev.clientY - y0, mid = rects[from].top + Hh / 2 + dy;
        row.style.transform = `translateY(${dy}px)`;
        to = rows.filter((r, i) => i !== from && rects[i].top + rects[i].height / 2 < mid).length;
        rows.forEach((r, i) => { if (r === row) return; const s = from < to && i > from && i <= to ? -Hh : from > to && i >= to && i < from ? Hh : 0; r.style.transition = 'transform .2s'; r.style.transform = s ? `translateY(${s}px)` : ''; });
      };
      h.onpointerup = h.onpointercancel = () => {
        h.onpointermove = null; rows.forEach(r => { r.style.transform = ''; r.style.transition = ''; }); row.classList.remove('dragging');
        if (to !== from) onMove(from, to);
      };
    };
  });
}

/* ---------- Match the look ---------- */
// Slide a dial until each strip looks like the real one. The piece redraws as you go, so no measuring.
function matchLook(list, widths, art, done) {
  let cur = 0, zoom = false; const orig = widths.slice(), STEP = 1 / 32, PPI = 288;
  openSheet(`<div class="kp-title"><h2>Match the look</h2></div>
    <div class="lk-art" id="lkArt"></div>
    <div class="lk-bar"><span class="small muted">Pick a strip, then slide the dial until it looks like the real one.</span><button class="btn small" id="lkZoom">Zoom in</button></div>
    <div class="lk-chips" id="lkChips"></div>
    <div class="ruler dial" id="lkDial"><canvas></canvas><div class="mark"></div></div>
    <div class="lk-row"><button class="btn" id="lkThin" aria-label="Thinner">Thinner</button><div class="lk-val" id="lkVal"></div><button class="btn" id="lkThick" aria-label="Thicker">Thicker</button></div>
    <div class="kp-go"><button class="btn" id="lkReset">Start over</button><button class="btn" id="lkNext">Next strip</button><button class="btn primary" id="lkOk">Done</button></div>`, { over: true });
  const cv = $('#lkDial canvas');
  const dial = () => {
    const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight; if (!W) return;
    cv.width = W * dpr; cv.height = H * dpr; const g = cv.getContext('2d'); g.scale(dpr, dpr);
    const v = widths[cur], c = W / 2;
    for (let k = Math.ceil((v - c / PPI) * 32); k <= (v + c / PPI) * 32; k++) {
      if (k < 1) continue;
      const x = c + (k / 32 - v) * PPI, lvl = k % 32 === 0 ? 3 : k % 8 === 0 ? 2 : k % 4 === 0 ? 1 : 0;
      g.strokeStyle = '#1f2a23'; g.globalAlpha = Math.max(.15, 1 - Math.abs(x - c) / c) * (lvl ? 1 : .7); g.lineWidth = lvl >= 2 ? 2 : 1.3;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, [10, 16, 24, 34][lvl]); g.stroke();
    }
    g.globalAlpha = 1;
  };
  const show = () => {
    $('#lkArt').innerHTML = art();
    $('#lkChips').innerHTML = list.map((id, i) => { const w = woodById(id) || { color: '#555' }; return `<button class="lkc ${i === cur ? 'on' : ''}" data-c="${i}" style="background:${w.color}" aria-label="Strip ${i + 1}">${i + 1}</button>`; }).join('');
    $$('#lkChips [data-c]').forEach(b => b.onclick = () => { cur = +b.dataset.c; show(); });
    $('#lkVal').innerHTML = `Strip ${cur + 1}<small>${fracHTML(widths[cur])}</small>`;
    $('#lkNext').disabled = list.length < 2;
    $('#lkArt').classList.toggle('zoom', zoom); $('#lkZoom').textContent = zoom ? 'Zoom out' : 'Zoom in';
    dial();
  };
  const set = v => { v = Math.max(STEP, Math.min(6, Math.round(v / STEP) * STEP)); if (Math.abs(v - widths[cur]) < 1e-9) return false; widths[cur] = v; haptic(4); show(); return true; };
  const rl = $('#lkDial'); let drag = null;
  rl.onpointerdown = e => { rl.setPointerCapture(e.pointerId); drag = { x: e.clientX, v: widths[cur] }; };
  rl.onpointermove = e => { if (drag) set(drag.v + (e.clientX - drag.x) / PPI); };
  rl.onpointerup = rl.onpointercancel = () => { drag = null; };
  $('#lkThin').onclick = () => set(widths[cur] - STEP);
  $('#lkThick').onclick = () => set(widths[cur] + STEP);
  $('#lkNext').onclick = () => { cur = (cur + 1) % list.length; show(); };
  $('#lkZoom').onclick = () => { zoom = !zoom; show(); };
  $('#lkReset').onclick = () => { orig.forEach((v, i) => widths[i] = v); show(); };
  $('#lkOk').onclick = () => { closeSheet(); done(); };
  requestAnimationFrame(show); show();
}

/* ---------- Wood checklist ---------- */
// Tap woods in the order the strips go. Below that, the strips themselves: drag to reorder, tap the size to set it.
// widths (optional): one thickness per strip, kept in step as strips are added, removed and reordered
function woodPicker(el, list, onChange, widths, art) {
  const W = Array.isArray(widths);
  if (W) { while (widths.length < list.length) widths.push(widths[widths.length - 1] || .75); widths.length = list.length; }
  const changed = () => { onChange(list); draw(); };
  const add = id => { if (list.length >= 40) return toast('40 strips is the most a piece can have'); list.push(id); if (W) widths.push(widths[widths.length - 1] || .75); changed(); };
  function draw() {
    const counts = {}; list.forEach(id => counts[id] = (counts[id] || 0) + 1);
    const shown = [...shopWoods()];
    list.forEach(id => { if (!shown.some(w => w.id === id)) { const w = woodById(id); if (w) shown.push(w); } });
    const total = W ? widths.reduce((a, x) => a + x, 0) : 0;
    el.innerHTML = `
      <div class="woodlist">${shown.map(w => `
        <button class="wood ${counts[w.id] ? 'picked' : ''}" data-w="${w.id}">${swatch(w, 22, 6)}<span class="wn">${esc(w.name)}</span>${counts[w.id] ? `<span class="cnt">${counts[w.id] > 1 ? '×' + counts[w.id] : '✓'}</span>` : ''}</button>`).join('')}
        <button class="wood other" id="otherWood"><span class="sw plus">+</span><span class="wn">Other</span></button></div>
      <div class="tray-h" style="margin:18px 0 8px;font-size:15px">Strips, in order <span class="small muted">${list.length ? `${list.length}${W ? `, ${fracHTML(total)} wide` : ''}` : ''}</span></div>
      ${list.length ? `<div class="card flush" id="stl">${list.map((id, i) => { const w = woodById(id) || { name: '?', color: '#777' }; return `<div class="strow" data-i="${i}"><span class="hdl" aria-label="Drag to reorder">${ICON.grip}</span><span class="no">${i + 1}</span>
        <button class="who" data-cw="${i}">${swatch(w, 28, 8)}<div class="grow"><div class="t">${esc(w.name)}</div></div></button>
        ${W ? `<button class="meas inline" data-sww="${i}"><span class="mv">${fracHTML(widths[i])}</span></button>` : ''}
        <button class="icon" data-rm="${i}" aria-label="Remove strip ${i + 1}">${ICON.close}</button></div>`; }).join('')}</div>`
      : '<p class="empty" style="margin:0">Tap woods above in the order the strips go. Tap one again if it repeats.</p>'}
      ${W && list.length ? `<div class="tools-row">${art ? '<button class="btn small tonal" id="swLook">Match it to the real one</button>' : ''}<button class="btn small" id="swSame">All the same thickness</button></div>` : ''}`;
    $$('.wood[data-w]', el).forEach(b => b.onclick = () => add(b.dataset.w));
    $('#otherWood', el).onclick = () => woodSearchSheet(add);
    const box = $('#stl', el);
    if (box) dragList(box, (from, to) => { const [x] = list.splice(from, 1); list.splice(to, 0, x); if (W) { const [y] = widths.splice(from, 1); widths.splice(to, 0, y); } changed(); });
    $$('[data-cw]', el).forEach(b => b.onclick = () => { const i = +b.dataset.cw; pickOneWood(list[i], id => { list[i] = id; changed(); }, `Strip ${i + 1}`); });
    $$('[data-rm]', el).forEach(b => b.onclick = () => {
      const i = +b.dataset.rm, [gone] = list.splice(i, 1), gw = W ? widths.splice(i, 1)[0] : null; changed();
      toast(`Took out strip ${i + 1}, ${woodName(gone).toLowerCase()}`, { action: 'Undo', onAction: () => { list.splice(i, 0, gone); if (W) widths.splice(i, 0, gw); changed(); } });
    });
    $$('[data-sww]', el).forEach(b => b.onclick = () => { const i = +b.dataset.sww; measure({ title: `Strip ${i + 1}: ${woodName(list[i])}`, value: widths[i], min: 1 / 32, max: 6, quick: [.125, .25, .375, .5, .625, .75, 1], onSet: v => { widths[i] = v; changed(); } }); });
    $('#swLook', el)?.addEventListener('click', () => matchLook(list, widths, art, changed));
    $('#swSame', el)?.addEventListener('click', () => measure({ title: 'Every strip', value: widths[0], min: 1 / 32, max: 6, quick: [.25, .375, .5, .625, .75, 1], onSet: v => { widths.fill(v); changed(); } }));
  }
  draw();
}
function woodSearchSheet(onPick, over = false) {
  openSheet(`<h2>Add a wood</h2><div class="search" style="margin-bottom:10px">${ICON.search}<input id="wq" placeholder="Search ${allWoods().length} woods" autocomplete="off"></div><div class="card flush" id="wr" style="max-height:52vh;overflow:auto"></div>
    <p class="note">Picking one also checks it into your shop.</p>`, { over });
  const pick = id => { if (!S.shop.includes(id)) { S.shop.push(id); save(); } closeSheet(); onPick(id); };
  const draw = () => {
    const raw = $('#wq').value.trim(), { hits, guesses } = findWoods(raw);
    const inShop = w => S.shop.includes(w.id) ? '<span class="chip avail">In shop</span>' : '';
    let html = hits.slice(0, 80).map(w => `<button class="listrow" data-w="${w.id}">${woodRow(w, inShop(w))}</button>`).join('');
    if (!hits.length && raw) {
      html = (guesses.length ? `<div class="listrow small muted">Did you mean…</div>` + guesses.map(w => `<button class="listrow" data-w="${w.id}">${woodRow(w, inShop(w))}</button>`).join('') : '')
        + `<button class="listrow add" id="addNew">+ Add "${esc(raw)}" as a new wood</button>`;
    }
    if (!raw) html += `<button class="listrow add" id="idPhoto">Not sure what it is? Identify it from a photo</button>`;
    $('#wr').innerHTML = html;
    $$('[data-w]', $('#wr')).forEach(b => b.onclick = () => pick(b.dataset.w));
    $('#addNew')?.addEventListener('click', () => { closeAllSheets(); newWoodFlow(raw, pick); });
    $('#idPhoto')?.addEventListener('click', () => { closeAllSheets(); identifyWood(pick); });
  };
  $('#wq').oninput = draw; draw(); setTimeout(() => $('#wq')?.focus(), 60);
}
// A wood that isn't in the library: Claude fills in the color, origin and story, then it's saved as a custom wood.
function woodPrompt(name) {
  return `I'm logging a handmade piece made from "${name}" wood. Reply with exactly these five lines and nothing else:\nName: (the common name of this wood, correctly spelled)\nColor: (hex color of the finished wood, like #8a5a3c)\nGrain color: (a slightly different hex for its grain lines)\nFrom: (where it grows, a few words)\nJanka: (typical Janka hardness in lbf, number only, or unknown)\nStory: (one or two warm, factual sentences a customer would enjoy reading about this wood)`;
}
function parseWoodReply(t) {
  const get = k => { const m = String(t).match(new RegExp('^\\s*\\**' + k + '\\**\\s*:\\s*(.+)$', 'im')); return m ? m[1].trim() : ''; };
  const hex = v => (v.match(/#[0-9a-f]{6}/i) || [''])[0].toLowerCase();
  return { name: get('Name'), color: hex(get('Color')), color2: hex(get('Grain color')), origin: get('From'), story: get('Story'), janka: parseInt(get('Janka').replace(/[^\d]/g, '')) || null, confidence: get('Confidence') };
}
function idPrompt() {
  return `Identify the wood species in this photo of a board or piece of lumber. If you can't be sure, give your best guess. Reply with exactly these lines and nothing else:\nName: (common name of the wood)\nConfidence: (high, medium or low, plus what would help confirm it, like a clean end-grain photo)\nColor: (hex color of the finished wood, like #8a5a3c)\nGrain color: (a slightly different hex for its grain lines)\nFrom: (where it grows, a few words)\nJanka: (typical Janka hardness in lbf, number only, or unknown)\nStory: (one or two warm, factual sentences a customer would enjoy reading about this wood)`;
}
async function identifyWood(onDone) {
  const [f] = await pickFiles('image/*'); if (!f) return;
  let data; try { data = await resizePhoto(f, 1600); } catch (e) { return toast('Could not read that photo'); }
  stack.push({ view: 'editWood', params: {}, preset: { name: '' }, identify: data, onDone }); render(true); scrollTo(0, 0);
  sendToClaude(data, idPrompt());
}
function sendToClaude(dataUrl, text) {
  const b64 = dataUrl.split(',')[1];
  if (bridge && bridge.shareImageWithText) { bridge.shareImageWithText(b64, 'wood-id.jpg', text); return; }
  copyText(text, 'Prompt copied');
  try { fetch(dataUrl).then(r => r.blob()).then(bl => navigator.share({ files: [new File([bl], 'wood-id.jpg', { type: 'image/jpeg' })], text })).catch(() => {}); } catch (e) {}
}
function newWoodFlow(name, onDone) {
  stack.push({ view: 'editWood', params: {}, preset: { name }, onDone }); render(true); scrollTo(0, 0);
}

/* ---------- Views ---------- */
const VIEWS = {};
let pieceFilter = 'all', pieceQuery = '', pieceSearch = false;
function pieceText(p) {
  const bd = p.board ? [boardTitle(p.board)] : [];
  return norm([`no ${p.no} ${pad(p.no)}`, typeName(p), ...p.woods.map(woodName), p.soldTo, p.notes, p.special, p.finish, statusWord(p.status), ...bd].join(' '));
}
const statusWord = s => s === 'sold' ? 'sold' : s === 'available' ? 'finished for sale ready' : 'building';
const sentence = list => list.length ? cap(list.join(', ').toLowerCase()) : '';
function woodsShort(p, max = 3) { const ws = uniqWoods(p.woods).map(w => w.name); return ws.length > max ? `${sentence(ws.slice(0, max))} + ${ws.length - max} more` : sentence(ws); }
function pieceCard(p) {
  const price = num$(p.price), art = pieceArt(p), ph = p.photos?.[0], t = typeById(p.type), tall = t.board || t.bowl;
  return `<button class="piece" data-id="${p.id}">
    <div class="pc-top"><span class="serial">No. ${pad(p.no)}</span>${statusTag(p.status)}</div>
    <div class="pc-sub"><span>${esc(typeName(p))}</span>${price != null ? `<b>${fmt$(price)}</b>` : ''}</div>
    ${art || ph ? `<div class="pc-art ${ph && art ? 'has-ph' : ''}" ${tall ? 'style="height:116px"' : ''}>${art || ''}${ph ? `<span class="ph" ${art ? '' : 'style="position:static;width:100%;height:100%;aspect-ratio:auto"'}><img data-photo="${ph}" alt=""></span>` : ''}</div>` : ''}
    ${p.woods.length ? `<div class="pc-woods">${esc(woodsShort(p))}</div>` : ''}</button>`;
}

VIEWS.pieces = () => {
  const v = $('#view');
  if (!S.pieces.length) {
    setTop('Pieces');
    const demo = BD.draw(newBoard(), woodById, 11);
    v.innerHTML = `<div class="empty-state">${logoSrc() ? `<img class="shoplogo" src="${esc(logoSrc())}" alt="" style="width:220px;margin:0 0 30px">` : ''}<div class="preview" style="min-height:0;padding:22px">${demo}</div><h2>Your first piece</h2><p>Log what you make. Bench numbers it, writes its story, builds the listing and makes a QR tag for the buyer.</p><button class="btn primary" id="first">${ICON.plus} Log a piece</button></div>`;
    $('#first').onclick = () => go('editPiece', {});
    return;
  }
  setTop('Pieces', `<button class="icon" id="pCalc" aria-label="Calculator">${ICON.calc}</button><button class="icon" id="pSearch" aria-label="Search">${ICON.search}</button>`); $('#pCalc').onclick = () => go('calc');
  const n = s => S.pieces.filter(p => p.status === s).length;
  const names = [...new Set(S.pieces.map(typeName))];
  const filters = [['all', 'Active', S.pieces.length - n('sold')], ['building', 'Building', n('building')], ['available', 'Finished', n('available')], ['sold', 'Sold', n('sold')], ...(names.length > 1 ? names.map(nm => ['t:' + nm, nm, S.pieces.filter(p => typeName(p) === nm && p.status !== 'sold').length]) : [])];
  if (!filters.some(f => f[0] === pieceFilter)) pieceFilter = 'all';
  const searching = pieceSearch || pieceQuery;
  v.innerHTML = `
    ${searching ? `<div class="search">${ICON.search}<input id="pq" type="search" placeholder="Number, wood, buyer…" value="${esc(pieceQuery)}" autocomplete="off"><button class="icon" id="pqx" aria-label="Close search">${ICON.close}</button></div>` : ''}
    <div class="filters">${filters.map(([k, l, c]) => `<button data-f="${esc(k)}" class="${pieceFilter === k ? 'on' : ''}">${esc(l)} <b>${c}</b></button>`).join('')}</div>
    <div id="plist"></div><div style="height:70px"></div>`;
  const draw = () => {
    let list = [...S.pieces].sort((a, b) => b.no - a.no);
    const q = norm(pieceQuery);
    if (pieceFilter.startsWith('t:')) list = list.filter(p => typeName(p) === pieceFilter.slice(2) && (q || p.status !== 'sold'));
    else if (pieceFilter !== 'all') list = list.filter(p => p.status === pieceFilter);
    // Sold pieces live in the Gallery (and under Sold), so this list stays the work in front of you. Searching still finds them.
    const soldHidden = pieceFilter === 'all' && !q ? list.filter(p => p.status === 'sold').length : 0;
    if (soldHidden) list = list.filter(p => p.status !== 'sold');
    if (q) list = list.filter(p => q.split(' ').every(w => pieceText(p).includes(w)));
    const nReady = n('available'), banner = nReady && !q && (pieceFilter === 'all' || pieceFilter === 'available') ? `<button class="batch-cta" id="toBatch"><div class="grow"><b>${nReady} finished ${nReady === 1 ? 'piece' : 'pieces'} ready to sell</b><span>Post them all at once, each photo numbered</span></div><span class="go">Batch post</span></button>` : '';
    const bl = !q && (pieceFilter === 'all' || pieceFilter === 'building') ? blades() : null;
    const lowline = bl && bl.low && !bl.ordered ? `<div class="lowline"><button class="grow" id="blOpen">${nBlades(bl.left)}${bl.left < bl.bench ? `<span>${bl.bench} ${bl.bench === 1 ? 'knife' : 'knives'} on the bench</span>` : ''}</button><button class="btn small" id="blOrd">Ordered</button></div>` : '';
    $('#plist').innerHTML = lowline + banner + list.map(pieceCard).join('') || `<p class="muted" style="margin:30px 4px">${q ? 'Nothing matches that.' : pieceFilter === 'available' ? 'Nothing finished right now.' : pieceFilter === 'building' ? 'Nothing on the bench right now.' : 'Nothing here yet.'}</p>`;
    if (soldHidden) $('#plist').insertAdjacentHTML('beforeend', `<div class="list-foot"><span>${soldHidden} sold ${soldHidden === 1 ? 'piece is' : 'pieces are'} in the Gallery</span><button class="btn small" id="showSold">Show sold</button></div>`);
    $('#showSold')?.addEventListener('click', () => { pieceFilter = 'sold'; render(); });
    $('#toBatch')?.addEventListener('click', () => go('batch'));
    $('#blOpen')?.addEventListener('click', bladesSheet);
    $('#blOrd')?.addEventListener('click', () => { S.blades.ordered = today(); save(); draw(); toast('Add them in Shop when they come in', { action: 'Undo', onAction: () => { delete S.blades.ordered; save(); render(); } }); });
    $$('.piece', v).forEach(b => b.onclick = () => go('piece', { id: b.dataset.id }));
    fillPhotos($('#plist'));
  };
  longPress($('#plist'), '.piece', el => pieceMenu(S.pieces.find(x => x.id === el.dataset.id)));
  $('#pSearch').onclick = () => { pieceSearch = !searching; if (!pieceSearch) pieceQuery = ''; render(); if (pieceSearch) setTimeout(() => $('#pq')?.focus(), 30); };
  $('#pq')?.addEventListener('input', () => { pieceQuery = $('#pq').value; draw(); });
  $('#pqx')?.addEventListener('click', () => { pieceSearch = false; pieceQuery = ''; render(); });
  $$('[data-f]', v).forEach(b => b.onclick = () => { pieceFilter = b.dataset.f; $$('[data-f]', v).forEach(x => x.classList.toggle('on', x === b)); draw(); });
  draw();
  fab(() => go('editPiece', {}), 'New piece', true);
};

const shortDate = d => d ? new Date(d + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
// The wood strips as they sit in the blank, at their real thickness when you've set it
function lamHTML(p) {
  const t = typeById(p.type), cols = colsOf(p), W = stripW(p), lam = !t.board && !t.bowl && p.woods.length > 1;
  const legend = lam && W ? p.woods.map((id, i) => ({ w: woodById(id), x: W[i] })) : uniqWoods(p.woods).map(w => ({ w }));
  return `<div class="lam">${lam ? `<div class="band">${cols.map(w => `<i style="background:linear-gradient(90deg,${w.color},${w.color2 || w.color});flex:${w.w || 1}"></i>`).join('')}</div>` : ''}
    <div class="legend">${legend.filter(x => x.w).map(x => `<span><b style="background:${x.w.color}"></b>${esc(x.w.name)}${x.x ? ` <span class="muted">${fracHTML(x.x)}</span>` : ''}</span>`).join('')}</div></div>`;
}
function storyCardHTML(p) {
  const { main, more, tail } = storyBlocks(storyOf(p));
  const para = b => `<p class="${b.kind}">${esc(b.text).replace(/\n/g, '<br>')}</p>`;
  const care = main.filter(b => b.kind === 'care'), body = main.filter(b => b.kind !== 'care');
  return `<div class="story-card">${body.map(para).join('')}${more.length ? `<details><summary>About the ${uniqWoods(p.woods).length > 1 ? 'woods' : 'wood'}</summary>${more.map(para).join('')}</details>` : ''}${care.map(para).join('')}${tail.map(para).join('')}</div>`;
}

/* ---------- Bench's own camera ---------- */
// Shoot from inside a piece: every shot lands on that piece right away, dated today.
// Progress shots go on the story page's "how it was made" list; finished shots go in the piece's photos.
const CAM_TAGS = ['Glue-up', 'Flattening', 'Cutting out', 'Shaping', 'Sanding', 'First coat', 'Final coat'];
let CAM = null;
async function cameraFor(p, kind = p.status === 'building' ? 'build' : 'photos') {
  if (CAM) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('No camera here, picking from photos instead'); return pickInto(p, kind); }
  const ov = document.createElement('div'); ov.className = 'cam';
  ov.innerHTML = `<video playsinline muted autoplay></video><div class="cam-flash"></div>
    <div class="cam-top"><button class="cam-ic" id="cmX" aria-label="Close">${ICON.close}</button><div class="cam-t"><b>No. ${pad(p.no)}</b><span>${esc(typeName(p))}</span></div><button class="cam-ic" id="cmL" aria-label="Flashlight" hidden>${ICON.bolt}</button></div>
    <div class="cam-msg" id="cmMsg" hidden></div><div class="cam-zl" id="cmZL" hidden></div>
    <div class="cam-tags" id="cmTags" hidden></div>
    <div class="cam-bot">
      <div class="cam-zoom" id="cmZoom" hidden></div>
      <div class="cam-seg" id="cmSeg"><button data-k="build">Progress</button><button data-k="photos">Finished</button></div>
      <div class="cam-row"><button class="cam-thumb" id="cmLast" aria-label="Last photo"></button><button class="cam-shut" id="cmShot" aria-label="Take photo"><i></i></button><button class="cam-done" id="cmDone">Done</button></div>
    </div>`;
  document.body.appendChild(ov);
  const video = ov.querySelector('video'), shots = [];
  let stream = null, track = null, torch = false, last = null;
  CAM = { close: () => finish() };
  const seg = () => $$('#cmSeg button', ov).forEach(b => b.classList.toggle('on', b.dataset.k === kind));
  seg();
  $$('#cmSeg button', ov).forEach(b => b.onclick = () => { kind = b.dataset.k; seg(); tags(); });
  const msg = t => { const m = $('#cmMsg', ov); m.hidden = !t; m.textContent = t || ''; };
  // After a progress shot: one tap names it, or just keep shooting
  const tags = () => {
    const el = $('#cmTags', ov), b = last && last.kind === 'build' && p.buildPhotos.find(x => x.id === last.id);
    el.hidden = !b;
    if (!b) return;
    el.innerHTML = CAM_TAGS.map(t => `<button class="${b.caption === t ? 'on' : ''}" data-t="${t}">${t}</button>`).join('');
    $$('button', el).forEach(x => x.onclick = () => { b.caption = b.caption === x.dataset.t ? '' : x.dataset.t; save(); tags(); haptic(6); });
  };
  // Zoom: the phone's real zoom when it has one (sharp), otherwise a crop of the picture.
  // Wide: a 0.5x when the phone's zoom goes below 1, or the phone's other back lens.
  let zoom = 1, zmin = 1, zmax = 1, hw = false, lenses = [], lens = 0, wideLens = -1;
  const applyZoom = z => {
    zoom = Math.max(zmin, Math.min(zmax, z));
    if (hw) { if (!applyZoom.p) { applyZoom.p = true; requestAnimationFrame(() => { applyZoom.p = false; track && track.applyConstraints({ advanced: [{ zoom }] }).catch(() => {}); }); } video.style.transform = ''; }
    else video.style.transform = zoom > 1 ? `scale(${zoom})` : '';
    zoomRow();
  };
  const zl = (z, show) => { const e = $('#cmZL', ov); e.textContent = (Math.round(z * 10) / 10) + '×'; e.hidden = !show; };
  const zoomRow = () => {
    const el = $('#cmZoom', ov), opts = [];
    if (zmin < 1) opts.push({ z: zmin, t: '0.5' });
    else if (wideLens >= 0) opts.push({ wide: true, t: '0.5' });
    opts.push({ z: 1, t: '1×' });
    for (const z of [2, 3, 5]) if (zmax >= z) opts.push({ z, t: z + '×' });
    el.hidden = opts.length < 2;
    const onWide = wideLens >= 0 && lens === wideLens;
    el.innerHTML = opts.map((o, i) => {
      const on = o.wide ? onWide : !onWide && (o.z === 1 ? zoom >= 1 && zoom < 1.5 : o.z < 1 ? zoom < 1 : Math.abs(zoom - o.z) < (o.z >= 5 ? 1 : .5));
      return `<button class="${on ? 'on' : ''}" data-i="${i}">${on && !o.wide && Math.abs(zoom - o.z) > .05 && zoom >= 1 ? (Math.round(zoom * 10) / 10) + '×' : o.t}</button>`;
    }).join('');
    $$('button', el).forEach(btn => btn.onclick = async () => {
      const o = opts[+btn.dataset.i]; haptic(6);
      if (o.wide) { if (lens !== wideLens) await start(wideLens); return; }
      if (wideLens >= 0 && lens === wideLens) await start(0);
      applyZoom(o.z);
    });
  };
  async function start(i) {
    try { stream && stream.getTracks().forEach(t => t.stop()); } catch (e) {}
    const want = lenses[i] ? { deviceId: { exact: lenses[i].deviceId } } : { facingMode: { ideal: 'environment' } };
    stream = await navigator.mediaDevices.getUserMedia({ video: { ...want, width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false });
    lens = i || 0;
    video.srcObject = stream; await video.play().catch(() => {});
    track = stream.getVideoTracks()[0];
    const caps = track.getCapabilities ? track.getCapabilities() : {};
    const l = $('#cmL', ov); l.hidden = !caps.torch; torch = false; l.classList.remove('on');
    if (caps.torch) l.onclick = async () => { torch = !torch; try { await track.applyConstraints({ advanced: [{ torch }] }); } catch (e) {} l.classList.toggle('on', torch); };
    if (caps.focusMode && caps.focusMode.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
    hw = !!(caps.zoom && caps.zoom.max > caps.zoom.min);
    if (hw) { zmin = caps.zoom.min; zmax = Math.min(caps.zoom.max, 10); } else { zmin = 1; zmax = 4; }
    video.style.transform = ''; zoom = 1;
    if (hw) { const s0 = track.getSettings ? track.getSettings() : {}; zoom = s0.zoom || 1; if (zoom !== 1 && zmin <= 1) applyZoom(1); }
    zoomRow();
  }
  try {
    await start(0);
    // The phone's other back lenses (often the wide one). Labels only show up once the camera is allowed.
    try {
      const all = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && /back|rear|environment/i.test(d.label));
      const cur = track.getSettings ? track.getSettings().deviceId : '';
      if (all.length > 1 && zmin >= 1) {
        lenses = [all.find(d => d.deviceId === cur) || all[0], ...all.filter(d => d.deviceId !== cur)];
        const w = lenses.findIndex((d, i) => i > 0 && /wide|ultra/i.test(d.label));
        wideLens = w > 0 ? w : 1;
        zoomRow();
      }
    } catch (e) {}
  } catch (e) {
    msg('Bench needs the camera. Allow it when the phone asks, or turn it on in Settings › Apps › Bench › Permissions.');
    $('#cmShot', ov).disabled = true;
  }
  // Pinch anywhere on the picture to zoom
  let pinch = null;
  ov.addEventListener('touchstart', e => { if (e.touches.length === 2 && track) { const [a, b2] = e.touches; pinch = { d: Math.hypot(a.clientX - b2.clientX, a.clientY - b2.clientY), z: zoom }; } }, { passive: true });
  ov.addEventListener('touchmove', e => {
    if (!pinch || e.touches.length !== 2) return;
    const [a, b2] = e.touches, d = Math.hypot(a.clientX - b2.clientX, a.clientY - b2.clientY);
    applyZoom(pinch.z * d / pinch.d); zl(zoom, true);
  }, { passive: true });
  ov.addEventListener('touchend', e => { if (e.touches.length < 2 && pinch) { pinch = null; setTimeout(() => zl(zoom, false), 600); } }, { passive: true });
  const grab = async () => {
    // A full-size still when the phone offers one, otherwise the sharpest frame of the preview
    const dz = !hw && zoom > 1 ? zoom : 1;
    try { if (window.ImageCapture && track) { const blob = await new ImageCapture(track).takePhoto(); return dz > 1 ? await cropZoom(await resizePhoto(blob, Math.round(1600 * dz)), dz) : await resizePhoto(blob, 1600); } } catch (e) {}
    const w = video.videoWidth / dz, h = video.videoHeight / dz; if (!w) return null;
    const sc = Math.min(1, 1600 / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * sc); c.height = Math.round(h * sc);
    c.getContext('2d').drawImage(video, (video.videoWidth - w) / 2, (video.videoHeight - h) / 2, w, h, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.88);
  };
  let busy = false;
  $('#cmShot', ov).onclick = async () => {
    if (busy) return; busy = true; haptic(18);
    const fl = ov.querySelector('.cam-flash'); fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go');
    try {
      const url = await grab(); if (!url) return;
      const id = uid(); await photoPut(id, url);
      if (kind === 'build') { p.buildPhotos ??= []; p.buildPhotos.push({ id, date: today(), caption: '' }); }
      else { p.photos ??= []; p.photos.push(id); }
      save(); last = { id, kind }; shots.push(last);
      const th = $('#cmLast', ov); th.innerHTML = `<img src="${url}" alt=""><span>${shots.length}</span>`;
      tags();
    } catch (e) { toast('That photo did not save. Try again.'); }
    finally { busy = false; }
  };
  $('#cmLast', ov).onclick = () => { if (shots.length) finish(true); };
  function finish(openLast) {
    if (!CAM) return; CAM = null;
    try { stream && stream.getTracks().forEach(t => t.stop()); } catch (e) {}
    ov.remove();
    if (shots.length) { autoPublish(15000); toast(`${shots.length} photo${shots.length > 1 ? 's' : ''} added to No. ${pad(p.no)}`); }
    const top = stack[stack.length - 1];
    if (top.view === 'piece' && top.params.id === p.id) render(); else if (shots.length) go('piece', { id: p.id });
    if (openLast && last && last.kind === 'build') setTimeout(() => buildPhotoSheet(p, p.buildPhotos.find(b => b.id === last.id)), 250);
  }
  $('#cmX', ov).onclick = () => finish(); $('#cmDone', ov).onclick = () => finish();
}
// Keep the middle of a photo, for zoom on phones without a real zoom
async function cropZoom(url, z) {
  const img = await loadImg(url); if (!img) return url;
  const w = img.naturalWidth / z, h = img.naturalHeight / z, c = document.createElement('canvas');
  c.width = Math.round(w); c.height = Math.round(h);
  c.getContext('2d').drawImage(img, (img.naturalWidth - w) / 2, (img.naturalHeight - h) / 2, w, h, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.88);
}
// No camera (a computer without one, or the camera was refused): pick from the phone's photos instead
async function pickInto(p, kind) {
  const ids = []; await addPhotos(ids); if (!ids.length) return;
  if (kind === 'build') ids.forEach(i => p.buildPhotos.push({ id: i, date: today(), caption: '' })); else (p.photos ??= []).push(...ids);
  save(); autoPublish(15000); render();
}

/* ---------- Batch post ---------- */
// One Facebook post with every finished piece. Each main photo is stamped with its number and price,
// so people just comment "No. 26" and the text below lines up with the photos.
let BATCH = null;   // which pieces are in, and the options, kept while you go back and forth
const woodWords = p => { const n = [...new Set(p.woods)].map(id => woodById(id)?.name).filter(Boolean).map(w => /^[A-Z][a-z]+ [A-Z]|^(African|Brazilian|Spanish|Honduran|Peruvian|Indian|Osage|Macassar|Santos|Bolivian|Australian|Black|Red|Hard|Soft|White) /.test(w) && /^(African|Brazilian|Spanish|Honduran|Peruvian|Indian|Osage|Macassar|Santos|Bolivian|Australian)/.test(w) ? w : w.toLowerCase()); return n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n[0] || ''; };
const tplWords = p => typeById(p.type).slots.map(sl => { const t = tplById((p.templates || {})[sl.name]); return t ? `${t.name} ${sl.name.toLowerCase()}` : ''; }).filter(Boolean).join(', ');
const BATCH_TOP = 'Handmade sourdough bread knives, these have stainless blades and screws. Food safe finish, no stains or dyes, and razor sharp.';
const BATCH_END = 'Message me for availability for specific knives or if you need one left handed.\n\nBundle deals with my other items.';
function batchText(list, o) {
  const st = S.settings, L = [st.batchTop ?? BATCH_TOP, ''];
  if (list.length > 1) L.push('Each photo is numbered. Tell me the number you want:');
  for (const p of list) {
    const pr = num$(p.price), w = woodWords(p), sp = p.special && p.special.trim() ? ' — ' + p.special.trim().replace(/[.!]$/, '') : '';
    L.push(`No. ${p.no}: ${w ? w.charAt(0).toUpperCase() + w.slice(1) : typeName(p)}${o.price && pr != null ? ` · ${fmt$(pr)}` : ''}${sp}`);
    if (o.links && o.linkOf[p.id]) L.push(`   ${o.linkOf[p.id]}`);
  }
  L.push('', st.batchEnd ?? BATCH_END);
  if (st.area) L.push('', `Located and made in ${st.area}`);
  return L.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
// The main photo with a label in the corner: "No. 026  $85"
function stampPhoto(url, label) {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      const g = c.getContext('2d'); g.drawImage(img, 0, 0, c.width, c.height);
      const fs = Math.round(Math.max(c.width, c.height) * 0.042), pad = Math.round(fs * 0.55);
      g.font = `800 ${fs}px Archivo, sans-serif`; const w = g.measureText(label).width + pad * 2, h = fs + pad * 1.4, x = Math.round(fs * 0.6), y = c.height - h - Math.round(fs * 0.6);
      g.fillStyle = 'rgba(14,33,22,.86)'; g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, h / 2) : g.rect(x, y, w, h); g.fill();
      g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(label, x + pad, y + h / 2 + fs * 0.04);
      res(c.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = () => res(url); img.src = url;
  });
}
VIEWS.batch = () => {
  setTop('Batch post');
  const ready = S.pieces.filter(p => p.status === 'available').sort((a, b) => a.no - b.no);
  BATCH ||= { off: new Set(), price: true, links: false, all: false, saved: false };
  const o = BATCH, v = $('#view');
  const list = () => ready.filter(p => !o.off.has(p.id));
  if (!ready.length) { v.innerHTML = '<p class="muted" style="margin:30px 4px">Nothing is marked Finished right now. Finished pieces show up here, ready to post together.</p>'; return; }
  v.innerHTML = `<p class="note" style="margin:2px 2px 12px">Every finished piece, in one post. Untick any you want to hold back.</p>
    <div class="card flush">${ready.map(p => `<button class="listrow bt-row" data-bt="${p.id}"><span class="check ${o.off.has(p.id) ? '' : 'on'}"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>${(p.photos || [])[0] ? `<img class="bt-ph" data-photo="${p.photos[0]}" alt="">` : `<span class="bt-ph none">No photo</span>`}<div class="grow"><div class="t">No. ${pad(p.no)} · ${esc(typeName(p))}</div><div class="s">${esc([woodWords(p).replace(/^./, c => c.toUpperCase()), num$(p.price) != null ? fmt$(num$(p.price)) : 'No price yet'].filter(Boolean).join(' · '))}</div></div></button>`).join('')}</div>
    <div class="tray" style="margin-top:14px">
      <button class="swrow" data-o="price"><div class="grow"><div class="t">Prices</div><div class="s">In the post text</div></div><span class="switch ${o.price ? 'on' : ''}"><i></i></span></button>
      <button class="swrow" data-o="all"><div class="grow"><div class="t">Every photo of each piece</div><div class="s">Each one numbered. Off: just the main photo</div></div><span class="switch ${o.all ? 'on' : ''}"><i></i></span></button>
      ${S.settings.pageUrl ? `<button class="swrow" data-o="links"><div class="grow"><div class="t">Story links</div><div class="s">A link under each piece</div></div><span class="switch ${o.links ? 'on' : ''}"><i></i></span></button>` : ''}
    </div>
    <details class="tray bt-lines"><summary><span class="grow"><span class="t">Your usual lines</span><span class="s">Top, bottom and town. Also in Shop › Listings</span></span>${ICON.chev}</summary>
      <label class="f">Top</label><textarea id="btTop" style="min-height:80px">${esc(S.settings.batchTop ?? BATCH_TOP)}</textarea>
      <label class="f">Bottom</label><textarea id="btEnd" style="min-height:80px">${esc(S.settings.batchEnd ?? BATCH_END)}</textarea>
      <label class="f">Located in</label><input id="btArea" value="${esc(S.settings.area || '')}" placeholder="Pioneer"></details>
    <div class="sec">Post text <button class="btn small tonal" id="btCopy">${ICON.copy || ''}Copy</button></div>
    <textarea id="btT" style="min-height:300px"></textarea>
    <div class="row bt-steps" style="margin-top:14px"><button class="btn ${o.saved ? '' : 'primary'}" id="btPh"><span class="stepn">1</span>${o.saved ? 'Saved' : 'Save photos'}</button><button class="btn ${o.saved ? 'primary' : ''}" id="btFb"><span class="stepn">2</span>Open Facebook</button></div>
    <p class="note" style="margin-top:10px" id="btN"></p><div style="height:40px"></div>`;
  fillPhotos(v);
  const fill = async () => {
    const l = list(); o.linkOf = {};
    if (o.links && S.settings.pageUrl && l.length) { try { const links = await readyLinks(l); l.forEach((p, i) => o.linkOf[p.id] = links[i]); } catch (e) {} }
    $('#btT').value = l.length ? batchText(l, o) : '';
    const n = l.reduce((a, p) => a + (o.all ? (p.photos || []).length : (p.photos || []).length ? 1 : 0), 0), miss = l.filter(p => !(p.photos || []).length);
    $('#btN').textContent = `${l.length} piece${l.length === 1 ? '' : 's'}, ${n} photo${n === 1 ? '' : 's'}.${miss.length ? ` No photo yet: ${miss.map(p => 'No. ' + pad(p.no)).join(', ')}.` : ''}`;
  };
  $$('[data-bt]', v).forEach(b => b.onclick = () => { const id = b.dataset.bt; o.saved = false; $('#btPh').className = 'btn primary'; $('#btPh').innerHTML = '<span class="stepn">1</span>Save photos'; $('#btFb').className = 'btn'; o.off.has(id) ? o.off.delete(id) : o.off.add(id); b.querySelector('.check').classList.toggle('on', !o.off.has(id)); fill(); });
  $$('[data-o]', v).forEach(b => b.onclick = () => { const k = b.dataset.o; o[k] = !o[k]; b.querySelector('.switch').classList.toggle('on', o[k]); fill(); });
  $('#btTop').onchange = () => { S.settings.batchTop = $('#btTop').value.trim(); save(); fill(); };
  $('#btEnd').onchange = () => { S.settings.batchEnd = $('#btEnd').value.trim(); save(); fill(); };
  $('#btArea').onchange = () => { S.settings.area = $('#btArea').value.trim(); save(); fill(); };
  $('#btCopy').onclick = () => copyText($('#btT').value, 'Post text copied');
  $('#btFb').onclick = () => { copyText($('#btT').value, 'Post text copied. Paste it into your post'); openUrl('https://www.facebook.com/'); };
  // The numbered photos go into the Bench album (Pictures › Bench), named in the order of the post
  $('#btPh').onclick = async () => {
    const l = list(); if (!l.length) return;
    toast('Numbering the photos…');
    const files = [], day = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    for (const p of l) {
      const label = `No. ${p.no}`;   // just the number on the photo; the price lives in the text
      for (const [i, ph] of (o.all ? p.photos || [] : (p.photos || []).slice(0, 1)).entries()) {
        const d = await photoGet(ph); if (!d) continue;
        files.push({ name: `Batch ${day} - ${String(files.length + 1).padStart(2, '0')} No ${p.no}${i ? ' (' + (i + 1) + ')' : ''}.jpg`, b64: (await stampPhoto(d, label)).split(',')[1] });
      }
    }
    if (!files.length) return toast('None of these have a photo yet');
    if (bridge && bridge.saveImagesTo) {
      const n = bridge.saveImagesTo(JSON.stringify(files), '');
      if (n) { o.saved = true; $('#btPh').className = 'btn'; $('#btPh').innerHTML = '<span class="stepn">1</span>Saved'; $('#btFb').className = 'btn primary'; }
      n ? openSheet(`<h2>${n} photo${n === 1 ? '' : 's'} saved</h2><p class="note" style="margin:4px 0 14px">They're in your <b>Bench</b> folder, named <b>Batch ${esc(day)} - 01, 02…</b> in the same order as the post.<br><br>In the Facebook post, tap Add photos and open the Bench album, then paste the text.</p>
        <button class="btn primary wide" id="svFb">Copy the text and open Facebook</button><button class="btn wide" id="svCopy" style="margin-top:8px">Just copy the text</button>`) : toast('Could not save the photos');
      $('#svFb')?.addEventListener('click', () => { closeSheet(); $('#btFb').click(); });
      $('#svCopy')?.addEventListener('click', () => { copyText($('#btT').value, 'Post text copied'); closeSheet(); });
    } else for (const f of files) saveBytes(Uint8Array.from(atob(f.b64), c => c.charCodeAt(0)), f.name, 'image/jpeg');
  };

  fill();
};

VIEWS.piece = ({ id }) => {
  const p = S.pieces.find(x => x.id === id); if (!p) return back();
  const type = typeById(p.type);
  p.buildPhotos ??= [];
  setTop(`No. ${pad(p.no)}`, `<button class="icon" id="edit" aria-label="Edit">${ICON.edit}</button><button class="icon" id="more" aria-label="More">${ICON.more}</button>`);
  const v = $('#view');
  const art = pieceArt(p, viewMode), wc = woodCost(p), pr = num$(p.price), photos = p.photos || [];
  const tools = art ? `<div class="pvbar"><span class="pvtag">${type.board ? dimsHTML(p.board) : type.bowl ? `${fracHTML(p.bowl.D)} × ${fracHTML(p.bowl.H)}` : ''}</span><span class="tools">${type.slots.length ? `<button class="mini" id="pvMode">${viewMode === 'templates' ? 'Finished' : 'Templates'}</button>` : ''}<button class="mini" id="b3d">${ICON.cube}3D</button>${type.board || (p.bowl && p.bowl.kind === 'seg') ? `<button class="mini" id="${type.board ? 'bdcut' : 'bcut'}">${ICON.list}Cut list</button>` : ''}</span></div>` : '';
  const meta = [p.date ? monthYear(p.date) : '', p.finish && p.finish !== 'Unfinished' ? p.finish : '', p.size || ''].filter(Boolean);
  const dates = { building: shortDate(p.date), available: shortDate(p.doneDate), sold: p.soldTo ? esc(p.soldTo) : shortDate(p.soldDate) };
  const at = ['building', 'available', 'sold'].indexOf(p.status);
  v.innerHTML = `
    <div class="shots">${photos.map((ph, i) => `<div><img data-photo="${ph}" data-big="${ph}" alt="">${i === 0 && photos.length > 1 ? '<span class="mainb">Main</span>' : ''}</div>`).join('')}${art ? `<div class="preview bar" id="pv"><div class="pvart">${art}</div>${tools}</div>` : ''}</div>
    <div class="pd-head"><span class="serial">No. ${pad(p.no)}</span></div>
    <div class="pd-type">${esc(typeName(p))}${type.board && p.board ? ` <span class="muted" style="font-weight:450">${esc(boardTitle(p.board))}</span>` : ''}</div>
    <div class="pd-meta">${esc(meta.join(', '))}</div>
    <div class="stepper3" id="stage">${[['building', 'Building'], ['available', 'Finished'], ['sold', 'Sold']].map(([k, l], i) => `<button data-stage="${k}" class="${i === at ? 'on' : i < at ? 'done' : ''}">${l}<small>${i <= at ? dates[k] || '' : ''}</small></button>`).join('')}</div>
    <div class="acts">
      <button id="aCam" class="cam-act">${ICON.camera}Photo</button><button id="aList">${ICON.text}Listing</button><button id="aQr">${ICON.qr}QR tag</button><button id="aCard">${ICON.card}Print card</button><button id="aPage">${ICON.page}Story page</button></div>
    ${pr != null || wc ? `<div class="money">${pr != null ? `<div><b>${fmt$(pr)}</b><span>Price</span></div>` : ''}${wc ? `<div><b>${fmt$(wc.v)}</b><span>Wood${wc.est ? ', est.' : ''}</span></div>${pr != null ? `<div><b>${fmt$(pr - wc.v)}</b><span>Profit</span></div>` : ''}` : `<button class="money-add" id="addCost">${ICON.plus}Add wood cost<span>to see your profit</span></button>`}</div>` : ''}
    ${p.woods.length ? `<div class="sec">Woods <span class="small muted">${type.board || type.bowl ? '' : p.woods.length > 1 ? `${p.woods.length} strips${stripW(p) ? `, ${fracHTML(stripW(p).reduce((a, x) => a + x, 0))} wide` : ''}` : ''}</span></div>${lamHTML(p)}` : ''}
    <div class="sec">Details</div>
    <div class="card"><dl class="kv">
      ${type.slots.map(s => { const t = tplById((p.templates || {})[s.name]); return t ? `<dt>${esc(s.name)}</dt><dd>${esc(t.code)}, ${esc(t.name)}</dd>` : ''; }).join('')}
      ${(() => { const sv = type.slots.map(s => sideViewOf(tplById((p.templates || {})[s.name]))).find(Boolean); return sv ? `<dt>Side view</dt><dd>${esc(sv.code)}, ${esc(sv.name)}</dd>` : ''; })()}
      ${type.bowl && p.bowl ? `<dt>Bowl</dt><dd>${esc(p.bowl.kind === 'seg' ? `Segmented, ${p.bowl.rings.length} rings and a base, ${B.pieceCount(p.bowl)} pieces` : p.bowl.kind === 'epoxy' ? 'Solid with epoxy' : 'Solid')}</dd><dt>Size</dt><dd>${fracHTML(p.bowl.D)} × ${fracHTML(p.bowl.H)} tall</dd>` : ''}
      ${type.board && p.board ? `<dt>Board</dt><dd>${esc(boardTitle(p.board))}${p.board.style !== 'edge' ? ', ' + BD.blocks(p.board) + ' pieces' : ''}</dd><dt>Size</dt><dd>${fracHTML(BD.lengthOf(p.board))} × ${fracHTML(BD.widthOf(p.board))} × ${fracHTML(p.board.T)}</dd>${featList(p.board).length ? `<dt>Touches</dt><dd>${esc(cap(joinList(featList(p.board))))}</dd>` : ''}` : ''}
      <dt>Finish</dt><dd>${esc(p.finish || '—')}</dd>
      ${p.size ? `<dt>Size</dt><dd>${esc(p.size)}</dd>` : ''}
      ${p.status === 'sold' ? `<dt>Sold</dt><dd>${esc([p.soldTo, p.soldDate ? new Date(p.soldDate + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''].filter(Boolean).join(', ') || 'Yes')}</dd>` : ''}
      ${p.notes ? `<dt>Notes</dt><dd>${esc(p.notes)}</dd>` : ''}
    </dl></div>
    <div class="sec">Progress photos <span class="row" style="gap:6px;flex:none"><button class="btn small tonal" id="addBuild">${ICON.plus}From photos</button><button class="btn small primary" id="camBuild">${ICON.camera}Take</button></span></div>
    ${p.buildPhotos.length ? `<div class="timeline">${[...p.buildPhotos].sort((a, b) => (a.date || '').localeCompare(b.date || '')).map(b => `
      <button class="tl" data-b="${b.id}"><img data-photo="${b.id}" alt=""><div class="tlm"><div class="small muted">${esc(shortDate(b.date))}</div><div>${esc(b.caption || 'Add a caption')}</div>${b.hide ? '<div class="hide">Not on the story page</div>' : ''}</div></button>`).join('')}</div>`
      : '<p class="note" style="margin-top:0">Shots of the glue-up, shaping and finish. They show on the story page.</p>'}
    <div class="sec">Story <button class="btn small tonal" id="editStory">${ICON.edit}Edit</button></div>
    ${storyCardHTML(p)}
    ${p.storyEdited ? `<p class="note">You edited this story. <button class="btn small ghost" id="regen">Write it again from the details</button></p>` : p.storyLocked ? `<p class="note">Kept as it was when it sold, so the buyer's page stays the same. <button class="btn small ghost" id="regen">Write it again</button></p>` : ''}
    <div style="height:24px"></div>`;
  fillPhotos(v);
  $$('.shots img[data-big]', v).forEach(im => im.onclick = () => photoArrange(p.photos, p.photos.indexOf(im.dataset.big), { onChange: () => { save(); autoPublish(8000); render(); } }));
  $('#pvMode', v)?.addEventListener('click', () => { viewMode = viewMode === 'templates' ? 'finished' : 'templates'; render(); });
  $('#edit').onclick = () => go('editPiece', { id });
  $('#addCost', v)?.addEventListener('click', () => go('editPiece', { id }));
  $('#more').onclick = () => pieceMenu(p, true);
  $('#b3d', v)?.addEventListener('click', () => open3D(p));
  $('#bcut', v)?.addEventListener('click', () => cutListSheet(p));
  $('#bdcut', v)?.addEventListener('click', () => boardCutSheet(p));
  $$('[data-stage]', v).forEach(b => b.onclick = () => setStatus(p, b.dataset.stage));
  $('#aList').onclick = () => go('listing', { id });
  $('#aQr').onclick = () => qrSheet(p);
  $('#aCard').onclick = () => S.settings.pageUrl ? printCardsSheet(p) : pageSetupSheet(() => printCardsSheet(p));
  $('#aPage').onclick = () => openStoryPage(p);
  $('#aCam').onclick = () => cameraFor(p);
  $('#camBuild').onclick = () => cameraFor(p, 'build');
  $('#addBuild').onclick = async () => {
    const ids = []; await addPhotos(ids); if (!ids.length) return;
    ids.forEach(i => p.buildPhotos.push({ id: i, date: today(), caption: '' })); save(); autoPublish(15000); render();
    buildPhotoSheet(p, p.buildPhotos.find(b => b.id === ids[0]));
  };
  $$('[data-b]', v).forEach(b => b.onclick = () => buildPhotoSheet(p, p.buildPhotos.find(x => x.id === b.dataset.b)));
  $('#editStory').onclick = () => storySheet(p);
  $('#regen', v)?.addEventListener('click', () => { p.storyEdited = false; p.storyLocked = false; p.story = ''; save(); autoPublish(8000); render(); });
};
// Marketplace helper: everything Facebook asks for, in the order it asks, each with its own Copy button
VIEWS.listing = ({ id }, frame) => {
  const p = S.pieces.find(x => x.id === id); if (!p) return back();
  setTop('Listing', `<button class="icon" id="lsShare" aria-label="Share all of it">${ICON.share}</button>`);
  const titles = listingTitles(p);
  frame.ti ??= 0; frame.style ||= 'full';
  frame.title ??= titles[0]; frame.body ??= genListing(p, frame.style);
  const v = $('#view'), price = num$(p.price), photos = p.photos || [];
  const copyBtn = (k) => `<button class="btn small tonal mk-copy" data-copy="${k}">${ICON.copy}Copy</button>`;
  v.innerHTML = `
    <p class="note" style="margin:0 2px 12px">Open Marketplace, then copy each part across. Facebook asks for them in this order.</p>
    <div class="mk-field"><div class="lab">Photos <button class="btn small tonal mk-copy" id="mkPh" ${photos.length ? '' : 'disabled'}>${ICON.share}Share ${photos.length > 1 ? `all ${photos.length}` : ''}</button></div>
      ${photos.length ? `<div class="photos">${photos.map(ph => `<div class="ph"><img data-photo="${ph}" alt=""></div>`).join('')}</div>` : `<div class="val muted" style="font-size:14px">No finished photos yet. Add them when you edit the piece.</div>`}</div>
    <div class="mk-field"><div class="lab"><span>Title<span style="font-weight:450;color:var(--ink-3);margin-left:8px">Tap one to pick it</span></span> ${copyBtn('title')}</div>
      <div class="mk-titles">${titles.map((t, i) => `<button data-ti="${i}" class="${frame.title === t ? 'on' : ''}"><span class="check ${frame.title === t ? 'on' : ''}">${ICON.check}</span><span>${esc(t)}</span></button>`).join('')}</div></div>
    <div class="mk-field"><div class="lab">Price ${price != null ? copyBtn('price') : ''}</div>${price != null ? `<div class="val big">${fmt$(price)}</div>` : `<div class="row"><input id="mkPrice" inputmode="decimal" placeholder="$" style="flex:1"><button class="btn small" id="mkPriceOk" style="flex:none">Set price</button></div>`}</div>
    <div class="mk-field"><div class="lab">Condition</div><div class="val">New</div></div>
    <div class="mk-field"><div class="lab">Description ${copyBtn('body')}</div>
      <div class="seg" id="mkStyle" style="margin-bottom:10px"><button data-st="full" class="${frame.style === 'full' ? 'on' : ''}">With details</button><button data-st="short" class="${frame.style === 'short' ? 'on' : ''}">Short</button></div>
      <textarea id="mkBody" style="min-height:230px">${esc(frame.body)}</textarea></div>
    ${S.settings.area ? `<div class="mk-field"><div class="lab">Location ${copyBtn('area')}</div><div class="val">${esc(S.settings.area)}</div></div>` : ''}
    <div class="row" style="margin-top:14px"><button class="btn" id="mkAll">${ICON.copy}Copy everything</button><button class="btn primary" id="mkOpen">${ICON.open}Open Marketplace</button></div>
    <div style="height:30px"></div>`;
  fillPhotos(v);
  const flash = b => { const was = b.innerHTML; b.classList.add('done'); b.innerHTML = `${ICON.check}Copied`; haptic(10); setTimeout(() => { b.classList.remove('done'); b.innerHTML = was; }, 1400); };
  const value = k => k === 'title' ? frame.title : k === 'price' ? String(Math.round(num$(p.price))) : k === 'area' ? S.settings.area : $('#mkBody').value;
  $$('[data-copy]', v).forEach(b => b.onclick = () => { const t = value(b.dataset.copy); if (bridge) bridge.copyText(t); else navigator.clipboard?.writeText(t).catch(() => {}); flash(b); });
  $$('[data-ti]', v).forEach(b => b.onclick = () => { frame.title = titles[+b.dataset.ti]; $$('[data-ti]', v).forEach(x => { x.classList.toggle('on', x === b); $('.check', x).classList.toggle('on', x === b); }); });
  $$('[data-st]', v).forEach(b => b.onclick = () => { frame.style = b.dataset.st; frame.body = genListing(p, frame.style); render(); });
  $('#mkBody').oninput = () => { frame.body = $('#mkBody').value; };
  $('#mkPriceOk')?.addEventListener('click', () => { const v2 = $('#mkPrice').value.trim(); if (num$(v2) == null) return toast('Type a price first'); p.price = v2; save(); render(); });
  $('#mkAll').onclick = () => copyText([frame.title, price != null ? fmt$(price) : '', '', $('#mkBody').value].filter((x, i) => x || i === 2).join('\n'), 'Copied the whole listing');
  $('#lsShare').onclick = () => shareText([frame.title, price != null ? fmt$(price) : '', '', $('#mkBody').value].join('\n'), frame.title);
  $('#mkOpen').onclick = () => openUrl('https://www.facebook.com/marketplace/create/item');
  $('#mkPh')?.addEventListener('click', () => sharePhotos(photos, `bench-${pad(p.no)}`));
};
// Hand the piece's photos to the share menu (Facebook, Messages…), all at once
async function sharePhotos(ids, base) {
  const list = []; for (const id of ids) { const d = await photoGet(id); if (d) list.push(d.split(',')[1]); }
  if (!list.length) return toast('No photos to share');
  if (bridge && bridge.shareImages) { bridge.shareImages(JSON.stringify(list), base); return; }
  try { const files = await Promise.all(list.map(async (b, i) => new File([await (await fetch('data:image/jpeg;base64,' + b)).blob()], `${base}-${i + 1}.jpg`, { type: 'image/jpeg' }))); await navigator.share({ files }); }
  catch (e) { toast('Sharing photos works from the phone app'); }
}
// Change where a piece is: marking it sold asks who bought it; marking it finished offers to print its card
function setStatus(p, s) {
  if (s === p.status) return;
  if (s === 'sold') return markSoldSheet(p);
  const was = p.status; p.status = s;
  if (s === 'available' && !p.doneDate) p.doneDate = today();
  if (s !== 'sold' && was === 'sold') { p.storyLocked = false; }
  save(); autoPublish(8000); render();
  if (s === 'available' && was === 'building' && !p.printed) askPrint(p);
  if (was === 'building') { const m = bladeNote(p); if (m) toast(m); }
}
/* ---------- Blades on hand ---------- */
// You enter a count. From there the number is worked out, not tallied: your count, less the knives finished since. So undoing,
// deleting or syncing a knife can't throw it off. Knives that were already finished when you counted are remembered by id.
const bladeDone = p => p.type === 'knife' && p.status !== 'building';
function blades() {
  const b = S.blades; if (!b) return null;
  const had = new Set(b.done), left = Math.max(0, b.n - S.pieces.filter(p => bladeDone(p) && !had.has(p.id)).length), bench = S.pieces.filter(p => p.type === 'knife' && p.status === 'building').length;
  return { left, bench, warn: b.low, ordered: b.ordered || '', low: left <= b.low || left < bench };   // low too when there are more knives on the bench than blades to put in them
}
const nBlades = n => n ? `${n} blade${n === 1 ? '' : 's'} left` : 'No blades left';
// What to add to the message when a knife is finished
const bladeNote = p => { const b = bladeDone(p) && blades(); return b && b.low && !b.ordered ? nBlades(b.left) + ', time to order more' : ''; };
function bladesSheet() {
  const b = blades(), first = !b; let n = b ? b.left : 0, low = b ? b.warn : 5, ordered = !!(b && b.ordered);
  openSheet(`<h2>${first ? 'How many blades do you have?' : 'Blades on hand'}</h2>
    <p class="note" style="margin:-8px 2px 14px">Each knife you finish takes one off.</p>
    <div class="stepper count" id="blN"><button data-d="-1" aria-label="One less">−</button><input id="bln" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" aria-label="Blades on hand" value="${first ? '' : n}" placeholder="0"><button data-d="1" aria-label="One more">+</button></div>
    <div class="row addn" id="blA">${[5, 10, 25, 50].map(k => `<button class="btn small" data-a="${k}" aria-label="Add ${k}">+${k}</button>`).join('')}</div>
    <label class="f">Warn me at</label>
    <div class="stepper" id="blL"><button data-d="-1" aria-label="Warn later">−</button><div class="sv"><b></b><span></span></div><button data-d="1" aria-label="Warn sooner">+</button></div>
    ${first ? '' : `<button class="swrow" id="blO" style="margin-top:8px"><div class="grow"><div class="t">More are on the way</div><div class="s">No more warnings until you add them</div></div><span class="switch ${ordered ? 'on' : ''}"><i></i></span></button>`}
    <button class="btn primary wide" id="blS" style="margin-top:14px">Save</button>`);
  const inp = $('#bln'), put = v => { n = Math.max(0, Math.min(9999, v)); inp.value = n; };
  const drawLow = () => { $('#blL b').textContent = low; $('#blL span').textContent = `blade${low === 1 ? '' : 's'} left`; }; drawLow();
  inp.oninput = () => { inp.value = inp.value.replace(/\D/g, ''); n = parseInt(inp.value) || 0; };
  inp.onfocus = () => inp.select();
  inp.onkeydown = e => { if (e.key === 'Enter') $('#blS').click(); };
  $$('#blN [data-d]').forEach(x => x.onclick = () => put(n + +x.dataset.d));
  $$('#blA [data-a]').forEach(x => x.onclick = () => put(n + +x.dataset.a));
  $$('#blL [data-d]').forEach(x => x.onclick = () => { low = Math.max(0, Math.min(99, low + +x.dataset.d)); drawLow(); });
  $('#blO')?.addEventListener('click', () => { ordered = !ordered; $('#blO .switch').classList.toggle('on', ordered); });
  $('#blS').onclick = () => {
    if (first && !inp.value) { inp.focus(); return toast('Enter how many you have'); }
    const more = b && n > b.left;   // they came in
    S.blades = { n, low, done: S.pieces.filter(bladeDone).map(p => p.id) };
    if (ordered && !more) S.blades.ordered = (b && b.ordered) || today();
    save(); closeSheet(); render(); toast(first ? 'Bench is counting your blades' : nBlades(n));
  };
  if (first) setTimeout(() => inp.focus(), 60);
}
// One photo, big, with the ways to rearrange it. The first photo is the main one: it leads the list, gallery, listing and story page.
function photoArrange(list, i, o = {}) {
  const id = list[i], n = list.length, done = () => { closeSheet(); o.onChange && o.onChange(); };
  const mv = j => { list.splice(i, 1); list.splice(j, 0, id); done(); };
  openSheet(`<img data-photo="${id}" alt="" style="width:100%;max-height:56vh;object-fit:contain;border-radius:14px;display:block;background:var(--surface-2)">
    <p class="note center" style="margin:10px 0 12px">${i === 0 ? (n > 1 ? 'This is the main photo. It leads everywhere the piece shows up.' : 'This is the main photo.') : `Photo ${i + 1} of ${n}`}</p>
    ${i > 0 ? `<button class="btn primary wide" id="paMain">Make this the main photo</button>` : ''}
    ${n > 1 ? `<div class="row" style="margin-top:10px"><button class="btn" id="paL" ${i === 0 ? 'disabled' : ''}>← Move earlier</button><button class="btn" id="paR" ${i === n - 1 ? 'disabled' : ''}>Move later →</button></div>` : ''}`);
  fillPhotos($('#sheetCard'));
  $('#paMain')?.addEventListener('click', () => { mv(0); toast('Main photo changed'); });
  $('#paL')?.addEventListener('click', () => mv(i - 1));
  $('#paR')?.addEventListener('click', () => mv(i + 1));
}
function photoSheet(id) {
  openSheet(`<img data-photo="${id}" alt="" style="width:100%;border-radius:14px;display:block">`); fillPhotos($('#sheetCard'));
}
async function openStoryPage(p) {
  if (S.settings.pageUrl) { const [link] = await readyLinks([p]); if (link) return openUrl(link); }
  location.href = 'story.html' + await pageHash(p);
}
function markSoldSheet(p) {
  openSheet(`<h2>Mark No. ${pad(p.no)} sold</h2><label class="f">Sold to <span>(optional)</span></label><input id="sto" value="${esc(p.soldTo || '')}" placeholder="Name">
    <div class="row"><div><label class="f">Price</label><input id="spr" inputmode="decimal" value="${esc(p.price || '')}" placeholder="$"></div><div><label class="f">Date</label><input id="sdt" type="date" value="${esc(p.soldDate || today())}"></div></div>
    <button class="btn primary wide" id="sok" style="margin-top:18px">Mark sold</button>`);
  $('#sok').onclick = () => {
    p.soldTo = $('#sto').value.trim(); p.price = $('#spr').value.trim(); p.soldDate = $('#sdt').value || today(); p.doneDate ||= p.soldDate;
    // the buyer's story stays as it is now, even if Bench words stories differently later
    if (!p.storyEdited) { p.story = genStory(p); p.storyLocked = true; }
    const low = p.status === 'building'; p.status = 'sold'; save(); autoPublish(8000); closeSheet(); render(); toast([`No. ${pad(p.no)} sold`, low && bladeNote(p)].filter(Boolean).join('. '));
  };
}
// Same design, woods and template; new number, no photos, back to Building
function duplicatePiece(p) {
  const d = clone(p);
  Object.assign(d, { id: uid(), no: nextNo(), date: today(), status: 'building', photos: [], buildPhotos: [], story: '', storyEdited: false, storyLocked: false, soldTo: '', soldDate: '', doneDate: '', stockUsed: null, cost: '', firstCombo: undefined, printed: '', pubId: undefined, pubHash: undefined });
  if (d.board) d.board.done = [];
  stack.push({ view: 'editPiece', params: {}, draft: d }); render(true); scrollTo(0, 0);
  toast(`Copy of No. ${pad(p.no)}. Change anything, then Save.`);
}
// Always one more than your highest piece, so deleting a test piece gives its number back. The Settings number only matters before the first piece.
const nextNo = () => S.pieces.length ? Math.max(...S.pieces.map(x => x.no)) + 1 : (S.settings.nextNumber || 1);
async function buildPhotoSheet(p, b) {
  if (!b) return;
  openSheet(`<h2>Build photo</h2><div class="hero" style="aspect-ratio:auto"><img id="bimg" alt=""></div>
    <label class="f">Caption</label><input id="bcap" value="${esc(b.caption || '')}" placeholder="e.g. Glue-up, strips 1–7">
    <label class="f">Date</label><input id="bdate" type="date" value="${esc(b.date || today())}">
    <button class="swrow" id="bshow" style="margin-top:6px"><div class="grow"><div class="t">Show on the story page</div><div class="s">Customers see it under the story when they scan the tag</div></div><span class="switch ${b.hide ? '' : 'on'}"><i></i></span></button>
    <div class="row" style="margin-top:16px"><button class="btn danger" id="bdel">Remove</button><button class="btn primary" id="bok">Save</button></div>`);
  $('#bimg').src = await photoGet(b.id) || '';
  $('#bshow').onclick = () => { b.hide = !b.hide; $('#bshow .switch').classList.toggle('on', !b.hide); };
  $('#bok').onclick = () => { b.caption = $('#bcap').value.trim(); b.date = $('#bdate').value; save(); autoPublish(8000); closeSheet(); render(); };
  $('#bdel').onclick = () => { p.buildPhotos = p.buildPhotos.filter(x => x !== b); photoDel(b.id); save(); autoPublish(8000); closeSheet(); render(); };
}
function storySheet(p) {
  const was = storyOf(p);
  openSheet(`<h2>Story</h2><textarea id="st" style="min-height:300px">${esc(was)}</textarea>
    <div class="row" style="margin-top:12px"><button class="btn" id="sr">Try other wording</button><button class="btn" id="sc">Polish with Claude</button></div>
    <p class="note" id="sch" hidden>Copied. Paste it into the Claude app, then paste Claude's story into the box above and tap Save.</p>
    <button class="btn primary wide" id="ss" style="margin-top:10px">Save</button>`);
  // Same facts, different wording each tap
  $('#sr').onclick = () => { planCache = new Map(); $('#st').value = genStory({ ...p, id: p.id + uid() }); };
  $('#sc').onclick = () => { copyText(claudePrompt(p), 'Copied for Claude'); $('#sch').hidden = false; };
  $('#ss').onclick = () => {
    const t = $('#st').value.trim();
    if (t !== was) { p.storyEdited = t !== genStory(p); p.story = t; if (!p.storyEdited) p.storyLocked = false; save(); autoPublish(8000); }
    closeSheet(); render();
  };
}

async function qrSheet(p) {
  const link = S.settings.pageUrl ? (await readyLinks([p]))[0] : null;
  if (!link) {
    openSheet(`<h2>QR tag</h2><p class="muted">The QR code opens your story page, which needs a home on the web first. Set it up once (about 5 minutes) and Bench handles it from then on.</p>
      <p class="note">Until then you can still preview what the buyer will see.</p>
      <div class="row" style="margin-top:16px"><button class="btn" id="qpv">Preview page</button><button class="btn primary" id="qset">Set up</button></div>`);
    $('#qpv').onclick = async () => { closeSheet(); location.href = 'story.html' + await pageHash(p); };
    $('#qset').onclick = () => pageSetupSheet(() => qrSheet(p));
    return;
  }
  try { await document.fonts.load('760 76px Archivo'); await document.fonts.load('500 30px Archivo'); } catch (e) {}
  const tag = tagCanvas(p, link, await loadImg(logoSrc()));
  openSheet(`<h2>QR tag for No. ${pad(p.no)}</h2><div class="qrbox"><img src="${tag.toDataURL()}" alt="QR tag"></div>
    <p class="note">Print it at least 2.5 inches wide as a hang tag or card. Scanning it opens this piece&rsquo;s story page.</p>
    <div class="row" style="margin-top:12px"><button class="btn" id="qsave">Save</button><button class="btn" id="qshare">Share</button><button class="btn" id="qpv">Preview</button></div>
    <button class="btn primary block" id="qcard" style="margin-top:12px">Print a card</button>`);
  $('#qcard').onclick = () => printCardsSheet(p);
  $('#qsave').onclick = () => saveImage(tag, `bench-tag-${pad(p.no)}.png`, false);
  $('#qshare').onclick = () => saveImage(tag, `bench-tag-${pad(p.no)}.png`, true);
  $('#qpv').onclick = () => openUrl(link);
}

/* ---------- Bowls ---------- */
function bowlWoods(bw) {
  if (!bw) return [];
  if (bw.kind !== 'seg') return bw.wood ? [bw.wood] : [];
  const out = [bw.base]; bw.rings.forEach(r => B.segWoods(r).flat().forEach(w => out.push(w)));
  return [...new Set(out.filter(Boolean))];
}
const bowlSize = bw => `${B.frac(bw.D).replace('"', '')}" across and ${B.frac(bw.H).replace('"', '')}" tall`;
function shapeIcon(key) {
  const pts = B.SHAPES[key].pts, path = [];
  pts.forEach(([t, r]) => path.push([24 + r * 20, 36 - t * 28])); const left = [...path].reverse().map(([x, y]) => [48 - x, y]);
  return `<svg viewBox="0 0 48 40" width="44" height="36"><path d="M${[...left, ...path].map(p => p.map(n => n.toFixed(1)).join(',')).join(' L')}Z" fill="currentColor" opacity=".85"/></svg>`;
}
function woodChips(selected, multi, id = 'wchips') {
  const ws = shopWoods(); selected.forEach(x => { if (!ws.some(w => w.id === x)) { const w = woodById(x); if (w) ws.push(w); } });
  return `<div class="woodlist" id="${id}">${ws.map(w => { const i = selected.indexOf(w.id); return `<button class="wood ${i >= 0 ? 'picked' : ''}" data-cw="${w.id}"><span class="sw" style="background:linear-gradient(90deg,${w.color},${w.color2 || w.color})"></span><span class="wn">${esc(w.name)}</span>${i >= 0 ? `<span class="cnt">${multi ? i + 1 : '✓'}</span>` : ''}</button>`; }).join('')}
    <button class="wood other" data-cw="+"><span class="sw plus">+</span><span class="wn">Other wood</span></button></div>`;
}
function bowlEditor(el, p, changed) {
  const bw = p.bowl;
  const draw = () => {
    const seg = bw.kind === 'seg';
    el.innerHTML = `
      <div class="tray"><div class="tray-h">Bowl</div>
      <div class="seg" id="bk">${[['seg', 'Segmented'], ['solid', 'Solid'], ['epoxy', 'Epoxy fill']].map(([k, l]) => `<button data-bk="${k}" class="${bw.kind === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <label class="f">Shape</label>
      <div class="filters">${Object.entries(B.SHAPES).map(([k, sh]) => `<button data-sh="${k}" class="shapebtn ${bw.shape === k ? 'on' : ''}">${shapeIcon(k)}<span>${esc(sh.name)}</span></button>`).join('')}</div>
      <div class="row">${measBtn('bD', 'Diameter', bw.D)}${measBtn('bH', 'Height', bw.H)}${measBtn('bWl', 'Wall', bw.wall)}</div>
      ${seg ? `<div class="row" style="margin-top:8px">${measBtn('bR', 'Ring thickness', bw.ringH)}<div class="note" style="margin:0">${bw.rings.length} rings come out ${B.frac(B.ringHeight(bw))} each after the base</div></div>` : ''}
      </div>
      ${seg ? `
      <div class="tray"><div class="tray-h">Base</div>
      <button class="card listrow" id="bBase" style="border-radius:16px">${woodRow(woodById(bw.base) || { name: 'Pick a wood', color: '#555' }, '<span class="chip">Solid disc</span>')}</button></div>
      <div class="tray"><div class="tray-h">Rings <span class="small muted">top first · tap to edit</span></div>
      <div class="card flush">${bw.rings.map((r, i) => i).reverse().map(i => { const r = bw.rings[i], rows = B.segWoods(r); return `<button class="listrow" data-ring="${i}">
        <div style="flex:0 0 46px"><div class="t">${i + 1}</div><div class="s">${r.n} seg</div></div>
        <div class="grow">${rows.map(row => `<div class="strip" style="height:10px;margin:3px 0">${row.map(w => `<i style="background:${(woodById(w) || { color: '#555' }).color}"></i>`).join('')}</div>`).join('')}
          <div class="s">${esc({ solid: 'Solid', alt: 'Alternating', checker: 'Checker', custom: 'Custom' }[r.pat] || '')}${r.off ? ' · offset' : ''}</div></div></button>`; }).join('')}</div></div>` : `
      <div class="tray"><div class="tray-h">Wood</div>${woodChips(bw.wood ? [bw.wood] : [], false, 'bsw')}
      ${bw.kind === 'epoxy' ? `<label class="f">Epoxy color</label><input id="bEp" value="${esc(bw.epoxy || '')}" placeholder="e.g. Deep blue, black, clear">` : ''}</div>`}`;
    $$('[data-bk]', el).forEach(b => b.onclick = () => { bw.kind = b.dataset.bk; if (bw.kind !== 'seg' && !bw.wood) bw.wood = bw.base || S.shop[0]; draw(); changed(); });
    $$('[data-sh]', el).forEach(b => b.onclick = () => { bw.shape = b.dataset.sh; draw(); changed(); });
    const num = (sel, key, title, min, max, refit, quick) => $(sel, el)?.addEventListener('click', () => measure({ title, value: bw[key], min, max, quick,
      info: refit ? v => { const t = clone(bw); t[key] = v; B.fitRings(t); return `${t.rings.length} rings of ${esc(B.frac(B.ringHeight(t)))} above the base`; } : null,
      onSet: v => { bw[key] = v; if (refit) B.fitRings(bw); draw(); changed(); } }));
    num('#bD', 'D', 'Diameter', 2, 30, false, [6, 8, 10, 12, 14]); num('#bH', 'H', 'Height', 1, 24, true, [2, 3, 4, 5, 6, 8]);
    num('#bWl', 'wall', 'Wall thickness', .125, 1, false, [.25, .3125, .375, .5]); num('#bR', 'ringH', 'Ring thickness', .25, 3, true, [.5, .625, .75, 1]);
    $('#bBase', el)?.addEventListener('click', () => pickOneWood(bw.base, id => { bw.base = id; draw(); changed(); }));
    $$('[data-ring]', el).forEach(b => b.onclick = () => ringSheet(bw, +b.dataset.ring, () => { draw(); changed(); }));
    $$('#bsw [data-cw]', el).forEach(b => b.onclick = () => {
      if (b.dataset.cw === '+') return woodSearchSheet(id => { bw.wood = id; draw(); changed(); });
      bw.wood = b.dataset.cw; draw(); changed();
    });
    $('#bEp', el)?.addEventListener('change', () => { bw.epoxy = $('#bEp', el).value.trim(); changed(); });
  };
  draw();
}
function pickOneWood(cur, onPick, title = 'Pick a wood') {
  openSheet(`<h2>${esc(title)}</h2>${woodChips(cur ? [cur] : [], false, 'p1')}`);
  $$('#p1 [data-cw]').forEach(b => b.onclick = () => { if (b.dataset.cw === '+') return woodSearchSheet(onPick); closeSheet(); onPick(b.dataset.cw); });
}
function ringSheet(bw, i, done) {
  const r = JSON.parse(JSON.stringify(bw.rings[i]));
  let paint = r.woods[0] || S.shop[0];
  const counts = [6, 8, 10, 12, 14, 16, 18, 20, 24];
  const draw = () => {
    const multi = r.pat !== 'solid' && r.pat !== 'custom';
    openSheet(`<h2>Ring ${i + 1}${i === bw.rings.length - 1 ? ' (top)' : ''}</h2>
      <div class="ringtop" id="rt">${B.ringTop(r, woodById)}</div>
      <label class="f">Segments</label><div class="filters">${counts.map(n => `<button data-n="${n}" class="${r.n === n ? 'on' : ''}">${n}</button>`).join('')}</div>
      <label class="f">Pattern</label><div class="seg">${[['solid', 'Solid'], ['alt', 'Alternating'], ['checker', 'Checker'], ['custom', 'Custom']].map(([k, l]) => `<button data-p="${k}" class="${r.pat === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <label class="f">${r.pat === 'solid' ? 'Wood' : r.pat === 'custom' ? 'Pick a wood, then tap segments above' : 'Woods, in order around the ring'}</label>
      ${woodChips(r.pat === 'custom' ? [paint] : (r.pat === 'solid' ? r.woods.slice(0, 1) : r.woods), multi, 'rw')}
      <button class="swrow" id="roff" style="margin-top:10px"><div class="grow"><div class="t">Offset half a segment</div><div class="s">Bricklays the glue lines over the ring below</div></div><span class="switch ${r.off ? 'on' : ''}"><i></i></span></button>
      ${r.pat === 'checker' ? '<p class="note">A checker ring is two thin rows glued up as one ring, each half the ring thickness.</p>' : ''}
      <div class="row" style="margin-top:14px"><button class="btn" id="rAbove">Use for rings above</button><button class="btn" id="rAll">Use for all</button></div>
      <button class="btn primary wide" id="rok" style="margin-top:10px">Done</button>`);
    $$('[data-n]').forEach(b => b.onclick = () => { r.n = +b.dataset.n; if (r.segs) r.segs = Array.from({ length: r.n }, (_, k) => r.segs[k] || r.woods[k % r.woods.length]); draw(); });
    $$('[data-p]').forEach(b => b.onclick = () => {
      const was = r.pat; r.pat = b.dataset.p;
      if (r.pat === 'custom' && was !== 'custom') r.segs = B.segWoods({ ...r, pat: was })[0].slice();
      if ((r.pat === 'alt' || r.pat === 'checker') && r.woods.length < 2) r.woods.push(S.shop.find(x => x !== r.woods[0]) || 'maple');
      draw();
    });
    $$('#rw [data-cw]').forEach(b => b.onclick = () => {
      const id = b.dataset.cw;
      const apply = wid => {
        if (r.pat === 'custom') { paint = wid; if (!r.woods.includes(wid)) r.woods.push(wid); }
        else if (r.pat === 'solid') r.woods = [wid];
        else { const k = r.woods.indexOf(wid); if (k >= 0) { if (r.woods.length > 1) r.woods.splice(k, 1); } else if (r.woods.length < 6) r.woods.push(wid); }
        draw();
      };
      if (id === '+') return woodSearchSheet(apply);
      apply(id);
    });
    $$('#rt [data-seg]').forEach(seg => seg.onclick = () => {
      if (r.pat !== 'custom') { r.segs = B.segWoods(r)[0].slice(); r.pat = 'custom'; }
      r.segs[+seg.dataset.seg] = paint; draw();
    });
    $('#roff').onclick = () => { r.off = !r.off; draw(); };
    const commit = list => { list.forEach(k => { bw.rings[k] = { ...JSON.parse(JSON.stringify(r)), off: k === i ? r.off : ((k - i) % 2 ? !r.off : r.off) }; }); closeSheet(); done(); };
    $('#rok').onclick = () => commit([i]);
    $('#rAbove').onclick = () => commit(bw.rings.map((_, k) => k).filter(k => k >= i));
    $('#rAll').onclick = () => commit(bw.rings.map((_, k) => k));
  };
  draw();
}
function cutListText(p) {
  const bw = p.bowl, c = B.cutList(bw), L = [];
  L.push(`Cut list: ${pieceTitle(p)} (${B.SHAPES[bw.shape].name}, ${B.frac(bw.D)} × ${B.frac(bw.H)})`);
  L.push(`Rings ${B.frac(B.ringHeight(bw))} thick, 1/8" turning allowance each side.`); L.push('');
  if (c.base) L.push(`Base: ${woodName(c.base.wood)} disc, ${B.frac(c.base.size)} square × ${B.frac(c.base.thick)} thick`);
  [...c.rings].filter(r => !r.base).reverse().forEach(r => {
    const counts = {}; r.rows.flat().forEach(w => counts[w] = (counts[w] || 0) + 1);
    L.push(`Ring ${r.i + 1}: ${r.ring.n} segments, miter ${+r.miter.toFixed(2)}°, outside ${B.frac(r.outer, 32)}, strip ${B.frac(r.width)} wide${r.rows.length > 1 ? ', two rows' : ''} — ${Object.entries(counts).map(([w, n]) => `${n} ${woodName(w)}`).join(', ')}`);
  });
  L.push(''); L.push('Strip stock (with 1/8" kerf + 10% extra):');
  c.woods.forEach(e => L.push(`• ${woodName(e.wood)}: ${B.ft(e.length)} of ${B.frac(e.width)} × ${B.frac(e.thick)} (${e.pieces} pieces)`));
  return L.join('\n');
}
function cutListSheet(p) {
  const bw = p.bowl, c = B.cutList(bw);
  const draw = () => {
    openSheet(`<h2>Cut list</h2>
    <p class="note" style="margin:-8px 0 14px">${esc(B.SHAPES[bw.shape].name)} · ${B.frac(bw.D)} × ${B.frac(bw.H)} · rings ${B.frac(B.ringHeight(bw))} thick · 1/8" turning allowance each side</p>
    ${c.base ? `<div class="card" style="margin-bottom:10px"><div class="t" style="font-weight:600">Base</div><div class="small">${esc(woodName(c.base.wood))} disc, ${B.frac(c.base.size)} square × ${B.frac(c.base.thick)} thick</div></div>` : ''}
    <div class="card flush cut">${[...c.rings].filter(r => !r.base).reverse().map(r => {
      const counts = {}; r.rows.flat().forEach(w => counts[w] = (counts[w] || 0) + 1);
      return `<div class="listrow" style="align-items:flex-start"><div style="flex:0 0 52px"><div class="t">Ring ${r.i + 1}</div><div class="s">${r.ring.n} seg${r.rows.length > 1 ? ' ×2' : ''}</div></div>
        <div class="grow"><div class="cutgrid"><span>Miter</span><b>${+r.miter.toFixed(2)}°</b><span>Outside</span><b>${B.frac(r.outer, 32)}</b><span>Strip width</span><b>${B.frac(r.width)}</b><span>Ring OD</span><b>${B.frac(2 * r.ro)}</b></div>
        <div class="s" style="margin-top:4px">${Object.entries(counts).map(([w, n]) => `${n} ${esc(woodName(w))}`).join(' · ')}</div></div></div>`;
    }).join('')}</div>
    <div class="sec">Strip stock to mill</div>
    <div class="card flush">${c.woods.map(e => `<div class="listrow">${swatch(woodById(e.wood) || { color: '#555' }, 30)}<div class="grow"><div class="t">${esc(woodName(e.wood))}</div><div class="s">${e.pieces} pieces</div></div><div style="text-align:right"><div class="t">${B.ft(e.length)}</div><div class="s">${B.frac(e.width)} × ${B.frac(e.thick)}</div></div></div>`).join('')}</div>
    <p class="note">Lengths include a 1/8" kerf per cut and 10% extra. Segments are cut from a strip flipping end for end, so each one uses about its average length.</p>
    ${stockBlock(p)}
    <div class="row" style="margin-top:14px"><button class="btn" id="cc">Copy</button><button class="btn primary" id="cs">Share</button></div>`);
    $('#cc').onclick = () => copyText(cutListText(p)); $('#cs').onclick = () => shareText(cutListText(p), 'Cut list');
    bindStock(p, draw);
  };
  draw();
}
// Wood needed vs on hand, the cost, and a button to take it out of (or put it back in) stock
function stockBlock(p) {
  const needs = woodNeeds(p); if (!needs.length) return '';
  let total = 0, priced = true, tracked = false; const unpriced = [];
  const rows = needs.map(n => {
    const need = n.bf * ROUGH, st = stockOf(n.wood), used = p.stockUsed && p.stockUsed[n.wood];
    if (st.cost > 0) total += need * st.cost; else { priced = false; unpriced.push(woodName(n.wood).toLowerCase()); }
    let line = '';
    if (st.bf != null) { tracked = true; const have = st.bf + (used || 0), short = have + 1e-9 < need; line = `<div class="need ${short ? 'short' : 'ok'}">${short ? `Short ${fmtBf(need - have)} bd ft` : `${fmtBf(have)} on hand`}</div>`; }
    return `<div class="listrow">${swatch(woodById(n.wood) || { color: '#555' }, 30)}<div class="grow"><div class="t">${esc(woodName(n.wood))}</div><div class="s">${fmtBf(n.bf)} bd ft milled${st.cost > 0 ? ` · ${fmt$(need * st.cost)}` : ''}</div></div><div style="text-align:right"><div class="t">${fmtBf(need)} bd ft</div>${line}</div></div>`;
  }).join('');
  const saved = S.pieces.includes(p);
  return `<div class="sec">Wood to pull <span class="small muted">rough lumber, +30% for milling</span></div>
    <div class="card flush">${rows}</div>
    ${priced ? `<p class="note">About ${fmt$(total)} of wood at your prices.</p>` : total > 0 ? `<p class="note">About ${fmt$(total)} so far. Add a price for ${esc(joinList(unpriced))} (Woods tab) to see the full cost.</p>` : '<p class="note">Add what you pay per board foot on each wood (Woods tab) to see what it costs.</p>'}
    ${tracked ? (saved ? `<button class="btn tonal wide" id="useStock" style="margin-top:6px">${p.stockUsed ? 'Put the wood back in stock' : 'Take it out of stock'}</button>` : '<p class="note">Save the piece to take its wood out of stock.</p>') : ''}`;
}
function bindStock(p, redraw) {
  $('#useStock')?.addEventListener('click', () => {
    if (p.stockUsed) {
      Object.entries(p.stockUsed).forEach(([w, bf]) => { if (S.stock[w]) S.stock[w].bf = +(S.stock[w].bf + bf).toFixed(3); });
      p.stockUsed = null; save(); toast('Put back in stock');
    } else {
      const used = {};
      woodNeeds(p).forEach(n => { const st = S.stock[n.wood]; if (st && st.bf != null) { const take = n.bf * ROUGH; st.bf = +Math.max(0, st.bf - take).toFixed(3); used[n.wood] = take; } });
      p.stockUsed = used;
      const wc = woodCost(p); if (wc && wc.est && !String(p.cost || '').trim()) p.cost = Math.round(wc.v);
      save(); toast('Taken out of stock', { action: 'Undo', onAction: () => { Object.entries(used).forEach(([w, bf]) => { if (S.stock[w]) S.stock[w].bf = +(S.stock[w].bf + bf).toFixed(3); }); p.stockUsed = null; save(); redraw(); } });
    }
    redraw();
  });
}

// Strip direction + grain toggle under a template piece preview
function angleRow(o) {
  const a = o.angle || 0;
  return `<div class="angh"><label class="f">Stripe angle</label><span class="angv" id="angv">${angleWords(a)}</span></div>
    <div class="seg angseg" id="ang">${[[0, 'Along'], [90, 'Across'], [45, 'Up'], [-45, 'Down']].map(([d, l]) => `<button data-ang="${d}" class="${a === d ? 'on' : ''}" aria-label="${l === 'Up' || l === 'Down' ? 'Diagonal ' + l.toLowerCase() : l}">${stripeIcon(d)}${l}</button>`).join('')}</div>
    <input type="range" class="angr" id="angr" min="-90" max="90" step="5" value="${a}" aria-label="Stripe angle, fine tune">
    <button class="swrow" id="gtog" style="padding-bottom:0"><div class="grow"><div class="t">Wood grain in the drawing</div></div><span class="switch ${GR.on ? 'on' : ''}"><i></i></span></button>`;
}
function angleWords(a) { return !a ? 'Along the piece' : Math.abs(a) === 90 ? 'Straight across' : `${Math.abs(a)}° ${a > 0 ? 'up' : 'down'}`; }
// Three little stripes at the angle, so the buttons show what they do
function stripeIcon(d) { return `<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="rotate(${-d} 12 12)"><path d="M4 7h16M4 12h16M4 17h16"/></g></svg>`; }
function bindAngle(root, o, redraw) {
  const set = d => { o.angle = d; $$('[data-ang]', root).forEach(x => x.classList.toggle('on', +x.dataset.ang === d)); const r = $('#angr', root); if (r) r.value = d; const w = $('#angv', root); if (w) w.textContent = angleWords(d); redraw(); };
  $$('[data-ang]', root).forEach(b => b.onclick = () => set(+b.dataset.ang));
  $('#angr', root)?.addEventListener('input', e => set(+e.target.value));
  $('#gtog', root)?.addEventListener('click', () => { GR.on = !GR.on; S.settings.grain = GR.on; save(); $('#gtog .switch', root).classList.toggle('on', GR.on); redraw(); });
}

/* ---------- Boards ---------- */
const patName = bd => bd.style === 'multi' ? (bd.name || 'Two-step') : bd.style === 'end' ? (BD.PATTERNS[bd.pattern]?.name || 'End grain') : (bd.preset === 'pinstripe' ? 'Pinstripe' : 'Stripes');
const styleName = bd => bd.style === 'multi' ? 'Two-step end grain' : BD.STYLES[bd.style] || '';
const boardTitle = bd => bd.style === 'edge' ? 'Edge grain' + (bd.preset === 'pinstripe' ? ', pinstripe' : '') : `${styleName(bd)}, ${patName(bd).toLowerCase()}`;
const boardThumb = bd => BD.draw(bd, woodById, 3, { plain: true });
const dimsText = bd => `${BD.frac(BD.lengthOf(bd))} × ${BD.frac(BD.widthOf(bd))} × ${BD.frac(bd.T)}`;
const dimsHTML = bd => `${fracHTML(BD.lengthOf(bd))} × ${fracHTML(BD.widthOf(bd))} × ${fracHTML(bd.T)}`;
// Woods to carry into a new pattern: the board's own first, then the shop's
const carryWoods = bd => [...BD.woods(bd), ...S.shop].filter((x, i, a) => a.indexOf(x) === i);
const presetWoods = (id, ws) => ['brick', 'windowpane', 'framed'].includes(id) ? contrastPair(ws) : ws;
function patternSheet(bd, onPick) {
  const ws = carryWoods(bd);
  const tile = pr => `<button class="preset ${bd.preset === pr.id ? 'on' : ''}" data-pre="${pr.id}"><div class="pthumb">${BD.draw(BD.applyPreset(bd, pr.id, presetWoods(pr.id, ws)), woodById, 3, { plain: true })}</div><span>${esc(pr.name)}</span></button>`;
  openSheet(`<h2>Choose a pattern</h2><p class="note" style="margin-top:-8px">Shown in your woods, at about the size you set.</p>
    ${[['edge', 'Edge grain'], ['end', 'End grain'], ['multi', 'Two-step, end grain']].map(([g, l]) => `<div class="glabel">${l}</div><div class="pgrid">${BD.PRESETS.filter(p => p.group === g).map(tile).join('')}</div>`).join('')}
    <div class="glabel">Your own</div>
    <div class="card flush"><button class="listrow add" id="bdImport">Import a cuttingboarddesigner.com link</button><button class="listrow add" id="bdCustom">Write your own two-step recipe</button></div>`);
  $$('[data-pre]').forEach(b => b.onclick = () => { closeSheet(); onPick(BD.applyPreset(bd, b.dataset.pre, presetWoods(b.dataset.pre, ws))); });
  $('#bdImport').onclick = () => importBoardSheet(nb => onPick(nb));
  $('#bdCustom').onclick = () => { closeSheet(); const k = carryWoods(bd); onPick(BD.fix({ style: 'multi', name: 'Custom', T: bd.T, profile: bd.profile, groove: bd.groove, grips: bd.grips, feet: bd.feet, keys: { A: k[0] || 'walnut', B: k[1] || 'maple' }, panels: { A: '(1.5A 1.5B)x4' }, rows: '(1.5A 1.5A^)x5' })); };
}
function boardEditor(el, p, changed) {
  const bd = p.board;
  const replace = nb => { Object.keys(bd).forEach(k => delete bd[k]); Object.assign(bd, nb); };
  const commit = () => { BD.fix(bd); draw(); changed(); };
  const list = () => bd.style === 'edge' ? bd.edge : bd.strips;
  const draw = () => {
    BD.fix(bd);
    const end = bd.style === 'end', multi = bd.style === 'multi', edge = bd.style === 'edge', pat = bd.pattern;
    const brick = end && pat === 'brick', chaos = end && pat === 'chaos', shifted = end && (pat === 'diagonal' || pat === 'zigzag');
    const pr = BD.PRESETS.find(x => x.id === bd.preset);
    el.innerHTML = `
      <div class="tray"><div class="tray-h">Pattern</div>
        <button class="patpick" id="bdPat"><div class="pthumb">${boardThumb(bd)}</div><div class="grow"><div class="t">${esc(patName(bd))}</div><div class="s">${esc(styleName(bd))}${pr ? ' · ' + esc(pr.note) : ''}</div></div><span class="chev">›</span></button>
      </div>
      <div class="tray"><div class="tray-h">Size <span class="small muted">${end ? 'whole blocks' : ''}</span></div>${sizeHTML(end, edge, brick, chaos)}</div>
      ${multi ? `<div class="tray"><div class="tray-h">Recipe</div>${multiEditor(bd)}</div>` : `<div class="tray">${woodsHTML(end, edge, brick, chaos, shifted)}</div>`}
      <div class="tray"><div class="tray-h">Finishing touches</div>
        ${[['groove', 'Juice groove', 'A groove around the top catches drips'], ['grips', 'Finger grips', 'Routed into the ends to lift it'], ['feet', 'Rubber feet', 'Keeps it put and lets air under it']].map(([k, t, s]) => `<button class="swrow" data-ft="${k}"><div class="grow"><div class="t">${t}</div><div class="s">${s}</div></div><span class="switch ${bd[k] ? 'on' : ''}"><i></i></span></button>`).join('')}
        <label class="f">Edges</label>
        <div class="seg" id="ftEdge">${Object.entries(BD.PROFILES).map(([k, l]) => `<button data-pf="${k}" class="${(bd.profile || 'square') === k ? 'on' : ''}">${l.split(' ')[0]}</button>`).join('')}</div>
      </div>`;
    bind(end, edge, brick, chaos);
  };
  function sizeHTML(end, edge, brick, chaos) {
    if (edge) return `
      <div class="row">${measBtn('bdL', 'Length', bd.L)}${measBtn('bdT', 'Thickness', bd.T)}</div>
      <p class="note">${fracHTML(bd.W)} wide: the strips below add up to it.</p>`;
    if (!end) return `<div class="row">${measBtn('bdT', 'Thickness', bd.T)}<div class="dims" style="font-size:19px;text-align:center">${fracHTML(BD.lengthOf(bd))}<span class="x">×</span>${fracHTML(BD.widthOf(bd))}</div></div><p class="note">Length and width come from the recipe below.</p>`;
    const bw = BD.blockW(bd), wl = brick ? 'Brick length' : 'Block width', dl = brick ? 'Brick height' : 'Row depth';
    const ratio = +(bd.strips[0].w / bd.cell).toFixed(2);
    const note = bd.lock ? (brick ? `Locked at ${ratio} : 1, so bricks keep their shape` : 'Locked square') : `Unlocked: width and depth change on their own${bw == null ? '; strips have their own widths below' : ''}`;
    const rowsLbl = 'rows', colsLbl = brick ? 'per row' : 'across';
    return `
      <div class="pair">${measBtn('bdBW', wl, bw ?? bd.strips[0].w, bw == null ? 'mixed' : '')}<button class="lockbtn ${bd.lock ? 'on' : ''}" id="bdLock" aria-label="${bd.lock ? 'Unlock' : 'Lock'} the block shape">${bd.lock ? ICON.lock : ICON.unlock}</button>${measBtn('bdD', dl, bd.cell)}</div>
      <div class="locknote">${note}</div>
      <div class="counts">${stepperHTML('bdRows', bd.nRows, rowsLbl)}${stepperHTML('bdCols', bd.nCols, colsLbl)}</div>
      <div class="row" style="margin-top:8px">${measBtn('bdL', 'Length', bd.L, 'sm')}${measBtn('bdW', 'Width', bd.W, 'sm')}${measBtn('bdT', 'Thick', bd.T, 'sm')}</div>
      ${brick ? `<div class="row" style="margin-top:8px">${measBtn('bdJ', 'Mortar', bd.joint || 0, 'sm')}<p class="note" style="margin:0">${bd.joint > 0 ? 'Thin lines of mortar wood between bricks and rows' : 'No mortar: bricks butt right up to each other'}</p></div>` : ''}
      ${bd.pattern === 'zigzag' ? `<div class="counts">${stepperHTML('bdAmp', bd.amp, 'zigzag height')}<p class="note" style="margin:0;align-self:center">Strips it steps over before turning back</p></div>` : ''}
      <p class="note">${BD.blocks(bd)} ${brick ? 'pieces of wood' : 'blocks'}. Tap a size to type it; it snaps to whole ${brick ? 'bricks and rows' : 'blocks'}.</p>`;
  }
  function stepperHTML(id, n, label) { return `<div class="stepper" id="${id}"><button data-d="-1" aria-label="Fewer">−</button><div class="sv"><b>${n}</b><span>${label}</span></div><button data-d="1" aria-label="More">+</button></div>`; }
  function woodsHTML(end, edge, brick, chaos, shifted) {
    const L = list(), showW = edge ? !bd.same : end && !bd.lock && !brick && !chaos;
    const rows = L.map((x, i) => { const w = woodById(x.wood) || { name: '?', color: '#555' }; return `<div class="strow" data-i="${i}"><span class="hdl" aria-label="Drag to reorder">${ICON.grip}</span>
      <button class="who" data-sw="${i}">${swatch(w, 30)}<div class="grow"><div class="t">${i + 1}. ${esc(w.name)}</div>${showW ? '' : `<div class="s">${brick ? 'brick' : chaos ? 'in the mix' : fracHTML(x.w) + ' wide'}</div>`}</div></button>
      ${showW ? `<button class="meas inline" data-sww="${i}"><span class="mv">${fracHTML(x.w)}</span></button>` : ''}
      <button class="icon" data-rm="${i}" aria-label="Remove">${ICON.trash}</button></div>`; }).join('');
    const title = edge ? 'Strips' : brick ? 'Bricks' : chaos ? 'Woods in the mix' : 'Strips';
    const sub = edge ? 'Top to bottom, as they sit in the glue-up.' : brick ? 'The brick woods take turns along each row.' : chaos ? 'Add a wood twice to use more of it.' : 'This set repeats across the board.';
    const few = shifted && new Set(bd.strips.map(x => x.wood)).size < 3 && bd.strips.length < 4;
    return `<div class="tray-h"><span>${title}</span><button class="btn small tonal" id="bdAdd">+ Add</button></div><p class="note" style="margin:-8px 2px 12px">${sub}</p>
      ${edge ? `<button class="swrow" id="bdSame" style="padding-top:0"><div class="grow"><div class="t">Same width for every strip</div></div><span class="switch ${bd.same ? 'on' : ''}"><i></i></span></button>${bd.same ? `<div style="margin:4px 0 12px">${measBtn('bdSW', 'Strip width', L[0].w)}</div>` : ''}` : ''}
      <div class="card flush" id="bdList">${rows}</div>
      ${brick ? `<label class="f">Mortar</label><button class="card listrow" id="bdMortar" style="border-radius:16px">${swatch(woodById(bd.mortar) || { color: '#555' }, 30)}<div class="grow"><div class="t">${esc(woodName(bd.mortar))}</div><div class="s">${bd.joint > 0 ? `${fracHTML(bd.joint)} lines between bricks and rows` : 'Off: set a mortar width above'}</div></div><span class="chip">Change</span></button>` : ''}
      <div class="tools-row">${chaos ? '<button class="btn small" id="bdShuffle">Shuffle</button>' : brick ? '' : '<button class="btn small" id="bdMirror">Mirror</button><button class="btn small" id="bdRepeat">Repeat</button>'}</div>
      ${few ? '<p class="note" style="color:var(--accent)">With only two strips in the repeat this comes out looking like a checkerboard. Add a third wood, or use bands (like 3 walnut + 3 maple strips), to see the pattern.</p>' : ''}
      ${end && !bd.lock && !brick && !chaos ? '<p class="note">Unlocked, so each strip can have its own width.</p>' : ''}`;
  }
  function bind(end, edge, brick, chaos) {
    $('#bdPat', el).onclick = () => patternSheet(bd, nb => { replace(nb); commit(); });
    const snapInfo = which => v => { const t = BD.snap(clone(bd), which, v); return brick ? `${which === 'L' ? t.nCols + ' bricks a row' : t.nRows + ' rows'} · ${fracHTML(t[which])}` : `${which === 'L' ? t.nRows + ' rows' : t.nCols + ' across'} · comes out ${fracHTML(t[which])}`; };
    $('#bdL', el)?.addEventListener('click', () => measure({ title: 'Board length', value: bd.L, min: 1, max: 60, quick: [12, 14, 16, 18, 20, 24], info: end ? snapInfo('L') : null, onSet: v => { BD.snap(bd, 'L', v); commit(); } }));
    $('#bdW', el)?.addEventListener('click', () => measure({ title: 'Board width', value: bd.W, min: 1, max: 40, quick: [8, 10, 11, 12, 14, 16], info: snapInfo('W'), onSet: v => { BD.snap(bd, 'W', v); commit(); } }));
    $('#bdT', el)?.addEventListener('click', () => measure({ title: 'Thickness', value: bd.T, min: .25, max: 4, quick: [.75, 1, 1.25, 1.5, 1.75, 2], onSet: v => { bd.T = v; commit(); } }));
    $('#bdBW', el)?.addEventListener('click', () => measure({ title: brick ? 'Brick length' : 'Block width', value: BD.blockW(bd) ?? bd.strips[0].w, min: .125, max: 8, quick: brick ? [1.5, 2, 2.5, 3, 4] : [.75, 1, 1.25, 1.5, 1.75, 2],
      info: v => bd.lock ? `Depth follows: ${fracHTML(v / bd.ratio)}` : '', onSet: v => { BD.setSize(bd, 'w', v); commit(); } }));
    $('#bdD', el)?.addEventListener('click', () => measure({ title: brick ? 'Brick height' : 'Row depth', value: bd.cell, min: .125, max: 6, quick: brick ? [.75, 1, 1.25, 1.5] : [.75, 1, 1.25, 1.5, 1.75, 2],
      info: v => bd.lock ? `Width follows: ${fracHTML(v * bd.ratio)}` : '', onSet: v => { BD.setSize(bd, 'd', v); commit(); } }));
    $('#bdLock', el)?.addEventListener('click', () => { BD.setLock(bd, !bd.lock); commit(); haptic(10); toast(bd.lock ? (brick ? 'Brick shape locked' : `Locked square: ${BD.frac(bd.cell)} blocks`) : 'Unlocked'); });
    $('#bdJ', el)?.addEventListener('click', () => measure({ title: 'Mortar lines', value: bd.joint || 0, min: 0, max: 1, zero: true, quick: [0, .125, .1875, .25, .375, .5], info: v => v ? '' : 'No mortar', onSet: v => { const L = bd.L, W = bd.W; bd.joint = v; BD.fix(bd); BD.snap(bd, 'L', L); BD.snap(bd, 'W', W); commit(); } }));
    $$('.stepper', el).forEach(s => $$('[data-d]', s).forEach(b => b.onclick = () => {
      const d = +b.dataset.d;
      if (s.id === 'bdRows') { bd.nRows = Math.max(1, bd.nRows + d); }
      else if (s.id === 'bdCols') { bd.nCols = Math.max(1, bd.nCols + d); }
      else if (s.id === 'bdAmp') { bd.amp = Math.max(1, Math.min(12, bd.amp + d)); }
      haptic(5); commit();
    }));
    $('#bdShuffle', el)?.addEventListener('click', () => { bd.seed = (Math.random() * 1e9) | 0; commit(); });
    $('#bdMirror', el)?.addEventListener('click', () => { if (BD.isMirror(bd)) return toast('Already mirrored'); BD.mirror(bd); commit(); toast('Mirrored', { action: 'Undo', onAction: () => { const L = list(); L.splice(Math.ceil(L.length / 2)); commit(); } }); });
    $('#bdRepeat', el)?.addEventListener('click', () => { if (list().length > 30) return toast('That is plenty of strips'); const n = list().length; BD.repeat(bd); commit(); toast('Repeated', { action: 'Undo', onAction: () => { list().splice(n); commit(); } }); });
    $('#bdSame', el)?.addEventListener('click', () => { bd.same = !bd.same; commit(); });
    $('#bdSW', el)?.addEventListener('click', () => measure({ title: 'Strip width', value: bd.edge[0].w, min: 1 / 16, max: 12, quick: [.25, .5, .75, 1, 1.25, 1.5, 2], onSet: v => { bd.edge.forEach(s => s.w = v); commit(); } }));
    $$('[data-sww]', el).forEach(b => b.onclick = () => { const i = +b.dataset.sww, L = list(); measure({ title: `Strip ${i + 1} width`, value: L[i].w, min: 1 / 16, max: 12, quick: [.125, .25, .5, .75, 1, 1.25, 1.5, 2], onSet: v => { L[i].w = v; commit(); } }); });
    $$('[data-sw]', el).forEach(b => b.onclick = () => { const i = +b.dataset.sw; pickOneWood(list()[i].wood, id => { list()[i].wood = id; commit(); }, `Strip ${i + 1}`); });
    $$('[data-rm]', el).forEach(b => b.onclick = () => {
      const L = list(), i = +b.dataset.rm; if (L.length < 2) return toast('Keep at least one');
      const [gone] = L.splice(i, 1); commit();
      toast(`Removed ${woodName(gone.wood)}`, { action: 'Undo', onAction: () => { list().splice(i, 0, gone); commit(); } });
    });
    $('#bdAdd', el)?.addEventListener('click', () => pickOneWood(null, id => { const L = list(); L.push({ wood: id, w: L.length ? L[L.length - 1].w : 1.5 }); commit(); }, edge ? 'Add a strip' : brick ? 'Add a brick wood' : 'Add a wood'));
    $('#bdMortar', el)?.addEventListener('click', () => pickOneWood(bd.mortar, id => { bd.mortar = id; if (!(bd.joint > 0)) bd.joint = .25; commit(); }, 'Mortar wood'));
    const box = $('#bdList', el); if (box) dragList(box, (from, to) => { const L = list(); const [x] = L.splice(from, 1); L.splice(to, 0, x); commit(); });
    $$('[data-ft]', el).forEach(b => b.onclick = () => { bd[b.dataset.ft] = !bd[b.dataset.ft]; haptic(6); commit(); });
    $$('[data-pf]', el).forEach(b => b.onclick = () => { bd.profile = b.dataset.pf; commit(); });
    // two-step
    $$('[data-key]', el).forEach(b => b.onclick = () => pickOneWood(bd.keys[b.dataset.key], id => { bd.keys[b.dataset.key] = id; commit(); }, `Wood for ${b.dataset.key}`));
    $('#bdKeyAdd', el)?.addEventListener('click', () => { const used = Object.keys(bd.keys); const k = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find(c => !used.includes(c) && !Object.keys(bd.panels).includes(c)) || 'X'; pickOneWood(null, id => { bd.keys[k] = id; commit(); }, `Wood for ${k}`); });
    $$('[data-pan]', el).forEach(inp => inp.onchange = () => { bd.panels[inp.dataset.pan] = inp.value.trim(); bd.preset = null; commit(); });
    $$('[data-pdel]', el).forEach(b => b.onclick = () => { delete bd.panels[b.dataset.pdel]; commit(); });
    $('#bdPanelAdd', el)?.addEventListener('click', () => { const k = 'ABCDEFGH'.split('').find(c => !bd.panels[c]); if (!k) return; const first = Object.keys(bd.keys)[0] || 'W'; bd.panels[k] = `${+(BD.multiInfo(bd).W || 12).toFixed(3)}${first}`; commit(); });
    $('#bdRows', el)?.addEventListener('change', e => { bd.rows = e.target.value.trim(); bd.preset = null; commit(); });
  }
  draw();
}
function multiEditor(bd) {
  const mi = BD.multiInfo(bd);
  const keyRow = Object.entries(bd.keys).map(([k, id]) => { const w = woodById(id) || { name: '?', color: '#555' }; return `<button class="keychip" data-key="${k}"><b>${k}</b><i style="background:${w.color}"></i>${esc(w.name)}</button>`; }).join('');
  const panelStrip = k => { const P = mi.panels[k] || [], W = mi.widths[k] || 1; return `<div class="strip" style="height:8px;margin:6px 0 0 30px">${P.map(x => `<i style="flex:${x.w / W};background:${(woodById(bd.keys[x.key]) || { color: '#555' }).color}"></i>`).join('')}</div>`; };
  return `
    <p class="note" style="margin-top:0">Step 1: glue strips into panels. Step 2: slice the panels, turn the slices end grain up and lay them in order. Letters stand for woods, <b>^</b> flips a slice end for end, and <b>(…)x4</b> repeats.</p>
    <label class="f">Woods</label><div class="keys">${keyRow}<button class="keychip" id="bdKeyAdd">+ Wood</button></div>
    <label class="f">Panels <span>(strip width + wood letter, left to right)</span></label>
    ${Object.entries(bd.panels).map(([k, v]) => `<div style="margin-bottom:10px"><div class="row" style="align-items:center"><div style="flex:0 0 22px;font:600 18px var(--serif);color:var(--accent)">${k}</div><input class="recipe" style="flex:4" data-pan="${k}" value="${esc(v)}" autocomplete="off" autocapitalize="characters"><div style="flex:0 0 auto" class="small muted">${fracHTML(mi.widths[k] || 0)}</div>${Object.keys(bd.panels).length > 1 ? `<button class="icon" data-pdel="${k}" aria-label="Remove panel" style="flex:none">${ICON.trash}</button>` : ''}</div>${panelStrip(k)}</div>`).join('')}
    <button class="btn small tonal" id="bdPanelAdd">+ Panel</button>
    <label class="f">Slices, in order <span>(depth + panel letter)</span></label>
    <textarea id="bdRows" class="recipe" style="min-height:76px" autocapitalize="characters">${esc(bd.rows)}</textarea>
    <p class="note">Comes out about ${fracHTML(mi.L)} × ${fracHTML(mi.W)} from ${mi.rows.length} slices.</p>
    ${mi.errs.length ? `<div class="errbox">${mi.errs.map(esc).join('<br>')}</div>` : ''}`;
}
function importBoardSheet(done) {
  openSheet(`<h2>Import a pattern</h2><p class="note" style="margin-top:-8px">Paste a cuttingboarddesigner.com link (from their Share button). Its letters become your woods, and you can change them after.</p>
    <textarea id="impL" placeholder="https://www.cuttingboarddesigner.com/designer/hash/…" style="min-height:90px;margin-top:10px"></textarea>
    <div class="row" style="margin-top:12px"><button class="btn" id="impP">Paste</button><button class="btn primary" id="impOk">Import</button></div>`, { over: true });
  $('#impP').onclick = async () => { let t = ''; try { t = bridge && bridge.readClipboard ? bridge.readClipboard() : await navigator.clipboard.readText(); } catch (e) {} if (t) $('#impL').value = t; };
  $('#impOk').onclick = () => {
    try { const b = BD.importLink($('#impL').value.trim(), S.shop); closeAllSheets(); done(b); toast(`Imported "${b.name}"`); }
    catch (e) { toast("Couldn't read that link: " + e.message); }
  };
}
function boardCutText(p) {
  const bd = p.board, c = BD.cutList(bd, { nameOf: woodName, finish: p.finish }), done = BD.doneIds(bd, c.steps), L = [];
  L.push(`Cut list: ${pieceTitle(p)} — ${boardTitle(bd)}, ${dimsText(bd)}`);
  L.push(''); c.steps.forEach((s, i) => L.push(`${done.includes(s.id) ? '[x]' : '[ ]'} ${i + 1}. ${s.text}`));
  if (c.strips) { L.push(''); L.push('Strips, in glue-up order:'); c.strips.forEach(s => L.push(`  ${s.i}. ${woodName(s.wood)} — ${s.cut}`)); }
  if (c.layer) { L.push(''); L.push(`Mortar layer: ${woodName(c.layer.wood)} — ${c.layer.cut}`); }
  if (c.blocks) { L.push(''); Object.entries(c.blocks).forEach(([w, n]) => L.push(`  ${woodName(w)}: ${n} blocks (cut ${Math.ceil(n * 1.1)})`)); }
  L.push(''); L.push('Wood per species (milled, then rough with 30% for milling):'); c.woods.forEach(e => L.push(`  ${woodName(e.wood)}: ${e.pieces} pieces, ${e.bf.toFixed(2)} bd ft milled, about ${(e.bf * ROUGH).toFixed(1)} rough`));
  return L.join('\n');
}
function boardCutSheet(p) {
  const bd = p.board, saved = S.pieces.includes(p);
  const draw = () => {
    const c = BD.cutList(bd, { nameOf: woodName, finish: p.finish });
    bd.done = BD.doneIds(bd, c.steps);
    const ids = c.steps.map(s => s.id), done = bd.done.filter(x => ids.includes(x)), n = done.length;
    openSheet(`<h2>Cut list</h2>
      <p class="note" style="margin:-8px 0 14px">${esc(boardTitle(bd))} · ${esc(dimsText(bd))}${bd.style !== 'edge' ? ` · ${BD.blocks(bd)} pieces` : ''}</p>
      <div class="walk"><div class="grow" id="wsq"></div><b>${n} of ${c.steps.length} done</b></div>
      <div class="card flush">${c.steps.map((s, i) => `<button class="listrow step ${done.includes(s.id) ? 'done' : ''}" data-step="${i}"><span class="tick">${done.includes(s.id) ? '✓' : i + 1}</span><div class="grow">${esc(s.text)}</div></button>`).join('')}</div>
      ${c.strips ? `<div class="sec">Strips, in glue-up order</div><div class="card flush">${c.strips.map(s => `<div class="listrow">${swatch(woodById(s.wood) || { color: '#555' }, 30)}<div class="grow"><div class="t">${s.i}. ${esc(woodName(s.wood))}</div><div class="s" style="white-space:normal">${esc(s.cut)}</div></div></div>`).join('')}</div>` : ''}
      ${c.layer ? `<div class="sec">Mortar layer</div><div class="card flush"><div class="listrow">${swatch(woodById(c.layer.wood) || { color: '#555' }, 30)}<div class="grow"><div class="t">${esc(woodName(c.layer.wood))}</div><div class="s" style="white-space:normal">${esc(c.layer.cut)}</div></div></div></div>` : ''}
      ${c.blocks ? `<div class="sec">Blocks</div><div class="card flush">${Object.entries(c.blocks).map(([w, k]) => `<div class="listrow">${woodRow(woodById(w) || { name: w, color: '#555' }, `<div class="t">${k} <span class="s">(cut ${Math.ceil(k * 1.1)})</span></div>`)}</div>`).join('')}</div>` : ''}
      ${stockBlock(p)}
      <p class="note">Allowances: 1/16" for planing strips, 1/8" for flattening, 1/8" kerf per cut, and 2" of panel for squaring the ends.${saved ? '' : ' Save the piece to keep your checkmarks.'}</p>
      <div class="row" style="margin-top:12px"><button class="btn" id="cc">Copy</button><button class="btn primary" id="cs">Share</button></div>`);
    $('#wsq').innerHTML = `<div class="prog"><i style="width:${Math.round(100 * n / c.steps.length)}%"></i></div>`;
    $$('[data-step]').forEach(b => b.onclick = () => {
      const id = c.steps[+b.dataset.step].id;
      bd.done = bd.done.includes(id) ? bd.done.filter(x => x !== id) : [...bd.done, id];
      if (!bd.done.includes(id)) haptic(4); else haptic(12);
      if (saved) save(); const top = $('#sheetCard').scrollTop; draw(); $('#sheetCard').scrollTop = top;
      if (bd.done.length === c.steps.length && c.steps.every(s => bd.done.includes(s.id))) toast('Every step done. Nice work.');
    });
    $('#cc').onclick = () => copyText(boardCutText(p)); $('#cs').onclick = () => shareText(boardCutText(p), 'Cut list');
    bindStock(p, () => { const top = $('#sheetCard').scrollTop; draw(); $('#sheetCard').scrollTop = top; });
  };
  draw();
}
const blankPiece = (type, extra = {}) => ({
  id: uid(), no: nextNo(), type: type || S.types[0]?.id, templates: {}, woods: [], finish: S.settings.defaultFinish,
  size: '', price: (S.types.find(t => t.id === (type || S.types[0]?.id)) || {}).price || '', cost: '', status: 'building', date: today(), photos: [], buildPhotos: [], notes: '', special: '', ...extra
});

VIEWS.editPiece = ({ id }, frame) => {
  const existing = id ? S.pieces.find(x => x.id === id) : null;
  const p = frame.draft ||= existing ? structuredClone(existing) : blankPiece();
  p.buildPhotos ??= [];
  frame.guard = () => { confirmSheet('Leave without saving?', 'Leave', () => { frame.guard = null; back(); }, 'Your changes to this piece will be lost.'); return false; };
  setTop(existing ? `Edit No. ${pad(p.no)}` : 'New piece', `<button class="btn small primary" id="saveP">Save</button>`, true);
  const v = $('#view'), type = typeById(p.type);
  if (type.board) { p.board = p.board ? BD.upgrade(p.board, p.woods.length ? p.woods : S.shop) : newBoard(); p.woods = BD.woods(p.board); }
  if (type.bowl) { if (!p.bowl) p.bowl = B.defaults(contrastPair(S.shop)); p.woods = bowlWoods(p.bowl); }
  const wc = woodCost({ ...p, cost: '' }), tplType = !type.board && !type.bowl;
  v.innerHTML = `
    <div class="filters" style="margin-top:2px">${S.types.map(t => `<button data-t="${t.id}" class="${p.type === t.id ? 'on' : ''}">${esc(t.name)}</button>`).join('')}<button data-t="+">${ICON.plus.replace('<svg', '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"')} New type</button></div>
    <div class="pvdock" id="pvw"></div>
    ${type.slots.length ? `<div class="tray"><div class="tray-h">Design</div><div id="slots"></div>${tplType ? `<div id="angw"></div>` : ''}</div>` : ''}
    ${type.board ? '<div id="boardEd"></div>' : ''}
    ${type.bowl ? '<div id="bowlEd"></div>' : ''}
    ${tplType ? '<div class="tray"><div class="tray-h">Woods</div><div id="woods"></div></div>' : ''}
    <div class="tray"><div class="tray-h">About this one</div>
      <label class="f">What's special about it? <span>Goes in the story</span></label>
      <textarea id="special" style="min-height:70px" placeholder="The cherry came from my grandpa's tree">${esc(p.special)}</textarea>
      <div id="comboRow"></div>
      <label class="f">Finished photos <span>Tap one to make it the main photo or move it</span></label><div class="photos" id="photos"></div></div>
    <div class="tray"><div class="tray-h">Details</div>
      <div class="row"><div><label class="f" style="margin-top:0">Number</label><input id="no" inputmode="numeric" value="${p.no}"></div><div><label class="f" style="margin-top:0">Started</label><input id="date" type="date" value="${esc(p.date)}"></div></div>
      <label class="f">Finish</label><select id="finish">${S.finishes.map(f => `<option ${f.name === p.finish ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select>
      ${type.board || type.bowl ? '' : `<label class="f">Size</label><input id="size" value="${esc(p.size)}" placeholder='15 1/2"'>`}
      <div class="row"><div><label class="f">Price</label><input id="price" inputmode="decimal" value="${esc(p.price)}" placeholder="$"></div><div><label class="f">Wood cost</label><input id="cost" inputmode="decimal" value="${esc(p.cost ?? '')}" placeholder="${wc ? '≈ ' + fmt$(wc.v) : '$'}"></div></div>
      ${wc ? `<p class="note">Estimated from the cut list at your prices. Leave it blank to use the estimate.</p>` : ''}
      <label class="f">Where it's at</label>
      <div class="seg" id="status">${[['building', 'Building'], ['available', 'Finished'], ['sold', 'Sold']].map(([k, l]) => `<button data-s="${k}" class="${p.status === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <label class="f">Private notes <span>Only you see these</span></label><textarea id="notes" style="min-height:80px">${esc(p.notes)}</textarea></div>
    ${existing ? `<button class="btn wide danger" id="delP" style="margin-top:20px">${ICON.trash} Delete this piece</button>` : ''}<div style="height:30px"></div>`;
  const readFields = () => {
    p.no = parseInt($('#no').value) || p.no; p.date = $('#date').value; p.finish = $('#finish').value;
    p.size = $('#size')?.value.trim() || ''; p.price = $('#price').value.trim(); p.cost = $('#cost').value.trim(); p.notes = $('#notes').value; p.special = $('#special').value;
  };
  $$('[data-t]', v).forEach(b => b.onclick = () => { readFields(); if (b.dataset.t === '+') return go('editType', {}); p.type = b.dataset.t; if (typeById(p.type).bowl && !p.bowl) { p.bowl = B.defaults(contrastPair(S.shop)); p.woods = bowlWoods(p.bowl); } if (typeById(p.type).board && !p.board) { p.board = newBoard(); p.woods = BD.woods(p.board); } render(); });
  let comboRedraw = () => {};
  // The preview sits at the top and follows every change below it
  const drawPreview = () => {
    try { comboRedraw(); } catch (e) {}
    const art = pieceArt(p, viewMode);
    const tag = type.board ? dimsHTML(p.board) : type.bowl ? `${fracHTML(p.bowl.D)} × ${fracHTML(p.bowl.H)}` : stripW(p) && p.woods.length ? `${fracHTML(stripW(p).reduce((s, x) => s + x, 0))} blank` : '';
    $('#pvw').innerHTML = art ? `<div class="preview bar" id="pvbox"><div class="pvart">${art}</div><div class="pvbar"><span class="pvtag">${tag}</span><span class="tools">${type.slots.length ? `<button class="mini" id="pvMode">${viewMode === 'templates' ? 'Finished' : 'Templates'}</button>` : ''}<button class="mini" id="b3d">${ICON.cube}3D</button>${type.board ? `<button class="mini" id="bdcut">${ICON.list}Cut list</button>` : type.bowl && p.bowl.kind === 'seg' ? `<button class="mini" id="bcut">${ICON.list}Cut list</button>` : ''}</span></div></div>`
      : `<div class="preview" style="min-height:96px"><span class="muted small">${type.slots.length ? `Pick the ${joinList(type.slots.map(s => s.name.toLowerCase()))} and the woods to see it here` : 'Pick the woods to see it here'}</span></div>`;
    $('#pvMode', v)?.addEventListener('click', () => { viewMode = viewMode === 'templates' ? 'finished' : 'templates'; drawPreview(); });
    $('#b3d', v)?.addEventListener('click', () => open3D(p));
    $('#bcut', v)?.addEventListener('click', () => cutListSheet(p));
    $('#bdcut', v)?.addEventListener('click', () => boardCutSheet(p));
  };
  if ($('#slots')) {
    $('#slots').innerHTML = type.slots.map((s, si) => {
      const tpls = allTemplates().filter(t => t.group === s.group), was = tplById(p.templates[s.name]);
      if (isOldTpl(was)) tpls.push(was);   // logged with an older shape: it stays picked until you choose another
      return `<label class="f" style="${si ? '' : 'margin-top:0'}">${esc(s.name)}</label><div class="filters" data-slot="${si}">${tpls.map(t => `<button class="tpl ${p.templates[s.name] === t.id ? 'sel' : ''}" data-tp="${t.id}">
          <div class="pv" style="height:70px">${tplArt(t, p.woods, p.widths, true, colsValid(p) ? p.cols : null)}</div><div class="code">${esc(t.code)}</div><div class="tn">${esc(t.name)}${isOldTpl(t) ? ' (old)' : ''}</div></button>`).join('') || '<span class="muted small">Nothing in this section yet. Add templates in the Catalog.</span>'}</div>${s.group === 'kitchen-head' ? `<p class="note svnote" data-sv="${si}" hidden></p>` : ''}`;
    }).join('');
    // Once the head is picked, say which side view goes on the edge of the blank
    const svNotes = () => $$('[data-sv]', v).forEach(n => { const sv = sideViewOf(tplById(p.templates[type.slots[+n.dataset.sv].name])); n.hidden = !sv; n.innerHTML = sv ? `Side view <b>${esc(sv.code)}</b>, ${esc(sv.name.toLowerCase())}` : ''; });
    svNotes();
    $$('[data-slot]', v).forEach(row => {
      const s = type.slots[+row.dataset.slot];
      $$('[data-tp]', row).forEach(b => b.onclick = () => {
        p.templates[s.name] = p.templates[s.name] === b.dataset.tp ? undefined : b.dataset.tp;
        $$('[data-tp]', row).forEach(x => x.classList.toggle('sel', x.dataset.tp === p.templates[s.name])); drawPreview(); svNotes();
      });
    });
    if ($('#angw')) { $('#angw').innerHTML = angleRow(p); bindAngle($('#angw'), p, drawPreview); }
  }
  if (type.board) boardEditor($('#boardEd'), p, () => { p.woods = BD.woods(p.board); drawPreview(); });
  if (type.bowl) bowlEditor($('#bowlEd'), p, () => { p.woods = bowlWoods(p.bowl); drawPreview(); });
  drawPreview();
  if (tplType) { p.widths ||= []; woodPicker($('#woods'), p.woods, () => { drawPreview(); $$('#slots .tpl').forEach(b => { $('.pv', b).innerHTML = tplArt(tplById(b.dataset.tp), p.woods, p.widths, true, colsValid(p) ? p.cols : null); }); }, p.widths, () => pieceArt(p)); }
  const drawPhotos = () => {
    $('#photos').innerHTML = p.photos.map((ph, i) => `<div class="ph"><img data-photo="${ph}" data-arr="${i}" alt="">${i === 0 && p.photos.length > 1 ? '<span class="mainb">Main</span>' : ''}<button data-rmp="${i}" aria-label="Remove photo">×</button></div>`).join('') + `<button class="add" id="addPh" aria-label="Add photos">+</button>`;
    fillPhotos($('#photos'));
    $$('[data-rmp]', v).forEach(b => b.onclick = () => { p.photos.splice(+b.dataset.rmp, 1); drawPhotos(); });
    $$('#photos [data-arr]').forEach(im => im.onclick = () => photoArrange(p.photos, +im.dataset.arr, { onChange: drawPhotos }));
    $('#addPh').onclick = async () => { await addPhotos(p.photos); drawPhotos(); };
  };
  drawPhotos();
  const drawCombo = () => {
    const st = comboState(p), el = $('#comboRow'); if (!el) return;
    if (st === 'none') { el.innerHTML = ''; return; }
    if (st === 'repeat') {
      const prev = S.pieces.filter(q => q.id !== p.id && q.no < p.no && comboKey(q.woods) === comboKey(p.woods)), n = prev.length + 1;
      el.innerHTML = `<p class="note" style="margin:12px 0 0">You've used this mix of woods before (${prev.slice(-3).map(q => `No. ${pad(q.no)}`).join(', ')}), so the story says it's the ${ordinal(n)}.</p>`; return;
    }
    if (st === 'ask' || st === 'no' || (st === 'first' && !historyKnown())) {
      const first = p.firstCombo === true, no = p.firstCombo === false;
      el.innerHTML = `<label class="f">First time you've made this mix of woods? <span>Bench hasn't seen it before. Answer once and it remembers.</span></label>
        <div class="seg" id="cmbSeg"><button data-c="1" class="${first ? 'on' : ''}">Yes, a first</button><button data-c="0" class="${no ? 'on' : ''}">No, made it before</button></div>`;
      $$('#cmbSeg button', el).forEach(b => b.onclick = () => { p.firstCombo = b.dataset.c === '1'; drawCombo(); });
      return;
    }
    el.innerHTML = `<p class="note" style="margin:12px 0 0">A new mix of woods for the shop. The story says so.</p>`;
  };
  drawCombo(); comboRedraw = drawCombo;
  $$('[data-s]', v).forEach(b => b.onclick = () => { p.status = b.dataset.s; $$('[data-s]', v).forEach(x => x.classList.toggle('on', x === b)); });
  fab(() => $('#saveP').click(), 'Save', true, ICON.check, true);
  $('#saveP').onclick = () => {
    readFields();
    if (type.bowl) p.woods = bowlWoods(p.bowl);
    if (type.board) { BD.fix(p.board); p.woods = BD.woods(p.board); }
    Object.keys(p.templates).forEach(k => p.templates[k] || delete p.templates[k]);
    if (S.pieces.some(x => x.no === p.no && x.id !== p.id)) return toast(`No. ${pad(p.no)} is already taken. Pick another number.`);
    const i = S.pieces.findIndex(x => x.id === p.id), was = i >= 0 ? S.pieces[i].status : 'building';
    if (p.status !== 'building' && !p.doneDate) p.doneDate = today();
    if (p.status === 'sold' && !p.soldDate) p.soldDate = today();
    if (p.status === 'sold' && was !== 'sold' && !p.storyEdited) { planCache = new Map(); p.story = genStory(p); p.storyLocked = true; }
    if (p.status !== 'sold') p.storyLocked = false;
    if (i >= 0) { S.pieces[i].photos.filter(ph => !p.photos.includes(ph)).forEach(photoDel); S.pieces[i] = p; } else S.pieces.push(p);
    save(); autoPublish(10000); frame.guard = null; stack.pop();
    if (i < 0) { stack.push({ view: 'piece', params: { id: p.id } }); toast(`Logged No. ${pad(p.no)}`); }
    render(true); scrollTo(0, 0);
    if (p.status === 'available' && was === 'building' && !p.printed) askPrint(p);
    if (p.status !== 'building' && was === 'building') { const m = bladeNote(p); if (m) toast(i < 0 ? `Logged No. ${pad(p.no)}. ${m}` : m); }
  };
  $('#delP', v)?.addEventListener('click', () => confirmSheet(`Delete No. ${pad(p.no)}?`, 'Delete', () => {
    const at = S.pieces.findIndex(x => x.id === p.id), gone = S.pieces[at];
    S.pieces.splice(at, 1); save();
    frame.guard = null; stack = [{ view: 'pieces', params: {} }]; render(true);
    toast(`Deleted No. ${pad(gone.no)}`, { action: 'Undo',
      onAction: () => { S.pieces.splice(Math.min(at, S.pieces.length), 0, gone); save(); render(); toast(`No. ${pad(gone.no)} is back`); },
      onTimeout: () => { if (!S.pieces.includes(gone)) [...(gone.photos || []), ...(gone.buildPhotos || []).map(b => b.id)].forEach(photoDel); } });
  }));
};

/* ---------- Long press menus ---------- */
// Hold a tile or tab to get everything you can do with it. Normal taps still open it as before.
function longPress(root, sel, fn) {
  if (!root) return;
  let timer = null, sx = 0, sy = 0, fired = false;
  const cancel = () => clearTimeout(timer);
  root.addEventListener('pointerdown', e => { const el = e.target.closest(sel); fired = false; if (!el || !root.contains(el)) return; sx = e.clientX; sy = e.clientY; cancel(); timer = setTimeout(() => { fired = true; haptic(14); fn(el); setTimeout(() => fired = false, 700); }, 480); });
  root.addEventListener('pointermove', e => { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 9) cancel(); });
  ['pointerup', 'pointercancel'].forEach(ev => root.addEventListener(ev, cancel));
  root.addEventListener('click', e => { if (fired) { e.stopPropagation(); e.preventDefault(); fired = false; } }, true);
  root.addEventListener('contextmenu', e => { const el = e.target.closest(sel); if (!el) return; e.preventDefault(); if (!fired) { fired = true; cancel(); haptic(14); fn(el); } });
}
function actionSheet(title, items) {
  items = items.filter(Boolean).filter((it, i, a) => it !== '-' || (i > 0 && a[i - 1] !== '-' && i < a.length - 1));
  const groups = [[]]; items.forEach((it, i) => it === '-' ? groups.push([]) : groups[groups.length - 1].push([it, i]));
  openSheet(`<h2>${esc(title)}</h2>${groups.filter(g => g.length).map(g => `<div class="card flush sheet-group">${g.map(([it, i]) => `<button class="listrow" data-ai="${i}">${it[3] ? `<span class="ai-ic">${it[3]}</span>` : ''}<div class="grow"><div class="t" ${it[2] ? 'style="color:var(--danger)"' : ''}>${esc(it[0])}</div></div></button>`).join('')}</div>`).join('')}`);
  $$('#sheetCard [data-ai]').forEach(b => b.onclick = () => { const it = items[+b.dataset.ai]; closeSheet(); setTimeout(it[1], 30); });
}
function askText(title, value, onDone, label = 'Name') {
  openSheet(`<h2>${esc(title)}</h2><label class="f">${esc(label)}</label><input id="atx" value="${esc(value || '')}" autocomplete="off"><button class="btn primary wide" id="atok" style="margin-top:16px">Save</button>`);
  const ok = () => { const v = $('#atx').value.trim(); if (!v) return; closeSheet(); onDone(v); };
  $('#atok').onclick = ok; $('#atx').onkeydown = e => { if (e.key === 'Enter') ok(); };
}
function deletePieceNow(p, inside = false) {
  confirmSheet(`Delete No. ${pad(p.no)}?`, 'Delete', () => {
    const at = S.pieces.findIndex(x => x.id === p.id), gone = S.pieces[at]; if (!gone) return;
    S.pieces.splice(at, 1); save(); if (inside) stack = [{ view: tab, params: {} }]; render(true);
    toast(`Deleted No. ${pad(gone.no)}`, { action: 'Undo',
      onAction: () => { S.pieces.splice(Math.min(at, S.pieces.length), 0, gone); save(); render(); toast(`No. ${pad(gone.no)} is back`); },
      onTimeout: () => { if (!S.pieces.includes(gone)) [...(gone.photos || []), ...(gone.buildPhotos || []).map(b => b.id)].forEach(photoDel); } });
  });
}
// A short note to send the buyer after a sale: thanks, the story link, and the one care line that matters most
async function thanksSheet(p) {
  const st = S.settings, noun = nounOf(p), care = (careOf(p) || '').split('. ')[0].replace(/\.$/, '');
  let link = ''; try { if (st.pageUrl) [link] = await readyLinks([p]); } catch (e) {}
  const name = (p.soldTo || '').trim().split(/\s+/)[0];
  const text = [`${name ? `Hi ${name}, t` : 'T'}hank you for buying ${typeName(p)} No. ${pad(p.no)}! It is the only one like it.`,
    link ? `Here is its story, the woods in it and how to care for it:\n${link}` : '',
    care ? `Quick care tip: ${care.charAt(0).toLowerCase() + care.slice(1)}.` : '',
    `If you ever have a question about your ${noun}, just message me.${st.maker ? `\n— ${st.maker}${st.shop ? ', ' + st.shop : ''}` : ''}`].filter(Boolean).join('\n\n');
  openSheet(`<h2>Thank-you message</h2><textarea id="tyT" style="min-height:230px">${esc(text)}</textarea>
    <div class="row" style="margin-top:14px"><button class="btn" id="tyC">Copy</button><button class="btn primary" id="tyS">Send</button></div>`);
  $('#tyC').onclick = () => copyText($('#tyT').value);
  $('#tyS').onclick = () => shareText($('#tyT').value, `Thank you from ${st.shop || st.maker || 'the shop'}`);
}
function pieceMenu(p, inside = false) {
  if (!p) return;
  // The next step for where the piece is at leads; everything else sits below; Delete stands apart
  const next = { building: ['Mark as finished', () => setStatus(p, 'available'), false, ICON.check], available: ['Mark as sold', () => setStatus(p, 'sold'), false, ICON.tag], sold: ['Thank-you message for the buyer', () => thanksSheet(p), false, ICON.text] }[p.status];
  actionSheet(`${typeName(p)} No. ${pad(p.no)}`, [
    ['Take a photo', () => cameraFor(p), false, ICON.camera],
    next,
    p.status !== 'sold' && ['Listing for Marketplace', () => go('listing', { id: p.id }), false, ICON.text],
    '-',
    !inside && ['Open', () => go('piece', { id: p.id })],
    !inside && ['Edit', () => go('editPiece', { id: p.id })],
    ['Make another like it', () => duplicatePiece(p)],
    p.status !== 'building' && ['Move back to building', () => setStatus(p, 'building')],
    p.status === 'building' && ['Mark as sold', () => setStatus(p, 'sold')],
    p.status === 'sold' && ['Move back to finished', () => setStatus(p, 'available')],
    p.status === 'sold' && ['Listing for Marketplace', () => go('listing', { id: p.id })],
    ['Print a card', () => S.settings.pageUrl ? printCardsSheet(p) : pageSetupSheet(() => printCardsSheet(p))],
    S.settings.pageUrl && ['Share the story link', async () => { const [link] = await readyLinks([p]); if (link) shareText(link, pieceTitle(p)); }],
    '-',
    ['Delete', () => deletePieceNow(p, inside), true]
  ]);
}
function projectMenu(q) {
  actionSheet(projTitle(q), [['Open', () => go('project', { id: q.id })],
    ['Delete', () => confirmSheet(`Delete ${projTitle(q)}?`, 'Delete', () => { q.photos.forEach(photoDel); S.projects = S.projects.filter(x => x !== q); save(); render(); }), true]]);
}
// Look at the Catalog before a change, make the change, then say what happened with one Undo that puts all of it back
const catalogSnap = () => ({ t: clone(S.templates), h: [...S.hiddenTpls], p: { ...S.printed }, g: [...S.hiddenGroups] });
const dropSTLs = list => list.forEach(t => S.templates.some(x => x.id === t.id) || photoDel('stl:' + t.id));   // files of templates that are really gone
function catalogToast(msg, was, onUndo = render) {
  toast(msg, { action: 'Undo', onTimeout: () => dropSTLs(was.t),
    onAction: () => { const now = S.templates; S.templates = was.t; S.hiddenTpls = was.h; S.printed = was.p; S.hiddenGroups = was.g; save(); dropSTLs(now); onUndo(); } });
}
// One of your own leaves the Catalog. Pieces logged with it keep it, out of sight.
function retireOwn(t) {
  const own = S.templates.find(x => x.id === t.id); if (!own) return;
  if (usesOf(own.id).length && !BUILTIN_TEMPLATES.some(b => b.id === own.id)) own.retired = true; else S.templates = S.templates.filter(x => x !== own);
  delete S.printed[own.id];
}
// Takes a number out of the Catalog, with every version of it. A built-in one goes to the Removed list.
function dropTpl(t) {
  for (let id = t.id, i = 0; id && i < 99; i++) {
    const own = S.templates.find(x => x.id === id && !x.retired), builtin = BUILTIN_TEMPLATES.some(x => x.id === id);
    if (own) retireOwn(own);
    if (builtin) { delete S.printed[id]; if (!S.hiddenTpls.includes(id)) S.hiddenTpls.push(id); break; }
    id = own && own.replaces;
  }
}
function removeTplNow(t, after) {
  const n = usesOf(t.id).length, builtin = BUILTIN_TEMPLATES.some(x => x.id === t.id);
  confirmSheet(`Remove ${t.code} ${t.name}?`, 'Remove', () => {
    const was = catalogSnap(); dropTpl(t); save(); (after || render)(); catalogToast(`Removed ${t.code}`, was);
  }, n ? `${nPieces(n)} ${n > 1 ? 'use' : 'uses'} it; they keep their drawing.` : after && builtin ? 'You can bring it back from the bottom of the Catalog.' : 'You can undo this right after.');
}
// Newer versions step out until this one is the current one again
function backTo(id) {
  const old = tplById(id), out = []; let t = old && currentTpl(old.code);
  while (t && t.id !== id) { out.push(t); t = t.replaces && tplById(t.replaces); }
  if (t) out.forEach(retireOwn); return !!t;
}
// The version before this one takes its place again
function goBackTpl(t, after) {
  const prev = tplById(t.replaces), n = usesOf(t.id).length; if (!prev) return;
  confirmSheet(`Go back to the earlier ${t.code}?`, 'Go back', () => {
    const was = catalogSnap(); backTo(prev.id); save(); after ? after(prev.id) : render(); catalogToast(`${t.code} is the earlier version again`, was, after && (() => after(t.id)));
  }, n ? `${nPieces(n)} already ${n > 1 ? 'use' : 'uses'} the new one; they keep their drawing.` : 'No piece uses the new one yet.');
}
async function tplMenu(t) {
  if (!t) return;
  const ix = await stlLoad(), file = stlFile(t, ix);
  actionSheet(`${t.code} ${t.name}`, [
    ['Open', () => go('template', { id: t.id })],
    file && ['View in 3D', () => openTpl3D(t.id)],
    [S.printed[t.id] ? 'Mark as not printed' : 'Mark as printed', () => { if (S.printed[t.id]) delete S.printed[t.id]; else S.printed[t.id] = today(); save(); render(); }],
    file && ['Download STL', () => getSTL(t)],
    ['Rename', () => askText('Rename', t.name, v => { editTpl(t, { name: v }); render(); })],
    ['Move to another section', () => {
      openSheet(`<h2>Move ${esc(t.code)}</h2><div class="card flush">${liveGroups().map(g => `<button class="listrow" data-mg="${g.id}"><div class="grow"><div class="t">${esc(g.name)}${g.id === t.group ? ' ✓' : ''}</div></div></button>`).join('')}</div>`);
      $$('#sheetCard [data-mg]').forEach(b => b.onclick = () => { closeSheet(); editTpl(t, { group: b.dataset.mg }); catGroup = b.dataset.mg; render(); toast(`Moved to ${groupById(b.dataset.mg).name}`); });
    }],
    t.replaces && tplById(t.replaces) && ['Go back to the earlier version', () => goBackTpl(t)],
    ['Remove', () => removeTplNow(t), true]
  ]);
}
function groupMenu(g) {
  if (!g) return;
  actionSheet(g.name, [
    ['Rename', () => askText('Rename section', g.name, v => { g.name = v; save(); render(); })],
    ['Add or bring back a section', () => sectionsSheet()],
    ['Remove this section', () => removeGroupNow(g), true]
  ]);
}
function removeGroupNow(g) {
  const inG = allTemplates().filter(t => t.group === g.id);
  confirmSheet(`Remove ${g.name}?`, 'Remove', () => {
    const was = catalogSnap(); inG.forEach(dropTpl); S.hiddenGroups.push(g.id); save(); render();
    catalogToast(`Removed ${g.name}`, was, () => { catGroup = g.id; render(); });
  }, inG.length ? `Its ${inG.length} template${inG.length > 1 ? 's go' : ' goes'} with it. You can undo this right after, or bring the section back later.` : 'You can bring it back later.');
}
function sectionsSheet() {
  const hid = S.groups.filter(g => S.hiddenGroups.includes(g.id));
  openSheet(`<h2>Sections</h2><label class="f" style="margin-top:0">New section</label><input id="sgn" placeholder="e.g. Cutting boards" autocomplete="off">
    <label class="f">File prefix <span>(optional, so imports sort themselves: B for B1_name.stl)</span></label><input id="sgp" placeholder="B" maxlength="4" autocomplete="off">
    <button class="btn primary wide" id="sgok" style="margin-top:14px">Add section</button>
    ${hid.length ? `<div class="sec" style="margin-top:22px;font-size:16px">Removed sections</div><div class="card flush">${hid.map(g => `<div class="listrow"><div class="grow"><div class="t">${esc(g.name)}</div></div><button class="btn small tonal" data-bk="${g.id}">Bring back</button></div>`).join('')}</div>` : ''}`);
  $('#sgok').onclick = () => { const n = $('#sgn').value.trim(); if (!n) return toast('Name the section'); const gid = 'g-' + uid(); S.groups.push({ id: gid, name: n, prefix: $('#sgp').value.trim().toUpperCase() }); catGroup = gid; save(); closeSheet(); render(); };
  $$('#sheetCard [data-bk]').forEach(b => b.onclick = () => {
    const gid = b.dataset.bk; S.hiddenGroups = S.hiddenGroups.filter(x => x !== gid);
    S.hiddenTpls = S.hiddenTpls.filter(id => { const t = BUILTIN_TEMPLATES.find(x => x.id === id); return !(t && ((S.tplEdits[id] || {}).group || t.group) === gid); });
    catGroup = gid; save(); closeSheet(); render(); toast('Section is back');
  });
}
function woodMenu(id) {
  const w = woodById(id); if (!w) return;
  actionSheet(w.name, [['Open', () => go('editWood', { id })],
    [S.shop.includes(id) ? 'Take out of my shop' : 'Put in my shop', () => { if (S.shop.includes(id)) S.shop = S.shop.filter(x => x !== id); else S.shop.push(id); save(); render(); }]]);
}

/* ---------- Catalog ---------- */
let catGroup = null, catPrinted = 'all';
/* ---------- Gallery ---------- */
let galFilter = 'all', galMode = 'photos';
const projTitle = q => q.title || 'Untitled';
VIEWS.gallery = () => {
  setTop('Gallery', `<button class="icon" id="gRender" aria-label="${galMode === 'renders' ? 'Show my photos' : 'Show drawings'}">${galMode === 'renders' ? ICON.photo : ICON.shapes}</button>`);
  S.projects = (S.projects || []).filter(q => q.title || q.notes || (q.photos || []).length);
  const v = $('#view');
  const items = [...(galFilter === 'other' ? [] : S.pieces.map(p => ({ k: 'piece', p, d: p.soldDate || p.doneDate || p.date || '' }))), ...(galFilter === 'pieces' ? [] : S.projects.map(q => ({ k: 'proj', q, d: q.date || '' })))]
    .sort((a, b) => (b.d || '').localeCompare(a.d || '') || (b.p?.no || 0) - (a.p?.no || 0));
  v.innerHTML = `<div class="filters">${[['all', 'Everything'], ['pieces', 'Shop pieces'], ['other', 'Other projects']].map(([k, l]) => `<button data-f="${k}" class="${galFilter === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="ggrid">${items.map((it, i) => {
      let img = '', title = '', sub = '';
      if (it.k === 'piece') {
        const art = pieceArt(it.p), ph = it.p.photos?.[0];
        img = galMode === 'renders' && art || !ph ? (art || '') : `<img data-photo="${ph}" alt="">`;
        title = `<span class="serial">No. ${pad(it.p.no)}</span>`; sub = `${typeName(it.p)}${it.p.status === 'sold' ? ', sold' : ''}`;
      } else { img = it.q.photos?.length ? `<img data-photo="${it.q.photos[0]}" alt="">` : '<span class="small">No photo yet</span>'; title = esc(projTitle(it.q)); sub = it.q.date ? monthYear(it.q.date) : ''; }
      return `<button class="gtile" data-i="${i}"><div class="gimg">${img}</div><div class="gcap"><b>${title}</b><span>${esc(sub)}</span></div></button>`;
    }).join('') || `<p class="muted" style="grid-column:1/-1;margin:30px 4px">${galFilter === 'pieces' ? 'No pieces yet.' : 'Nothing here yet. Tap Add a project for the things you make outside the shop, like the radio.'}</p>`}</div><div style="height:80px"></div>`;
  $('#gRender').onclick = () => { galMode = galMode === 'renders' ? 'photos' : 'renders'; render(); toast(galMode === 'renders' ? 'Showing drawings' : 'Showing your photos'); };
  $$('[data-f]', v).forEach(b => b.onclick = () => { galFilter = b.dataset.f; render(); });
  $$('.gtile', v).forEach(b => b.onclick = () => { const it = items[+b.dataset.i]; go(it.k === 'piece' ? 'piece' : 'project', { id: (it.p || it.q).id }); });
  longPress(v, '.gtile', el => { const it = items[+el.dataset.i]; if (it.k === 'piece') pieceMenu(it.p); else projectMenu(it.q); });
  fillPhotos(v);
  fab(() => { const q = { id: uid(), title: '', date: today(), notes: '', photos: [] }; S.projects.push(q); save(); go('project', { id: q.id }); }, 'Add a project', true);
};
VIEWS.project = ({ id }) => {
  const q = (S.projects || []).find(x => x.id === id); if (!q) return back();
  setTop(projTitle(q), `<button class="icon" id="delProj" aria-label="Delete">${ICON.trash}</button>`);
  const v = $('#view');
  v.innerHTML = `<div class="tray" style="margin-top:4px"><label class="f" style="margin-top:0">What is it?</label><input id="pjT" value="${esc(q.title)}" placeholder="Wood radio, kid's stool…" autocomplete="off">
    <label class="f">Date</label><input id="pjD" type="date" value="${esc(q.date || '')}">
    <label class="f">Notes <span>(optional)</span></label><textarea id="pjN" style="min-height:90px" placeholder="Woods, how it went, who it's for">${esc(q.notes || '')}</textarea></div>
    <div class="sec">Photos</div><div class="photos" id="pjP"></div><div style="height:40px"></div>`;
  const photos = () => {
    $('#pjP').innerHTML = q.photos.map((ph, i) => `<div class="ph"><img data-photo="${ph}" data-big="${ph}" alt="">${i === 0 && q.photos.length > 1 ? '<span class="mainb">Main</span>' : ''}<button data-rm="${i}" aria-label="Remove photo">×</button></div>`).join('') + `<button class="add" id="pjAdd" aria-label="Add photos">+</button>`;
    fillPhotos($('#pjP'));
    $$('[data-rm]', v).forEach(b => b.onclick = e => { e.stopPropagation(); photoDel(q.photos[+b.dataset.rm]); q.photos.splice(+b.dataset.rm, 1); save(); photos(); });
    $$('img[data-big]', v).forEach(im => im.onclick = () => photoArrange(q.photos, q.photos.indexOf(im.dataset.big), { onChange: () => { save(); photos(); } }));
    $('#pjAdd').onclick = async () => { await addPhotos(q.photos); save(); photos(); };
  };
  photos();
  $('#pjT').oninput = () => { q.title = $('#pjT').value.trim(); $('#title').textContent = projTitle(q); save(); };
  $('#pjD').onchange = () => { q.date = $('#pjD').value; save(); };
  $('#pjN').oninput = () => { q.notes = $('#pjN').value; save(); };
  $('#delProj').onclick = () => confirmSheet(`Delete ${projTitle(q)}?`, 'Delete', () => { q.photos.forEach(photoDel); S.projects = S.projects.filter(x => x !== q); save(); back(); });
};

VIEWS.catalog = () => {
  setTop('Catalog', `<button class="btn small tonal" id="tryCombo">${ICON.combo}Combos</button><button class="icon" id="addTpl" aria-label="Add templates">${ICON.plus}</button>`);
  const v = $('#view');
  const groups = liveGroups();   // the standard sections always show, even when empty
  if (!groups.some(g => g.id === catGroup)) catGroup = groups[0]?.id;
  const inGroup = allTemplates().filter(t => t.group === catGroup);
  const nPrinted = inGroup.filter(t => S.printed[t.id]).length;
  let tpls = inGroup;
  if (catPrinted === 'yes') tpls = tpls.filter(t => S.printed[t.id]); else if (catPrinted === 'no') tpls = tpls.filter(t => !S.printed[t.id]);
  const g = groupById(catGroup);
  v.innerHTML = `
    <div class="filters">${groups.map(x => `<button data-g="${x.id}" class="${x.id === catGroup ? 'on' : ''}">${esc(x.name)}</button>`).join('')}<button id="addSec">${ICON.plus.replace('<svg', '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"')} Section</button></div>
    <div class="cat-head"><h2>${esc(g.name)}</h2><button class="btn small ghost" id="secEdit">Edit</button></div>
    ${inGroup.length ? `<div class="row" style="gap:12px;margin:0 2px 12px"><div class="prog" style="flex:1"><i style="width:${Math.round(100 * nPrinted / inGroup.length)}%"></i></div><span class="small muted" style="flex:none">${nPrinted} of ${inGroup.length} printed</span></div>
    <div class="seg" id="pf" style="margin-bottom:12px">${[['all', 'All'], ['yes', 'Printed'], ['no', 'Not printed']].map(([k, l]) => `<button data-pf="${k}" class="${catPrinted === k ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}
    <div class="grid">${tpls.map(t => `<button class="tpl" data-tp="${t.id}">${S.printed[t.id] ? `<span class="pbadge" aria-label="Printed">${ICON.check}</span>` : ''}<div class="pv">${tplArt(t, S.previewWoods)}</div><div class="code">${esc(t.code)}</div><div class="tn">${esc(t.name)}</div></button>`).join('') || `<p class="muted" style="grid-column:1/-1;margin:10px 2px">${inGroup.length ? 'None here.' : `Nothing in ${esc(g.name.toLowerCase())} yet. Tap + and choose your STL files${g.prefix ? `. Name them like ${esc(g.prefix)}1_name.stl and Bench files them here` : ''}.`}</p>`}</div>
    ${allTemplates().some(t => t.print === false) ? `<button class="card listrow" id="pw" style="margin-top:16px"><div class="grow"><div class="t">Woods for wood templates</div><div style="margin-top:8px">${stripHTML(S.previewWoods)}</div></div><span class="chip">Change</span></button>` : ''}
    ${S.hiddenTpls.length ? `<button class="card listrow" id="hidT" style="margin-top:16px"><div class="grow"><div class="t">${S.hiddenTpls.length} removed template${S.hiddenTpls.length > 1 ? 's' : ''}</div><div class="s">Tap to bring any back</div></div>${ICON.chev}</button>` : ''}
    <div style="height:30px"></div>`;
  $('#hidT', v)?.addEventListener('click', () => {
    const list = BUILTIN_TEMPLATES.filter(t => S.hiddenTpls.includes(t.id)).map(t => tplById(t.id));
    openSheet(`<h2>Removed templates</h2><div class="card flush">${list.map(t => `<div class="listrow"><div style="width:56px;height:56px;display:grid;place-items:center;flex:none">${tplArt(t, S.previewWoods)}</div><div class="grow"><div class="t">${esc(t.code)}, ${esc(t.name)}</div><div class="s">${esc(groupById(t.group).name)}</div></div><button class="btn small tonal" data-un="${t.id}">Bring back</button></div>`).join('')}</div>`);
    $$('[data-un]').forEach(b => b.onclick = () => { S.hiddenTpls = S.hiddenTpls.filter(x => x !== b.dataset.un); save(); toast(`${tplById(b.dataset.un).code} is back`); if (!S.hiddenTpls.length) closeSheet(); render(); if (S.hiddenTpls.length) $('#hidT').click(); });
  });
  $$('[data-g]', v).forEach(b => b.onclick = () => { catGroup = b.dataset.g; render(); });
  $('#addSec', v).onclick = () => sectionsSheet();
  $('#secEdit', v).onclick = () => groupMenu(g);
  longPress(v, '.tpl[data-tp]', el => tplMenu(tplById(el.dataset.tp)));
  longPress(v, '[data-g]', el => groupMenu(groupById(el.dataset.g)));
  $$('[data-pf]', v).forEach(b => b.onclick = () => { catPrinted = b.dataset.pf; render(); });
  $$('[data-tp]', v).forEach(b => b.onclick = () => go('template', { id: b.dataset.tp }));
  $('#tryCombo').onclick = () => {
    const ts = S.types.filter(t => t.slots.length);
    if (ts.length === 1) return go('combo', { type: ts[0].id });
    actionSheet('Try a combination', ts.map(t => [t.name, () => go('combo', { type: t.id })]));
  };
  const pwB = $('#pw'); if (pwB) pwB.onclick = () => {
    const list = [...S.previewWoods];
    openSheet(`<h2>Woods for wood templates</h2><div id="pwp"></div><button class="btn primary wide" id="pwok" style="margin-top:16px">Done</button>`);
    woodPicker($('#pwp'), list, () => {});
    $('#pwok').onclick = () => { if (list.length) S.previewWoods = list; save(); closeSheet(); render(); };
  };
  $('#addTpl').onclick = () => {
    openSheet(`<h2>Add templates</h2><p class="note" style="margin-top:-8px">Pick your STL files, or the whole zip. Bench reads each outline, dovetail and punch mark, and takes the number and name from the file name (like KJ1_jar_scraper_round.stl).</p>
      <p class="note">A number you already have becomes the new version of it. Pieces you’ve logged keep the old shape.</p>
      <button class="btn primary wide" id="aStl" style="margin-top:14px">Choose STL files or a zip</button><button class="btn wide" id="aSvg" style="margin-top:10px">Choose an SVG instead</button>`);
    $('#aStl').onclick = () => { closeSheet(); importSTLs(); };
    $('#aSvg').onclick = () => { closeSheet(); addSvgTemplate(); };
  };
};

function editTpl(t, patch) {
  const x = S.templates.find(y => y.id === t.id);
  if (x) Object.assign(x, patch); else S.tplEdits[t.id] = { ...(S.tplEdits[t.id] || {}), ...patch };
  save();
}
// Side views go by the head: KB2 is traced with KV1 on its edge, and so on (SIDE_VIEW_FOR)
const sideViewOf = t => { const c = t && SIDE_VIEW_FOR[t.code]; return c ? currentTpl(c) || null : null; };
const headsFor = kv => allTemplates().filter(t => SIDE_VIEW_FOR[t.code] === kv.code);
const in16 = mm => fracHTML(Math.max(1, Math.round(mm / 25.4 * 16)) / 16);
// A plate's real length × width. Arms and side views sit diagonally on the print bed, so measure along the plate.
const tplSize = t => {
  const L = t && t.d ? (D.ptsOf(t.d)[0] || []) : [], box = [Math.max(t.w, t.h), Math.min(t.w, t.h)];
  if (L.length < 3) return box;
  const r = G.minRect(L); return r[0] * r[1] < t.w * t.h * 0.85 ? r : box;
};
const sizeHTML = t => tplSize(t).map(in16).join(' × ');

/* ---------- A template's STL in 3D ---------- */
const ownTpl = t => S.templates.some(x => x.id === t.id);
const stlFile = (t, ix) => (t && (ownTpl(t) ? t.stlName : ix[t.id])) || '';   // one you imported has your file behind it, the others the app's
const getSTL = async t => { const f = stlFile(t, await stlLoad()); return ownTpl(t) ? saveStored('stl:' + t.id, f, 'model/stl') : saveAsset('stl/' + f, f, 'model/stl'); };
async function stlBytes(t) {
  const ix = await stlLoad();
  if (!ownTpl(t)) { try { const r = await fetch('stl/' + ix[t.id]); if (r.ok) return await r.arrayBuffer(); } catch (e) {} return null; }
  const u = await photoGet('stl:' + t.id); if (!u) return null;
  const b = atob(u.slice(u.indexOf(',') + 1)); return Uint8Array.from(b, c => c.charCodeAt(0)).buffer;
}
const hasSTL = (t, ix) => !!stlFile(t, ix);
let v3seq = 0;
// Opens one template in 3D. The arrows step through the rest of its Catalog section without closing,
// and the page underneath follows along, so closing lands on the template you were looking at.
async function openTpl3D(id) {
  const ix = await stlLoad(), t0 = tplById(id); if (!hasSTL(t0, ix)) return toast('This template has no STL file');
  const list = allTemplates().filter(t => t.group === t0.group && hasSTL(t, ix)).map(t => t.id);
  if (!list.includes(id)) list.unshift(id);
  let at = list.indexOf(id);
  const show = async first => {
    const my = ++v3seq, t = tplById(list[at]), buf = await stlBytes(t);
    if (my !== v3seq || (!first && !V3.isOpen())) return;
    if (!buf) return toast(ownTpl(t) ? NO_FILE() : 'Could not open that STL');
    let m; try { m = V3.stl(buf, t.printColor || FIL_DEFAULT); } catch (e) { return toast('Could not read that STL'); }
    const color = t.printColor || FIL_DEFAULT, fil = (FILAMENTS.find(c => c[0] === color) || ['', ''])[1];
    const title = `${esc(t.code)} ${esc(t.name)}`;
    const o = { sub: `${t.d ? sizeHTML(t) : `${in16(m.dims.x)} × ${in16(m.dims.y)}`} × ${in16(m.dims.z)}${fil ? ' · ' + esc(fil) : ''}`, light: lum(color) < 100, rotX: 0.9, rotY: -0.3,
      nav: { at, count: list.length, go: d => { const n = Math.max(0, Math.min(list.length - 1, at + d)); if (n !== at) { at = n; show(false); } } } };
    if (first) V3.open(() => m, null, title, o); else V3.swap(() => m, null, title, o);
    const top = stack[stack.length - 1];
    if (!first && top.view === 'template' && top.params.id !== t.id) { stack[stack.length - 1] = { view: 'template', params: { id: t.id } }; render(); }
  };
  show(true);
}
// Print settings from the master set's guide. A version you brought in yourself has the same settings, but its time and weight aren't known.
function printTray(t) {
  const p = PRINTS[t.code]; if (!p) return '';
  const own = ownTpl(t) || isOldTpl(t), time = m => m ? [m >= 60 && `${Math.floor(m / 60)} hr`, (m % 60 || m < 60) && `${m % 60} min`].filter(Boolean).join(' ') : 'Not sliced yet';
  const rows = [!own && (p.min[0] || p.min[1]) && ['Time', ...p.min.map(time)], !own && p.g[0] && ['Weight', ...p.g.map(g => `About ${g} g`)], ['Nozzle', ...PRINT_SET.temps.map(x => x[0] + ' °C')], ['Bed', ...PRINT_SET.temps.map(x => x[1] + ' °C')]].filter(Boolean);
  const note = t.joint && !S.printed[t.id] ? 'PETG can fit differently in the dovetail, so print one pair and test it before the rest.' : t.code === 'T2' && !own ? 'The time is for both carriers.' : '';
  return `<div class="tray"><div class="tray-h">Print settings<span class="small muted">Bambu A1</span></div>
    <p class="psum">${p.walls} walls, ${p.infill}% infill, ${PRINT_SET.layer} mm layers. No brim or supports.</p>
    <table class="ptab"><thead><tr><td></td><th scope="col">PLA</th><th scope="col">PETG</th></tr></thead><tbody>${rows.map(([h, a, b]) => `<tr><th scope="row">${h}</th><td>${a}</td><td>${b}</td></tr>`).join('')}</tbody></table>
    ${own ? '' : `<p class="note pfile">Print file: ${esc(p.file)}, in 0_Print_Ready</p>`}${note ? `<p class="note pfile">${note}</p>` : ''}</div>`;
}
VIEWS.template = ({ id }) => {
  const t = tplById(id); if (!t) return back();
  const isCustom = S.templates.some(x => x.id === id);
  const delBtn = `<button class="icon" id="delT" aria-label="Remove">${ICON.trash}</button>`;
  setTop(`${t.code} ${t.name}`, delBtn);
  const v = $('#view'), woods = [...S.previewWoods];
  const uses = usesOf(id), prev = t.replaces && !isOldTpl(t) ? tplById(t.replaces) : null, nPrev = prev ? usesOf(prev.id).length : 0;
  const isHead = t.group === 'kitchen-head', guide = guideFor(t);
  const sv = sideViewOf(t), heads = t.group === 'side-view' ? headsFor(t) : [];
  const pairRow = (x, sub) => `<button class="tpair" data-pt="${esc(x.id)}"><div class="pv">${tplArt(x, woods)}</div><div class="grow"><div class="t">${esc(x.code)} ${esc(x.name)}</div>${sub ? `<div class="s">${esc(sub)}</div>` : ''}</div><span class="chev">${ICON.chev}</span></button>`;
  v.innerHTML = `<div class="preview bar" id="bigbox"><div class="pvart" id="big">${tplArt(t, woods)}</div><div class="pvbar"><span class="pvtag">${sizeHTML(t)}</span><span class="tools"><button class="mini" id="t3d" hidden>${ICON.cube}3D</button></span></div></div>
    ${sv ? `<div class="tray"><div class="tray-h">Side view</div>${pairRow(sv, 'Trace it on the edge of the blank')}</div>` : ''}
    ${heads.length ? `<div class="tray"><div class="tray-h">Goes with these heads<span class="small muted">Any handle fits</span></div>${heads.map(h => pairRow(h, (S.kinds.find(k => k.id === h.kind) || {}).name || '')).join('')}</div>` : ''}
    ${prev ? `<div class="tray"><div class="tray-h">Earlier version<span class="small muted">${nPrev ? `${nPieces(nPrev)} ${nPrev > 1 ? 'use' : 'uses'} it` : 'Not used in a piece'}</span></div><button class="tpair" id="tback"><div class="pv">${tplArt(prev, woods)}</div><div class="grow"><div class="t">${esc(prev.code)} ${esc(prev.name)}</div><div class="s">Go back to this one</div></div><span class="chev">${ICON.chev}</span></button></div>` : ''}
    <div class="tray"><button class="swrow" id="prt" style="padding:4px 2px"><div class="grow"><div class="t">Printed</div><div class="s">${S.printed[id] ? 'Printed ' + esc(new Date(S.printed[id] + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })) : 'Not printed yet'}</div></div><span class="switch ${S.printed[id] ? 'on' : ''}"><i></i></span></button></div>
    ${printTray(t)}
    ${guide ? `<div class="tray"><div class="tray-h">How to use</div>${guide.print ? `<p class="gprint"><b>Print:</b> ${esc(guide.print)}</p>` : ''}${guide.steps.length ? `<ol class="gsteps">${guide.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}${guide.tip ? `<p class="note" style="margin:8px 0 0">${esc(guide.tip)}</p>` : ''}${guide.img ? `<figure class="gfig"><img id="gimg" src="${guide.img}" alt=""><figcaption>${esc(guide.caption || '')}</figcaption></figure>` : ''}${guide.untested && !S.printed[id] ? '<p class="note" style="margin:8px 0 0">Not test-printed yet. Flip Printed on once you have.</p>' : ''}</div>` : ''}
    <div class="tray" id="stlTray" hidden><button class="swrow" id="stlGet" style="padding:4px 2px"><div class="grow"><div class="t">Download STL</div><div class="s" id="stlName"></div></div><span class="chev">${ICON.chev || '›'}</span></button></div>
    <div class="tray"><label class="f">Name</label><input id="tname" value="${esc(t.name)}">
    ${isHead ? `<label class="f">Makes a…</label><select id="tkind">${S.kinds.map(k => `<option value="${esc(k.id)}" ${k.id === t.kind ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}<option value="+">+ New kind…</option></select>` : ''}
    <label class="f">My notes <span>(print settings, tips, what to fix)</span></label>
    <textarea id="tnotes" style="min-height:70px" placeholder="PETG, 0.2 mm layers, 4 walls…">${esc(t.notes || '')}</textarea>
    <label class="f">Inspiration <span>(goes in the story)</span></label>
    <textarea id="tinsp" style="min-height:90px" placeholder="Where the shape came from">${esc(t.inspiration || '')}</textarea></div>
    <div class="tray"><div class="tray-h">Material</div>
      <div class="seg" id="mat"><button data-pm="1" class="${t.print !== false ? 'on' : ''}">3D print</button><button data-pm="0" class="${t.print === false ? 'on' : ''}">Wood</button></div>
      <div id="tw" style="margin-top:14px"></div></div>
    <div class="sec">Used in</div>
    <div class="card flush">${uses.length ? uses.map(p => `<button class="listrow" data-id="${p.id}"><div class="grow"><div class="t">No. ${pad(p.no)}, ${esc(typeName(p).toLowerCase())}</div><div class="s">${esc(p.woods.map(i => woodById(i)?.name).join(', '))}</div></div>${statusChip(p.status)}</button>`).join('') : '<div class="listrow muted">Not used yet</div>'}</div>
    <div style="height:30px"></div>`;
  if (t.print !== false) {
    const cols = FILAMENTS, cur = t.printColor || FIL_DEFAULT;
    $('#tw').innerHTML = `<label class="f" style="margin-top:0">Filament color <span>${esc((cols.find(c => c[0] === cur) || ['', 'custom'])[1])}</span></label><div class="fils">${cols.map(([c, n]) => `<button class="fil ${cur === c ? 'on' : ''}" data-fc="${c}" style="background:${c}" aria-label="${n}"></button>`).join('')}</div>`;
    $$('[data-fc]', v).forEach(b => b.onclick = () => { editTpl(t, { printColor: b.dataset.fc }); t.printColor = b.dataset.fc; $('#big').innerHTML = tplArt(t, woods); $$('[data-fc]', v).forEach(x => x.classList.toggle('on', x === b)); $('#tw .f span').textContent = (FILAMENTS.find(c => c[0] === b.dataset.fc) || ['', ''])[1]; });
  } else woodPicker($('#tw'), woods, () => { $('#big').innerHTML = tplArt(t, woods); });
  $$('[data-pm]', v).forEach(b => b.onclick = () => { editTpl(t, { print: b.dataset.pm === '1' }); render(); });
  stlLoad().then(ix => {
    const f = stlFile(t, ix); if (!f || !$('#stlTray')) return; $('#stlTray').hidden = false; $('#stlName').textContent = f;
    $('#stlGet').onclick = () => getSTL(t);
    $('#t3d').hidden = false; $('#t3d').onclick = () => openTpl3D(id);
    $('#big').classList.add('tap'); $('#big').onclick = () => openTpl3D(id);
  });
  $$('[data-pt]', v).forEach(b => b.onclick = () => go('template', { id: b.dataset.pt }));
  $('#prt').onclick = () => { if (S.printed[id]) delete S.printed[id]; else S.printed[id] = today(); save(); render(); };
  $('#tname').onchange = () => { editTpl(t, { name: $('#tname').value.trim() || t.name }); setTop(`${t.code} ${$('#tname').value.trim()}`, delBtn); bindDel(); };
  $('#tinsp').onchange = () => editTpl(t, { inspiration: $('#tinsp').value.trim() });
  $('#tnotes').onchange = () => editTpl(t, { notes: $('#tnotes').value.trim() });
  $('#gimg')?.addEventListener('click', () => openSheet(`<img src="${guide.img}" alt="" style="width:100%;border-radius:12px;background:#fff;display:block">`));
  $('#tkind')?.addEventListener('change', () => {
    if ($('#tkind').value === '+') return newKindSheet(k => { editTpl(t, { kind: k.id }); render(); });
    editTpl(t, { kind: $('#tkind').value });
  });
  $$('[data-id]', v).forEach(b => b.onclick = () => go('piece', { id: b.dataset.id }));
  const bindDel = () => $('#delT').onclick = () => removeTplNow(tplById(id), back);
  $('#tback')?.addEventListener('click', () => goBackTpl(t, to => { const top = stack[stack.length - 1]; if (top.view === 'template') stack[stack.length - 1] = { view: 'template', params: { id: to } }; render(); }));
  bindDel();
};
function newKindSheet(onDone, preset = '') {
  openSheet(`<h2>New kind of head</h2><label class="f">Name</label><input id="kn" value="${esc(cap(preset))}" placeholder="e.g. Honey dipper">
    <label class="f">Care instructions</label><textarea id="kc" style="min-height:90px">${esc(CARE.spoon)}</textarea>
    <button class="btn primary wide" id="kok" style="margin-top:14px">Add</button>`);
  $('#kok').onclick = () => {
    const name = $('#kn').value.trim(); if (!name) return toast('Name it');
    const k = { id: name.toLowerCase(), name: cap(name), noun: name.toLowerCase(), care: $('#kc').value.trim() };
    if (!kindById(k.id)) S.kinds.push(k); save(); closeSheet(); onDone(k);
  };
}

VIEWS.combo = ({ type: typeId }, frame) => {
  const type = typeById(typeId);
  setTop(type.name);
  frame.sel ||= {}; frame.woods ||= [...S.previewWoods];
  type.slots.forEach(s => { if (!frame.sel[s.name]) frame.sel[s.name] = allTemplates().find(t => t.group === s.group)?.id; });
  const v = $('#view');
  const fake = () => ({ id: 'combo', no: 0, type: typeId, templates: frame.sel, woods: frame.woods, angle: frame.angle || 0 });
  v.innerHTML = `<div class="pvdock"><div class="preview bar" id="cpvb"><div id="cpv" style="display:grid;place-items:center"></div><div class="pvbar"><span class="pvtag"></span><span class="tools"><button class="mini" id="cMode"></button><button class="mini" id="c3d">${ICON.cube}3D</button></span></div></div></div>
    <div class="tray"><div class="tray-h">Design</div>${type.slots.map((s, si) => `<label class="f" style="${si ? '' : 'margin-top:0'}">${esc(s.name)}</label><div class="filters" data-slot="${si}">${allTemplates().filter(t => t.group === s.group).map(t => `<button class="tpl" data-tp="${t.id}"><div class="pv" style="height:70px">${tplArt(t, frame.woods, undefined, true)}</div><div class="code">${esc(t.code)}</div><div class="tn">${esc(t.name)}</div></button>`).join('')}</div>`).join('')}
      <div id="cang"></div></div>
    <div class="tray"><div class="tray-h">Woods</div><div id="cw"></div></div>
    <button class="btn primary wide" id="mk" style="margin-top:18px">Start a piece like this</button><div style="height:30px"></div>`;
  const draw = () => {
    $('#cpv').innerHTML = pieceArt(fake(), viewMode) || '<span class="muted small">Pick the parts below</span>';
    $('#cMode').textContent = viewMode === 'templates' ? 'Finished' : 'Templates';
    $$('[data-slot]', v).forEach(row => { const s = type.slots[+row.dataset.slot]; $$('[data-tp]', row).forEach(b => b.classList.toggle('sel', frame.sel[s.name] === b.dataset.tp)); });
  };
  $('#cMode').onclick = () => { viewMode = viewMode === 'templates' ? 'finished' : 'templates'; draw(); };
  $('#c3d').onclick = () => open3D(fake());
  $('#cang').innerHTML = angleRow(frame); bindAngle($('#cang'), frame, draw);
  $$('[data-slot]', v).forEach(row => { const s = type.slots[+row.dataset.slot]; $$('[data-tp]', row).forEach(b => b.onclick = () => { frame.sel[s.name] = b.dataset.tp; draw(); }); });
  woodPicker($('#cw'), frame.woods, () => { draw(); $$('.tpl[data-tp]', v).forEach(b => { $('.pv', b).innerHTML = tplArt(tplById(b.dataset.tp), frame.woods, undefined, true); }); });
  draw();
  $('#mk').onclick = () => { stack.push({ view: 'editPiece', params: {}, draft: blankPiece(type.id, { templates: { ...frame.sel }, woods: [...frame.woods], angle: frame.angle || 0 }) }); render(true); };
};

/* STL / SVG import */
function guessGroup(code, joint) {
  const pre = (code.match(/^[A-Z]+/) || [''])[0];
  if (['BP', 'DG', 'BG', 'T'].includes(pre)) return 'shop-extras';   // blade guards, protectors and drill guides live with the shop extras
  const exact = S.groups.find(g => g.prefix && g.prefix === pre); if (exact) return exact.id;
  if (pre === 'KV') return 'side-view';
  if (pre === 'KH') return 'kitchen-handle';
  if (pre.startsWith('K')) return 'kitchen-head';
  if (pre === 'H') return 'knife-handle';
  if (pre === 'A') return 'knife-arm';
  return joint?.kind === 'tail' ? 'kitchen-handle' : 'kitchen-head';
}
function guessKind(name) {
  const n = name.toLowerCase();
  const k = S.kinds.find(k => n.includes(k.id)); if (k) return k.id;
  if (/bowl|spoon/.test(n)) return 'spoon';
  if (/scraper/.test(n)) return 'jar scraper';
  if (/spread/.test(n)) return 'butter spreader';
  if (/paddle/.test(n)) return 'dough paddle';
  return 'spoon';
}
// Opens a zip in the app: every file's name, and a way to unpack it
function zipFiles(buf) {
  const v = new DataView(buf), u = new Uint8Array(buf); let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Not a zip');
  const out = []; let o = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0 && v.getUint32(o, true) === 0x02014b50; i--) {
    const method = v.getUint16(o + 10, true), size = v.getUint32(o + 20, true), nl = v.getUint16(o + 28, true), at = v.getUint32(o + 42, true), path = new TextDecoder().decode(u.subarray(o + 46, o + 46 + nl));
    out.push({ path, name: path.split('/').pop(), read: async () => {
      const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = u.slice(from, from + size);
      return method === 0 ? raw.buffer : new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
    } });
    o += 46 + nl + v.getUint16(o + 30, true) + v.getUint16(o + 32, true);
  }
  return out.filter(f => f.name && !/^\._|^__MACOSX/.test(f.name) && !f.path.startsWith('__MACOSX'));
}
// The story text that comes with a template set, one line each: "A6 Rake (arm): In hot rods, rake is the stance…"
const readNotes = text => Object.fromEntries([...String(text).matchAll(/^\s*([A-Z]+\d+[A-Z]?)\b[^:(\n]{0,60}(?:\([^)\n]*\))?\s*:\s+(\S.*?)\s*$/gm)].map(m => [m[1], m[2]]));
// What you picked, as a list of STL files plus any story text. A set with Clean and Branded folders gives its Clean ones.
async function templateFiles(picked) {
  const files = [], notes = {}; let txt = false;
  for (const f of picked) {
    try {
      if (/\.zip$/i.test(f.name)) {
        const all = zipFiles(await readBuf(f)); let stl = all.filter(x => /\.stl$/i.test(x.name));
        const clean = stl.filter(x => /(^|\/)clean\//i.test(x.path)); stl = clean.length ? clean : stl.filter(x => !/(^|\/)branded\//i.test(x.path));
        for (const x of all) if (/inspiration.*\.txt$/i.test(x.name)) Object.assign(notes, readNotes(new TextDecoder().decode(await x.read())));
        if (!stl.length) toast(`No STL files in ${f.name}`); files.push(...stl);
      } else if (/\.txt$/i.test(f.name)) { txt = true; Object.assign(notes, readNotes(await readText(f))); }
      else files.push({ name: f.name, read: () => readBuf(f) });
    } catch (e) { toast(/\.zip$/i.test(f.name) ? "Couldn't open that zip. Unzip it and pick the STL files inside." : `Couldn't open ${f.name}`); }
  }
  if (txt && !files.length) toast('That’s the story text. Pick the STL files along with it.');
  return { files, notes };
}
// The shapes a number had before the one it has now
function earlierOf(code) { const out = RETIRED.filter(t => t.code === code); for (let t = currentTpl(code); t && t.replaces;) { t = tplById(t.replaces); if (t) out.push(t); } return out; }
// Puts a new template in the catalog. If its number is taken, it becomes the new version of that one and the old shape stays with its pieces.
function placeTemplate(t) {
  const cur = currentTpl(t.code), had = S.templates.find(x => x.retired && x.code === t.code && G.sameShape(x, t));   // you went back from this one before: it returns to the pieces that use it
  t.id = had ? had.id : !cur && !tplById(t.code) ? t.code : `${t.code}.${uid()}`;
  if (cur) {
    t.replaces = cur.id; S.hiddenTpls = S.hiddenTpls.filter(x => x !== cur.id);
    ['notes', 'printColor', 'print'].forEach(k => { if (cur[k] !== undefined && t[k] === undefined) t[k] = cur[k]; });
  }
  S.templates = S.templates.filter(x => x !== had); S.templates.push(t); return cur;
}
async function importSTLs() {
  const picked = await pickFiles('.stl,.zip,.txt,model/stl,application/sla,application/zip,application/octet-stream', true);
  if (!picked.length) return;
  openSheet(`<div class="loading">${spinner()}<span id="imN">Opening…</span></div>`);
  const breathe = () => new Promise(r => setTimeout(r, 0)); await breathe();
  const { files, notes } = await templateFiles(picked), ix = await stlLoad(), items = [], taken = new Set([...BUILTIN_TEMPLATES, ...S.templates].map(t => t.code));
  const nextT = () => { let n = 1; while (taken.has('T' + n)) n++; taken.add('T' + n); return 'T' + n; };
  for (const [i, f] of files.entries()) {
    if ($('#imN')) $('#imN').textContent = files.length > 1 ? `Reading ${i + 1} of ${files.length}…` : `Reading ${f.name}…`; await breathe();
    try {
      const buf = await f.read(), t = G.fromSTL(buf), nm = G.nameFromFile(f.name);
      if (!t.d || t.w < 5) throw new Error('empty');
      items.push({ ...t, _buf: buf, _name: nm.name, code: nm.code || nextT(), builtin: false, holeDia: /porthole/i.test(f.name) ? 28.575 : 19.05, file: f.name });
    } catch (e) { toast(`Couldn't read ${f.name}`); }
  }
  if (!items.length) return closeSheet();
  // Leave out anything that is already in the catalog (removed templates count), or repeated in this batch
  const skipped = [], fresh = [], known = allTemplates(true);
  for (const t of items) {
    const same = known.find(x => G.sameShape(t, x)) || fresh.find(x => G.sameShape(t, x)); t.old = same ? null : earlierOf(t.code).find(x => G.sameShape(t, x));
    if (same) skipped.push(`${t.file} is the same shape as ${same.code}${S.hiddenTpls.includes(same.id) ? ' (in your Removed list)' : ''}`);
    else if (t.old && items.length > 1) skipped.push(`${t.file} is an older ${t.code} than the one you have`);   // a whole set saved a while ago. Pick that one file alone to use it again.
    else fresh.push(t);
  }
  if (!fresh.length) { openSheet(`<h2>Already in your catalog</h2><p class="muted">Nothing new to add. ${skipped.length > 1 ? 'You have all ' + skipped.length + ' of these, or a newer version.' : 'That file matches a template you already have.'}</p>${skipped.length <= 8 ? `<div class="card flush">${skipped.map(x => `<div class="listrow small">${esc(x)}</div>`).join('')}</div>` : ''}<button class="btn wide" id="dupOk" style="margin-top:14px">OK</button>`); $('#dupOk').onclick = () => closeSheet(); return; }
  // Is this a new version of one you have, or a new design under its number? The name in the file tells.
  const words = x => norm(String(x).replace(/([a-z])(\d)/gi, '$1 $2')).split(' '), within = (a, b) => a.every(w => b.includes(w));
  const settle = t => {
    if (t.old && t.old.code !== t.code) t.old = null;
    const cur = t.cur = currentTpl(t.code), was = cur && stlFile(cur, ix), o = t.old;
    const same = t.same = !!cur && ((!!was && G.nameFromFile(was).name === t._name) || within(words(cur.name), words(t._name)) || within(words(t._name), words(cur.name)));
    t.name = o ? o.name : same ? cur.name : t._name; t.group = cur ? cur.group : guessGroup(t.code, t.joint);
    t.kind = cur && cur.kind || (t.group === 'kitchen-head' ? guessKind(t._name) : undefined);
    if (same && cur.holeDia) t.holeDia = cur.holeDia;
    const own = same && (S.tplEdits[cur.id] || {}).inspiration, now = same ? cur.inspiration || '' : '', set = own ? '' : notes[t.code];   // story text you wrote yourself stays
    t.inspiration = (o && o.inspiration) || set || now;
    t.ask = !o && (set ? set !== now : !now && !['shop-extras', 'side-view'].includes(t.group));   // only ask for story text when there is some to check or none yet
    Object.assign(t, t.typed);   // what you typed yourself stays when you change the number
  };
  fresh.forEach(settle);
  let printed = false;
  const optsG = sel => liveGroups().map(g => `<option value="${g.id}" ${g.id === sel ? 'selected' : ''}>${esc(g.name)}</option>`).join('');
  const optsK = sel => S.kinds.map(k => `<option value="${esc(k.id)}" ${k.id === sel ? 'selected' : ''}>${esc(k.name)}</option>`).join('');
  const about = t => {   // what happens to the template that has this number now
    const n = t.cur ? usesOf(t.cur.id).length : 0; if (!t.cur) return '';
    const lead = t.old ? `This is the ${esc(t.code)} from before your current one.` : !t.same ? `Takes over from ${esc(t.cur.name)}.` : fresh.length > 1 ? 'New version.' : '';
    const keep = n ? `${nPieces(n)} ${n > 1 ? 'keep' : 'keeps'} ${t.old ? 'the newer shape' : t.same ? 'the old shape' : esc(t.cur.name)}.` : '';
    return `${lead || keep ? `<p class="imp-new">${lead ? `<b>${lead}</b> ` : ''}${keep}</p>` : ''}${t.cur.joint && !t.joint ? `<p class="imp-warn">No dovetail found, and the ${esc(t.code)} you have now has one. Is this the right file?</p>` : ''}`;
  };
  const show = () => {
    const ups = fresh.filter(t => t.cur), adds = fresh.length - ups.length;
    openSheet(`<h2>${ups.length && adds ? `Update ${ups.length}, add ${adds}` : ups.length === 1 ? (ups[0].old ? `Go back to an older ${esc(ups[0].code)}?` : `New version of ${esc(ups[0].code)}`) : ups.length ? `New versions of ${ups.length} templates` : `Add ${adds} template${adds > 1 ? 's' : ''}`}</h2>
      ${skipped.length ? `<p class="note" style="margin:-6px 2px 12px">Left out ${skipped.length} you already have${skipped.length <= 3 ? ': ' + esc(skipped.join('; ')) : ''}.</p>` : ''}
      ${fresh.map((t, i) => `<div class="card imp"><div class="imp-top">
        <div class="imp-pv">${tplArt(t.cur ? { ...t, printColor: t.cur.printColor, print: t.cur.print } : t, S.previewWoods)}</div>
        <div class="grow">${t.old ? `<div class="t">${esc(t.code)} ${esc(t.name)}</div>` : `<div class="row"><input data-i="${i}" data-k="code" value="${esc(t.code)}" aria-label="Number" autocapitalize="characters" autocomplete="off" style="flex:.6"><input data-i="${i}" data-k="name" value="${esc(t.name)}" aria-label="Name" autocomplete="off"></div>`}
          ${about(t)}
          ${t.cur ? '' : `<select data-i="${i}" data-k="group" aria-label="Section" style="margin-top:8px">${optsG(t.group)}</select>
          <select data-i="${i}" data-k="kind" aria-label="Kind of head" style="margin-top:8px" ${t.group === 'kitchen-head' ? '' : 'hidden'}>${optsK(t.kind)}</select>`}
          ${t.cur && t.cur.joint && !t.joint ? '' : `<div class="small muted" style="margin-top:6px">${t.joint ? (t.joint.kind === 'tail' ? 'Dovetail tail found' : 'Dovetail socket found') : 'No dovetail found'}${t.punches.length ? ` · ${t.punches.length} punch mark${t.punches.length > 1 ? 's' : ''}` : ''}</div>`}</div></div>
        ${t.ask ? `<label class="f">Inspiration <span>(goes in the story)</span></label><textarea data-i="${i}" data-k="inspiration" placeholder="Where the shape came from">${esc(t.inspiration)}</textarea>` : ''}</div>`).join('')}
      <button class="swrow" id="imPr"><div class="grow"><div class="t">${fresh.length > 1 ? 'I’ve printed these' : 'I’ve printed it'}</div></div><span class="switch ${printed ? 'on' : ''}"><i></i></span></button>
      <button class="btn primary wide" id="imOk" style="margin-top:12px">${ups.length && !adds ? (ups.length > 1 ? 'Use the new versions' : ups[0].old ? 'Use the older one' : 'Use the new version') : 'Add to catalog'}</button>`);
    $('#imPr').onclick = () => { printed = !printed; $('#imPr .switch').classList.toggle('on', printed); };
    $$('#sheetCard [data-i]').forEach(el => el.onchange = () => {
      const t = fresh[+el.dataset.i], k = el.dataset.k, val = el.value.trim();
      if (k === 'code') { t.code = val.toUpperCase().replace(/[^A-Z0-9]/g, '') || t.code; settle(t); return show(); }
      t[k] = val; if (k === 'name' || k === 'inspiration') t.typed = { ...t.typed, [k]: val };
      if (k === 'group') { if (val === 'kitchen-head') t.kind ||= guessKind(t._name); show(); }
    });
    $('#imOk').onclick = () => {
      const f = document.activeElement; if (f && f.dataset && f.dataset.k && f.dataset.k !== 'code') f.onchange && f.onchange();   // whatever you were still typing counts
      const was = catalogSnap(), kept = []; let last;
      for (const t of fresh) {
        if (t.old && backTo(t.old.id)) { last = t.cur; if (printed) S.printed[t.old.id] ||= today(); continue; }
        const n = { code: t.code, name: t.name || t._name, group: t.group, inspiration: t.inspiration || '', builtin: false, holeDia: t.holeDia, w: t.w, h: t.h, d: t.d, hollowD: t.hollowD, punches: t.punches, hang: t.hang, joint: t.joint, file: t.file, stlName: t.file };
        if (t.group === 'kitchen-head') n.kind = t.kind; if (t.group === 'shop-extras') n.print = true;
        const cur = placeTemplate(n); if (cur) kept.push(...usesOf(cur.id)); last = n;
        photoPut('stl:' + n.id, bufToDataUrl(t._buf)); if (printed) S.printed[n.id] = today();
      }
      const up = fresh.filter(t => t.cur).map(t => t.code), add = fresh.filter(t => !t.cur).map(t => t.code);
      save(); catGroup = last.group; closeSheet(); render();
      catalogToast(fresh.length === 1 && fresh[0].old ? `${up[0]} is the earlier version again` : [up.length && `${up.join(', ')} updated`, add.length && `${up.length ? 'added' : 'Added'} ${add.join(', ')}`].filter(Boolean).join(', ') + (kept.length ? `. ${nPieces(kept.length)} ${kept.length > 1 ? 'keep' : 'keeps'} the old shape` : ''), was);
    };
  };
  show();
}
function parseSVG(text) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = doc.querySelector('svg'); if (!root) throw new Error('Not an SVG');
  const holder = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  holder.setAttribute('style', 'position:absolute;left:-9999px;top:0;width:2000px;height:2000px');
  holder.innerHTML = root.innerHTML; document.body.appendChild(holder);
  holder.querySelectorAll('text, metadata, title, desc, style, script, clipPath, mask, pattern, image').forEach(e => e.remove());
  holder.querySelectorAll('[clip-path]').forEach(e => e.removeAttribute('clip-path'));
  const keep = [];
  for (const el of holder.querySelectorAll('path, polygon, polyline, rect, circle, ellipse')) {
    const fill = (el.getAttribute('fill') || el.style.fill || '').toLowerCase().replace(/\s/g, '');
    let bb; try { bb = el.getBBox(); } catch (e) { continue; }
    if (bb.width < 0.5 && bb.height < 0.5) continue;
    if (/^(#fff|#ffffff|white|rgb\(255,255,255\))$/.test(fill)) continue;
    keep.push(el);
  }
  if (!keep.length) { holder.remove(); throw new Error('No shapes found'); }
  const base = holder.getCTM();
  const items = keep.map(el => { const c = el.cloneNode(false); ['style', 'fill', 'stroke', 'class', 'id', 'stroke-width', 'transform'].forEach(a => c.removeAttribute(a)); return { c, m: base && el.getCTM() ? base.inverse().multiply(el.getCTM()) : new DOMMatrix() }; });
  holder.innerHTML = '';
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  items.forEach(({ c, m }) => { const x = c.cloneNode(false); x.setAttribute('transform', `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})`); g.appendChild(x); });
  holder.appendChild(g); const bb = g.getBBox(); holder.remove();
  const s = /mm/.test(root.getAttribute('width') || '') ? 1 : 25.4 / 72;
  const markup = items.map(({ c, m }) => { c.setAttribute('transform', `matrix(${[s * m.a, s * m.b, s * m.c, s * m.d, s * (m.e - bb.x), s * (m.f - bb.y)].map(v => +v.toFixed(5)).join(' ')})`); return c.outerHTML; }).join('');
  return { w: +(bb.width * s).toFixed(1), h: +(bb.height * s).toFixed(1), markup };
}
async function addSvgTemplate() {
  const [file] = await pickFiles('.svg,image/svg+xml'); if (!file) return;
  let shape; try { shape = parseSVG(await readText(file)); } catch (e) { return toast('Could not read that SVG: ' + e.message); }
  const nm = G.nameFromFile(file.name);
  const t = { code: nm.code || '', name: nm.name, group: catGroup || S.groups[0].id, builtin: false, inspiration: '', punches: [], ...shape };
  const nextCode = gid => { const g = groupById(gid), nums = allTemplates().filter(x => x.group === gid).map(x => parseInt(String(x.code).replace(/\D/g, '')) || 0); return (g.prefix || '') + ((nums.length ? Math.max(...nums) : 0) + 1); };
  if (!t.code) t.code = nextCode(t.group);
  const dup = allTemplates(true).find(x => G.sameShape(t, x));
  if (dup) return toast(`That's the same shape as ${dup.code} ${dup.name}, already in your catalog`);
  openSheet(`<h2>New template</h2><div class="preview" style="min-height:160px">${tplArt(t, S.previewWoods)}</div>
    <label class="f">Group</label><select id="ng">${liveGroups().map(g => `<option value="${g.id}" ${g.id === t.group ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}<option value="+">+ New group…</option></select>
    <div id="newG" hidden><div class="row"><div><label class="f">Group name</label><input id="ngn" placeholder="e.g. Board handles"></div><div style="flex:.5"><label class="f">Code prefix</label><input id="ngp" placeholder="B"></div></div></div>
    <div class="row"><div style="flex:.5"><label class="f">Number</label><input id="nc" value="${esc(t.code)}"></div><div><label class="f">Name</label><input id="nn" value="${esc(t.name)}"></div></div>
    <p class="note">SVGs show the shape only. Use the STL to get the dovetail and punch marks for finished previews.</p>
    <button class="btn primary wide" id="nok" style="margin-top:10px">Add to catalog</button>`);
  $('#ng').onchange = () => { const nw = $('#ng').value === '+'; $('#newG').hidden = !nw; if (!nw) $('#nc').value = nextCode($('#ng').value); };
  $('#ngp').oninput = () => { $('#nc').value = ($('#ngp').value.trim().toUpperCase() || '') + '1'; };
  $('#nok').onclick = () => {
    let gid = $('#ng').value;
    if (gid === '+') { const name = $('#ngn').value.trim(); if (!name) return toast('Name the new group'); gid = 'g-' + uid(); S.groups.push({ id: gid, name, prefix: $('#ngp').value.trim().toUpperCase() }); }
    t.group = gid; t.code = $('#nc').value.trim() || t.code; t.name = $('#nn').value.trim() || t.name;
    if (t.group === 'kitchen-head') t.kind = guessKind(t.name);
    const was = catalogSnap(), cur = placeTemplate(t); save(); catGroup = gid; closeSheet(); render(); catalogToast(cur ? `${t.code} updated` : `Added ${t.code}`, was);
  };
}

/* ---------- Woods ---------- */
let woodScope = 'shop', woodQuery = '', woodSort = 'az';
VIEWS.woods = () => {
  setTop('Woods', `<button class="btn small tonal" id="wid" aria-label="Identify a wood from a photo">${ICON.camera}Identify</button><button class="icon" id="addWood" aria-label="Add a custom wood">${ICON.plus}</button>`);
  const v = $('#view');
  const tracked = S.shop.map(id => stockOf(id)).filter(s => s.bf != null), onHand = tracked.reduce((a, s) => a + s.bf, 0), worth = tracked.reduce((a, s) => a + (s.cost > 0 ? s.bf * s.cost : 0), 0);
  v.innerHTML = `<div class="search">${ICON.search}<input id="wsq" type="search" placeholder="Search ${allWoods().length} woods" value="${esc(woodQuery)}" autocomplete="off"></div>
    <div class="filters"><button data-sc="shop" class="${woodScope === 'shop' ? 'on' : ''}">In my shop <b>${S.shop.length}</b></button><button data-sc="all" class="${woodScope === 'all' ? 'on' : ''}">All woods</button><button data-so="hard" class="${woodSort === 'hard' ? 'on' : ''}">Hardest first</button></div>
    ${tracked.length ? `<div class="stats" style="margin-bottom:10px"><div class="stat"><b>${fmtBf(onHand)}</b><span>board feet on hand</span></div><div class="stat"><b>${worth ? fmt$(worth) : '—'}</b><span>of wood, at your prices</span></div></div>` : ''}
    <div class="card flush" id="wl"></div>
    <p class="note">Woods in your shop are the ones you pick from when you log a piece. Tap a wood to track how many board feet you have and what you paid.</p><div style="height:20px"></div>`;
  const draw = () => {
    const q = woodQuery.trim();
    let list = woodScope === 'shop' && !q ? shopWoods() : allWoods(), guesses = [];
    if (q) ({ hits: list, guesses } = findWoods(q));
    if (q && !list.length) list = guesses;
    if (woodSort === 'hard' && !(q && guesses.length && list === guesses)) list = [...list].sort((a, b) => (b.janka || 0) - (a.janka || 0));
    else if (woodScope === 'shop' && !q) list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    $('#wl').innerHTML = (q && guesses.length ? '<div class="listrow small muted">Did you mean…</div>' : '') + list.map(w => `<div class="listrow" style="padding:8px 10px 8px 14px"><button class="grow row" data-w="${w.id}" style="gap:12px;text-align:left">${swatch(w, 36, 10)}
      <div class="grow" style="min-width:0"><div class="t">${esc(w.name)}</div><div class="s">${esc(woodSub(w))}</div></div></button>
      <button class="check ${S.shop.includes(w.id) ? 'on' : ''} ${woodScope === 'shop' ? 'quiet' : ''}" data-sw="${w.id}" aria-label="${S.shop.includes(w.id) ? 'Take out of my shop' : 'Put in my shop'}">${ICON.check}</button></div>`).join('') + (q && !findWoods(q).hits.length ? `<button class="listrow add" id="addNewW">+ Add "${esc(q)}" as a new wood</button>` : '') || '<div class="listrow muted">No woods in your shop yet. Switch to All woods and tick the ones you have.</div>';
    $('#addNewW', v)?.addEventListener('click', () => newWoodFlow(q, () => { woodQuery = ''; }));
    $$('[data-w]', v).forEach(b => b.onclick = () => go('editWood', { id: b.dataset.w }));
    $$('[data-sw]', v).forEach(b => b.onclick = () => { const id = b.dataset.sw; if (S.shop.includes(id)) S.shop = S.shop.filter(x => x !== id); else S.shop.push(id); save(); b.classList.toggle('on'); haptic(8); $('[data-sc="shop"] b').textContent = S.shop.length; });
  };
  $('#wsq').oninput = () => { woodQuery = $('#wsq').value; draw(); };
  $$('[data-sc]', v).forEach(b => b.onclick = () => { woodScope = b.dataset.sc; $$('[data-sc]', v).forEach(x => x.classList.toggle('on', x === b)); draw(); });
  $('[data-so]', v).onclick = e => { woodSort = woodSort === 'hard' ? 'az' : 'hard'; e.currentTarget.classList.toggle('on', woodSort === 'hard'); draw(); };
  $('#wid').onclick = () => identifyWood(null);
  draw();
  longPress($('#wl'), '[data-w]', el => woodMenu(el.dataset.w));
  $('#addWood').onclick = () => newWoodFlow('', null);
};
VIEWS.editWood = ({ id }, frame) => {
  const lib = LIB.find(w => w.id === id), custom = S.woods.find(w => w.id === id);
  const w = frame.draft ||= id ? { ...woodById(id) } : { id: 'w-' + uid(), name: frame.preset?.name || '', color: '#9a6b45', color2: '#a87a52', origin: '', story: '', custom: true };
  frame.stock ||= { ...stockOf(w.id) };
  const used = S.pieces.some(p => p.woods.includes(w.id));
  setTop(id ? w.name : 'Custom wood', `<button class="btn small primary" id="sw">Save</button>`, true);
  const v = $('#view'), stk = frame.stock;
  v.innerHTML = `<div id="wsw" style="height:76px;border-radius:22px;box-shadow:inset 0 0 0 1px #0005"></div>
    <div class="tray"><label class="f" style="margin-top:0">Name</label><input id="wn" value="${esc(w.name)}" placeholder="e.g. Grandpa's cherry" autocomplete="off">
    <div id="wdym"></div><div id="wconf"></div></div>
    ${!id ? `<div class="tray"><div class="tray-h">Not in the list? Let Claude fill it in</div>
      <p class="note" style="margin:-6px 0 12px">1. Tap Copy and paste it into the Claude app. 2. Copy Claude's reply. 3. Tap Paste reply. Color, origin and story fill in.</p>
      <div class="row"><button class="btn small" id="wcopy">Copy for Claude</button><button class="btn small primary" id="wpaste">Paste reply</button></div>
      <textarea id="wreply" placeholder="…or paste Claude's reply here" style="min-height:60px;margin-top:10px"></textarea></div>` : ''}
    <div class="tray"><div class="tray-h">In your shop <span class="small muted">optional</span></div>
      <div class="row"><div><label class="f" style="margin-top:0">On hand (bd ft)</label><input id="wbf" inputmode="decimal" value="${stk.bf != null ? esc(+(+stk.bf).toFixed(2)) : ''}" placeholder="—"></div><div><label class="f" style="margin-top:0">Cost per bd ft</label><input id="wcost" inputmode="decimal" value="${stk.cost ? esc(stk.cost) : ''}" placeholder="$"></div></div>
      <button class="btn small tonal" id="wadd" style="margin-top:12px">+ Add boards</button>
      <p class="note">Cut lists compare what a piece needs with what's on hand, and price the wood.</p></div>
    <div class="tray"><div class="tray-h">Look and story</div>
    <div class="row"><div><label class="f" style="margin-top:0">Color</label><input id="wc" type="color" value="${esc(w.color)}" style="height:50px;padding:4px"></div>
      <div><label class="f" style="margin-top:0">Grain color</label><input id="wc2" type="color" value="${esc(w.color2 || w.color)}" style="height:50px;padding:4px"></div></div>
    <div class="row"><div><label class="f">Where it's from</label><input id="wo" value="${esc(w.origin)}" placeholder="e.g. Eastern United States"></div>
      <div style="flex:.55"><label class="f">Janka (lbf)</label><input id="wj" inputmode="numeric" value="${esc(w.janka || '')}" placeholder="—"></div></div>
    <label class="f">Story blurb</label><textarea id="ws" placeholder="A sentence or two the buyer will read about this wood.">${esc(w.story)}</textarea></div>
    ${lib && S.woodEdits[id] ? `<button class="btn wide" id="rw" style="margin-top:18px">Reset to library version</button>` : ''}
    ${custom && !used ? `<button class="btn wide danger" id="dw" style="margin-top:18px">Delete wood</button>` : ''}<div style="height:30px"></div>`;
  const sw = () => $('#wsw').style.background = `repeating-linear-gradient(90deg,${$('#wc').value} 0 18px,${$('#wc2').value} 18px 22px)`;
  $('#wc').oninput = sw; $('#wc2').oninput = sw; sw();
  const dym = () => {
    if (id) return;
    const q = $('#wn').value.trim(); if (q.length < 3) { $('#wdym').innerHTML = ''; return; }
    const { hits, guesses } = findWoods(q, LIB.map(x => woodById(x.id)));
    const list = (hits.length ? hits : guesses).slice(0, 3);
    $('#wdym').innerHTML = list.length ? `<div class="card flush" style="margin-top:10px"><div class="listrow small muted">${hits.length ? 'Already in the library. Tap to use it' : 'Did you mean…'}</div>${list.map(x => `<button class="listrow" data-lib="${x.id}">${woodRow(x, '<span class="chip avail">Use</span>')}</button>`).join('')}</div>` : '';
    $$('[data-lib]', v).forEach(b => b.onclick = () => {
      const lid = b.dataset.lib; if (!S.shop.includes(lid)) S.shop.push(lid); save();
      const done = frame.onDone; stack.pop(); try { if (done) done(lid); } catch (e) {} render(true); toast(`${woodById(lid).name} added to your shop`);
    });
  };
  $('#wn').oninput = dym; dym();
  const applyReply = txt => {
    const r = parseWoodReply(txt);
    if (!r.color && !r.story) return toast("Couldn't read that reply. Copy Claude's whole answer and try again.");
    if (r.name) $('#wn').value = r.name; if (r.color) $('#wc').value = r.color; if (r.color2 || r.color) $('#wc2').value = r.color2 || r.color;
    if (r.origin) $('#wo').value = r.origin; if (r.story) $('#ws').value = r.story; if (r.janka) $('#wj').value = r.janka; sw();
    $('#wconf') && ($('#wconf').innerHTML = r.confidence ? `<div class="card" style="margin-top:10px"><b>Claude's confidence:</b> ${esc(r.confidence)}</div>` : '');
    dym(); toast('Filled in. Check it over, then Save.');
  };
  if (frame.identify) {
    $('#wcopy').textContent = 'Send photo to Claude';
    const h = $('.tray-h', $('#wcopy').closest('.tray')); if (h) h.textContent = 'Identify it with Claude';
    const steps = $('.note', $('#wcopy').closest('.tray')); if (steps) steps.textContent = '1. Tap Send photo and pick the Claude app. 2. Copy Claude\'s reply. 3. Tap Paste reply. If it\'s a wood already in the list, you\'ll be offered that one.';
  }
  $('#wcopy')?.addEventListener('click', () => {
    if (frame.identify) return sendToClaude(frame.identify, idPrompt());
    copyText(woodPrompt($('#wn').value.trim() || 'this'), 'Copied. Paste it into Claude');
  });
  $('#wpaste')?.addEventListener('click', async () => {
    let t = $('#wreply').value;
    if (!t) { try { t = bridge && bridge.readClipboard ? bridge.readClipboard() : await navigator.clipboard.readText(); } catch (e) {} }
    if (!t) return toast('Copy Claude\'s reply first, or paste it in the box');
    applyReply(t);
  });
  $('#wreply')?.addEventListener('input', () => { if (/color\s*:/i.test($('#wreply').value) && /story\s*:/i.test($('#wreply').value)) applyReply($('#wreply').value); });
  $('#wadd').onclick = () => addBoardsSheet(bf => { const cur = num$($('#wbf').value) || 0; $('#wbf').value = +(cur + bf).toFixed(2); toast(`Added ${fmtBf(bf)} bd ft`); });
  $('#sw').onclick = () => {
    const d = { name: $('#wn').value.trim(), color: $('#wc').value, color2: $('#wc2').value, origin: $('#wo').value.trim(), story: $('#ws').value.trim(), janka: parseInt(String($('#wj').value).replace(/\D/g, '')) || null };
    if (!d.name) return toast('Give it a name');
    if (lib) {
      const base = LIB.find(x => x.id === id), same = ['name', 'color', 'color2', 'origin', 'story', 'janka'].every(k => String(d[k] ?? '') === String((S.woodEdits[id] || base)[k] ?? ''));
      if (!same) S.woodEdits[id] = d;
    } else { const i = S.woods.findIndex(x => x.id === w.id); const nw = { ...w, ...d }; if (i >= 0) S.woods[i] = nw; else { S.woods.push(nw); S.shop.push(nw.id); } }
    const bf = num$($('#wbf').value), cost = num$($('#wcost').value);
    if ($('#wbf').value.trim() === '' && !cost) delete S.stock[w.id];
    else S.stock[w.id] = { bf: $('#wbf').value.trim() === '' ? null : bf, cost: cost || null };
    if (S.stock[w.id] && S.stock[w.id].bf == null) delete S.stock[w.id].bf;
    save(); const done = frame.onDone; stack.pop(); try { if (done) done(w.id); } catch (e) {} render(true);
  };
  $('#rw')?.addEventListener('click', () => { delete S.woodEdits[id]; save(); frame.draft = null; render(); });
  $('#dw')?.addEventListener('click', () => confirmSheet(`Delete ${w.name}?`, 'Delete', () => { S.woods = S.woods.filter(x => x.id !== w.id); S.shop = S.shop.filter(x => x !== w.id); delete S.stock[w.id]; save(); back(); }));
};
// Board-foot calculator for a stack of rough lumber
function addBoardsSheet(onAdd) {
  const st = { t: 1, w: 6, l: 96, n: 1 };
  const bf = () => st.t * st.w * st.l / 144 * st.n;
  const draw = () => {
    openSheet(`<h2>Add boards</h2>
      <label class="f" style="margin-top:0">Thickness</label>
      <div class="filters" style="padding-bottom:4px">${[[1, '4/4'], [1.25, '5/4'], [1.5, '6/4'], [2, '8/4'], [2.5, '10/4'], [3, '12/4'], [4, '16/4']].map(([v, l]) => `<button data-th="${v}" class="${st.t === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="row" style="margin-top:8px">${measBtn('abW', 'Width', st.w)}${measBtn('abL', 'Length', st.l)}</div>
      <p class="note">${st.l >= 12 ? `${+(st.l / 12).toFixed(2)} ft long` : ''}</p>
      <div class="counts" style="grid-template-columns:1fr"><div class="stepper" id="abN"><button data-d="-1" aria-label="Fewer">−</button><div class="sv"><b>${st.n}</b><span>board${st.n > 1 ? 's' : ''} like this</span></div><button data-d="1" aria-label="More">+</button></div></div>
      <div class="dims" style="text-align:center;margin:18px 0 6px">${fmtBf(bf())}<span class="sub">board feet</span></div>
      <button class="btn primary wide" id="abOk" style="margin-top:8px">Add ${fmtBf(bf())} bd ft</button>`);
    $$('[data-th]').forEach(b => b.onclick = () => { st.t = +b.dataset.th; draw(); });
    $('#abW').onclick = () => measure({ title: 'Board width', value: st.w, min: .5, max: 30, quick: [4, 5, 6, 7, 8, 10, 12], onSet: v => { st.w = v; draw(); } });
    $('#abL').onclick = () => measure({ title: 'Board length', value: st.l, min: 1, max: 192, quick: [24, 36, 48, 72, 96, 120], info: v => `${+(v / 12).toFixed(2)} ft`, onSet: v => { st.l = v; draw(); } });
    $$('#abN [data-d]').forEach(b => b.onclick = () => { st.n = Math.max(1, st.n + +b.dataset.d); draw(); });
    $('#abOk').onclick = () => { const v = +bf().toFixed(2); closeSheet(); onAdd(v); };
  };
  draw();
}

/* ---------- Shop: how sales are going, and the settings ---------- */
let shopRange = 'year';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ym = d => d ? d.slice(0, 7) : '';
function salesChart(sold, months) {
  // One bar per month, newest on the right. A thin bar grows from the baseline; tap one to read it.
  const vals = months.map(m => sold.filter(p => ym(p.soldDate) === m).reduce((a, p) => a + (num$(p.price) || 0), 0));
  const max = Math.max(...vals, 1), W = 340, H = 150, top = 18, base = 120, slot = W / months.length, bw = Math.min(18, slot - 6);
  const best = vals.indexOf(Math.max(...vals)), last = vals.length - 1;
  const bars = vals.map((v, i) => {
    const h = v ? Math.max(4, (base - top) * v / max) : 0, x = i * slot + (slot - bw) / 2, y = base - h, r = Math.min(4, h);
    const path = h ? `M${x},${base} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${base} Z` : '';
    const lab = v && (i === best || i === last) ? `<text x="${x + bw / 2}" y="${y - 5}" text-anchor="middle" font-size="10.5" font-weight="650" fill="var(--ink)">${fmt$(v)}</text>` : '';
    const [yy, mm] = months[i].split('-');
    return `<g class="cbar" data-m="${months[i]}" data-v="${v}">
      <rect x="${i * slot}" y="0" width="${slot}" height="${H}" fill="transparent"/>${path ? `<path d="${path}" fill="var(--accent)"/>` : ''}${lab}
      <text x="${x + bw / 2}" y="${base + 16}" text-anchor="middle" font-size="10" fill="var(--ink-2)">${MONTHS[+mm - 1].slice(0, 1)}</text>
      ${+mm === 1 || i === 0 ? `<text x="${x + bw / 2}" y="${base + 29}" text-anchor="middle" font-size="9.5" fill="var(--ink-3)">${yy.slice(2) === String(new Date().getFullYear()).slice(2) && i !== 0 ? '' : "'" + yy.slice(2)}</text>` : ''}</g>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Sales by month"><line x1="0" x2="${W}" y1="${base + .5}" y2="${base + .5}" stroke="var(--line-strong)" stroke-width="1"/>${bars}</svg>`;
}
function rankCard(rows, fmt) {
  if (!rows.length) return '';
  const max = Math.max(...rows.map(r => r[1]), 1);
  return `<div class="card flush">${rows.map(([name, n, extra, color]) => `<div class="rank">${color ? `<span style="width:12px;height:12px;border-radius:3px;flex:none;background:${color}"></span>` : ''}<span class="nm">${esc(name)}</span><span class="meter"><i style="width:${Math.round(100 * n / max)}%"></i></span><span class="val">${fmt(n, extra)}</span></div>`).join('')}</div>`;
}
// The tape from the measuring keypad, with the line under the pointer in red and a readout of the exact spot
const fracPlain = x => { const a = Math.abs(x), ex = onGrid(a, 64), { w, n, d } = fracParts(ex ? a : Math.round(a * 32) / 32, ex ? 64 : 32); return `${ex ? '' : '≈ '}${x < -1e-9 ? '−' : ''}${w || !n ? w : ''}${w && n ? ' ' : ''}${n ? n + '/' + d : ''}″`; };
function tapeDraw(cv, v, ppi) {
  const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight; if (!W) return;
  cv.width = W * dpr; cv.height = H * dpr; const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const c = W / 2, RED = '#c0281e', on = onGrid(v, 16), label = fracPlain(v);
  g.font = '700 15px Archivo, sans-serif'; const pw = g.measureText(label).width + 22, py = H - 25;
  for (let k = Math.ceil((v - c / ppi) * 16); k <= (v + c / ppi) * 16; k++) {
    if (k < 0) continue;
    const x = c + (k / 16 - v) * ppi, lvl = k % 16 === 0 ? 4 : k % 8 === 0 ? 3 : k % 4 === 0 ? 2 : k % 2 === 0 ? 1 : 0, here = on && Math.abs(k / 16 - v) < 1e-9;
    const h = here ? Math.max(30, [8, 12, 17, 23, 32][lvl]) : [8, 12, 17, 23, 32][lvl];
    g.strokeStyle = here ? RED : '#1f2a23'; g.globalAlpha = here || lvl === 4 ? 1 : .78; g.lineWidth = here ? 3 : lvl >= 3 ? 1.8 : 1.2;
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); g.globalAlpha = 1;
    if (lvl === 4 && Math.abs(x - c) > pw / 2 + 12) { g.fillStyle = k / 16 % 12 === 0 && k ? '#b3261e' : '#1f2a23'; g.font = '700 16px Archivo, sans-serif'; g.textAlign = 'center'; g.fillText(String(k / 16), x, 50); }
  }
  if (!on) { g.strokeStyle = RED; g.lineWidth = 1.6; g.beginPath(); g.moveTo(c, 0); g.lineTo(c, 30); g.stroke(); }   // between lines: a hairline at the exact spot
  g.fillStyle = '#1f2a23'; g.beginPath(); g.roundRect ? g.roundRect(c - pw / 2, py, pw, 22, 11) : g.rect(c - pw / 2, py, pw, 22); g.fill();
  g.fillStyle = '#ffffff'; g.font = '700 15px Archivo, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, c, py + 11.5); g.textBaseline = 'alphabetic';
}
/* ---------- Shop calculator ---------- */
// Fractions in, fractions out: halve a board, split a span into thirds, add up a glue-up.
// Results show to the 32nd, the closest 16th on the tape, and the decimal and millimeters.
const TAPE_PPI = 96;   // pixels per inch on the calculator's tape
const CALC = { acc: null, op: null, st: null, typed: false, expr: [], result: null, six: false };
const calcBlank = () => ({ w: '0', n: 0, d: 16, dec: null });
const calcVal = st => (+st.w || 0) + (st.dec != null ? (st.dec ? +('0.' + st.dec) : 0) : (st.n ? st.n / st.d : 0));
// 6.71875 -> 6 23/32″, exact to the 64th; anything finer is rounded to the 32nd and marked ≈
function fracFine(x, unit = '″') {
  const neg = x < -1e-9; x = Math.abs(x);
  const exact = onGrid(x, 64), den = exact ? 64 : 32, { w, n, d } = fracParts(exact ? x : Math.round(x * 32) / 32, den);
  return `${exact ? '' : '≈ '}${neg ? '−' : ''}${w || !n ? w : ''}${n ? `<span class="fr${w ? '' : ' solo'}"><span class="nu">${n}</span><span class="sl">⁄</span><span class="de">${d}</span></span>` : ''}${unit}`;
}
function calcClosest16(x) {
  if (onGrid(Math.abs(x), 16)) return '';
  const a = Math.abs(x), lo = Math.floor(a * 16 + 1e-9) / 16, hi = lo + 1 / 16, sg = x < 0 ? '−' : '';
  if (Math.abs(a - (lo + 1 / 32)) < 1e-9) return `Right between ${sg}${fracHTML(lo)} and ${sg}${fracHTML(hi)} on the tape`;
  const near = Math.round(a * 16) / 16, off = Math.round((a - near) * 64);
  return `Closest 16th: ${sg}${fracHTML(near)}, ${off ? `${fracFine(Math.abs(off) / 64, '″')} ${off > 0 ? 'over' : 'under'}` : `a hair ${a > near ? 'over' : 'under'}`}`;
}
const calcOps = { '+': (a, b) => a + b, '−': (a, b) => a - b, '×': (a, b) => a * b, '÷': (a, b) => b === 0 ? NaN : a / b };
// a plain number when it is one (× 2), inches otherwise
const calcTerm = (x, op) => (op === '×' || op === '÷') && Number.isInteger(x) ? String(x) : fracFine(x);
VIEWS.calc = () => {
  setTop('Calculator');
  const c = CALC; c.st ||= calcBlank();
  S.calcHist ||= [];
  const v = $('#view');
  v.innerHTML = `<div class="calc">
    <div class="calc-disp"><div class="calc-expr" id="cx"></div><div class="calc-val" id="cv"></div><div class="calc-info" id="ci"></div></div>
    <div class="ruler calc-tape" id="ctape"><canvas></canvas><div class="mark"></div></div>
    <div class="calc-quick">${[['2', 'Half'], ['3', 'Third'], ['4', 'Quarter'], ['0.5', 'Double']].map(([k, l]) => `<button data-qd="${k}">${l}</button>`).join('')}</div>
    <div class="calc-kp" id="ck"></div>
    <div class="calc-go"><button class="btn" id="cac">Clear</button><div class="seg" id="cm"><button data-six="0">8ths</button><button data-six="1">16ths</button></div><button class="btn primary" id="ceq">=</button></div>
    <div class="sec">Recent</div><div class="card flush" id="chist"></div>
  </div>`;
  const FR8 = [[1, 8], [5, 8], [1, 4], [3, 4], [3, 8], [7, 8], [1, 2], [0, 0]], FR16 = [[1, 16], [9, 16], [3, 16], [11, 16], [5, 16], [13, 16], [7, 16], [15, 16]];
  const cur = () => c.typed ? calcVal(c.st) : c.result != null ? c.result : c.acc != null ? c.acc : calcVal(c.st);
  const keys = () => {
    const fr = c.six ? FR16 : FR8, dg = k => `<button data-k="${k}">${k}</button>`;
    const fk = i => { const [n, d] = fr[i]; if (!n) return `<button class="fn" data-f="0" aria-label="No fraction, whole inches"><span class="fn2">no<br>fraction</span></button>`; const on = c.typed && c.st.dec == null && c.st.n === n && c.st.d === d; return `<button class="fk ${on ? 'on' : ''}" data-f="${n}/${d}">${fracHTML(n / d, '')}</button>`; };
    const op = o => `<button class="op ${c.op === o && !c.typed ? 'on' : ''}" data-op="${o}">${o}</button>`;
    $('#ck').innerHTML = [[1, 2, 3, 0, 1, '÷'], [4, 5, 6, 2, 3, '×'], [7, 8, 9, 4, 5, '−']].map(r => dg(r[0]) + dg(r[1]) + dg(r[2]) + '<i class="div"></i>' + fk(r[3]) + fk(r[4]) + '<i class="div"></i>' + op(r[5])).join('')
      + `<button data-k=".">.</button>${dg(0)}<button class="fn" data-k="bk" aria-label="Backspace">⌫</button><i class="div"></i>${fk(6)}${fk(7)}<i class="div"></i>${op('+')}`;
    $$('#cm [data-six]').forEach(b => b.classList.toggle('on', +b.dataset.six === +c.six));
  };
  const show = () => {
    const err = c.result != null && !isFinite(c.result);
    $('#cx').innerHTML = c.expr.map((t, j) => typeof t === 'number' ? calcTerm(t, c.expr[j - 1]) : `<span class="o">${t}</span>`).join(' ') + (c.result != null && c.expr.length > 1 ? ' <span class="o">=</span>' : '') || '&nbsp;';
    const x = cur();
    $('#cv').innerHTML = err ? 'Can’t divide by 0' : c.typed && c.st.dec != null ? `${c.st.w || 0}.${c.st.dec}″` : fracFine(x);
    $('#cv').classList.toggle('res', c.result != null && !c.typed);
    $('#ci').innerHTML = err || !x ? '&nbsp;' : [calcClosest16(x), `${+x.toFixed(3)}″ · ${(x * 25.4).toFixed(1)} mm`].filter(Boolean).join('<br>');
    keys(); tapeDraw($('#ctape canvas'), err || !isFinite(x) ? 0 : Math.max(0, x), TAPE_PPI);
    $('#chist').innerHTML = S.calcHist.length ? S.calcHist.map((h, i) => `<button class="listrow" data-h="${i}"><div class="grow"><div class="s">${h.t.map((t, j) => typeof t === 'number' ? calcTerm(t, h.t[j - 1]) : t).join(' ')} =</div><div class="t">${fracFine(h.r)}</div></div><span class="chip">Use</span></button>`).join('') : '<div class="listrow muted">Your last few answers show up here</div>';
    $$('[data-h]', v).forEach(b => b.onclick = () => { const h = S.calcHist[+b.dataset.h]; Object.assign(c, { acc: null, op: null, st: calcBlank(), typed: false, expr: [], result: h.r }); show(); scrollTo({ top: 0, behavior: 'smooth' }); });
  };
  const remember = (t, r) => { if (!isFinite(r)) return; S.calcHist.unshift({ t, r: +r.toFixed(6) }); S.calcHist = S.calcHist.slice(0, 8); save(); };
  // finish whatever is pending and return the value on screen
  const settle = () => {
    if (c.op && c.typed) { const b = calcVal(c.st), r = calcOps[c.op](c.acc, b); c.expr.push(b); remember([...c.expr], r); c.result = r; c.acc = null; c.op = null; c.typed = false; c.st = calcBlank(); return r; }
    if (c.op && !c.typed) { c.expr.pop(); c.op = null; c.result = c.acc; c.acc = null; return c.result; }
    return cur();
  };
  $('#ck').onclick = e => {
    const b = e.target.closest('button'); if (!b) return; haptic(4);
    const k = b.dataset.k, f = b.dataset.f, o = b.dataset.op;
    if (o) {
      if (c.result != null && !isFinite(c.result)) return;
      if (c.op && !c.typed) { c.op = o; c.expr[c.expr.length - 1] = o; return show(); }
      const x = c.op ? calcOps[c.op](c.acc, calcVal(c.st)) : cur();
      if (c.op) { c.expr.push(calcVal(c.st)); } else c.expr = [x];
      if (!isFinite(x)) { c.result = x; c.op = null; c.typed = false; return show(); }
      c.acc = x; c.op = o; c.expr.push(o); c.typed = false; c.result = null; c.st = calcBlank(); return show();
    }
    if (!c.typed && !c.op) { c.expr = []; c.result = null; }   // a new number after an answer starts fresh
    if (!c.typed) { c.st = calcBlank(); c.typed = true; }
    const st = c.st;
    if (k === 'bk') { if (st.dec != null) { if (st.dec) st.dec = st.dec.slice(0, -1); else st.dec = null; } else if (st.n) st.n = 0; else st.w = st.w.slice(0, -1) || '0'; }
    else if (k === '.') { if (st.dec == null) { st.dec = ''; st.n = 0; } }
    else if (k !== undefined) { if (st.dec != null) { if (st.dec.length < 4) st.dec += k; } else if (st.w.length < 4) st.w = st.w === '0' ? k : st.w + k; }
    else if (f !== undefined) { st.dec = null; if (f === '0') st.n = 0; else { const [n, d] = f.split('/').map(Number); st.n = n; st.d = d; } }
    show();
  };
  $$('[data-qd]', v).forEach(b => b.onclick = () => {
    const x = settle(); if (!isFinite(x)) return show();
    const k = +b.dataset.qd, r = x / k, t = k < 1 ? [x, '×', 2] : [x, '÷', k];
    c.expr = t; c.result = r; c.acc = null; c.op = null; c.typed = false; c.st = calcBlank(); remember(t, r); haptic(8); show();
  });
  $('#ceq').onclick = () => { if (c.op && c.typed) { settle(); show(); } };
  $('#cac').onclick = () => { Object.assign(c, { acc: null, op: null, st: calcBlank(), typed: false, expr: [], result: null }); show(); };
  $$('#cm [data-six]').forEach(b => b.onclick = () => { c.six = !!+b.dataset.six; show(); });
  // Drag the tape to dial in a measurement: it snaps line to line, buzzing a little harder on each inch
  const tp = $('#ctape'); let drag = null;
  tp.onpointerdown = e => { tp.setPointerCapture(e.pointerId); const x = cur(); drag = { x: e.clientX, v: isFinite(x) ? Math.max(0, x) : 0 }; };
  tp.onpointermove = e => {
    if (!drag) return;
    const nv = Math.max(0, Math.min(999, Math.round((drag.v - (e.clientX - drag.x) / TAPE_PPI) * 16) / 16));
    if (c.typed && Math.abs(nv - calcVal(c.st)) < 1e-9) return;
    if (!c.typed && Math.abs(nv - drag.v) < 1e-9 && Math.abs(e.clientX - drag.x) < 3) return;
    if (!c.typed && !c.op) { c.expr = []; c.result = null; }
    const q = fracParts(nv, 16); c.st = { w: String(q.w), n: q.n, d: q.d, dec: null }; c.typed = true;
    haptic(onGrid(nv, 1) ? 14 : 4); show();
  };
  tp.onpointerup = tp.onpointercancel = () => { drag = null; };
  show();
};

VIEWS.shop = () => {
  setTop('Shop', `<button class="icon" id="sCalc" aria-label="Calculator">${ICON.calc}</button>`); $('#sCalc').onclick = () => go('calc');
  const v = $('#view'), now = new Date(), yr = String(now.getFullYear());
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
  const soldAll = S.pieces.filter(p => p.status === 'sold');
  const inRange = p => shopRange === 'all' ? true : shopRange === 'year' ? (p.soldDate || '').startsWith(yr) : ym(p.soldDate) >= months[0];
  const sold = soldAll.filter(inRange), priced = sold.filter(p => num$(p.price) != null);
  const total = priced.reduce((a, p) => a + num$(p.price), 0), avg = priced.length ? total / priced.length : null;
  const withCost = priced.map(p => ({ p, c: woodCost(p) })).filter(x => x.c), profit = withCost.reduce((a, x) => a + num$(x.p.price) - x.c.v, 0);
  const building = S.pieces.filter(p => p.status === 'building'), ready = S.pieces.filter(p => p.status === 'available');
  const asking = ready.reduce((a, p) => a + (num$(p.price) || 0), 0);
  const byType = {}; sold.forEach(p => { const k = typeName(p); byType[k] ||= [0, 0]; byType[k][0]++; byType[k][1] += num$(p.price) || 0; });
  const byWood = {}; sold.forEach(p => uniqWoods(p.woods).forEach(w => { byWood[w.id] ||= 0; byWood[w.id]++; }));
  const recent = [...soldAll].sort((a, b) => (b.soldDate || '').localeCompare(a.soldDate || '')).slice(0, 5);
  const rangeName = { year: `in ${yr}`, '12': 'in the last 12 months', all: 'all time' }[shopRange];
  const g = S.settings.gh, bl = blades(), hasKnives = S.types.some(t => t.id === 'knife');
  v.innerHTML = `
    <div class="filters">${[['year', 'This year'], ['12', 'Last 12 months'], ['all', 'All time']].map(([k, l]) => `<button data-r="${k}" class="${shopRange === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="stats">
      <div class="stat big">${sold.length ? `<div><b>${fmt$(total)}</b><span>sales ${rangeName}</span></div>` : `<div><b class="quiet">No sales yet</b><span>${rangeName === 'all time' ? 'Mark a piece sold and it counts here' : rangeName}</span></div>`}${sold.length ? `<div class="side">${sold.length} sold${avg != null ? `<br>${fmt$(avg)} average` : ''}</div>` : ''}</div>
      ${soldAll.length ? `<div class="stat"><b>${withCost.length ? fmt$(profit) : '—'}</b><span>${withCost.length ? `profit on ${withCost.length} with a wood cost` : 'profit, once pieces have a wood cost'}</span></div>` : ''}
      <div class="stat"><b>${ready.length}</b><span>finished${asking ? `, ${fmt$(asking)} asking` : ''}</span></div>
      <div class="stat"><b>${building.length}</b><span>on the bench</span></div>
      <div class="stat"><b>${S.pieces.length}</b><span>pieces logged</span></div>
      ${hasKnives ? `<button class="stat tap ${bl && bl.low ? 'low' : ''}" id="blades"><div class="grow">${bl ? `<b>${bl.left}</b><span>${bl.left === 1 ? 'blade' : 'blades'}${bl.ordered ? `, ordered ${shortDate(bl.ordered)}` : bl.low && bl.left ? ', running low' : ' left'}</span>` : '<b class="quiet">Blades</b><span>Count them once, and Bench keeps track</span>'}</div>${ICON.chev}</button>` : ''}
    </div>
    ${soldAll.some(p => ym(p.soldDate) >= months[0]) ? `<div class="chart"><div class="ttl">Sales by month <span id="cpick">Tap a month</span></div>${salesChart(soldAll, months)}</div>` : ''}
    ${sold.length ? `<div class="sec">What sells</div>${rankCard(Object.entries(byType).sort((a, b) => b[1][0] - a[1][0]).map(([k, [n, $]]) => [k, n, $]), (n, $) => `${n} sold${$ ? `, ${fmt$($)}` : ''}`)}
      <div class="sec">Woods in sold pieces</div>${rankCard(Object.entries(byWood).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id, n]) => [woodName(id), n, 0, (woodById(id) || {}).color]), n => `${n} piece${n > 1 ? 's' : ''}`)}` : `<p class="note" style="margin-top:14px">Mark a piece sold and add its price, and the numbers here fill in.</p>`}
    ${recent.length ? `<div class="sec">Recent sales</div><div class="card flush">${recent.map(p => `<button class="listrow" data-id="${p.id}"><div class="grow"><div class="t"><span class="serial">No. ${pad(p.no)}</span> <span style="font-weight:450">${esc(typeName(p))}</span></div><div class="s">${esc([p.soldTo, p.soldDate ? new Date(p.soldDate + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''].filter(Boolean).join(', '))}</div></div><b>${num$(p.price) != null ? fmt$(num$(p.price)) : ''}</b></button>`).join('')}</div>` : ''}
    <div class="group-h">Settings</div>
    <div class="card flush">
      ${[['setProfile', ICON.user, 'You and your shop', [S.settings.shop || S.settings.maker, S.settings.email].filter(Boolean).join(', ')],
        ['setStory', ICON.globe, 'Story page and QR codes', ghOn() ? (S.settings.pageUrl || '').replace(/^https:\/\//, '') : S.settings.pageUrl ? 'Your own web address' : 'Not set up yet'],
        ['setListing', ICON.tag, 'Listings', 'Your town, listing ending, batch post lines'],
        ['setTypes', ICON.shapes, 'Item types', `${S.types.length} types, ${S.kinds.length} kitchen tool kinds`],
        ['setFinishes', ICON.drop, 'Finishes', S.finishes.map(f => f.name).join(', ')],
        ['setLook', ICON.sun, 'Look', { auto: 'Match phone', light: 'Light', dark: 'Dark' }[S.settings.theme || 'auto']],
        ['setBackup', ICON.save, 'Backup and computer', S.settings.lastBackup ? `Last backup ${new Date(S.settings.lastBackup).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : 'No backup yet']
      ].map(([view, ic, t, s]) => `<button class="link" data-go="${view}"><span class="ic">${ic}</span><div class="grow"><div class="t">${t}</div><div class="s">${esc(s || '')}</div></div>${ICON.chev}</button>`).join('')}
    </div>
    <p class="note center" style="margin-top:26px">Bench ${APP_VERSION}</p><div style="height:20px"></div>`;
  $$('[data-r]', v).forEach(b => b.onclick = () => { shopRange = b.dataset.r; render(); });
  $('#blades')?.addEventListener('click', bladesSheet);
  $$('[data-id]', v).forEach(b => b.onclick = () => go('piece', { id: b.dataset.id }));
  $$('[data-go]', v).forEach(b => b.onclick = () => go(b.dataset.go));
  $$('.cbar', v).forEach(bar => bar.onclick = () => {
    const [y, m] = bar.dataset.m.split('-'), n = soldAll.filter(p => ym(p.soldDate) === bar.dataset.m).length;
    $('#cpick').textContent = `${MONTHS[+m - 1]} ${y}: ${fmt$(+bar.dataset.v)}${n ? `, ${n} sold` : ''}`;
    $$('.cbar path', v).forEach(x => x.style.opacity = x.closest('.cbar') === bar ? 1 : .45);
  });
};
// Settings pages, one subject each
VIEWS.setProfile = () => {
  setTop('You and your shop');
  const st = S.settings, v = $('#view');
  v.innerHTML = `
    <div class="tray" style="margin-top:4px"><div class="tray-h">Shop logo</div>
      ${logoSrc() ? `<div class="logocard"><img src="${esc(logoSrc())}" alt="Shop logo"></div>` : '<p class="note" style="margin-top:-6px">Add your logo and it goes on QR tags, cards and the story page customers see.</p>'}
      <div class="row" style="margin-top:12px"><button class="btn small" id="logoPick">${logoSrc() ? 'Change logo' : 'Add a logo'}</button>${logoSrc() ? '<button class="btn small" id="logoRm">Remove</button>' : ''}</div></div>
    <div class="tray"><label class="f" style="margin-top:0">Your name <span>Signs each story</span></label><input id="maker" value="${esc(st.maker)}">
      <label class="f">Shop name</label><input id="shop" value="${esc(st.shop)}" placeholder="Leave blank to use your name">
      <label class="f">Email <span>On cards and the story page's contact button</span></label><input id="email" type="email" inputmode="email" value="${esc(st.email || '')}" placeholder="you@example.com">
      <div class="row"><div><label class="f">${S.pieces.length ? 'Next piece number' : 'First piece number'}</label><input id="nextNo" inputmode="numeric" value="${S.pieces.length ? nextNo() : st.nextNumber}" ${S.pieces.length ? 'disabled' : ''}></div><div><label class="f">Usual finish</label><select id="dfin">${S.finishes.map(f => `<option ${f.name === st.defaultFinish ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select></div></div>
      <p class="note">New pieces take the number after your highest one, so deleting a test piece gives its number back.</p></div>`;
  const bind = (sel, key, num) => $(sel).onchange = () => { st[key] = num ? (parseInt($(sel).value) || st[key]) : $(sel).value.trim(); save(); autoPublish(5000); };
  bind('#email', 'email'); bind('#maker', 'maker'); bind('#shop', 'shop'); bind('#nextNo', 'nextNumber', true); bind('#dfin', 'defaultFinish');
  $('#logoPick').onclick = async () => { const [f] = await pickFiles('image/*'); if (!f) return; try { st.logo = await logoFromFile(f); save(); autoPublish(3000); render(); toast('Logo saved'); } catch (e) { toast('Could not find a logo in that picture'); } };
  $('#logoRm')?.addEventListener('click', () => { const was = st.logo; st.logo = ''; save(); render(); toast('Logo removed', { action: 'Undo', onAction: () => { st.logo = was; save(); render(); } }); });
};
VIEWS.setStory = () => {
  setTop('Story page and QR codes');
  const st = S.settings, v = $('#view');
  v.innerHTML = ghOn() ? `
    <div class="tray" style="margin-top:4px"><div class="tray-h">Your story page</div>
      <p class="note" style="margin:-6px 0 10px">Connected. Each piece goes online by itself, and the page updates itself after app updates.</p>
      <div class="pagechip">${esc(st.pageUrl.replace(/^https:\/\//, ''))}</div>
      <p class="note" id="gsVer" style="margin:10px 0 0">Page on your site: version ${esc((st.gh.pageVer || '').split(':')[0] || 'not uploaded yet')}. This app is ${esc(APP_VERSION)}.</p>
      <div class="row" style="margin-top:12px"><button class="btn small" id="gsOpen">Open page</button><button class="btn small" id="gsUpd">Update now</button></div></div>
    <button class="btn wide danger" id="gsOff" style="margin-top:20px">Disconnect the story page</button>`
    : `<div class="tray" style="margin-top:4px"><div class="tray-h">Set up your story page</div>
      <p class="note" style="margin:-6px 0 12px">QR codes open a page with the piece and its story. Set it up once and Bench takes care of it from then on.</p>
      <button class="btn primary wide" id="gsSet">Set up story page</button>
      <details class="adv"><summary>Use my own web address instead</summary>
      <p class="note">The piece details ride inside the QR link, so the codes are busier. Upload the file yourself, and again after app updates.</p>
      <label class="f">Page address</label><input id="purl" value="${esc(st.pageUrl)}" placeholder="https://…" inputmode="url">
      <button class="btn wide" id="getPage" style="margin-top:12px">Save the story page file</button></details></div>`;
  const sw = (key, t, sub) => `<button class="swrow" data-sw="${key}"><div class="grow"><div class="t">${t}</div><div class="s">${sub}</div></div><span class="switch ${st[key] !== false ? 'on' : ''}"><i></i></span></button>`;
  v.insertAdjacentHTML('beforeend', `<div class="tray" style="margin-top:16px"><div class="tray-h">What every story says</div>
    ${sw('promiseWood', 'No stains or dyes', 'Every color is the natural color of the wood')}
    ${sw('promiseFood', '100% food safe', 'Only on pieces with a food-safe finish')}
    ${sw('pagePhoto', 'Main photo on the story page', 'The finished photo you picked leads the page')}
    <p class="note" style="margin:8px 0 0">These show in new stories, listings and on the story page. Sold pieces keep the story they sold with.</p></div><div style="height:24px"></div>`);
  $$('[data-sw]', v).forEach(b => b.onclick = () => { const k = b.dataset.sw; st[k] = st[k] === false; save(); autoPublish(8000); render(); });
  $('#gsSet')?.addEventListener('click', () => pageSetupSheet(() => render()));
  $('#purl')?.addEventListener('change', () => { st.pageUrl = $('#purl').value.trim(); save(); });
  $('#gsOpen')?.addEventListener('click', () => openUrl(st.pageUrl));
  $('#gsUpd')?.addEventListener('click', async () => {
    st.gh.pageVer = ''; toast('Updating the page…');
    try { await publishPieces(S.pieces.filter(p => p.pubId && p.pubHash !== pubHash(p))); toast('Updated. Give it a minute or two, then close the page and open it again.'); render(); }
    catch (e) { toast(e.status === 401 ? 'The GitHub code stopped working. Disconnect and set it up again.' : 'Couldn’t update (no internet?). Try again later.'); }
  });
  $('#gsOff')?.addEventListener('click', () => confirmSheet('Disconnect the story page?', 'Disconnect', () => { const was = st.gh, url = st.pageUrl; st.gh = null; st.pageUrl = ''; save(); render(); toast('Disconnected', { action: 'Undo', onAction: () => { st.gh = was; st.pageUrl = url; save(); render(); } }); }, 'QR codes you already printed keep working. New ones use long links until you set it up again.'));
  $('#getPage')?.addEventListener('click', async () => { saveFile(await storyPageHtml(), 'index.html', 'text/html'); });
};
VIEWS.setListing = () => {
  setTop('Listings');
  const st = S.settings, v = $('#view');
  v.innerHTML = `<div class="tray" style="margin-top:4px"><label class="f" style="margin-top:0">Your town <span>Goes in every listing and batch post</span></label><input id="larea" value="${esc(st.area || '')}" placeholder="Pioneer"></div>
    <div class="tray"><div class="tray-h">One piece at a time</div><label class="f" style="margin-top:0">End of every listing</label><textarea id="lend" style="min-height:90px">${esc(st.listingEnd)}</textarea>
    <p class="note">Open a piece and tap Listing to copy it into Facebook Marketplace.</p></div>
    <div class="tray"><div class="tray-h">Batch post</div><label class="f" style="margin-top:0">Top</label><textarea id="lbTop" style="min-height:80px">${esc(st.batchTop ?? BATCH_TOP)}</textarea>
    <label class="f">Bottom</label><textarea id="lbEnd" style="min-height:80px">${esc(st.batchEnd ?? BATCH_END)}</textarea></div>`;
  $('#lend').onchange = () => { st.listingEnd = $('#lend').value.trim(); save(); };
  $('#lbTop').onchange = () => { st.batchTop = $('#lbTop').value.trim(); save(); };
  $('#lbEnd').onchange = () => { st.batchEnd = $('#lbEnd').value.trim(); save(); };
  $('#larea').onchange = () => { st.area = $('#larea').value.trim(); save(); };
};
VIEWS.setTypes = () => {
  setTop('Item types');
  const v = $('#view');
  v.innerHTML = `<div class="card flush" style="margin-top:4px">${S.types.map(t => `<button class="listrow" data-type="${t.id}"><div class="grow"><div class="t">${esc(t.name)}</div><div class="s">${t.board ? 'Board designer and cut list' : t.bowl ? 'Bowl designer and cut list' : t.slots.length ? esc(t.slots.map(s => s.name).join(' + ')) : 'No templates'}${t.join === 'dovetail' ? ', dovetailed' : ''}</div></div>${ICON.chev}</button>`).join('')}
      <button class="listrow add" id="addType">+ Add an item type</button></div>
    <div class="sec">Kitchen tool kinds <span class="small muted">named by the head you pick</span></div>
    <div class="card flush">${S.kinds.map((k, i) => `<button class="listrow" data-kind="${i}"><div class="grow"><div class="t">${esc(k.name)}</div><div class="s">${esc(k.care)}</div></div>${ICON.chev}</button>`).join('')}
      <button class="listrow add" id="addKind">+ Add a kind</button></div><div style="height:20px"></div>`;
  $$('[data-type]', v).forEach(b => b.onclick = () => go('editType', { id: b.dataset.type }));
  $('#addType').onclick = () => go('editType', {});
  $$('[data-kind]', v).forEach(b => b.onclick = () => kindSheet(+b.dataset.kind));
  $('#addKind').onclick = () => newKindSheet(() => render());
};
VIEWS.setFinishes = () => {
  setTop('Finishes');
  const v = $('#view');
  v.innerHTML = `<div class="card flush" style="margin-top:4px">${S.finishes.map((f, i) => `<button class="listrow" data-fin="${i}"><div class="grow"><div class="t">${esc(f.name)}</div><div class="s">${esc(f.story || 'Nothing in the story')}</div></div>${ICON.chev}</button>`).join('')}
    <button class="listrow add" id="addFin">+ Add a finish</button></div><p class="note">The line under each finish goes into the story of every piece finished with it.</p>`;
  $$('[data-fin]', v).forEach(b => b.onclick = () => finishSheet(+b.dataset.fin));
  $('#addFin').onclick = () => finishSheet(-1);
};
VIEWS.setLook = () => {
  setTop('Look');
  const st = S.settings, v = $('#view'), cur = st.theme || 'auto';
  v.innerHTML = `<div class="tray" style="margin-top:4px"><div class="tray-h">Light or dark</div>
      <div class="seg" id="thm">${[['auto', 'Match phone'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => `<button data-th="${k}" class="${cur === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <p class="note">Match phone follows your phone's dark mode setting.</p></div>
    <div class="tray"><button class="swrow" id="grainTog" style="padding:2px"><div class="grow"><div class="t">Wood grain in drawings</div><div class="s">Turn off to make long lists draw faster</div></div><span class="switch ${GR.on ? 'on' : ''}"><i></i></span></button></div>`;
  $$('[data-th]', v).forEach(b => b.onclick = () => { st.theme = b.dataset.th; save(); applyTheme(); render(); });
  $('#grainTog').onclick = () => { GR.on = !GR.on; st.grain = GR.on; save(); render(); };
};
VIEWS.setBackup = () => {
  setTop('Backup and computer');
  const st = S.settings, v = $('#view');
  v.innerHTML = `<div class="tray" style="margin-top:4px"><div class="tray-h">Backup</div>
      <p class="note" style="margin:-6px 0 12px">A backup is one file with every piece, project, template file and photo. It goes to your Downloads folder. Keep a copy somewhere safe, like Google Drive.</p>
      <div class="row"><button class="btn primary" id="bk">Back up now</button><button class="btn" id="rs">Restore</button></div>
      ${st.lastBackup ? `<p class="note">Last backup ${new Date(st.lastBackup).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}.</p>` : ''}</div>
    ${ghOn() ? `<div class="tray"><div class="tray-h">Your computer</div><p class="note" style="margin:-6px 0 10px">Bench keeps your phone and computer in step through your private GitHub. Open the link once on the computer.</p>
      <div class="row">${bridge ? '<button class="btn small" id="cpSend">Send link to myself</button>' : ''}<button class="btn small" id="cpCopy">Copy link</button></div>
      <p class="note" id="syStat" style="margin-top:12px"></p><button class="btn small" id="syNow">Sync now</button></div>` : ''}`;
  $('#bk').onclick = async () => { await backup(); render(); }; $('#rs').onclick = restore;
  if (ghOn()) {
    syShow();
    $('#cpSend')?.addEventListener('click', () => bridge.shareText(computerLink(), 'Bench on my computer'));
    $('#cpCopy')?.addEventListener('click', async () => { try { bridge ? bridge.copyText(computerLink()) : await navigator.clipboard.writeText(computerLink()); toast('Link copied'); } catch (e) { toast('Could not copy'); } });
    $('#syNow')?.addEventListener('click', async () => { $('#syStat').textContent = 'Syncing…'; await syncNow(); syShow(); });
  }
};
function kindSheet(i) {
  const k = S.kinds[i];
  openSheet(`<h2>${esc(k.name)}</h2><label class="f">Name</label><input id="kn" value="${esc(k.name)}"><label class="f">Care instructions</label><textarea id="kc" style="min-height:110px">${esc(k.care)}</textarea>
    <button class="btn primary wide" id="kok" style="margin-top:16px">Save</button>`);
  $('#kok').onclick = () => { k.name = $('#kn').value.trim() || k.name; k.care = $('#kc').value.trim(); save(); closeSheet(); render(); };
}
function finishSheet(i) {
  const f = i >= 0 ? S.finishes[i] : { name: '', story: '' };
  openSheet(`<h2>${i >= 0 ? 'Edit finish' : 'New finish'}</h2><label class="f">Name</label><input id="fn" value="${esc(f.name)}"><label class="f">Story line</label><textarea id="fs" style="min-height:90px">${esc(f.story)}</textarea>
    <button class="swrow" id="ffs" style="margin-top:6px"><div class="grow"><div class="t">Food safe</div><div class="s">Stories, listings and the story page say so</div></div><span class="switch ${finishFoodSafe(f.name) ? 'on' : ''}"><i></i></span></button>
    <div class="row" style="margin-top:16px">${i >= 0 ? '<button class="btn danger" id="fd">Delete</button>' : ''}<button class="btn primary" id="fok">Save</button></div>`);
  $('#fok').onclick = () => { const n = $('#fn').value.trim(); if (!n) return toast('Name it'); const nf = { name: n, story: $('#fs').value.trim(), foodSafe: $('#ffs .switch').classList.contains('on') }; if (i >= 0) S.finishes[i] = nf; else S.finishes.push(nf); save(); closeSheet(); render(); };
  $('#ffs').onclick = () => $('#ffs .switch').classList.toggle('on');
  $('#fd')?.addEventListener('click', () => { S.finishes.splice(i, 1); save(); closeSheet(); render(); });
}
VIEWS.editType = ({ id }, frame) => {
  const ex = S.types.find(t => t.id === id);
  const t = frame.draft ||= ex ? structuredClone(ex) : { id: 't-' + uid(), name: '', noun: '', slots: [], join: 'none', build: '', care: CARE.board };
  setTop(ex ? t.name : 'New item type', `<button class="btn small primary" id="st">Save</button>`, true);
  const v = $('#view'), used = S.pieces.some(p => p.type === t.id);
  v.innerHTML = `
    <div class="tray"><label class="f" style="margin-top:0">Name</label><input id="tn" value="${esc(t.name)}" placeholder="e.g. Charcuterie board">
    <label class="f">In a sentence it's a…</label><input id="tno" value="${esc(t.noun)}" placeholder="e.g. board">
    <label class="f">Usual price <span>New ones start at this</span></label><input id="tpr" inputmode="decimal" value="${esc(t.price || '')}" placeholder="e.g. 50">
    <label class="f">How it's made</label>
    <div class="seg" id="tk"><button data-tk="tpl" class="${!t.board ? 'on' : ''}">From templates</button><button data-tk="board" class="${t.board ? 'on' : ''}">Board (no template)</button></div></div>
    <div class="tray" id="slotBox" ${t.board ? 'hidden' : ''}>
    <div class="tray-h">Template parts</div>
    <div class="card flush">${t.slots.map((s, i) => `<div class="listrow"><div class="grow"><input data-sn="${i}" value="${esc(s.name)}" style="margin-bottom:8px">
      <select data-sg="${i}">${liveGroups().map(g => `<option value="${g.id}" ${g.id === s.group ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}<option value="+">+ New group…</option></select></div>
      <button class="icon" data-sx="${i}" aria-label="Remove">${ICON.trash}</button></div>`).join('')}
      <button class="listrow add" id="addSlot">+ Add a part (handle, head, arm…)</button></div>
    <label class="f">How parts go together</label>
    <div class="seg" id="join"><button data-j="none" class="${t.join !== 'dovetail' ? 'on' : ''}">Side by side</button><button data-j="dovetail" class="${t.join === 'dovetail' ? 'on' : ''}">Dovetail joined</button></div></div>
    <div class="tray"><label class="f" style="margin-top:0">How it's made <span>(goes in the story)</span></label><textarea id="tb">${esc(t.build)}</textarea>
    <label class="f">Care instructions</label><textarea id="tc">${esc(t.care)}</textarea>
    ${t.byKind ? '<p class="note">Kitchen tools take their name and care from the head you pick. Edit those under Head kinds.</p>' : ''}</div>
    ${ex && !used ? `<button class="btn wide danger" id="dt" style="margin-top:24px">Remove this type</button>` : ex ? `<p class="note center" style="margin-top:24px">${S.pieces.filter(p => p.type === t.id).length} of your pieces use this type, so it can't be removed yet.</p>` : ''}<div style="height:30px"></div>`;
  const read = () => { t.name = $('#tn').value.trim(); t.noun = $('#tno').value.trim(); t.price = $('#tpr').value.replace(/[^\d.]/g, ''); $$('[data-sn]', v).forEach(i => t.slots[+i.dataset.sn].name = i.value.trim() || 'Part'); t.build = $('#tb').value.trim(); t.care = $('#tc').value.trim(); };
  $$('[data-tk]', v).forEach(b => b.onclick = () => { read(); t.board = b.dataset.tk === 'board'; if (t.board) { t.slots = []; t.join = 'none'; } render(); });
  $$('[data-sg]', v).forEach(sel => sel.onchange = () => {
    const i = +sel.dataset.sg;
    if (sel.value === '+') {
      read();
      openSheet(`<h2>New template group</h2><label class="f">Name</label><input id="gn" placeholder="e.g. Board handles"><label class="f">Code prefix</label><input id="gp" placeholder="e.g. B"><button class="btn primary wide" id="gok" style="margin-top:16px">Add group</button>`);
      $('#gok').onclick = () => { const n = $('#gn').value.trim(); if (!n) return toast('Name it'); const gid = 'g-' + uid(); S.groups.push({ id: gid, name: n, prefix: $('#gp').value.trim().toUpperCase() }); save(); t.slots[i].group = gid; closeSheet(); render(); };
    } else t.slots[i].group = sel.value;
  });
  $$('[data-sx]', v).forEach(b => b.onclick = () => { read(); t.slots.splice(+b.dataset.sx, 1); render(); });
  $('#addSlot').onclick = () => { read(); t.slots.push({ name: t.slots.length ? 'Part ' + (t.slots.length + 1) : 'Handle', group: S.groups[0].id }); render(); };
  $$('[data-j]', v).forEach(b => b.onclick = () => { t.join = b.dataset.j; $$('[data-j]', v).forEach(x => x.classList.toggle('on', x === b)); });
  $('#st').onclick = () => {
    read(); if (!t.name) return toast('Give it a name');
    t.noun ||= t.name.toLowerCase();
    const i = S.types.findIndex(x => x.id === t.id); if (i >= 0) S.types[i] = t; else S.types.push(t);
    save(); stack.pop();
    const prev = stack[stack.length - 1]; if (prev?.view === 'editPiece' && prev.draft && i < 0) prev.draft.type = t.id;
    render(true);
  };
  $('#dt')?.addEventListener('click', () => confirmSheet(`Remove ${t.name}?`, 'Remove', () => { const gone = S.types.find(x => x.id === t.id); S.types = S.types.filter(x => x.id !== t.id); save(); stack.pop(); render(true); toast(`Removed ${t.name}`, { action: 'Undo', onAction: () => { if (!S.types.some(x => x.id === gone.id)) S.types.push(gone); save(); render(true); } }); }, 'You can undo this right after.'));
};

/* ---------- Backup ---------- */
async function backup() {
  // Every photo the app keeps (pieces, progress shots, projects) and every template file you imported
  const ids = new Set();
  S.pieces.forEach(p => [...(p.photos || []), ...(p.buildPhotos || []).map(b => b.id)].forEach(id => ids.add(id)));
  (S.projects || []).forEach(q => (q.photos || []).forEach(id => ids.add(id)));
  S.templates.forEach(t => ids.add('stl:' + t.id));
  const photos = {};
  for (const id of ids) { const d = await photoGet(id); if (d) photos[id] = d; }
  const state = clone(S); if (state.settings.gh) state.settings.gh = { ...state.settings.gh };
  saveFile(JSON.stringify({ app: 'bench', version: 3, saved: new Date().toISOString(), state, photos }), `bench-backup-${today()}.json`, 'application/json');
  S.settings.lastBackup = Date.now(); save();
}
async function restore() {
  const [f] = await pickFiles('application/json,.json'); if (!f) return;
  let data; try { data = JSON.parse(await readText(f)); } catch (e) { return toast('That file is not a Bench backup'); }
  if (data.app !== 'bench' || !data.state) return toast('That file is not a Bench backup');
  confirmSheet(`Replace everything with this backup (${data.state.pieces?.length || 0} pieces)?`, 'Restore', async () => {
    for (const [id, d] of Object.entries(data.photos || {})) await photoPut(id, d);
    localStorage.setItem(KEY, JSON.stringify(data.state)); load(); toast('Restored'); switchTab('pieces');
  });
}

/* ---------- Boot ---------- */
$('#backBtn').onclick = () => back();
$$('#tabs button').forEach(b => b.onclick = () => { if (b.dataset.tab === tab && stack.length === 1) return scrollTo({ top: 0, behavior: 'smooth' }); switchTab(b.dataset.tab); });
$('#sheet').onclick = e => { if (e.target.id === 'sheet') closeSheet(); };
load();
applyTheme();
switchTab('pieces');
// After an app update, quietly refresh the online story page so new pieces draw right
if (ghOn()) setTimeout(() => autoPublish(), 5000);
