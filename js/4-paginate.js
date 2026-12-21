/* ---------- pagination: lay blocks out on real page boxes ---------- */
const PX = 96 / 2.54; // css px per cm
const masterCache = new Map();

function masterList() { return Array.from(S.styles.getElementsByTagNameNS(NS.style, 'master-page')); }
function masterEl(name) { const l = masterList(); return l.find(m => A(m, 'style:name') === name) || l[0]; }

function pngSize(b) {
  if (b && b[0] === 0x89 && b[1] === 0x50) { const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); return [dv.getUint32(16), dv.getUint32(20)]; }
  return null;
}

function masterGeom(name) {
  if (masterCache.has(name)) return masterCache.get(name);
  const mp = masterEl(name);
  const lay = Array.from(S.styles.getElementsByTagNameNS(NS.style, 'page-layout')).find(l => A(l, 'style:name') === A(mp, 'style:page-layout-name'));
  const lp = lay ? lay.getElementsByTagNameNS(NS.style, 'page-layout-properties')[0] : null;
  const g = {
    name: A(mp, 'style:name'), next: A(mp, 'style:next-style-name'),
    W: cm(lp && A(lp, 'fo:page-width')) || 21, H: cm(lp && A(lp, 'fo:page-height')) || 29.7,
    mt: cm(lp && A(lp, 'fo:margin-top')), mb: cm(lp && A(lp, 'fo:margin-bottom')),
    ml: cm(lp && A(lp, 'fo:margin-left')), mr: cm(lp && A(lp, 'fo:margin-right')), bg: '', bgImg: '', bgPos: '', bgSize: '', bgRepeat: ''
  };
  const hdr = elKids(mp).find(c => isE(c, 'style:header')), ftr = elKids(mp).find(c => isE(c, 'style:footer'));
  const hp = lay && lay.getElementsByTagNameNS(NS.style, 'header-style')[0]?.getElementsByTagNameNS(NS.style, 'header-footer-properties')[0];
  const fp = lay && lay.getElementsByTagNameNS(NS.style, 'footer-style')[0]?.getElementsByTagNameNS(NS.style, 'header-footer-properties')[0];
  g.hdr = hdr; g.ftr = ftr;
  g.hH = hdr ? (cm(hp && A(hp, 'svg:height')) || cm(hp && A(hp, 'fo:min-height'))) : 0;
  g.fH = ftr ? (cm(fp && A(fp, 'svg:height')) || cm(fp && A(fp, 'fo:min-height'))) : 0;
  g.top = g.mt + (hdr ? g.hH + cm(hp && A(hp, 'fo:margin-bottom')) : 0);
  g.bottom = g.mb + (ftr ? g.fH + cm(fp && A(fp, 'fo:margin-top')) : 0);
  if (lp) {
    const bgc = A(lp, 'fo:background-color'); if (solid(bgc)) g.bg = bgc;
    const bi = lp.getElementsByTagNameNS(NS.style, 'background-image')[0];
    if (bi && A(bi, 'xlink:href')) {
      const path = decodeURI(A(bi, 'xlink:href'));
      const url = imageUrl(path);
      if (url) {
        g.bgImg = url;
        g.bgPos = (A(bi, 'style:position') || 'top left').replace(/(\d)%/g, '$1%');
        g.bgRepeat = A(bi, 'style:repeat') === 'repeat' ? 'repeat' : 'no-repeat';
        const bytes = S.files.get(path), dpi = bytes && readDpi(bytes), sz = bytes && pngSize(bytes);
        g.bgSize = dpi && sz ? `${fmtCm(sz[0] / dpi * 2.54)} ${fmtCm(sz[1] / dpi * 2.54)}` : '100% 100%';
      }
    }
  }
  masterCache.set(name, g);
  return g;
}

