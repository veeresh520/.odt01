/* ---------- editing: text sync, structural edits, photos ---------- */
const xml = () => S.content;
const mk = q => S.content.createElementNS(NS[pre(q)], q);

/* ---- text -> ODF inline nodes ---- */
function encodeText(str, st, out) {
  let i = 0;
  const d = S.content;
  while (i < str.length) {
    const ch = str[i];
    if (ch === '\t') { out.push(mk('text:tab')); st.atStart = true; i++; }
    else if (ch === '\n' || ch === '\r') { out.push(mk('text:line-break')); st.atStart = true; i++; }
    else if (ch === ' ' || ch === '\u00a0') {
      let j = i; while (j < str.length && (str[j] === ' ' || str[j] === '\u00a0')) j++;
      const k = j - i;
      const sp = c => { const s = mk('text:s'); if (c > 1) setA(s, 'text:c', String(c)); out.push(s); };
      if (st.atStart) sp(k);
      else { out.push(d.createTextNode(' ')); if (k > 1) sp(k - 1); }
      st.atStart = false; i = j;
    } else {
      let j = i; while (j < str.length && !' \t\n\r\u00a0'.includes(str[j])) j++;
      out.push(d.createTextNode(str.slice(i, j))); st.atStart = false; i = j;
    }
  }
}

function collectInline(hEl, st, out) {
  for (const c of hEl.childNodes) {
    if (c.nodeType === 3) { encodeText(c.nodeValue, st, out); continue; }
    if (c.nodeType !== 1) continue;
    if (c.dataset && c.dataset.skip) continue;
    if (c.tagName === 'BR') {
      if (c === hEl.lastChild && !c.dataset.lb) continue; // browser placeholder
      out.push(mk('text:line-break')); st.atStart = true; continue;
    }
    if (c.dataset && c.dataset.n !== undefined) {
      const orig = S.nodes[+c.dataset.n];
      if (!orig) continue;
      if (c.dataset.k === 'span') rebuild(c, orig, st);
      out.push(orig); st.atStart = false;
    } else collectInline(c, st, out); // foreign element inserted by the browser: keep its text
  }
}
function rebuild(hEl, xEl, st) {
  const out = [];
  collectInline(hEl, st || { atStart: true }, out);
  while (xEl.firstChild) xEl.removeChild(xEl.firstChild);
  out.forEach(n => xEl.appendChild(n));
}

function syncPara(p) {
  const n = S.nodes[+p.dataset.n];
  if (!n) return;
  rebuild(p, n, { atStart: true });
  markDirty();
}

/* ---- undo (structural changes) ---- */
const serialize = doc => '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(doc.documentElement);
function parseXml(str) {
  const d = new DOMParser().parseFromString(str, 'application/xml');
  if (d.getElementsByTagName('parsererror').length) throw new Error('The file has damaged XML.');
  return d;
}
function snapshot() { S.undo.push(serialize(S.content)); if (S.undo.length > 15) S.undo.shift(); }
function rerender() {
  const sc = $('#stage').scrollTop;
  doPaginate(buildBlocks());
  $('#stage').scrollTop = sc;
  clearSelection();
  markDirty();
}
function undo() {
  const s = S.undo.pop();
  if (!s) return toast('Nothing to undo yet.');
  S.content = parseXml(s);
  indexStyles(); $('#odt-css').textContent = genCss();
  rerender();
  toast('Undone.');
}

