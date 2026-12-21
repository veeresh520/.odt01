/* ---------- ODF XML -> editable HTML ---------- */
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', bmp: 'image/bmp', webp: 'image/webp' };
const extOf = n => (n.split('.').pop() || '').toLowerCase();
const reg = n => { S.nodes.push(n); return S.nodes.length - 1; };
const sCls = (family, name) => name ? cssName(family, name) : '';

function imageUrl(href) {
  const path = decodeURI(href || '');
  if (S.urls.has(path)) return S.urls.get(path);
  const bytes = S.files.get(path);
  const type = MIME[extOf(path)];
  if (!bytes || !type) return null;
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  S.urls.set(path, url);
  return url;
}

function indexLists() {
  S.ls = new Map();
  for (const doc of [S.styles, S.content]) for (const e of doc.getElementsByTagNameNS(NS.text, 'list-style')) S.ls.set(A(e, 'style:name'), e);
  S.outline = S.styles.getElementsByTagNameNS(NS.text, 'outline-style')[0] || null;
}

function levelStyle(container, level) {
  if (!container) return null;
  return Array.from(container.children).find(c => A(c, 'text:level') === String(level)) || null;
}

function fmtNum(n, f) {
  switch (f) {
    case 'a': return alpha(n).toLowerCase();
    case 'A': return alpha(n);
    case 'i': return roman(n).toLowerCase();
    case 'I': return roman(n);
    case '': return '';
    default: return String(n);
  }
}
function alpha(n) { let s = ''; while (n > 0) { n--; s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26); } return s; }
function roman(n) { const m = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]; let s = ''; for (const [v, r] of m) while (n >= v) { s += r; n -= v; } return s; }

function numberLabel(ls, level, counts) {
  const f = A(ls, 'style:num-format');
  if (f === '' && !hasA(ls, 'style:num-format')) return '';
  const disp = parseInt(A(ls, 'text:display-levels') || '1', 10);
  const parts = [];
  for (let l = Math.max(1, level - disp + 1); l <= level; l++) parts.push(fmtNum(counts[l] || 1, l === level ? f : (A(levelStyleOf(ls, l), 'style:num-format') || f)));
  return A(ls, 'style:num-prefix') + parts.join('.') + A(ls, 'style:num-suffix');
}
function levelStyleOf(ls, l) { return levelStyle(ls.parentNode, l) || ls; }

/* ----- inline content ----- */
function normalize(t, atStart) {
  t = t.replace(/[ \t\r\n]+/g, ' ');
  return atStart ? t.replace(/^ /, '') : t;
}

function plainText(n) {
  let t = '';
  for (const c of n.childNodes) {
    if (c.nodeType === 3) t += c.nodeValue.replace(/[ \t\r\n]+/g, ' ');
    else if (c.nodeType === 1) { if (isE(c, 'text:tab')) t += '\t'; else if (isE(c, 'text:s')) t += ' '.repeat(parseInt(A(c, 'text:c') || '1', 10)); else t += plainText(c); }
  }
  return t;
}

