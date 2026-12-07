// Applies the saved color theme before first paint and builds the theme picker.
(() => {
  const THEMES = [
    { id: 'linen', label: 'Linen', color: '#f6f2ea' },
    { id: 'citrus', label: 'Citrus', color: '#fff6e2' },
    { id: 'coastal', label: 'Coastal', color: '#edf3f7' },
    { id: 'night', label: 'Midnight', color: '#0e121b' },
  ];
  const KEY = 'kitchen-theme';
  const valid = id => THEMES.some(theme => theme.id === id);
  const stored = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const fallback = () => (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'night' : 'linen');
  const current = () => (valid(stored()) ? stored() : fallback());

  function apply(id) {
    document.documentElement.dataset.theme = id;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = THEMES.find(theme => theme.id === id).color;
    document.querySelectorAll('.theme-swatch').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.themeValue === id));
    });
  }

  apply(current());

  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (!valid(stored())) apply(fallback());
  });

  document.addEventListener('DOMContentLoaded', () => {
    const picker = document.getElementById('theme-picker');
    if (!picker) return;
    picker.innerHTML = THEMES.map(theme =>
      `<button type="button" class="theme-swatch" data-theme-value="${theme.id}" title="${theme.label}" aria-label="${theme.label} theme"></button>`
    ).join('');
    // Mouse hover or keyboard focus expands the picker; on touch, tapping the current theme toggles it.
    picker.addEventListener('pointerenter', event => {
      if (event.pointerType === 'mouse') picker.classList.add('open');
    });
    picker.addEventListener('click', event => {
      const button = event.target.closest('.theme-swatch');
      if (!button) return;
      if (button.getAttribute('aria-pressed') === 'true') {
        if (event.pointerType !== 'mouse') picker.classList.toggle('open');
        return;
      }
      try { localStorage.setItem(KEY, button.dataset.themeValue); } catch { /* Private mode: theme lasts for this page only. */ }
      apply(button.dataset.themeValue);
      if (event.pointerType !== 'mouse') picker.classList.remove('open');
    });
    picker.addEventListener('pointerleave', event => {
      if (event.pointerType === 'mouse') picker.classList.remove('open');
    });
    document.addEventListener('click', event => {
      if (!picker.contains(event.target)) picker.classList.remove('open');
    });
    apply(current());
  });
})();
