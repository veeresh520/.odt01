/* ---------- ODF styles -> CSS ---------- */
const S = {
  id: null, name: '', files: new Map(), dirs: [], content: null, styles: null,
  nodes: [], urls: new Map(), undo: [], sm: new Map(), defs: {}, fonts: new Map(),
  merged: new Map(), dirty: false
};

function indexStyles() {
  S.sm = new Map(); S.defs = {}; S.fonts = new Map(); S.merged = new Map();
  for (const doc of [S.styles, S.content]) {
    for (const e of doc.getElementsByTagNameNS(NS.style, 'style')) S.sm.set(A(e, 'style:family') + '|' + A(e, 'style:name'), e);
    for (const e of doc.getElementsByTagNameNS(NS.style, 'default-style')) S.defs[A(e, 'style:family')] = e;
    for (const e of doc.getElementsByTagNameNS(NS.style, 'font-face')) {
      let f = A(e, 'svg:font-family').replace(/^'(.*)'$/, '$1');
      if (!f) continue;
      const gen = A(e, 'style:font-family-generic');
      S.fonts.set(A(e, 'style:name'), `"${f}"` + (gen ? ',' + (gen === 'swiss' ? 'sans-serif' : gen === 'roman' ? 'serif' : gen === 'modern' ? 'monospace' : 'sans-serif') : ',sans-serif'));
    }
  }
}

function styleChain(family, name) {
  const chain = []; let e = S.sm.get(family + '|' + name), g = 0;
  while (e && g++ < 25) { chain.unshift(e); const pn = A(e, 'style:parent-style-name'); e = pn ? S.sm.get(family + '|' + pn) : null; }
  return chain;
}

/** merged property bags of a style incl. parents: { text:{}, paragraph:{}, 'table-cell':{} ... } */
function mergedProps(family, name) {
  const key = family + '|' + name;
  if (S.merged.has(key)) return S.merged.get(key);
  const out = {};
  const srcs = (S.defs[family] ? [S.defs[family]] : []).concat(styleChain(family, name));
  for (const s of srcs) for (const c of s.children) {
    if (c.namespaceURI === NS.style && c.localName.endsWith('-properties')) {
      const k = c.localName.slice(0, -11);
      const o = out[k] || (out[k] = {});
      for (const a of c.attributes) o[a.name] = a.value;
    }
  }
  S.merged.set(key, out);
  return out;
}

function styleAttr(family, name, q) {
  const chain = styleChain(family, name).reverse();
  for (const e of chain) { const v = A(e, q); if (v) return v; }
  return '';
}

const cssName = (family, name) => 's-' + family.replace(/[^a-z]/g, '') + '-' + String(name).replace(/[^A-Za-z0-9_-]/g, '_');
const solid = v => v && v !== 'transparent' && v !== 'none';

function borders(p, r, side = '') {
  const g = k => p['fo:' + k];
  if (g('border')) r.push('border:' + g('border'));
  for (const s of ['top', 'right', 'bottom', 'left']) if (g('border-' + s)) r.push(`border-${s}:${g('border-' + s)}`);
  if (g('padding')) r.push('padding:' + g('padding'));
  for (const s of ['top', 'right', 'bottom', 'left']) if (g('padding-' + s)) r.push(`padding-${s}:${g('padding-' + s)}`);
}

function cssText(t, r) {
  if (!t) return;
  const g = k => t[k];
  if (g('fo:font-weight')) r.push('font-weight:' + g('fo:font-weight'));
  if (g('fo:font-style')) r.push('font-style:' + (g('fo:font-style') === 'normal' ? 'normal' : 'italic'));
  if (g('fo:color')) r.push('color:' + g('fo:color'));
  if (g('fo:font-size')) r.push('font-size:' + g('fo:font-size'));
  const fam = S.fonts.get(g('style:font-name')) || (g('fo:font-family') ? `"${g('fo:font-family').replace(/'/g, '')}",sans-serif` : '');
  if (fam) r.push('font-family:' + fam);
  const deco = [];
  if (g('style:text-underline-style') && g('style:text-underline-style') !== 'none') deco.push('underline');
  if (g('style:text-line-through-style') && g('style:text-line-through-style') !== 'none') deco.push('line-through');
  if (deco.length) r.push('text-decoration:' + deco.join(' '));
  else if (g('style:text-underline-style') === 'none') r.push('text-decoration:none');
  if (solid(g('fo:background-color'))) r.push('background-color:' + g('fo:background-color'));
  const pos = g('style:text-position');
  if (pos) { if (/^sub|^-/.test(pos)) r.push('vertical-align:sub;font-size:.75em'); else if (/^super|^\d/.test(pos) && parseFloat(pos) > 0) r.push('vertical-align:super;font-size:.75em'); }
  if (g('fo:text-transform') && g('fo:text-transform') !== 'none') r.push('text-transform:' + g('fo:text-transform'));
  if (g('fo:font-variant') === 'small-caps') r.push('font-variant:small-caps');
  if (g('fo:letter-spacing') && g('fo:letter-spacing') !== 'normal') r.push('letter-spacing:' + g('fo:letter-spacing'));
  if (g('text:display') === 'none') r.push('display:none');
}