/* ---- selection / toolbar state ---- */
let selFrame = null;
let lastPara = null;
function clearSelection() { lastPara = null; selFrame = null; document.querySelectorAll('.frm.sel').forEach(f => f.classList.remove('sel')); updateTools(); }
function currentCell() {
  const sel = getSelection();
  let n = sel && sel.anchorNode;
  if (n && n.nodeType === 3) n = n.parentNode;
  return n && n.closest ? n.closest('#doc td') : null;
}
function updateTools() {
  const sel0 = getSelection();
  let an = sel0 && sel0.anchorNode; if (an && an.nodeType === 3) an = an.parentNode;
  const pp = an && an.closest ? an.closest('#doc [data-p]') : null;
  if (pp) lastPara = pp;
  const cell = currentCell();
  const inTable = !!cell || !!selFrame?.closest('td');
  document.querySelectorAll('[data-need="img"]').forEach(b => { b.disabled = !selFrame || (selFrame.classList.contains('phf') && !!selFrame.dataset.chart && b.id !== 'b-delimg'); });
  document.querySelectorAll('[data-need="tbl"]').forEach(b => { b.disabled = !inTable; });
  const bc = $('#b-chart'); if (bc) { bc.disabled = !(selFrame && selFrame.dataset.chart); bc.parentNode.hidden = !document.querySelector('.frm[data-chart]'); }
  $('#hint').textContent = selFrame ? 'Photo selected: Replace, Remove, or Add photos below it' : 'To add photos: click where they should go, then press Add photos';
}

function frameOf(el) { return S.nodes[+el.dataset.n]; }
function tableFromEl(el) { const t = el.closest('table'); return t ? S.nodes[+t.dataset.n] : null; }

/* ---- photos ---- */
async function compressImage(blob, maxSide = 1600, quality = 0.82) {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const W = Math.max(1, Math.round(bmp.width * s)), H = Math.max(1, Math.round(bmp.height * s));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  let alpha = false;
  if (blob.type !== 'image/jpeg') {
    const t = document.createElement('canvas'); t.width = 48; t.height = 48;
    const tg = t.getContext('2d'); tg.drawImage(bmp, 0, 0, 48, 48);
    const d = tg.getImageData(0, 0, 48, 48).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { alpha = true; break; }
  }
  if (!alpha) { g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); }
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, W, H);
  const out = await new Promise(r => cv.toBlob(r, alpha ? 'image/png' : 'image/jpeg', quality));
  const bytes = new Uint8Array(await out.arrayBuffer());
  const dims = { w: bmp.width, h: bmp.height };
  bmp.close && bmp.close();
  return { bytes, ext: alpha ? 'png' : 'jpg', w: W, h: H, ow: dims.w, oh: dims.h };
}

/** shrink big pictures right after a file is opened; returns stats */
async function shrinkImages(files, progress) {
  const names = Array.from(files.keys()).filter(n => /^Pictures\/.+\.(png|jpe?g)$/i.test(n));
  const renames = new Map();
  let before = 0, after = 0, done = 0, next = 0;
  async function one(name) {
    const bytes = files.get(name);
    before += bytes.length;
    if (bytes.length < 150 * 1024) { after += bytes.length; return; }
    try {
      const type = /png$/i.test(name) ? 'image/png' : 'image/jpeg';
      const r = await compressImage(new Blob([bytes], { type }));
      if (r.bytes.length < bytes.length * 0.9) {
        const nn = name.replace(/\.[^.]+$/, '') + '.' + r.ext;
        files.delete(name); files.set(nn, r.bytes);
        if (nn !== name) renames.set(name, nn);
        after += r.bytes.length;
      } else after += bytes.length;
    } catch (e) { after += bytes.length; console.warn('could not shrink', name, e); }
  }
  // several photos at a time: much faster on big reports, but few enough to keep memory low
  const lanes = Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 4) - 1));
  await Promise.all(Array.from({ length: lanes }, async () => {
    while (next < names.length) { const n = names[next++]; await one(n); progress && progress(++done, names.length); }
  }));
  return { renames, before, after, count: names.length };
}

