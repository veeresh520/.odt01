/* ---------- storage (IndexedDB), open/export, screens ---------- */
const IDB = {
  db: null,
  open() {
    return this.db ? Promise.resolve(this.db) : new Promise((res, rej) => {
      const r = indexedDB.open('odt-report-editor', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('docs', { keyPath: 'id' });
      r.onsuccess = () => { this.db = r.result; res(this.db); };
      r.onerror = () => rej(r.error);
    });
  },
  async tx(mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => { const t = db.transaction('docs', mode); const rq = fn(t.objectStore('docs')); t.oncomplete = () => res(rq && rq.result); t.onerror = () => rej(t.error); });
  },
  put(rec) { return this.tx('readwrite', s => s.put(rec)); },
  get(id) { return this.tx('readonly', s => s.get(id)); },
  all() { return this.tx('readonly', s => s.getAll()); },
  del(id) { return this.tx('readwrite', s => s.delete(id)); }
};

function busy(msg, frac) {
  const b = $('#busy');
  const bar = $('#busy-bar');
  if (bar) { bar.parentNode.hidden = frac == null; bar.style.width = Math.round((frac || 0) * 100) + '%'; }
  S.busy = !!msg;
  b.hidden = !msg;
  if (msg) $('#busy-msg').textContent = msg;
}

/* ---- export ---- */
const NO_DEFLATE = /\.(jpe?g|png|gif|webp)$/i;
function mediaType(path, orig) {
  if (orig.has(path)) return orig.get(path);
  return MIME[extOf(path)] || 'application/octet-stream';
}

async function buildOdt() {
  const contentStr = serialize(S.content);
  const stylesStr = dec.decode(S.files.get('styles.xml'));
  const refs = new Set();
  for (const m of (contentStr + stylesStr).matchAll(/xlink:href="(Pictures\/[^"]+)"/g)) refs.add(decodeURI(m[1]));
  const zip = new JSZip();
  zip.file('mimetype', S.files.get('mimetype') || enc.encode('application/vnd.oasis.opendocument.text'), { compression: 'STORE' });
  for (const d of S.dirs) zip.file(d, null, { dir: true });
  for (const [name, bytes] of S.files) {
    if (name === 'mimetype' || name === 'content.xml' || name === 'META-INF/manifest.xml') continue;
    if (name.startsWith('Pictures/') && !refs.has(name)) continue;
    zip.file(name, bytes, { compression: NO_DEFLATE.test(name) ? 'STORE' : 'DEFLATE' });
  }
  zip.file('content.xml', contentStr, { compression: 'DEFLATE' });
  // manifest: keep original entries, refresh the picture list
  const mdoc = parseXml(dec.decode(S.files.get('META-INF/manifest.xml')));
  const root = mdoc.documentElement;
  const orig = new Map();
  for (const e of Array.from(root.getElementsByTagNameNS(NS.manifest, 'file-entry'))) {
    const p = A(e, 'manifest:full-path');
    if (p.startsWith('Pictures/')) { orig.set(p, A(e, 'manifest:media-type')); root.removeChild(e); }
  }
  for (const p of refs) {
    if (!S.files.has(p)) continue;
    const e = mdoc.createElementNS(NS.manifest, 'manifest:file-entry');
    e.setAttributeNS(NS.manifest, 'manifest:full-path', p);
    e.setAttributeNS(NS.manifest, 'manifest:media-type', mediaType(p, orig));
    root.appendChild(e);
  }
  zip.file('META-INF/manifest.xml', serialize(mdoc), { compression: 'DEFLATE' });
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.oasis.opendocument.text' });
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}
const baseName = () => S.name.replace(/\.odt$/i, '');

async function downloadOdt() {
  busy('Preparing your .odt file…');
  try {
    const blob = await buildOdt();
    download(blob, baseName() + ' - edited.odt');
    toast('Downloaded (' + fmtMB(blob.size) + ').');
  } catch (e) { console.error(e); toast('Could not create the file: ' + e.message); }
  busy(false);
}

async function savePdf() {
  busy('Preparing pages…');
  await new Promise(r => setTimeout(r, 30));
  rerender();
  try { await document.fonts.ready; } catch (e) { /* ignore */ }
  await new Promise(r => setTimeout(r, 300));
  busy(false);
  const prev = document.title;
  document.title = baseName();
  window.print();
  document.title = prev;
}

