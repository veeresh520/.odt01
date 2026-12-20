'use strict';
/* ---------- shared helpers ---------- */
const NS = {
  office: 'urn:oasis:names:tc:opendocument:xmlns:office:1.0',
  text: 'urn:oasis:names:tc:opendocument:xmlns:text:1.0',
  table: 'urn:oasis:names:tc:opendocument:xmlns:table:1.0',
  draw: 'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0',
  svg: 'urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0',
  style: 'urn:oasis:names:tc:opendocument:xmlns:style:1.0',
  fo: 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0',
  xlink: 'http://www.w3.org/1999/xlink',
  manifest: 'urn:oasis:names:tc:opendocument:xmlns:manifest:1.0'
};
const $ = (s, r = document) => r.querySelector(s);
const pre = q => q.slice(0, q.indexOf(':'));
const loc = q => q.slice(q.indexOf(':') + 1);
const A = (el, q) => el.getAttributeNS(NS[pre(q)], loc(q)) || '';
const hasA = (el, q) => el.hasAttributeNS(NS[pre(q)], loc(q));
const setA = (el, q, v) => el.setAttributeNS(NS[pre(q)], q, v);
const isE = (n, q) => !!n && n.nodeType === 1 && n.namespaceURI === NS[pre(q)] && n.localName === loc(q);
const elKids = n => Array.from(n.childNodes).filter(c => c.nodeType === 1);
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

/** length string -> cm */
function cm(v) {
  if (!v) return 0;
  const m = /^(-?[\d.]+)(cm|mm|in|pt|px|pc)?$/.exec(String(v).trim());
  if (!m) return 0;
  const n = parseFloat(m[1]);
  switch (m[2]) {
    case 'mm': return n / 10;
    case 'in': return n * 2.54;
    case 'pt': return n * 2.54 / 72;
    case 'px': return n * 2.54 / 96;
    case 'pc': return n * 2.54 / 6;
    default: return n;
  }
}
const fmtCm = n => (Math.round(n * 1000) / 1000) + 'cm';

function h(tag, cls, parent) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (parent) parent.appendChild(e);
  return e;
}

let toastTimer;
function toast(msg, ms = 3500) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

function fmtMB(bytes) {
  return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
}

const dec = new TextDecoder('utf-8');
const enc = new TextEncoder();

/** read pixel density (dpi) from PNG/JPEG bytes; returns 0 if unknown */
function readDpi(bytes) {
  try {
    if (bytes[0] === 0x89 && bytes[1] === 0x50) {
      let i = 8;
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      while (i + 8 < bytes.length) {
        const len = dv.getUint32(i), type = dec.decode(bytes.subarray(i + 4, i + 8));
        if (type === 'pHYs') { const ppm = dv.getUint32(i + 8); return ppm ? ppm * 0.0254 : 0; }
        if (type === 'IDAT') break;
        i += 12 + len;
      }
    } else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes[3] === 0xe0) {
      const unit = bytes[13], x = (bytes[14] << 8) | bytes[15];
      if (unit === 1) return x;
      if (unit === 2) return x * 2.54;
    }
  } catch (e) { /* ignore */ }
  return 0;
}