function fitFrame(frame, ratio) {
  const w = cm(A(frame, 'svg:width')), hh = cm(A(frame, 'svg:height'));
  if (!w || !hh) return;
  let nw = w, nh = w / ratio;
  if (nh > hh) { nh = hh; nw = hh * ratio; }
  setA(frame, 'svg:width', fmtCm(nw)); setA(frame, 'svg:height', fmtCm(nh));
}
function renameFrames(root) {
  for (const f of root.getElementsByTagNameNS(NS.draw, 'frame')) if (hasA(f, 'draw:name')) setA(f, 'draw:name', 'img_' + uid());
  for (const b of root.getElementsByTagNameNS(NS.text, 'bookmark-start')) setA(b, 'text:name', A(b, 'text:name') + '_' + uid().slice(0, 4));
  for (const b of root.getElementsByTagNameNS(NS.text, 'bookmark-end')) setA(b, 'text:name', A(b, 'text:name') + '_' + uid().slice(0, 4));
}
async function addImageFile(file) {
  const r = await compressImage(file);
  const path = 'Pictures/' + uid() + '.' + r.ext;
  S.files.set(path, r.bytes);
  return { path, ratio: r.w / r.h };
}

async function replacePhoto(file) {
  if (!selFrame) return;
  const frame = frameOf(selFrame);
  const imgEl = frame.getElementsByTagNameNS(NS.draw, 'image')[0];
  if (!imgEl) return;
  busy('Resizing photo…');
  try {
    const { path, ratio } = await addImageFile(file);
    snapshot();
    setA(imgEl, 'xlink:href', path);
    fitFrame(frame, ratio);
    rerender();
  } catch (e) { toast('That picture could not be read. Try a JPG or PNG.'); console.error(e); }
  busy(false);
}

function boxWidthCm(el) {
  const z = parseFloat($('#doc').style.zoom) || 1;
  const box = el.closest('td') || el.closest('.pbody');
  return box ? box.getBoundingClientRect().width / z / PX : 12;
}
/** add photos at the cursor: each photo goes in its own new paragraph after the current one */
async function addPhotosAtCursor(files) {
  const pEl = lastPara && document.contains(lastPara) ? lastPara : null;
  if (!pEl) return toast('First click in the report where the photos should go (in a table cell or under a paragraph), then press Add photos.', 6000);
  const para = S.nodes[+pEl.dataset.n];
  const maxW = Math.max(2, Math.min(12, boxWidthCm(pEl) - 0.4)), maxH = 9;
  busy('Resizing photos…');
  try {
    const items = [];
    for (let i = 0; i < files.length; i++) { busy(`Resizing photo ${i + 1} of ${files.length}…`); items.push(await addImageFile(files[i])); }
    snapshot();
    let anchor = para;
    for (const it of items) {
      let w = maxW, hh = w / it.ratio;
      if (hh > maxH) { hh = maxH; w = hh * it.ratio; }
      const np = mk('text:p');
      if (isE(para, 'text:p') && A(para, 'text:style-name')) setA(np, 'text:style-name', A(para, 'text:style-name'));
      const fr = mk('draw:frame');
      setA(fr, 'draw:name', 'img_' + uid()); setA(fr, 'text:anchor-type', 'as-char');
      setA(fr, 'svg:width', fmtCm(w)); setA(fr, 'svg:height', fmtCm(hh)); setA(fr, 'draw:z-index', '0');
      const im = mk('draw:image');
      setA(im, 'xlink:href', it.path); setA(im, 'xlink:type', 'simple'); setA(im, 'xlink:show', 'embed'); setA(im, 'xlink:actuate', 'onLoad');
      fr.appendChild(im); np.appendChild(fr);
      anchor.parentNode.insertBefore(np, anchor.nextSibling);
      anchor = np;
    }
    rerender();
    toast(items.length + (items.length > 1 ? ' photos added.' : ' photo added.'));
  } catch (e) { toast('A picture could not be read. Try JPG or PNG files.'); console.error(e); }
  busy(false);
}

