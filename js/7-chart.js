/* ---------- charts: draw bar / pie charts for the risk rating (replaces LibreOffice-only .svm pictures) ---------- */
const CHART_TAG = 'report-desk-chart:';
const CHART_COLORS = { Total: '#0070c0', High: '#ff0000', Medium: '#ffc000', Low: '#ffff00' };

function chartSpecOf(frame) {
  const d = Array.from(frame.getElementsByTagNameNS(NS.svg, 'desc')).find(x => x.textContent.startsWith(CHART_TAG));
  if (!d) return null;
  try { return JSON.parse(d.textContent.slice(CHART_TAG.length)); } catch (e) { return null; }
}

/** printable strings inside an .svm picture, used to tell a bar chart from a pie chart and to read the title */
function svmStrings(bytes) {
  const lat = Array.from(dec.decode(bytes.subarray(0, bytes.length)).matchAll(/[A-Za-z][A-Za-z0-9. ]{2,}/g)).map(m => m[0]);
  const wide = [];
  for (const off of [0, 1]) {   // UTF-16 text can start on an odd byte
    const part = bytes.subarray(off, bytes.length - ((bytes.length - off) % 2));
    const u16 = new TextDecoder('utf-16le').decode(part);
    for (const m of u16.matchAll(/[A-Za-z][A-Za-z0-9. ]{2,}/g)) wide.push(m[0]);
  }
  return { lat, wide };
}
function svmKind(bytes) {
  const st = svmStrings(bytes);
  if (st.lat.includes('Total') && st.lat.includes('Medium')) return 'bar';
  if (st.wide.includes('Medium') && st.wide.includes('High')) return 'pie';
  return null;
}
function isChartPlaceholder(n) {
  const img = n.getElementsByTagNameNS(NS.draw, 'image')[0];
  if (!img || !/\.svm$/i.test(A(img, 'xlink:href'))) return false;
  const bytes = S.files.get(decodeURI(A(img, 'xlink:href')));
  return !!bytes && !!svmKind(bytes);
}

/** use the numbers in the report's own risk table (row "Overall Ratings": score, High, Medium, Low) */
function guessCounts() {
  for (const row of S.content.getElementsByTagNameNS(NS.table, 'table-row')) {
    const cells = elKids(row).filter(c => isE(c, 'table:table-cell'));
    if (cells.length >= 5 && /^overall/i.test(cells[0].textContent.trim())) {
      const num = c => { const v = parseInt(c.textContent.trim(), 10); return Number.isFinite(v) ? v : 0; };
      return [num(cells[2]), num(cells[3]), num(cells[4])];
    }
  }
  return [0, 0, 0];
}
function guessChart(frame) {
  const img = frame.getElementsByTagNameNS(NS.draw, 'image')[0];
  const bytes = S.files.get(decodeURI(A(img, 'xlink:href')));
  const st = bytes ? svmStrings(bytes) : { lat: [], wide: [] };
  const bar = bytes ? svmKind(bytes) === 'bar' : false;
  const skip = new Set(['VCLMTF', 'Calibri', 'Total', 'High', 'Medium', 'Low', 'YYY']);
  const pool = (bar ? st.lat : st.wide).filter(s => !skip.has(s.trim()) && !/^[\d. ]+$/.test(s));
  const title = bar ? (pool.find(s => /\s/.test(s.trim())) || '') : pool.filter(s => s.trim().length > 2).slice(0, 2).join('');
  const [hi, me, lo] = guessCounts();
  return { type: bar ? 'bar' : 'pie', title: title.trim(), high: hi, medium: me, low: lo };
}