/* ---- autosave ---- */
let saveTimer = 0, saving = false;
function setStatus(t, cls) { const s = $('#status'); s.textContent = t; s.className = cls || ''; }
function markDirty() {
  S.dirty = true;
  setStatus('Unsaved changes…', 'warn');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 2000);
}
async function saveNow() {
  if (saving) { saveTimer = setTimeout(saveNow, 800); return; }
  if (!S.id) return;
  saving = true; clearTimeout(saveTimer);
  try {
    const blob = await buildOdt();
    await IDB.put({ id: S.id, name: S.name, savedAt: Date.now(), size: blob.size, blob });
    S.dirty = false;
    setStatus('Saved ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), 'ok');
  } catch (e) { console.error(e); setStatus('Could not save in this browser. Download the .odt to keep your work.', 'bad'); }
  saving = false;
}

/* ---- open ---- */
function showHome() { $('#editor').hidden = true; $('#home').hidden = false; $('#top-actions').hidden = true; document.title = 'Report Desk'; renderRecents(); }
function showEditor() { $('#home').hidden = true; $('#editor').hidden = false; $('#top-actions').hidden = false; $('#file-name').textContent = S.name; }

/* ---- pictures that are linked from another computer (e.g. C:\Report Manager\bg.png) ---- */
const EXT_IMG = /xlink:href="((?:file:|\.\.\/|[A-Za-z]:|\/)[^"]*\.(?:png|jpe?g|gif|bmp))"/gi;
async function fixExternalBackgrounds(sStr, files) {
  const missing = new Map();
  for (const m of sStr.matchAll(EXT_IMG)) missing.set(m[1], decodeURI(m[1]).split(/[\\/]/).pop());
  for (const [raw, base] of Array.from(missing)) {
    let rec = null;
    try { rec = await IDB.get('bg:' + base.toLowerCase()); } catch (e) { /* ignore */ }
    if (rec) {
      const path = 'Pictures/' + uid() + '.' + extOf(base);
      files.set(path, new Uint8Array(await rec.blob.arrayBuffer()));
      sStr = sStr.split(raw).join(path);
      missing.delete(raw);
    }
  }
  return { sStr, missing };
}
function showBgBanner() {
  const m = S.missingBg;
  if (!m || !m.size) { $('#bgbanner').hidden = true; return; }
  const base = Array.from(m.values())[0];
  $('#bg-msg').textContent = `This report uses a page background picture (${base}) that is saved on another computer, so it is not inside the file. Choose that picture once. It will be added to this report and remembered for your other reports.`;
  $('#bgbanner').hidden = false;
}
async function applyBgPicture(file) {
  const [raw, base] = Array.from(S.missingBg)[0];
  const bytes = new Uint8Array(await file.arrayBuffer());
  const path = 'Pictures/' + uid() + '.' + (extOf(file.name) || 'png');
  S.files.set(path, bytes);
  let sStr = dec.decode(S.files.get('styles.xml')).split(raw).join(path);
  S.files.set('styles.xml', enc.encode(sStr));
  S.styles = parseXml(sStr);
  S.missingBg.delete(raw);
  try { await IDB.put({ id: 'bg:' + base.toLowerCase(), name: base, savedAt: Date.now(), size: file.size, blob: file }); } catch (e) { /* ignore */ }
  indexStyles(); $('#odt-css').textContent = genCss();
  rerender(); showBgBanner();
  toast('Background picture added.');
}

async function openFile(file, opt = {}) {
  busy('Opening ' + file.name + '…');
  await new Promise(r => setTimeout(r, 20));
  try {
    let zip;
    try { zip = await JSZip.loadAsync(file); }
    catch (e) { throw new Error('This file is damaged: it ends too early to be read (' + fmtMB(file.size) + '). If you have an older copy or a backup, open that instead.'); }
    const files = new Map(), dirs = [];
    const entries = Object.entries(zip.files);
    let nread = 0;
    await Promise.all(entries.map(async ([name, e]) => { if (e.dir) dirs.push(name); else { files.set(name, await e.async('uint8array')); busy('Reading the file…', ++nread / entries.length * 0.3); } }));
    if (!files.has('content.xml') || !files.get('content.xml').length || !files.has('styles.xml') || !files.has('META-INF/manifest.xml')) throw new Error('This file is damaged or is not an .odt text document: its main content is missing.');
    const mt = files.has('mimetype') ? dec.decode(files.get('mimetype')) : '';
    if (!/opendocument\.text/.test(mt)) throw new Error('This is not an .odt text document. Please choose a file that ends in .odt.');
    let stats = null;
    if (opt.shrink !== false) {
      stats = await shrinkImages(files, (i, n) => busy(`Making photos smaller… ${i} of ${n}`, 0.3 + 0.65 * i / n));
    }
    let cStr = dec.decode(files.get('content.xml')), sStr = dec.decode(files.get('styles.xml'));
    if (stats) for (const [o, n] of stats.renames) { cStr = cStr.split(o).join(n); sStr = sStr.split(o).join(n); }
    const fx = await fixExternalBackgrounds(sStr, files);
    sStr = fx.sStr;
    files.set('content.xml', enc.encode(cStr)); files.set('styles.xml', enc.encode(sStr));
    busy('Building the page view…', 0.97);
    await new Promise(r => setTimeout(r, 20));
    Object.assign(S, { id: opt.id || uid(), name: opt.name || file.name, files, dirs, urls: new Map(), undo: [], dirty: false });
    S.content = parseXml(cStr); S.styles = parseXml(sStr);
    indexStyles();
    $('#odt-css').textContent = genCss();
    S.missingBg = fx.missing;
    showEditor();
    doPaginate(buildBlocks());
    showBgBanner();
    $('#stage').scrollTop = 0;
    clearSelection();
    document.title = S.name;
    if (!opt.id) {
      await saveNow();
      if (stats && stats.count && stats.after < stats.before * 0.9) toast(`Photos made smaller: ${fmtMB(stats.before)} → ${fmtMB(stats.after)}. Quality stays good for reports.`, 7000);
    } else setStatus('Opened from this browser', 'ok');
  } catch (e) {
    console.error(e);
    showHome();
    $('#home-error').textContent = e.message; $('#home-error').hidden = false;
  }
  busy(false);
}

