/* wildcards-ui.js — style templates and wildcard lists for the Ideogrammar editor.
 *
 * Loaded after the main inline script, so it can use its globals (state,
 * render, proposeChange, …). The engine is wildcards.js (window.WC); the
 * starter pack is wildcards-data.js.
 *
 *  • Fields: any text field (high-level, style, background, element desc / text /
 *    font / style fields) may contain wildcard syntax. Rolling resolves it; the
 *    source text is kept (state.wild.src / el.wild.src) so the field stays live.
 *  • Roll all = new seed (locked picks stay). Roll selected / one field / one
 *    pick = bump a salt, so every other pick stays the same.
 *  • Storage: built-in lists/templates/rules overlaid by user edits in
 *    localStorage, optionally synced with a wildcards/ folder via comfy_proxy.py.
 */
"use strict";

/* ------------------------------------------------------------------ */
/*  Small helpers                                                     */
/* ------------------------------------------------------------------ */
function wcEl(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "style" && typeof v === "object") Object.assign(e.style, v);
    else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v);
    else if (k === "html") e.innerHTML = v;
    else if (k in e && typeof v !== "string") e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) e.append(k.nodeType ? k : String(k));
  return e;
}
const wcStop = e => e.stopPropagation();   // keep canvas shortcuts out of text inputs
function wcLoad(key, def) { try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? def : v; } catch (_) { return def; } }
function wcSave(key, v) {
  try { localStorage.setItem(key, JSON.stringify(v)); return true; }
  catch (err) { toast("Browser storage is full — export your wildcards or sync them to a folder (" + (err.name || "error") + ")", "bad"); return false; }
}
// Escape plain text so wildcard syntax inside it is kept literally.
function wcEsc(s) { return String(s || "").replace(/[{}|\\]/g, "\\$&").replace(/\$\{/g, "\\${").replace(/__/g, "\\__"); }
function wcShort(s, n = 80) { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; }
function wcDownloadBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ------------------------------------------------------------------ */
/*  Store: built-ins + user overlay                                   */
/* ------------------------------------------------------------------ */
const WCS_LISTS_KEY = "ideogrammar.wildcards";        // { name: { text, opts, updatedAt, deleted? } }
const WCS_TPL_KEY = "ideogrammar.styleTemplates";     // { id: { ...template, updatedAt } | { deleted, updatedAt } }
const WCS_RULES_KEY = "ideogrammar.wcRules";          // { rules: [...], updatedAt }
const WCS_SYNC_KEY = "ideogrammar.wcSync";            // { auto, lastSync, known: { path: mtime } }
const WCS_AUTOROLL_KEY = "ideogrammar.wcAutoRoll";
const WCS_GENTPL_KEY = "ideogrammar.genStyleTpl";
const WCS_LISTCATS_KEY = "ideogrammar.listCategories";   // list categories made by hand (kept even while empty)
const WCS_LISTCOLLAPSE_KEY = "ideogrammar.listCollapsed"; // folded categories in the list manager
const WCS_TPLCATS_KEY = "ideogrammar.tplCategories";      // template categories made by hand (kept even while empty)

let wcListOverlay = wcLoad(WCS_LISTS_KEY, {});
let wcTplOverlay = wcLoad(WCS_TPL_KEY, {});
let wcRulesStore = wcLoad(WCS_RULES_KEY, null);
let wcAutoRoll = wcLoad(WCS_AUTOROLL_KEY, true) !== false;
const WCS_PALFOLLOW_KEY = "ideogrammar.wcPaletteFollow";
let wcPaletteFollow = wcLoad(WCS_PALFOLLOW_KEY, true) !== false;
const WCS_SETFOLLOW_KEY = "ideogrammar.wcSettingFollow";
let wcSettingFollow = wcLoad(WCS_SETFOLLOW_KEY, true) !== false;
// Per-element Camera and Lens only make sense when each element is its own shot
// (collage, comic panels, a screen or photo inside the picture). Hidden unless
// this is on or the field already has a value.
const WCS_COMPOSITE_KEY = "ideogrammar.wcComposite";
let wcComposite = wcLoad(WCS_COMPOSITE_KEY, false) === true;
const WC_SHOT_KEYS = ["camera", "lens"];
function wcShowShotField(k, value) { return !WC_SHOT_KEYS.includes(k) || wcComposite || !!String(value || "").trim(); }
function wcSetComposite(on) { wcComposite = !!on; wcSave(WCS_COMPOSITE_KEY, wcComposite); if (typeof render === "function") render(); }
function wcCompositeToggle(onChange, cls) {
  const c = wcEl("input", { type: "checkbox", checked: wcComposite, onchange: () => { wcSetComposite(c.checked); if (onChange) onChange(c.checked); } });
  return wcEl("label", { class: "toggle wc-composite " + (cls || ""), title: "Each element is its own shot (collage, comic panels, a screen or photo inside the picture): show Camera and Lens per element. A single photo has one camera — set it for the whole image." }, c, " Composite image: camera & lens per element");
}
const WCS_STRIP_KEY = "ideogrammar.wcStripWords";
let wcStripWords = wcLoad(WCS_STRIP_KEY, true) !== false;
// The palette of the starting example: replaced when a template is applied, so it can't tint every render.
const WC_DEMO_PALETTES = ['["#F5F5F5","#1A1A1A","#6366F1"]', '["#6366F1","#FFFFFF"]', '["#1A1A1A"]'];
let _wcEngineLists = null;

function wcAllLists() {
  const out = {};
  for (const [name, text] of Object.entries(WC_BUILTIN_LISTS)) out[name] = { text, opts: {}, builtin: true, modified: false, updatedAt: 0 };
  for (const [name, o] of Object.entries(wcListOverlay)) {
    if (!o) continue;
    if (o.deleted) { delete out[name]; continue; }
    out[name] = { text: o.text || "", opts: o.opts || {}, builtin: name in WC_BUILTIN_LISTS, modified: true, updatedAt: o.updatedAt || 0, pack: o.pack || (o.opts && o.opts.pack) };
  }
  return out;
}
function wcEngineLists() {
  if (!_wcEngineLists) {
    const m = {};
    for (const [n, o] of Object.entries(wcAllLists())) m[n] = { text: o.text, opts: o.opts };
    _wcEngineLists = WC.normLists(m);
  }
  return _wcEngineLists;
}
function wcListsChanged() { _wcEngineLists = null; wcSave(WCS_LISTS_KEY, wcListOverlay); wcRefreshListPickers(); }
function wcSetList(name, text, opts) {
  name = WC.normName(name);
  if (!name) return false;
  wcListOverlay[name] = { text: String(text || ""), opts: opts || {}, updatedAt: Date.now() };
  wcListsChanged();
  return name;
}
function wcDeleteList(name) {
  if (name in WC_BUILTIN_LISTS) wcListOverlay[name] = { deleted: true, updatedAt: Date.now() };
  else wcListOverlay[name] = { deleted: true, updatedAt: Date.now() };   // tombstone, so folder sync removes the file too
  wcListsChanged();
}
function wcRestoreList(name) { delete wcListOverlay[name]; wcListsChanged(); }

function wcAllTemplates() {
  const out = [], seen = new Set();
  for (const t of WC_BUILTIN_TEMPLATES) {
    const o = wcTplOverlay[t.id];
    seen.add(t.id);
    if (o && o.deleted) continue;
    out.push(o ? { ...o, builtin: true, modified: true } : { ...t, builtin: true, modified: false });
  }
  for (const [id, o] of Object.entries(wcTplOverlay)) if (!seen.has(id) && o && !o.deleted) out.push({ ...o, id, builtin: false, modified: true });
  return out;
}
function wcGetTemplate(id) { return id ? wcAllTemplates().find(t => t.id === id) || null : null; }
function wcSaveTemplate(t) {
  const clean = JSON.parse(JSON.stringify(t));
  delete clean.builtin; delete clean.modified;
  clean.updatedAt = Date.now();
  wcTplOverlay[clean.id] = clean;
  wcSave(WCS_TPL_KEY, wcTplOverlay);
}
function wcDeleteTemplate(id) { wcTplOverlay[id] = { deleted: true, updatedAt: Date.now() }; wcSave(WCS_TPL_KEY, wcTplOverlay); }
function wcRestoreTemplate(id) { delete wcTplOverlay[id]; wcSave(WCS_TPL_KEY, wcTplOverlay); }

function wcGlobalRules() { return wcRulesStore && Array.isArray(wcRulesStore.rules) ? wcRulesStore.rules : WC_BUILTIN_RULES; }
function wcSetGlobalRules(rules) { wcRulesStore = { rules, updatedAt: Date.now() }; wcSave(WCS_RULES_KEY, wcRulesStore); }

/* ------------------------------------------------------------------ */
/*  Fields                                                            */
/* ------------------------------------------------------------------ */
const WC_GLOBAL_FIELDS = [
  { path: "hld", label: "High-level description", input: "hld", get: s => s.high_level_description, set: (s, v) => { s.high_level_description = v; } },
  ...[["aesthetics", "Aesthetics", "st-aesthetics"], ["lighting", "Lighting", "st-lighting"], ["photo", "Camera / lens", "st-photo"], ["medium", "Medium", "st-medium"], ["art_style", "Art style", "st-artstyle"]]
    .map(([k, label, input]) => ({ path: "style." + k, label, input, get: s => s.style_description[k] || "", set: (s, v) => { s.style_description[k] = v; } })),
  { path: "background", label: "Background", input: "bg", get: s => s.background, set: (s, v) => { s.background = v; } },
];
const WC_EL_FIELDS = [
  { key: "desc", label: "Description", get: e => e.desc || "", set: (e, v) => { e.desc = v; } },
  { key: "text", label: "Text", get: e => e.text || "", set: (e, v) => { e.text = v; } },
  { key: "font", label: "Typography", get: e => e.font || "", set: (e, v) => { e.font = v; } },
  ...ELEMENT_STYLE_FIELDS.map(([k, label]) => ({
    key: "style." + k, label, styleKey: k,
    get: e => (e.style && e.style[k]) || "",
    set: (e, v) => { e.style = e.style || {}; if (v) e.style[k] = v; else delete e.style[k]; }
  })),
];
const WC_STYLE_HINTS = {
  lighting: "e.g. __lighting/setups__", camera: "e.g. __camera/shots__, __camera/angles__", lens: "e.g. __camera/lenses__ at __camera/apertures__",
  wardrobe: "e.g. __clothes/outfit__", pose: "e.g. __people/poses__", environment: "e.g. __places__ at __time-of-day__",
  mood: "e.g. __moods__", extra: "anything else, e.g. {40%? holding __props__}"
};
const wcElPath = (el, key) => "e:" + el.wild.key + "." + key;
function wcPathLabel(path, st) {
  st = st || state;
  const g = WC_GLOBAL_FIELDS.find(f => f.path === path);
  if (g) return g.label;
  const m = /^e:([^.]+)\.(.+)$/.exec(path);
  if (m) {
    const i = st.elements.findIndex(e => e.wild && e.wild.key === m[1]);
    const f = WC_EL_FIELDS.find(f => f.key === m[2]);
    const el = st.elements[i];
    return `Element ${i + 1}${el ? " (" + el.type + ")" : ""} · ${f ? f.label.toLowerCase() : m[2]}`;
  }
  if (path.startsWith("var:")) return "Variable " + path.slice(4);
  return path;
}

/* ------------------------------------------------------------------ */
/*  Rolling                                                           */
/* ------------------------------------------------------------------ */
function wcTemplateFor(fmtTpl, fmt) {
  // Merge per-format overrides (formats.moss / formats.ideogram) into the template.
  const t = fmtTpl, f = t && t.formats && t.formats[fmt];
  if (!f) return t;
  return { ...t, global: { ...(t.global || {}), ...(f.global || {}) }, element: { ...(t.element || {}), ...(f.element || {}) } };
}
function wcTemplateContext(st) {
  const ids = [st.wild && st.wild.templateId, ...st.elements.map(e => e.wild && e.wild.templateId)].filter(Boolean);
  const varDefs = { ...((st.wild && st.wild.autoVars) || {}) }, rules = [], notes = [], names = [];   // autoVars: one pick shared by Background and Environment
  for (const id of Array.from(new Set(ids))) {
    const t = wcGetTemplate(id);
    if (!t) continue;
    names.push(t.name);
    Object.assign(varDefs, t.vars || {});
    if (Array.isArray(t.rules)) rules.push(...t.rules);
    if (t.llmNotes) notes.push(t.name + ": " + t.llmNotes);
  }
  return { varDefs, rules, notes, names };
}

// Roll the wildcard fields of st (mutated). Options:
//   newSeed      new random seed (locked picks stay)
//   global       include the image-level fields (default true)
//   elementKeys  Set of el.wild.key to include (default: all)
//   onlyPaths    Set of field paths to write (overrides the two above)
//   bump         re-salt the written fields so only they get new picks
//   onlyUnresolved  only fields whose current text still has wildcard syntax
// Fields outside the scope are still evaluated (for variables and rules) but not written.
function wcRollInto(st, opt = {}) {
  st.wild = st.wild || normWild();
  if (opt.newSeed) st.wild.seed = WC.newSeed();
  if (!opt.onlyPaths && opt.global !== false && typeof wcRollCast === "function") wcRollCast(st);   // the template's cast: who shows up this roll
  const fields = [], writers = {};
  const inScopeGlobal = path => opt.onlyPaths ? opt.onlyPaths.has(path) : opt.global !== false;
  const inScopeEl = (el, path) => opt.onlyPaths ? opt.onlyPaths.has(path) : (!opt.elementKeys || opt.elementKeys.has(el.wild.key));
  const consider = (path, cur, srcObj, srcKey, write, inScope) => {
    const curLive = WC.hasSyntax(cur);
    const src = curLive ? cur : srcObj[srcKey];
    if (!src || !WC.hasSyntax(src)) return;
    if (opt.onlyUnresolved && !curLive) inScope = false;
    if (inScope && curLive) srcObj[srcKey] = cur;   // text typed with syntax becomes the field's live source
    fields.push({ path, text: src });
    if (inScope) writers[path] = write;
  };
  for (const f of WC_GLOBAL_FIELDS) consider(f.path, f.get(st), st.wild.src, f.path, v => f.set(st, v), inScopeGlobal(f.path));
  for (const el of st.elements) {
    if (el.enabled === false) continue;
    el.wild = el.wild || normElWild();
    for (const f of WC_EL_FIELDS) {
      const path = wcElPath(el, f.key);
      consider(path, f.get(el), el.wild.src, f.key, v => f.set(el, v), inScopeEl(el, path));
    }
  }
  if (opt.bump) for (const p of Object.keys(writers)) st.wild.salts["@" + p] = (st.wild.salts["@" + p] || 0) + 1;
  const tc = wcTemplateContext(st);
  const r = WC.resolveFields(fields, {
    lists: wcEngineLists(), rules: [...wcGlobalRules(), ...tc.rules], varDefs: tc.varDefs,
    seed: st.wild.seed, locks: st.wild.locks, salts: st.wild.salts
  });
  for (const [p, w] of Object.entries(writers)) w(r.values[p]);
  if (wcPaletteFollow) wcApplyRolledPalettes(st, r, Object.keys(writers));
  wcSyncSetting(st, Object.keys(writers));
  r.written = Object.keys(writers);
  r.fieldCount = fields.length;
  return r;
}
// The high-level description and a rolled background must not name different
// places. While the background rolls (its text comes from wildcards, usually a
// style template's), the description carries one "Setting: …" sentence taken
// from the background, replaced on every roll. st.wild.setting remembers the
// sentence last written, so it is swapped rather than stacked.
function wcSettingClause(bg) {
  let s = String(bg || "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  s = s.split(/(?<=[.;!?])\s+/)[0].replace(/[\s.;,!?]+$/, "");
  const words = s.split(" ");
  if (words.length > 24) s = words.slice(0, 24).join(" ").replace(/[,;:]$/, "");
  s = s.replace(/[{}|]|__/g, " ").replace(/\s+/g, " ").trim();   // never wildcard syntax in the description
  return s ? "Setting: " + s.charAt(0).toLowerCase() + s.slice(1) + "." : "";
}
const WC_SETTING_RE = /(?:^|\s)Setting:[^.]*\.(?=\s|$)/g;
function wcWithoutSetting(h, prev) {
  h = String(h || "");
  if (prev) h = h.split(prev).join(" ");
  return h.replace(WC_SETTING_RE, " ").replace(/\s{2,}/g, " ").trim();
}
function wcSyncSetting(st, written) {
  if (!st || !st.wild) return;
  const prev = st.wild.setting || "";
  const h = String(st.high_level_description || "");
  const rolling = wcSettingFollow && st.wild.src && WC.hasSyntax(st.wild.src.background || "");
  if (!rolling) {   // nothing rolls the background (any more): take our sentence out again
    if (prev) { st.high_level_description = wcWithoutSetting(h, prev); delete st.wild.setting; }
    return;
  }
  if (written && !written.includes("background") && !written.includes("hld") && prev && h.includes(prev)) return;
  const clause = wcSettingClause(st.background);
  let rest = wcWithoutSetting(h, prev);
  if (rest && clause && !/[.!?]$/.test(rest)) rest += ".";   // "…clearing. Setting: …", not "…clearing Setting: …"
  st.high_level_description = (rest + " " + clause).trim();
  if (clause) st.wild.setting = clause; else delete st.wild.setting;
}
// Safety net for models that describe a place anyway when the background is
// rolled: drop whole sentences about the setting and ", set in …" clauses.
function wcStripSetting(text) {
  if (!text) return text;
  const lead = /^(?:the\s+)?(?:setting|background|backdrop|scene\s+is\s+set|location)\b|^(?:in|against)\s+the\s+background\b|^behind\s+(?:them|him|her|it)\b|^set\s+(?:in|on|at|against)\b/i;
  const sentences = String(text).split(/(?<=[.!?])\s+/).filter(s => !lead.test(s.trim()));
  // "in a sunny park", "on the busy street", "at night", "in the rain": a place or time phrase ending the clause.
  const places = "park|street|streets|city|town|village|beach|shore|coast|forest|woods|jungle|meadow|field|desert|mountains?|hills?|lake|river|harbou?r|pier|dock|garden|room|bedroom|kitchen|office|studio|caf[eé]|bar|club|diner|restaurant|alley|alleyway|rooftop|warehouse|library|market|station|subway|platform|highway|road|bridge|square|plaza|courtyard|hallway|corridor|classroom|church|temple|castle|ruins|landscape|skyline|backdrop|stadium|arena|gym|skatepark|countryside|suburbs?|neighbou?rhood|downtown|metropolis|interior|exterior|clearing|glade|lockers|locker\\s+room|school|schoolyard|playground|mall|shop|store|hospital|airport|hotel|lobby|bathroom|living\\s+room|attic|basement|cave|valley|canyon|cliffs?|island|ocean|sea|swamp|farm|barn|vineyard|orchard|parking\\s+lot|car\\s+park|arcade|cinema|theat(?:re|er)|museum|gallery|nightclub|pub|laborator(?:y|ies)|lab|factory|construction\\s+site|wasteland|ruin|setting|location|environment|surroundings";
  const stop = "(?=\\s*(?:[,.;!?]|$)|\\s+(?:at|in|on|during|under|with|while|as|and|beneath|after|before)\\b)";
  const placeRe = new RegExp("\\s*\\b(?:in|on|at|inside|outside|across|near|by|amid|amidst|among|amongst|within|beside)\\s+(?:a|an|the)\\s+(?:[\\w'-]+,?\\s+){0,3}?(?:" + places + ")\\b" + stop, "gi");
  const timeRe = new RegExp("\\s*\\b(?:at\\s+(?:night|dusk|dawn|sunset|sunrise|midnight|noon|twilight)|(?:in|after)\\s+the\\s+(?:rain|snow|fog|mist|night|evening|morning|storm)|during\\s+(?:a|an|the)\\s+(?:[\\w'-]+\\s+){0,2}?(?:storm|sunset|sunrise|night|day|snowfall|downpour|evening|morning))\\b" + stop, "gi");
  return sentences.join(" ")
    .replace(timeRe, "")
    .replace(/,?\s*\bset\s+(?:in|on|at|against)\s+(?:a|an|the)\b[^.;,]*?(?=[.;]|,\s|$)/gi, "")
    .replace(/,?\s*\bagainst\s+(?:a|an|the)\s+(?:backdrop|background)\s+of\b[^.;,]*?(?=[.;]|,\s|$)/gi, "")
    .replace(placeRe, "").replace(timeRe, "")
    .replace(/\s+,/g, ",").replace(/,\s*\./g, ".").replace(/\s{2,}/g, " ").trim();
}
// The same for the look: when a template sets the style/medium, words in the
// description like "a candid street photograph of…", "characterized by a Y2K
// aesthetic" or "in the style of a 90s anime" outvote it on every roll.
function wcStripStyle(text) {
  if (!text) return text;
  const kind = "photo(?:graph)?|snapshot|shot|image|picture|illustration|painting|drawing|render(?:ing)?|still|portrait|poster|artwork|scene";
  let s = String(text)
    // "A candid street photograph captures a woman…" → "A woman…"
    .replace(new RegExp("^\\s*(?:a|an|the)\\s+(?:[\\w'-]+,?\\s+){0,4}?(?:" + kind + ")\\s+(?:of|that\\s+shows|captures|capturing|shows|showing|depicts|depicting|features|featuring)\\s+", "i"), "")
    // "…, characterized by blown-out, overexposed Y2K aesthetic" / "in the style of …" / "with a gritty 80s look"
    .replace(/,?\s*\b(?:characteri[sz]ed|defined|marked)\s+by\b[^.;]*/gi, "")
    .replace(/,?\s*\bin\s+(?:the|a|an)\s+(?:[\w'-]+\s+){0,3}?style\s+of\b[^.;,]*/gi, "")
    .replace(/,?\s*\b(?:with|in)\s+(?:a|an|the)\s+(?:[\w'-]+,?\s+){0,5}?(?:aesthetic|look|vibe|style|feel|grade|colour\s+grade|color\s+grade)\b(?=\s*(?:[,.;!?]|$))/gi, "")
    .replace(/,?\s*\b(?:shot|captured|photographed|rendered|painted|drawn)\s+(?:on|with|in)\s+[^.;,]*/gi, "")
    // a bare ", Y2K aesthetic" / ", grunge vibe" / ", anime style" clause
    .replace(/,\s*[^,.;]{0,40}?\b(?:aesthetics?|vibes?|style)\b(?=\s*(?:[,.;!?]|$))/gi, "")
    .replace(/\s+,/g, ",").replace(/,\s*\./g, ".").replace(/\s{2,}/g, " ").trim();
  if (s && s !== text) s = s.charAt(0).toUpperCase() + s.slice(1);
  return s;
}
// The same for the pose, when the template rolls it: "A woman standing,
// punching the air jubilantly" fights a rolled "hands tucked into coat pockets".
// Action clauses go; what they hold or carry stays (that's a prop, not a pose).
function wcStripPose(text) {
  if (!text) return text;
  const keep = "holding|carrying|clutching|gripping|wielding|wearing|dressed|with|showing|reading|playing";
  const action = new RegExp(",\\s*(?!(?:" + keep + ")\\b)(?:[\\w'-]+ly\\s+)?[a-z][\\w'-]*ing\\b[^,.;]*", "gi");
  const posture = /\s+\b(?:standing|sitting|seated|kneeling|crouching|squatting|lying|leaning|posing|perched)(?:\s+(?:up|down|upright|still|tall|alone|proudly|casually))?(?=\s*(?:[,.;!?]|$))/gi;
  let s = String(text).replace(action, "").replace(posture, "");
  s = s.replace(/\s+,/g, ",").replace(/,\s*\./g, ".").replace(/\s{2,}/g, " ").trim();
  return s || text;
}
// Before a template takes over: drop from a description what the template decides.
// keep: what the user specified themselves ("wardrobe", "background", "pose") — never stripped.
function wcCleanForTemplate(text, tpl, keep) {
  if (!text || !tpl || !wcStripWords) return text;
  const T = wcTemplateFor(tpl, aiTarget()), G = T.global || {}, E = T.element || {};
  keep = keep || new Set();
  let s = text;
  if (E.wardrobe && !keep.has("wardrobe")) s = wcStripWearing(s);
  if (G.background && !keep.has("background")) s = wcStripSetting(s);
  if (G.aesthetics || G.medium || G.art_style || G.photo) s = wcStripStyle(s);
  if (E.pose && !keep.has("pose")) s = wcStripPose(s);
  return s;
}
// Colours picked from a colour list become the palette of the element (or the
// image) they were picked for. Without this, an element's old palette (sent as
// hex codes, which Moss and Ideogram follow closely) overrides the rolled words —
// "scarlet tee" comes out in the palette's lavender.
function wcColourHex(name) {
  const n = String(name || "").trim().toLowerCase();
  if (typeof WC_COLOUR_HEX === "object" && WC_COLOUR_HEX[n]) return WC_COLOUR_HEX[n];
  try {   // other colour words the browser knows (CSS names like "navy", "darkgreen")
    const c = document.createElement("canvas").getContext("2d");
    c.fillStyle = "#010203"; c.fillStyle = n.replace(/\s+/g, "");
    return c.fillStyle !== "#010203" && /^#[0-9a-f]{6}$/i.test(c.fillStyle) ? c.fillStyle.toUpperCase() : null;
  } catch (_) { return null; }
}
function wcApplyRolledPalettes(st, r, written) {
  const hexBy = {};
  for (const t of r.trace) {
    if (!t.list || !/(^|\/)colou?rs$/.test(t.list)) continue;
    const hex = wcColourHex(t.value);
    if (!hex) continue;
    const f = wcFieldOfSlot(t.id, st);
    (hexBy[f] = hexBy[f] || []).push(hex);
  }
  const collect = test => Array.from(new Set(Object.entries(hexBy).filter(([f]) => test(f)).flatMap(([, h]) => h)));
  for (const el of st.elements) {
    const pre = "e:" + (el.wild && el.wild.key) + ".";
    if (!written.some(p => p.startsWith(pre))) continue;
    const hex = collect(f => f.startsWith(pre));
    if (hex.length) { el.color_palette = hex.slice(0, 4); el.wild.palRolled = JSON.stringify(el.color_palette); }
    else if (wcIsLeftoverPalette(el.color_palette, el.wild.palRolled)) { el.color_palette = []; delete el.wild.palRolled; }   // an old roll's or the example's palette would tint it
  }
  const globalWritten = written.filter(p => !p.startsWith("e:"));
  const tpl = wcGetTemplate(st.wild && st.wild.templateId);
  if (globalWritten.length && !(tpl && tpl.global && Array.isArray(tpl.global.color_palette) && tpl.global.color_palette.length)) {
    const hex = collect(f => !f.startsWith("e:"));
    if (hex.length) { st.style_description.color_palette = hex.slice(0, 5); if (st.wild) st.wild.palRolled = JSON.stringify(st.style_description.color_palette); }
    else if (wcIsLeftoverPalette(st.style_description.color_palette, st.wild && st.wild.palRolled)) { st.style_description.color_palette = []; if (st.wild) delete st.wild.palRolled; }
  }
}
// A palette nobody chose by hand: the starting example's, one an earlier roll
// set (remembered in palRolled, or — for rolls made before that was tracked —
// made only of starter colour-list hex codes). A roll that picks no colour for
// that element clears it, so last roll's magenta doesn't dress every new roll.
function wcIsLeftoverPalette(pal, rolled) {
  if (!Array.isArray(pal) || !pal.length) return false;
  const j = JSON.stringify(pal);
  if (WC_DEMO_PALETTES.includes(j) || (rolled && rolled === j)) return true;
  if (typeof WC_COLOUR_HEX !== "object") return false;
  const known = new Set(Object.values(WC_COLOUR_HEX).map(h => String(h).toUpperCase()));
  return pal.every(h => known.has(String(h).toUpperCase()));
}
// Deterministic re-run without writing: the trace of the current state's picks.
function wcCurrentTrace() {
  const st = cloneState(state);
  return wcRollInto(st, { onlyPaths: new Set() });
}
function wcHasUnresolved(st) {
  st = st || state;
  if (WC_GLOBAL_FIELDS.some(f => WC.hasSyntax(f.get(st)))) return true;
  return st.elements.some(el => el.enabled !== false && WC_EL_FIELDS.some(f => WC.hasSyntax(f.get(el))));
}

// Apply a new state as one undo step, keeping the selection (unlike commitState).
function wcCommit(next, label) {
  undoStack.push({ label, state: cloneState(state) });
  if (undoStack.length > 15) undoStack.shift();
  const sel = new Set(selectedIds), selId = selectedId;
  state = next;
  selectedIds.clear();
  for (const id of sel) if (state.elements.some(e => e._id === id)) selectedIds.add(id);
  selectedId = state.elements.some(e => e._id === selId) ? selId : null;
  render(); syncUndoBtn();
}
function wcReport(r, what) {
  if (r.errors && r.errors.length) toast("Wildcards: " + r.errors.slice(0, 2).join(" · ") + (r.errors.length > 2 ? ` (+${r.errors.length - 2} more)` : ""), "bad");
  else if (what) toast(what, "ok");
}
const WC_NOTHING = "Nothing to roll — put wildcards like __colours__ or {a|b} in a field, or apply a style template.";

function wcRollAll() {
  const next = cloneState(state);
  const r = wcRollInto(next, { newSeed: true });
  if (!r.fieldCount) { toast(WC_NOTHING, "bad"); return; }
  wcCommit(next, "Roll wildcards");
  wcReport(r, `🎲 Rolled ${r.written.length} field${r.written.length === 1 ? "" : "s"}`);
}
function wcSelectedKeys() {
  const ids = selectedIds.size ? selectedIds : (selectedId != null ? new Set([selectedId]) : new Set());
  return new Set(state.elements.filter(e => ids.has(e._id)).map(e => e.wild.key));
}
function wcRollSelected() {
  const keys = wcSelectedKeys();
  if (!keys.size) { toast("Select one or more elements first (click, or Ctrl-click on the canvas).", "bad"); return; }
  wcRollElements(keys, "Roll selected elements");
}
function wcRollElements(keys, label) {
  const next = cloneState(state);
  const r = wcRollInto(next, { global: false, elementKeys: keys, bump: true });
  if (!r.written.length) { toast("Those elements have no wildcard fields. " + WC_NOTHING, "bad"); return; }
  wcCommit(next, label);
  wcReport(r, `🎲 Rolled ${r.written.length} field${r.written.length === 1 ? "" : "s"}`);
}
function wcRollPaths(paths, label) {
  const next = cloneState(state);
  const r = wcRollInto(next, { onlyPaths: new Set(paths), bump: true });
  wcCommit(next, label || "Roll field");
  wcReport(r);
}
function wcRerollPick(id, fieldPath) {
  const next = cloneState(state);
  next.wild.salts[id] = (next.wild.salts[id] || 0) + 1;
  delete next.wild.locks[id];
  const r = wcRollInto(next, { onlyPaths: new Set([fieldPath]) });
  wcCommit(next, "Re-roll one pick");
  wcReport(r);
}
// A template variable changed: every wildcard field is re-evaluated (locked picks stay).
function wcRerollVar(id) {
  const next = cloneState(state);
  next.wild.salts[id] = (next.wild.salts[id] || 0) + 1;
  delete next.wild.locks[id];
  const r = wcRollInto(next, {});
  wcCommit(next, "Re-roll variable");
  wcReport(r);
}
function wcToggleLock(id, value) {
  if (Object.prototype.hasOwnProperty.call(state.wild.locks, id)) delete state.wild.locks[id];
  else state.wild.locks[id] = value;
  scheduleSaveState(); wcSyncMenu();
}
function wcClearLocks() {
  const n = Object.keys(state.wild.locks || {}).length;
  state.wild.locks = {}; scheduleSaveState(); wcSyncMenu();
  toast(n ? `Cleared ${n} lock${n === 1 ? "" : "s"}` : "No locked picks", "ok");
}
// Before copy / download / render: no raw wildcard syntax may reach the prompt.
function wcEnsureRolled() {
  if (!wcHasUnresolved()) return;
  if (!wcAutoRoll) { toast("Some fields still contain wildcard syntax — roll them (🎲) or turn on auto-roll.", "bad"); return; }
  const next = cloneState(state);
  const r = wcRollInto(next, { onlyUnresolved: true });
  wcCommit(next, "Auto-roll wildcards");
  wcReport(r, `🎲 Rolled ${r.written.length} wildcard field${r.written.length === 1 ? "" : "s"} first`);
}
// Render queue: fresh picks every iteration (no undo entry; locked picks stay).
function wcRollForQueue() {
  const next = cloneState(state);
  const r = wcRollInto(next, { newSeed: true });
  if (!r.fieldCount) return;
  state = next; render();
  if (r.errors.length) wcReport(r);
}
// Wildcards in free text (the Generate description): new picks every call.
function wcResolveText(text) {
  if (!WC.hasSyntax(text)) return text;
  const tc = wcTemplateContext(state);
  const r = WC.resolve(text, { lists: wcEngineLists(), rules: [...wcGlobalRules(), ...tc.rules], seed: WC.newSeed(), path: "gen" });
  wcReport(r);
  return r.text;
}
async function wcRollBatchPick(n) {
  n = Math.max(2, Math.min(8, n | 0 || 4));
  if (!wcCurrentTrace().fieldCount) { toast(WC_NOTHING, "bad"); return; }
  await proposeChange({ label: `Roll ×${n}`, detail: `${n} rolls with different seeds — pick one.`, builds: Array.from({ length: n }, () => () => { wcRollInto(state, { newSeed: true }); }) });
}

/* ------------------------------------------------------------------ */
/*  Batch download (ZIP of N rolled prompts in the current format)    */
/* ------------------------------------------------------------------ */
async function wcBatchDownload(n) {
  n = Math.max(1, Math.min(200, n | 0 || 10));
  if (!wcCurrentTrace().fieldCount) { toast(WC_NOTHING, "bad"); return; }
  const fmt = jsonFormat, saved = state, files = [];
  try {
    for (let i = 0; i < n; i++) {
      const st = cloneState(saved);
      const r = wcRollInto(st, { newSeed: true });
      state = st;
      const num = String(i + 1).padStart(String(n).length, "0");
      if (fmt === "moss") {
        const v = buildMossJSON();
        files.push({ name: `moss-${num}-${st.wild.seed}.${typeof v === "string" ? "txt" : "json"}`, data: stringifyPrompt(v) });
      } else files.push({ name: `ideogram-${num}-${st.wild.seed}.json`, data: stringifyPrompt(buildIdeogramDownload()) });
      if (i === 0 && r.errors.length) wcReport(r);
    }
  } finally { state = saved; }
  wcDownloadBlob(wcZip(files), `${fmt}-batch-${n}.zip`);
  toast(`Downloaded ${n} rolled ${fmt === "moss" ? "Moss Image" : "Ideogram"} prompts ✓`, "ok");
}

/* ------------------------------------------------------------------ */
/*  AI polish: turn the picks into one coherent prompt                */
/* ------------------------------------------------------------------ */
const WC_POLISH_PROMPT = SYSTEM_PROMPT + `

You will receive a CURRENT SETUP whose fields were filled in by random wildcard picks and style templates, and the list of PICKED INGREDIENTS. Rewrite the setup into one coherent, natural prompt:
- Keep every element: the same number, order, types, bboxes and literal "text". Do not add or remove elements.
- Every picked ingredient must still be there (rephrase freely). When two picks contradict each other, keep the more specific one and adapt the other so the scene makes sense.
- Keep each element's "style" object (tidy its wording if needed) and make the desc agree with it.
- Make high_level_description, style_description and background agree with each other and with the elements.
- Return the full JSON setup only.`;
function wcIngredients(st, trace) {
  const byField = {};
  for (const t of trace || []) {
    if (t.depth !== 0) continue;
    const path = wcFieldOfSlot(t.id, st);
    (byField[path] = byField[path] || []).push(String(t.value).trim() + (t.list ? ` (from ${t.list})` : ""));
  }
  const lines = Object.entries(byField).map(([p, v]) => `- ${wcPathLabel(p, st)}: ${v.filter(Boolean).join("; ")}`);
  return lines.join("\n");
}
function wcFieldOfSlot(id, st) {
  const paths = [...WC_GLOBAL_FIELDS.map(f => f.path), ...st.elements.flatMap(el => WC_EL_FIELDS.map(f => wcElPath(el, f.key)))];
  return paths.filter(p => id.startsWith(p + ".")).sort((a, b) => b.length - a.length)[0] || id.split(".")[0];
}
async function wcPolish({ roll }) {
  let cfgOk;
  try { cfgOk = llmSetup(); } catch (err) { toast(err.message, "bad"); openSettings(); return; }
  const { cfg, headers } = cfgOk;
  const base = cloneState(state);
  const r = roll ? wcRollInto(base, { newSeed: true }) : wcRollInto(cloneState(base), { onlyPaths: new Set() });
  const saved = state;
  let layout, lockText;
  state = base;   // llmLayoutWithLocks / lockDirective read the global state
  try { const x = llmLayoutWithLocks(); layout = x.layout; lockText = lockDirective(x.locked); } finally { state = saved; }
  const tc = wcTemplateContext(base);
  const ing = wcIngredients(base, r.trace);
  const userMsg = "Current setup:\n" + JSON.stringify(layout, null, 2) + lockText +
    (ing ? "\n\nPICKED INGREDIENTS (keep all of them):\n" + ing : "") +
    (tc.notes.length ? "\n\nSTYLE TEMPLATE NOTES:\n- " + tc.notes.join("\n- ") : "") +
    "\n\nRewrite this into one coherent prompt.";
  const body = { model: cfg.model, temperature: cfg.temperature, response_format: { type: "json_object" },
    messages: [{ role: "system", content: WC_POLISH_PROMPT + targetDirective() }, { role: "user", content: userMsg }] };
  toast("✨ Polishing with AI…", "");
  try {
    const results = await llmLayouts(cfg, headers, body, aiVariations);
    if (!results.length) { toast("The model's reply wasn't a usable layout.", "bad"); return; }
    await proposeChange({
      label: roll ? "Roll + AI polish" : "AI polish", detail: ing ? "Ingredients:\n" + ing : "Polish the current setup",
      builds: results.map(parsed => () => { state = cloneState(base); applyLLMLayout(parsed, base, true); })
    });
  } catch (err) { toast(netError(err, cfg).message || String(err), "bad"); }
}

/* ------------------------------------------------------------------ */
/*  Style templates: apply                                            */
/* ------------------------------------------------------------------ */
const WC_TPL_GLOBAL_KEYS = ["aesthetics", "lighting", "photo", "medium", "art_style"];
function wcApplyTemplateTo(st, tpl, { image = true, elementKeys = null } = {}) {
  const T = wcTemplateFor(tpl, aiTarget());
  const G = T.global || {}, E = T.element || {};
  st.wild = st.wild || normWild();
  const setGlobal = (path, apply) => { delete st.wild.src[path]; apply(); };
  // A list rolled both for the Background and for each person's Environment
  // would name two different places: roll it once and use it in both.
  const shared = image ? wcSharedPlaceRefs(G.background, E.environment) : {};
  const share = text => { let s = String(text || ""); for (const [ref, v] of Object.entries(shared)) s = s.split("__" + ref + "__").join("${" + v + "}"); return s; };
  if (image) {
    // Fields an earlier template (or an earlier version of this one) rolled that this one doesn't set: clear them, or they keep rolling.
    for (const path of wcTemplateOwned(st.wild, "global")) {
      const k = path === "background" ? "background" : path.slice(6);
      if (path === "background" ? G.background !== undefined : G[k] !== undefined) continue;
      if (wcIsMine(st.wild, path)) continue;   // you typed it: stays
      delete st.wild.src[path];
      if (path === "background") st.background = ""; else st.style_description[k] = "";
    }
    st.wild.autoVars = {};
    for (const [ref, v] of Object.entries(shared)) st.wild.autoVars[v] = "__" + ref + "__";
    for (const k of WC_TPL_GLOBAL_KEYS) if (G[k] !== undefined && !wcIsMine(st.wild, "style." + k)) setGlobal("style." + k, () => { st.style_description[k] = G[k]; });
    if (G.background !== undefined && !wcIsMine(st.wild, "background")) setGlobal("background", () => { st.background = share(G.background); });
    st.wild.owned = [...WC_TPL_GLOBAL_KEYS.filter(k => G[k]).map(k => "style." + k), ...(G.background ? ["background"] : [])];
    if (Array.isArray(G.color_palette) && G.color_palette.length) st.style_description.color_palette = G.color_palette.map(c => String(c).toUpperCase());
    else if (wcIsLeftoverPalette(st.style_description.color_palette, st.wild && st.wild.palRolled)) { st.style_description.color_palette = []; if (st.wild) delete st.wild.palRolled; }   // drop the example's or an old roll's palette
    // The template owns the look, the place and the clothes: take them out of the description so they can't outvote it.
    if (!st.wild.src.hld) {
      const keep = new Set([...(wcIsMine(st.wild, "background") ? ["background"] : []),
        ...["wardrobe", "pose"].filter(k => st.elements.some(e => wcIsMine(e.wild, "style." + k)))]);
      if (typeof st.wild.hldBase === "string") st.wild.hldBase = wcCleanForTemplate(wcWithoutSetting(st.wild.hldBase, st.wild.setting), tpl, keep);
      else st.high_level_description = wcCleanForTemplate(wcWithoutSetting(st.high_level_description, st.wild.setting), tpl, keep);
    }
    if (G.hld_suffix || typeof st.wild.hldBase === "string") {
      const baseText = wcWithoutSetting(typeof st.wild.hldBase === "string" ? st.wild.hldBase : st.high_level_description, st.wild.setting);   // the setting sentence goes back on the end after the roll
      delete st.wild.src.hld;
      if (G.hld_suffix) {
        st.wild.hldBase = baseText;
        const b = String(baseText || "").trim().replace(/[\s.]+$/, "");
        st.high_level_description = (b ? wcEsc(b) + ", " : "") + G.hld_suffix + (b ? "." : "");
      } else { st.high_level_description = baseText; delete st.wild.hldBase; }
    }
    st.wild.templateId = tpl.id;
  }
  let targets = [];
  if (elementKeys) targets = st.elements.filter(e => elementKeys.has(e.wild.key));
  else if (image && tpl.scope !== "global") {
    const types = Array.isArray(tpl.appliesTo) && tpl.appliesTo.length ? tpl.appliesTo : ["subject"];
    targets = st.elements.filter(e => e.enabled !== false && types.includes(e.type) && !(e.wild && e.wild.cast));   // cast members have their own style
  }
  for (const el of targets) {
    el.wild = el.wild || normElWild();
    // Switching templates: drop the fields the previous template filled in.
    const prevT = el.wild.templateId && el.wild.templateId !== tpl.id ? wcGetTemplate(el.wild.templateId) : null;
    if (prevT) for (const k of ELEMENT_STYLE_KEYS) if (prevT.element && prevT.element[k] && !wcIsMine(el.wild, "style." + k)) { delete el.style[k]; delete el.wild.src["style." + k]; }
    for (const path of wcTemplateOwned(el.wild, "element")) { const k = path.slice(6); if (!E[k] && !wcIsMine(el.wild, path)) { delete el.style[k]; delete el.wild.src[path]; } }   // also an earlier version of this template
    el.wild.templateId = tpl.id;
    if (wcIsLeftoverPalette(el.color_palette, el.wild.palRolled)) { el.color_palette = []; delete el.wild.palRolled; }   // drop the example's or an old roll's palette
    for (const k of ELEMENT_STYLE_KEYS) {
      if (E[k] == null || E[k] === "") continue;
      if (wcIsMine(el.wild, "style." + k)) continue;   // you typed it (or your Generate prompt said it): stays
      el.style[k] = k === "environment" ? share(E[k]) : E[k];
      delete el.wild.src["style." + k];
    }
    el.wild.owned = ELEMENT_STYLE_KEYS.filter(k => E[k]).map(k => "style." + k);
    // Tags from an earlier scene that name a place ("school setting") fight the rolled background.
    if (G.background && Array.isArray(el.tags)) el.tags = el.tags.filter(t => !wcIsPlaceTag(t));
    if (!el.wild.src.desc) {   // the same for each styled element's own description
      const keep = new Set([...["wardrobe", "pose"].filter(k => wcIsMine(el.wild, "style." + k)), ...(wcIsMine(st.wild, "background") ? ["background"] : [])]);
      if (typeof el.wild.descBase === "string") el.wild.descBase = wcCleanForTemplate(el.wild.descBase, tpl, keep);
      else if (el.desc) el.desc = wcCleanForTemplate(el.desc, tpl, keep);
    }
    if (E.desc_prefix || E.desc_suffix || typeof el.wild.descBase === "string") {
      const baseText = typeof el.wild.descBase === "string" ? el.wild.descBase : el.desc;
      delete el.wild.src.desc;
      if (E.desc_prefix || E.desc_suffix) {
        el.wild.descBase = baseText;
        el.desc = wcJoinDesc(E.desc_prefix, wcEsc(String(baseText || "").trim()), E.desc_suffix);
      } else { el.desc = baseText; delete el.wild.descBase; }
    }
  }
  const keys = new Set(targets.map(e => e.wild.key));
  if (image && typeof wcApplyCast === "function") for (const k of wcApplyCast(st, tpl)) keys.add(k);   // the extra elements this template adds
  return wcRollInto(st, { global: image, elementKeys: keys });
}
// Which fields a template filled in last time it was applied (st.wild / el.wild).
// For setups made before that was recorded: a field whose wildcard source is
// word for word what some template puts in that field.
function wcTemplateOwned(w, level) {
  if (Array.isArray(w.owned)) return w.owned;
  const src = w.src || {}, out = [];
  const tpls = wcAllTemplates();
  for (const [path, v] of Object.entries(src)) {
    if (level === "global" && !(path === "background" || path.startsWith("style."))) continue;
    if (level === "element" && !path.startsWith("style.")) continue;
    const k = path === "background" ? "background" : path.slice(6);
    if (tpls.some(t => [t.global, t.element, ...Object.values(t.formats || {}).flatMap(f => [f.global, f.element])].some(o => o && o[k] === v))) out.push(path);
  }
  return out;
}
// Lists used in both the Background and the per-person Environment → { ref: variable name }.
function wcSharedPlaceRefs(bg, env) {
  if (!bg || !env) return {};
  const a = new Set(WC.listRefs(String(bg))), b = new Set(WC.listRefs(String(env))), out = {};
  let i = 0;
  for (const r of a) if (b.has(r)) out[r] = "_place" + (i++ ? i : "");
  return out;
}
function wcIsPlaceTag(t) {
  t = String(t || "").trim();
  if (!t) return false;
  if (/\b(setting|background|location|backdrop|scenery|indoors?|outdoors?)\b/i.test(t)) return true;
  const probe = "x in a " + t + ".";
  return wcStripSetting(probe) !== probe;
}
// Template prefix + description + suffix, with tidy punctuation:
// "still frame," + "A woman stands." + ", VHS look" → "still frame, a woman stands, VHS look".
function wcJoinDesc(prefix, body, suffix) {
  const p = String(prefix || "").trim(), s = String(suffix || "").trim();
  let b = String(body || "").trim();
  if (p && /[,:;]$/.test(p) && /^[A-Z](?:[a-z]|\s)/.test(b)) b = b.charAt(0).toLowerCase() + b.slice(1);
  let out = p ? (b ? p + " " + b : p) : b;
  if (s) {
    const lead = /^[,;]/.test(s), rest = s.replace(/^[,;\s]+/, "");
    if (!out) out = rest;
    else if (lead || !/[.!?]$/.test(out)) out = out.replace(/[\s.,;]+$/, "") + ", " + rest;
    else out += " " + rest;
  }
  return out;
}
async function wcApplyTemplateReview(tpl, where) {
  const keys = where === "selected" ? wcSelectedKeys() : null;
  if (where === "selected" && !keys.size) { toast("Select one or more elements first.", "bad"); return; }
  wcCloseModal("wcMgrOverlay");   // the whole lists + templates window, so the review of the change isn't hidden behind the lists
  let errs = [];
  await proposeChange({
    label: `Apply template “${tpl.name}”` + (where === "selected" ? " to selected" : ""),
    detail: wcTemplateSummary(tpl),
    build: () => { errs = wcApplyTemplateTo(state, tpl, where === "selected" ? { image: false, elementKeys: keys } : { image: true }).errors; }
  });
  if (errs.length) wcReport({ errors: errs });
}
function wcApplyTemplateToElement(el, id) {
  const next = cloneState(state);
  const nel = next.elements.find(e => e.wild.key === el.wild.key);
  if (!nel) return;
  if (!id) { nel.wild.templateId = ""; wcCommit(next, "Remove element template"); return; }
  const tpl = wcGetTemplate(id);
  if (!tpl) return;
  const r = wcApplyTemplateTo(next, tpl, { image: false, elementKeys: new Set([nel.wild.key]) });
  wcCommit(next, "Template on element: " + tpl.name);
  wcReport(r, "🎭 " + tpl.name + " applied to the element");
}
function wcTemplateSummary(t) {
  const G = t.global || {}, E = t.element || {}, out = [];
  for (const k of [...WC_TPL_GLOBAL_KEYS, "background", "hld_suffix"]) if (G[k]) out.push(k.replace("_", " ") + ": " + G[k]);
  const el = ELEMENT_STYLE_KEYS.filter(k => E[k]).map(k => k + ": " + E[k]);
  if (el.length) out.push("elements → " + el.join("; "));
  if (t.vars && Object.keys(t.vars).length) out.push("vars: " + Object.entries(t.vars).map(([k, v]) => k + "=" + v).join(", "));
  return out.join("\n");
}
// Generate modal: the chosen template, rolled, as extra requirements.
function wcGenerateIngredients() {
  // The new setup gets linked to this template and rolled after the model
  // answers (wcLinkGenerated), so the model must leave the template's parts
  // out of its text — otherwise "wearing jeans" in a description fights the
  // rolled "maxi skirt" and the picture gets both.
  const tpl = wcGenTemplate();
  if (!tpl) return "";
  const T = wcTemplateFor(tpl, aiTarget()), G = T.global || {};
  const fields = [];
  for (const k of ["aesthetics", "medium", "art_style", "hld_suffix"]) if (G[k]) fields.push({ path: "g." + k, text: G[k] });
  const r = WC.resolveFields(fields, { lists: wcEngineLists(), rules: [...wcGlobalRules(), ...(tpl.rules || [])], varDefs: tpl.vars || {}, seed: WC.newSeed() });
  const feel = ["aesthetics", "medium", "art_style", "hld_suffix"].map(k => r.values["g." + k]).filter(Boolean);
  const aspects = wcTemplateAspects(tpl);
  let s = `Follow the “${tpl.name}” style template` + (feel.length ? ` (${feel.join("; ")})` : "") + ".";
  if (aspects.length) s += ` The template fills in ${aspects.join(", ")} by itself on every render. Do NOT invent any of those: leave them out of high_level_description, background, every element's desc and the elements' "style" objects. ` +
    `EXCEPTION — the user's own description wins: if the description itself states one of them (what someone wears, where it is, the time of day or weather, the lighting, a pose), keep exactly that, written in the matching field — an element's "style" (wardrobe, pose, environment, lighting, mood), "background", or style_description.lighting — and list each such field in a top-level "user_specified" array, e.g. ["elements[0].style.wardrobe", "background"]. List ONLY things the user's words actually say. Each element's desc says who or what it is, what it is doing and what it holds.`;
  const cast = typeof wcCastSummary === "function" ? wcCastSummary(tpl) : "";
  if (cast) s += ` The template also adds these elements by itself: ${cast}. Do not add them as elements and do not mention them.`;
  if (tpl.llmNotes) s += " " + tpl.llmNotes;
  return s;
}

/* ------------------------------------------------------------------ */
/*  The AI and templates: who decides what                            */
/* ------------------------------------------------------------------ */
// The template is in charge of the "how" (light, camera, clothes, place...) and
// re-rolls it; the AI model is in charge of the "what" (who, doing what, where
// in the frame). These keep the AI from baking the how into fixed text.

// The style template chosen in Generate (resolving "the image's current template").
function wcGenTemplate() {
  const sel = document.getElementById("genStyleTpl");
  const v = sel ? sel.value : wcLoad(WCS_GENTPL_KEY, "@current");
  return wcGetTemplate(v === "@current" ? (state.wild && state.wild.templateId) : v);
}
// Plain-words list of what a template rolls, for telling the AI to leave it out.
const WC_TPL_ASPECTS = {
  aesthetics: "the visual style", medium: "the medium (photo, painting...)", art_style: "the art style", lighting: "the lighting",
  photo: "camera, lens and framing technique", background: "the setting, location, time of day and weather",
  camera: "camera angle and shot type", lens: "lens", wardrobe: "clothing, outfit colours and accessories", pose: "the pose",
  environment: "the surroundings", mood: "the mood and expression", extra: "props and small extras",
};
function wcTemplateAspects(tpl) {
  if (!tpl) return [];
  const T = wcTemplateFor(tpl, aiTarget()), G = T.global || {}, E = T.element || {};
  const keys = [...Object.keys(G).filter(k => G[k] && WC_TPL_ASPECTS[k]), ...Object.keys(E).filter(k => E[k] && WC_TPL_ASPECTS[k])];
  const out = Array.from(new Set(keys.map(k => WC_TPL_ASPECTS[k])));
  if ((G.color_palette && G.color_palette.length) || E.wardrobe) out.push("colour palette");
  return Array.from(new Set(out));
}
// ✍ Improve description, when a template is chosen: write only the what.
function wcImproveDirective() {
  const tpl = wcGenTemplate();
  const aspects = wcTemplateAspects(tpl);
  if (!tpl || !aspects.length) return "";
  const cast = typeof wcCastSummary === "function" ? wcCastSummary(tpl) : "";
  return `\n\nIMPORTANT: the “${tpl.name}” style template decides — and re-rolls on every render — ${aspects.join(", ")}. Do NOT mention any of those. Describe ONLY: who or what is in the picture (how many, age range, hair, build), what each is doing, their expression only if the template doesn't set the mood, where each sits in the frame (left/right/centre, near/far, full body or close-up), any props they hold, and any words the image must show, in double quotes. 2 to 4 sentences.` + (cast ? ` The template also adds ${cast} by itself: leave them out.` : "");
}
// Generate: link the new setup to the chosen template, so 🎲 Roll and queue
// re-rolls keep varying it. The template's fields replace the model's fixed
// wording of them and are rolled right away.
// Safety net for models that describe clothes anyway: drop "wearing ..." /
// "dressed in ..." phrases when the template supplies the outfit.
function wcStripWearing(text) {
  if (!text) return text;
  const verbs = "is|are|was|were|who|while|as|stands?|sits?|captured|holding|holds|punch\\w*|kick\\w*|ride\\w*|riding|skat\\w*|look\\w*|with\\s+(?:a|an|her|his|their)\\b";
  const re = new RegExp(",?\\s*\\b(?:wearing|dressed in|clad in|clothed in)\\b[^.;]*?(?=(?:,\\s*|\\s+)(?:" + verbs + ")\\b|[.;]|$)", "gi");
  return String(text).replace(re, "").replace(/\s+,/g, ",").replace(/,\s*,/g, ",").replace(/,(\s*(?:is|are|was|were)\b)/gi, "$1").replace(/\s{2,}/g, " ").trim();
}
// parsed: the model's reply; userText: what the user typed. Fields the user's
// own words specified ("user_specified") become theirs, so the template fills
// only the rest. A claimed field counts only if its value shares a word with
// what the user typed (so the model can't keep its own inventions this way).
function wcLinkGenerated(st, parsed, userText) {
  if (st.wild) { delete st.wild.hldBase; delete st.wild.setting; delete st.wild.mine; if (st.wild.src) delete st.wild.src.hld; }   // the old setup's description text isn't the new one's
  const tpl = wcGenTemplate();
  if (!tpl) return false;
  const said = new Set(String(userText || "").toLowerCase().match(/[a-z][a-z'-]{3,}/g) || []);
  const fromUser = v => (String(v || "").toLowerCase().match(/[a-z][a-z'-]{3,}/g) || []).some(w => said.has(w) || said.has(w.replace(/s$/, "")) || said.has(w + "s"));
  const kept = [];
  for (const raw of (parsed && Array.isArray(parsed.user_specified) ? parsed.user_specified : [])) {
    const p = String(raw).replace(/\s+/g, "");
    let m = /^elements\[(\d+)\]\.style\.(\w+)$/.exec(p);
    if (m) {
      const el = st.elements[+m[1]], k = m[2];
      if (el && ELEMENT_STYLE_KEYS.includes(k) && el.style && el.style[k] && fromUser(el.style[k])) {
        el.wild = el.wild || normElWild(); el.wild.mine = Array.from(new Set([...(el.wild.mine || []), "style." + k])); kept.push(k);
      }
      continue;
    }
    m = /^(?:compositional_deconstruction\.)?background$/.exec(p) ? ["", "background"] : /^style_description\.(\w+)$/.exec(p);
    if (m) {
      const path = m[1] === "background" ? "background" : "style." + m[1];
      const f = WC_GLOBAL_FIELDS.find(f => f.path === path);
      if (f && f.get(st) && fromUser(f.get(st))) { st.wild = st.wild || normWild(); st.wild.mine = Array.from(new Set([...(st.wild.mine || []), path])); kept.push(m[1]); }
    }
  }
  wcApplyTemplateTo(st, tpl);   // also strips clothes, place and look words the model wrote anyway (wcCleanForTemplate)
  wcRollInto(st, { newSeed: true, onlyUnresolved: true });
  return true;
}
// Refine: tell the model which fields the template rolls.
function wcTemplateFieldsOf(st) {
  const g = WC_GLOBAL_FIELDS.filter(f => st.wild && st.wild.src && st.wild.src[f.path] && f.path !== "hld").map(f => f.path === "background" ? "background" : "style_description." + f.path.slice(6));
  const e = new Set();
  for (const el of st.elements) for (const k of ELEMENT_STYLE_KEYS) if (el.wild && el.wild.src && el.wild.src["style." + k]) e.add(k);
  return { g, e: Array.from(e) };
}
function wcRefineDirective(st) {
  st = st || state;
  const { g, e } = wcTemplateFieldsOf(st);
  if (!g.length && !e.length) return "";
  const parts = [...g, ...e.map(k => `the elements' "style.${k}"`)];
  const setting = st.wild && st.wild.setting ? ` The "${st.wild.setting}" sentence at the end of high_level_description is copied from the background by the app; keep it, and never name a different place anywhere else in high_level_description.` : "";
  return `\n\nThese fields come from a style template that re-rolls them automatically: ${parts.join(", ")}. Return them EXACTLY as given unless the change request is specifically about them.` + setting;
}
// Words that show a change request is about a field. Used after Refine: a
// template field the model changed is kept (and stops rolling) only when the
// request is about it; otherwise the rolled value comes back.
const WC_FIELD_WORDS = {
  lighting: "light|lit|shadow|dark|bright|sun|glow|neon|night|dusk|dawn|golden|moody|silhouette|flash",
  photo: "camera|lens|angle|shot|close|wide|zoom|focus|telephoto|mm\\b|aperture|depth|bokeh|blur",
  camera: "camera|angle|shot|close|wide|zoom|overhead|low angle|high angle|framing",
  lens: "lens|mm\\b|aperture|focus|bokeh|telephoto|wide|fisheye|depth",
  aesthetics: "style|look|aesthetic|grade|vibe|retro|vintage|cinematic|gritty|clean|minimal",
  medium: "medium|photo|painting|illustration|render|drawing|anime|cartoon|sketch|film|3d",
  art_style: "style|painting|illustration|anime|cartoon|sketch|art",
  background: "background|setting|location|place|scene|behind|weather|rain|snow|fog|city|street|indoor|outdoor|park|beach|sky|room|studio|forest|night|day|sunset",
  environment: "background|setting|surround|location|place|scene|behind|weather|indoor|outdoor",
  wardrobe: "outfit|cloth|wear|dress|shirt|top|hoodie|jacket|coat|trousers|jeans|shorts|skirt|shoe|trainer|sneaker|boot|hat|cap|uniform|colou?r",
  pose: "pose|stand|sit|jump|run|arm|hand|kneel|crouch|lean|action|move|ollie|trick|walk",
  mood: "mood|expression|smil|angry|happy|sad|serious|feel|emotion|face",
  extra: "hold|prop|accessor|extra|carry|add",
};
function wcRequestIsAbout(key, instruction) {
  const words = WC_FIELD_WORDS[key];
  if (!words) return false;
  let re = words;
  if (key === "wardrobe" && typeof WC_COLOUR_HEX === "object") re += "|" + Object.keys(WC_COLOUR_HEX).map(c => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return new RegExp("\\b(" + re + ")", "i").test(String(instruction || ""));
}
// After Refine: for each template-rolled field the model changed, either keep the
// change (request was about it — the field stops rolling) or put the rolled value back.
function wcAfterRefine(prev, st, instruction) {
  const kept = [], restored = [];
  if (st.wild && st.wild.src) for (const f of WC_GLOBAL_FIELDS) {
    if (f.path === "hld" || !st.wild.src[f.path]) continue;
    const before = f.get(prev), now = f.get(st);
    if (before === now) continue;
    const key = f.path === "background" ? "background" : f.path.slice(6);
    if (wcRequestIsAbout(key, instruction)) { delete st.wild.src[f.path]; kept.push(f.label); }
    else { f.set(st, before); restored.push(f.label); }
  }
  for (const el of st.elements) {
    const src = el.wild && el.wild.src;
    if (!src) continue;
    const old = prev.elements.find(p => p.wild && p.wild.key === el.wild.key);
    if (!old) continue;
    for (const k of ELEMENT_STYLE_KEYS) {
      if (!src["style." + k]) continue;
      const before = (old.style && old.style[k]) || "", now = (el.style && el.style[k]) || "";
      if (before === now) continue;
      if (wcRequestIsAbout(k, instruction)) {
        delete src["style." + k]; kept.push(k);
        // the rolled colour's palette would tint the new outfit — unless the model chose a new one
        if (k === "wardrobe" && el.wild.palRolled && JSON.stringify(el.color_palette) === el.wild.palRolled) { el.color_palette = []; delete el.wild.palRolled; }
      }
      else { el.style = el.style || {}; if (before) el.style[k] = before; else delete el.style[k]; restored.push(k); }
    }
  }
  wcSyncSetting(st, ["background"]);   // the description's setting sentence matches whatever background stayed
  return { kept, restored };
}

/* ------------------------------------------------------------------ */
/*  Modal plumbing (same look as the app's own modals)                */
/* ------------------------------------------------------------------ */
function wcModal(id, title, maxWidth) {
  let ov = document.getElementById(id);
  if (ov) return ov._wc;
  ov = wcEl("div", { class: "overlay", id });
  const status = wcEl("span", { class: "status", style: { flex: "1" } });
  const body = wcEl("div", { class: "modal-body" });
  const foot = wcEl("div", { class: "modal-foot" }, status);
  const h2 = wcEl("h2", {}, title);
  const modal = wcEl("div", { class: "modal", style: { maxWidth: maxWidth || "760px" } },
    wcEl("div", { class: "modal-head" }, h2, wcEl("button", { class: "close", onclick: () => wcCloseModal(id) }, "×")), body, foot);
  ov.append(modal);
  let pressedSelf = false;
  ov.addEventListener("mousedown", e => { pressedSelf = e.target === ov; });
  ov.addEventListener("click", e => { if (e.target === ov && pressedSelf) wcCloseModal(id); });
  document.body.append(ov);
  ov._wc = { ov, modal, body, foot, status, h2, setStatus: (msg, cls) => { status.innerHTML = msg || ""; status.className = "status " + (cls || ""); } };
  if (typeof wcStudioAdopt === "function") wcStudioAdopt(id, modal);   // lists + templates share one window
  return ov._wc;
}
function wcOpenModal(id) { document.getElementById(id).classList.add("show"); if (typeof wcSyncStudio === "function") wcSyncStudio(); }
function wcCloseModal(id) {
  const o = document.getElementById(id); if (o) o.classList.remove("show");
  if (typeof wcStudioOnClose === "function") wcStudioOnClose(id);
  if (typeof wcSyncStudio === "function") wcSyncStudio();
}
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (wcPopEl && wcPopEl.style.display !== "none") { wcClosePop(); e.stopPropagation(); return; }
  if (wcMenuEl && wcMenuEl.style.display !== "none") { wcCloseMenu(); return; }
  // Topmost first; inside the lists + templates window: editor, then grid, then the lists.
  const rank = { wcMgrOverlay: 1, wcTplOverlay: 2, wcTplEditOverlay: 3 };
  const open = Array.from(document.querySelectorAll(".overlay.show")).filter(o => o.id.startsWith("wc"))
    .map((o, i) => [rank[o.id] || 10 + i, o.id]).sort((a, b) => a[0] - b[0]);
  if (open.length) wcCloseModal(open[open.length - 1][1]);
}, true);

/* ------------------------------------------------------------------ */
/*  Field badges + picks popover                                      */
/* ------------------------------------------------------------------ */
let wcPopEl = null;
function wcFieldInfo(path) {
  const g = WC_GLOBAL_FIELDS.find(f => f.path === path);
  if (g) return { path, label: g.label, cur: g.get(state), src: state.wild.src[path] || "", setSrc: v => { if (v) state.wild.src[path] = v; else delete state.wild.src[path]; } };
  const m = /^e:([^.]+)\.(.+)$/.exec(path);
  const el = m && state.elements.find(e => e.wild && e.wild.key === m[1]);
  const f = m && WC_EL_FIELDS.find(f => f.key === m[2]);
  if (!el || !f) return null;
  return { path, label: wcPathLabel(path), cur: f.get(el), src: el.wild.src[f.key] || "", setSrc: v => { if (v) el.wild.src[f.key] = v; else delete el.wild.src[f.key]; } };
}
/* ---- Your words win ----------------------------------------------------
   Typing your own text into a field a template rolls makes it yours: it
   stops rolling and the template leaves it alone (on roll, re-apply and
   Generate). w.mine lists those fields (st.wild for the image, el.wild per
   element); ✎ on the field lets the template roll it again. */
function wcMineRef(path, st) {
  st = st || state;
  if (WC_GLOBAL_FIELDS.some(f => f.path === path)) return { w: st.wild, key: path, tplId: st.wild && st.wild.templateId, level: "global" };
  const m = /^e:([^.]+)\.(.+)$/.exec(path);
  const el = m && st.elements.find(e => e.wild && e.wild.key === m[1]);
  return el ? { w: el.wild, key: m[2], tplId: el.wild.templateId, level: "element", el } : null;
}
function wcIsMine(w, key) { return !!(w && Array.isArray(w.mine) && w.mine.includes(key)); }
// Called as you type in a field. Returns true when the field's badge should change.
function wcMarkMine(path, value) {
  const r = wcMineRef(path);
  if (!r || !r.w || path === "hld") return false;
  const before = wcIsMine(r.w, r.key) + "|" + !!(r.w.src && r.w.src[r.key]);
  const v = String(value || "").trim();
  if (!v || WC.hasSyntax(v)) r.w.mine = (r.w.mine || []).filter(k => k !== r.key);   // empty, or wildcards: rolls again
  else {
    if (r.w.src) delete r.w.src[r.key];
    r.w.mine = Array.from(new Set([...(r.w.mine || []), r.key]));
  }
  if (r.w.mine && !r.w.mine.length) delete r.w.mine;
  return before !== wcIsMine(r.w, r.key) + "|" + !!(r.w.src && r.w.src[r.key]);
}
// ↺ Let the template roll this field again.
function wcReleaseMine(path) {
  const next = cloneState(state);
  const r = wcMineRef(path, next);
  if (!r) return;
  r.w.mine = (r.w.mine || []).filter(k => k !== r.key);
  if (!r.w.mine.length) delete r.w.mine;
  const tpl = wcGetTemplate(r.tplId), T = tpl ? wcTemplateFor(tpl, aiTarget()) : null;
  const k = r.key === "background" ? "background" : r.key.replace(/^style\./, "");
  const src = T ? (r.level === "global" ? (T.global || {})[k] : (T.element || {})[k]) : "";
  if (src) {
    r.w.src = r.w.src || {};
    r.w.src[r.key] = src;
    const f = r.level === "global" ? WC_GLOBAL_FIELDS.find(f => f.path === path) : WC_EL_FIELDS.find(f => f.key === r.key);
    f.set(r.level === "global" ? next : r.el, src);
    wcRollInto(next, { onlyPaths: new Set([path]) });
  }
  wcCommit(next, (src ? "Template rolls " : "Not yours: ") + wcPathLabel(path).toLowerCase());
  toast(src ? `The template rolls ${wcPathLabel(path).toLowerCase()} again` : "Released — no template sets this field, so it keeps its text", "ok");
}
function wcBadgeFor(path) {
  const info = wcFieldInfo(path);
  if (!info) return null;
  const mr = wcMineRef(path);
  if (mr && wcIsMine(mr.w, mr.key) && !WC.hasSyntax(info.cur)) {
    const b = wcEl("button", { class: "wc-badge mine", type: "button", title: "Your text — rolls and templates leave it alone. Click to let the template roll it again.",
      onclick: e => { e.stopPropagation(); if (confirm(`Let the template roll “${info.label}” again? Your text in it will be replaced.`)) wcReleaseMine(path); } }, "✎ yours");
    b.dataset.path = path;
    return b;
  }
  const live = WC.hasSyntax(info.cur), hasSrc = !!info.src;
  if (!live && !hasSrc) return null;
  const b = wcEl("button", {
    class: "wc-badge" + (live ? " unresolved" : ""), type: "button",
    title: live ? "Wildcards not rolled yet — click to roll / see picks" : "Rolled from wildcards — click to see picks, lock or re-roll",
    onclick: e => { e.stopPropagation(); wcOpenPop(b, path); }
  }, live ? "🎲 roll" : "🎲");
  b.dataset.path = path;
  return b;
}
function wcDecorateForm() {
  if (!state.wild) state.wild = normWild();
  for (const f of WC_GLOBAL_FIELDS) {
    const input = document.getElementById(f.input);
    if (!input) continue;
    const old = input.parentNode.querySelector(`.wc-badge[data-path="${f.path}"]`);
    if (old) old.remove();
    const b = wcBadgeFor(f.path);
    if (b) input.insertAdjacentElement("afterend", b);
  }
}
// Typing in an image-level field the template rolls makes it yours (see wcMarkMine).
document.addEventListener("input", e => {
  const f = e.target && e.target.id && WC_GLOBAL_FIELDS.find(f => f.input === e.target.id);
  if (!f || f.path === "hld" || !state.wild) return;
  if (wcMarkMine(f.path, e.target.value)) { wcDecorateForm(); scheduleSaveState(); }
});
function wcClosePop() { if (wcPopEl) wcPopEl.style.display = "none"; }
function wcOpenPop(anchor, path) {
  if (!wcPopEl) {
    wcPopEl = wcEl("div", { class: "wc-pop" });
    document.body.append(wcPopEl);
    document.addEventListener("mousedown", e => { if (wcPopEl.style.display !== "none" && !wcPopEl.contains(e.target) && !e.target.closest(".wc-badge")) wcClosePop(); });
  }
  const info = wcFieldInfo(path);
  if (!info) return;
  const tr = wcCurrentTrace();
  // this field's picks, then the template variables (shared by every field)
  const picks = tr.trace.filter(t => wcFieldOfSlot(t.id, state) === path)
    .concat(tr.trace.filter(t => t.id.startsWith("var:") && t.depth === 0).map(t => ({ ...t, token: "${" + t.id.slice(4).replace(/\.\d+$/, "") + "} = " + t.token, isVar: true })));
  const srcTa = wcEl("textarea", { rows: 3, onkeydown: wcStop, spellcheck: false }, );
  srcTa.value = info.src || (WC.hasSyntax(info.cur) ? info.cur : "");
  const rows = picks.length ? picks.map(t => {
    const locked = Object.prototype.hasOwnProperty.call(state.wild.locks, t.id);
    return wcEl("div", { class: "wc-pick" + (t.depth ? " nested" : ""), style: { paddingLeft: (t.depth * 14) + "px" } },
      wcEl("code", { title: t.id }, wcShort(t.token, 40)),
      wcEl("span", { class: "wc-pick-val" }, String(t.value).trim() || "(nothing)"),
      wcEl("button", { class: "iconbtn" + (locked ? " on" : ""), title: locked ? "Unlock this pick" : "Lock this pick — it stays when you roll again", onclick: () => { wcToggleLock(t.id, t.value); wcOpenPop(anchor, path); } }, locked ? "🔒" : "🔓"),
      wcEl("button", { class: "iconbtn", title: t.isVar ? "Re-roll this variable (every field that uses it follows)" : "Re-roll only this pick",
        onclick: () => { if (t.isVar) wcRerollVar(t.id); else wcRerollPick(t.id, path); wcReopenPop(path); } }, "↻"));
  }) : [wcEl("div", { class: "hint" }, WC.hasSyntax(info.cur) ? "Not rolled yet." : "No picks.")];
  const errs = tr.errors.length ? wcEl("div", { class: "status err" }, tr.errors.join(" · ")) : null;
  wcPopEl.replaceChildren(
    wcEl("div", { class: "wc-pop-head" }, wcEl("b", {}, info.label), wcEl("button", { class: "iconbtn", onclick: wcClosePop }, "×")),
    wcEl("label", {}, "Wildcard source"), srcTa,
    wcEl("div", { class: "wc-pop-row" },
      wcEl("button", { class: "primary", onclick: () => { info.setSrc(srcTa.value.trim()); wcRollPaths([path], "Roll " + info.label); wcReopenPop(path); } }, "🎲 Roll this field"),
      wcEl("button", { onclick: () => { info.setSrc(""); scheduleSaveState(); render(); wcClosePop(); toast("Detached — the field keeps its text and won't re-roll", "ok"); }, title: "Forget the wildcard source; keep the current text" }, "Detach")),
    wcEl("label", {}, "Picks"), wcEl("div", { class: "wc-picks" }, rows), ...(errs ? [errs] : []));
  wcPopEl.style.display = "block";
  const r = anchor.getBoundingClientRect(), pw = Math.min(420, window.innerWidth - 16);
  wcPopEl.style.width = pw + "px";
  wcPopEl.style.left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.right - pw)) + "px";
  const below = r.bottom + 6, h = wcPopEl.offsetHeight;
  wcPopEl.style.top = (below + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 6) : below) + "px";
}
function wcReopenPop(path) {
  setTimeout(() => { const b = document.querySelector(`.wc-badge[data-path="${CSS.escape(path)}"]`); if (b) wcOpenPop(b, path); else wcClosePop(); }, 0);
}

/* ------------------------------------------------------------------ */
/*  Element card: Style & wildcards section                           */
/* ------------------------------------------------------------------ */
const wcOpenStyle = new Set();   // element keys whose Style section is expanded
let wcLastFocus = null;          // last text field focused inside an element card (for "insert wildcard")
function wcListOptions(sel, placeholder) {
  sel.replaceChildren(wcEl("option", { value: "" }, placeholder));
  const names = Object.keys(wcAllLists()).sort();
  const groups = {};
  for (const n of names) { const g = n.includes("/") ? n.split("/")[0] : "(top level)"; (groups[g] = groups[g] || []).push(n); }
  for (const [g, ns] of Object.entries(groups)) sel.append(wcEl("optgroup", { label: g }, ns.map(n => wcEl("option", { value: n }, "__" + n + "__"))));
}
function wcRefreshListPickers() { document.querySelectorAll("select.wc-insert").forEach(s => wcListOptions(s, s.dataset.ph || "+ wildcard")); }
function wcInsertAtCursor(field, text) {
  if (!field) return false;
  const s = field.selectionStart ?? field.value.length, e = field.selectionEnd ?? field.value.length;
  const pre = field.value.slice(0, s), post = field.value.slice(e);
  const pad = pre && !/\s$/.test(pre) ? " " : "";
  field.value = pre + pad + text + post;
  const pos = (pre + pad + text).length;
  field.focus(); field.setSelectionRange(pos, pos);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}
function wcTemplateSelect(value, onChange, { elementOnly } = {}) {
  const sel = wcEl("select", { class: "ai-target-sel", onchange: () => onChange(sel.value) });
  sel.append(wcEl("option", { value: "" }, "— no template —"));
  const cats = {};
  for (const t of wcAllTemplates()) {
    if (elementOnly && t.scope === "global") continue;
    (cats[t.category || "Other"] = cats[t.category || "Other"] || []).push(t);
  }
  for (const [c, ts] of Object.entries(cats)) sel.append(wcEl("optgroup", { label: c }, ts.map(t => wcEl("option", { value: t.id }, t.name))));
  sel.value = value || "";
  return sel;
}
function wcElementStyleSection(el, refs) {
  el.wild = el.wild || normElWild();
  el.style = el.style || {};
  const key = el.wild.key;
  const filled = ELEMENT_STYLE_KEYS.filter(k => el.style[k]).length;
  const tpl = wcGetTemplate(el.wild.templateId);
  const det = wcEl("details", { class: "wc-style", open: wcOpenStyle.has(key) || undefined });
  det.addEventListener("toggle", () => { if (det.open) wcOpenStyle.add(key); else wcOpenStyle.delete(key); });
  det.append(wcEl("summary", {}, "🎭 Style & wildcards",
    wcEl("span", { class: "wc-sum" }, [tpl ? tpl.name : "", filled ? filled + " field" + (filled > 1 ? "s" : "") : ""].filter(Boolean).join(" · "))));
  // template + actions
  const tplSel = wcTemplateSelect(el.wild.templateId, id => wcApplyTemplateToElement(el, id), { elementOnly: true });
  tplSel.title = "Apply a style template to this element (lighting, camera, wardrobe…)";
  const ins = wcEl("select", { class: "ai-target-sel wc-insert", title: "Insert a wildcard into the last text field you clicked in this element" });
  ins.dataset.ph = "+ wildcard";
  wcListOptions(ins, "+ wildcard");
  ins.addEventListener("change", () => {
    if (!ins.value) return;
    const target = wcLastFocus && card.contains(wcLastFocus) ? wcLastFocus : refs.desc;
    wcInsertAtCursor(target, "__" + ins.value + "__");
    ins.value = "";
  });
  const card = refs.desc.closest(".element") || refs.desc.parentNode;
  det.append(wcEl("div", { class: "wc-row" }, tplSel,
    wcEl("button", { class: "ghost", title: "New picks for this element's wildcards (others stay)", onclick: () => wcRollElements(new Set([key]), "Roll element") }, "🎲 Roll"),
    ins,
    wcEl("button", { class: "ghost", title: "Clear this element's style fields", onclick: () => {
      const next = cloneState(state), n = next.elements.find(e => e.wild.key === key);
      n.style = {}; Object.keys(n.wild.src).filter(k => k.startsWith("style.")).forEach(k => delete n.wild.src[k]); n.wild.templateId = "";
      wcCommit(next, "Clear element style");
    } }, "Clear")));
  // the style fields
  const grid = wcEl("div", { class: "wc-style-grid" });
  for (const [k, label] of ELEMENT_STYLE_FIELDS) {
    if (!wcShowShotField(k, el.style[k])) continue;   // camera & lens: composite images only
    const path = wcElPath(el, "style." + k);
    const inp = wcEl("input", { type: "text", placeholder: WC_STYLE_HINTS[k] || "", onkeydown: wcStop });
    inp.value = el.style[k] || "";
    inp.addEventListener("focus", () => { wcLastFocus = inp; });
    let b = wcBadgeFor(path);
    inp.addEventListener("input", () => {
      if (inp.value.trim()) el.style[k] = inp.value; else delete el.style[k];
      if (wcMarkMine(path, inp.value)) { const nb = wcBadgeFor(path); if (b) b.replaceWith(nb || wcEl("span")); else if (nb) inp.after(nb); b = nb; scheduleSaveState(); }
      renderJSON();
    });
    const lab = wcEl("label", {}, label);
    grid.append(wcEl("div", { class: "wc-field" }, lab, wcEl("div", { class: "wc-in" }, inp, b)));
  }
  det.append(grid);
  if (!wcComposite) det.append(wcEl("div", { class: "hint", style: { margin: "4px 0 0" } }, "Camera and lens are set for the whole image. ", wcCompositeToggle()));
  det.append(wcEl("div", { class: "hint" }, "These are added to the prompt as labelled sentences (“Lighting: …”). Any field — including the description — can use wildcards: ",
    wcEl("code", {}, "__colours__"), ", ", wcEl("code", {}, "{a|b}"), ", ", wcEl("code", {}, "{2$$__clothes/hats__}"), "."));
  // badge + focus tracking for the element's own text fields
  setTimeout(() => {
    refs.desc.addEventListener("focus", () => { wcLastFocus = refs.desc; });
    card.querySelectorAll("input[type=text], textarea").forEach(f => { if (!det.contains(f)) f.addEventListener("focus", () => { wcLastFocus = f; }); });
    const b = wcBadgeFor(wcElPath(el, "desc"));
    if (b) refs.desc.insertAdjacentElement("afterend", b);
    const note = wcExampleDescNote(el, refs, card);
    if (note) refs.desc.insertAdjacentElement("beforebegin", note);
  }, 0);
  return det;
}

// The starting example's subject text ("The main product…") is easy to miss and
// then ends up in every prompt. Flag it and offer to replace it.
const WC_EXAMPLE_DESCS = ["The main product, centered in the frame and sharply in focus."];
function wcExampleDescNote(el, refs, card) {
  if (!WC_EXAMPLE_DESCS.includes(String(el.desc || "").trim())) return null;
  const hld = String(state.high_level_description || "").trim();
  const setDesc = v => { el.desc = v; refs.desc.value = v; if (refs.title) refs.title.textContent = v; renderCanvas(); renderJSON(); note.remove(); };
  const ai = () => {
    const ui = { desc: refs.desc, title: refs.title, btn: card.querySelector(".refine-row button"), input: card.querySelector(".refine-row input"), status: card.querySelector(".refine-status") };
    if (!ui.btn || !ui.input || !ui.status) { toast("Use ✨ Refine in this element's card", "bad"); return; }
    note.remove();
    refineElement(el, `Replace this placeholder with a description of the ${el.type === "subject" ? "main subject (person or animal)" : "main object"} of the overall scene, as it appears in this box: who or what it is, appearance and pose, in one or two sentences. Do not mention the box or its position.`, ui);
  };
  const note = wcEl("div", { class: "wc-example-note" },
    wcEl("span", {}, "⚠ This is still the example text, so every prompt says “the main product”. Describe this element instead:"),
    wcEl("div", { class: "wc-row", style: { marginTop: "6px" } },
      hld ? wcEl("button", { title: "Copy the high-level description into this element", onclick: () => setDesc(hld.charAt(0).toUpperCase() + hld.slice(1).replace(/[.\s]*$/, ".")) }, "Use “" + wcShort(hld, 40) + "”") : null,
      wcEl("button", { title: "Have your AI model write it from the high-level description", onclick: ai }, "✨ Write it with AI"),
      wcEl("button", { class: "ghost", onclick: () => { setDesc(""); refs.desc.focus(); } }, "Clear it")));
  return note;
}

/* ------------------------------------------------------------------ */
/*  Header button + menu                                              */
/* ------------------------------------------------------------------ */
let wcMenuEl = null;
function wcCloseMenu() { if (wcMenuEl) wcMenuEl.style.display = "none"; }
function wcSyncMenu() {
  const n = Object.keys((state.wild && state.wild.locks) || {}).length;
  const b = document.getElementById("wcLocksItem");
  if (b) b.textContent = `🔓 Clear locked picks (${n})`;
  const s = document.getElementById("wcSeed");
  if (s && document.activeElement !== s) s.value = state.wild ? state.wild.seed : "";
}
function wcBuildMenu() {
  const num = (id, v, min, max) => { const i = wcEl("input", { type: "number", id, min, max, value: v, class: "wc-num", onkeydown: wcStop, onclick: wcStop }); return i; };
  const item = (label, title, fn, extra) => wcEl("div", { class: "wc-mi" }, wcEl("button", { class: "ghost", title, onclick: () => { wcCloseMenu(); fn(); } }, label), extra || null);
  const nPick = num("wcNPick", 4, 2, 8), nBatch = num("wcNBatch", 10, 1, 200);
  const seed = wcEl("input", { type: "number", id: "wcSeed", class: "wc-num wide", title: "Wildcard seed — the same seed and locks give the same picks", onkeydown: e => { e.stopPropagation(); if (e.key === "Enter") seed.blur(); },
    onchange: () => { const v = +seed.value; if (Number.isFinite(v)) { const next = cloneState(state); next.wild.seed = v; wcRollInto(next, {}); wcCommit(next, "Set wildcard seed"); } } });
  const auto = wcEl("input", { type: "checkbox", checked: wcAutoRoll, onchange: () => { wcAutoRoll = auto.checked; wcSave(WCS_AUTOROLL_KEY, wcAutoRoll); } });
  wcMenuEl = wcEl("div", { class: "wc-menu" },
    item("🎲 Roll all", "New picks for every wildcard field (locked picks stay)", wcRollAll),
    item("🎯 Roll selected elements", "New picks only for the selected elements", wcRollSelected),
    item("🔁 Roll ×N and pick", "Roll N times and choose one", () => wcRollBatchPick(+nPick.value), nPick),
    item("✨ Roll + polish with AI", "Roll, then have your AI model turn the picks into one coherent prompt", () => wcPolish({ roll: true })),
    item("✨ Polish current with AI", "Keep the current picks; have your AI model make them read as one coherent prompt", () => wcPolish({ roll: false })),
    item("🔍 Check for clashes with AI", "Your AI model reads the prompt and lists fields that contradict each other (two places, a pose that needs a coat the outfit doesn't have…), with a fix for each", () => { wcCloseMenu(); if (typeof wcCheckClashes === "function") wcCheckClashes(); }),
    item("📦 Download batch (ZIP)", "N rolled prompts in the format the JSON tile shows", () => wcBatchDownload(+nBatch.value), nBatch),
    wcEl("hr"),
    wcEl("div", { class: "wc-mi" }, wcEl("span", { class: "wc-ml" }, "Seed"), seed,
      wcEl("button", { class: "ghost", title: "New random seed and roll", onclick: () => { wcCloseMenu(); wcRollAll(); } }, "🎲")),
    wcEl("label", { class: "toggle wc-mi" }, auto, " Auto-roll before copy / download / render"),
    wcEl("label", { class: "toggle wc-mi", title: "When a roll picks a colour (e.g. __colours__ in the clothes), that element's palette becomes those colours, so an old palette can't override the words" },
      (() => { const c = wcEl("input", { type: "checkbox", checked: wcPaletteFollow, onchange: () => { wcPaletteFollow = c.checked; wcSave(WCS_PALFOLLOW_KEY, wcPaletteFollow); } }); return c; })(),
      " Palettes follow rolled colours"),
    wcEl("label", { class: "toggle wc-mi", title: "When the background is rolled (e.g. by a style template), the high-level description ends with a short “Setting: …” sentence taken from it, so the two never name different places" },
      (() => { const c = wcEl("input", { type: "checkbox", checked: wcSettingFollow, onchange: () => { wcSettingFollow = c.checked; wcSave(WCS_SETFOLLOW_KEY, wcSettingFollow); const next = cloneState(state); wcSyncSetting(next, ["background"]); wcCommit(next, wcSettingFollow ? "Setting in description" : "No setting in description"); } }); return c; })(),
      " Description follows rolled background"),
    wcEl("label", { class: "toggle wc-mi", title: "When a template is applied, remove place, look, clothes and pose words it decides from the descriptions, by simple word matching. Off: descriptions are left as written — use 🔍 Check for clashes instead" },
      (() => { const c = wcEl("input", { type: "checkbox", checked: wcStripWords, onchange: () => { wcStripWords = c.checked; wcSave(WCS_STRIP_KEY, wcStripWords); } }); return c; })(),
      " Strip words the template decides"),
    wcCompositeToggle(null, "wc-mi"),
    item("🔓 Clear locked picks", "Unlock every locked pick", wcClearLocks),
    wcEl("hr"),
    item("📚 Wildcard lists & rules…", "Edit, import, export and sync wildcard lists", () => wcOpenManager()),
    item("🎭 Style templates…", "Pick, apply and edit style templates", () => wcOpenTemplates()));
  wcMenuEl.querySelectorAll("button").forEach(b => { if (b.textContent.startsWith("🔓 Clear")) b.id = "wcLocksItem"; });
  wcMenuEl.style.display = "none";
  document.body.append(wcMenuEl);
  document.addEventListener("mousedown", e => { if (wcMenuEl.style.display !== "none" && !wcMenuEl.contains(e.target) && !e.target.closest("#wcMenuBtn")) wcCloseMenu(); });
}
function wcToggleMenu(anchor) {
  if (!wcMenuEl) wcBuildMenu();
  if (wcMenuEl.style.display !== "none") { wcCloseMenu(); return; }
  wcSyncMenu();
  wcMenuEl.style.display = "block";
  const r = anchor.getBoundingClientRect(), w = wcMenuEl.offsetWidth;
  wcMenuEl.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left)) + "px";
  wcMenuEl.style.top = (r.bottom + 6) + "px";
}
function wcInstallHeader() {
  const after = document.getElementById("refineBtn");
  if (!after || document.getElementById("wcRollBtn")) return;
  const roll = wcEl("button", { class: "has-label", id: "wcRollBtn", title: "Roll wildcards: new picks for every 🎲 field (locked picks stay)", "aria-label": "Roll wildcards", onclick: wcRollAll }, wcEl("span", { class: "bico" }, "🎲"), wcEl("span", {}, "Roll"));
  const menu = wcEl("button", { id: "wcMenuBtn", title: "Wildcard options: roll selected, roll ×N, AI polish, batch, seed, lists", "aria-label": "Wildcard menu", onclick: e => wcToggleMenu(e.currentTarget) }, "▾");
  const tpl = wcEl("button", { class: "has-label", id: "wcTplBtn", title: "Style templates (magazine, sports game, cinematic…)", "aria-label": "Style templates", onclick: () => wcOpenStudio(true) }, wcEl("span", { class: "bico" }, "🎭"), wcEl("span", {}, "Templates"));
  const lists = wcEl("button", { class: "has-label", id: "wcListsBtn", title: "Wildcard lists & rules: edit, add lists and categories, import, sync", "aria-label": "Wildcard lists", onclick: () => wcOpenStudio(false) }, wcEl("span", { class: "bico" }, "📚"), wcEl("span", {}, "Lists"));
  const help = wcEl("button", { id: "wcHelpBtn", title: "Help: step-by-step guide, templates, wildcards and rolling", "aria-label": "Help", onclick: () => wcOpenHelp() }, "?");
  after.insertAdjacentElement("afterend", help);
  after.insertAdjacentElement("afterend", lists);
  after.insertAdjacentElement("afterend", tpl);
  after.insertAdjacentElement("afterend", menu);
  after.insertAdjacentElement("afterend", roll);
}

/* ------------------------------------------------------------------ */
/*  Style templates modal                                             */
/* ------------------------------------------------------------------ */
let wcTplCat = "All";
function wcOpenTemplates() {
  const m = wcModal("wcTplOverlay", "🎭 Style templates", "980px");
  if (!m.built) {
    m.built = true;
    m.search = wcEl("input", { type: "text", placeholder: "Search templates…", onkeydown: wcStop, oninput: () => wcRenderTemplates() });
    m.cats = wcEl("div", { class: "chip-group" });
    m.grid = wcEl("div", { class: "var-grid" });
    m.body.append(wcEl("div", { class: "hint", style: { marginTop: 0, marginBottom: "10px" } },
      "A template fills the image style (aesthetics, lighting, camera, medium, background) and the per-element style of people — any value can use wildcards, so every roll gives a new variation. ",
      "“Apply to image” also styles subject elements; “Apply to selected” styles just the selected elements."),
      m.search, m.cats, wcEl("div", { style: { height: "10px" } }), m.grid);
    m.foot.append(
      wcEl("button", { title: "How templates, lists and rolling work", onclick: () => wcOpenHelp("templates") }, "📖 Help"),
      wcEl("button", { title: "Build a template step by step from the wildcard lists", onclick: () => wcOpenWizard() }, "🧭 Template wizard"),
      (() => { const f = wcEl("input", { type: "file", multiple: true, accept: ".json,.zip", style: { display: "none" }, onchange: () => { if (typeof wcImportTemplateFiles === "function") wcImportTemplateFiles(Array.from(f.files)); f.value = ""; } });
        m.body.append(f);
        return wcEl("button", { title: "Import templates from a .json or .zip file (with the lists they use, if the file has them)", onclick: () => f.click() }, "⬆ Import"); })(),
      wcEl("button", { title: "Save templates to a file to back up or share — with the lists they use and their previews", onclick: () => { if (typeof wcOpenTemplateExport === "function") wcOpenTemplateExport(); } }, "⬇ Export…"),
      wcEl("button", { onclick: () => wcOpenTemplateEditor(null) }, "＋ New template"),
      wcEl("button", { title: "Render one picture per template with your ComfyUI workflow and use it as the template's preview", onclick: () => { if (typeof wcRenderPreviews === "function") wcRenderPreviews(); } }, "🖼 Render previews"),
      wcEl("button", { title: "Hide the templates; the lists stay", onclick: () => wcCloseModal("wcTplOverlay") }, "Hide templates"),
      wcEl("button", { class: "primary", title: "Close lists and templates", onclick: () => wcCloseModal("wcMgrOverlay") }, "Close"));
  }
  wcRenderTemplates();
  wcOpenModal("wcTplOverlay");
  setTimeout(() => m.search.focus(), 30);
}
// Template categories: the ones templates use plus empty ones made by hand.
// Fields that describe the same thing at two levels, so their values can fight
// in the prompt ("window light" for the image, "neon rim light" per element).
function wcTemplateOverlaps(G, E) {
  G = G || {}; E = E || {};
  const has = (o, k) => !!String(o[k] || "").trim();
  const out = [];
  if (has(G, "lighting") && has(E, "lighting")) out.push("Lighting is set for the whole image and for each person/object. Keep the element one only for light on that element (e.g. “rim light on her hair”), or clear one of them.");
  if (has(G, "photo") && (has(E, "camera") || has(E, "lens"))) out.push("Camera / lens is set for the whole image and Camera or Lens per element. One picture has one camera — keep it in Camera / lens unless an element really is framed differently.");
  if (has(G, "background") && has(E, "environment")) out.push("Background (whole image) and Environment / surroundings (per element) both describe the place. Use Background for where it is; leave Environment empty unless it adds something near that element.");
  if (has(G, "art_style") && has(G, "photo")) out.push("Art style is for paintings and illustrations, but this template also sets a camera — it's ignored while Camera / lens is set.");
  if (has(G, "medium") && has(G, "art_style") && /photo/i.test(G.medium)) out.push("Medium says photograph but an Art style is set too — pick one kind of picture.");
  return out;
}
function wcOverlapBox(G, E) {
  const list = wcTemplateOverlaps(G, E);
  if (!list.length) return null;
  return wcEl("div", { class: "wc-overlap" }, wcEl("b", {}, "⚠ These fields may clash in the prompt:"), wcEl("ul", {}, list.map(x => wcEl("li", {}, x))));
}
function wcTemplateCategories() {
  return Array.from(new Set([...wcLoad(WCS_TPLCATS_KEY, []), ...wcAllTemplates().map(t => t.category || "").filter(Boolean)])).sort((a, b) => a.localeCompare(b));
}
function wcAskTplCategory() {
  const c = (prompt("Name of the new template category:", "") || "").trim();
  if (!c) return null;
  wcSave(WCS_TPLCATS_KEY, Array.from(new Set([...wcLoad(WCS_TPLCATS_KEY, []), c])));
  return c;
}
// Category picker for a template: existing categories, none, or a new one.
function wcTplCatSelect(value, onPick) {
  const sel = wcEl("select", { class: "wc-tplcat", onkeydown: wcStop, title: "Category" });
  const fill = v => {
    const all = Array.from(new Set([...wcTemplateCategories(), ...(v ? [v] : [])])).sort((a, b) => a.localeCompare(b));
    sel.replaceChildren(wcEl("option", { value: "" }, "(no category)"), ...all.map(c => wcEl("option", { value: c }, c)), wcEl("option", { value: "@new" }, "＋ New category…"));
    sel.value = v || "";
  };
  fill(value);
  let prev = sel.value;
  sel.addEventListener("change", () => {
    if (sel.value === "@new") { const c = wcAskTplCategory(); fill(c === null ? prev : c); }
    prev = sel.value;
    if (onPick) onPick(sel.value);
  });
  return sel;
}
function wcSetTemplateCategory(t, cat) {
  const c = JSON.parse(JSON.stringify(t));
  delete c.builtin; delete c.modified;
  c.category = cat;
  wcSaveTemplate(c);
}
function wcRenderTemplates() {
  const m = document.getElementById("wcTplOverlay")._wc;
  const all = wcAllTemplates();
  const used = new Set(all.map(t => t.category || ""));
  const cats = ["All", ...wcTemplateCategories(), ...(used.has("") ? [""] : [])];
  if (!cats.includes(wcTplCat)) wcTplCat = "All";
  const own = new Set(wcLoad(WCS_TPLCATS_KEY, []));
  m.cats.replaceChildren(...cats.map(c => wcEl("button", { class: "chip" + (c === wcTplCat ? " on" : ""), onclick: () => { wcTplCat = c; wcRenderTemplates(); } },
      c === "" ? "No category" : c,
      c && c !== "All" && own.has(c) && !used.has(c) ? wcEl("span", { class: "wc-chip-x", title: "Remove this empty category", onclick: e => { e.stopPropagation(); wcSave(WCS_TPLCATS_KEY, wcLoad(WCS_TPLCATS_KEY, []).filter(x => x !== c)); if (wcTplCat === c) wcTplCat = "All"; wcRenderTemplates(); } }, " ✕") : null)),
    wcEl("button", { class: "chip", title: "Make a new template category", onclick: () => { const c = wcAskTplCategory(); if (c) { wcTplCat = c; wcRenderTemplates(); } } }, "＋ Category"));
  const q = m.search.value.trim().toLowerCase();
  const list = all.filter(t => (wcTplCat === "All" || (t.category || "") === wcTplCat) && (!q || JSON.stringify(t).toLowerCase().includes(q)));
  const hasSel = wcSelectedKeys().size > 0;
  const active = state.wild && state.wild.templateId;
  m.grid.replaceChildren(...list.map(t => wcEl("div", { class: "var-card" + (t.id === active ? " wc-active" : "") },
    wcTemplateThumb(t),
    wcEl("div", { class: "var-head" }, t.name, t.id === active ? wcEl("span", { class: "wc-tag" }, "in use") : null, t.modified ? wcEl("span", { class: "wc-tag" }, t.builtin ? "edited" : "yours") : null),
    wcEl("div", { class: "var-meta wc-row", style: { margin: "2px 0" } }, wcTplCatSelect(t.category || "", c => { wcSetTemplateCategory(t, c); wcRenderTemplates(); }),
      wcEl("span", {}, ({ global: "image only", element: "elements only", both: "image + elements" }[t.scope || "both"]))),
    wcEl("div", { class: "var-desc" }, wcShort((t.global && (t.global.aesthetics || t.global.lighting)) || Object.values(t.element || {})[0] || "", 150)),
    typeof wcCastSummary === "function" && wcCastSummary(t) ? wcEl("div", { class: "var-meta", title: "Extra elements this template adds by itself" }, "＋ adds: " + wcCastSummary(t)) : null,
    wcListChips(t),
    wcEl("div", { class: "wc-row" },
      t.scope !== "element" ? wcEl("button", { class: "primary", onclick: () => wcApplyTemplateReview(t, "image") }, "Apply to image") : null,
      t.scope !== "global" ? wcEl("button", { disabled: !hasSel, title: hasSel ? "" : "Select elements on the canvas first", onclick: () => wcApplyTemplateReview(t, "selected") }, "Apply to selected") : null),
    wcEl("div", { class: "wc-row" },
      wcEl("button", { class: "ghost", onclick: () => wcSampleTemplate(t) }, "Sample"),
      wcEl("button", { class: "ghost", onclick: () => wcOpenTemplateEditor(t) }, "Edit"),
      wcEl("button", { class: "ghost", title: "Export this template to a file (with the lists it uses and its preview)", onclick: () => { if (typeof wcExportTemplates === "function") wcExportTemplates([t]); } }, "⬇"),
      wcEl("button", { class: "ghost", title: "Set a preview image for this template", onclick: e => wcPreviewMenu(t, e.currentTarget) }, "🖼"),
      wcEl("button", { class: "ghost", onclick: () => { const c = JSON.parse(JSON.stringify(t)); c.id = wcNewId(t.name + "-copy"); c.name = t.name + " (copy)"; wcSaveTemplate(c); wcRenderTemplates(); } }, "Duplicate"),
      t.builtin ? (t.modified ? wcEl("button", { class: "ghost", onclick: () => { if (confirm(`Reset “${t.name}” to the built-in version?`)) { wcRestoreTemplate(t.id); wcRenderTemplates(); } } }, "Reset") : null)
        : wcEl("button", { class: "ghost", onclick: () => { if (confirm(`Delete the template “${t.name}”?`)) { wcDeleteTemplate(t.id); wcRenderTemplates(); } } }, "Delete"))
  )));
  if (!list.length) m.grid.append(wcEl("div", { class: "hint" }, wcTplCat !== "All" && !q ? "No templates in this category yet. Pick it in a template's category menu (on its card, or in Edit) to add one." : "No templates match."));
}
function wcNewId(name) { return String(name || "template").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) + "-" + Math.random().toString(36).slice(2, 6); }
function wcSampleTemplate(t, outEl) {
  const T = wcTemplateFor(t, aiTarget()), G = T.global || {}, E = T.element || {};
  const lines = [];
  for (let i = 0; i < 3; i++) {
    const fields = [];
    for (const k of [...WC_TPL_GLOBAL_KEYS, "background", "hld_suffix"]) if (G[k]) fields.push({ path: k, text: G[k] });
    for (const k of [...ELEMENT_STYLE_KEYS, "desc_prefix", "desc_suffix"]) if (E[k]) fields.push({ path: "element " + k, text: E[k] });
    if (typeof wcCastDefs === "function") wcCastDefs(t).forEach(d => { if (d) fields.push({ path: `cast “${d.name}” (${d.chance}%${d.max > 1 ? `, ${d.min}–${d.max}` : ""})`, text: d.desc || d.text }); });
    const r = WC.resolveFields(fields, { lists: wcEngineLists(), rules: [...wcGlobalRules(), ...(t.rules || [])], varDefs: t.vars || {}, seed: WC.newSeed() });
    lines.push(`— Sample ${i + 1} —\n` + fields.map(f => `${f.path}: ${r.values[f.path]}`).join("\n") + (r.errors.length ? "\n⚠ " + r.errors.join("; ") : ""));
  }
  const text = lines.join("\n\n");
  if (outEl) { outEl.textContent = text; outEl.style.display = "block"; return; }
  const m = wcModal("wcSampleOverlay", "Sample rolls", "680px");
  if (!m.built) { m.built = true; m.pre = wcEl("pre", { class: "wc-pre" }); m.body.append(m.pre); m.foot.append(wcEl("button", { class: "primary", onclick: () => wcCloseModal("wcSampleOverlay") }, "Close")); }
  m.h2.textContent = "Sample rolls · " + t.name;
  m.pre.textContent = text;
  wcOpenModal("wcSampleOverlay");
}

/* ------------------------------------------------------------------ */
/*  Template editor                                                   */
/* ------------------------------------------------------------------ */
function wcOpenTemplateEditor(t) {
  const isNew = !t;
  t = t ? JSON.parse(JSON.stringify(t)) : { id: "", name: "", category: (typeof wcTplCat === "string" && wcTplCat !== "All") ? wcTplCat : "", scope: "both", appliesTo: ["subject"], global: {}, element: {}, vars: {}, rules: [], llmNotes: "" };
  const m = wcModal("wcTplEditOverlay", "", "860px");
  m.draft = true;
  m.h2.textContent = isNew ? "＋ New style template" : "Edit template · " + t.name;
  const ta = (v, rows = 2, ph = "") => { const x = wcEl("textarea", { rows, placeholder: ph, onkeydown: wcStop, spellcheck: false }); x.value = v || ""; return x; };
  const inp = (v, ph = "") => { const x = wcEl("input", { type: "text", placeholder: ph, onkeydown: wcStop }); x.value = v || ""; return x; };
  const name = inp(t.name, "e.g. Retro tennis poster"), cat = wcTplCatSelect(t.category || "");
  const scope = wcEl("select", {}, wcEl("option", { value: "both" }, "Image + elements"), wcEl("option", { value: "global" }, "Image only"), wcEl("option", { value: "element" }, "Elements only"));
  scope.value = t.scope || "both";
  const types = ["subject", "obj", "text", "logo", "bg"];
  const applies = types.map(ty => { const c = wcEl("input", { type: "checkbox", checked: (t.appliesTo || ["subject"]).includes(ty) }); c.dataset.t = ty; return c; });
  const G = t.global || {}, E = t.element || {};
  const gInputs = {}, eInputs = {};
  const gDefs = [["aesthetics", "Aesthetics"], ["lighting", "Lighting"], ["photo", "Camera / lens"], ["medium", "Medium"], ["art_style", "Art style (non-photo)"], ["background", "Background"], ["hld_suffix", "Add to the high-level description"]];
  for (const [k] of gDefs) gInputs[k] = ta(G[k]);
  const pal = inp(Array.isArray(G.color_palette) ? G.color_palette.join(", ") : "", "#RRGGBB, #RRGGBB … (optional)");
  for (const [k] of ELEMENT_STYLE_FIELDS) eInputs[k] = ta(E[k], 1, WC_STYLE_HINTS[k]);
  eInputs.desc_prefix = ta(E.desc_prefix, 1, "text put before the description");
  eInputs.desc_suffix = ta(E.desc_suffix, 1, "text put after the description");
  const vars = ta(Object.entries(t.vars || {}).map(([k, v]) => `${k} = ${v}`).join("\n"), 3, "one per line: sport = __sports__");
  const notes = ta(t.llmNotes, 2, "extra direction for AI polish and Generate");
  const fmts = ta(t.formats ? JSON.stringify(t.formats, null, 2) : "", 3, '{"moss": {"global": {"aesthetics": "…"}}}');
  const rulesBox = wcEl("div");
  let rules = JSON.parse(JSON.stringify(t.rules || []));
  wcRulesEditor(rulesBox, rules, r => { rules = r; });
  const sampleOut = wcEl("pre", { class: "wc-pre", style: { display: "none" } });
  const overlapBox = wcEl("div");
  const castEd = typeof wcCastEditor === "function" ? wcCastEditor(t.cast) : null;
  const insert = wcEl("select", { class: "ai-target-sel wc-insert" }); insert.dataset.ph = "+ insert wildcard"; wcListOptions(insert, "+ insert wildcard");
  let lastTa = gInputs.aesthetics;
  insert.addEventListener("change", () => { if (insert.value) wcInsertAtCursor(lastTa, "__" + insert.value + "__"); insert.value = ""; });
  const row = (label, el) => wcEl("div", { class: "wc-field" }, wcEl("label", {}, label), el);
  m.body.replaceChildren(
    wcEl("div", { class: "wc-2col" }, row("Name", name), row("Category", cat)),
    wcEl("div", { class: "wc-2col" }, row("Applies to", scope), row("Element types styled by “Apply to image”", wcEl("div", { class: "wc-row" }, applies.map(c => wcEl("label", { class: "toggle" }, c, " " + c.dataset.t))))),
    wcEl("div", { class: "wc-row", style: { margin: "10px 0 4px" } }, wcEl("b", {}, "Image"), insert, wcEl("span", { class: "hint", style: { margin: 0 } }, "Wildcards work everywhere: __list__, {a|b}, {2$$a|b|c}, ${var}")),
    wcEl("div", { class: "wc-2col" }, gDefs.map(([k, l]) => row(l, gInputs[k])), row("Colour palette", pal)),
    wcEl("div", { style: { margin: "12px 0 4px" } }, wcEl("b", {}, "Per element")),
    wcEl("div", { class: "wc-2col" }, ELEMENT_STYLE_FIELDS.map(([k, l]) => { const r = row(l, eInputs[k]); r.dataset.shot = WC_SHOT_KEYS.includes(k) ? k : ""; if (!wcShowShotField(k, E[k])) r.style.display = "none"; return r; }), row("Description prefix", eInputs.desc_prefix), row("Description suffix", eInputs.desc_suffix)),
    wcCompositeToggle(on => m.body.querySelectorAll("[data-shot]").forEach(r => { if (r.dataset.shot) r.style.display = on || eInputs[r.dataset.shot].value.trim() ? "" : "none"; })),
    castEd ? wcEl("details", { class: "gen-options", open: (t.cast || []).length ? true : undefined },
      wcEl("summary", {}, "Cast — extra elements this template adds by itself" + ((t.cast || []).length ? ` (${t.cast.length})` : "")),
      wcEl("div", { class: "hint", style: { marginTop: 0 } }, "“Apply to image” adds these as elements (a referee, a crowd, a score graphic…); every roll decides again whether each one shows, how many and — for “Anywhere” — where. Move, resize or lock one on the canvas and it's yours: it stays put and stops rolling."),
      castEd.el) : null,
    wcEl("details", { class: "gen-options", open: !!(Object.keys(t.vars || {}).length || (t.rules || []).length) || undefined },
      wcEl("summary", {}, "Variables, rules, AI notes, per-format overrides"),
      row("Variables (set once per roll, use as ${name} — also usable in guards like [sport=tennis])", vars),
      wcEl("label", {}, "Rules (only while this template is in use)"), rulesBox,
      row("Notes for AI polish / Generate", notes),
      row("Per-format overrides (JSON, optional): {\"moss\": {\"global\": {…}, \"element\": {…}}, \"ideogram\": {…}}", fmts)),
    overlapBox,
    sampleOut);
  // Live check for fields that describe the same thing at two levels.
  const drawOverlaps = () => {
    const g = {}, e = {};
    for (const [k] of gDefs) g[k] = gInputs[k].value;
    for (const k of Object.keys(eInputs)) e[k] = eInputs[k].value;
    overlapBox.replaceChildren(...(wcOverlapBox(g, e) ? [wcOverlapBox(g, e)] : []));
  };
  m.body.addEventListener("input", drawOverlaps);
  drawOverlaps();
  m.body.querySelectorAll("textarea").forEach(x => x.addEventListener("focus", () => { lastTa = x; }));
  const collect = () => {
    const out = { ...t, name: name.value.trim() || "Untitled", category: cat.value === "@new" ? "" : cat.value, scope: scope.value,
      appliesTo: applies.filter(c => c.checked).map(c => c.dataset.t), global: {}, element: {}, vars: {}, rules, llmNotes: notes.value.trim() };
    for (const [k] of gDefs) if (gInputs[k].value.trim()) out.global[k] = gInputs[k].value.trim();
    if (G.photo === "" && !gInputs.photo.value.trim()) out.global.photo = "";   // keep "no camera" for art templates
    const pc = pal.value.split(/[\s,]+/).map(s => s.trim()).filter(s => /^#?[0-9a-f]{6}$/i.test(s)).map(s => (s[0] === "#" ? s : "#" + s).toUpperCase());
    if (pc.length) out.global.color_palette = pc;
    for (const k of Object.keys(eInputs)) if (eInputs[k].value.trim()) out.element[k] = eInputs[k].value.trim();
    for (const line of vars.value.split(/\n/)) { const mm = /^\s*([A-Za-z_][\w.\-]*)\s*=\s*(.*)$/.exec(line); if (mm) out.vars[mm[1]] = mm[2].trim(); }
    if (fmts.value.trim()) { try { out.formats = JSON.parse(fmts.value); } catch (err) { throw new Error("Per-format overrides aren't valid JSON: " + err.message); } }
    else delete out.formats;
    if (castEd) { const c = castEd.collect(); if (c.length) out.cast = c; else delete out.cast; }
    if (!out.id) out.id = wcNewId(out.name);
    return out;
  };
  m.foot.replaceChildren(m.status,
    wcEl("button", { onclick: () => { try { wcSampleTemplate(collect(), sampleOut); m.setStatus(""); } catch (err) { m.setStatus(err.message, "err"); } } }, "🎲 Sample"),
    wcEl("button", { onclick: () => { m.draft = false; wcCloseModal("wcTplEditOverlay"); } }, "Cancel"),
    wcEl("button", { class: "primary", onclick: () => {
      try { const out = collect(); wcSaveTemplate(out); m.draft = false; wcCloseModal("wcTplEditOverlay"); if (document.getElementById("wcTplOverlay")) wcRenderTemplates(); toast("Template saved ✓", "ok"); render(); }
      catch (err) { m.setStatus(err.message, "err"); }
    } }, "Save template"));
  m.setStatus("");
  wcOpenModal("wcTplEditOverlay");
}

/* ------------------------------------------------------------------ */
/*  Rules editor (global rules and template rules)                    */
/* ------------------------------------------------------------------ */
function wcRulesEditor(box, rules, onChange) {
  const draw = () => {
    box.replaceChildren();
    const table = wcEl("div", { class: "wc-rules" });
    rules.forEach((r, i) => {
      r.when = r.when || {}; r.then = r.then || {};
      const whenKind = wcEl("select", {}, wcEl("option", { value: "list" }, "a pick from list"), wcEl("option", { value: "var" }, "variable"), wcEl("option", { value: "always" }, "always"));
      whenKind.value = r.when.var ? "var" : r.when.list ? "list" : "always";
      const whenKey = wcEl("input", { type: "text", placeholder: "time-of-day", onkeydown: wcStop }); whenKey.value = r.when.var || r.when.list || "";
      const whenOp = wcEl("select", {}, wcEl("option", { value: "is" }, "is"), wcEl("option", { value: "isNot" }, "is not"));
      whenOp.value = r.when.isNot ? "isNot" : "is";
      const whenVals = wcEl("input", { type: "text", placeholder: "night, dusk (comma-separated, * = any)", onkeydown: wcStop });
      whenVals.value = [].concat(r.when.is || r.when.isNot || []).join(", ");
      const thenList = wcEl("input", { type: "text", placeholder: "lighting/natural", onkeydown: wcStop }); thenList.value = r.then.list || "";
      const thenOp = wcEl("select", {}, wcEl("option", { value: "exclude" }, "never pick"), wcEl("option", { value: "only" }, "only pick"), wcEl("option", { value: "force" }, "always pick"));
      thenOp.value = r.then.force ? "force" : r.then.only ? "only" : "exclude";
      const thenVals = wcEl("input", { type: "text", placeholder: "golden hour sunlight, *sun* …", onkeydown: wcStop });
      thenVals.value = [].concat(r.then.force || r.then.only || r.then.exclude || []).join(", ");
      const on = wcEl("input", { type: "checkbox", checked: r.enabled !== false, title: "Rule on/off" });
      const nm = wcEl("input", { type: "text", placeholder: "rule name", onkeydown: wcStop }); nm.value = r.name || "";
      const split = s => s.split(",").map(x => x.trim()).filter(Boolean);
      const save = () => {
        const w = {};
        if (whenKind.value !== "always" && whenKey.value.trim()) { w[whenKind.value] = whenKey.value.trim(); if (split(whenVals.value).length) w[whenOp.value] = split(whenVals.value); }
        const th = { list: thenList.value.trim() };
        if (thenOp.value === "force") th.force = split(thenVals.value)[0] || ""; else th[thenOp.value] = split(thenVals.value);
        rules[i] = { name: nm.value.trim(), enabled: on.checked, when: w, then: th };
        onChange(rules);
      };
      [whenKind, whenKey, whenOp, whenVals, thenList, thenOp, thenVals, on, nm].forEach(x => x.addEventListener("change", save));
      whenKind.addEventListener("change", () => { whenKey.disabled = whenOp.disabled = whenVals.disabled = whenKind.value === "always"; });
      whenKey.disabled = whenOp.disabled = whenVals.disabled = whenKind.value === "always";
      table.append(wcEl("div", { class: "wc-rule" },
        wcEl("div", { class: "wc-row" }, on, nm, wcEl("button", { class: "iconbtn del", title: "Delete rule", onclick: () => { rules.splice(i, 1); onChange(rules); draw(); } }, "✕")),
        wcEl("div", { class: "wc-row" }, wcEl("span", { class: "wc-ml" }, "When"), whenKind, whenKey, whenOp, whenVals),
        wcEl("div", { class: "wc-row" }, wcEl("span", { class: "wc-ml" }, "then from"), thenList, thenOp, thenVals)));
    });
    box.append(table, wcEl("button", { class: "ghost", onclick: () => { rules.push({ name: "", when: { list: "", is: [] }, then: { list: "", exclude: [] } }); onChange(rules); draw(); } }, "＋ Add rule"));
  };
  draw();
}

/* ------------------------------------------------------------------ */
/*  Wildcard manager                                                  */
/* ------------------------------------------------------------------ */
let wcMgrSel = null, wcMgrTab = "lists";
function wcOpenManager(tab) {
  const m = wcModal("wcMgrOverlay", "📚 Wildcard lists & rules", "1060px");
  if (!m.built) {
    m.built = true;
    m.tabs = wcEl("div", { class: "seg" });
    m.content = wcEl("div");
    m.file = wcEl("input", { type: "file", multiple: true, accept: ".txt,.yaml,.yml,.json,.zip", style: { display: "none" }, onchange: () => { wcImportFiles(Array.from(m.file.files)); m.file.value = ""; } });
    m.body.append(m.tabs, wcEl("div", { style: { height: "12px" } }), m.content, m.file);
    m.foot.append(
      wcEl("button", { title: "Import .txt lists, .yaml/.json packs or a .zip of a wildcards folder (Dynamic Prompts layout)", onclick: () => m.file.click() }, "⬆ Import"),
      wcEl("button", { title: "Everything (lists, rules, templates) as one JSON file", onclick: wcExportJSON }, "⬇ Export JSON"),
      wcEl("button", { title: "A wildcards folder as a ZIP: one .txt per list, plus _templates/", onclick: wcExportZip }, "⬇ Export ZIP"),
      wcEl("button", { title: "Sync with the wildcards/ folder next to comfy_proxy.py", onclick: () => wcSyncFolder({ interactive: true }) }, "⇅ Sync with folder"),
      wcEl("button", { title: "How lists, syntax and rules work", onclick: () => wcOpenHelp("lists") }, "📖 Help"),
      typeof wcSplitButton === "function" ? wcSplitButton("template") : null,
      wcEl("button", { class: "primary", onclick: () => wcCloseModal("wcMgrOverlay") }, "Close"));
  }
  if (tab) wcMgrTab = tab;
  wcRenderManager();
  wcOpenModal("wcMgrOverlay");
}
function wcMgrStatus(msg, cls) { const o = document.getElementById("wcMgrOverlay"); if (o) o._wc.setStatus(msg, cls); }
function wcRenderManager() {
  const m = document.getElementById("wcMgrOverlay")._wc;
  m.tabs.replaceChildren(...[["lists", "Lists"], ["rules", "Rules"], ["syntax", "Syntax"]].map(([k, l]) =>
    wcEl("button", { class: k === wcMgrTab ? "active" : "", onclick: () => { wcMgrTab = k; wcRenderManager(); } }, l)));
  if (wcMgrTab === "rules") return wcRenderRulesTab(m.content);
  if (wcMgrTab === "syntax") return m.content.replaceChildren(wcSyntaxHelp());
  // Lists tab
  const lists = wcAllLists();
  const search = wcEl("input", { type: "text", placeholder: "Filter lists…", onkeydown: wcStop });
  search.value = m._q || "";
  const tree = wcEl("div", { class: "wc-tree" });
  tree.addEventListener("scroll", () => { m._treeScroll = tree.scrollTop; });
  const groupOf = n => n.includes("/") ? n.slice(0, n.lastIndexOf("/")) : "";
  const cats = wcListCategories(lists, [...wcLoad(WCS_LISTCATS_KEY, []), ...(m._extraCats || [])]);
  m._collapsed = m._collapsed || new Set(wcLoad(WCS_LISTCOLLAPSE_KEY, []));
  if (wcMgrSel && lists[wcMgrSel]) m._cat = null;   // a list is selected, not a category
  if (m._cat && !cats.includes(m._cat)) m._cat = null;
  const saveCollapsed = () => wcSave(WCS_LISTCOLLAPSE_KEY, Array.from(m._collapsed));
  const drawTree = () => {
    const keepScroll = tree.scrollTop;
    m._q = search.value;
    const q = search.value.trim().toLowerCase();
    const names = Object.keys(lists).filter(n => !q || n.includes(q) || lists[n].text.toLowerCase().includes(q)).sort();
    // Build the folder tree: categories, subcategories, lists.
    const root = { lists: [], kids: new Map() };
    const node = path => { let nd = root; if (!path) return nd; for (const seg of path.split("/")) { if (!nd.kids.has(seg)) nd.kids.set(seg, { lists: [], kids: new Map() }); nd = nd.kids.get(seg); } return nd; };
    if (!q) for (const c of cats) node(c);   // empty categories show too
    for (const n of names) node(groupOf(n)).lists.push(n);
    const countIn = nd => nd.lists.length + Array.from(nd.kids.values()).reduce((a, k) => a + countIn(k), 0);
    const pad = depth => ({ paddingLeft: (8 + depth * 14) + "px" });
    tree.replaceChildren();
    const item = (n, depth) => {
      const g = groupOf(n), count = WC.parseList(lists[n].text).length;
      tree.append(wcEl("button", { class: "wc-tree-i" + (n === wcMgrSel ? " on" : ""), style: pad(depth), onclick: () => { delete m._new; m._cat = null; wcMgrSel = n; wcRenderManager(); } },
        wcEl("span", {}, g ? n.slice(g.length + 1) : n), wcEl("em", {}, String(count) + (lists[n].modified ? (lists[n].builtin ? " ✎" : " ★") : ""))));
    };
    const head = (path, label, depth, nd) => {
      const key = path || "@root", open = !!q || !m._collapsed.has(key);
      const toggle = () => { if (m._collapsed.has(key)) m._collapsed.delete(key); else m._collapsed.add(key); saveCollapsed(); drawTree(); };
      // The arrow folds; the name selects the category (to rename, move or delete it). Clicking a selected name folds it.
      const pick = () => {
        if (m._cat === path && wcMgrSel === null && m._new === undefined) { toggle(); return; }
        delete m._new; wcMgrSel = null; m._cat = path; m._collapsed.delete(key); saveCollapsed(); wcRenderManager();
      };
      tree.append(wcEl("div", { class: "wc-tree-g" + (path && path === m._cat && !wcMgrSel ? " on" : ""), style: { paddingLeft: (4 + depth * 14) + "px" } },
        wcEl("span", { class: "wc-tree-lbl" },
          wcEl("span", { class: "wc-tree-tw", title: open ? "Collapse" : "Expand", onclick: toggle }, open ? "▾" : "▸"),
          wcEl("span", { class: path ? "wc-tree-name" : "", title: path ? `Select ${path}/ to rename, move or delete it` : "", onclick: path ? pick : toggle }, label),
          wcEl("em", {}, " " + countIn(nd))),
        wcEl("span", {},
          path ? wcEl("button", { class: "wc-tree-add", title: `New subcategory inside ${path}/`, onclick: () => { const c = wcAskCategory(m, path); if (c !== null) { m._collapsed.delete(path); saveCollapsed(); wcMgrNew(c); } } }, "＋ sub") : null,
          wcEl("button", { class: "wc-tree-add", title: path ? `New list in ${path}/` : "New list without a category", onclick: () => wcMgrNew(path) }, "＋ list"))));
      return open;
    };
    if (root.lists.length && head("", "No category", 0, root)) root.lists.forEach(n => item(n, 1));
    const walk = (nd, path, depth) => {
      for (const seg of Array.from(nd.kids.keys()).sort()) {
        const k = nd.kids.get(seg), pth = path ? path + "/" + seg : seg;
        if (q && !countIn(k)) continue;
        if (head(pth, seg + "/", depth, k)) { k.lists.forEach(n => item(n, depth + 1)); walk(k, pth, depth + 1); }
      }
    };
    walk(root, "", 0);
    if (!names.length) tree.append(wcEl("div", { class: "hint" }, q ? "No lists match." : "No lists yet."));
    if (tree.isConnected) tree.scrollTop = keepScroll;   // folding or filtering keeps your place
  };
  search.addEventListener("input", drawTree);
  drawTree();
  if (wcMgrSel && !lists[wcMgrSel]) wcMgrSel = null;
  const curCat = wcMgrSel ? groupOf(wcMgrSel) : (m._new !== undefined ? m._new : (m._cat || ""));
  const editor = wcEl("div", { class: "wc-editor" });
  if (!wcMgrSel && m._new === undefined && m._cat) {
    wcCategoryEditor(m, editor, m._cat, lists, cats);
  } else if (!wcMgrSel && m._new !== undefined) {
    // New list form: pick (or make) a category, name it.
    const catSel = wcCatSelect(cats, m._new, m);
    const nameIn = wcEl("input", { type: "text", placeholder: "e.g. hairstyles", onkeydown: e => { wcStop(e); if (e.key === "Enter") create(); } });
    const create = () => {
      const leaf = WC.normName(nameIn.value).replace(/\//g, "-");
      if (!leaf) { wcMgrStatus("Give the list a name.", "err"); nameIn.focus(); return; }
      const full = (catSel.value ? catSel.value + "/" : "") + leaf;
      if (lists[full]) { wcMgrStatus(`“${full}” already exists — opened it.`, ""); }
      else wcSetList(full, "");
      delete m._new; wcMgrSel = full; wcRenderManager();
      if (!lists[full]) wcMgrStatus(`Created __${full}__ — add one item per line, then Save.`, "ok");
    };
    editor.append(wcEl("h3", { style: { margin: "0 0 10px" } }, "New list"),
      wcEl("div", { class: "wc-row" }, wcEl("span", { class: "wc-ml" }, "Category"), catSel),
      wcEl("div", { class: "wc-row" }, wcEl("span", { class: "wc-ml" }, "Name"), nameIn),
      wcEl("div", { class: "hint" }, "A category is a folder of lists, used as ", wcEl("code", {}, "__category/name__"), ". It appears once it has a list in it."),
      wcEl("div", { class: "wc-row" }, wcEl("button", { class: "primary", onclick: create }, "Create list"), wcEl("button", { class: "ghost", onclick: () => { delete m._new; wcRenderManager(); } }, "Cancel")));
    setTimeout(() => nameIn.focus(), 30);
  } else if (!wcMgrSel) {
    editor.append(wcEl("div", { class: "hint", style: { marginTop: 0 } },
      "Pick a list to edit, or make a new one. A list is one item per line; ", wcEl("code", {}, "2::item"), " doubles its chance; ", wcEl("code", {}, "# comment"), " lines are skipped; items can contain wildcards themselves. ",
      "Use a list anywhere as ", wcEl("code", {}, "__name__"), " (folders: ", wcEl("code", {}, "__clothes/hats__"), ", or just ", wcEl("code", {}, "__hats__"), ")."));
  } else {
    const L = lists[wcMgrSel];
    const selGroup = groupOf(wcMgrSel);
    const catSel = wcCatSelect(cats, selGroup, m);
    const nameIn = wcEl("input", { type: "text", onkeydown: wcStop }); nameIn.value = selGroup ? wcMgrSel.slice(selGroup.length + 1) : wcMgrSel;
    const ta = wcEl("textarea", { rows: 18, spellcheck: false, onkeydown: wcStop, class: "wc-mono" }); ta.value = L.text;
    const uniq = wcEl("input", { type: "checkbox", checked: !!(L.opts && L.opts.unique) });
    const out = wcEl("pre", { class: "wc-pre", style: { display: "none" } });
    editor.append(
      wcEl("div", { class: "wc-row" }, wcEl("span", { class: "wc-ml" }, "Category"), catSel),
      wcEl("div", { class: "wc-row" }, wcEl("span", { class: "wc-ml" }, "Name"), nameIn, wcEl("code", { class: "wc-token", title: "Click to copy", onclick: () => copyText("__" + wcMgrSel + "__").then(() => toast("Copied __" + wcMgrSel + "__", "ok")) }, "__" + wcMgrSel + "__")),
      ta,
      wcUsedBy(wcMgrSel),
      wcEl("div", { class: "wc-row" },
        wcEl("label", { class: "toggle" }, uniq, " Unique — never repeat an item within one roll"),
        (L.pack || (L.opts && L.opts.from)) ? wcEl("span", { class: "hint", style: { margin: 0 } }, L.pack ? "read from " + L.pack + " in the folder (sync never writes it back)" : "imported from " + L.opts.from) : null),
      wcEl("div", { class: "wc-row" },
        wcEl("button", { class: "primary", onclick: () => {
          const leaf = WC.normName(nameIn.value).replace(/\//g, "-");
          const newName = leaf ? (catSel.value ? catSel.value + "/" : "") + leaf : "";
          if (!newName) { wcMgrStatus("Give the list a name.", "err"); return; }
          if (newName !== wcMgrSel && lists[newName] && !confirm(`A list called “${newName}” exists. Replace it?`)) return;
          if (newName !== wcMgrSel) wcDeleteList(wcMgrSel);
          wcSetList(newName, ta.value, { ...(L.opts || {}), unique: uniq.checked });
          wcMgrSel = newName; wcRenderManager(); wcMgrStatus("Saved ✓", "ok");
        } }, "Save"),
        wcEl("button", { onclick: () => {
          const items = WC.parseList(ta.value);
          const r = Array.from({ length: 10 }, () => WC.resolve("__" + wcMgrSel + "__", { lists: { ...wcEngineListsRaw(), [wcMgrSel]: { text: ta.value, opts: { unique: uniq.checked } } }, rules: wcGlobalRules(), seed: WC.newSeed() }));
          // Under each sample, which list gave which word — shows where every pick came from.
          const picks = x => (x.trace || []).filter(t => t.list && t.list !== wcMgrSel).map(t => `${t.list}: ${t.value}`);
          out.textContent = `${items.length} items · 10 samples (↳ = what each list picked):\n` + r.map(x => "• " + x.text + (x.errors.length ? "   ⚠ " + x.errors.join("; ") : "") + (picks(x).length ? "\n    ↳ " + picks(x).join(" · ") : "")).join("\n");
          out.style.display = "block";
        } }, "🎲 Sample 10"),
        L.builtin ? (L.modified ? wcEl("button", { class: "ghost", onclick: () => { if (confirm("Restore the built-in version of this list?")) { wcRestoreList(wcMgrSel); wcRenderManager(); } } }, "Restore built-in") : null) : null,
        wcEl("button", { class: "ghost", onclick: () => { if (confirm(`Delete the list “${wcMgrSel}”?`)) { wcDeleteList(wcMgrSel); wcMgrSel = null; wcRenderManager(); } } }, "Delete")),
      out);
  }
  m.content.replaceChildren(wcEl("div", { class: "wc-mgr" },
    wcEl("div", { class: "wc-side" }, wcEl("div", { class: "wc-row" }, search),
      wcEl("div", { class: "wc-row" },
        wcEl("button", { title: "New list (in the selected list's category)", onclick: () => wcMgrNew(wcMgrSel ? groupOf(wcMgrSel) : "") }, "＋ List"),
        wcEl("button", { title: "New category (a folder of lists)", onclick: () => { const c = wcAskCategory(m); if (c !== null) wcMgrNew(c); } }, "＋ Category"),
        wcEl("button", { title: curCat ? `New subcategory inside ${curCat}/` : "Select a list or category first", disabled: !curCat, onclick: () => { const c = wcAskCategory(m, curCat); if (c !== null) { m._collapsed.delete(curCat); saveCollapsed(); wcMgrNew(c); } } }, "＋ Subcategory")),
      tree),
    editor));
  // Re-rendering rebuilt the tree: put it back where it was, and make sure the selected list is in view.
  tree.scrollTop = m._treeScroll || 0;
  const on = tree.querySelector(".wc-tree-i.on, .wc-tree-g.on");
  if (on) { const tr = tree.getBoundingClientRect(), r = on.getBoundingClientRect(); if (r.top < tr.top || r.bottom > tr.bottom) on.scrollIntoView({ block: "nearest" }); m._treeScroll = tree.scrollTop; }
}
// Every category (folder) that has a list, including parents of nested ones.
function wcListCategories(lists, extra) {
  const out = new Set(extra || []);
  for (const n of Object.keys(lists)) {
    const parts = n.split("/");
    for (let i = 1; i < parts.length; i++) out.add(parts.slice(0, i).join("/"));
  }
  return Array.from(out).sort();
}
function wcAskCategory(m, parent) {
  const raw = prompt(parent ? `Name of the new subcategory inside ${parent}/ :` : "Name of the new category (a folder of lists, e.g. hair). Use / for a subcategory, e.g. clothes/sport:", "");
  if (raw === null) return null;
  const leaf = WC.normName(raw).replace(/\s+/g, "-");
  if (!leaf) return null;
  const c = parent ? parent + "/" + leaf : leaf;
  m._extraCats = Array.from(new Set([...(m._extraCats || []), c]));
  wcSave(WCS_LISTCATS_KEY, Array.from(new Set([...wcLoad(WCS_LISTCATS_KEY, []), c])));
  return c;
}
// The panel for a selected category: rename or move it (its lists and subcategories go along), or delete it.
function wcCatInside(path, name) { return name === path || name.startsWith(path + "/"); }
function wcCatParent(path) { return path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ""; }
function wcCategoryEditor(m, editor, path, lists, cats) {
  const inside = Object.keys(lists).filter(n => n.startsWith(path + "/"));
  const subs = cats.filter(c => c.startsWith(path + "/"));
  const leafOf = p => p.split("/").pop();
  const parentSel = wcCatSelect(cats, wcCatParent(path), m, c => wcCatInside(path, c));
  const nameIn = wcEl("input", { type: "text", onkeydown: e => { wcStop(e); if (e.key === "Enter") save(); } });
  nameIn.value = leafOf(path);
  const users = wcAllTemplates().filter(t => wcTemplateLists(t).some(x => x.lists.some(n => n.startsWith(path + "/"))));
  const save = () => {
    const leaf = WC.normName(nameIn.value).replace(/\//g, "-").replace(/\s+/g, "-");
    if (!leaf) { wcMgrStatus("Give the category a name.", "err"); nameIn.focus(); return; }
    const to = (parentSel.value ? parentSel.value + "/" : "") + leaf;
    if (to === path) { wcMgrStatus("Nothing changed.", ""); return; }
    const r = wcMoveCategory(m, path, to);
    if (!r) return;
    m._cat = to; wcRenderManager();
    wcMgrStatus(`Moved ${path}/ to ${to}/ ✓ · ${r.moved} list${r.moved === 1 ? "" : "s"}${r.refs ? ` · updated ${r.refs} reference${r.refs === 1 ? "" : "s"}` : ""}`, "ok");
  };
  const removeKeep = () => {
    const up = wcCatParent(path);
    if (inside.length && !confirm(`Remove the category “${path}/” and move its ${inside.length} list${inside.length === 1 ? "" : "s"} up into ${up ? up + "/" : "no category"}?`)) return;
    if (inside.length) { const r = wcMoveCategory(m, path, up); if (!r) return; }
    wcForgetCategory(m, path);
    m._cat = up || null; wcRenderManager();
    wcMgrStatus(`Removed ${path}/ ✓`, "ok");
  };
  const removeAll = () => {
    const warn = users.length ? `\n\nUsed by ${users.length} template${users.length === 1 ? "" : "s"}: ${users.map(t => t.name).join(", ")}. They will roll nothing from these lists.` : "";
    if (!confirm(`Delete the category “${path}/” and the ${inside.length} list${inside.length === 1 ? "" : "s"} in it?${warn}\n\nBuilt-in lists can be brought back later; your own lists cannot.`)) return;
    for (const n of inside) wcListOverlay[n] = { deleted: true, updatedAt: Date.now() };
    wcListsChanged();
    wcForgetCategory(m, path);
    m._cat = wcCatParent(path) || null; wcRenderManager();
    wcMgrStatus(`Deleted ${path}/ and ${inside.length} list${inside.length === 1 ? "" : "s"}`, "ok");
  };
  editor.append(wcEl("h3", { style: { margin: "0 0 10px" } }, "Category ", wcEl("code", {}, path + "/")),
    wcEl("div", { class: "wc-row" }, wcEl("span", { class: "wc-ml" }, "Inside"), parentSel),
    wcEl("div", { class: "wc-row" }, wcEl("span", { class: "wc-ml" }, "Name"), nameIn),
    wcEl("div", { class: "hint" }, `${inside.length} list${inside.length === 1 ? "" : "s"}`, subs.length ? ` · ${subs.length} subcategor${subs.length === 1 ? "y" : "ies"}` : "", ". ",
      inside.length ? ["Use ", wcEl("code", {}, "__" + path + "/*__"), " for a pick from any list in it. "] : "Empty: it stays until you delete it or put a list in it. ",
      users.length ? ["Used by templates: ", users.map(t => t.name).join(", "), ". Renaming updates them."] : null),
    wcEl("div", { class: "wc-row" },
      wcEl("button", { class: "primary", onclick: save }, "Save"),
      wcEl("button", { onclick: () => wcMgrNew(path) }, "＋ List here"),
      wcEl("button", { onclick: () => { const c = wcAskCategory(m, path); if (c !== null) { m._cat = c; wcRenderManager(); } } }, "＋ Subcategory")),
    wcEl("div", { class: "wc-row", style: { marginTop: "14px" } },
      inside.length
        ? [wcEl("button", { class: "ghost", title: "The lists stay, one level up", onclick: removeKeep }, "Remove category, keep lists"),
           wcEl("button", { class: "ghost wc-danger", onclick: removeAll }, `Delete category and its ${inside.length} list${inside.length === 1 ? "" : "s"}`)]
        : wcEl("button", { class: "ghost wc-danger", onclick: removeKeep }, "Delete category")));
}
// Forget a category made by hand (and its subcategories), so an empty one disappears.
function wcForgetCategory(m, path) {
  const keep = c => !wcCatInside(path, c);
  wcSave(WCS_LISTCATS_KEY, wcLoad(WCS_LISTCATS_KEY, []).filter(keep));
  m._extraCats = (m._extraCats || []).filter(keep);
  if (m._collapsed) { for (const k of Array.from(m._collapsed)) if (wcCatInside(path, k)) m._collapsed.delete(k); wcSave(WCS_LISTCOLLAPSE_KEY, Array.from(m._collapsed)); }
}
// Move every list under from/ to to/ (to may be "" for no category). References written with the
// full path (__from/x__, rule lists) follow. Returns { moved, refs }, or null when cancelled.
function wcMoveCategory(m, from, to) {
  const lists = wcAllLists();
  const re = n => to ? to + "/" + n.slice(from.length + 1) : n.slice(from.length + 1);
  const moves = Object.keys(lists).filter(n => n.startsWith(from + "/")).map(n => [n, re(n)]);
  const sources = new Set(moves.map(x => x[0]));
  const clash = moves.filter(([, b]) => lists[b] && !sources.has(b)).map(x => x[1]);
  if (clash.length && !confirm(`These lists already exist and would be replaced:\n\n${clash.join("\n")}\n\nGo on?`)) return null;
  const now = Date.now();
  for (const [a, b] of moves) { const L = lists[a]; wcListOverlay[b] = { text: L.text, opts: L.opts || {}, updatedAt: now }; }
  for (const [a] of moves) if (!moves.some(([, b]) => b === a)) wcListOverlay[a] = { deleted: true, updatedAt: now };
  // Hand-made (possibly empty) subcategories move too.
  const saved = wcLoad(WCS_LISTCATS_KEY, []);
  const moveCat = c => wcCatInside(from, c) ? (to ? to + c.slice(from.length) : c.slice(from.length + 1)) : c;
  wcSave(WCS_LISTCATS_KEY, Array.from(new Set([...saved.map(moveCat), ...(to ? [to] : [])].filter(Boolean))));
  m._extraCats = Array.from(new Set((m._extraCats || []).map(moveCat).filter(Boolean)));
  // Rewrite full-path references in templates, lists and rules.
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const refRe = new RegExp("__" + esc(from) + "/", "g"), ruleRe = new RegExp('("list"\\s*:\\s*")' + esc(from) + "/", "g");
  const toRef = "__" + (to ? to + "/" : "");
  let refs = 0;
  const fix = s => s.replace(refRe, () => { refs++; return toRef; }).replace(ruleRe, (_, p) => { refs++; return p + (to ? to + "/" : ""); });
  for (const t of wcAllTemplates()) {
    const before = JSON.stringify(t), after = fix(before);
    if (after !== before) wcSaveTemplate(JSON.parse(after));
  }
  for (const [n, L] of Object.entries(wcAllLists())) {
    if (wcListOverlay[n] && wcListOverlay[n].deleted) continue;
    const t2 = fix(L.text);
    if (t2 !== L.text) wcListOverlay[n] = { text: t2, opts: L.opts || {}, updatedAt: now };
  }
  const rulesBefore = JSON.stringify(wcGlobalRules()), rulesAfter = fix(rulesBefore);
  if (rulesAfter !== rulesBefore) wcSetGlobalRules(JSON.parse(rulesAfter));
  wcListsChanged();
  return { moved: moves.length, refs };
}
function wcCatSelect(cats, value, m, exclude) {
  const sel = wcEl("select", { onkeydown: wcStop });
  const fill = v => {
    const all = Array.from(new Set([...cats, ...(m._extraCats || []), ...(v ? [v] : [])])).filter(c => !exclude || !exclude(c)).sort();
    sel.replaceChildren(wcEl("option", { value: "" }, "(no category)"), ...all.map(c => wcEl("option", { value: c }, "\u00a0\u00a0".repeat(c.split("/").length - 1) + c.split("/").pop() + "/")),
      wcEl("option", { value: "@new" }, "＋ New category…"), ...(v ? [wcEl("option", { value: "@sub" }, `＋ New subcategory in ${v}/…`)] : []));
    sel.value = v || "";
  };
  fill(value);
  let prev = sel.value;
  sel.addEventListener("change", () => {
    if (sel.value !== "@new" && sel.value !== "@sub") { prev = sel.value; fill(prev); return; }
    const c = wcAskCategory(m, sel.value === "@sub" ? prev : "");
    fill(c === null ? prev : c); prev = sel.value;
  });
  return sel;
}
function wcMgrNew(cat) {
  const o = document.getElementById("wcMgrOverlay");
  if (!o) return;
  o._wc._new = cat || "";
  o._wc._cat = null;
  wcMgrSel = null; wcMgrTab = "lists";
  wcRenderManager();
}
function wcEngineListsRaw() { const m = {}; for (const [n, o] of Object.entries(wcAllLists())) m[n] = { text: o.text, opts: o.opts }; return m; }
function wcRenderRulesTab(box) {
  let rules = JSON.parse(JSON.stringify(wcGlobalRules()));
  const inner = wcEl("div");
  wcRulesEditor(inner, rules, r => { rules = r; });
  box.replaceChildren(
    wcEl("div", { class: "hint", style: { marginTop: 0, marginBottom: "10px" } },
      "Rules apply to every roll. “When a pick from list time-of-day is night, then from lighting/natural never pick golden hour sunlight.” ",
      "Conditions see picks made earlier in the roll (the image fields roll first, then the elements in order). Values are matched whole and case-insensitively; use * for “contains”, e.g. *sun*. ",
      "For one-off conditions inside a field, use a guard: ", wcEl("code", {}, "{[time=night] neon|[time!=night] sunlight}"), "."),
    inner,
    wcEl("div", { class: "wc-row", style: { marginTop: "10px" } },
      wcEl("button", { class: "primary", onclick: () => { wcSetGlobalRules(rules.filter(r => r.then && r.then.list)); wcMgrStatus("Rules saved ✓", "ok"); } }, "Save rules"),
      wcEl("button", { class: "ghost", onclick: () => { if (confirm("Replace your rules with the built-in ones?")) { wcRulesStore = null; localStorage.removeItem(WCS_RULES_KEY); wcRenderManager(); } } }, "Restore built-in rules")));
}
function wcSyntaxHelp() {
  const rows = [
    ["{a|b|c}", "one of the options"], ["{2$$a|b|c}", "two different options, joined with “, ”"], ["{1-3$$a|b|c}", "one to three"],
    ["{2$$ and $$a|b|c}", "custom separator"], ["{3::a|1::b}", "weights — a is three times as likely"], ["{40%? a cap}", "40% chance of “a cap”, otherwise nothing"],
    ["__colours__", "a random line from the colours list"], ["__clothes/hats__  or  __hats__", "a list in a folder"], ["__clothes/*__", "any list in the folder"],
    ["{2$$__colours__}", "two different colours"], ["${c=!__colours__}", "pick once and keep it as c"], ["${c}  ${c:red}", "use c (or red if it isn't set)"],
    ["${v=__moods__}", "v is re-rolled every time it's used"], ["{[time=night] neon|[time!=night] sun}", "guards: the option is only possible when the condition holds (var or list pick; = != ~contains; a=x,y; join with &)"],
    ["[season=winter] snowfall", "a guard at the start of a list line"],
    ["${a=!{1|2|3}} {[a=1] __x__|[a=2] __y__|[a=3] __x__ and __y__}", "if / else: pick a once, then choose by its value (a=3 gives one from x and one from y)"], ["\\{  \\}  \\|  \\_", "escape a special character"],
  ];
  return wcEl("div", {},
    wcEl("table", { class: "wc-syntax" }, rows.map(([a, b]) => wcEl("tr", {}, wcEl("td", {}, wcEl("code", {}, a)), wcEl("td", {}, b)))),
    wcEl("div", { class: "hint" }, "Compatible with Dynamic Prompts (sd-dynamic-prompts) wildcard files and syntax; guards, chance and rules are Ideogrammar extras. ",
      "Rolling keeps the field's wildcard source so you can roll again; 🔒 a pick to keep it, ↻ to re-roll just that pick. The same seed with the same locks always gives the same result."));
}

/* ------------------------------------------------------------------ */
/*  Import / export                                                   */
/* ------------------------------------------------------------------ */
async function wcImportFiles(files) {
  let lists = 0, tpls = 0, rules = 0;
  const addPack = (obj, label) => { for (const [n, items] of Object.entries(WC.parsePack(obj))) { const nm = wcSetListQuiet(n, items.join("\n"), { from: label }); if (nm) lists++; } };
  const handle = async (name, text) => {
    const lower = name.toLowerCase(), base = name.replace(/\\/g, "/").replace(/^\/+/, "");
    if (lower.endsWith(".txt")) { if (wcSetListQuiet(base.replace(/\.txt$/i, ""), text)) lists++; return; }
    if (lower.endsWith(".yaml") || lower.endsWith(".yml")) { addPack(WC.parseYaml(text) || {}, base); return; }
    if (lower.endsWith(".json")) {
      const obj = JSON.parse(text);
      if (obj && obj.format === "ideogrammar-wildcards") {
        for (const [n, o] of Object.entries(obj.lists || {})) { if (wcSetListQuiet(n, o.text != null ? o.text : o, o.opts)) lists++; }
        if (Array.isArray(obj.rules)) { wcSetGlobalRules(obj.rules); rules = obj.rules.length; }
        for (const t of obj.templates || []) { if (t && t.id) { wcSaveTemplate(t); tpls++; } }
        for (const [id, d] of Object.entries(obj.previews || {})) if (typeof d === "string" && d.startsWith("data:image/")) wcSetPreview(id, d, true);
      } else if (/(^|\/)_templates\//.test(base) || (obj && obj.global && obj.name)) {
        if (obj && obj.id) { wcSaveTemplate(obj); tpls++; }
      } else if (/(^|\/)_rules\.json$/.test(base) && Array.isArray(obj)) { wcSetGlobalRules(obj); rules = obj.length; }
      else addPack(obj, base);
    }
  };
  try {
    for (const f of files) {
      if (/\.zip$/i.test(f.name)) {
        const entries = await wcUnzip(await f.arrayBuffer());
        const root = wcCommonRoot(entries.map(e => e.name));
        for (const e of entries) await handle(e.name.slice(root.length), new TextDecoder().decode(e.data));
      } else await handle(f.name, await f.text());
    }
    _wcEngineLists = null; wcSave(WCS_LISTS_KEY, wcListOverlay); wcRefreshListPickers();
    wcRenderManager();
    const msg = `Imported ${lists} list${lists === 1 ? "" : "s"}` + (tpls ? `, ${tpls} template${tpls === 1 ? "" : "s"}` : "") + (rules ? `, ${rules} rules` : "") + " ✓";
    wcMgrStatus(msg, "ok"); toast(msg, "ok");
  } catch (err) { wcMgrStatus("Import failed: " + (err.message || err), "err"); }
}
function wcSetListQuiet(name, text, opts) {
  name = WC.normName(name);
  if (!name) return null;
  wcListOverlay[name] = { text: String(text || ""), opts: opts || {}, updatedAt: Date.now() };
  return name;
}
// Strip a single top-level folder that wraps a whole zip ("wildcards/…").
function wcCommonRoot(names) {
  const first = names[0] && names[0].includes("/") ? names[0].slice(0, names[0].indexOf("/") + 1) : "";
  return first && names.every(n => n.startsWith(first)) && first.toLowerCase().startsWith("wildcard") ? first : "";
}
function wcExportBundle() {
  const lists = {};
  for (const [n, o] of Object.entries(wcAllLists())) lists[n] = { text: o.text, opts: o.opts };
  return { format: "ideogrammar-wildcards", version: 1, lists, rules: wcGlobalRules(), previews: wcPreviewMap(), templates: wcAllTemplates().map(t => { const c = { ...t }; delete c.builtin; delete c.modified; return c; }) };
}
function wcExportJSON() {
  wcDownloadBlob(new Blob([JSON.stringify(wcExportBundle(), null, 2)], { type: "application/json" }), "ideogrammar-wildcards.json");
}
function wcExportZip() {
  const b = wcExportBundle(), files = [];
  for (const [n, o] of Object.entries(b.lists)) files.push({ name: "wildcards/" + n + ".txt", data: o.text });
  for (const t of b.templates) files.push({ name: "wildcards/_templates/" + t.id + ".json", data: JSON.stringify(t, null, 2) });
  files.push({ name: "wildcards/_templates/_rules.json", data: JSON.stringify(b.rules, null, 2) });
  wcDownloadBlob(wcZip(files), "ideogrammar-wildcards.zip");
}

/* ------------------------------------------------------------------ */
/*  ZIP: store-only writer, deflate reader (DecompressionStream)      */
/* ------------------------------------------------------------------ */
const WC_CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function wcCrc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = WC_CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function wcZip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let offset = 0;
  const d = new Date(), dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const name = enc.encode(f.name), data = typeof f.data === "string" ? enc.encode(f.data) : f.data, crc = wcCrc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), name, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((a, p) => a + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: "application/zip" });
}
async function wcUnzip(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("not a ZIP file");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = [], dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), loff = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (name.endsWith("/") || /(^|\/)(__MACOSX|\.)/.test(name)) continue;
    if (!/\.(txt|ya?ml|json)$/i.test(name)) continue;
    const start = loff + 30 + dv.getUint16(loff + 26, true) + dv.getUint16(loff + 28, true);
    const raw = u8.subarray(start, start + csize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) {
      if (typeof DecompressionStream === "undefined") throw new Error("this browser can't unzip; extract the ZIP and import the files");
      data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    } else continue;
    out.push({ name, data });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/*  Folder sync through comfy_proxy.py                                */
/*    GET  /ideogrammar/wildcards            -> { root, files: [{path, mtime, size}] }
 *    GET|PUT|DELETE /ideogrammar/wildcards/<path>     raw text
 *    GET  /ideogrammar/templates            -> { root, files: [...] }
 *    GET|PUT|DELETE /ideogrammar/templates/<name>.json                       */
/* ------------------------------------------------------------------ */
let wcSyncCfg = wcLoad(WCS_SYNC_KEY, { auto: false, lastSync: 0, known: {} });
async function wcFetch(path, opt) {
  const base = dbBase();
  if (!base) throw new Error("no proxy address");
  const r = await fetch(base + path, opt);
  if (!r.ok) { const t = await r.text().catch(() => ""); const e = new Error(`${r.status} ${t.slice(0, 120)}`); e.status = r.status; throw e; }
  return r;
}
const wcEncPath = p => p.split("/").map(encodeURIComponent).join("/");
async function wcSyncFolder({ interactive } = {}) {
  const status = (m, c) => { wcMgrStatus(m, c); if (interactive && c) toast(m, c === "err" ? "bad" : c); };
  let listing, tlisting;
  try {
    listing = await (await wcFetch("/ideogrammar/wildcards")).json();
    tlisting = await (await wcFetch("/ideogrammar/templates")).json().catch(() => ({ files: [] }));
  } catch (err) {
    if (interactive) status("Folder sync needs comfy_proxy.py running with wildcard support (" + (err.message || err) + "). Open the editor through the proxy, or set the ComfyUI/proxy URL in ⚙ Settings.", "err");
    return false;
  }
  status('<span class="spinner"></span>Syncing…', "");
  const known = wcSyncCfg.known || {}, last = wcSyncCfg.lastSync || 0, now = Date.now();
  const newKnown = {}, conflicts = [];
  let pulled = 0, pushed = 0, removed = 0;
  // ---- lists
  const remote = {};
  for (const f of listing.files || []) {
    if (!/\.txt$/i.test(f.path)) { if (/\.(ya?ml|json)$/i.test(f.path)) remote["pack:" + f.path] = f; continue; }
    remote[WC.normName(f.path)] = f;
  }
  const local = wcAllLists();
  const tomb = Object.entries(wcListOverlay).filter(([, o]) => o && o.deleted).map(([n]) => n);
  const names = new Set([...Object.keys(local), ...Object.keys(remote).filter(k => !k.startsWith("pack:")), ...tomb]);
  const packFiles = new Set(Object.keys(remote).filter(k => k.startsWith("pack:")).map(k => k.slice(5)));
  for (const n of names) {
    const r = remote[n], l = local[n], path = n + ".txt";
    // Lists read from a .yaml/.json pack in the folder are never written back as .txt;
    // they go away when their pack file does.
    if (l && l.pack && !r) {
      if (/\.(ya?ml|json)$/i.test(l.pack) && !packFiles.has(l.pack) && known[l.pack]) { delete wcListOverlay[n]; removed++; }
      continue;
    }
    const kPath = r ? r.path : path;
    const remoteChanged = r && r.mtime > (known[kPath] || 0);
    const localChanged = (wcListOverlay[n] && (wcListOverlay[n].updatedAt || 0) > last);
    if (r && l) {
      const text = remoteChanged || !known[kPath] ? await (await wcFetch("/ideogrammar/wildcards/" + wcEncPath(r.path))).text() : null;
      if (text != null && text.replace(/\r\n/g, "\n").trimEnd() === l.text.replace(/\r\n/g, "\n").trimEnd()) { newKnown[r.path] = r.mtime; continue; }
      if (remoteChanged && localChanged) { conflicts.push({ kind: "list", n, r, text, l }); continue; }
      if (remoteChanged) { wcSetListQuiet(n, text, l.opts); wcListOverlay[n].updatedAt = last; pulled++; newKnown[r.path] = r.mtime; }
      else if (localChanged || text != null) { const res = await (await wcFetch("/ideogrammar/wildcards/" + wcEncPath(r.path), { method: "PUT", body: l.text })).json(); pushed++; newKnown[r.path] = res.mtime || now; }
      else newKnown[r.path] = r.mtime;
    } else if (r && !l) {
      const tombAt = wcListOverlay[n] && wcListOverlay[n].deleted ? wcListOverlay[n].updatedAt || 0 : 0;
      if (tombAt > last && known[r.path]) { await wcFetch("/ideogrammar/wildcards/" + wcEncPath(r.path), { method: "DELETE" }); removed++; }
      else { const text = await (await wcFetch("/ideogrammar/wildcards/" + wcEncPath(r.path))).text(); wcSetListQuiet(n, text); wcListOverlay[n].updatedAt = last; pulled++; newKnown[r.path] = r.mtime; }
    } else if (!r && l) {
      if (known[path] && !localChanged) { wcListOverlay[n] = { deleted: true, updatedAt: last }; removed++; }   // deleted in the folder
      else { const res = await (await wcFetch("/ideogrammar/wildcards/" + wcEncPath(path), { method: "PUT", body: l.text })).json(); pushed++; newKnown[path] = res.mtime || now; }
    }
  }
  // .yaml / .json packs in the folder are read (never written back)
  for (const [k, f] of Object.entries(remote)) {
    if (!k.startsWith("pack:")) continue;
    if (f.mtime <= (known[f.path] || 0)) { newKnown[f.path] = known[f.path]; continue; }
    try {
      const text = await (await wcFetch("/ideogrammar/wildcards/" + wcEncPath(f.path))).text();
      const obj = /\.json$/i.test(f.path) ? JSON.parse(text) : WC.parseYaml(text);
      for (const [n, items] of Object.entries(WC.parsePack(obj || {}))) { wcSetListQuiet(n, items.join("\n"), { pack: f.path }); wcListOverlay[WC.normName(n)].updatedAt = last; pulled++; }
      newKnown[f.path] = f.mtime;
    } catch (err) { status(`Couldn't read ${f.path}: ${err.message}`, "err"); }
  }
  // ---- templates (+ _rules.json)
  const tRemote = {};
  for (const f of tlisting.files || []) if (/\.json$/i.test(f.path)) tRemote[f.path.replace(/\.json$/i, "")] = f;
  const tLocal = {};
  for (const t of wcAllTemplates()) tLocal[t.id] = t;
  const tIds = new Set([...Object.keys(tLocal), ...Object.keys(tRemote).filter(k => k !== "_rules"), ...Object.entries(wcTplOverlay).filter(([, o]) => o && o.deleted).map(([id]) => id)]);
  const tKey = id => "tpl:" + id + ".json";
  const tplJSON = t => { const c = { ...t }; delete c.builtin; delete c.modified; delete c.updatedAt; const pv = wcGetPreview(t.id); if (pv) c.preview = pv; else delete c.preview; return JSON.stringify(c, null, 2); };
  const takeTpl = (id, t) => { if (t.preview) { wcSetPreview(id, t.preview, true, last); delete t.preview; } wcTplOverlay[id] = { ...t, id, updatedAt: last }; };
  for (const id of tIds) {
    const r = tRemote[id], l = tLocal[id], o = wcTplOverlay[id];
    const remoteChanged = r && r.mtime > (known[tKey(id)] || 0);
    const localChanged = (o && (o.updatedAt || 0) > last) || wcPreviewTime(id) > last;
    const url = "/ideogrammar/templates/" + encodeURIComponent(id) + ".json";
    if (r && l) {
      const text = remoteChanged || !known[tKey(id)] ? await (await wcFetch(url)).text() : null;
      if (text != null && JSON.stringify(JSON.parse(text)) === JSON.stringify(JSON.parse(tplJSON(l)))) { newKnown[tKey(id)] = r.mtime; continue; }
      if (remoteChanged && localChanged) { conflicts.push({ kind: "tpl", n: id, r, text, l }); continue; }
      if (remoteChanged) { takeTpl(id, JSON.parse(text)); pulled++; newKnown[tKey(id)] = r.mtime; }
      else { const res = await (await wcFetch(url, { method: "PUT", body: tplJSON(l) })).json(); pushed++; newKnown[tKey(id)] = res.mtime || now; }
    } else if (r && !l) {
      if (o && o.deleted && (o.updatedAt || 0) > last && known[tKey(id)]) { await wcFetch(url, { method: "DELETE" }); removed++; }
      else { takeTpl(id, JSON.parse(await (await wcFetch(url)).text())); pulled++; newKnown[tKey(id)] = r.mtime; }
    } else if (!r && l) {
      if (known[tKey(id)] && !localChanged) { wcTplOverlay[id] = { deleted: true, updatedAt: last }; removed++; }
      else { const res = await (await wcFetch(url, { method: "PUT", body: tplJSON(l) })).json(); pushed++; newKnown[tKey(id)] = res.mtime || now; }
    }
  }
  {
    const r = tRemote._rules, url = "/ideogrammar/templates/_rules.json";
    const localChanged = wcRulesStore && (wcRulesStore.updatedAt || 0) > last;
    if (r && r.mtime > (known["tpl:_rules.json"] || 0) && !localChanged) { const arr = JSON.parse(await (await wcFetch(url)).text()); if (Array.isArray(arr)) { wcRulesStore = { rules: arr, updatedAt: last }; wcSave(WCS_RULES_KEY, wcRulesStore); pulled++; } newKnown["tpl:_rules.json"] = r.mtime; }
    else if (!r || localChanged) { const res = await (await wcFetch(url, { method: "PUT", body: JSON.stringify(wcGlobalRules(), null, 2) })).json(); pushed++; newKnown["tpl:_rules.json"] = res.mtime || now; }
    else newKnown["tpl:_rules.json"] = r.mtime;
  }
  // ---- conflicts: ask once for all
  if (conflicts.length) {
    const keepFolder = confirm(`${conflicts.length} item${conflicts.length === 1 ? " was" : "s were"} changed both here and in the folder since the last sync:\n\n` +
      conflicts.slice(0, 12).map(c => (c.kind === "tpl" ? "template " : "list ") + c.n).join("\n") + (conflicts.length > 12 ? "\n…" : "") +
      "\n\nOK = keep the FOLDER versions\nCancel = keep the versions in this BROWSER");
    for (const c of conflicts) {
      if (c.kind === "list") {
        if (keepFolder) { wcSetListQuiet(c.n, c.text, c.l.opts); wcListOverlay[c.n].updatedAt = last; newKnown[c.r.path] = c.r.mtime; pulled++; }
        else { const res = await (await wcFetch("/ideogrammar/wildcards/" + wcEncPath(c.r.path), { method: "PUT", body: c.l.text })).json(); newKnown[c.r.path] = res.mtime || now; pushed++; }
      } else {
        const url = "/ideogrammar/templates/" + encodeURIComponent(c.n) + ".json";
        if (keepFolder) { takeTpl(c.n, JSON.parse(c.text)); newKnown[tKey(c.n)] = c.r.mtime; pulled++; }
        else { const res = await (await wcFetch(url, { method: "PUT", body: tplJSON(c.l) })).json(); newKnown[tKey(c.n)] = res.mtime || now; pushed++; }
      }
    }
  }
  // tombstones that were applied can go
  for (const [n, o] of Object.entries(wcListOverlay)) if (o && o.deleted && !(n in WC_BUILTIN_LISTS) && !Object.keys(newKnown).some(p => WC.normName(p) === n)) delete wcListOverlay[n];
  wcSyncCfg = { auto: true, lastSync: Date.now(), known: newKnown, root: listing.root };
  wcSave(WCS_SYNC_KEY, wcSyncCfg);
  _wcEngineLists = null; wcSave(WCS_LISTS_KEY, wcListOverlay); wcSave(WCS_TPL_KEY, wcTplOverlay); wcRefreshListPickers();
  if (document.getElementById("wcMgrOverlay")?.classList.contains("show")) wcRenderManager();
  status(`Synced with ${listing.root || "the wildcards folder"} ✓ · ${pulled} in, ${pushed} out${removed ? ", " + removed + " removed" : ""}`, "ok");
  return true;
}

/* ------------------------------------------------------------------ */
/*  Generate modal: style template picker                             */
/* ------------------------------------------------------------------ */
function wcInstallGenerateOption() {
  const grid = document.querySelector("#genOverlay .gen-opt-grid");
  if (!grid || document.getElementById("genStyleTpl")) return;
  const sel = wcEl("select", { id: "genStyleTpl", title: "Roll a style template and ask the model to follow it" });
  const fill = () => {
    const v = sel.value || wcLoad(WCS_GENTPL_KEY, "@current");   // default: follow the image's template
    const cur = wcGetTemplate(state.wild && state.wild.templateId);
    sel.replaceChildren(wcEl("option", { value: "" }, "None"), wcEl("option", { value: "@current" }, "The image's current template" + (cur ? " (" + cur.name + ")" : " (none yet)")));
    const cats = {};
    for (const t of wcAllTemplates()) if (t.scope !== "element") (cats[t.category || "Other"] = cats[t.category || "Other"] || []).push(t);
    for (const [c, ts] of Object.entries(cats)) sel.append(wcEl("optgroup", { label: c }, ts.map(t => wcEl("option", { value: t.id }, t.name))));
    sel.value = v;
    if (sel.value !== v) sel.value = "";
  };
  fill();
  sel.addEventListener("focus", fill);
  sel.addEventListener("change", () => wcSave(WCS_GENTPL_KEY, sel.value));
  grid.append(wcEl("div", {}, wcEl("label", {}, "Style template 🎭"), sel));
}

/* ------------------------------------------------------------------ */
/*  Styles                                                            */
/* ------------------------------------------------------------------ */
function wcInstallCSS() {
  if (document.getElementById("wcCSS")) return;
  document.head.append(wcEl("style", { id: "wcCSS" }, `
  .wc-example-note { border: 1px solid #f59e0b; background: rgba(245,158,11,.1); border-radius: 6px; padding: 7px 9px; margin: 4px 0 6px; font-size: 12px; color: #fbbf24; }
  .wc-example-note button { padding: 4px 9px; font-size: 11.5px; }
  .wc-badge { margin: 4px 0 0; padding: 2px 8px; font-size: 11px; line-height: 1.4; border-radius: 999px; background: rgba(99,102,241,.14); border: 1px solid rgba(99,102,241,.55); color: var(--text); }
  .wc-badge.unresolved { background: rgba(245,158,11,.16); border-color: #f59e0b; }
  .wc-badge.mine { background: rgba(74,222,128,.12); border-color: rgba(74,222,128,.6); }
  .wc-badge:hover { transform: none; }
  .wc-pop { position: fixed; z-index: 300; display: none; background: var(--panel-2); border: 1px solid var(--border-strong); border-radius: var(--r-lg); padding: 10px 12px 12px; box-shadow: 0 20px 60px -15px rgba(0,0,0,.85); max-height: 70vh; overflow: auto; }
  .wc-pop label { margin-top: 8px; }
  .wc-pop-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .wc-pop-row, .wc-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 8px; }
  .wc-row > input[type=text] { flex: 1; min-width: 120px; width: auto; }
  .wc-picks { border: 1px solid var(--border); border-radius: 6px; margin-top: 4px; }
  .wc-pick { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr) auto auto; gap: 6px; align-items: center; padding: 4px 6px; border-bottom: 1px solid var(--border); font-size: 12px; }
  .wc-pick:last-child { border-bottom: 0; }
  .wc-pick code { color: var(--faint); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .wc-pick.nested { opacity: .8; }
  .wc-pick-val { word-break: break-word; }
  .wc-style { margin-top: 12px; border: 1px solid var(--border); border-radius: 6px; padding: 4px 10px 10px; }
  .wc-style summary { cursor: pointer; font-size: 12px; font-weight: 600; padding: 4px 0; }
  .wc-sum { font-weight: 400; color: var(--faint); margin-left: 8px; }
  .wc-style-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 4px 10px; margin-top: 6px; }
  .wc-field label { margin-top: 6px; }
  .wc-in { display: flex; gap: 4px; align-items: center; } .wc-in input { flex: 1; min-width: 0; } .wc-in .wc-badge { margin: 0; }
  .wc-menu { position: fixed; z-index: 250; min-width: 280px; background: var(--panel-2); border: 1px solid var(--border-strong); border-radius: var(--r-lg); padding: 6px; box-shadow: 0 20px 60px -15px rgba(0,0,0,.85); }
  .wc-menu hr { border: 0; border-top: 1px solid var(--border); margin: 6px 0; }
  .wc-mi { display: flex; align-items: center; gap: 6px; padding: 1px 0; }
  .wc-mi > button { flex: 1; text-align: left; border: 0; padding: 7px 10px; }
  .wc-mi.toggle { padding: 6px 10px; font-size: 12px; margin: 0; }
  .wc-ml { font-size: 12px; color: var(--muted); padding-left: 10px; min-width: 40px; }
  .wc-num { width: 64px !important; padding: 4px 6px; } .wc-num.wide { width: 140px !important; flex: 1; }
  .wc-tag { font-size: 10px; font-weight: 500; color: var(--muted); border: 1px solid var(--border-strong); border-radius: 999px; padding: 0 6px; margin-left: 6px; }
  .var-card.wc-active { border-color: var(--accent); }
  .wc-pre { white-space: pre-wrap; word-break: break-word; font-size: 12px; background: var(--bg); border: 1px solid var(--border); border-radius: 6px; padding: 8px 10px; max-height: 320px; overflow: auto; margin-top: 10px; }
  .wc-2col { display: grid; grid-template-columns: 1fr 1fr; gap: 0 14px; }
  @media (max-width: 700px) { .wc-2col { grid-template-columns: 1fr; } .wc-mgr { grid-template-columns: 1fr !important; } }
  .wc-mgr { display: grid; grid-template-columns: 280px 1fr; gap: 14px; min-height: 420px; }
  .wc-side { display: flex; flex-direction: column; min-height: 0; }
  .wc-tree { flex: 1; overflow: auto; max-height: 56vh; border: 1px solid var(--border); border-radius: 6px; margin-top: 8px; padding: 4px; }
  .wc-tree-g { font-size: 11px; color: var(--faint); padding: 6px 6px 2px; display: flex; justify-content: space-between; align-items: center; }
  .wc-tree-add { border: 1px solid transparent; background: transparent; color: var(--faint); padding: 0 5px; margin-left: 2px; font-size: 11px; line-height: 1.5; border-radius: 4px; white-space: nowrap; }
  .wc-tree-g:hover .wc-tree-add { border-color: var(--border); }
  .wc-tree-lbl { cursor: pointer; user-select: none; flex: 1; min-width: 0; }
  .wc-tree-lbl em { font-style: normal; opacity: .7; }
  .wc-tree-tw { display: inline-block; width: 14px; cursor: pointer; }
  .wc-tree-name { cursor: pointer; border-radius: 3px; padding: 0 2px; }
  .wc-tree-name:hover { color: var(--text, #e5e7eb); text-decoration: underline; }
  .wc-tree-g.on { background: rgba(243,36,70,.16); border-radius: 4px; }
  .wc-tree-g.on .wc-tree-name { color: var(--text, #e5e7eb); font-weight: 600; }
  .wc-danger { color: #f87171; }
  .wc-tplcat { font-size: 11.5px; padding: 2px 6px; max-width: 170px; }
  .wc-chip-x { opacity: .7; }
  .wc-tree-add:hover { color: var(--text, #e5e7eb); transform: none; }
  .wc-tree-i { display: flex; width: 100%; justify-content: space-between; gap: 8px; border: 0; background: transparent; padding: 4px 8px; font-size: 12.5px; text-align: left; }
  .wc-tree-i.in { padding-left: 18px; } .wc-tree-i.on { background: rgba(243,36,70,.16); } .wc-tree-i em { color: var(--faint); font-style: normal; font-size: 11px; }
  .wc-tree-i:hover { transform: none; }
  .wc-editor textarea { margin-top: 8px; }
  .wc-mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12.5px; }
  .wc-token { cursor: pointer; font-size: 12px; color: var(--accent-2); }
  .wc-rules { display: flex; flex-direction: column; gap: 8px; margin: 6px 0; }
  .wc-rule { border: 1px solid var(--border); border-radius: 6px; padding: 2px 8px 8px; }
  .wc-rule select { width: auto; } .wc-rule input[type=checkbox] { width: auto; }
  .wc-syntax { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  .wc-syntax td { padding: 5px 8px; border-bottom: 1px solid var(--border); vertical-align: top; }
  .wc-syntax td:first-child { white-space: nowrap; }
  `));
}

/* ------------------------------------------------------------------ */
/*  Boot                                                              */
/* ------------------------------------------------------------------ */
(function wcBoot() {
  wcInstallCSS();
  wcInstallHeader();
  wcInstallGenerateOption();
  if (!state.wild) state.wild = normWild();
  render();   // first paint happened before this script loaded: add the Style sections and badges
  if (wcSyncCfg.auto && dbBase()) wcSyncFolder({ interactive: false }).catch(() => {});
})();