/* ----- drawing ----- */
function niceStep(max) {
  for (const s of [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000]) if (max / s <= 7) return s;
  return Math.ceil(max / 7);
}
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const c = i => Math.max(0, Math.min(255, Math.round(((n >> i) & 255) * k)));
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}
function drawChart(spec, wCm, hCm) {
  const PXCM = 60;
  const W = Math.round(wCm * PXCM), H = Math.round(hCm * PXCM);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const font = (px, w) => `${w || ''} ${px}px Calibri, Carlito, "Segoe UI", Arial, sans-serif`;
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#222'; g.lineWidth = 2; g.strokeRect(1, 1, W - 2, H - 2);
  g.fillStyle = '#555'; g.textAlign = 'center'; g.font = font(H * 0.055);
  if (spec.title) g.fillText(spec.title.split('').join('\u200a'), W / 2, H * 0.09);
  const vals = { High: +spec.high || 0, Medium: +spec.medium || 0, Low: +spec.low || 0 };
  const total = vals.High + vals.Medium + vals.Low;
  if (spec.type === 'bar') {
    const cats = [['Total', total], ['High', vals.High], ['Medium', vals.Medium], ['Low', vals.Low]];
    const max = Math.max(1, total), step = niceStep(max), top = (Math.floor(max / step) + 1) * step;
    const L = W * 0.08, R = W * 0.98, T = H * 0.16, B = H * 0.88;
    g.font = font(H * 0.04); g.textAlign = 'right'; g.fillStyle = '#666'; g.strokeStyle = '#d9d9d9'; g.lineWidth = 1.5;
    for (let v = 0; v <= top + 1e-9; v += step) {
      const y = B - (v / top) * (B - T);
      g.beginPath(); g.moveTo(L, y); g.lineTo(R, y); g.stroke();
      g.fillText(String(Math.round(v * 10) / 10), L - 8, y + H * 0.014);
    }
    const slot = (R - L) / 4;
    cats.forEach(([name, v], i) => {
      const cx = L + slot * (i + 0.5), bw = slot * 0.4, y = B - (v / top) * (B - T);
      g.fillStyle = CHART_COLORS[name];
      if (v > 0) g.fillRect(cx - bw / 2, y, bw, B - y);
      g.fillStyle = '#333'; g.textAlign = 'center'; g.font = font(H * 0.045);
      g.fillText(String(v), cx, (v > 0 ? y : B) - H * 0.025);
      g.fillStyle = '#666'; g.font = font(H * 0.04);
      g.fillText(name.split('').join('\u200a'), cx, B + H * 0.065);
    });
  } else {
    const cx = W / 2, cy = H * 0.46, rx = Math.min(W * 0.24, H * 0.5), ry = rx * 0.5, depth = rx * 0.18;
    const slices = [['High', vals.High], ['Medium', vals.Medium], ['Low', vals.Low]].filter(s => s[1] > 0);
    if (!total) {
      g.fillStyle = '#e6e6e6'; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#777'; g.font = font(H * 0.05); g.textAlign = 'center'; g.fillText('No data', cx, cy + 6);
    } else {
      // side wall first (darker), then the top face
      const wedge = (name, a0, a1, d, fill) => {
        g.fillStyle = fill; g.beginPath(); g.moveTo(cx, cy + d); g.ellipse(cx, cy + d, rx, ry, 0, a0, a1); g.closePath(); g.fill();
      };
      let a0 = -Math.PI / 2;
      const spans = slices.map(([name, v]) => { const a1 = a0 + (v / total) * Math.PI * 2; const r = [name, a0, a1]; a0 = a1; return r; });
      for (const [name, s0, s1] of spans) for (let d = depth; d > 0; d -= 2) wedge(name, s0, s1, d, shade(CHART_COLORS[name], 0.55));
      for (const [name, s0, s1] of spans) {
        wedge(name, s0, s1, 0, CHART_COLORS[name]);
        g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
      }
      // value labels outside the pie
      a0 = -Math.PI / 2; g.fillStyle = '#333'; g.font = font(H * 0.045); g.textAlign = 'center';
      for (const [, v] of slices) {
        const a1 = a0 + (v / total) * Math.PI * 2, am = (a0 + a1) / 2;
        g.fillText(String(v), cx + Math.cos(am) * (rx + 22), cy + Math.sin(am) * (ry + 22) + (Math.sin(am) > 0 ? depth : 0) + 6);
        a0 = a1;
      }
    }
    // legend
    g.font = font(H * 0.04); g.textAlign = 'left';
    const items = ['High', 'Medium', 'Low'], lw = items.map(n => g.measureText(n).width + H * 0.1);
    let x = (W - lw.reduce((a, b) => a + b, 0)) / 2; const y = H * 0.93;
    items.forEach((n, i) => { g.fillStyle = CHART_COLORS[n]; g.fillRect(x, y - H * 0.03, H * 0.03, H * 0.03); g.fillStyle = '#666'; g.fillText(n, x + H * 0.045, y); x += lw[i]; });
  }
  return new Promise(r => cv.toBlob(r, 'image/png'));
}

/* ----- dialog ----- */
let chartFrame = null;
function openChartDialog() {
  if (!selFrame || !selFrame.dataset.chart) return;
  chartFrame = frameOf(selFrame);
  const spec = chartSpecOf(chartFrame) || guessChart(chartFrame);
  $('#c-type').value = spec.type; $('#c-title').value = spec.title || '';
  $('#c-high').value = spec.high; $('#c-medium').value = spec.medium; $('#c-low').value = spec.low;
  $('#chartdlg').hidden = false; $('#c-title').focus();
}
async function saveChart() {
  const spec = { type: $('#c-type').value, title: $('#c-title').value.trim(), high: Math.max(0, +$('#c-high').value || 0), medium: Math.max(0, +$('#c-medium').value || 0), low: Math.max(0, +$('#c-low').value || 0) };
  $('#chartdlg').hidden = true;
  busy('Drawing chart…');
  try {
    const blob = await drawChart(spec, cm(A(chartFrame, 'svg:width')), cm(A(chartFrame, 'svg:height')));
    const path = 'Pictures/' + uid() + '.png';
    S.files.set(path, new Uint8Array(await blob.arrayBuffer()));
    snapshot();
    setA(chartFrame.getElementsByTagNameNS(NS.draw, 'image')[0], 'xlink:href', path);
    let d = Array.from(chartFrame.getElementsByTagNameNS(NS.svg, 'desc')).find(x => x.textContent.startsWith(CHART_TAG));
    if (!d) { d = mk('svg:desc'); chartFrame.appendChild(d); }
    d.textContent = CHART_TAG + JSON.stringify(spec);
    rerender();
  } catch (e) { console.error(e); toast('The chart could not be drawn.'); }
  busy(false);
}
document.addEventListener('DOMContentLoaded', () => {
  $('#b-chart').onclick = openChartDialog;
  $('#c-save').onclick = saveChart;
  $('#c-cancel').onclick = () => { $('#chartdlg').hidden = true; };
});
