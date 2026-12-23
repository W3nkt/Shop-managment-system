// Print one element on its own, on paper of the given size in millimetres
// (receipt rolls, label stickers, A5). Without a height the page is as tall as
// the element, for roll paper. The rest of the app is hidden while printing.
// "Save as PDF" names the file after the page title, so the title is the file
// name until printing ends.

const PX_PER_MM = 96 / 25.4;
let savedTitle: string | null = null;

function cleanup() {
  document.querySelectorAll('.print-root, style[data-print-page]').forEach((n) => n.remove());
  document.documentElement.classList.remove('printing');
  if (savedTitle !== null) {
    document.title = savedTitle;
    savedTitle = null;
  }
}

/** marginMm: blank edge on every page, for documents that run over several pages. */
export function printElement(el: HTMLElement, widthMm: number, heightMm?: number, fileName?: string, marginMm = 0) {
  cleanup();
  if (fileName) {
    savedTitle = document.title;
    document.title = fileName;
  }
  const h = heightMm ?? Math.ceil(el.offsetHeight / PX_PER_MM) + 2;
  const root = document.createElement('div');
  root.className = 'print-root';
  root.appendChild(el.cloneNode(true));
  document.body.appendChild(root);
  const page = document.createElement('style');
  page.dataset.printPage = '';
  page.textContent = `@page { size: ${widthMm}mm ${h}mm; margin: ${marginMm}mm; }`;
  document.head.appendChild(page);
  document.documentElement.classList.add('printing');
  window.addEventListener('afterprint', cleanup, { once: true });
  // Wait for the copy's images (the courier logo) so they are on the paper.
  const images = [...root.querySelectorAll('img')].filter((i) => !i.complete);
  Promise.all(images.map((i) => new Promise((r) => { i.onload = r; i.onerror = r; }))).then(() => window.print());
}