function cssPara(p, r) {
  if (!p) return;
  const g = k => p['fo:' + k];
  const ta = g('text-align');
  if (ta) r.push('text-align:' + ({ start: 'left', end: 'right' }[ta] || ta));
  for (const s of ['top', 'bottom', 'left', 'right']) if (g('margin-' + s)) r.push(`margin-${s}:${g('margin-' + s)}`);
  if (g('margin') ) r.push('margin:' + g('margin'));
  if (g('text-indent')) r.push('text-indent:' + g('text-indent'));
  if (g('line-height')) r.push('line-height:' + g('line-height'));
  if (solid(g('background-color'))) r.push('background-color:' + g('background-color'));
  borders(p, r);
}

function genCss() {
  const rules = [];
  const fams = new Set();
  for (const k of S.sm.keys()) fams.add(k.split('|')[0]);
  const defP = S.defs.paragraph ? (() => { const r = []; const m = mergedProps('paragraph', '__none__'); cssText(m.text, r); return r.join(';'); })() : '';
  rules.push(`:where(.page .p,.page .tb,.page td){${defP}}`);
  for (const [key, e] of S.sm) {
    const [family, name] = key.split('|');
    const m = mergedProps(family, name), r = [];
    if (family === 'paragraph') { cssText(m.text, r); cssPara(m.paragraph, r); }
    else if (family === 'text') cssText(m.text, r);
    else if (family === 'table-cell') {
      const c = m['table-cell'] || {};
      if (solid(c['fo:background-color'])) r.push('background-color:' + c['fo:background-color']);
      borders(c, r);
      const va = c['style:vertical-align']; if (va) r.push('vertical-align:' + (va === 'automatic' ? 'top' : va));
      cssText(m.text, r);
    } else if (family === 'table-column') {
      const w = (m['table-column'] || {})['style:column-width']; if (w) r.push('width:' + w);
    } else if (family === 'table-row') {
      const c = m['table-row'] || {};
      const hh = c['style:row-height'] || c['style:min-row-height']; if (hh) r.push('height:' + hh);
      if (solid(c['fo:background-color'])) r.push('background-color:' + c['fo:background-color']);
    } else if (family === 'table') {
      const c = m.table || {};
      if (c['style:width']) r.push('width:' + c['style:width']);
      else if (c['style:rel-width']) r.push('width:' + c['style:rel-width']);
      if (c['table:align'] === 'center') r.push('margin-left:auto;margin-right:auto');
      else if (c['table:align'] === 'right') r.push('margin-left:auto');
      for (const s of ['top', 'bottom', 'left', 'right']) if (c['fo:margin-' + s]) r.push(`margin-${s}:${c['fo:margin-' + s]}`);
      if (solid(c['fo:background-color'])) r.push('background-color:' + c['fo:background-color']);
    } else if (family === 'graphic' || family === 'presentation') {
      const c = m.graphic || {};
      if (c['draw:fill'] === 'solid' && c['draw:fill-color']) r.push('background-color:' + c['draw:fill-color']);
      if (solid(c['fo:background-color'])) r.push('background-color:' + c['fo:background-color']);
      borders(c, r);
      for (const s of ['top', 'bottom', 'left', 'right']) if (c['fo:margin-' + s]) r.push(`margin-${s}:${c['fo:margin-' + s]}`);
      cssPara(m.paragraph, r);
    }
    if (r.length) rules.push(`.${cssName(family, name)}{${r.join(';')}}`);
  }
  return rules.join('\n');
}
