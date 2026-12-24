// Draws a receipt or label on a canvas, straight from the page. The text is written
// with the very fonts the page shows. (A copy of the page inside an SVG picture, the
// usual way, loads its own fonts, and an iPad may draw it before they are ready: Lao
// then comes out in the iPad's font.) It knows what our papers are made of: plain
// boxes and borders, pictures, SVG icons, text and numbered lists; no ::before/::after.

type Ink = { text: string; x: number; y: number; font: string; color: string; halo: boolean };
type Box = { x: number; y: number; w: number; h: number };

/** `el` on a white canvas exactly `width` pixels wide. */
export async function paint(el: HTMLElement, width: number): Promise<HTMLCanvasElement> {
  // A copy at its true size: the one on the screen may be scaled down to fit.
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;pointer-events:none';
  host.setAttribute('aria-hidden', 'true');
  const copy = el.cloneNode(true) as HTMLElement;
  copy.style.boxShadow = 'none';
  host.appendChild(copy);
  document.body.appendChild(host);
  try {
    await loadFonts(copy);
    const k = width / copy.offsetWidth;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    // All of it, even a line that runs past the paper's bottom edge.
    canvas.height = Math.ceil(Math.max(copy.offsetHeight, copy.scrollHeight) * k);
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    const inks: Ink[] = [];
    await paintBox(g, copy, copy.getBoundingClientRect(), k, inks);
    g.textBaseline = 'alphabetic';
    // The white edge that keeps the watermark off the letters goes under all of them.
    g.strokeStyle = '#fff';
    g.lineJoin = 'round';
    g.lineWidth = 3.2 * k;
    for (const i of inks) if (i.halo) { g.font = i.font; g.strokeText(i.text, i.x, i.y); }
    for (const i of inks) { g.font = i.font; g.fillStyle = i.color; g.fillText(i.text, i.x, i.y); }
    return canvas;
  } finally {
    host.remove();
  }
}

const fontOf = (s: CSSStyleDeclaration, k: number) => `${s.fontStyle} ${s.fontWeight} ${parseFloat(s.fontSize) * k}px ${s.fontFamily}`;

/** Every font file these letters need. Offline, the page's own fallback is used, as on the screen. */
async function loadFonts(root: HTMLElement) {
  if (!document.fonts) return;
  const need = new Map<string, string>();
  for (const n of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
    const text = [...n.childNodes].filter((c) => c.nodeType === Node.TEXT_NODE).map((c) => c.textContent).join('');
    if (!text.trim()) continue;
    const font = fontOf(getComputedStyle(n), 1);
    need.set(font, (need.get(font) ?? '0123456789.') + text);
  }
  const late = new Promise((r) => setTimeout(r, 8000));
  await Promise.race([late, Promise.all([...need].map(([font, text]) => document.fonts.load(font, text).catch(() => [])))]);
  await Promise.race([late, document.fonts.ready]);
}

async function paintBox(g: CanvasRenderingContext2D, el: Element, origin: DOMRect, k: number, inks: Ink[]): Promise<void> {
  const s = getComputedStyle(el);
  if (s.display === 'none' || s.visibility === 'hidden') return;
  const r = el.getBoundingClientRect();
  // On whole dots, so thin lines stay sharp and equally thick.
  const x = Math.round((r.left - origin.left) * k);
  const y = Math.round((r.top - origin.top) * k);
  const box: Box = { x, y, w: Math.round((r.right - origin.left) * k) - x, h: Math.round((r.bottom - origin.top) * k) - y };
  if (el instanceof SVGSVGElement) return drawSvg(g, el, s, box);
  if (el instanceof HTMLImageElement) return drawImage(g, el, s, box, k);
  background(g, s, box, k);
  borders(g, s, box, k);
  if (el instanceof HTMLLIElement && el.parentElement instanceof HTMLOListElement) marker(g, el, s, origin, k, inks);
  const under = (n: Node) => n instanceof Element && Number(getComputedStyle(n).zIndex) < 0;
  const nodes = [...el.childNodes];
  for (const n of [...nodes.filter(under), ...nodes.filter((n) => !under(n))]) {
    if (n instanceof Element) await paintBox(g, n, origin, k, inks);
    else if (n instanceof Text) write(g, n, s, origin, k, inks);
  }
}

