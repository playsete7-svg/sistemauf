(function () {
  'use strict';
  const STORAGE_KEY = 'cardapio-real-appearance-v1';
  const DEFAULTS = { theme: 'dark', primary: '#ff5a1f' };
  const root = document.documentElement;

  function validHex(value) {
    return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : DEFAULTS.primary;
  }

  function normalize(value, fallback = DEFAULTS) {
    return {
      theme: value?.theme === 'light' ? 'light' : (value?.theme === 'dark' ? 'dark' : fallback.theme),
      primary: validHex(value?.primary || fallback.primary)
    };
  }

  function readPreferences() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return normalize(saved);
    } catch (_) {
      return { ...DEFAULTS };
    }
  }

  let preferences = readPreferences();

  function colorParts(hex) {
    const value = validHex(hex).slice(1);
    return [0, 2, 4].map(index => parseInt(value.slice(index, index + 2), 16));
  }

  function shade(hex, factor) {
    return '#' + colorParts(hex).map(channel => Math.max(0, Math.min(255, Math.round(channel * factor))).toString(16).padStart(2, '0')).join('');
  }

  function contrastColor(hex) {
    const [r, g, b] = colorParts(hex).map(value => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
    });
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) > 0.179 ? '#24130c' : '#ffffff';
  }

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences)); } catch (_) { /* preferência permanece ativa nesta sessão */ }
  }

  function syncControls() {
    document.querySelectorAll('[data-appearance-theme]').forEach(button => {
      const selected = button.dataset.appearanceTheme === preferences.theme;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    const picker = document.getElementById('appearancePrimaryColor');
    if (picker && picker.value !== preferences.primary) picker.value = preferences.primary;
  }

  function apply(shouldSave, source = 'local') {
    root.dataset.theme = preferences.theme;
    root.style.setProperty('--brand-accent', preferences.primary);
    root.style.setProperty('--brand-accent-strong', shade(preferences.primary, 0.78));
    root.style.setProperty('--brand-accent-soft', preferences.primary + '22');
    root.style.setProperty('--brand-accent-rgb', colorParts(preferences.primary).join(', '));
    root.style.setProperty('--brand-accent-contrast', contrastColor(preferences.primary));
    root.style.colorScheme = preferences.theme;
    syncControls();
    if (shouldSave) save();
    window.dispatchEvent(new CustomEvent('cardapio:appearance-change', { detail: { ...preferences, source } }));
  }

  function setTheme(theme) {
    preferences.theme = theme === 'light' ? 'light' : 'dark';
    apply(true, 'local');
  }

  function setPrimaryColor(color) {
    preferences.primary = validHex(color);
    apply(true, 'local');
  }

  function applyShared(value) {
    if (!value || typeof value !== 'object') return false;
    preferences = normalize(value, preferences);
    apply(true, 'shared');
    return true;
  }

  apply(false, 'initial');
  document.addEventListener('click', event => {
    const themeButton = event.target.closest('[data-appearance-theme]');
    if (themeButton) {
      event.preventDefault();
      setTheme(themeButton.dataset.appearanceTheme);
      return;
    }
    if (event.target.closest('#appearanceReset')) {
      preferences = { ...DEFAULTS };
      apply(true, 'local');
      const feedback = document.getElementById('appearanceFeedback');
      if (feedback) feedback.textContent = 'Padrão restaurado; sincronizando com a loja…';
    }
  });

  document.addEventListener('input', event => {
    if (event.target.id === 'appearancePrimaryColor') {
      setPrimaryColor(event.target.value);
      const feedback = document.getElementById('appearanceFeedback');
      if (feedback) feedback.textContent = 'Cor atualizada; sincronizando com a loja…';
    }
  });

  document.addEventListener('DOMContentLoaded', syncControls, { once: true });
  window.CardapioAppearance = Object.freeze({
    get: () => ({ ...preferences }),
    setTheme,
    setPrimaryColor,
    applyShared,
    reset: () => { preferences = { ...DEFAULTS }; apply(true, 'local'); }
  });
})();