function doPaginate(blocks) {
  const doc = $('#doc');
  const keepScroll = $('#stage').scrollTop;
  doc.innerHTML = '';
  doc.style.zoom = '1';
  masterCache.clear();
  const pages = [];
  const sizes = new Map();
  let page = null, body = null, cur = null;
  const firstName = A(masterList()[0], 'style:name');

  function newPage(name) {
    const g = masterGeom(name);
    cur = g;
    page = h('section', 'page', doc);
    page.dataset.master = g.name;
    const key = g.W + 'x' + g.H;
    if (!sizes.has(key)) sizes.set(key, { i: sizes.size, W: g.W, H: g.H });
    page.dataset.sz = sizes.get(key).i;
    page.style.width = fmtCm(g.W); page.style.height = fmtCm(g.H);
    page.style.setProperty('--ml', fmtCm(g.ml)); page.style.setProperty('--bt', fmtCm(g.top));
    if (g.bg) page.style.backgroundColor = g.bg;
    if (g.bgImg) { page.style.backgroundImage = `url("${g.bgImg}")`; page.style.backgroundPosition = g.bgPos; page.style.backgroundSize = g.bgSize; page.style.backgroundRepeat = g.bgRepeat; }
    if (g.hdr) {
      const hb = h('div', 'hdr flow', page);
      hb.style.cssText = `left:${fmtCm(g.ml)};top:${fmtCm(g.mt)};width:${fmtCm(g.W - g.ml - g.mr)};height:${fmtCm(g.hH)}`;
      renderBlocks(g.hdr, hb, { ro: true });
    }
    if (g.ftr) {
      const fb = h('div', 'ftr flow', page);
      fb.style.cssText = `left:${fmtCm(g.ml)};bottom:${fmtCm(g.mb)};width:${fmtCm(g.W - g.ml - g.mr)};min-height:${fmtCm(g.fH)}`;
      renderBlocks(g.ftr, fb, { ro: true });
    }
    body = h('div', 'pbody flow', page);
    body.style.cssText = `left:${fmtCm(g.ml)};top:${fmtCm(g.top)};width:${fmtCm(g.W - g.ml - g.mr)};height:${fmtCm(g.H - g.top - g.bottom)}`;
    pages.push(page);
  }
  const nextName = () => (cur && cur.next) || (cur && cur.name) || firstName;
  const over = el => el.getBoundingClientRect().bottom > body.getBoundingClientRect().bottom + 1;

  function canSplitAt(rows, k) {
    for (let r = 0; r < k; r++) for (const c of rows[r].cells) if (r + c.rowSpan > k) return false;
    return true;
  }
  function ro(el) { el.querySelectorAll('[data-p]').forEach(p => { p.removeAttribute('data-p'); p.removeAttribute('contenteditable'); }); el.querySelectorAll('[data-n]').forEach(p => p.removeAttribute('data-n')); }
  /** shrink an overflowing table so it fits; returns continuation table, 'move' or null */
  function splitTable(tbl) {
    const tb = tbl.tBodies[0];
    if (!tb) return null;
    const rows = Array.from(tb.rows);
    if (rows.length < 2) return body.children.length > 1 ? 'move' : null;
    rows.forEach(r => r.remove());
    let added = 0;
    for (const r of rows) { tb.appendChild(r); if (over(tbl)) { tb.removeChild(r); break; } added++; }
    let cut = added;
    while (cut > 0 && !canSplitAt(rows, cut)) cut--;
    if (cut === 0) {
      if (body.children.length > 1) { rows.forEach(r => tb.appendChild(r)); return 'move'; }
      cut = 1; while (cut < rows.length && !canSplitAt(rows, cut)) cut++;
    }
    while (tb.rows.length) tb.deleteRow(0);
    rows.slice(0, cut).forEach(r => tb.appendChild(r));
    const rest = rows.slice(cut);
    if (!rest.length) return null;
    const t2 = tbl.cloneNode(false);
    t2.appendChild(tbl.querySelector('colgroup').cloneNode(true));
    const th = tbl.querySelector('thead');
    if (th) { const th2 = th.cloneNode(true); ro(th2); t2.appendChild(th2); }
    const tb2 = h('tbody', '', t2);
    rest.forEach(r => tb2.appendChild(r));
    t2.dataset.cont = 1;
    return t2;
  }

  function place(el) {
    for (let guard = 0; guard < 400; guard++) {
      body.appendChild(el);
      if (!over(el)) return;
      if (el.tagName === 'TABLE') {
        const r = splitTable(el);
        if (r && r !== 'move') { newPage(nextName()); el = r; continue; }
        if (r === null) return;
      }
      if (body.children.length > 1) {
        body.removeChild(el);
        const prev = body.lastElementChild;
        const carry = prev && prev.classList.contains('h') && body.children.length > 1 ? prev : null;
        if (carry) body.removeChild(carry);
        newPage(nextName());
        if (carry) body.appendChild(carry);
        continue;
      }
      return; // taller than a page; let it overflow
    }
  }

  let pendingBreak = false;
  for (const b of blocks) {
    if (!page) newPage(b.master || firstName);
    else if (b.master || b.before || pendingBreak) {
      if (body.children.length) newPage(b.master || nextName());
      else if (b.master && b.master !== cur.name) { page.remove(); pages.pop(); newPage(b.master); }
    }
    pendingBreak = !!b.after;
    place(b.el);
  }
  if (!page) newPage(firstName);

  // page numbers + counts
  pages.forEach((p, i) => {
    p.querySelectorAll('.fld').forEach(f => { f.textContent = f.dataset.fld === 'page-count' ? pages.length : (i + 1); });
  });
  // page size rules for printing
  let css = '';
  for (const s of sizes.values()) css += `@page pg${s.i}{size:${fmtCm(s.W)} ${fmtCm(s.H)};margin:0}.page[data-sz="${s.i}"]{page:pg${s.i}}\n`;
  $('#print-pages').textContent = css;
  positionFrames(doc);
  updateToc(pages);
  applyZoom();
  doc.classList.toggle('cv', pages.length > 6);
  $('#stage').scrollTop = keepScroll;
  $('#pageinfo').textContent = pages.length + (pages.length === 1 ? ' page' : ' pages');
  return pages;
}