function renderInline(n, out, ctx, root) {
  let first = true;
  for (const c of n.childNodes) {
    if (c.nodeType === 3) {
      const t = normalize(c.nodeValue, root && first && !out.firstChild);
      if (t) { out.appendChild(document.createTextNode(t)); first = false; }
      continue;
    }
    if (c.nodeType !== 1) continue;
    first = false;
    const q = c.namespaceURI === NS.text ? c.localName : c.namespaceURI === NS.draw ? 'draw:' + c.localName : '?';
    if (q === 's') out.appendChild(document.createTextNode(' '.repeat(parseInt(A(c, 'text:c') || '1', 10))));
    else if (q === 'tab') out.appendChild(document.createTextNode('\t'));
    else if (q === 'line-break') { const b = h('br'); b.dataset.lb = 1; out.appendChild(b); }
    else if (q === 'soft-page-break') { /* layout hint only */ }
    else if (q === 'span' || q === 'a') {
      const sp = h('span', (q === 'a' ? 'lnk ' : '') + sCls('text', A(c, 'text:style-name')), out);
      sp.dataset.n = reg(c); sp.dataset.k = 'span';
      renderInline(c, sp, ctx, false);
    } else if (q === 'draw:frame') out.appendChild(renderFrame(c, ctx));
    else if (q === 'page-number' || q === 'page-count') {
      const sp = h('span', 'fld', out); sp.dataset.n = reg(c); sp.dataset.k = 'keep'; sp.dataset.fld = q; sp.contentEditable = 'false'; sp.textContent = c.textContent;
    } else if (q === 'bookmark' || q === 'bookmark-start' || q === 'bookmark-end' || q === 'reference-mark' || q === 'reference-mark-start' || q === 'reference-mark-end') {
      const sp = h('span', 'inv', out); sp.dataset.n = reg(c); sp.dataset.k = 'keep'; sp.contentEditable = 'false';
    } else if (q.startsWith('draw:')) {
      const sp = h('span', 'inv', out); sp.dataset.n = reg(c); sp.dataset.k = 'keep'; sp.contentEditable = 'false';
    } else {
      const sp = h('span', 'keepfld', out); sp.dataset.n = reg(c); sp.dataset.k = 'keep'; sp.contentEditable = 'false'; sp.textContent = c.textContent;
    }
  }
}

/* ----- frames / images ----- */
function renderFrame(n, ctx) {
  const f = h('span', 'frm ' + sCls('graphic', A(n, 'draw:style-name')));
  f.dataset.n = reg(n); f.dataset.k = 'keep'; f.contentEditable = 'false';
  const gp = (mergedProps('graphic', A(n, 'draw:style-name')).graphic) || {};
  const anchor = A(n, 'text:anchor-type');
  const w = A(n, 'svg:width'), hh = A(n, 'svg:height'), mh = A(n, 'fo:min-height');
  if (w) f.style.width = w;
  const kids = elKids(n);
  const img = kids.find(k => isE(k, 'draw:image'));
  const tb = kids.find(k => isE(k, 'draw:text-box'));
  if (img) {
    f.classList.add('imgf');
    if (hh) f.style.height = hh;
    const url = imageUrl(A(img, 'xlink:href'));
    const isChart = typeof chartSpecOf === 'function' && (chartSpecOf(n) || isChartPlaceholder(n));
    if (url) { const im = h('img', '', f); im.src = url; im.draggable = false; im.alt = ''; im.decoding = 'async'; }
    else { const ph = h('span', 'ph', f); ph.textContent = isChart ? 'Chart: click, then press Edit chart' : 'graphic'; f.classList.add('phf'); }
    if (isChart) { f.classList.add('chartf'); f.dataset.chart = '1'; }
  } else if (tb) {
    f.classList.add('tbf');
    if (hh || mh) f.style.minHeight = mh || hh;
    const box = h('div', 'tb flow', f);
    renderBlocks(tb, box, { ro: true });
  } else {
    f.classList.add('inv'); f.style.display = 'none';
  }
  const x = A(n, 'svg:x'), y = A(n, 'svg:y');
  const z = A(n, 'draw:z-index');
  if (anchor === 'as-char') {
    f.style.display = 'inline-block';
    const vp = gp['style:vertical-pos'];
    f.style.verticalAlign = vp === 'middle' ? 'middle' : vp === 'top' ? 'top' : 'baseline';
  } else if (x || y) {
    f.style.position = 'absolute';
    f.dataset.hrel = gp['style:horizontal-rel'] || 'paragraph'; f.dataset.vrel = gp['style:vertical-rel'] || 'paragraph';
    f.dataset.x = x || '0cm'; f.dataset.y = y || '0cm';
    if (gp['style:wrap'] === 'none') f.dataset.wrapnone = fmtCm(cm(y) + cm(hh || mh));
    f.classList.add('abs');
    if (gp['style:run-through'] === 'background') f.style.zIndex = -1; else if (z) f.style.zIndex = String(parseInt(z, 10) + 1);
  } else {
    const hp = gp['style:horizontal-pos'];
    f.style.display = 'block';
    if (hp === 'left') f.style.float = 'left'; else if (hp === 'right') f.style.float = 'right'; else { f.style.marginLeft = 'auto'; f.style.marginRight = 'auto'; }
  }
  return f;
}