// ---------------------------------------------------------------- boxes
const radiusOf = (s: CSSStyleDeclaration, b: Box, k: number) => {
  const v = parseFloat(s.borderTopLeftRadius) || 0;
  return Math.min(s.borderTopLeftRadius.endsWith('%') ? (v / 100) * b.w : v * k, b.w / 2, b.h / 2);
};

function outline(g: CanvasRenderingContext2D, { x, y, w, h }: Box, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function background(g: CanvasRenderingContext2D, s: CSSStyleDeclaration, b: Box, k: number) {
  if (s.backgroundColor === 'transparent' || /^rgba\(.*, 0\)$/.test(s.backgroundColor)) return;
  g.fillStyle = s.backgroundColor;
  outline(g, b, radiusOf(s, b, k));
  g.fill();
}

function borders(g: CanvasRenderingContext2D, s: CSSStyleDeclaration, b: Box, k: number) {
  const side = (n: 'Top' | 'Right' | 'Bottom' | 'Left') => {
    const style = s[`border${n}Style`];
    const w = parseFloat(s[`border${n}Width`]);
    return { style, w: w > 0 && style !== 'none' ? Math.max(1, Math.round(w * k)) : 0, color: s[`border${n}Color`] };
  };
  const [t, r, bt, l] = [side('Top'), side('Right'), side('Bottom'), side('Left')];
  const pen = (p: typeof t) => {
    g.strokeStyle = p.color;
    g.lineWidth = p.w;
    g.setLineDash(p.style === 'dashed' ? [p.w * 3, p.w * 2] : p.style === 'dotted' ? [p.w, p.w] : []);
  };
  g.save();
  if (t.w && [r, bt, l].every((o) => o.w === t.w && o.style === t.style && o.color === t.color)) {
    pen(t);
    outline(g, { x: b.x + t.w / 2, y: b.y + t.w / 2, w: b.w - t.w, h: b.h - t.w }, Math.max(0, radiusOf(s, b, k) - t.w / 2));
    g.stroke();
  } else {
    const line = (p: typeof t, x1: number, y1: number, x2: number, y2: number) => {
      if (!p.w) return;
      pen(p);
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
    };
    line(t, b.x, b.y + t.w / 2, b.x + b.w, b.y + t.w / 2);
    line(bt, b.x, b.y + b.h - bt.w / 2, b.x + b.w, b.y + b.h - bt.w / 2);
    line(l, b.x + l.w / 2, b.y, b.x + l.w / 2, b.y + b.h);
    line(r, b.x + b.w - r.w / 2, b.y, b.x + b.w - r.w / 2, b.y + b.h);
  }
  g.restore();
}

// ---------------------------------------------------------------- pictures
function load(src: string): Promise<HTMLImageElement | null> {
  return new Promise((ok) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => ok(null); // a logo that did not load is left out
    img.src = src;
  });
}

async function drawSvg(g: CanvasRenderingContext2D, el: SVGSVGElement, s: CSSStyleDeclaration, b: Box) {
  if (!b.w || !b.h) return;
  const svg = el.cloneNode(true) as SVGSVGElement;
  svg.removeAttribute('class');
  svg.setAttribute('width', String(b.w));
  svg.setAttribute('height', String(b.h));
  svg.setAttribute('style', `color:${s.color};stroke-width:${s.strokeWidth}`);
  const img = await load(`data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`);
  if (img) g.drawImage(img, b.x, b.y, b.w, b.h);
}