function updateToc(pages) {
  const pageOf = el => pages.indexOf(el.closest('.page')) + 1;
  const heads = new Map();
  document.querySelectorAll('#doc .p.h[data-n]').forEach(e => heads.set(S.nodes[+e.dataset.n], pageOf(e)));
  const marks = new Map();
  for (const b of S.content.getElementsByTagNameNS(NS.text, 'bookmark-start')) {
    let a = b.parentNode; while (a && !isE(a, 'text:h')) a = a.parentNode;
    if (a) marks.set(A(b, 'text:name'), a);
  }
  document.querySelectorAll('#doc .toc .p[data-n]').forEach(e => {
    const n = S.nodes[+e.dataset.n];
    const a = n.getElementsByTagNameNS(NS.text, 'a')[0];
    const target = a && marks.get(A(a, 'xlink:href').replace(/^#/, ''));
    const pg = target && heads.get(target);
    if (!pg) return;
    const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
    let last = null; while (w.nextNode()) last = w.currentNode;
    if (last && /\d+\s*$/.test(last.nodeValue)) {
      const old = last.nodeValue;
      last.nodeValue = old.replace(/\d+\s*$/, String(pg));
      if (old !== last.nodeValue) S.dirty = true;
    }
    const spans = e.querySelectorAll('.toc-line > span');
    if (spans.length === 2) spans[1].textContent = String(pg);
  });
}

function applyZoom() {
  const doc = $('#doc'), stage = $('#stage');
  const pgs = doc.querySelectorAll('.page');
  let maxW = 0; pgs.forEach(p => { maxW = Math.max(maxW, p.offsetWidth); });
  const z = maxW ? Math.min(1.1, Math.max(0.3, (stage.clientWidth - 24) / maxW)) : 1;
  doc.style.zoom = String(+(z * (S.zoomMul || 1)).toFixed(3));
}