/** resolve absolute frame offsets once the page margins are known */
function positionFrames(root) {
  for (const f of root.querySelectorAll('.frm.abs')) {
    const hr = f.dataset.hrel, vr = f.dataset.vrel;
    f.style.left = hr === 'page' ? f.dataset.x : (hr === 'page-content' || hr === 'page-start-margin') ? `calc(var(--ml) + ${f.dataset.x})` : f.dataset.x;
    f.style.top = vr === 'page' ? f.dataset.y : vr === 'page-content' ? `calc(var(--bt) + ${f.dataset.y})` : f.dataset.y;
  }
}

/* ----- paragraphs / headings ----- */
function headingLabel(n, ctx) {
  const lvl = parseInt(A(n, 'text:outline-level') || '1', 10);
  const own = styleAttr('paragraph', A(n, 'text:style-name'), 'style:list-style-name');
  const container = own && S.ls.get(own) ? S.ls.get(own) : S.outline;
  const ls = levelStyle(container, lvl);
  const c = ctx.hc || (ctx.hc = {});
  c[lvl] = (c[lvl] || (parseInt(A(ls || n, 'text:start-value') || '1', 10) - 1)) + 1;
  for (const k of Object.keys(c)) if (+k > lvl) delete c[k];
  if (!ls) return '';
  return numberLabel(ls, lvl, c);
}

function renderPara(n, ctx) {
  const isH = n.localName === 'h';
  const p = h('div', 'p ' + (isH ? 'h ' : '') + sCls('paragraph', A(n, 'text:style-name')));
  p.dataset.n = reg(n);
  if (isH && !ctx.ro && n.textContent.trim()) {
    const lab = headingLabel(n, ctx);
    if (lab) { const s = h('span', 'num', p); s.textContent = lab + ' '; s.contentEditable = 'false'; s.dataset.skip = 1; }
  }
  if (ctx.ro) {
    p.classList.add('ro');
    // table-of-contents style line: "text <tab> page"
    const full = plainText(n);
    if (ctx.toc && full.includes('\t')) {
      const i = full.lastIndexOf('\t');
      const line = h('div', 'toc-line', p);
      h('span', '', line).textContent = full.slice(0, i).replace(/\t/g, ' ');
      h('i', 'fill', line);
      h('span', '', line).textContent = full.slice(i + 1);
      return p;
    }
  } else {
    p.dataset.p = 1; p.contentEditable = 'true'; p.spellcheck = false;
  }
  renderInline(n, p, ctx, true);
  // a frame with "no wrap" keeps later text below it: reserve its height in this paragraph
  for (const f of p.querySelectorAll('.frm.abs[data-wrapnone]')) {
    if (cm(f.dataset.wrapnone) > cm(p.style.minHeight)) p.style.minHeight = f.dataset.wrapnone;
  }
  if (p.querySelector('.frm.abs')) {
    if (Array.from(p.querySelectorAll('.frm.abs')).some(f => !/^page/.test(f.dataset.hrel) && !/^page/.test(f.dataset.vrel))) p.classList.add('has-rel');
  }
  return p;
}

