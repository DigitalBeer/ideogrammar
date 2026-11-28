/* wildcards-share.js — import and export style templates.
 * A template file holds the templates, and (optionally) the lists they roll
 * from and their preview pictures, so a template shared with someone works on
 * their machine too:
 *   { format: "ideogrammar-templates", version: 1, templates: [...],
 *     lists: { name: { text, opts } }, previews: { id: "data:image/…" } }
 * Built-in lists nobody edited are left out (every copy of Ideogrammar has
 * them). Import also reads a single template .json, the full wildcards bundle
 * (⬇ Export JSON in Lists — its rules are left alone) and ZIPs of either.
 * Loaded after wildcards-wizard.js.
 */
"use strict";

const WC_TPL_FORMAT = "ideogrammar-templates";

function wcTemplateClean(t) { const c = JSON.parse(JSON.stringify(t)); delete c.builtin; delete c.modified; return c; }
function wcTplSlug(s) { return String(s || "templates").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "templates"; }

// The lists these templates roll from, following lists that use other lists.
// Only lists that aren't the untouched built-in ones.
function wcListsForTemplates(tpls) {
  const all = wcAllLists(), engine = wcEngineLists(), want = new Set();
  const add = ref => { for (const n of WC.lookup(engine, String(ref).replace(/\$\{[^}]*\}/g, "*")).lists) want.add(n); };
  for (const t of tpls) {
    for (const x of wcTemplateLists(t)) x.lists.forEach(n => want.add(n));
    for (const r of t.rules || []) { if (r.when && r.when.list) add(r.when.list); if (r.then && r.then.list) add(r.then.list); }
  }
  const queue = [...want];
  while (queue.length) {
    const L = all[queue.pop()];
    if (!L) continue;
    for (const r of WC.listRefs(L.text)) for (const m of WC.lookup(engine, r.replace(/\$\{[^}]*\}/g, "*")).lists) if (!want.has(m)) { want.add(m); queue.push(m); }
  }
  const out = {};
  for (const n of Array.from(want).sort()) { const L = all[n]; if (L && (!L.builtin || L.modified)) out[n] = { text: L.text, opts: L.opts || {} }; }
  return out;
}

function wcExportTemplates(tpls, { lists = true, previews = true, file } = {}) {
  if (!tpls.length) { toast("No templates to export.", "bad"); return; }
  const out = { format: WC_TPL_FORMAT, version: 1, exportedAt: new Date().toISOString(), templates: tpls.map(wcTemplateClean) };
  let nl = 0, np = 0;
  if (lists) { out.lists = wcListsForTemplates(tpls); nl = Object.keys(out.lists).length; }
  if (previews) {
    const p = {};
    for (const t of tpls) { const d = wcGetPreview(t.id) || t.preview; if (typeof d === "string" && d.startsWith("data:image/")) p[t.id] = d; }
    if (Object.keys(p).length) { out.previews = p; np = Object.keys(p).length; }
  }
  const name = file || (tpls.length === 1 ? "template-" + wcTplSlug(tpls[0].name) : "ideogrammar-templates") + ".json";
  wcDownloadBlob(new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }), name);
  toast(`Exported ${tpls.length} template${tpls.length === 1 ? "" : "s"}` + (nl ? `, ${nl} list${nl === 1 ? "" : "s"}` : "") + (np ? `, ${np} preview${np === 1 ? "" : "s"}` : "") + ` → ${name}`, "ok");
}