async function addPhotosBelow(files) {
  if (!files.length) return;
  if (!selFrame || selFrame.classList.contains('phf')) return addPhotosAtCursor(files);
  const frame = frameOf(selFrame);
  let para = frame.parentNode;
  while (para && !isE(para, 'text:p')) para = para.parentNode;
  if (!para) return toast('Cannot add photos here.');
  busy('Resizing photos…');
  try {
    const items = [];
    for (let i = 0; i < files.length; i++) { busy(`Resizing photo ${i + 1} of ${files.length}…`); items.push(await addImageFile(files[i])); }
    snapshot();
    let anchor = para;
    for (const it of items) {
      const clone = para.cloneNode(true);
      renameFrames(clone);
      const fr = Array.from(clone.getElementsByTagNameNS(NS.draw, 'frame')).find(f => f.getElementsByTagNameNS(NS.draw, 'image').length);
      const im = fr.getElementsByTagNameNS(NS.draw, 'image')[0];
      setA(im, 'xlink:href', it.path);
      // size from the frame we copied
      const orig = Array.from(para.getElementsByTagNameNS(NS.draw, 'frame')).find(f => f.getElementsByTagNameNS(NS.draw, 'image').length);
      setA(fr, 'svg:width', A(orig, 'svg:width')); setA(fr, 'svg:height', A(orig, 'svg:height'));
      fitFrame(fr, it.ratio);
      anchor.parentNode.insertBefore(clone, anchor.nextSibling);
      anchor = clone;
    }
    rerender();
    toast(items.length + (items.length > 1 ? ' photos added.' : ' photo added.'));
  } catch (e) { toast('A picture could not be read. Try JPG or PNG files.'); console.error(e); }
  busy(false);
}

function deletePhoto() {
  if (!selFrame) return;
  const frame = frameOf(selFrame);
  snapshot();
  frame.parentNode.removeChild(frame);
  rerender();
  toast('Photo removed. Use Undo to bring it back.');
}

/* ---- tables ---- */
function rowIsMerged(row) {
  for (const c of elKids(row)) if (isE(c, 'table:covered-table-cell') || +A(c, 'table:number-rows-spanned') > 1) return true;
  return false;
}
function addRow() {
  const cell = currentCell() || selFrame?.closest('td');
  if (!cell) return;
  const row = S.nodes[+cell.closest('tr').dataset.n];
  if (rowIsMerged(row)) return toast('This row has merged cells. Use "Copy table" instead.');
  snapshot();
  const clone = row.cloneNode(true);
  for (const c of elKids(clone)) {
    if (!isE(c, 'table:table-cell')) continue;
    const ps = elKids(c).filter(k => isE(k, 'text:p') || isE(k, 'text:h'));
    elKids(c).forEach(k => { if (k !== ps[0]) c.removeChild(k); });
    if (ps[0]) { while (ps[0].firstChild) ps[0].removeChild(ps[0].firstChild); }
    else c.appendChild(mk('text:p'));
  }
  renameFrames(clone);
  row.parentNode.insertBefore(clone, row.nextSibling);
  rerender();
}
function deleteRow() {
  const cell = currentCell() || selFrame?.closest('td');
  if (!cell) return;
  const row = S.nodes[+cell.closest('tr').dataset.n];
  const table = tableFromEl(cell);
  const all = table.getElementsByTagNameNS(NS.table, 'table-row');
  if (all.length < 2) return toast('A table needs at least one row.');
  if (rowIsMerged(row)) return toast('This row has merged cells and cannot be deleted here.');
  snapshot();
  row.parentNode.removeChild(row);
  rerender();
}
function uniqueTables(root) {
  if (isE(root, 'table:table')) setA(root, 'table:name', 'Tbl_' + uid());
  for (const t of root.getElementsByTagNameNS(NS.table, 'table')) setA(t, 'table:name', 'Tbl_' + uid());
}
function copyTable() {
  const cell = currentCell() || selFrame?.closest('td');
  if (!cell) return;
  let table = tableFromEl(cell);
  while (table.parentNode && !isE(table.parentNode, 'office:text') && !isE(table.parentNode, 'text:section')) table = table.parentNode;
  snapshot();
  const clone = table.cloneNode(true);
  uniqueTables(clone); renameFrames(clone);
  const next = table.nextElementSibling;
  const parent = table.parentNode;
  if (next && isE(next, 'text:p')) {
    const pc = next.cloneNode(true); renameFrames(pc);
    parent.insertBefore(clone, next.nextSibling);
    parent.insertBefore(pc, clone.nextSibling);
  } else parent.insertBefore(clone, table.nextSibling);
  rerender();
  toast('Table copied below. Edit the copy.');
}
let delArm = 0;
function deleteTable(btn) {
  const cell = currentCell() || selFrame?.closest('td');
  if (!cell) return;
  if (!delArm) {
    delArm = setTimeout(() => { delArm = 0; btn.textContent = 'Delete table'; btn.classList.remove('arm'); }, 3500);
    btn.textContent = 'Click again to delete'; btn.classList.add('arm');
    return;
  }
  clearTimeout(delArm); delArm = 0; btn.textContent = 'Delete table'; btn.classList.remove('arm');
  let table = tableFromEl(cell);
  while (table.parentNode && !isE(table.parentNode, 'office:text') && !isE(table.parentNode, 'text:section')) table = table.parentNode;
  snapshot();
  table.parentNode.removeChild(table);
  rerender();
  toast('Table deleted. Use Undo to bring it back.');
}

