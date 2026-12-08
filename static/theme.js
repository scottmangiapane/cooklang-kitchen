// Applies the saved color theme before first paint and builds the theme picker.
// The saved choice may be "auto", which follows the system light/dark setting.
(() => {
  // Auto is last so the default dot stays put when the right-aligned picker expands leftward.
  const THEMES = [
    { id: 'linen', label: 'Linen', color: '#f6f2ea' },
    { id: 'night', label: 'Midnight', color: '#0e121b' },
    { id: 'paper', label: 'Paper', color: '#ffffff' },
    { id: 'coastal', label: 'Coastal', color: '#edf3f7' },
    { id: 'citrus', label: 'Citrus', color: '#fff6e2' },
    { id: 'auto', label: 'Auto (match system)' },
  ];
  const KEY = 'kitchen-theme';
  const darkQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
  const valid = id => THEMES.some(theme => theme.id === id);
  const choice = () => {
    let saved = null;
    try { saved = localStorage.getItem(KEY); } catch { /* Storage unavailable: use auto. */ }
    return valid(saved) ? saved : 'auto';
  };
  const resolve = id => (id === 'auto' ? (darkQuery?.matches ? 'night' : 'linen') : id);

  function apply(id) {
    const theme = resolve(id);
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = THEMES.find(item => item.id === theme).color;
    document.querySelectorAll('.theme-swatch').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.themeValue === id));
    });
  }

  apply(choice());
  darkQuery?.addEventListener?.('change', () => {
    if (choice() === 'auto') apply('auto');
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
      const id = button.dataset.themeValue;
      try {
        if (id === 'auto') localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, id);
      } catch { /* Private mode: theme lasts for this page only. */ }
      apply(id);
      if (event.pointerType !== 'mouse') picker.classList.remove('open');
    });
    picker.addEventListener('pointerleave', event => {
      if (event.pointerType === 'mouse') picker.classList.remove('open');
    });
    document.addEventListener('click', event => {
      if (!picker.contains(event.target)) picker.classList.remove('open');
    });
    apply(choice());
  });
})();