async function renderRecents() {
  const box = $('#recents'); box.innerHTML = '';
  let list = [];
  try { list = (await IDB.all()).filter(r => !String(r.id).startsWith('bg:')).sort((a, b) => b.savedAt - a.savedAt); } catch (e) { /* storage blocked */ }
  $('#recent-wrap').hidden = !list.length;
  for (const r of list) {
    const row = h('div', 'rec', box);
    const info = h('div', 'rec-info', row);
    h('div', 'rec-name', info).textContent = r.name;
    h('div', 'rec-meta', info).textContent = 'Saved ' + new Date(r.savedAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' · ' + fmtMB(r.size);
    const act = h('div', 'rec-act', row);
    const ob = h('button', 'btn pri', act); ob.textContent = 'Open';
    ob.onclick = async () => { const rec = await IDB.get(r.id); if (rec) openFile(rec.blob, { id: rec.id, name: rec.name, shrink: false }); };
    const db = h('button', 'btn', act); db.textContent = 'Download';
    db.onclick = async () => { const rec = await IDB.get(r.id); if (rec) download(rec.blob, rec.name.replace(/\.odt$/i, '') + ' - edited.odt'); };
    const xb = h('button', 'btn ghost', act); xb.textContent = 'Remove';
    xb.onclick = async () => {
      if (xb.dataset.arm !== '1') { xb.dataset.arm = '1'; xb.textContent = 'Click again'; setTimeout(() => { xb.dataset.arm = ''; xb.textContent = 'Remove'; }, 3000); return; }
      await IDB.del(r.id); renderRecents();
    };
  }
}

/* ---- boot ---- */
function boot() {
  wireEditor();
  const pick = $('#f-open');
  $('#b-open').onclick = () => { pick.value = ''; pick.click(); };
  pick.onchange = e => { if (e.target.files[0]) { $('#home-error').hidden = true; openFile(e.target.files[0]); } };
  const dz = $('#drop');
  ['dragenter', 'dragover'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); if (!$('#home').hidden) dz.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('over'); }));
  document.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f && !$('#home').hidden) { $('#home-error').hidden = true; openFile(f); } });
  $('#b-home').onclick = async () => { clearTimeout(S.relayout); await saveNow(); showHome(); };
  $('#b-bgpick').onclick = () => { $('#f-bg').value = ''; $('#f-bg').click(); };
  $('#f-bg').onchange = e => { if (e.target.files[0]) applyBgPicture(e.target.files[0]); };
  $('#b-bgskip').onclick = () => { $('#bgbanner').hidden = true; };
  $('#b-dl').onclick = downloadOdt;
  $('#b-pdf').onclick = savePdf;
  $('#b-zoomin').onclick = () => { S.zoomMul = Math.min(2, (S.zoomMul || 1) * 1.15); applyZoom(); };
  $('#b-zoomout').onclick = () => { S.zoomMul = Math.max(0.4, (S.zoomMul || 1) / 1.15); applyZoom(); };
  window.addEventListener('resize', () => { if (!$('#editor').hidden) applyZoom(); });
  window.addEventListener('beforeunload', e => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });
  window.addEventListener('afterprint', applyZoom);
  showHome();
}
document.addEventListener('DOMContentLoaded', boot);