/* ---- wiring ---- */
function wireEditor() {
  const doc = $('#doc');
  doc.addEventListener('input', e => {
    const p = e.target.closest && e.target.closest('[data-p]');
    if (p) syncPara(p);
  });
  doc.addEventListener('beforeinput', e => {
    const p = e.target.closest && e.target.closest('[data-p]');
    if (!p) return;
    if (e.inputType === 'insertParagraph') { e.preventDefault(); document.execCommand('insertLineBreak'); }
    else if (e.inputType && e.inputType.startsWith('format')) e.preventDefault();
    else if (e.inputType === 'insertFromDrop') e.preventDefault();
  });
  doc.addEventListener('paste', e => {
    const p = e.target.closest && e.target.closest('[data-p]');
    if (!p) return;
    e.preventDefault();
    const t = (e.clipboardData.getData('text/plain') || '').replace(/\s*[\r\n]+\s*/g, ' ');
    document.execCommand('insertText', false, t);
  });
  doc.addEventListener('drop', e => e.preventDefault());
  doc.addEventListener('click', e => {
    const f = e.target.closest && e.target.closest('.frm.imgf');
    document.querySelectorAll('.frm.sel').forEach(x => x.classList.remove('sel'));
    if (f && (!f.classList.contains('phf') || f.dataset.chart)) { selFrame = f; f.classList.add('sel'); }
    else selFrame = null;
    updateTools();
  });
  document.addEventListener('selectionchange', () => { if (!$('#editor').hidden) updateTools(); });
  // re-layout a moment after the user stops typing, once the cursor has left the page area
  doc.addEventListener('focusout', () => { clearTimeout(S.relayout); S.relayout = setTimeout(() => { if (!doc.contains(document.activeElement) && !S.busy) rerender(); }, 1200); });
  $('#doc').addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.target.closest('[data-p]')) { e.preventDefault(); undo(); } });

  document.addEventListener('keydown', e => {
    if ($('#editor').hidden || !(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === 's') { e.preventDefault(); $('#b-dl').click(); }
    else if (k === 'p') { e.preventDefault(); $('#b-pdf').click(); }
  });
  $('#b-undo').onclick = undo;
  $('#b-relayout').onclick = () => { rerender(); toast('Pages refreshed.'); };
  $('#b-replace').onclick = () => { $('#f-replace').value = ''; $('#f-replace').click(); };
  $('#f-replace').onchange = e => { if (e.target.files[0]) replacePhoto(e.target.files[0]); };
  $('#b-add').onclick = () => { $('#f-add').value = ''; $('#f-add').click(); };
  $('#f-add').onchange = e => addPhotosBelow(Array.from(e.target.files));
  $('#b-delimg').onclick = deletePhoto;
  $('#b-addrow').onclick = addRow;
  $('#b-delrow').onclick = deleteRow;
  $('#b-copytbl').onclick = copyTable;
  $('#b-deltbl').onclick = e => deleteTable(e.currentTarget);
  // keep the text cursor when pressing toolbar buttons
  document.querySelectorAll('#tools button').forEach(b => b.addEventListener('mousedown', e => e.preventDefault()));
}