/* ----- lists ----- */
function renderList(n, ctx, state, level) {
  const top = !state;
  if (top) state = { name: A(n, 'text:style-name'), counts: {}, box: h('div', 'list') };
  const name = A(n, 'text:style-name') || state.name;
  const ls = S.ls.get(name);
  level = level || 1;
  for (const it of elKids(n)) {
    if (!isE(it, 'text:list-item') && !isE(it, 'text:list-header')) continue;
    const lv = levelStyle(ls, level);
    const li = h('div', 'li', state.box);
    li.dataset.n = reg(it);
    let ml = 0, ti = 0;
    if (lv) {
      const lp = lv.getElementsByTagNameNS(NS.style, 'list-level-properties')[0];
      const la = lv.getElementsByTagNameNS(NS.style, 'list-level-label-alignment')[0];
      if (la) { ml = cm(A(la, 'fo:margin-left')); ti = cm(A(la, 'fo:text-indent')); }
      else if (lp) { ml = cm(A(lp, 'text:space-before')) + cm(A(lp, 'text:min-label-width')); ti = -cm(A(lp, 'text:min-label-width')); }
    }
    li.style.paddingLeft = fmtCm(ml || 0.6 * level);
    let label = '';
    if (isE(it, 'text:list-header')) label = '';
    else if (lv && lv.localName === 'list-level-style-bullet') {
      label = A(lv, 'text:bullet-char');
      if (!label || label.charCodeAt(0) >= 0xE000) label = '\u2022';
    } else if (lv && lv.localName === 'list-level-style-number') {
      state.counts[level] = (state.counts[level] || (parseInt(A(lv, 'text:start-value') || '1', 10) - 1)) + 1;
      for (const k of Object.keys(state.counts)) if (+k > level) delete state.counts[k];
      label = numberLabel(lv, level, state.counts);
    } else label = '\u2022';
    if (label) {
      const lb = h('span', 'lbl', li); lb.textContent = label; lb.contentEditable = 'false';
      lb.style.left = fmtCm((ml || 0.6 * level) + (ti || -0.5)); lb.style.width = fmtCm(Math.max(0.4, -(ti || -0.5)));
    }
    let firstP = true;
    for (const c of elKids(it)) {
      if (isE(c, 'text:list')) renderList(c, ctx, state, level + 1);
      else {
        const prevLen = li.childNodes.length;
        renderBlock(c, li, ctx);
        if (firstP && li.childNodes.length > prevLen) { firstP = false; }
      }
    }
  }
  return top ? state.box : null;
}

/* ----- tables ----- */
function collectRows(n, rows, head) {
  for (const c of elKids(n)) {
    if (isE(c, 'table:table-row')) rows.push({ el: c, head });
    else if (isE(c, 'table:table-header-rows')) collectRows(c, rows, true);
    else if (isE(c, 'table:table-row-group') || isE(c, 'table:table-rows')) collectRows(c, rows, head);
  }
}
function collectCols(n, cols) {
  for (const c of elKids(n)) {
    if (isE(c, 'table:table-column')) cols.push(c);
    else if (isE(c, 'table:table-columns') || isE(c, 'table:table-header-columns') || isE(c, 'table:table-column-group')) collectCols(c, cols);
  }
}

function renderTable(n, ctx) {
  const t = h('table', 'tbl ' + sCls('table', A(n, 'table:style-name')));
  t.dataset.n = reg(n);
  const cols = []; collectCols(n, cols);
  const cg = h('colgroup', '', t);
  let sum = 0;
  for (const c of cols) {
    const rep = parseInt(A(c, 'table:number-columns-repeated') || '1', 10);
    const w = (mergedProps('table-column', A(c, 'table:style-name'))['table-column'] || {})['style:column-width'];
    for (let i = 0; i < Math.min(rep, 60); i++) { const col = h('col', '', cg); if (w) { col.style.width = w; sum += cm(w); } }
  }
  const tp = mergedProps('table', A(n, 'table:style-name')).table || {};
  if (!tp['style:width'] && !tp['style:rel-width'] && sum) t.style.width = fmtCm(sum);
  const rows = []; collectRows(n, rows, false);
  const thead = h('thead', '', t), tbody = h('tbody', '', t);
  for (const r of rows) {
    const tr = h('tr', sCls('table-row', A(r.el, 'table:style-name')), r.head ? thead : tbody);
    tr.dataset.n = reg(r.el);
    for (const c of elKids(r.el)) {
      if (isE(c, 'table:covered-table-cell')) continue;
      if (!isE(c, 'table:table-cell')) continue;
      const rep = Math.min(parseInt(A(c, 'table:number-columns-repeated') || '1', 10), 30);
      for (let i = 0; i < rep; i++) {
        const td = h('td', sCls('table-cell', A(c, 'table:style-name')), tr);
        td.dataset.n = reg(c);
        const cs = A(c, 'table:number-columns-spanned'), rs = A(c, 'table:number-rows-spanned');
        if (cs > 1) td.colSpan = +cs; if (rs > 1) td.rowSpan = +rs;
        const box = h('div', 'flow cellbox', td);
        renderBlocks(c, box, i ? { ...ctx, ro: true } : ctx);
      }
    }
    if (!thead.firstChild) { /* keep */ }
  }
  if (!thead.firstChild) thead.remove();
  return t;
}

