// Apply the saved light/dark choice before the page paints, so it never flashes.
// A file of its own, not inline, because the security policy allows no inline scripts.
(function () {
  try {
    var m = localStorage.getItem('theme') || 'system';
    var dark = m === 'dark' || (m === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    var r = dark ? 'dark' : 'light';
    document.documentElement.dataset.theme = r;
    document.documentElement.style.colorScheme = r;
    document.querySelector('meta[name="theme-color"]').setAttribute('content', dark ? '#0B0F14' : '#F4F6F9');
    var l = localStorage.getItem('lang');
    if (l) document.documentElement.lang = l;
  } catch (e) {}
})();
