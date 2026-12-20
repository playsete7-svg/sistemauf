/* Carregamento tardio dos módulos de acesso não pertencentes ao núcleo. */
(() => {
  'use strict';
  const moduleLoaders = Object.freeze({
    motoboy: () => import('../modules/motoboy/index.js'),
    garcom: () => import('../modules/garcom/index.js'),
    totem: () => import('../modules/totem/index.js')
  });
  const cssFiles = Object.freeze({
    motoboy: ['../modules/motoboy/styles.css', '../modules/motoboy/styles-extra.css'],
    garcom: ['../modules/garcom/styles.css', '../modules/garcom/styles-extra.css'],
    totem: []
  });
  const pending = new Map();
  const loaded = new Set();
  const cssPending = new Map();
  let chartPromise = null;
  const aliases = Object.freeze({ garçom: 'garcom', entregador: 'motoboy', kiosk: 'totem' });

  function loadStyle(path) {
    if (cssPending.has(path)) return cssPending.get(path);
    const promise = new Promise((resolve, reject) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = new URL(path, import.meta.url).href;
      link.onload = resolve;
      link.onerror = () => reject(new Error(`Falha ao carregar estilo: ${path}`));
      document.head.appendChild(link);
    });
    cssPending.set(path, promise);
    return promise;
  }

  function waitForReady(name) {
    const startedAt = Date.now();
    return new Promise((resolve, reject) => {
      const poll = () => {
        const ready = window[name];
        if (ready) {
          Promise.resolve(ready).then(resolve, reject);
          return;
        }
        if (Date.now() - startedAt > 15000) {
          reject(new Error('Tempo esgotado ao inicializar módulo.'));
          return;
        }
        setTimeout(poll, 25);
      };
      poll();
    });
  }

  function load(role) {
    const requested = String(role || '').toLowerCase();
    const key = aliases[requested] || requested;
    if (!Object.prototype.hasOwnProperty.call(moduleLoaders, key)) {
      return Promise.reject(new Error('Perfil não permitido.'));
    }
    if (loaded.has(key)) return Promise.resolve();
    if (!pending.has(key)) {
      const promise = Promise.all(cssFiles[key].map(loadStyle))
        .then(() => moduleLoaders[key]())
        .then(async () => {
          if (key === 'garcom') await waitForReady('__garcomModuleReady');
          if (key === 'motoboy') await waitForReady('__motoboyModuleReady');
          loaded.add(key);
          pending.delete(key);
        })
        .catch(error => {
          pending.delete(key);
          throw error;
        });
      pending.set(key, promise);
    }
    return pending.get(key);
  }
  window.__loadAccessModule = load;

  function loadChartJs() {
    if (window.Chart) return Promise.resolve(window.Chart);
    if (chartPromise) return chartPromise;
    chartPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/chart.js';
      script.async = true;
      script.dataset.brasaChart = '1';
      script.onload = () => window.Chart ? resolve(window.Chart) : reject(new Error('Chart.js não inicializou.'));
      script.onerror = () => reject(new Error('Não foi possível carregar Chart.js.'));
      document.head.appendChild(script);
    }).catch(error => { chartPromise = null; throw error; });
    return chartPromise;
  }
  window.__loadChartJs = loadChartJs;

  let replayingChartTab = false;
  async function ensureChartForAdmin(event) {
    const button = event.target.closest('#tabSales, #tabMotoboys');
    if (!button || replayingChartTab || button.dataset.chartReady === '1') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    try {
      await loadChartJs();
      button.dataset.chartReady = '1';
      replayingChartTab = true;
      button.click();
    } catch (error) {
      console.error('Falha ao carregar os gráficos administrativos:', error);
      window.alert('Não foi possível carregar os gráficos. Verifique sua conexão e tente novamente.');
    } finally {
      replayingChartTab = false;
    }
  }

  const normalize = value => String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ').trim().toLowerCase();
  const digits = value => String(value || '').replace(/\D/g, '');
  const normalizePhone = value => {
    let phone = digits(value);
    if (phone.startsWith('55') && (phone.length === 12 || phone.length === 13)) phone = phone.slice(2);
    if (phone.startsWith('0') && (phone.length === 11 || phone.length === 12)) phone = phone.slice(1);
    return phone;
  };

  function totemLoginMatches(identifier, password) {
    return String(identifier || '').trim().toLowerCase().startsWith('totem') && password === 'totem123';
  }

  async function findStaffRole(identifier, password) {
    if (identifier.includes('@') || normalizePhone(identifier).length < 8 || !password) return null;
    const phone = normalizePhone(identifier);
    const name = normalize(password);
    let motoboys = Array.isArray(window.motoboys) ? window.motoboys : [];
    let garcons = Array.isArray(window.garcons) ? window.garcons : [];
    const matches = list => list.find(item => item.active !== false &&
      normalizePhone(item.phoneNormalized || item.phone) === phone &&
      normalize(item.loginNameNormalized || item.name) === name);
    if (matches(motoboys)) return 'motoboy';
    if (matches(garcons)) return 'garcom';
    if (window.db && window.collection && window.getDocs) {
      const [motoboySnapshot, garcomSnapshot] = await Promise.all([
        window.getDocs(window.collection(window.db, 'motoboys')),
        window.getDocs(window.collection(window.db, 'garcons'))
      ]);
      motoboys = motoboySnapshot.docs.map(item => ({ id: item.id, ...item.data() }));
      garcons = garcomSnapshot.docs.map(item => ({ id: item.id, ...item.data() }));
      window.motoboys = motoboys;
      window.garcons = garcons;
    }
    if (matches(motoboys)) return 'motoboy';
    return matches(garcons) ? 'garcom' : null;
  }

  let resolvingLogin = false;
  let replayingClick = false;
  async function routeLogin(event, buttonOverride) {
    if (replayingClick || resolvingLogin) return;
    const button = buttonOverride || event.currentTarget;
    const identifier = document.getElementById('loginUser')?.value.trim() || '';
    const password = document.getElementById('loginPass')?.value || '';
    if (!button || !identifier || !password) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    resolvingLogin = true;
    try {
      if (totemLoginMatches(identifier, password)) {
        await load('totem');
      } else {
        const role = await findStaffRole(identifier, password);
        if (role) await load(role);
      }
    } catch (error) {
      console.error('Falha ao carregar o módulo de acesso:', error);
      const feedback = document.getElementById('authError');
      if (feedback) feedback.textContent = 'Não foi possível carregar essa área. Verifique a conexão e tente novamente.';
      resolvingLogin = false;
      return;
    }
    resolvingLogin = false;
    replayingClick = true;
    try { button.click(); } finally { replayingClick = false; }
  }

  function bindLoginRouting() {
    const button = document.getElementById('loginSubmit');
    if (!button || button.dataset.profileRouter === '1') return;
    button.dataset.profileRouter = '1';
    button.addEventListener('click', event => routeLogin(event), true);
    document.getElementById('loginPass')?.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !replayingClick && !resolvingLogin) routeLogin(event, button);
    }, true);
  }

  async function openTotemAdmin(event) {
    const button = event.target.closest('#tabTotems');
    if (!button || button.dataset.profileRouter === '1') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    button.dataset.profileRouter = '1';
    try {
      await load('totem');
      document.querySelectorAll('.admin-panel').forEach(panel => panel.classList.add('hidden'));
      document.getElementById('totemsPanel')?.classList.remove('hidden');
      document.querySelectorAll('.admin-tabs button').forEach(item => item.classList.remove('active'));
      button.classList.add('active');
      window.TotemModule?.renderAdmin();
    } catch (error) {
      console.error('Falha ao carregar o painel de totens:', error);
      window.alert('Não foi possível abrir o painel de totens. Verifique a conexão e tente novamente.');
    }
  }

  async function openGarcomAdmin(event) {
    const button = event.target.closest('#tabGarcons');
    if (!button || button.dataset.profileRouter === '1') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    button.dataset.profileRouter = '1';
    try {
      await load('garcom');
      button.click();
    } catch (error) {
      console.error('Falha ao carregar a administração de garçons:', error);
      window.alert('Não foi possível abrir a administração de garçons. Verifique a conexão e tente novamente.');
    }
  }

  function restoreSavedSessions() {
    const sessions = [
      ['brasa_motoboy_session_v1', 'motoboy'],
      ['brasa_garcom_session_v1', 'garcom'],
      ['totem_session_v1', 'totem']
    ];
    for (const [key, role] of sessions) {
      try {
        if (localStorage.getItem(key)) load(role).catch(error => console.error(`Falha ao restaurar ${role}:`, error));
      } catch (_) {}
    }
  }

  function install() {
    bindLoginRouting();
    restoreSavedSessions();
    document.addEventListener('click', openTotemAdmin, true);
    document.addEventListener('click', openGarcomAdmin, true);
    document.addEventListener('click', ensureChartForAdmin, true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install, { once: true });
  else install();
})();