/* ----- block dispatch ----- */
function renderBlock(c, out, ctx) {
  if (c.namespaceURI === NS.text) {
    const L = c.localName;
    if (L === 'p' || L === 'h') out.appendChild(renderPara(c, ctx));
    else if (L === 'list') out.appendChild(renderList(c, ctx));
    else if (L === 'table-of-content' || L === 'alphabetical-index' || L === 'illustration-index' || L === 'table-index' || L === 'user-index' || L === 'object-index' || L === 'bibliography') {
      const box = h('div', 'toc flow', out); box.dataset.n = reg(c);
      for (const b of elKids(c)) if (isE(b, 'text:index-body')) for (const x of elKids(b)) {
        if (isE(x, 'text:index-title')) { for (const y of elKids(x)) renderBlock(y, box, { ...ctx, ro: true }); }
        else renderBlock(x, box, { ...ctx, ro: true, toc: true });
      }
    } else if (L === 'section') {
      if (A(c, 'text:display') === 'none') return;
      for (const x of elKids(c)) renderBlock(x, out, ctx);
    } else if (L === 'index-body') { for (const x of elKids(c)) renderBlock(x, out, ctx); }
  } else if (isE(c, 'table:table')) out.appendChild(renderTable(c, ctx));
}
function renderBlocks(parent, out, ctx) { for (const c of elKids(parent)) renderBlock(c, out, ctx); }

/* ----- document level: block list with page-break info ----- */
function firstPara(n) {
  if (isE(n, 'text:p') || isE(n, 'text:h')) return n;
  for (const c of elKids(n)) { const r = firstPara(c); if (r) return r; }
  return null;
}
function breakInfo(n) {
  let fam = 'paragraph', name = '', key = 'paragraph';
  if (isE(n, 'table:table')) { fam = 'table'; name = A(n, 'table:style-name'); key = 'table'; }
  else { const p = firstPara(n); if (!p) return {}; name = A(p, 'text:style-name'); }
  const m = mergedProps(fam, name)[key] || {};
  return {
    master: styleAttr(fam, name, 'style:master-page-name'),
    before: m['fo:break-before'] === 'page', after: m['fo:break-after'] === 'page'
  };
}

function buildBlocks() {
  S.nodes = [];
  indexLists();
  const body = S.content.getElementsByTagNameNS(NS.office, 'text')[0];
  const blocks = [];
  const ctx = { ro: false };
  const walk = parent => {
    for (const c of elKids(parent)) {
      if (isE(c, 'text:section')) { if (A(c, 'text:display') !== 'none') walk(c); continue; }
      if (!(isE(c, 'text:p') || isE(c, 'text:h') || isE(c, 'text:list') || isE(c, 'table:table') || (c.namespaceURI === NS.text && /index$|index-body|table-of-content|bibliography/.test(c.localName)))) continue;
      const holder = document.createElement('div');
      renderBlock(c, holder, ctx);
      const el = holder.firstElementChild;
      if (!el) continue;
      const bi = breakInfo(c);
      blocks.push({ el, node: c, ...bi });
    }
  };
  walk(body);
  return blocks;
}