// ⬇ Export… in the templates window: which templates, and what to include.
function wcOpenTemplateExport() {
  const m = wcModal("wcTplExportOverlay", "⬇ Export templates", "520px");
  const all = wcAllTemplates();
  const cat = typeof wcTplCat === "string" && wcTplCat !== "All" ? wcTplCat : null;
  const choices = [
    ["all", `All templates (${all.length})`, all],
    ...(cat !== null ? [["cat", `Category “${cat || "No category"}” (${all.filter(t => (t.category || "") === cat).length})`, all.filter(t => (t.category || "") === cat)]] : []),
    ["mine", `Only your own and edited ones (${all.filter(t => t.modified).length})`, all.filter(t => t.modified)],
  ];
  const radios = choices.map(([k, label], i) => { const r = wcEl("input", { type: "radio", name: "wcTplExp", value: k, checked: i === (cat !== null ? 1 : 0) }); return wcEl("label", { class: "toggle", style: { display: "flex" } }, r, " " + label); });
  const lists = wcEl("input", { type: "checkbox", checked: true }), prev = wcEl("input", { type: "checkbox", checked: true });
  m.body.replaceChildren(
    wcEl("div", { class: "wc-field" }, wcEl("label", {}, "Which templates"), ...radios),
    wcEl("label", { class: "toggle", style: { display: "flex", marginTop: "10px" }, title: "So the templates work on another machine. Built-in lists nobody edited are left out — everyone has them." }, lists, " Include the lists they use (your own and edited ones)"),
    wcEl("label", { class: "toggle", style: { display: "flex" } }, prev, " Include preview pictures"),
    wcEl("div", { class: "hint" }, "Your rules (Lists → Rules) aren't included; a template's own rules always are. Single templates: ⬇ on the template's card."));
  m.foot.replaceChildren(m.status,
    wcEl("button", { onclick: () => wcCloseModal("wcTplExportOverlay") }, "Cancel"),
    wcEl("button", { class: "primary", onclick: () => {
      const k = (m.body.querySelector('input[name="wcTplExp"]:checked') || {}).value || "all";
      const ch = choices.find(c => c[0] === k);
      const file = k === "cat" ? "templates-" + wcTplSlug(cat || "no-category") + ".json" : k === "mine" ? "my-templates.json" : null;
      wcExportTemplates(ch[2], { lists: lists.checked, previews: prev.checked, file });
      wcCloseModal("wcTplExportOverlay");
    } }, "⬇ Download"));
  m.setStatus("");
  wcOpenModal("wcTplExportOverlay");
}

// Read template files: .json (template bundle, one template, a list of
// templates, or the full wildcards bundle) or .zip of them.
async function wcReadTemplateFiles(files) {
  const got = { templates: [], lists: {}, previews: {} };
  const take = (obj, name) => {
    if (!obj || typeof obj !== "object") return;
    if (Array.isArray(obj)) { obj.forEach(o => take(o, name)); return; }
    if (obj.format === WC_TPL_FORMAT || obj.format === "ideogrammar-wildcards") {
      (obj.templates || []).forEach(t => take(t, name));
      for (const [n, o] of Object.entries(obj.lists || {})) got.lists[n] = { text: o && o.text != null ? String(o.text) : String(o || ""), opts: (o && o.opts) || {} };
      for (const [id, d] of Object.entries(obj.previews || {})) if (typeof d === "string" && d.startsWith("data:image/")) got.previews[id] = d;
      return;
    }
    if (obj.name && (obj.global || obj.element || obj.cast)) {
      const t = wcTemplateClean(obj);
      if (!t.id) t.id = wcNewId(t.name);
      if (typeof t.preview === "string" && t.preview.startsWith("data:image/")) got.previews[t.id] = t.preview;
      delete t.preview;
      got.templates.push(t);
      return;
    }
    throw new Error(`“${name}” isn't a template file`);
  };
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) {
      const entries = await wcUnzip(await f.arrayBuffer());
      const root = wcCommonRoot(entries.map(e => e.name));
      for (const e of entries) {
        const n = e.name.slice(root.length), text = new TextDecoder().decode(e.data);
        if (/\.json$/i.test(n) && !/(^|\/)_rules\.json$/i.test(n)) { try { take(JSON.parse(text), n); } catch (_) { /* not a template */ } }
        else if (/\.txt$/i.test(n)) got.lists[WC.normName(n.replace(/\.txt$/i, ""))] = { text, opts: {} };
      }
    } else take(JSON.parse(await f.text()), f.name);
  }
  return got;
}

