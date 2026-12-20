// ============================================================================
// MÓDULO TOTEM DE AUTOATENDIMENTO — KIOSQUE PROFISSIONAL
// Integrado ao sistema de delivery (cardápio / Firebase / kanban de pedidos)
// ============================================================================
(function() {
  'use strict';

  // ====== CONSTANTES ======
  const TOTEM_STORAGE_KEY   = 'totem_machines_v1';
  const TOTEM_ORDERS_KEY    = 'totem_orders_v1';
  const TOTEM_SESSION_KEY   = 'totem_session_v1';
  const TOTEM_DEFAULT_PASS  = 'totem123';
  const TOTEM_USER_PREFIX   = 'totem';
  const IDLE_TIMEOUT_SEC    = 90;   // tempo de inatividade antes do aviso
  const IDLE_GRACE_SEC      = 15;   // tempo de tolerância após aviso
  const KIOSK_BROWSE_MODE   = 'browse'; // modo: navegação de categorias
  const KIOSK_CART_MODE     = 'cart';   // modo: carrinho / checkout

  // ====== ESTADO INTERNO ======
  let totemMachines = loadTotemMachines();
  let totemOrders   = loadTotemOrders();
  let kioskState    = null;  // { totem, cart, activeCat, screen, idleTimer, idleGraceTimer }

  // ====== PERSISTÊNCIA (localStorage) ======
  function loadTotemMachines() {
    try { return JSON.parse(localStorage.getItem(TOTEM_STORAGE_KEY)) || []; }
    catch(e) { return []; }
  }
  function saveTotemMachines() {
    localStorage.setItem(TOTEM_STORAGE_KEY, JSON.stringify(totemMachines));
  }
  function loadTotemOrders() {
    try { return JSON.parse(localStorage.getItem(TOTEM_ORDERS_KEY)) || []; }
    catch(e) { return []; }
  }
  function saveTotemOrders() {
    localStorage.setItem(TOTEM_ORDERS_KEY, JSON.stringify(totemOrders));
  }

  // ====== GERADOR DE CREDENCIAIS ======
  function nextTotemNumber() {
    let max = 0;
    totemMachines.forEach(t => {
      const n = parseInt(String(t.number || '0'), 10);
      if (n > max) max = n;
    });
    return max + 1;
  }

  function generateTotemCredentials(number) {
    return {
      username: TOTEM_USER_PREFIX + number,
      password: TOTEM_DEFAULT_PASS
    };
  }

  // ====== CRUD DE TOTENS ======
  function createTotem(name) {
    const num = nextTotemNumber();
    const creds = generateTotemCredentials(num);
    const totem = {
      id: 'totem_' + Date.now() + '_' + num,
      number: num,
      name: name || ('Totem ' + num),
      username: creds.username,
      password: creds.password,
      online: false,
      createdAt: new Date().toISOString(),
      lastActiveAt: null,
      totalOrders: 0
    };
    totemMachines.push(totem);
    saveTotemMachines();
    return totem;
  }

  function deleteTotem(id) {
    totemMachines = totemMachines.filter(t => t.id !== id);
    saveTotemMachines();
  }

  function toggleTotemOnline(id, online) {
    const t = totemMachines.find(m => m.id === id);
    if (t) { t.online = online; t.lastActiveAt = new Date().toISOString(); saveTotemMachines(); }
    return t;
  }

  function getTotemById(id) {
    return totemMachines.find(t => t.id === id);
  }

  // ====== AUTENTICAÇÃO DE TOTEM ======
  function isTotemLogin(identifier, pass) {
    const id = String(identifier || '').trim().toLowerCase();
    return id.startsWith(TOTEM_USER_PREFIX) && pass === TOTEM_DEFAULT_PASS;
  }

  function authenticate(identifier, pass) {
    const id = String(identifier || '').trim().toLowerCase();
    const totem = totemMachines.find(t => t.username.toLowerCase() === id);
    if (totem && totem.password === pass) {
      // marca online
      totem.online = true;
      totem.lastActiveAt = new Date().toISOString();
      saveTotemMachines();
      // salva sessão
      localStorage.setItem(TOTEM_SESSION_KEY, JSON.stringify({ totemId: totem.id, loginAt: new Date().toISOString() }));
      return totem;
    }
    return null;
  }

  function clearTotemSession() {
    localStorage.removeItem(TOTEM_SESSION_KEY);
  }

  function getTotemSession() {
    try { return JSON.parse(localStorage.getItem(TOTEM_SESSION_KEY)); }
    catch(e) { return null; }
  }

  // ====== ACESSO A DADOS DO CARDÁPIO ======
  function getCategories() {
    const d = window.DATA;
    if (d && Array.isArray(d.categories)) {
      return d.categories;
    }
    return [];
  }

  function getProducts(catId) {
    const d = window.DATA;
    if (d && Array.isArray(d.items)) {
      if (catId && catId !== 'all') {
        return d.items.filter(i => i.category === catId && !i.isPaused);
      }
      return d.items.filter(i => !i.isPaused);
    }
    return [];
  }

  function getProductById(id) {
    const d = window.DATA;
    if (d && Array.isArray(d.items)) {
      return d.items.find(i => String(i.id) === String(id));
    }
    return null;
  }

  function formatPrice(v) {
    if (typeof window.formatBRL === 'function') return window.formatBRL(v);
    if (typeof formatBRL === 'function') return formatBRL(v);
    return 'R$ ' + (Number(v) || 0).toFixed(2).replace('.', ',');
  }

  function getProductPrice(item) {
    if (typeof window.getItemSalePrice === 'function') return window.getItemSalePrice(item);
    return Number(item.price) || 0;
  }

  function getRestaurantName() {
    const d = window.DATA;
    if (d && d.restaurant) return d.restaurant.name || 'Restaurante';
    return 'Restaurante';
  }

  // ====== CSS DO KIOSK ======
  const KIOSK_CSS = `
    #totemKioskOverlay {
      position: fixed; inset: 0; z-index: 99999;
      background: #14110e; color: #fff;
      font-family: 'Manrope', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      display: flex; flex-direction: column;
      overflow: hidden; user-select: none;
    }

    /* ====== HEADER ====== */
    .totem-header {
      display: flex; align-items: center; justify-content: space-between;
      padding: 12px 24px; background: linear-gradient(135deg, #1f1c19, #262220);
      border-bottom: 1px solid rgba(255,90,31,0.2);
      flex-shrink: 0;
    }
    .totem-header-brand { display: flex; align-items: center; gap: 12px; }
    .totem-brand-icon {
      width: 38px; height: 38px; border-radius: 10px;
      background: linear-gradient(135deg, #ff5a1f, #ff8f61);
      display: flex; align-items: center; justify-content: center;
      font-size: 20px; flex-shrink: 0; overflow: hidden;
    }
    .totem-brand-icon img { width: 100%; height: 100%; object-fit: cover; }
    .totem-header-brand h2 { font-size: 20px; font-weight: 800; color: #fff; margin: 0; letter-spacing: -0.02em; line-height: 1.2; }
    .totem-header-brand span { font-size: 11px; color: #958b80; font-weight: 500; }
    .totem-header-right { display: flex; align-items: center; gap: 14px; }
    .totem-clock { font-size: 17px; color: #c9bdb0; font-weight: 600; font-variant-numeric: tabular-nums; }
    .totem-logout-btn {
      background: rgba(255,90,31,0.1); color: #ff9b72; border: 1px solid rgba(255,90,31,0.35);
      border-radius: 10px; padding: 8px 16px; font-size: 14px; cursor: pointer; font-weight: 600;
      transition: all 0.15s;
    }
    .totem-logout-btn:hover { background: rgba(255,90,31,0.18); }

    /* ====== CATEGORY TABS (horizontal, McDonald's style) ====== */
    .totem-cat-bar {
      display: flex; gap: 4px; padding: 8px 20px; background: #1a1714;
      border-bottom: 1px solid rgba(46,42,37,0.6);
      overflow-x: auto; overflow-y: hidden; flex-shrink: 0;
      scrollbar-width: thin; scrollbar-color: #3a342e transparent;
    }
    .totem-cat-bar::-webkit-scrollbar { height: 4px; }
    .totem-cat-bar::-webkit-scrollbar-thumb { background: #3a342e; border-radius: 4px; }
    .totem-cat-tab {
      display: flex; align-items: center; gap: 8px;
      padding: 12px 20px; background: transparent; color: #a1958a;
      border: none; border-bottom: 3px solid transparent;
      font-size: 15px; font-weight: 700; cursor: pointer;
      transition: all 0.15s; white-space: nowrap; border-radius: 0;
    }
    .totem-cat-tab:hover { color: #e8ddd0; }
    .totem-cat-tab.active {
      color: #ff8f61; border-bottom-color: #ff5a1f;
    }
    .totem-cat-tab .totem-cat-icon { font-size: 20px; }

    /* ====== PRODUCT GRID (McDonald's style: big images, 2-3 cols) ====== */
    .totem-main {
      flex: 1; overflow-y: auto; padding: 20px;
      padding-bottom: 90px;
    }
    .totem-main::-webkit-scrollbar { width: 6px; }
    .totem-main::-webkit-scrollbar-thumb { background: #3a342e; border-radius: 6px; }
    .totem-main h3 {
      font-size: 24px; color: #fff; margin: 0 0 16px; font-weight: 800;
      letter-spacing: -0.02em;
    }
    .totem-products-grid {
      display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
      gap: 16px;
    }
    .totem-product-card {
      background: linear-gradient(145deg, #221e1a, #1c1916);
      border: 1px solid rgba(58,52,46,0.5); border-radius: 16px;
      cursor: pointer; transition: all 0.2s ease;
      display: flex; flex-direction: column; overflow: hidden;
      box-shadow: 0 4px 12px rgba(0,0,0,0.25);
    }
    .totem-product-card:hover {
      border-color: rgba(255,90,31,0.45); transform: translateY(-3px);
      box-shadow: 0 8px 28px rgba(0,0,0,0.35);
    }
    .totem-product-card .totem-card-img-wrap {
      width: 100%; aspect-ratio: 4 / 3; overflow: hidden; background: #1a1714;
      position: relative;
    }
    .totem-product-card .totem-card-img-wrap img {
      width: 100%; height: 100%; object-fit: cover;
      transition: transform 0.3s ease;
    }
    .totem-product-card:hover .totem-card-img-wrap img { transform: scale(1.05); }
    .totem-product-card .totem-card-placeholder {
      width: 100%; height: 100%; display: flex; align-items: center; justify-content: center;
      font-size: 48px; background: linear-gradient(135deg, #28231e, #1e1b18);
    }
    .totem-product-card .totem-card-body { padding: 14px 16px 16px; display: flex; flex-direction: column; gap: 6px; flex: 1; }
    .totem-product-card h4 { font-size: 17px; color: #f4ece2; margin: 0; font-weight: 700; line-height: 1.3; }
    .totem-product-card p { font-size: 13px; color: #968b80; margin: 0; line-height: 1.4; flex: 1;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    }
    .totem-product-card .totem-price-row {
      display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 4px;
    }
    .totem-product-card .totem-price {
      font-size: 20px; color: #ff9b72; font-weight: 800;
    }
    .totem-product-card .totem-price del { color: #6b6258; font-size: 14px; margin-left: 4px; font-weight: 600; }
    .totem-product-card .totem-add-btn {
      background: linear-gradient(135deg, #ff5a1f, #ff7340); color: #fff; border: none; border-radius: 10px;
      padding: 10px 18px; font-size: 15px; font-weight: 700; cursor: pointer;
      transition: all 0.15s; white-space: nowrap;
      box-shadow: 0 2px 8px rgba(255,90,31,0.25);
      display: flex; align-items: center; gap: 6px;
    }
    .totem-product-card .totem-add-btn:hover { box-shadow: 0 4px 16px rgba(255,90,31,0.4); }
    .totem-product-card .totem-add-btn:active { transform: scale(0.95); }
    .totem-product-card .totem-add-btn:disabled { background: #3a342e; cursor: not-allowed; box-shadow: none; }

    .totem-empty {
      text-align: center; padding: 80px 20px; color: #786f66; font-size: 17px;
      grid-column: 1 / -1;
    }
    .totem-empty .totem-empty-icon { font-size: 56px; margin-bottom: 16px; opacity: 0.4; }

    /* ====== CART BAR (fixed bottom, McDonald's style) ====== */
    .totem-cart-bar {
      position: absolute; bottom: 0; left: 0; right: 0;
      background: linear-gradient(135deg, #ff5a1f, #ff7340);
      padding: 14px 24px; display: flex; align-items: center; justify-content: space-between;
      gap: 16px; z-index: 10;
      box-shadow: 0 -4px 20px rgba(0,0,0,0.3);
      transition: transform 0.3s ease, opacity 0.3s ease;
    }
    .totem-cart-bar.totem-cart-empty { opacity: 0.7; }
    .totem-cart-bar-info { display: flex; align-items: center; gap: 16px; }
    .totem-cart-bar-count {
      background: rgba(0,0,0,0.25); color: #fff; border-radius: 50%;
      width: 40px; height: 40px; display: flex; align-items: center; justify-content: center;
      font-size: 18px; font-weight: 800;
    }
    .totem-cart-bar-label { color: #fff; font-size: 16px; font-weight: 700; }
    .totem-cart-bar-total { color: #fff; font-size: 22px; font-weight: 800; }
    .totem-cart-bar-btn {
      background: #fff; color: #ff5a1f; border: none; border-radius: 12px;
      padding: 14px 32px; font-size: 18px; font-weight: 800; cursor: pointer;
      transition: all 0.15s; display: flex; align-items: center; gap: 8px;
    }
    .totem-cart-bar-btn:hover { transform: scale(1.03); box-shadow: 0 4px 16px rgba(0,0,0,0.2); }
    .totem-cart-bar-btn:active { transform: scale(0.97); }
    .totem-cart-bar-btn:disabled { background: rgba(255,255,255,0.5); cursor: not-allowed; }

    /* ====== CART PANEL (slide-out from right) ====== */
    .totem-cart-overlay {
      position: absolute; inset: 0; background: rgba(0,0,0,0.5); z-index: 20;
      opacity: 0; pointer-events: none; transition: opacity 0.25s ease;
    }
    .totem-cart-overlay.open { opacity: 1; pointer-events: auto; }
    .totem-cart-panel {
      position: absolute; top: 0; right: 0; bottom: 0; width: 380px;
      background: linear-gradient(180deg, #1e1b18, #1a1714);
      border-left: 1px solid rgba(46,42,37,0.6);
      display: flex; flex-direction: column; z-index: 21;
      transform: translateX(100%); transition: transform 0.3s ease;
      box-shadow: -8px 0 32px rgba(0,0,0,0.4);
    }
    .totem-cart-panel.open { transform: translateX(0); }
    .totem-cart-header {
      padding: 18px 22px; border-bottom: 1px solid rgba(46,42,37,0.6);
      display: flex; align-items: center; justify-content: space-between;
      flex-shrink: 0;
    }
    .totem-cart-header h3 { font-size: 22px; color: #ff8f61; margin: 0; font-weight: 800; }
    .totem-cart-close {
      background: transparent; border: none; color: #958b80; font-size: 24px; cursor: pointer;
      padding: 4px 8px; transition: color 0.15s;
    }
    .totem-cart-close:hover { color: #fff; }
    .totem-cart-items { flex: 1; overflow-y: auto; padding: 12px 18px; }
    .totem-cart-items::-webkit-scrollbar { width: 4px; }
    .totem-cart-items::-webkit-scrollbar-thumb { background: #3a342e; border-radius: 4px; }
    .totem-cart-item {
      display: flex; gap: 10px; padding: 14px 0; border-bottom: 1px solid rgba(46,42,37,0.4);
    }
    .totem-cart-item-info { flex: 1; }
    .totem-cart-item-info h5 { font-size: 15px; color: #f4ece2; margin: 0 0 3px; font-weight: 700; }
    .totem-cart-item-info .totem-item-price { font-size: 15px; color: #ff9b72; font-weight: 700; }
    .totem-cart-item-info .totem-item-addons { font-size: 11px; color: #786f66; margin-top: 2px; }
    .totem-cart-qty { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
    .totem-qty-btn {
      width: 34px; height: 34px; border-radius: 10px; border: 1px solid rgba(255,90,31,0.35);
      background: rgba(255,90,31,0.08); color: #ff8f61; font-size: 18px; cursor: pointer; font-weight: 700;
      display: flex; align-items: center; justify-content: center; transition: all 0.15s;
    }
    .totem-qty-btn:hover { background: rgba(255,90,31,0.15); }
    .totem-qty-btn:disabled { opacity: 0.35; cursor: not-allowed; }
    .totem-qty-btn:disabled:hover { background: rgba(255,90,31,0.08); }
    .totem-qty-num { font-size: 16px; color: #fff; font-weight: 700; min-width: 24px; text-align: center; }
    .totem-cart-remove {
      background: transparent; border: none; color: #c97878; font-size: 18px; cursor: pointer;
      padding: 4px 8px; transition: color 0.15s; align-self: flex-start;
    }
    .totem-cart-remove:hover { color: #ff6b6b; }
    .totem-cart-empty-msg { text-align: center; padding: 60px 20px; color: #786f66; font-size: 16px; }
    .totem-cart-empty-msg .totem-cart-empty-icon { font-size: 48px; margin-bottom: 12px; opacity: 0.4; }
    .totem-cart-footer { padding: 18px 22px; border-top: 1px solid rgba(46,42,37,0.6); flex-shrink: 0; }
    .totem-cart-total-row {
      display: flex; justify-content: space-between; align-items: center;
      font-size: 22px; font-weight: 800; color: #fff; margin-bottom: 14px;
    }
    .totem-cart-total-row .totem-cart-total-label { color: #c9bdb0; font-weight: 600; font-size: 18px; }
    .totem-checkout-btn {
      width: 100%; padding: 16px; background: linear-gradient(135deg, #ff5a1f, #ff7340); color: #fff; border: none;
      border-radius: 14px; font-size: 19px; font-weight: 800; cursor: pointer;
      transition: all 0.2s; box-shadow: 0 4px 16px rgba(255,90,31,0.3);
    }
    .totem-checkout-btn:hover { box-shadow: 0 6px 24px rgba(255,90,31,0.45); transform: translateY(-1px); }
    .totem-checkout-btn:active { transform: scale(0.98); }
    .totem-checkout-btn:disabled { background: #3a342e; cursor: not-allowed; box-shadow: none; }
    .totem-clear-cart-btn {
      width: 100%; padding: 11px; background: transparent; color: #c97878;
      border: 1px solid rgba(74,48,48,0.5); border-radius: 10px; font-size: 14px;
      cursor: pointer; margin-top: 10px; transition: all 0.15s;
    }
    .totem-clear-cart-btn:hover { background: rgba(201,120,120,0.08); }

    /* ====== LOADING SCREEN ====== */
    .totem-loading-screen {
      flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center;
      gap: 20px;
    }
    .totem-loading-spinner {
      width: 56px; height: 56px; border: 4px solid #2e2a25;
      border-top-color: #ff5a1f; border-radius: 50%;
      animation: totem-spin 0.8s linear infinite;
    }
    @keyframes totem-spin { to { transform: rotate(360deg); } }
    .totem-loading-screen p { font-size: 18px; color: #958b80; font-weight: 600; }

    /* ====== CHECKOUT SCREEN ====== */
    .totem-checkout-screen {
      flex: 1; overflow-y: auto; padding: 24px; max-width: 640px; margin: 0 auto; width: 100%;
      padding-bottom: 40px;
    }
    .totem-checkout-screen::-webkit-scrollbar { width: 6px; }
    .totem-checkout-screen::-webkit-scrollbar-thumb { background: #3a342e; border-radius: 6px; }
    .totem-checkout-screen h3 { font-size: 28px; color: #fff; margin: 0 0 24px; font-weight: 800; letter-spacing: -0.02em; }
    .totem-checkout-section { margin-bottom: 24px; }
    .totem-checkout-section label { display: block; font-size: 16px; color: #c9bdb0; margin-bottom: 10px; font-weight: 600; }
    .totem-checkout-input {
      width: 100%; padding: 16px; background: #221e1a; border: 2px solid #3a342e;
      border-radius: 12px; color: #fff; font-size: 18px; box-sizing: border-box; transition: border-color 0.15s;
    }
    .totem-checkout-input:focus { border-color: #ff5a1f; outline: none; box-shadow: 0 0 0 3px rgba(255,90,31,0.1); }
    .totem-pay-methods { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    .totem-pay-option {
      padding: 24px; background: linear-gradient(145deg, #221e1a, #1c1916); border: 2px solid #3a342e; border-radius: 14px;
      text-align: center; cursor: pointer; transition: all 0.2s;
    }
    .totem-pay-option:hover { border-color: rgba(255,90,31,0.45); transform: translateY(-2px); }
    .totem-pay-option.selected {
      border-color: #ff5a1f; background: rgba(255,90,31,0.1);
      box-shadow: 0 4px 16px rgba(255,90,31,0.15);
    }
    .totem-pay-option .totem-pay-icon { font-size: 36px; margin-bottom: 10px; }
    .totem-pay-option .totem-pay-label { font-size: 16px; color: #f4ece2; font-weight: 600; }
    .totem-checkout-summary {
      background: linear-gradient(145deg, #221e1a, #1c1916); border-radius: 14px; padding: 18px; margin-bottom: 20px;
      border: 1px solid rgba(58,52,46,0.4);
    }
    .totem-checkout-summary-row {
      display: flex; justify-content: space-between; padding: 7px 0; font-size: 15px; color: #c9bdb0;
    }
    .totem-checkout-summary-row.total {
      border-top: 1px solid #3a342e; margin-top: 10px; padding-top: 14px;
      font-size: 24px; font-weight: 800; color: #fff;
    }
    .totem-back-btn {
      background: transparent; color: #c9bdb0; border: 1px solid #3a342e; border-radius: 10px;
      padding: 11px 22px; font-size: 16px; cursor: pointer; margin-bottom: 16px; transition: all 0.15s;
    }
    .totem-back-btn:hover { background: rgba(255,255,255,0.04); }
    .totem-confirm-btn {
      width: 100%; padding: 20px; background: linear-gradient(135deg, #28a745, #2eb84f); color: #fff; border: none;
      border-radius: 14px; font-size: 22px; font-weight: 800; cursor: pointer;
      transition: all 0.2s; box-shadow: 0 4px 16px rgba(40,167,69,0.3);
    }
    .totem-confirm-btn:hover { box-shadow: 0 6px 24px rgba(40,167,69,0.4); transform: translateY(-1px); }
    .totem-confirm-btn:active { transform: scale(0.98); }
    .totem-confirm-btn:disabled { background: #3a342e; cursor: not-allowed; box-shadow: none; }

    /* ====== SUCCESS SCREEN ====== */
    .totem-success-screen {
      flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center;
      padding: 40px; text-align: center;
    }
    .totem-success-icon {
      font-size: 80px; margin-bottom: 20px;
      animation: totem-success-bounce 0.5s ease;
    }
    @keyframes totem-success-bounce {
      0% { transform: scale(0); opacity: 0; }
      60% { transform: scale(1.15); }
      100% { transform: scale(1); opacity: 1; }
    }
    .totem-success-screen h2 { font-size: 34px; color: #4CAF50; margin: 0 0 12px; font-weight: 800; letter-spacing: -0.02em; }
    .totem-success-screen p { font-size: 20px; color: #c9bdb0; margin: 0 0 8px; }
    .totem-success-order {
      font-size: 32px; color: #ff8f61; font-weight: 800; margin: 20px 0;
      padding: 12px 32px; background: rgba(255,90,31,0.1); border-radius: 14px;
      border: 1px solid rgba(255,90,31,0.2);
    }
    .totem-success-btn {
      margin-top: 28px; padding: 20px 52px; background: linear-gradient(135deg, #ff5a1f, #ff7340); color: #fff; border: none;
      border-radius: 14px; font-size: 22px; font-weight: 800; cursor: pointer;
      transition: all 0.2s; box-shadow: 0 4px 16px rgba(255,90,31,0.3);
    }
    .totem-success-btn:hover { box-shadow: 0 6px 24px rgba(255,90,31,0.45); }
    .totem-success-eta { font-size: 18px; color: #958b80; margin-top: 10px; }

    /* ====== ADDON MODAL ====== */
    .totem-addon-modal-bg {
      position: fixed; inset: 0; background: rgba(0,0,0,0.75); z-index: 100000;
      display: flex; align-items: center; justify-content: center; padding: 20px;
      animation: totem-fade-in 0.2s ease;
    }
    @keyframes totem-fade-in { from { opacity: 0; } to { opacity: 1; } }
    .totem-addon-modal {
      background: linear-gradient(145deg, #1e1b18, #1a1714); border-radius: 18px; padding: 28px; max-width: 560px; width: min(560px, 100%);
      max-height: 85vh; overflow-y: auto; border: 1px solid rgba(255,90,31,0.25);
      box-shadow: 0 24px 60px rgba(0,0,0,0.5);
      animation: totem-slide-up 0.25s ease;
      box-sizing: border-box;
    }
    @keyframes totem-slide-up { from { transform: translateY(20px); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
    .totem-addon-modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 8px; }
    .totem-addon-modal h3 { font-size: 24px; color: #fff; margin: 0 0 8px; font-weight: 800; letter-spacing: -0.01em; line-height: 1.2; }
    .totem-addon-modal p { font-size: 14px; color: #958b80; margin: 0 0 20px; line-height: 1.45; }
    .totem-addon-close { flex: none; width: 38px; height: 38px; margin: -5px -5px 0 0; border: 1px solid rgba(246,232,214,.16); border-radius: 50%; background: rgba(255,255,255,.04); color: #c9bdb0; font-size: 23px; line-height: 1; cursor: pointer; }
    .totem-addon-close:hover { border-color: rgba(255,90,31,.5); background: rgba(255,90,31,.12); color: #fff; }
    .totem-addon-group { margin-bottom: 20px; padding: 14px; border: 1px solid rgba(246,232,214,.1); border-radius: 14px; background: rgba(10,9,8,.18); }
    .totem-addon-group h4 { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; font-size: 16px; color: #ff8f61; margin: 0 0 12px; font-weight: 700; line-height: 1.35; }
    .totem-addon-option {
      display: flex; align-items: center; justify-content: space-between; gap: 14px;
      min-height: 66px; padding: 12px 14px; background: #221e1a; border: 1px solid #3a342e; border-radius: 11px;
      margin-bottom: 8px; cursor: pointer; transition: border-color .15s ease, background .15s ease, box-shadow .15s ease, transform .15s ease;
      box-sizing: border-box;
    }
    .totem-addon-option:last-child { margin-bottom: 0; }
    .totem-addon-option:hover { border-color: rgba(255,90,31,0.45); background: #251f1b; }
    .totem-addon-option.is-selected { border-color: #ff6a35; background: linear-gradient(90deg, rgba(255,90,31,.16), rgba(255,90,31,.05)); box-shadow: 0 0 0 2px rgba(255,90,31,.12), inset 3px 0 0 #ff6a35; }
    .totem-addon-option:active { transform: scale(.99); }
    .totem-addon-option .totem-addon-copy { min-width: 0; flex: 1; }
    .totem-addon-option .totem-addon-name { overflow: hidden; color: #f4ece2; font-size: 15px; font-weight: 700; line-height: 1.25; text-overflow: ellipsis; }
    .totem-addon-option .totem-addon-price { margin-top: 4px; color: #ffb08b; font-size: 13px; font-weight: 700; }
    .totem-addon-option .totem-addon-check { display: none; flex: none; color: #ff8f61; font-size: 14px; font-weight: 900; }
    .totem-addon-option.is-selected .totem-addon-check { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 50%; background: #ff6a35; color: #fff; }
    .totem-addon-qty { display: flex; align-items: center; gap: 7px; flex: none; }
    .totem-addon-qty .totem-addon-qty-btn { width: 38px; height: 38px; padding: 0; border: 1px solid rgba(255,90,31,.4); border-radius: 10px; background: rgba(255,90,31,.1); color: #ffb08b; font-size: 21px; line-height: 1; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; font-weight: 800; }
    .totem-addon-qty .totem-addon-qty-btn:hover { background: rgba(255,90,31,.22); border-color: #ff8f61; }
    .totem-addon-qty .totem-addon-qty-btn:active { transform: scale(.92); }
    .totem-addon-qty .totem-addon-qty-btn:disabled { opacity: .3; cursor: not-allowed; }
    .totem-addon-qty .totem-addon-qty-btn:disabled:hover { background: rgba(255,90,31,.1); border-color: rgba(255,90,31,.4); }
    .totem-addon-qty .totem-addon-qty-num { display: inline-flex; align-items: center; justify-content: center; min-width: 24px; color: #fff; font-size: 17px; font-weight: 800; font-variant-numeric: tabular-nums; }
    .totem-addon-actions { display: flex; gap: 12px; margin-top: 24px; position: sticky; bottom: -28px; padding-top: 14px; background: linear-gradient(180deg, rgba(26,23,20,0), #1a1714 30%); }
    .totem-addon-actions button { min-height: 52px; }
    .totem-addon-summary { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 18px; padding: 12px 14px; border: 1px solid rgba(246,232,214,.1); border-radius: 10px; background: rgba(8,8,7,.25); color: #bfb2a6; font-size: 13px; }
    .totem-addon-summary strong { color: #fff; font-size: 18px; }
    .totem-addon-cancel {
      flex: 1; padding: 16px; background: transparent; color: #e2b1a0; border: 1px solid rgba(226,177,160,.35);
      border-radius: 12px; font-size: 16px; cursor: pointer; transition: all 0.15s; font-weight: 700;
    }
    .totem-addon-cancel:hover { background: rgba(226,177,160,.08); border-color: rgba(226,177,160,.6); }
    .totem-addon-confirm {
      flex: 1; padding: 16px; background: linear-gradient(135deg, #ff5a1f, #ff7340); color: #fff; border: none;
      border-radius: 12px; font-size: 16px; font-weight: 800; cursor: pointer;
      transition: all 0.15s; box-shadow: 0 2px 12px rgba(255,90,31,0.25);
    }
    .totem-addon-confirm:hover { box-shadow: 0 4px 20px rgba(255,90,31,0.4); }
    .totem-addon-confirm:disabled { background: #3a342e; color: #786f66; cursor: not-allowed; box-shadow: none; }
    .totem-addon-confirm:disabled:hover { box-shadow: none; }

    /* ====== IDLE WARNING ====== */
    .totem-idle-warning {
      position: fixed; inset: 0; background: rgba(0,0,0,0.88); z-index: 100001;
      display: flex; align-items: center; justify-content: center; flex-direction: column;
      color: #fff; text-align: center; animation: totem-fade-in 0.2s ease;
    }
    .totem-idle-warning h2 { font-size: 30px; margin: 0 0 12px; font-weight: 800; }
    .totem-idle-warning p { font-size: 18px; color: #c9bdb0; margin: 0 0 28px; }
    .totem-idle-continue {
      padding: 18px 44px; background: linear-gradient(135deg, #ff5a1f, #ff7340); color: #fff; border: none;
      border-radius: 14px; font-size: 20px; font-weight: 800; cursor: pointer;
      box-shadow: 0 4px 16px rgba(255,90,31,0.3);
    }

    /* ====== WELCOME SCREEN ====== */
    .totem-welcome-screen {
      flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center;
      padding: 40px; text-align: center; position: relative;
      background: radial-gradient(ellipse at center, #1e1b18 0%, #14110e 70%);
    }
    .totem-welcome-screen::before {
      content: ''; position: absolute; inset: 0;
      background: radial-gradient(circle at 50% 30%, rgba(255,90,31,0.08) 0%, transparent 60%);
      pointer-events: none;
    }
    .totem-welcome-logo {
      width: 90px; height: 90px; border-radius: 24px;
      background: linear-gradient(135deg, #ff5a1f, #ff8f61);
      display: flex; align-items: center; justify-content: center;
      font-size: 44px; margin-bottom: 28px; overflow: hidden;
      box-shadow: 0 8px 32px rgba(255,90,31,0.3);
      animation: totem-logo-pulse 3s ease-in-out infinite;
    }
    .totem-welcome-logo img { width: 100%; height: 100%; object-fit: cover; }
    @keyframes totem-logo-pulse {
      0%, 100% { transform: scale(1); box-shadow: 0 8px 32px rgba(255,90,31,0.3); }
      50% { transform: scale(1.04); box-shadow: 0 12px 40px rgba(255,90,31,0.4); }
    }
    .totem-welcome-screen h2 {
      font-size: 38px; color: #fff; margin: 0 0 8px; font-weight: 800;
      letter-spacing: -0.02em; position: relative;
    }
    .totem-welcome-tagline {
      font-size: 14px; color: #ff8f61; margin: 0 0 32px; font-weight: 700;
      text-transform: uppercase; letter-spacing: 0.1em; position: relative;
    }
    .totem-welcome-subtitle {
      font-size: 22px; color: #c9bdb0; margin: 0 0 40px; font-weight: 500; position: relative;
    }
    .totem-welcome-btn {
      padding: 24px 64px; background: linear-gradient(135deg, #ff5a1f, #ff7340); color: #fff; border: none;
      border-radius: 18px; font-size: 26px; font-weight: 800; cursor: pointer;
      transition: all 0.2s; box-shadow: 0 6px 24px rgba(255,90,31,0.35);
      position: relative; display: flex; align-items: center; gap: 12px;
    }
    .totem-welcome-btn:hover { box-shadow: 0 10px 40px rgba(255,90,31,0.5); transform: translateY(-2px); }
    .totem-welcome-btn:active { transform: scale(0.96); }
    .totem-welcome-footer {
      position: absolute; bottom: 24px; left: 0; right: 0;
      font-size: 13px; color: #584e44; text-align: center;
    }
    /* ====== ADMIN PANEL CSS — visual profissional ====== */
    .totem-admin-section { margin-bottom: 24px; padding: 18px; border: 1px solid rgba(246,232,214,.1); border-radius: 14px; background: linear-gradient(145deg,rgba(40,35,31,.9),rgba(22,20,18,.96)); }
    .totem-admin-section p { color: #a99d91 !important; line-height: 1.5; }
    .totem-admin-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(315px, 1fr)); gap: 14px; margin-top: 16px; }
    .totem-admin-card { position: relative; overflow: hidden; background: linear-gradient(145deg,#28231f,#181613); border: 1px solid rgba(246,232,214,.13); border-radius: 14px; padding: 0; display: flex; flex-direction: column; gap: 0; box-shadow: 0 12px 28px rgba(0,0,0,.18); transition: transform .16s ease,border-color .16s ease,box-shadow .16s ease; }
    .totem-admin-card:hover { transform: translateY(-2px); border-color: rgba(255,135,83,.45); box-shadow: 0 16px 32px rgba(0,0,0,.25); }
    .totem-admin-card.online { border-color: rgba(112,183,139,.3); }
    .totem-admin-card-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 16px 16px 13px; border-bottom: 1px solid rgba(246,232,214,.1); background: linear-gradient(90deg,rgba(255,90,31,.1),transparent); }
    .totem-admin-card-title { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .totem-admin-device-icon { display: grid; width: 36px; height: 36px; place-items: center; flex: none; border: 1px solid rgba(255,135,83,.38); border-radius: 10px; background: rgba(255,90,31,.14); color: #ffae88; font-size: 17px; }
    .totem-admin-card-header h5 { margin: 3px 0 0; overflow: hidden; color: #fff1e7 !important; font-size: 18px; font-weight: 800; text-overflow: ellipsis; white-space: nowrap; }
    .totem-admin-card-header small { color: #95897e; font-size: 10px; }
    .totem-admin-eyebrow { display: block; color: #ff9b72; font: 700 8px "IBM Plex Mono",monospace; letter-spacing: .1em; text-transform: uppercase; }
    .totem-admin-card-status { display: inline-flex; align-items: center; gap: 6px; flex: none; padding: 5px 8px; border: 1px solid rgba(246,232,214,.16); border-radius: 999px; color: #bfb2a6; font: 700 9px "IBM Plex Mono",monospace; text-transform: uppercase; }
    .totem-admin-card.online .totem-admin-card-status { border-color: rgba(112,183,139,.38); color: #a9ddb8; }
    .totem-admin-status-dot { width: 7px; height: 7px; border-radius: 50%; background: #746b63; box-shadow: 0 0 0 3px rgba(255,255,255,.04); }
    .totem-admin-status-dot.online { background: #72c78b; box-shadow: 0 0 0 3px rgba(114,199,139,.13); }
    .totem-admin-card-body { padding: 14px 16px 0; }
    .totem-admin-credential-card { padding: 12px; border: 1px solid rgba(246,232,214,.1); border-radius: 9px; background: rgba(8,8,7,.28); }
    .totem-admin-credential-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
    .totem-admin-credential-head span { color: #ffad88; font: 700 9px "IBM Plex Mono",monospace; letter-spacing: .06em; text-transform: uppercase; }
    .totem-admin-copy-btn { min-height: 25px; border: 1px solid rgba(255,135,83,.32); border-radius: 5px; padding: 0 8px; background: rgba(255,90,31,.1); color: #ffb08b; font: 700 8px "IBM Plex Mono",monospace; cursor: pointer; }
    .totem-admin-credential-row { display: grid; grid-template-columns: 58px minmax(0,1fr); gap: 5px 8px; align-items: center; font-size: 11px; }
    .totem-admin-credential-row span { color: #8f8378; font: 8px "IBM Plex Mono",monospace; text-transform: uppercase; }
    .totem-admin-credential-row b { overflow: hidden; color: #f1e7dd; font-family: "IBM Plex Mono",monospace; text-overflow: ellipsis; white-space: nowrap; }
    .totem-admin-stats { display: grid; grid-template-columns: repeat(2,1fr); gap: 7px; margin-top: 10px; }
    .totem-admin-stat { padding: 9px; border: 1px solid rgba(246,232,214,.08); border-radius: 7px; background: rgba(255,255,255,.025); }
    .totem-admin-stat span { display: block; color: #8f8378; font: 8px "IBM Plex Mono",monospace; text-transform: uppercase; }
    .totem-admin-stat strong { display: block; margin-top: 5px; color: #f3e8dd; font-size: 15px; }
    .totem-admin-last-active { margin: 10px 0 0; color: #92867b; font-size: 10px; }
    .totem-admin-card-actions { display: flex; gap: 7px; flex-wrap: wrap; padding: 14px 16px 16px; }
    .totem-admin-btn { min-height: 32px; border: 1px solid rgba(246,232,214,.13); border-radius: 6px; padding: 0 10px; background: #26221e; color: #e5d8cc; font: 700 9px "IBM Plex Mono",monospace; cursor: pointer; }
    .totem-admin-btn.online-btn { border-color: rgba(112,183,139,.38); background: rgba(112,183,139,.12); color: #a9ddb8; }
    .totem-admin-btn.offline-btn { border-color: rgba(231,172,119,.38); background: rgba(151,103,62,.15); color: #f0c18b; }
    .totem-admin-btn.history-btn { border-color: rgba(156,116,220,.4); background: rgba(126,87,177,.15); color: #d0b9ff; }
    .totem-admin-btn.delete-btn { border-color: rgba(209,131,131,.36); background: rgba(209,131,131,.1); color: #e4a5a5; }
    .totem-admin-add-btn { min-height: 42px; border: 0; border-radius: 7px; padding: 0 16px; background: linear-gradient(135deg,#ff6a35,#de471b); color: #fff6f0; font: 800 10px "IBM Plex Mono",monospace; letter-spacing: .04em; text-transform: uppercase; cursor: pointer; box-shadow: 0 7px 16px rgba(255,90,31,.2); }
    .totem-admin-history-modal { position: fixed; inset: 0; background: rgba(0,0,0,.72); z-index: 100000; display: flex; align-items: center; justify-content: center; padding: 20px; }
    .totem-admin-history-box { width: 100%; max-width: 600px; max-height: 80vh; overflow-y: auto; border: 1px solid rgba(255,135,83,.3); border-radius: 14px; padding: 24px; background: linear-gradient(145deg,#28231f,#181613); color: #eee5da; box-shadow: 0 20px 50px rgba(0,0,0,.35); }
    .totem-admin-history-box h4 { margin: 0 0 16px; color: #fff1e7; font-size: 20px; }
    .totem-admin-history-item { padding: 12px 0; border-bottom: 1px solid rgba(246,232,214,.1); color: #bcaea1; font-size: 12px; line-height: 1.55; }
    .totem-admin-history-item b { color: #f1e7dd; }
    .totem-admin-history-close { margin-top: 16px; min-height: 34px; border: 1px solid rgba(246,232,214,.15); border-radius: 6px; padding: 0 14px; background: #2b2723; color: #eee5da; cursor: pointer; font: 700 10px "IBM Plex Mono",monospace; }

    /* ====== RESPONSIVE: Mobile ====== */
    @media (max-width: 700px) {
      .totem-header { padding: 10px 16px; }
      .totem-header-brand h2 { font-size: 17px; }
      .totem-brand-icon { width: 34px; height: 34px; font-size: 18px; }
      .totem-clock { display: none; }
      .totem-cat-bar { padding: 6px 12px; gap: 2px; }
      .totem-cat-tab { padding: 10px 14px; font-size: 14px; }
      .totem-cat-tab .totem-cat-icon { font-size: 18px; }
      .totem-main { padding: 14px; padding-bottom: 80px; }
      .totem-main h3 { font-size: 20px; margin-bottom: 12px; }
      .totem-products-grid { grid-template-columns: repeat(2, 1fr); gap: 12px; }
      .totem-product-card .totem-card-body { padding: 10px 12px 12px; }
      .totem-product-card h4 { font-size: 15px; }
      .totem-product-card p { font-size: 12px; }
      .totem-product-card .totem-price { font-size: 17px; }
      .totem-product-card .totem-add-btn { padding: 8px 14px; font-size: 14px; }
      .totem-cart-bar { padding: 12px 16px; }
      .totem-cart-bar-total { font-size: 19px; }
      .totem-cart-bar-btn { padding: 12px 24px; font-size: 16px; }
      .totem-cart-panel { width: 100%; }
      .totem-welcome-screen h2 { font-size: 28px; }
      .totem-welcome-logo { width: 72px; height: 72px; font-size: 36px; }
      .totem-welcome-btn { padding: 20px 48px; font-size: 22px; }
      .totem-pay-methods { grid-template-columns: 1fr 1fr; }
    }
    @media (max-width: 380px) {
      .totem-products-grid { grid-template-columns: 1fr; }
    }
    /* Rodada 3: cards do PDV com o mesmo ritmo retangular do cardápio. */
    .totem-products-grid { grid-template-columns: repeat(auto-fill, minmax(248px, 1fr)); gap: 14px; align-items: stretch; }
    .totem-product-card { min-width: 0; min-height: 382px; height: 100%; border-radius: 12px; }
    .totem-product-card .totem-card-img-wrap { aspect-ratio: 1.28 / 1; min-height: 0; }
    .totem-product-card .totem-card-body { min-height: 150px; padding: 12px 14px 14px; gap: 5px; }
    .totem-product-card h4 { display: -webkit-box; min-height: 2.4em; overflow: hidden; line-height: 1.2; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
    .totem-product-card p { min-height: 2.8em; }
    .totem-product-card .totem-price-row { margin-top: auto; align-items: center; }
    .totem-product-card .totem-add-btn { padding: 8px 12px; border-radius: 8px; font-size: 13px; }
    @media (max-width: 1100px) { .totem-products-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
    @media (max-width: 820px) { .totem-products-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; } .totem-product-card { min-height: 350px; } }
    @media (max-width: 420px) { .totem-products-grid { grid-template-columns: 1fr; } .totem-product-card { min-height: 0; } }
  `;

  // ====== INJEÇÃO DE CSS ======
  function injectCSS() {
    if (document.getElementById('totem-module-style')) return;
    const style = document.createElement('style');
    style.id = 'totem-module-style';
    style.textContent = KIOSK_CSS;
    document.head.appendChild(style);
  }

  // ====== INTERFACE DO KIOSK ======

  // Verifica se o DATA (cardápio) já foi carregado do Firestore
  function isDataReady() {
    const d = window.DATA;
    return d && Array.isArray(d.categories) && d.categories.length > 0 && Array.isArray(d.items);
  }

  // Renderiza a tela inicial de boas-vindas
  function renderWelcome() {
    const overlay = document.getElementById('totemKioskOverlay');
    const logo = (window.DATA && window.DATA.restaurant && window.DATA.restaurant.logo) ? window.DATA.restaurant.logo : '';
    overlay.innerHTML = `
      <div class="totem-welcome-screen">
        <div class="totem-welcome-logo">${logo ? `<img src="${escapeAttr(logo)}" alt="Logo" style="width:100%;height:100%;object-fit:cover;border-radius:24px">` : '🍽️'}</div>
        <h2>${escapeHtml(getRestaurantName())}</h2>
        <p class="totem-welcome-tagline">Totem de Autoatendimento</p>
        <p class="totem-welcome-subtitle">Toque para começar seu pedido</p>
        <button class="totem-welcome-btn" id="totemStartBtn">
          <span>🛒</span>
          <span>Fazer Pedido</span>
        </button>
        <div class="totem-welcome-footer">Toque na tela para iniciar • Atendimento rápido e fácil</div>
      </div>
    `;
    document.getElementById('totemStartBtn').addEventListener('click', () => {
      kioskState.screen = 'menu';
      kioskState.activeCat = (getCategories()[0] && getCategories()[0].id) || null;
      renderKiosk();
      resetIdleTimer();
    });
    startClock();
  }

  // Renderiza o kiosk completo (menu + carrinho)
  // Category icons mapping (McDonald's style visual categories)
  const CAT_ICONS = {
    'lanc': '🆕', 'trad': '🍔', 'lanche': '🍔', 'burg': '🍔', 'pizza': '🍕',
    'drink': '🥤', 'bebida': '🥤', 'drinks': '🥤', 'sobremesa': '🍰', 'dessert': '🍰',
    'doce': '🍰', 'acompanhamento': '🍟', 'side': '🍟', 'fritas': '🍟', 'salada': '🥗',
    'salad': '🥗', 'cafe': '☕', 'coffee': '☕', 'breakfast': '🥐', 'cafe-da-manha': '🥐',
    'combo': '🍔', 'menu': '📋', 'promo': '🔥', 'promocao': '🔥', 'kids': '🧸',
    'infantil': '🧸', 'vegano': '🌱', 'vegetariano': '🌱', 'veggie': '🌱'
  };
  function getCatIcon(catId, title) {
    const id = String(catId || '').toLowerCase();
    for (const key in CAT_ICONS) { if (id.includes(key)) return CAT_ICONS[key]; }
    const t = String(title || '').toLowerCase();
    for (const key in CAT_ICONS) { if (t.includes(key)) return CAT_ICONS[key]; }
    return '🍽️';
  }

  function renderKiosk() {
    const overlay = document.getElementById('totemKioskOverlay');

    // CORREÇÃO: Se o DATA ainda não carregou do Firestore, mostra loading e re-tenta
    if (!isDataReady()) {
      overlay.innerHTML = `
        <div class="totem-header">
          <div class="totem-header-brand">
            <div class="totem-brand-icon">🍽️</div>
            <div>
              <h2>${escapeHtml(getRestaurantName())}</h2>
              <span>Totem ${escapeHtml(String(kioskState.totem.number || '?'))}</span>
            </div>
          </div>
          <div class="totem-header-right">
            <div class="totem-clock" id="totemClock"></div>
            <button class="totem-logout-btn" id="totemLogoutBtn">Sair</button>
          </div>
        </div>
        <div class="totem-loading-screen">
          <div class="totem-loading-spinner"></div>
          <p>Carregando cardápio...</p>
        </div>
      `;
      startClock();
      document.getElementById('totemLogoutBtn')?.addEventListener('click', () => {
        if (confirm('Sair do modo totem?')) exitKiosk();
      });
      setTimeout(() => { if (kioskState && kioskState.screen === 'menu') renderKiosk(); }, 500);
      return;
    }

    const cats = getCategories();
    const activeCat = kioskState.activeCat || (cats[0] && cats[0].id) || null;
    const products = getProducts(activeCat);
    const cartItems = kioskState.cart || [];
    const cartCount = cartItems.reduce((s, i) => s + i.qty, 0);
    const cartTotal = cartItems.reduce((s, i) => s + (i.totalPrice * i.qty), 0);

    // Category tabs (horizontal, McDonald's style)
    const catTabs = cats.map(c => `
      <button class="totem-cat-tab ${c.id === activeCat ? 'active' : ''}" data-cat="${escapeAttr(c.id)}">
        <span class="totem-cat-icon">${getCatIcon(c.id, c.title)}</span>
        <span>${escapeHtml(c.title)}</span>
      </button>
    `).join('');

    // Product cards (McDonald's style: big images)
    const productCards = products.length > 0 ? products.map(p => {
      const price = getProductPrice(p);
      const promo = (typeof window.getItemPromotion === 'function') ? window.getItemPromotion(p) : null;
      const priceMarkup = promo
        ? `<span class="totem-price">${formatPrice(promo.price)}<del>${formatPrice(p.price)}</del></span>`
        : `<span class="totem-price">${formatPrice(price)}</span>`;
      const imgSrc = p.img || '';
      const imgMarkup = imgSrc
        ? `<div class="totem-card-img-wrap"><img src="${escapeAttr(imgSrc)}" alt="${escapeAttr(p.name)}" loading="lazy"></div>`
        : `<div class="totem-card-img-wrap"><div class="totem-card-placeholder">${getCatIcon(p.category, p.name)}</div></div>`;
      return `
        <div class="totem-product-card" data-product="${escapeAttr(p.id)}">
          ${imgMarkup}
          <div class="totem-card-body">
            <h4>${escapeHtml(p.name)}</h4>
            <p>${escapeHtml(p.desc || '')}</p>
            <div class="totem-price-row">
              ${priceMarkup}
              <button class="totem-add-btn" data-add="${escapeAttr(p.id)}"><span>+</span><span>Adicionar</span></button>
            </div>
          </div>
        </div>
      `;
    }).join('') : '<div class="totem-empty"><div class="totem-empty-icon">📭</div>Nenhum produto disponível nesta categoria.</div>';

    // Cart items HTML (for slide-out panel)
    const cartItemsHTML = cartItems.length > 0 ? cartItems.map((item, idx) => {
      const addonsText = (item.addons && item.addons.length > 0)
        ? item.addons.map(a => `${a.qty}x ${escapeHtml(a.name)}`).join(', ')
        : '';
      return `
        <div class="totem-cart-item">
          <div class="totem-cart-item-info">
            <h5>${escapeHtml(item.name)}</h5>
            <div class="totem-item-price">${formatPrice(item.totalPrice)}</div>
            ${addonsText ? `<div class="totem-item-addons">${addonsText}</div>` : ''}
            <div class="totem-cart-qty">
              <button class="totem-qty-btn" data-qty-minus="${idx}">−</button>
              <span class="totem-qty-num">${item.qty}</span>
              <button class="totem-qty-btn" data-qty-plus="${idx}">+</button>
            </div>
          </div>
          <button class="totem-cart-remove" data-remove="${idx}">🗑</button>
        </div>
      `;
    }).join('') : '<div class="totem-cart-empty-msg"><div class="totem-cart-empty-icon">🛒</div>Seu carrinho está vazio.<br>Adicione itens tocando nos produtos.</div>';

    // Main layout: header + category bar + product grid + cart bar (bottom)
    overlay.innerHTML = `
      <div class="totem-header">
        <div class="totem-header-brand">
          <div class="totem-brand-icon">🍽️</div>
          <div>
            <h2>${escapeHtml(getRestaurantName())}</h2>
            <span>Totem ${escapeHtml(String(kioskState.totem.number || '?'))}</span>
          </div>
        </div>
        <div class="totem-header-right">
          <div class="totem-clock" id="totemClock"></div>
          <button class="totem-logout-btn" id="totemLogoutBtn">Sair</button>
        </div>
      </div>
      <div class="totem-cat-bar">${catTabs}</div>
      <div class="totem-main">
        <h3>${escapeHtml(cats.find(c => c.id === activeCat)?.title || 'Cardápio')}</h3>
        <div class="totem-products-grid">${productCards}</div>
      </div>
      <div class="totem-cart-bar ${cartItems.length === 0 ? 'totem-cart-empty' : ''}" id="totemCartBar">
        <div class="totem-cart-bar-info">
          <div class="totem-cart-bar-count">${cartCount}</div>
          <div>
            <div class="totem-cart-bar-label">${cartItems.length === 0 ? 'Carrinho vazio' : 'Ver carrinho'}</div>
            <div class="totem-cart-bar-total">${formatPrice(cartTotal)}</div>
          </div>
        </div>
        <button class="totem-cart-bar-btn" id="totemCartBarBtn" ${cartItems.length === 0 ? 'disabled' : ''}>
          <span>Ver Pedido</span><span>→</span>
        </button>
      </div>
      <div class="totem-cart-overlay" id="totemCartOverlay"></div>
      <div class="totem-cart-panel" id="totemCartPanel">
        <div class="totem-cart-header">
          <h3>🛒 Seu Pedido</h3>
          <button class="totem-cart-close" id="totemCartClose">✕</button>
        </div>
        <div class="totem-cart-items">${cartItemsHTML}</div>
        <div class="totem-cart-footer">
          <div class="totem-cart-total-row">
            <span class="totem-cart-total-label">Total</span>
            <span>${formatPrice(cartTotal)}</span>
          </div>
          <button class="totem-checkout-btn" id="totemCheckoutBtn" ${cartItems.length === 0 ? 'disabled' : ''}>Finalizar Pedido →</button>
          ${cartItems.length > 0 ? '<button class="totem-clear-cart-btn" id="totemClearCartBtn">Limpar carrinho</button>' : ''}
        </div>
      </div>
    `;

    attachKioskEvents();
    startClock();
  }

  // Cart panel open/close
  function openCartPanel() {
    document.getElementById('totemCartOverlay')?.classList.add('open');
    document.getElementById('totemCartPanel')?.classList.add('open');
    resetIdleTimer();
  }
  function closeCartPanel() {
    document.getElementById('totemCartOverlay')?.classList.remove('open');
    document.getElementById('totemCartPanel')?.classList.remove('open');
  }

  // Eventos do kiosk
  function attachKioskEvents() {
    // Categorias (horizontal tabs)
    document.querySelectorAll('.totem-cat-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        kioskState.activeCat = btn.dataset.cat;
        renderKiosk();
        resetIdleTimer();
      });
    });

    // Adicionar produto
    document.querySelectorAll('[data-add]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const productId = btn.dataset.add;
        const product = getProductById(productId);
        if (!product) return;
        // Se tem adicionais, abre modal; senão adiciona direto
        if (product.addonGroups && product.addonGroups.length > 0) {
          openAddonModal(product);
        } else {
          addToCart(product, []);
        }
        resetIdleTimer();
      });
    });

    // Click no card também adiciona
    document.querySelectorAll('.totem-product-card').forEach(card => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-add]')) return; // já tratado
        const productId = card.dataset.product;
        const product = getProductById(productId);
        if (!product) return;
        if (product.addonGroups && product.addonGroups.length > 0) {
          openAddonModal(product);
        } else {
          addToCart(product, []);
        }
        resetIdleTimer();
      });
    });

    // Quantidade +/-
    document.querySelectorAll('[data-qty-plus]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.qtyPlus, 10);
        if (kioskState.cart[idx]) { kioskState.cart[idx].qty++; renderKiosk(); }
        resetIdleTimer();
      });
    });
    document.querySelectorAll('[data-qty-minus]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.qtyMinus, 10);
        if (kioskState.cart[idx]) {
          kioskState.cart[idx].qty--;
          if (kioskState.cart[idx].qty <= 0) kioskState.cart.splice(idx, 1);
          renderKiosk();
        }
        resetIdleTimer();
      });
    });

    // Remover item
    document.querySelectorAll('[data-remove]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.remove, 10);
        kioskState.cart.splice(idx, 1);
        renderKiosk();
        resetIdleTimer();
      });
    });

    // Limpar carrinho
    const clearBtn = document.getElementById('totemClearCartBtn');
    if (clearBtn) clearBtn.addEventListener('click', () => {
      if (confirm('Deseja limpar todo o carrinho?')) {
        kioskState.cart = [];
        renderKiosk();
      }
      resetIdleTimer();
    });

    // Checkout
    const checkoutBtn = document.getElementById('totemCheckoutBtn');
    if (checkoutBtn) checkoutBtn.addEventListener('click', () => {
      if (kioskState.cart.length === 0) return;
      kioskState.screen = 'checkout';
      renderCheckout();
      resetIdleTimer();
    });

    // Logout
    const logoutBtn = document.getElementById('totemLogoutBtn');
    if (logoutBtn) logoutBtn.addEventListener('click', () => {
      if (confirm('Sair do modo totem?')) exitKiosk();
    });

    // Cart bar button (open slide-out cart)
    const cartBarBtn = document.getElementById('totemCartBarBtn');
    if (cartBarBtn) cartBarBtn.addEventListener('click', () => {
      if (kioskState.cart.length === 0) return;
      openCartPanel();
    });

    // Cart overlay click (close cart)
    const cartOverlay = document.getElementById('totemCartOverlay');
    if (cartOverlay) cartOverlay.addEventListener('click', () => closeCartPanel());

    // Cart close button
    const cartCloseBtn = document.getElementById('totemCartClose');
    if (cartCloseBtn) cartCloseBtn.addEventListener('click', () => closeCartPanel());
  }

  // Modal de adicionais (espelha o comportamento do cardápio normal)
  function openAddonModal(product) {
    const groups = (product.addonGroups || []).filter(g => g.addons && g.addons.length > 0);
    if (groups.length === 0) { addToCart(product, []); return; }

    // Estado interno do modal (mesma estrutura do cardápio normal)
    const modalState = {
      item: product,
      qty: 1,
      addons: groups.map(group => ({
        groupId: group.id,
        selected: (group.addons || []).map(addon => ({ addonId: addon.id, qty: 0 }))
      }))
    };

    const modalBg = document.createElement('div');
    modalBg.className = 'totem-addon-modal-bg';
    modalBg.id = 'totemAddonModalBg';
    document.body.appendChild(modalBg);

    function renderModal() {
      // Constrói HTML dos grupos
      const groupsHTML = groups.map(g => {
        const groupState = modalState.addons.find(gs => gs.groupId === g.id);
        const currentCount = groupState.selected.reduce((sum, a) => sum + a.qty, 0);
        const maxVal = g.max || 99;
        const freeVal = g.free || 0;

        // Info do grupo (igual cardápio normal)
        let infoText = '';
        if (g.required) {
          infoText = '(Obrigatório)';
        } else {
          infoText = `(Máx ${maxVal}${freeVal > 0 ? ', ' + freeVal + ' grátis' : ''})`;
        }

        const options = (g.addons || []).map(a => {
          const addonState = groupState.selected.find(s => s.addonId === a.id);
          const qty = addonState ? addonState.qty : 0;
          const plusDisabled = (currentCount >= maxVal && qty === 0) ? 'disabled' : '';
          const minusDisabled = (qty === 0) ? 'disabled' : '';
          const selectedClass = qty > 0 ? ' is-selected' : '';
          const selectedLabel = qty > 0 ? ' selecionado' : '';
          return `
            <div class="totem-addon-option${selectedClass}" role="group" aria-label="${escapeAttr(a.name + selectedLabel)}">
              <div class="totem-addon-copy">
                <div class="totem-addon-name">${escapeHtml(a.name)}</div>
                <div class="totem-addon-price">${a.price > 0 ? formatPrice(a.price) : 'Grátis'}${qty > 0 ? ` · ${qty} selecionado${qty > 1 ? 's' : ''}` : ''}</div>
              </div>
              <span class="totem-addon-check" aria-hidden="true">✓</span>
              <div class="totem-addon-qty" aria-label="Quantidade de ${escapeAttr(a.name)}">
                <button type="button" class="totem-addon-qty-btn" data-gid="${escapeAttr(g.id)}" data-aid="${escapeAttr(a.id)}" data-action="dec" aria-label="Remover ${escapeAttr(a.name)}" ${minusDisabled}>−</button>
                <span class="totem-addon-qty-num" data-count="${escapeAttr(g.id)}:${escapeAttr(a.id)}" aria-live="polite">${qty}</span>
                <button type="button" class="totem-addon-qty-btn" data-gid="${escapeAttr(g.id)}" data-aid="${escapeAttr(a.id)}" data-action="inc" aria-label="Adicionar ${escapeAttr(a.name)}" ${plusDisabled}>+</button>
              </div>
            </div>
          `;
        }).join('');

        return `
          <div class="totem-addon-group">
            <h4><span>${escapeHtml(g.name)}</span><span style="font-size:12px;color:#958b80;font-weight:400">${infoText}</span></h4>
            ${options}
          </div>
        `;
      }).join('');

      // Calcula total (mesma lógica do cardápio normal)
      let basePrice = getProductPrice(product);
      let totalAddonsPrice = 0;

      modalState.addons.forEach(groupState => {
        const originalGroup = groups.find(g => g.id === groupState.groupId);
        const groupTotal = groupState.selected.reduce((sum, a) => sum + a.qty, 0);
        const freeCount = originalGroup.free || 0;

        // Distribui os grátis: os primeiros N itens do grupo são grátis
        let freeRemaining = Math.min(groupTotal, freeCount);

        groupState.selected.forEach(addonState => {
          const originalAddon = originalGroup.addons.find(a => a.id === addonState.addonId);
          if (!originalAddon) return;

          let paidQty = addonState.qty;
          if (freeRemaining > 0) {
            const freeApplied = Math.min(addonState.qty, freeRemaining);
            paidQty = addonState.qty - freeApplied;
            freeRemaining -= freeApplied;
          }
          totalAddonsPrice += (originalAddon.price * paidQty);
        });
      });

      let itemTotal = (basePrice + totalAddonsPrice) * modalState.qty;

      // Valida obrigatórios
      let canConfirm = true;
      groups.forEach(g => {
        if (g.required) {
          const gs = modalState.addons.find(s => s.groupId === g.id);
          const count = gs.selected.reduce((sum, a) => sum + a.qty, 0);
          if (count === 0) canConfirm = false;
        }
      });

      const confirmText = canConfirm ? `Adicionar · ${formatPrice(itemTotal)}` : 'Selecione opções obrigatórias';
      const confirmDisabled = canConfirm ? '' : 'disabled';

      const selectedCount = modalState.addons.reduce((sum, groupState) => sum + groupState.selected.reduce((groupSum, addonState) => groupSum + addonState.qty, 0), 0);
      modalBg.innerHTML = `
        <div class="totem-addon-modal" role="dialog" aria-modal="true" aria-labelledby="totemAddonTitle">
          <div class="totem-addon-modal-head">
            <div>
              <h3 id="totemAddonTitle">${escapeHtml(product.name)}</h3>
              <p>Personalize seu pedido selecionando os adicionais desejados.</p>
            </div>
            <button type="button" class="totem-addon-close" id="totemAddonClose" aria-label="Fechar personalização">×</button>
          </div>
          ${groupsHTML}
          <div class="totem-addon-summary"><span>${selectedCount ? `${selectedCount} ${selectedCount > 1 ? 'adicionais selecionados' : 'adicional selecionado'}` : 'Nenhum adicional selecionado'}</span><strong>${formatPrice(itemTotal)}</strong></div>
          <div class="totem-addon-actions">
            <button type="button" class="totem-addon-cancel" id="totemAddonCancel">Cancelar</button>
            <button type="button" class="totem-addon-confirm" id="totemAddonConfirm" ${confirmDisabled}>${confirmText}</button>
          </div>
        </div>
      `;

      // Eventos +/-
      modalBg.querySelectorAll('[data-action]').forEach(btn => {
        btn.addEventListener('click', (event) => {
          event.stopPropagation();
          const gid = btn.dataset.gid;
          const aid = btn.dataset.aid;
          const action = btn.dataset.action;
          handleAddonChange(gid, aid, action);
          resetIdleTimer();
        });
      });

      // Toque na linha também adiciona uma unidade, sem duplicar o clique dos controles.
      modalBg.querySelectorAll('.totem-addon-option').forEach(option => {
        option.addEventListener('click', (event) => {
          if (event.target.closest('button')) return;
          const incButton = option.querySelector('[data-action="inc"]:not(:disabled)');
          if (incButton) incButton.click();
        });
      });

      const closeAddonModal = () => {
        modalBg.remove();
        resetIdleTimer();
      };
      document.getElementById('totemAddonClose').addEventListener('click', closeAddonModal);
      document.getElementById('totemAddonCancel').addEventListener('click', closeAddonModal);
      modalBg.addEventListener('click', (event) => {
        if (event.target === modalBg) closeAddonModal();
      });

      // Confirmar
      document.getElementById('totemAddonConfirm').addEventListener('click', () => {
        if (document.getElementById('totemAddonConfirm')?.disabled) return;
        const selectedAddons = [];
        groups.forEach(g => {
          const gs = modalState.addons.find(s => s.groupId === g.id);
          gs.selected.forEach(as => {
            if (as.qty > 0) {
              const def = g.addons.find(a => a.id === as.addonId);
              if (def) {
                selectedAddons.push({
                  groupId: g.id, groupName: g.name,
                  addonId: as.addonId, name: def.name,
                  qty: as.qty, price: def.price || 0
                });
              }
            }
          });
        });
        addToCart(product, selectedAddons);
        modalBg.remove();
        resetIdleTimer();
      });
    }

    function refreshAddonModalUI() {
      groups.forEach(group => {
        const groupState = modalState.addons.find(gs => gs.groupId === group.id);
        const currentCount = groupState.selected.reduce((sum, item) => sum + item.qty, 0);
        const maxVal = group.max || 99;
        groupState.selected.forEach(selected => {
          const addon = group.addons.find(item => item.id === selected.addonId);
          const countEl = Array.from(modalBg.querySelectorAll('[data-count]')).find(el => el.dataset.count === `${group.id}:${selected.addonId}`);
          const option = countEl?.closest('.totem-addon-option');
          if (!addon || !countEl || !option) return;
          const qty = selected.qty;
          countEl.textContent = String(qty);
          option.classList.toggle('is-selected', qty > 0);
          option.setAttribute('aria-label', `${addon.name}${qty > 0 ? ' selecionado' : ''}`);
          const priceEl = option.querySelector('.totem-addon-price');
          if (priceEl) priceEl.textContent = `${addon.price > 0 ? formatPrice(addon.price) : 'Grátis'}${qty > 0 ? ` · ${qty} selecionado${qty > 1 ? 's' : ''}` : ''}`;
          const dec = option.querySelector('[data-action="dec"]');
          const inc = option.querySelector('[data-action="inc"]');
          if (dec) dec.disabled = qty === 0;
          if (inc) inc.disabled = currentCount >= maxVal && qty === 0;
        });
      });
      let canConfirm = true;
      groups.forEach(group => {
        if (!group.required) return;
        const groupState = modalState.addons.find(gs => gs.groupId === group.id);
        if (!groupState.selected.some(item => item.qty > 0)) canConfirm = false;
      });
      const confirm = modalBg.querySelector('#totemAddonConfirm');
      if (confirm) {
        confirm.disabled = !canConfirm;
        confirm.textContent = canConfirm ? `Adicionar · ${formatPrice((getProductPrice(product) + modalState.addons.reduce((sum, groupState) => {
          const group = groups.find(item => item.id === groupState.groupId);
          const total = groupState.selected.reduce((value, item) => value + item.qty, 0);
          let free = Math.min(total, group?.free || 0);
          return sum + groupState.selected.reduce((value, item) => {
            const addon = group?.addons.find(a => a.id === item.addonId);
            const paidQty = Math.max(0, item.qty - Math.min(item.qty, free));
            free = Math.max(0, free - item.qty);
            return value + (addon?.price || 0) * paidQty;
          }, 0);
        }, 0)) * modalState.qty)}` : 'Selecione opções obrigatórias';
      }
    }
    function handleAddonChange(groupId, addonId, action) {
      const group = groups.find(g => g.id === groupId);
      const groupState = modalState.addons.find(gs => gs.groupId === groupId);
      const addonState = groupState.selected.find(a => a.addonId === addonId);
      const maxVal = group.max || 99;
      let currentCount = groupState.selected.reduce((sum, a) => sum + a.qty, 0);

      if (action === 'inc') {
        if (currentCount < maxVal) {
          addonState.qty += 1;
        }
      } else if (action === 'dec') {
        if (addonState.qty > 0) {
          addonState.qty -= 1;
        }
      }
      refreshAddonModalUI();
    }

    renderModal();
  }

  // Adicionar ao carrinho (com lógica de adicionais grátis igual ao cardápio)
  function addToCart(product, addons) {
    if (!kioskState.cart) kioskState.cart = [];
    const basePrice = getProductPrice(product);

    // Calcula total dos adicionais respeitando "free" por grupo
    let addonsTotal = 0;
    const addonGroups = product.addonGroups || [];

    // Agrupa addons por groupId
    const byGroup = {};
    addons.forEach(a => {
      if (!byGroup[a.groupId]) byGroup[a.groupId] = [];
      byGroup[a.groupId].push(a);
    });

    Object.entries(byGroup).forEach(([gid, groupAddons]) => {
      const originalGroup = addonGroups.find(g => g.id === gid);
      const freeCount = originalGroup ? (originalGroup.free || 0) : 0;
      const groupTotal = groupAddons.reduce((s, a) => s + a.qty, 0);
      let freeRemaining = Math.min(groupTotal, freeCount);

      groupAddons.forEach(a => {
        let paidQty = a.qty;
        if (freeRemaining > 0) {
          const freeApplied = Math.min(a.qty, freeRemaining);
          paidQty = a.qty - freeApplied;
          freeRemaining -= freeApplied;
        }
        addonsTotal += (a.price * paidQty);
      });
    });

    const totalPrice = basePrice + addonsTotal;

    // Verifica se já existe item igual (mesmo produto + mesmos adicionais)
    const existingIdx = kioskState.cart.findIndex(item =>
      item.itemId === product.id &&
      JSON.stringify(item.addons || []) === JSON.stringify(addons)
    );

    if (existingIdx >= 0) {
      kioskState.cart[existingIdx].qty++;
    } else {
      kioskState.cart.push({
        itemId: product.id,
        name: product.name,
        qty: 1,
        unitPrice: basePrice,
        addonsTotal: addonsTotal,
        totalPrice: totalPrice,
        addons: addons
      });
    }
    renderKiosk();
  }

  // Tela de checkout
  function renderCheckout() {
    const overlay = document.getElementById('totemKioskOverlay');
    const cartItems = kioskState.cart || [];
    const subtotal = cartItems.reduce((s, i) => s + (i.totalPrice * i.qty), 0);
    const total = subtotal; // totem = retirada no balcão, sem taxa de entrega

    const itemsSummary = cartItems.map(i => `
      <div class="totem-checkout-summary-row">
        <span>${i.qty}x ${escapeHtml(i.name)}</span>
        <span>${formatPrice(i.totalPrice * i.qty)}</span>
      </div>
    `).join('');

    overlay.innerHTML = `
      <div class="totem-header">
        <div class="totem-header-brand">
          <div class="totem-brand-icon">🍽️</div>
          <div>
            <h2>${escapeHtml(getRestaurantName())}</h2>
            <span>Totem ${escapeHtml(String(kioskState.totem.number || '?'))}</span>
          </div>
        </div>
        <div class="totem-header-right">
          <div class="totem-clock" id="totemClock"></div>
          <button class="totem-logout-btn" id="totemLogoutBtn">Sair</button>
        </div>
      </div>
      <div class="totem-checkout-screen">
        <button class="totem-back-btn" id="totemBackBtn">← Voltar ao cardápio</button>
        <h3>Finalizar Pedido</h3>
        <div class="totem-checkout-section">
          <label>Nome (opcional)</label>
          <input type="text" class="totem-checkout-input" id="totemCustName" placeholder="Seu nome" autocomplete="off">
        </div>
        <div class="totem-checkout-section">
          <label>Forma de Pagamento</label>
          <div class="totem-pay-methods">
            <div class="totem-pay-option selected" data-pay="PIX">
              <div class="totem-pay-icon">📱</div>
              <div class="totem-pay-label">PIX</div>
            </div>
            <div class="totem-pay-option" data-pay="Crédito">
              <div class="totem-pay-icon">💳</div>
              <div class="totem-pay-label">Cartão de Crédito</div>
            </div>
            <div class="totem-pay-option" data-pay="Débito">
              <div class="totem-pay-icon">💳</div>
              <div class="totem-pay-label">Cartão de Débito</div>
            </div>
          </div>
        </div>
        <div class="totem-checkout-summary">
          <div class="totem-checkout-summary-row"><span>Subtotal</span><span>${formatPrice(subtotal)}</span></div>
          <div class="totem-checkout-summary-row"><span>Taxa de entrega</span><span>${formatPrice(0)}</span></div>
          <div class="totem-checkout-summary-row total"><span>Total</span><span>${formatPrice(total)}</span></div>
        </div>
        <button class="totem-confirm-btn" id="totemConfirmBtn">✅ Confirmar Pedido</button>
      </div>
    `;

    // Eventos checkout
    let selectedPay = 'PIX';
    overlay.querySelectorAll('[data-pay]').forEach(opt => {
      opt.addEventListener('click', () => {
        overlay.querySelectorAll('[data-pay]').forEach(o => o.classList.remove('selected'));
        opt.classList.add('selected');
        selectedPay = opt.dataset.pay;
        resetIdleTimer();
      });
    });

    document.getElementById('totemBackBtn').addEventListener('click', () => {
      kioskState.screen = 'menu';
      renderKiosk();
      resetIdleTimer();
    });

    document.getElementById('totemLogoutBtn').addEventListener('click', () => {
      if (confirm('Sair do modo totem?')) exitKiosk();
    });

    document.getElementById('totemConfirmBtn').addEventListener('click', async () => {
      const button = document.getElementById('totemConfirmBtn');
      const custName = document.getElementById('totemCustName').value.trim() || 'Cliente Totem';
      button.disabled = true;
      button.textContent = selectedPay === 'PIX' ? '⏳ Gerando Pix…' : '⏳ Enviando pedido…';
      try {
        await submitTotemOrder(custName, selectedPay, total);
      } finally {
        if (button && document.body.contains(button)) {
          button.disabled = false;
          button.textContent = '✅ Confirmar Pedido';
        }
        resetIdleTimer();
      }
    });

    startClock();
  }

  // Tela de sucesso
  function renderSuccess(orderNumber, estimatedTime) {
    const overlay = document.getElementById('totemKioskOverlay');
    overlay.innerHTML = `
      <div class="totem-success-screen">
        <div class="totem-success-icon">✅</div>
        <h2>Pedido Confirmado!</h2>
        <p>Seu pedido foi enviado para a cozinha.</p>
        <div class="totem-success-order">Pedido #${escapeHtml(String(orderNumber))}</div>
        <p class="totem-success-eta">Tempo estimado: ${escapeHtml(String(estimatedTime))} minutos</p>
        <button class="totem-success-btn" id="totemNewOrderBtn">🛒 Fazer Novo Pedido</button>
      </div>
    `;
    document.getElementById('totemNewOrderBtn').addEventListener('click', () => {
      kioskState.cart = [];
      kioskState.screen = 'menu';
      kioskState.activeCat = (getCategories()[0] && getCategories()[0].id) || null;
      renderKiosk();
      resetIdleTimer();
    });
    // Auto-reset após 15 segundos
    setTimeout(() => {
      if (kioskState && kioskState.screen === 'success') {
        kioskState.cart = [];
        kioskState.screen = 'welcome';
        renderWelcome();
      }
    }, 15000);
  }

  // ====== SUBMISSÃO DE PEDIDO (FIREBASE + KANBAN) ======
  async function submitTotemOrder(custName, paymentMethod, total) {
    const cartItems = kioskState.cart || [];
    const subtotal = cartItems.reduce((s, i) => s + (i.totalPrice * i.qty), 0);
    const preparationTime = (window.DATA && window.DATA.restaurant && window.DATA.restaurant.preparationTime) || 30;
    const estimatedReadyTime = new Date(Date.now() + preparationTime * 60000);
    const acceptanceStartedAt = new Date().toISOString();
    const acceptanceDeadlineAt = new Date(new Date(acceptanceStartedAt).getTime() + 5 * 60 * 1000).toISOString();
    const orderNumber = generateOrderNumber();
    const now = new Date().toISOString();
    const isPix = String(paymentMethod).toUpperCase() === 'PIX';
    const totemId = String(kioskState.totem.id || 'totem').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'totem';
    // O totem não possui login. Este e-mail técnico válido identifica o pagador
    // para o Mercado Pago sem expor ou exigir dados pessoais do cliente.
    const payerEmail = `totem-${totemId}@foodflow.com.br`;

    const newOrder = {
      userId: 'totem_' + kioskState.totem.id,
      userEmail: isPix ? payerEmail : '',
      userName: custName,
      userPhone: '',
      address: 'Retirada no balcão (Totem)',
      deliveryAreaId: 'totem',
      deliveryAreaName: 'Totem / Balcão',
      deliveryFee: 0,
      deliveryDistanceKm: 0,
      preparationTime: preparationTime,
      estimatedReadyTime: estimatedReadyTime.toISOString(),
      items: cartItems.map(item => ({
        itemId: item.itemId,
        name: item.name,
        qty: item.qty,
        totalPrice: item.totalPrice * item.qty,
        addons: (item.addons || []).map(a => ({
          groupName: a.groupName,
          name: a.name,
          qty: a.qty,
          price: a.price
        }))
      })),
      subtotal: subtotal,
      discount: 0,
      couponCode: null,
      total: Number(total.toFixed(2)),
      paymentMethod: paymentMethod,
      changeNeeded: 0,
      paymentStatus: isPix ? 'pending' : 'pending',
      payment: {
        provider: isPix ? 'mercado_pago' : 'manual',
        providerLabel: isPix ? 'Mercado Pago — Pix' : 'Pagamento no totem/balcão',
        mode: isPix ? 'online' : 'manual',
        requiresOnlineConfirmation: isPix,
        status: 'pending',
        amount: Number(total.toFixed(2)),
        createdAt: now
      },
      status: 'pending',
      acceptanceStartedAt,
      acceptanceDeadlineAt,
      source: 'totem',
      totemId: kioskState.totem.id,
      totemNumber: kioskState.totem.number,
      totemName: kioskState.totem.name,
      serviceType: 'totem',
      orderNumber: orderNumber,
      createdAt: now
    };

    let docRef = null;
    try {
      if (window.addDoc && window.collection && window.db) {
        docRef = await window.addDoc(window.collection(window.db, 'orders'), newOrder);
        console.log('Pedido do totem enviado ao Firebase:', docRef.id);
      } else {
        throw new Error('Firebase não disponível para registrar o pedido.');
      }
    } catch (e) {
      console.error('Erro ao salvar pedido do totem no Firebase:', e);
      alert('Não foi possível registrar o pedido. Verifique a conexão e tente novamente.');
      return;
    }

    const firebaseOrder = { ...newOrder, id: docRef.id };

    // Pix usa exatamente a mesma interface do checkout online: QR Code,
    // Pix Copia e Cola, atualização por webhook/Firestore e expiração em 5 min.
    if (isPix) {
      if (!window.PaymentHub?.startPixCheckout) {
        console.error('PaymentHub não está disponível.');
        alert('O pagamento Pix ainda não está disponível. Tente novamente.');
        return;
      }
      const result = await window.PaymentHub.startPixCheckout(firebaseOrder);
      if (!result?.started) {
        console.warn('Pix do totem não iniciado:', result?.message || 'erro desconhecido');
        return;
      }
      // O PaymentHub acompanha o mesmo documento para atualizar a interface
      // Pix. Este listener também troca a tela própria do totem quando o
      // webhook confirmar o pagamento.
      if (window.onSnapshot && window.doc && window.db) {
        const stopTotemPixListener = window.onSnapshot(
          window.doc(window.db, 'orders', String(docRef.id)),
          snap => {
            if (!snap.exists()) return;
            const incoming = snap.data() || {};
            const statuses = [incoming.paymentStatus, incoming.payment?.status].map(value => String(value || '').toLowerCase());
            if (statuses.some(status => ['paid', 'approved', 'processed', 'accredited', 'succeeded', 'confirmed', 'completed'].includes(status))) {
              kioskState.cart = [];
              kioskState.screen = 'success';
              stopTotemPixListener();
              renderSuccess(orderNumber, preparationTime);
              resetIdleTimer();
            }
          },
          error => console.warn('Listener do Pix do totem indisponível:', error)
        );
      }
      // O PaymentHub mantém a tela de Pix aberta até a aprovação. O pedido já
      // está no Firestore e aparecerá no painel assim que o webhook confirmar.
      const localPending = { ...firebaseOrder, paymentStatus: 'awaiting_payment', payment: { ...firebaseOrder.payment, status: 'pending' } };
      totemOrders.push(localPending);
      saveTotemOrders();
      const totem = totemMachines.find(t => t.id === kioskState.totem.id);
      if (totem) {
        totem.totalOrders = (totem.totalOrders || 0) + 1;
        totem.lastActiveAt = new Date().toISOString();
        saveTotemMachines();
      }
      return;
    }

    // Crédito e débito continuam disponíveis como formas selecionáveis no totem.
    // O fluxo existente registra o pedido no painel para tratamento do estabelecimento.
    const localOrder = { ...firebaseOrder, firebaseId: docRef.id };
    totemOrders.push(localOrder);
    saveTotemOrders();

    const totem = totemMachines.find(t => t.id === kioskState.totem.id);
    if (totem) {
      totem.totalOrders = (totem.totalOrders || 0) + 1;
      totem.lastActiveAt = new Date().toISOString();
      saveTotemMachines();
    }

    kioskState.cart = [];
    kioskState.screen = 'success';
    renderSuccess(orderNumber, preparationTime);
  }

  function generateOrderNumber() {
    const now = new Date();
    const stamp = String(now.getHours()).padStart(2, '0') + String(now.getMinutes()).padStart(2, '0');
    const random = Math.floor(Math.random() * 90 + 10);
    return stamp + random;
  }

  // ====== TIMER DE INATIVIDADE ======
  function resetIdleTimer() {
    if (!kioskState) return;
    clearTimeout(kioskState.idleTimer);
    clearTimeout(kioskState.idleGraceTimer);

    kioskState.idleTimer = setTimeout(() => {
      showIdleWarning();
    }, IDLE_TIMEOUT_SEC * 1000);
  }

  function showIdleWarning() {
    if (!kioskState) return;
    const warning = document.createElement('div');
    warning.className = 'totem-idle-warning';
    warning.id = 'totemIdleWarning';
    warning.innerHTML = `
      <h2>⏰ Ainda aí?</h2>
      <p>O pedido será cancelado em <span id="totemIdleCountdown">${IDLE_GRACE_SEC}</span> segundos por inatividade.</p>
      <button class="totem-idle-continue" id="totemIdleContinue">Continuar pedido</button>
    `;
    document.body.appendChild(warning);

    let remaining = IDLE_GRACE_SEC;
    const countdownEl = document.getElementById('totemIdleCountdown');
    const interval = setInterval(() => {
      remaining--;
      if (countdownEl) countdownEl.textContent = remaining;
      if (remaining <= 0) {
        clearInterval(interval);
        warning.remove();
        // Reset: volta à tela de boas-vindas e limpa carrinho
        kioskState.cart = [];
        kioskState.screen = 'welcome';
        renderWelcome();
      }
    }, 1000);

    document.getElementById('totemIdleContinue').addEventListener('click', () => {
      clearInterval(interval);
      warning.remove();
      resetIdleTimer();
    });
  }

  // ====== RELÓGIO ======
  let clockInterval = null;
  function startClock() {
    if (clockInterval) clearInterval(clockInterval);
    const update = () => {
      const el = document.getElementById('totemClock');
      if (el) {
        const now = new Date();
        el.textContent = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      }
    };
    update();
    clockInterval = setInterval(update, 1000);
  }

  // ====== LANÇAR / SAIR DO KIOSK ======
  function launchKiosk(totem) {
    injectCSS();
    kioskState = {
      totem: totem,
      cart: [],
      activeCat: null,
      screen: 'welcome',
      idleTimer: null,
      idleGraceTimer: null
    };
    const overlay = document.getElementById('totemKioskOverlay');
    overlay.style.display = 'flex';

    // Esconde o conteúdo normal da página
    document.body.classList.add('totem-kiosk-active');
    const mainContent = document.querySelector('main');
    if (mainContent) mainContent.style.display = 'none';

    renderWelcome();
    resetIdleTimer();

    // Activity listeners para resetar idle
    ['click', 'touchstart'].forEach(evt => {
      document.addEventListener(evt, resetIdleTimer);
    });
  }

  function exitKiosk() {
    clearTimeout(kioskState?.idleTimer);
    clearTimeout(kioskState?.idleGraceTimer);
    if (clockInterval) { clearInterval(clockInterval); clockInterval = null; }

    // Marca totem offline
    if (kioskState && kioskState.totem) {
      toggleTotemOnline(kioskState.totem.id, false);
    }

    clearTotemSession();
    kioskState = null;

    const overlay = document.getElementById('totemKioskOverlay');
    overlay.style.display = 'none';
    overlay.innerHTML = '';
    document.body.classList.remove('totem-kiosk-active');
    const mainContent = document.querySelector('main');
    if (mainContent) mainContent.style.display = '';

    ['click', 'touchstart'].forEach(evt => {
      document.removeEventListener(evt, resetIdleTimer);
    });

    // Volta para a tela de login
    if (typeof openAuthModal === 'function') openAuthModal();
  }

  // ====== PAINEL ADMIN DE TOTENS ======
  function renderAdmin() {
    const root = document.getElementById('totemAdminRoot');
    if (!root) return;
    const cards = totemMachines.map(t => {
      const orderCount = totemOrders.filter(o => o.totemId === t.id).length;
      const statusClass = t.online ? 'online' : 'offline';
      const statusLabel = t.online ? 'Online' : 'Offline';
      const lastActive = t.lastActiveAt ? `Última atividade: ${escapeHtml(formatDateTime(t.lastActiveAt))}` : 'Ainda não utilizado';
      const credentials = `${t.username} · ${t.password}`;
      return `<article class="totem-admin-card ${statusClass}"><div class="totem-admin-card-header"><div class="totem-admin-card-title"><span class="totem-admin-device-icon">▣</span><div><span class="totem-admin-eyebrow">Dispositivo de autoatendimento</span><h5>${escapeHtml(t.name)}</h5><small>Totem ${escapeHtml(String(t.number || '—'))}</small></div></div><div class="totem-admin-card-status"><span class="totem-admin-status-dot ${statusClass}"></span>${statusLabel}</div></div><div class="totem-admin-card-body"><div class="totem-admin-credential-card"><div class="totem-admin-credential-head"><span>Acesso do dispositivo</span><button type="button" class="totem-admin-copy-btn" data-copy-totem="${escapeAttr(credentials)}">Copiar acesso</button></div><div class="totem-admin-credential-row"><span>Usuário</span><b>${escapeHtml(t.username)}</b><span>Senha</span><b>${escapeHtml(t.password)}</b></div></div><div class="totem-admin-stats"><div class="totem-admin-stat"><span>Pedidos</span><strong>${orderCount}</strong></div><div class="totem-admin-stat"><span>Criado em</span><strong>${escapeHtml(formatDate(t.createdAt))}</strong></div></div><p class="totem-admin-last-active">${lastActive}</p></div><div class="totem-admin-card-actions">${t.online ? `<button class="totem-admin-btn offline-btn" data-totem-offline="${escapeAttr(t.id)}">Colocar offline</button>` : `<button class="totem-admin-btn online-btn" data-totem-online="${escapeAttr(t.id)}">Colocar online</button>`}<button class="totem-admin-btn history-btn" data-totem-history="${escapeAttr(t.id)}">Ver histórico</button><button class="totem-admin-btn delete-btn" data-totem-delete="${escapeAttr(t.id)}">Excluir</button></div></article>`;
    }).join('');
    root.innerHTML = `<div class="totem-admin-section"><button class="totem-admin-add-btn" id="totemAddBtn">+ Cadastrar novo totem</button><p>Cadastre um dispositivo e use o acesso gerado na tela de entrada do modo quiosque. O sistema mantém o histórico de pedidos separado por equipamento.</p></div>${totemMachines.length === 0 ? '<div style="text-align:center;padding:40px;color:#9f9287">Nenhum totem cadastrado. Clique em “Cadastrar novo totem” para começar.</div>' : `<div class="totem-admin-grid">${cards}</div>`}`;
    attachAdminEvents();
  }

  function attachAdminEvents() {
    const addBtn = document.getElementById('totemAddBtn');
    if (addBtn) addBtn.addEventListener('click', () => {
      const name = prompt('Nome do totem (ex: Totem Entrada, Totem Salão):', 'Totem ' + (nextTotemNumber()));
      if (!name) return;
      const t = createTotem(name);
      alert(`Totem cadastrado!\n\nUsuário: ${t.username}\nSenha: ${t.password}\n\nUse essas credenciais no modal de entrada para acessar o modo quiosque.`);
      renderAdmin();
    });

    document.querySelectorAll('[data-copy-totem]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const value = btn.dataset.copyTotem || '';
        try {
          if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
          else { const area = document.createElement('textarea'); area.value = value; document.body.appendChild(area); area.select(); document.execCommand('copy'); area.remove(); }
          const previous = btn.textContent;
          btn.textContent = 'Copiado';
          setTimeout(() => { btn.textContent = previous; }, 1400);
        } catch (_) { alert(`Acesso do totem: ${value}`); }
      });
    });

    document.querySelectorAll('[data-totem-online]').forEach(btn => {
      btn.addEventListener('click', () => {
        toggleTotemOnline(btn.dataset.totemOnline, true);
        renderAdmin();
      });
    });

    document.querySelectorAll('[data-totem-offline]').forEach(btn => {
      btn.addEventListener('click', () => {
        toggleTotemOnline(btn.dataset.totemOffline, false);
        renderAdmin();
      });
    });

    document.querySelectorAll('[data-totem-delete]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.totemDelete;
        const t = getTotemById(id);
        if (!t) return;
        if (confirm(`Excluir o totem "${t.name}"? Os pedidos já feitos permanecerão no histórico.`)) {
          deleteTotem(id);
          renderAdmin();
        }
      });
    });

    document.querySelectorAll('[data-totem-history]').forEach(btn => {
      btn.addEventListener('click', () => {
        showTotemHistory(btn.dataset.totemHistory);
      });
    });
  }

  function showTotemHistory(totemId) {
    const totem = getTotemById(totemId);
    if (!totem) return;
    const orders = totemOrders.filter(o => o.totemId === totemId).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    const modal = document.createElement('div');
    modal.className = 'totem-admin-history-modal';
    modal.id = 'totemHistoryModal';

    const itemsHTML = orders.length > 0 ? orders.map(o => {
      const itemsText = (o.items || []).map(i => `${i.qty}x ${i.name}`).join(', ');
      return `
        <div class="totem-admin-history-item">
          <b>Pedido #${escapeHtml(String(o.orderNumber || o.id))}</b><br>
          ${escapeHtml(formatDateTime(o.createdAt))}<br>
          Itens: ${escapeHtml(itemsText)}<br>
          Pagamento: ${escapeHtml(o.paymentMethod || 'N/A')} · Total: <b>${formatPrice(o.total)}</b><br>
          Status: ${escapeHtml(o.status || 'pending')}
        </div>
      `;
    }).join('') : '<div style="padding:20px;text-align:center;color:#999">Nenhum pedido registrado para este totem.</div>';

    modal.innerHTML = `
      <div class="totem-admin-history-box">
        <h4>📜 Histórico — ${escapeHtml(totem.name)}</h4>
        ${itemsHTML}
        <button class="totem-admin-history-close" id="totemHistoryClose">Fechar</button>
      </div>
    `;
    document.body.appendChild(modal);

    document.getElementById('totemHistoryClose').addEventListener('click', () => modal.remove());
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
  }

  // ====== HELPERS ======
  function escapeHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function escapeAttr(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function formatDate(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('pt-BR');
  }
  function formatDateTime(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  // ====== INICIALIZAÇÃO ======
  // Restaura sessão de totem se existir (para persistência em reload)
  function restoreSession() {
    const session = getTotemSession();
    if (!session || !session.totemId) return;
    const totem = getTotemById(session.totemId);
    if (!totem) { clearTotemSession(); return; }
    // Re-autentica sem verificar senha (já tinha sessão)
    totem.online = true;
    totem.lastActiveAt = new Date().toISOString();
    saveTotemMachines();
    setTimeout(() => launchKiosk(totem), 300);
  }

  // CSS precisa estar disponível desde o início
  injectCSS();

  window.addEventListener('foodflow:pix-approved', event => {
    if (!kioskState || kioskState.screen === 'success') return;
    const order = event.detail?.order || {};
    window.PaymentHub?.closePix?.(true);
    kioskState.cart = [];
    kioskState.screen = 'success';
    renderSuccess(order.orderNumber || order.id || '');
    resetIdleTimer();
  });
  // ====== API PÚBLICA ======
  window.TotemModule = {
    // Autenticação
    isTotemLogin: isTotemLogin,
    authenticate: authenticate,
    launchKiosk: launchKiosk,
    exitKiosk: exitKiosk,
    // CRUD
    createTotem: createTotem,
    deleteTotem: deleteTotem,
    toggleTotemOnline: toggleTotemOnline,
    getTotems: () => totemMachines,
    getOrders: () => totemOrders,
    getTotemById: getTotemById,
    // Admin
    renderAdmin: renderAdmin,
    // Sessão
    restoreSession: restoreSession,
    getTotemSession: getTotemSession,
    // Notifica quando o cardápio carregou (para re-renderizar o kiosk se ativo)
    onDataReady: function() {
      if (kioskState && kioskState.screen === 'menu') renderKiosk();
    },
    // Constantes úteis
    DEFAULT_PASSWORD: TOTEM_DEFAULT_PASS
  };

  // Restaura sessão ao carregar
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(restoreSession, 500));
  } else {
    setTimeout(restoreSession, 500);
  }

  console.log('[TotemModule] Módulo de autoatendimento carregado.');
})();