async function drawImage(g: CanvasRenderingContext2D, el: HTMLImageElement, s: CSSStyleDeclaration, b: Box, k: number) {
  const img = b.w && b.h ? await load(el.src) : null;
  if (!img) return;
  const c = document.createElement('canvas');
  c.width = b.w;
  c.height = b.h;
  const p = c.getContext('2d')!;
  p.drawImage(img, 0, 0, b.w, b.h);
  if (s.filter.includes('grayscale')) { // Safari has no filters on a canvas
    const contrast = Number(/contrast\(([\d.]+)\)/.exec(s.filter)?.[1] ?? 1);
    const px = p.getImageData(0, 0, b.w, b.h);
    for (let i = 0; i < px.data.length; i += 4) {
      const v = 0.2126 * px.data[i] + 0.7152 * px.data[i + 1] + 0.0722 * px.data[i + 2];
      px.data[i] = px.data[i + 1] = px.data[i + 2] = (v - 127.5) * contrast + 127.5;
    }
    p.putImageData(px, 0, 0);
  }
  g.save();
  outline(g, b, radiusOf(s, b, k));
  g.clip();
  g.drawImage(c, b.x, b.y);
  g.restore();
}

// ---------------------------------------------------------------- text
// A letter with the vowels and tone marks on it (ຳ too): never parted.
const CLUSTER = /[^\p{M}][\p{M}\u0EB3]*|\p{M}+/gsu;
const cased = (text: string, s: CSSStyleDeclaration) => (s.textTransform === 'uppercase' ? text.toUpperCase() : text);

/** Where the letters stand, from the line's box on the page. */
function baseline(g: CanvasRenderingContext2D, s: CSSStyleDeclaration, top: number, height: number) {
  g.font = fontOf(s, 1);
  const m = g.measureText('x');
  const [up, down] = [m.fontBoundingBoxAscent, m.fontBoundingBoxDescent];
  return top + (height - up - down) / 2 + up;
}

/** Notes a text for writing: each line as the page broke it, at its place on the page. */
function write(g: CanvasRenderingContext2D, node: Text, s: CSSStyleDeclaration, origin: DOMRect, k: number, inks: Ink[]) {
  if (!node.data.trim()) return;
  const range = document.createRange();
  const spaced = (parseFloat(s.letterSpacing) || 0) !== 0;
  const parts: { text: string; left: number; top: number; height: number }[] = [];
  for (const m of node.data.matchAll(CLUSTER)) {
    range.setStart(node, m.index);
    range.setEnd(node, m.index + m[0].length);
    const r = range.getBoundingClientRect();
    const blank = !m[0].trim();
    if (blank && !r.width) continue; // the space where a line breaks
    const last = parts[parts.length - 1];
    if (last && Math.abs(last.top - r.top) < 3 && !spaced) last.text += blank ? ' ' : m[0];
    else if (!blank) parts.push({ text: m[0], left: r.left, top: r.top, height: r.height });
  }
  for (const p of parts) {
    inks.push({
      text: cased(p.text, s), x: (p.left - origin.left) * k, y: Math.round((baseline(g, s, p.top, p.height) - origin.top) * k),
      font: fontOf(s, k), color: s.color, halo: s.textShadow !== 'none',
    });
  }
}

/** "1." before a line of a numbered list. */
function marker(g: CanvasRenderingContext2D, li: HTMLLIElement, s: CSSStyleDeclaration, origin: DOMRect, k: number, inks: Ink[]) {
  const range = document.createRange();
  range.selectNodeContents(li);
  const first = range.getClientRects()[0];
  if (!first) return;
  const text = `${[...li.parentElement!.children].indexOf(li) + 1}. `;
  const y = Math.round((baseline(g, s, first.top, first.height) - origin.top) * k);
  g.font = fontOf(s, k);
  inks.push({ text, x: (first.left - origin.left) * k - g.measureText(text).width, y, font: g.font, color: s.color, halo: s.textShadow !== 'none' });
}