async function wcImportTemplateFiles(files) {
  let got;
  try { got = await wcReadTemplateFiles(files); }
  catch (err) { toast("Import failed: " + (err.message || err), "bad"); return; }
  if (!got.templates.length) { toast("No templates found in " + (files.length === 1 ? files[0].name : "those files") + ".", "bad"); return; }
  const same = (a, b) => { const k = o => { const c = wcTemplateClean(o); delete c.updatedAt; return JSON.stringify(c); }; return k(a) === k(b); };
  // Templates with the same id: identical ones are skipped; different ones → replace, or import as copies.
  const clash = got.templates.filter(t => { const cur = wcGetTemplate(t.id); return cur && !same(cur, t); });
  const dup = new Set(got.templates.filter(t => { const cur = wcGetTemplate(t.id); return cur && same(cur, t); }).map(t => t.id));
  let asCopies = false;
  if (clash.length) asCopies = !confirm(`${clash.length} template${clash.length === 1 ? "" : "s"} you already have ${clash.length === 1 ? "is" : "are"} different in the file:\n\n${clash.map(t => "• " + t.name).join("\n")}\n\nOK = replace yours with the imported version\nCancel = keep yours and import these as copies`);
  // Lists with the same name but different items → replace, or keep yours.
  const all = wcAllLists();
  const listClash = Object.keys(got.lists).filter(n => all[n] && all[n].text.trim() !== got.lists[n].text.trim());
  let keepLists = false;
  if (listClash.length) keepLists = !confirm(`${listClash.length} list${listClash.length === 1 ? "" : "s"} in the file ${listClash.length === 1 ? "has" : "have"} the same name as yours but different items:\n\n${listClash.slice(0, 15).map(n => "• " + n).join("\n")}${listClash.length > 15 ? "\n…" : ""}\n\nOK = replace your lists with the imported ones\nCancel = keep yours (the imported templates will roll from your versions)`);
  let nt = 0, nc = 0, nl = 0, np = 0;
  const clashIds = new Set(clash.map(t => t.id));
  for (const t of got.templates) {
    if (dup.has(t.id)) continue;
    let tt = t, pv = got.previews[t.id];
    if (clashIds.has(t.id) && asCopies) { tt = { ...t, id: wcNewId(t.name), name: t.name + " (imported)" }; nc++; }
    wcSaveTemplate(tt); nt++;
    if (pv && !wcGetPreview(tt.id)) { wcSetPreview(tt.id, pv, true); np++; }
    else if (pv && clashIds.has(t.id) && !asCopies) { wcSetPreview(tt.id, pv, true); np++; }
  }
  for (const [n, o] of Object.entries(got.lists)) {
    if (all[n] && (keepLists || all[n].text.trim() === o.text.trim())) continue;
    if (wcSetListQuiet(n, o.text, o.opts)) nl++;
  }
  if (nl) { _wcEngineLists = null; wcSave(WCS_LISTS_KEY, wcListOverlay); wcRefreshListPickers(); }
  if (document.getElementById("wcTplOverlay")) wcRenderTemplates();
  if (document.getElementById("wcMgrOverlay")) wcRenderManager();
  const skipped = dup.size;
  toast(`Imported ${nt} template${nt === 1 ? "" : "s"}` + (nc ? ` (${nc} as cop${nc === 1 ? "y" : "ies"})` : "") + (nl ? `, ${nl} list${nl === 1 ? "" : "s"}` : "") + (np ? `, ${np} preview${np === 1 ? "" : "s"}` : "") +
    (skipped ? ` · ${skipped} already here unchanged` : "") + " ✓", nt || skipped ? "ok" : "bad");
}
