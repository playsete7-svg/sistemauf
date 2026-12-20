(() => {
  'use strict';
  const SESSION_KEY = 'brasa_motoboy_session_v1';
  const CODE_VERSION = 2;
  const CODE_DIGITS = 4;
  const state = {
    session: null,
    orders: [],
    unsubscribe: null,
    initialized: false,
    processing: false,
    locationWatchId: null,
    watchingOrderId: null,
    lastLocationWriteAt: 0,
    lastLocation: null,
    locationError: '',
    manualAcceptOrderId: null,
    lastNotice: '',
    trackerObserver: null,
    leafletPromise: null,
    liveMaps: new Map(),
    destinationGeocodes: new Map(),
    routeCache: new Map(),
    cancellationOrderId: null,
    fullscreenMapTarget: '',
    queueStarted: false,
    queueActiveOrderId: null,
    queueAdvancing: false,
    queueActivationBlockedId: null,
    presenceTimer: null,
    presenceRetryTimer: null,
    presenceWritePending: false,
    presenceWritePromise: null,
    presenceStatus: '',
    leaving: false,
    queueGeocodeInFlight: new Set()

  };

  const byId = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const digits = value => String(value ?? '').replace(/\D/g, '');
  const money = value => typeof window.formatBRL === 'function' ? window.formatBRL(Number(value) || 0) : `R$ ${(Number(value) || 0).toFixed(2).replace('.', ',')}`;
  const dateMs = value => {
    if (value && typeof value.toMillis === 'function') return value.toMillis();
    if (value && typeof value.toDate === 'function') return value.toDate().getTime();
    if (value && typeof value === 'object' && 'seconds' in value) return Number(value.seconds) * 1000;
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) return n < 100000000000 ? n * 1000 : n;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const dateTime = value => { const ms = dateMs(value); return ms ? new Date(ms).toLocaleString('pt-BR', {day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}) : 'Não informado'; };
  const normalizePhone = value => digits(value);
  const normalizeName = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const normalizedStatus = value => ({accepted:'in_production',preparing:'in_production',ready:'ready_for_delivery',delivering:'out_for_delivery',canceled:'cancelled'})[String(value || '')] || String(value || 'pending');
  const isDeliveryActive = order => ['out_for_delivery','cancellation_requested'].includes(normalizedStatus(order?.status));
  const isTerminal = order => ['delivered','cancelled'].includes(normalizedStatus(order?.status)) || order?.decisionStatus === 'rejected';
  const orderNumber = order => esc(order?.orderNumber || String(order?.id || '').slice(0, 7).toUpperCase());
  function compactDestination(value) {
    const raw = String(value || '').replace(/\s+/g, ' ').trim();
    if (!raw) return 'Endereço não informado';
    const parts = raw.split(/\s*,\s*/).map(part => part.trim()).filter(Boolean);
    let street = parts[0] || raw;
    let number = '';
    const inlineNumber = street.match(/\b(?:n[º°.]?\s*)?(\d+[A-Za-z]?)\b/);
    if (inlineNumber) {
      number = inlineNumber[1];
      street = street.replace(inlineNumber[0], '').replace(/\s{2,}/g, ' ').replace(/[,-]\s*$/, '').trim();
    } else {
      const separateNumberIndex = parts.findIndex((part, index) => index > 0 && /^\s*(?:n[º°.]?\s*)?\d+[A-Za-z]?\s*$/i.test(part));
      if (separateNumberIndex >= 0) number = parts[separateNumberIndex].replace(/\D/g, '');
    }
    const neighborhoodPart = parts.find(part => /\b(?:bairro|bh)\b/i.test(part)) || parts.find((part, index) => index > 0 && part !== number && !/^\d+[A-Za-z]?$/i.test(part)) || '';
    const neighborhood = neighborhoodPart.replace(/^\s*(?:bairro|bh)\s*[:\-]?\s*/i, '').trim();
    const summary = [street, number ? `nº ${number}` : '', neighborhood ? `bairro ${neighborhood}` : ''].filter(Boolean).join(', ');
    return summary.length > 110 ? `${summary.slice(0, 107).trim()}…` : summary;
  }
  const deliveryEarning = order => {
    const value = Number(order?.deliveryEarning ?? order?.deliveryFee ?? 0);
    return Number.isFinite(value) && value > 0 ? value : 0;
  };
  const whatsappUrl = phone => { const value = normalizePhone(phone); if (!value) return ''; return `https://wa.me/${value.startsWith('55') ? value : `55${value}`}`; };

  function currentSessionFromStorage() {
    try {
      const value = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      return value && value.id ? value : null;
    } catch (_) { return null; }
  }

  function setNotice(message, kind = '') {
    state.lastNotice = message;
    const node = byId('motoNotice');
    if (!node) return;
    node.textContent = message;
    node.className = `moto-notice${kind ? ` ${kind}` : ''}`;
  }

  function getDeliveryCode(order) {
    const phone = normalizePhone(order?.userPhone);
    if (phone.length >= CODE_DIGITS) return phone.slice(-CODE_DIGITS);
    const fallback = digits(order?.id).slice(-CODE_DIGITS);
    return fallback.padStart(CODE_DIGITS, '0');
  }

  function isMotoboyInternalOrder(order) {
    if (!order) return false;
    const source = String(order.source || '').trim().toLowerCase();
    const serviceType = String(order.serviceType || '').trim().toLowerCase();
    const address = String(order.address || order.deliveryAddress || '').trim().toLowerCase();
    const userId = String(order.userId || '').trim().toLowerCase();
    return source === 'garcom' || source === 'pdv' || serviceType === 'mesa' || Boolean(order.tableId || order.pdvTable) || address.includes('(pdv)') || userId.startsWith('pdv_');
  }
  function isExternalDeliveryOrder(order) {
    return Boolean(order && !isMotoboyInternalOrder(order));
  }

  function deliveryQueueReference() {
    const active = state.orders.find(order => isDeliveryActive(order) && locationFromOrder(order));
    const tracked = [...state.orders].filter(order => isExternalDeliveryOrder(order) && locationFromOrder(order)).sort((a, b) => dateMs(b.deliveredAt || b.updatedAt || b.outForDeliveryAt || b.createdAt) - dateMs(a.deliveredAt || a.updatedAt || a.outForDeliveryAt || a.createdAt))[0];
    if (state.lastLocation) return state.lastLocation;
    if (active) return locationFromOrder(active);
    if (tracked) return locationFromOrder(tracked);
    const store = typeof window.getRestaurantLocation === 'function' ? window.getRestaurantLocation() : null;
    return store ? coordinatePoint(store.latitude, store.longitude, { source:'store' }) : null;
  }

  function queueOrderDestination(order) {
    const direct = directDestination(order);
    if (direct) return direct;
    const address = String(order?.address || order?.deliveryAddress || '').trim().toLowerCase();
    return address && state.destinationGeocodes.has(address) ? state.destinationGeocodes.get(address) : null;
  }

  function warmQueueDestinations(source) {
    if (typeof window.geocodeAddress !== 'function') return;
    (Array.isArray(source) ? source : []).filter(queueOfferAvailable).forEach(order => {
      if (queueOrderDestination(order)) return;
      const address = String(order?.address || order?.deliveryAddress || '').trim();
      if (address.length < 8) return;
      const key = address.toLowerCase();
      if (state.destinationGeocodes.has(key) || state.queueGeocodeInFlight.has(key)) return;
      state.queueGeocodeInFlight.add(key);
      resolveDestination(order).then(destination => {
        state.queueGeocodeInFlight.delete(key);
        if (destination) renderDashboard();
      }).catch(() => state.queueGeocodeInFlight.delete(key));
    });
  }

  function orderQueueDistanceKm(order, reference = deliveryQueueReference()) {
    const destination = queueOrderDestination(order);
    if (!destination || !reference) return Infinity;
    return distanceKm(reference, destination);
  }

  function compareQueueOrders(a, b, reference) {
    const distanceDifference = orderQueueDistanceKm(a, reference) - orderQueueDistanceKm(b, reference);
    if (Number.isFinite(distanceDifference) && Math.abs(distanceDifference) > 0.000001) return distanceDifference;
    const createdDifference = dateMs(a?.createdAt) - dateMs(b?.createdAt);
    if (createdDifference) return createdDifference;
    return String(a?.id || '').localeCompare(String(b?.id || ''));
  }

  function queueOfferAvailable(order) {
    const status = normalizedStatus(order?.status);
    const offerStatus = String(order?.deliveryOffer?.status || '').toLowerCase();
    return isExternalDeliveryOrder(order) && status === 'ready_for_delivery' && ['offered', 'assigned'].includes(offerStatus);
  }

  function deliveryQueueSnapshot(source = state.orders) {
    const list = Array.isArray(source) ? source.filter(isExternalDeliveryOrder) : [];
    const activeOrders = list.filter(isDeliveryActive);
    let current = state.queueActiveOrderId ? activeOrders.find(order => String(order.id) === String(state.queueActiveOrderId)) : null;
    if (!current && state.watchingOrderId) current = activeOrders.find(order => String(order.id) === String(state.watchingOrderId)) || null;
    if (!current && activeOrders.length) {
      current = [...activeOrders].sort((a, b) => (dateMs(a.deliveryAcceptedAt || a.outForDeliveryAt || a.updatedAt) - dateMs(b.deliveryAcceptedAt || b.outForDeliveryAt || b.updatedAt)))[0];
    }
    const reference = current ? (state.lastLocation || locationFromOrder(current) || deliveryQueueReference()) : deliveryQueueReference();
    const queued = list.filter(queueOfferAvailable);
    const pending = queued.filter(order => queueOrderDestination(order)).filter(order => !current || String(order.id) !== String(current.id)).sort((a, b) => compareQueueOrders(a, b, reference));
    const unresolved = queued.filter(order => !queueOrderDestination(order));
    const sequence = current ? [current, ...pending] : pending;
    const positions = new Map(sequence.map((order, index) => [String(order.id), { position:index + 1, distanceKm:orderQueueDistanceKm(order, reference), isCurrent:current ? String(order.id) === String(current.id) : index === 0, isNext:!current && index === 0 }]));
    return { current, activeOrders, pending, unresolved, next:current || pending[0] || null, positions, reference };
  }

  function queueDistanceLabel(value) {
    return Number.isFinite(value) ? (value < 1 ? `${Math.max(1, Math.round(value * 1000))} m` : `${value.toFixed(1).replace('.', ',')} km`) : 'distância pendente';
  }

  function persistQueueStarted() {
    state.queueStarted = true;
    if (state.session) {
      state.session.deliveryQueueStarted = true;
      try { localStorage.setItem(SESSION_KEY, JSON.stringify(state.session)); } catch (_) {}
    }
  }

  async function hashText(value) {
    const source = String(value || '');
    if (window.crypto?.subtle && window.TextEncoder) {
      const buffer = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
      return Array.from(new Uint8Array(buffer)).map(byte => byte.toString(16).padStart(2, '0')).join('');
    }
    let hash = 2166136261;
    for (let index = 0; index < source.length; index++) { hash ^= source.charCodeAt(index); hash = Math.imul(hash, 16777619); }
    return `fallback_${(hash >>> 0).toString(16)}`;
  }

  function codePayload(orderId, code) { return `brasa-delivery-code-v${CODE_VERSION}:${String(orderId)}:${String(code)}`; }
  async function deliveryCodeHash(orderId, code) { return hashText(codePayload(orderId, code)); }

  function allMotoboys() { return Array.isArray(window.motoboys) ? window.motoboys : []; }
  function findMotoboyByCredentials(phone, name) {
    const phoneKey = normalizePhone(phone);
    const nameKey = normalizeName(name);
    if (!phoneKey || !nameKey) return null;
    return allMotoboys().find(item => item.active !== false && normalizePhone(item.phoneNormalized || item.phone) === phoneKey && normalizeName(item.loginNameNormalized || item.name) === nameKey) || null;
  }

  function hideLegacyInterface() {
    document.body.classList.add('motoboy-mode');
    document.querySelectorAll('.modal.open').forEach(modal => modal.classList.remove('open'));
    const app = byId('app');
    if (app) app.setAttribute('aria-hidden', 'true');
    const shell = byId('motoboyApp');
    if (shell) { shell.hidden = false; shell.removeAttribute('aria-hidden'); }
  }

  function exposeMotoboySession(motoboy) {
    const automaticStatus = motoboy.activeOrderId ? 'entrega' : 'disponivel';
    const session = {
      id: String(motoboy.id), uid: String(motoboy.id), motoboyId: String(motoboy.id),
      name: String(motoboy.name || 'Entregador'), phone: String(motoboy.phone || ''),
      isMotoboy: true, isAdmin: false, status: automaticStatus, deliveryQueueStarted: Boolean(motoboy.deliveryQueueStarted || motoboy.activeOrderId)
    };
    state.presenceStatus = automaticStatus;
    state.session = session;
    state.queueStarted = Boolean(session.deliveryQueueStarted);
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    window.__motoboySession = session;
    return session;
  }

  function stopLocationWatch() {
    if (state.locationWatchId !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(state.locationWatchId);
    }
    state.locationWatchId = null;
    state.watchingOrderId = null;
  }

  async function waitForMotoboyFirebase(timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (window.db && window.updateDoc && window.doc) return true;
      await new Promise(resolve => window.setTimeout(resolve, 80));
    }
    return Boolean(window.db && window.updateDoc && window.doc);
  }

  async function syncMotoboyPresence(mode = 'online') {
    if (!state.session || !window.db || !window.updateDoc || !window.doc) return false;
    if (state.presenceWritePending) {
      if (mode === 'offline') {
        try { await state.presenceWritePromise; } catch (_) {}
        return syncMotoboyPresence('offline');
      }
      if (!state.presenceRetryTimer) state.presenceRetryTimer = window.setTimeout(() => { state.presenceRetryTimer = null; reconcileMotoboyPresence(); }, 60);
      return false;
    }
    const changedAt = new Date().toISOString();
    const activeOrder = state.orders.find(order => isDeliveryActive(order));
    const status = mode === 'offline' ? 'offline' : activeOrder ? 'entrega' : 'disponivel';
    const payload = { status, isOnline: mode !== 'offline', presence: mode === 'offline' ? 'offline' : 'online', lastSeenAt: changedAt };
    payload.activeOrderId = mode === 'online' && activeOrder ? String(activeOrder.id) : '';
    state.presenceWritePending = true;
    const writePromise = (async () => {
      let committed = false;
      try {
        await window.updateDoc(window.doc(window.db, 'motoboys', state.session.motoboyId), payload);
        committed = true;
        state.session.status = status;
        state.presenceStatus = status;
        const local = allMotoboys().find(item => String(item.id) === String(state.session.motoboyId));
        if (local) Object.assign(local, payload);
        window.motoboys = allMotoboys();
        try { localStorage.setItem(SESSION_KEY, JSON.stringify(state.session)); } catch (_) {}
        return true;
      } catch (error) {
        console.warn('Não foi possível sincronizar a presença do motoboy:', error);
        return false;
      } finally {
        state.presenceWritePending = false;
        state.presenceWritePromise = null;
        if (committed && mode === 'online' && state.session && !state.leaving) {
          const desired = state.orders.some(order => isDeliveryActive(order)) ? 'entrega' : 'disponivel';
          if (desired !== state.presenceStatus && !state.presenceRetryTimer) state.presenceRetryTimer = window.setTimeout(() => { state.presenceRetryTimer = null; reconcileMotoboyPresence(); }, 60);
        }
      }
    })();
    state.presenceWritePromise = writePromise;
    return writePromise;
  }

  function stopMotoboyPresenceHeartbeat() {
    if (state.presenceTimer) window.clearInterval(state.presenceTimer);
    if (state.presenceRetryTimer) window.clearTimeout(state.presenceRetryTimer);
    state.presenceTimer = null;
    state.presenceRetryTimer = null;
  }

  async function startMotoboyPresenceHeartbeat() {
    stopMotoboyPresenceHeartbeat();
    const firebaseReady = await waitForMotoboyFirebase();
    if (firebaseReady && state.session && !state.leaving) {
      await syncMotoboyPresence('online');
    } else if (state.session && !state.leaving) {
      setNotice('A conexão com o sistema ainda não confirmou sua presença. Tente atualizar a página.', 'warning');
    }
    if (!state.session || state.leaving) return;
    state.presenceTimer = window.setInterval(() => syncMotoboyPresence('online'), 45000);
  }

  function reconcileMotoboyPresence(source = state.orders) {
    if (!state.session) return;
    const desired = (Array.isArray(source) ? source : []).some(order => isDeliveryActive(order)) ? 'entrega' : 'disponivel';
    if (state.presenceStatus !== desired || state.session.status !== desired) syncMotoboyPresence('online');
  }

  function detachOrderListener() {
    if (typeof state.unsubscribe === 'function') state.unsubscribe();
    state.unsubscribe = null;
  }

  async function leaveMotoboyMode() {
    if (state.leaving) return;
    state.leaving = true;
    stopMotoboyPresenceHeartbeat();
    await syncMotoboyPresence('offline');
    stopLocationWatch();
    detachOrderListener();
    state.session = null;
    state.orders = [];
    localStorage.removeItem(SESSION_KEY);
    window.__motoboySession = null;
    document.body.classList.remove('motoboy-mode');
    const shell = byId('motoboyApp');
    if (shell) { shell.hidden = true; shell.setAttribute('aria-hidden', 'true'); }
    const app = byId('app');
    if (app) app.removeAttribute('aria-hidden');
    window.location.reload();
  }

  window.addEventListener('pagehide', () => {
    if (!state.session || state.leaving) return;
    state.leaving = true;
    stopMotoboyPresenceHeartbeat();
    syncMotoboyPresence('offline');
  });

  function storePositionLocally(orderId, position) {
    const coords = position?.coords;
    if (!coords) return;
    state.lastLocation = { latitude: Number(coords.latitude), longitude: Number(coords.longitude), accuracy: Number(coords.accuracy) || null, updatedAt: new Date().toISOString() };
    const order = state.orders.find(item => String(item.id) === String(orderId));
    if (order) {
      order.motoboyLocation = state.lastLocation;
      order.motoboyLastSeenAt = state.lastLocation.updatedAt;
      order.locationSharing = 'active';
      const history = Array.isArray(order.motoboyLocationHistory) ? order.motoboyLocationHistory : [];
      const previous = history[history.length - 1];
      if (!previous || distanceKm(previous, state.lastLocation) >= 0.02 || dateMs(state.lastLocation.updatedAt) - dateMs(previous.updatedAt) >= 60000) {
        order.motoboyLocationHistory = [...history, state.lastLocation].slice(-120);
      }
    }
    renderDashboard();
    window.refreshLiveDeliveryMaps?.();
  }

  const DELIVERY_APPROACH_APPEAR_METERS = 100;
  const DELIVERY_APPROACH_FINAL_METERS = 50;

  function distanceKm(a, b) {
    if (!a || !b) return Infinity;
    const rad = value => value * Math.PI / 180;
    const earth = 6371;
    const dLat = rad(b.latitude - a.latitude); const dLon = rad(b.longitude - a.longitude);
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
    return earth * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
  }

  function deliveryApproachState(location, destination) {
    const rawMeters = location && destination ? distanceKm(location, destination) * 1000 : Infinity;
    const meters = Number.isFinite(rawMeters) ? Math.max(0, Math.round(rawMeters)) : null;
    const active = meters !== null && meters <= DELIVERY_APPROACH_APPEAR_METERS;
    const final = active && meters <= DELIVERY_APPROACH_FINAL_METERS;
    return { meters, active, final, label: final ? 'Chegando agora' : active ? 'Aproximação final' : '' };
  }

  function coordinatePoint(latitude, longitude, extra = {}) {
    const lat = Number(latitude); const lng = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
    return { latitude: lat, longitude: lng, ...extra };
  }

  function directDestination(order) {
    return coordinatePoint(
      order?.deliveryLatitude ?? order?.destinationLatitude ?? order?.customerLatitude,
      order?.deliveryLongitude ?? order?.destinationLongitude ?? order?.customerLongitude,
      { source: 'order' }
    );
  }

  function locationFromOrder(order) {
    return coordinatePoint(order?.motoboyLocation?.latitude, order?.motoboyLocation?.longitude, {
      accuracy: order?.motoboyLocation?.accuracy, updatedAt: order?.motoboyLocation?.updatedAt, source: 'rider'
    });
  }

  function ensureLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    if (state.leafletPromise) return state.leafletPromise;
    const loadCss = () => new Promise((resolve, reject) => {
      let link = document.querySelector('link[data-brasa-leaflet-css]');
      if (link?.sheet) { resolve(); return; }
      if (!link) {
        link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        link.dataset.brasaLeafletCss = '1';
      }
      link.addEventListener('load', resolve, { once: true });
      link.addEventListener('error', () => reject(new Error('Não foi possível carregar os estilos do mapa.')), { once: true });
      if (!link.isConnected) document.head.appendChild(link);
    });
    state.leafletPromise = loadCss().then(() => new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-brasa-leaflet]');
      if (existing) {
        existing.addEventListener('load', () => resolve(window.L), { once: true });
        existing.addEventListener('error', () => reject(new Error('Não foi possível carregar o mapa.')), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      script.async = true;
      script.dataset.brasaLeaflet = '1';
      script.onload = () => window.L ? resolve(window.L) : reject(new Error('Biblioteca do mapa indisponível.'));
      script.onerror = () => reject(new Error('Não foi possível carregar o mapa.'));
      document.head.appendChild(script);
    })).catch(error => { state.leafletPromise = null; throw error; });
    return state.leafletPromise;
  }

  async function resolveDestination(order) {
    const direct = directDestination(order);
    if (direct) return direct;
    const address = String(order?.address || order?.deliveryAddress || '').trim();
    if (!address || address.length < 8 || typeof window.geocodeAddress !== 'function') return null;
    const key = address.toLowerCase();
    if (state.destinationGeocodes.has(key)) return state.destinationGeocodes.get(key);
    try {
      const result = await window.geocodeAddress(address);
      const destination = coordinatePoint(result?.lat, result?.lng, { source: 'geocoded' });
      state.destinationGeocodes.set(key, destination);
      return destination;
    } catch (error) {
      state.destinationGeocodes.set(key, null);
      return null;
    }
  }

  const MOTOBOY_MAP_ICON_DATA = 'data:image/png;base64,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';

  function mapIcon(L, kind, symbol) {
    const content = kind === 'rider'
      ? `<img src="${MOTOBOY_MAP_ICON_DATA}" alt="" aria-hidden="true">`
      : kind === 'customer'
        ? '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 4C14.6 4 8 10.6 8 19.6 8 30.5 24 44 24 44s16-13.5 16-24.4C40 10.6 33.4 4 24 4Zm0 22a7 7 0 1 1 0-14 7 7 0 0 1 0 14Z"/></svg>'
        : '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 21 12 12h24l4 9v13H8V21Zm7-5-2 5h22l-2-5H15Zm-3 12h8v-4h-8v4Zm16 0h8v-4h-8v4Z"/></svg>';
    const size = kind === 'rider' ? 72 : 38;
    const anchor = size / 2;
    return L.divIcon({ className: 'live-delivery-map-icon', html: `<div class="live-delivery-map-marker ${kind}" aria-hidden="true"><span class="live-delivery-map-marker-core">${content}</span></div>`, iconSize: [size, size], iconAnchor: [anchor, anchor], popupAnchor: [0, -anchor] });
  }

  async function resolveRoadRoute(start, end) {
    if (!start || !end) return null;
    const url = `https://router.project-osrm.org/route/v1/driving/${encodeURIComponent(start.longitude)},${encodeURIComponent(start.latitude)};${encodeURIComponent(end.longitude)},${encodeURIComponent(end.latitude)}?overview=full&geometries=geojson`;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeout = window.setTimeout(() => controller?.abort(), 5000);
    try {
      const response = await fetch(url, controller ? { signal: controller.signal } : undefined);
      if (!response.ok) return null;
      const data = await response.json();
      const coordinates = data?.routes?.[0]?.geometry?.coordinates;
      if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
      return coordinates.map(pair => coordinatePoint(pair?.[1], pair?.[0])).filter(Boolean).map(point => [point.latitude, point.longitude]);
    } catch (_) {
      return null;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  function remainingRoutePoints(source, rider) {
    const route = (Array.isArray(source) ? source : []).map(point => {
      if (Array.isArray(point)) return coordinatePoint(point[0], point[1]);
      return coordinatePoint(point?.lat ?? point?.latitude, point?.lng ?? point?.longitude);
    }).filter(Boolean);
    if (!rider || route.length < 2) return route.map(point => [point.latitude, point.longitude]);
    let nearestIndex = 0;
    let nearestDistance = Infinity;
    route.forEach((point, index) => {
      const distance = distanceKm(point, rider);
      if (distance < nearestDistance) { nearestDistance = distance; nearestIndex = index; }
    });
    const remaining = route.slice(Math.min(nearestIndex + 1, route.length - 1));
    return [[rider.latitude, rider.longitude], ...remaining.map(point => [point.latitude, point.longitude])];
  }

  function applyRouteLine(entry, L, points, style) {
    if (!entry?.map || !L || !Array.isArray(points) || points.length < 2) return null;
    if (!entry.routeLine) {
      entry.routeLine = L.polyline(points, { ...style, className: 'live-delivery-route-line' }).addTo(entry.map);
      return entry.routeLine;
    }
    try {
      entry.routeLine.setStyle({ ...style, opacity: Math.max(0.72, Number(style.opacity || 1) * 0.82) });
      entry.routeLine.setLatLngs(points);
      window.requestAnimationFrame?.(() => { try { entry.routeLine?.setStyle({ ...style }); } catch (_) {} });
    } catch (_) {
      try { entry.routeLine.setLatLngs(points); entry.routeLine.setStyle(style); } catch (_) {}
    }
    return entry.routeLine;
  }

  function mapStatus(containerId, message, kind = '') {
    const container = byId(containerId);
    const node = container?.closest('.live-delivery-map-panel')?.querySelector('[data-live-map-status]');
    if (node) { node.textContent = message; node.className = `live-delivery-map-status${kind ? ` ${kind}` : ''}`; }
  }

  async function renderLiveDeliveryMap(containerId, order, audience = 'customer') {
    const container = byId(containerId);
    if (!container || !order) return;
    const store = typeof window.getRestaurantLocation === 'function' ? window.getRestaurantLocation() : null;
    const rider = locationFromOrder(order);
    const destination = directDestination(order);
    if (!destination && !container.dataset.destinationLookupStarted) {
      container.dataset.destinationLookupStarted = '1';
      resolveDestination(order).then(result => { if (result) renderLiveDeliveryMap(containerId, order, audience); });
    }
    let L;
    try { L = await ensureLeaflet(); } catch (error) { mapStatus(containerId, error.message || 'Mapa indisponível.', 'error'); return; }
    const resolvedDestination = destination || await resolveDestination(order);
    const points = [store, resolvedDestination, rider].filter(Boolean);
    if (!points.length) { mapStatus(containerId, 'A geolocalização da loja ainda não está configurada.', 'warning'); return; }
    let entry = state.liveMaps.get(containerId);
    const attachedContainer = entry?.map && typeof entry.map.getContainer === 'function' ? entry.map.getContainer() : null;
    if (entry && attachedContainer !== container) {
      try { entry.map.remove(); } catch (_) {}
      state.liveMaps.delete(containerId);
      entry = null;
    }
    if (!entry) {
      entry = { map: L.map(container, { zoomControl: true, attributionControl: true }), markers: {}, routeLine: null, routeKey: '', routePromiseKey: '', routeUnavailableKey: '', trailLine: null, approachLine: null, fittedKey: '', lastRider: null };
      L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', { maxZoom: 20, subdomains: 'abcd', detectRetina: true, attribution: '&copy; OpenStreetMap contributors &copy; CARTO' }).addTo(entry.map);
      state.liveMaps.set(containerId, entry);
      entry.map.on('dragend', () => {
        const focus = entry.lastRider;
        if (focus && state.liveMaps.get(containerId) === entry) entry.map.setView([focus.latitude, focus.longitude], 16, { animate: true, duration: .2 });
      });
    }
    const upsertMarker = (key, point, kind, symbol, popup) => {
      if (!point) { if (entry.markers[key]) { entry.map.removeLayer(entry.markers[key]); delete entry.markers[key]; } return; }
      if (!entry.markers[key]) entry.markers[key] = L.marker([point.latitude, point.longitude], { icon: mapIcon(L, kind, symbol) }).addTo(entry.map);
      else entry.markers[key].setLatLng([point.latitude, point.longitude]);
      if (popup) entry.markers[key].bindPopup(popup);
    };
    upsertMarker('store', store, 'store', '▣', `<strong>${esc(store?.name || 'Loja')}</strong><br>${esc(store?.address || 'Origem da entrega')}`);
    upsertMarker('customer', resolvedDestination, 'customer', '●', `<strong>Destino</strong><br>${esc(order.address || order.deliveryAddress || 'Endereço do cliente')}`);
    upsertMarker('rider', rider, 'rider', '🏍', `<strong>${esc(order.motoboyName || 'Motoboy')}</strong><br>${rider?.updatedAt ? `Atualizado às ${new Date(dateMs(rider.updatedAt)).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}` : 'Posição atual'}`);
    const isCustomerRoute = audience === 'customer';
    const routeStart = rider || null;
    const guidePoints = routeStart && resolvedDestination ? [[routeStart.latitude, routeStart.longitude], [resolvedDestination.latitude, resolvedDestination.longitude]] : [];
    const guideStyle = isCustomerRoute ? { color: '#2f66ff', weight: 8, opacity: .96, lineCap: 'round', lineJoin: 'round' } : { color: '#4676e8', weight: 6, opacity: .84, lineCap: 'round', lineJoin: 'round' };
    const routeKey = resolvedDestination ? `${resolvedDestination.latitude},${resolvedDestination.longitude}` : '';
    entry.lastRider = rider;
    if (guidePoints.length) {
      const cachedRoute = state.routeCache.get(routeKey);
      if (cachedRoute?.points?.length >= 2) {
        const visibleRoutePoints = remainingRoutePoints(cachedRoute.points, rider);
        applyRouteLine(entry, L, visibleRoutePoints, guideStyle);
        entry.routeKey = routeKey;
        entry.routeUnavailableKey = '';
      } else if (cachedRoute?.failed) {
        entry.routeUnavailableKey = routeKey;
      } else if (entry.routePromiseKey !== routeKey) {
        const hadRouteLine = Boolean(entry.routeLine);
        entry.routePromiseKey = routeKey;
        entry.routeUnavailableKey = '';
        mapStatus(containerId, hadRouteLine ? 'Atualizando a rota pelas ruas…' : 'Calculando a rota pelas ruas…', 'loading');
        let routePromise = cachedRoute?.promise;
        if (!routePromise) {
          routePromise = resolveRoadRoute(routeStart, resolvedDestination);
          state.routeCache.set(routeKey, { promise: routePromise, points: null, failed: false });
          routePromise.then(routePoints => {
            const cache = state.routeCache.get(routeKey);
            if (cache) { cache.promise = null; cache.points = routePoints?.length >= 2 ? routePoints : null; cache.failed = !(routePoints?.length >= 2); }
          }).catch(() => {
            const cache = state.routeCache.get(routeKey);
            if (cache) { cache.promise = null; cache.points = null; cache.failed = true; }
          });
        }
        routePromise.then(() => {
          const current = state.liveMaps.get(containerId);
          if (!current || current !== entry || byId(containerId) !== container || entry.routePromiseKey !== routeKey) return;
          entry.routePromiseKey = '';
          renderLiveDeliveryMap(containerId, order, audience);
        });
      }
    } else if (entry.routeLine) { entry.map.removeLayer(entry.routeLine); entry.routeLine = null; entry.routeKey = ''; entry.routePromiseKey = ''; entry.routeUnavailableKey = ''; }
    if (entry.trailLine) { entry.map.removeLayer(entry.trailLine); entry.trailLine = null; }
    const approach = deliveryApproachState(rider, resolvedDestination);
    const approachPoints = isCustomerRoute && approach.active && rider && resolvedDestination ? [[rider.latitude, rider.longitude], [resolvedDestination.latitude, resolvedDestination.longitude]] : [];
    const approachStyle = { color: approach.final ? '#0b46c2' : '#2f66ff', weight: approach.final ? 13 : 10, opacity: .98, lineCap: 'round', lineJoin: 'round', dashArray: approach.final ? undefined : '14 9' };
    if (approachPoints.length >= 2) {
      if (!entry.approachLine) entry.approachLine = L.polyline(approachPoints, approachStyle).addTo(entry.map); else { entry.approachLine.setLatLngs(approachPoints); entry.approachLine.setStyle(approachStyle); }
    } else if (entry.approachLine) { entry.map.removeLayer(entry.approachLine); entry.approachLine = null; }
    const focusPoint = rider || resolvedDestination || store;
    const focusKey = focusPoint ? `${focusPoint.latitude},${focusPoint.longitude}` : '';
    if (focusPoint && (rider || entry.fittedKey !== focusKey)) {
      entry.map.setView([focusPoint.latitude, focusPoint.longitude], rider ? 16 : 14, { animate: false });
      entry.fittedKey = focusKey;
    }
    window.setTimeout(() => entry.map.invalidateSize(), 40);
    const panel = container.closest('.live-delivery-map-panel');
    const routeCacheState = guidePoints.length ? state.routeCache.get(routeKey) : null;
    const routeLoading = Boolean(guidePoints.length && (entry.routePromiseKey === routeKey || routeCacheState?.promise));
    const routeUnavailable = Boolean(guidePoints.length && entry.routeUnavailableKey === routeKey && !entry.routeLine);
    const liveText = routeLoading ? (entry.routeLine ? 'Atualizando a rota pelas ruas…' : 'Calculando a rota pelas ruas…') : routeUnavailable ? 'Não foi possível calcular a rota pelas ruas. Os marcadores continuam visíveis.' : isCustomerRoute && approach.active ? `${approach.label}: ${approach.meters} m do endereço.` : rider?.updatedAt ? `Posição do motoboy atualizada às ${new Date(dateMs(rider.updatedAt)).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}.` : 'Aguardando a primeira posição do motoboy.';
    mapStatus(containerId, store ? liveText : 'Configure a geolocalização da loja para completar o mapa.', store ? (routeUnavailable ? 'warning' : '') : 'warning');
    if (panel) panel.dataset.liveMapReady = '1';
  }

  function refreshLiveDeliveryMaps(orderSource = null) {
    const sourceOrders = Array.isArray(orderSource) ? orderSource : (Array.isArray(window.orders) ? window.orders : state.orders);
    state.liveMaps.forEach((entry, containerId) => {
      const currentContainer = byId(containerId);
      const attachedContainer = entry?.map && typeof entry.map.getContainer === 'function' ? entry.map.getContainer() : null;
      if (!currentContainer || attachedContainer !== currentContainer) {
        try { entry.map.remove(); } catch (_) {}
        state.liveMaps.delete(containerId);
      }
    });
    document.querySelectorAll('[data-live-map-order]').forEach(container => {
      const order = sourceOrders.find(item => String(item.id) === String(container.dataset.liveMapOrder));
      if (order) renderLiveDeliveryMap(container.id, order, container.dataset.liveMapAudience || 'customer');
    });
  }
  function restoreLiveMapFullscreenState() {
    const targetId = state.fullscreenMapTarget;
    document.querySelectorAll('.live-delivery-map-panel.is-map-fullscreen').forEach(panel => {
      const escapeId = window.CSS?.escape ? window.CSS.escape(targetId) : String(targetId).replace(/[^a-zA-Z0-9_-]/g, '\\$&');
      if (!targetId || !panel.querySelector(`#${escapeId}`)) panel.classList.remove('is-map-fullscreen');
    });
    if (!targetId) { document.body.classList.remove('live-map-fullscreen'); return false; }
    const target = byId(targetId);
    const panel = target?.closest('[data-live-map-panel]');
    if (!target || !panel) { state.fullscreenMapTarget = ''; document.body.classList.remove('live-map-fullscreen'); return false; }
    panel.classList.add('is-map-fullscreen');
    document.body.classList.add('live-map-fullscreen');
    window.setTimeout(() => { const entry = state.liveMaps.get(targetId); if (entry?.map) entry.map.invalidateSize({animate:true}); }, 90);
    return true;
  }
  function setLiveMapFullscreen(containerId, shouldExpand) {
    const target = containerId ? byId(containerId) : null;
    const panel = target?.closest('[data-live-map-panel]');
    if (shouldExpand && (!target || !panel)) return false;
    if (shouldExpand) state.fullscreenMapTarget = String(containerId);
    else if (!containerId || state.fullscreenMapTarget === String(containerId)) state.fullscreenMapTarget = '';
    document.querySelectorAll('.live-delivery-map-panel.is-map-fullscreen').forEach(item => item.classList.remove('is-map-fullscreen'));
    const activeTarget = state.fullscreenMapTarget ? byId(state.fullscreenMapTarget) : null;
    const activePanel = activeTarget?.closest('[data-live-map-panel]');
    if (activePanel) { activePanel.classList.add('is-map-fullscreen'); document.body.classList.add('live-map-fullscreen'); }
    else document.body.classList.remove('live-map-fullscreen');
    window.setTimeout(() => { const entry = state.liveMaps.get(state.fullscreenMapTarget || String(containerId || '')); if (entry?.map) entry.map.invalidateSize({animate:true}); }, 90);
    return true;
  }
  function setupLiveMapControls() {
    if (document.body.dataset.liveMapControlsBound === '1') return;
    document.body.dataset.liveMapControlsBound = '1';
    document.addEventListener('click', event => {
      const button = event.target.closest('[data-live-map-toggle]');
      if (!button) return;
      event.preventDefault(); event.stopPropagation();
      setLiveMapFullscreen(button.dataset.liveMapTarget || '', button.dataset.liveMapToggle === 'expand');
    }, true);
  }
  window.restoreLiveMapFullscreenState = restoreLiveMapFullscreenState;
  window.setLiveMapFullscreen = setLiveMapFullscreen;

  function focusLiveDeliveryMap(containerId, order) {
    const entry = state.liveMaps.get(containerId);
    if (!entry?.map || !window.L) return false;
    const destination = directDestination(order);
    const rider = locationFromOrder(order);
    const store = typeof window.getRestaurantLocation === 'function' ? window.getRestaurantLocation() : null;
    const focus = rider || destination || store;
    if (focus) entry.map.setView([focus.latitude, focus.longitude], rider ? 16 : 14, { animate: true, duration: .25 });
    entry.lastRider = rider;
    entry.map.invalidateSize();
    return true;
  }
  window.renderLiveDeliveryMap = renderLiveDeliveryMap;
  window.refreshLiveDeliveryMaps = refreshLiveDeliveryMaps;
  window.focusLiveDeliveryMap = focusLiveDeliveryMap;

  async function persistPosition(orderId, position, force = false) {
    if (!state.session || !position?.coords || !window.db || !window.updateDoc) return;
    const coords = position.coords;
    const next = { latitude: Number(coords.latitude), longitude: Number(coords.longitude), accuracy: Number(coords.accuracy) || null, updatedAt: new Date().toISOString() };
    const now = Date.now();
    if (!force && now - state.lastLocationWriteAt < 15000 && distanceKm(state.lastLocation, next) < 0.05) {
      storePositionLocally(orderId, position);
      return;
    }
    state.lastLocationWriteAt = now;
    state.lastLocation = next;
    storePositionLocally(orderId, position);
    const order = state.orders.find(item => String(item.id) === String(orderId));
    try {
      await window.updateDoc(window.doc(window.db, 'orders', String(orderId)), {
        motoboyLocation: next,
        motoboyLocationHistory: Array.isArray(order?.motoboyLocationHistory) && order.motoboyLocationHistory.length ? order.motoboyLocationHistory : [next],
        motoboyLastSeenAt: next.updatedAt,
        locationSharing: 'active',
        updatedAt: next.updatedAt
      });
      // A posição do entregador precisa existir também no registro compartilhado
      // de `motoboys`; o mapa administrativo não depende de uma corrida específica.
      await window.updateDoc(window.doc(window.db, 'motoboys', state.session.motoboyId), {
        location: next,
        motoboyLocation: next,
        lastLatitude: next.latitude,
        lastLongitude: next.longitude,
        lastLocationAt: next.updatedAt,
        lastSeenAt: next.updatedAt,
        isOnline: true,
        presence: 'online',
        status: 'entrega',
        updatedAt: next.updatedAt
      });
      const label = byId('motoLastLocation'); if (label) label.textContent = new Date(next.updatedAt).toLocaleTimeString('pt-BR', {hour:'2-digit',minute:'2-digit'});
      const hint = byId('motoLastLocationHint'); if (hint) hint.textContent = 'Compartilhando com o cliente';
    } catch (error) {
      setNotice('A posição foi obtida, mas não pôde ser sincronizada. Confira sua conexão.', 'warning');
      console.warn('Falha ao sincronizar localização do entregador:', error);
    }
  }

  function startLocationWatch(orderId) {
    stopLocationWatch();
    if (!navigator.geolocation || !window.isSecureContext) {
      state.locationError = 'O navegador exige HTTPS e permissão para compartilhar a localização.';
      const hint = byId('motoLastLocationHint'); if (hint) hint.textContent = 'Localização indisponível';
      return false;
    }
    state.watchingOrderId = String(orderId);
    state.locationWatchId = navigator.geolocation.watchPosition(
      position => persistPosition(orderId, position),
      error => {
        state.locationError = error?.code === 1 ? 'Permissão de localização negada. A entrega continua com atualização manual.' : 'A localização ficou indisponível; o status da entrega continua ativo.';
        const hint = byId('motoLastLocationHint'); if (hint) hint.textContent = 'Compartilhamento interrompido';
        renderDashboard();
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
    );
    return true;
  }

  function getPositionOnce() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation || !window.isSecureContext) { reject(new Error('A localização exige uma página HTTPS e permissão do navegador.')); return; }
      navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 });
    });
  }

  async function acceptDelivery(orderId, requestLocation = true) {
    if (state.processing || state.queueAdvancing) return;
    const order = state.orders.find(item => String(item.id) === String(orderId));
    if (!order || normalizedStatus(order.status) !== 'ready_for_delivery') return;
    const queue = deliveryQueueSnapshot();
    state.queueActivationBlockedId = null;
    if (queue.current && String(queue.current.id) !== String(orderId)) { setNotice('Finalize o percurso atual antes de iniciar outro pedido.', 'warning'); return; }
    if (!queue.current && queue.next && String(queue.next.id) !== String(orderId)) { setNotice(`O próximo pedido é o #${String(queue.next.orderNumber || queue.next.id).slice(0, 14)} (${queueDistanceLabel(queue.positions.get(String(queue.next.id))?.distanceKm)}).`, 'warning'); return; }
    state.processing = true; state.locationError = ''; state.manualAcceptOrderId = null; renderDashboard();
    let position = null;
    if (requestLocation) {
      try { position = await getPositionOnce(); }
      catch (error) {
        state.locationError = error?.message || 'Não foi possível autorizar a localização.';
        state.manualAcceptOrderId = String(orderId);
        state.processing = false;
        setNotice('A entrega está disponível. Você pode aceitar sem localização ou tentar novamente.', 'warning');
        renderDashboard();
        return;
      }
    }
    try {
      const changedAt = new Date().toISOString();
      const code = getDeliveryCode(order);
      const patch = {
        status: 'out_for_delivery',
        motoboyId: state.session.motoboyId,
        motoboyName: state.session.name,
        deliveryAcceptedAt: changedAt,
        outForDeliveryAt: order.outForDeliveryAt || changedAt,
        locationSharing: position ? 'active' : 'unavailable',
        deliveryCodeHash: order.deliveryCodeVersion === CODE_VERSION && order.deliveryCodeHash ? order.deliveryCodeHash : await deliveryCodeHash(order.id, code),
        deliveryCodeVersion: CODE_VERSION,
        deliveryQueueStatus: 'active',
        deliveryQueuePosition: 1,
        deliveryOffer: { ...(order.deliveryOffer || {}), status:'accepted', motoboyId:state.session.motoboyId, acceptedAt:changedAt },
        customerNotification: { type:'motoboy_accepted', title:'Entregador a caminho', message:`${state.session.name} aceitou a entrega e está a caminho. Guarde o código de confirmação de ${CODE_DIGITS} dígitos exibido no seu perfil.`, createdAt:changedAt, read:false },
        updatedAt: changedAt
      };
      if (position?.coords) {
        patch.motoboyLocation = { latitude:Number(position.coords.latitude), longitude:Number(position.coords.longitude), accuracy:Number(position.coords.accuracy) || null, updatedAt:changedAt };
        patch.motoboyLocationHistory = [patch.motoboyLocation];
      }
      await window.updateDoc(window.doc(window.db, 'orders', String(orderId)), patch);
      if (window.updateDoc && window.doc) await window.updateDoc(window.doc(window.db, 'motoboys', state.session.motoboyId), { status:'entrega', isOnline:true, presence:'online', activeOrderId:String(orderId), lastSeenAt:changedAt, lastActiveAt:changedAt });
      Object.assign(order, patch);
      state.queueActiveOrderId = String(orderId);
      state.session.status = 'entrega';
      persistQueueStarted();
      state.processing = false;
      if (position) { storePositionLocally(orderId, position); startLocationWatch(orderId); }
      else { setNotice('Entrega aceita. A localização não está sendo compartilhada; mantenha os status atualizados.', 'warning'); }
      renderDashboard();
    } catch (error) {
      state.processing = false;
      setNotice(`Não foi possível aceitar a entrega${error?.message ? `: ${error.message}` : '.'}`, 'error');
      renderDashboard();
    }
  }

  async function declineDelivery(orderId) {
    if (state.processing || state.queueAdvancing) return;
    const order = state.orders.find(item => String(item.id) === String(orderId));
    if (!order || normalizedStatus(order.status) !== 'ready_for_delivery') return;
    const queue = deliveryQueueSnapshot();
    if (queue.current || (queue.next && String(queue.next.id) !== String(orderId))) { setNotice('A sequência precisa seguir o pedido mais próximo antes de recusar esta oferta.', 'warning'); return; }
    const confirmed = window.confirm('Recusar esta oferta de entrega? A loja poderá selecionar outro entregador.');
    if (!confirmed) return;
    state.processing = true; renderDashboard();
    try {
      const changedAt = new Date().toISOString();
      const patch = { motoboyId:'', motoboyName:'', deliveryQueueStatus:'declined', deliveryOffer:{status:'declined',motoboyId:state.session.motoboyId,declinedAt:changedAt}, deliveryDeclinedAt:changedAt, deliveryDeclineReason:'Entregador recusou a oferta', updatedAt:changedAt };
      await window.updateDoc(window.doc(window.db, 'orders', String(orderId)), patch);
      await window.updateDoc(window.doc(window.db, 'motoboys', state.session.motoboyId), { status:'disponivel', isOnline:true, presence:'online', activeOrderId:'', lastSeenAt:changedAt });
      state.orders = state.orders.filter(item => String(item.id) !== String(orderId));
      state.processing = false; setNotice('Oferta recusada. A loja poderá encaminhar o pedido para outro entregador.'); renderDashboard();
    } catch (error) {
      state.processing = false; setNotice('Não foi possível recusar a oferta. Tente novamente.', 'error'); renderDashboard();
    }
  }

  async function activateNextQueuedDelivery(reason = 'queue') {
    if (state.processing || state.queueAdvancing || !state.session || !state.queueStarted) return false;
    const queue = deliveryQueueSnapshot();
    if (queue.current || !queue.next || normalizedStatus(queue.next.status) !== 'ready_for_delivery') return false;
    const order = queue.next;
    if (state.queueActivationBlockedId === String(order.id)) return false;
    state.queueAdvancing = true;
    const changedAt = new Date().toISOString();
    try {
      const code = getDeliveryCode(order);
      const position = state.lastLocation ? { ...state.lastLocation } : (queue.reference?.source === 'rider' ? { ...queue.reference } : null);
      const patch = {
        status:'out_for_delivery', motoboyId:state.session.motoboyId, motoboyName:state.session.name,
        deliveryAcceptedAt:changedAt, outForDeliveryAt:order.outForDeliveryAt || changedAt,
        locationSharing:position ? 'active' : 'unavailable',
        deliveryCodeHash:order.deliveryCodeVersion === CODE_VERSION && order.deliveryCodeHash ? order.deliveryCodeHash : await deliveryCodeHash(order.id, code),
        deliveryCodeVersion:CODE_VERSION,
        deliveryQueueStatus:'active', deliveryQueuePosition:1, deliveryQueueReason:reason,
        deliveryOffer:{...(order.deliveryOffer || {}), status:'accepted', motoboyId:state.session.motoboyId, acceptedAt:changedAt},
        customerNotification:{type:'motoboy_next_delivery',title:'Próximo pedido em rota',message:`O entregador iniciou o próximo percurso após concluir o pedido anterior.`,createdAt:changedAt,read:false}, updatedAt:changedAt
      };
      if (position) { patch.motoboyLocation = position; patch.motoboyLocationHistory = [position]; }
      await window.updateDoc(window.doc(window.db, 'orders', String(order.id)), patch);
      if (window.updateDoc && window.doc && window.db) await window.updateDoc(window.doc(window.db, 'motoboys', state.session.motoboyId), { status:'entrega', isOnline:true, presence:'online', activeOrderId:String(order.id), lastSeenAt:changedAt, lastActiveAt:changedAt });
      Object.assign(order, patch);
      state.queueActiveOrderId = String(order.id);
      state.queueActivationBlockedId = null;
      state.session.status = 'entrega';
      try { localStorage.setItem(SESSION_KEY, JSON.stringify(state.session)); } catch (_) {}
      state.queueAdvancing = false;
      if (position) { storePositionLocally(order.id, { coords:position }); startLocationWatch(order.id); }
      else setNotice('Próximo pedido liberado. A localização continua aguardando autorização no aparelho.', 'warning');
      setNotice(`Próximo percurso iniciado: pedido #${String(order.orderNumber || order.id).slice(0, 14)} · ${queueDistanceLabel(queue.positions.get(String(order.id))?.distanceKm)}.`, '');
      renderDashboard();
      return true;
    } catch (error) {
      state.queueAdvancing = false;
      state.queueActivationBlockedId = String(order.id);
      setNotice('O próximo pedido foi identificado, mas não pôde ser iniciado automaticamente. Tente aceitar a oferta exibida.', 'warning');
      renderDashboard();
      return false;
    }
  }

  async function setAvailability() {
    setNotice('O status é automático: disponível enquanto sua conta estiver conectada e em entrega durante um pedido ativo.', '');
    return false;
  }

  const cancellationReasonLabels = {
    acidente_ou_problema_de_seguranca: 'Acidente ou problema de segurança',
    problema_com_veiculo: 'Problema com o veículo',
    cliente_nao_localizado: 'Cliente não localizado',
    endereco_inacessivel: 'Endereço inacessível ou incorreto',
    loja_fechada_ou_pedido_indisponivel: 'Loja fechada ou pedido indisponível',
    atraso_operacional: 'Atraso ou impedimento operacional',
    outro: 'Outro motivo'
  };
  function cancellationReasonLabel(value) { return cancellationReasonLabels[String(value || '')] || 'Motivo não informado'; }
  function openCancellationModal(orderId) {
    if (state.processing) return false;
    const order = state.orders.find(item => String(item.id) === String(orderId));
    if (!order || normalizedStatus(order.status) !== 'out_for_delivery' || order.cancellationRequest?.status === 'requested') return false;
    state.cancellationOrderId = String(orderId);
    const modal = byId('motoCancellationModal');
    const hidden = byId('motoCancellationOrderId');
    const summary = byId('motoCancellationOrder');
    const form = byId('motoCancellationForm');
    if (form) form.reset();
    if (hidden) hidden.value = String(orderId);
    if (summary) summary.textContent = `Pedido #${String(order.orderNumber || order.id || '').slice(0, 14)} · ${order.userName || 'Cliente'}`;
    if (modal) { modal.hidden = false; modal.classList.add('open'); modal.setAttribute('aria-hidden', 'false'); }
    window.setTimeout(() => byId('motoCancellationReason')?.focus(), 0);
    return true;
  }
  function closeCancellationModal() {
    const modal = byId('motoCancellationModal');
    if (modal) { modal.classList.remove('open'); modal.hidden = true; modal.setAttribute('aria-hidden', 'true'); }
    state.cancellationOrderId = null;
  }
  async function requestCancellation(orderId) {
    if (state.processing) return false;
    const order = state.orders.find(item => String(item.id) === String(orderId));
    if (!order || normalizedStatus(order.status) !== 'out_for_delivery' || order.cancellationRequest?.status === 'requested') return false;
    const reason = byId('motoCancellationReason')?.value || '';
    const details = (byId('motoCancellationDetails')?.value || '').trim().slice(0, 500);
    if (!reason) { setNotice('Selecione um motivo para solicitar o cancelamento.', 'warning'); return false; }
    state.processing = true;
    const submit = document.querySelector('#motoCancellationForm .cancel-submit');
    if (submit) submit.disabled = true;
    try {
      const changedAt = new Date().toISOString();
      const request = { status:'requested', reason, reasonLabel:cancellationReasonLabel(reason), details, requestedAt:changedAt, motoboyId:String(state.session.motoboyId), motoboyName:state.session.name, motoboyPhone:state.session.phone || '' };
      const patch = { cancellationRequest:request, deliveryCancellationRequestedAt:changedAt, storeNotification:{type:'delivery_cancellation_request',title:'Solicitação de cancelamento',message:`${state.session.name} solicitou o cancelamento do pedido. Motivo: ${request.reasonLabel}.`,createdAt:changedAt,read:false}, updatedAt:changedAt };
      await window.updateDoc(window.doc(window.db, 'orders', String(orderId)), patch);
      Object.assign(order, patch);
      closeCancellationModal();
      state.processing = false;
      setNotice('Solicitação enviada para a loja. Aguarde a análise; o pedido continua ativo até a decisão.', 'warning');
      renderDashboard();
      return true;
    } catch (error) {
      state.processing = false;
      if (submit) submit.disabled = false;
      setNotice('Não foi possível enviar a solicitação. Tente novamente.', 'error');
      console.error('Falha ao solicitar cancelamento da entrega:', error);
      return false;
    }
  }
  async function reviewDeliveryCancellation(orderId, approve) {
    if (!window.currentUser?.isAdmin) { alert('Apenas a loja pode analisar esta solicitação.'); return false; }
    const order = (Array.isArray(window.orders) ? window.orders : []).find(item => String(item.id) === String(orderId));
    const request = order?.cancellationRequest;
    if (!order || request?.status !== 'requested' || (typeof isInternalOrder === 'function' && isInternalOrder(order))) return false;
    const actionLabel = approve ? 'aprovar o cancelamento' : 'manter a entrega ativa';
    if (!window.confirm(`Deseja ${actionLabel} do pedido #${String(order.orderNumber || order.id || '').slice(0, 14)}?`)) return false;
    const changedAt = new Date().toISOString();
    const reviewer = window.currentUser.name || window.currentUser.email || 'Loja';
    const reviewedRequest = { ...request, status:approve ? 'approved' : 'rejected', reviewedAt:changedAt, reviewedBy:String(window.currentUser.id || window.currentUser.uid || 'admin'), reviewedByName:reviewer };
    const patch = approve
      ? { status:'cancelled', cancellationRequest:reviewedRequest, cancellationDecision:'approved', cancellationApprovedAt:changedAt, deliveryQueueStatus:'cancelled', locationSharing:'stopped', motoboyLastSeenAt:changedAt, deliveryOffer:{...(order.deliveryOffer || {}),status:'cancelled',cancelledAt:changedAt}, customerNotification:{type:'delivery_cancelled',title:'Pedido cancelado',message:'A loja aprovou a solicitação de cancelamento da entrega.',createdAt:changedAt,read:false}, updatedAt:changedAt }
      : { cancellationRequest:reviewedRequest, cancellationDecision:'rejected', cancellationRejectedAt:changedAt, storeNotification:{type:'delivery_cancellation_rejected',title:'Cancelamento não aprovado',message:'A loja manteve a entrega ativa. Siga normalmente com o pedido.',createdAt:changedAt,read:false}, customerNotification:{type:'delivery_cancellation_rejected',title:'Entrega mantida',message:'A loja avaliou a solicitação e manteve a entrega ativa.',createdAt:changedAt,read:false}, updatedAt:changedAt };
    try {
      await window.updateDoc(window.doc(window.db, 'orders', String(orderId)), patch);
      Object.assign(order, patch);
      // A aprovação encerra o pedido; a sessão do motoboy é a única responsável pela presença.
      if (approve && (state.watchingOrderId === String(orderId) || state.queueActiveOrderId === String(orderId))) { stopLocationWatch(); state.queueActiveOrderId = null; }
      renderAdminOrders?.();
      renderDashboard?.();
      return true;
    } catch (error) {
      console.error('Falha ao analisar solicitação de cancelamento:', error);
      alert('Não foi possível registrar a decisão. Tente novamente.');
      return false;
    }
  }
  window.openDeliveryCancellation = openCancellationModal;
  window.closeDeliveryCancellation = closeCancellationModal;
  window.approveDeliveryCancellation = orderId => reviewDeliveryCancellation(orderId, true);
  window.rejectDeliveryCancellation = orderId => reviewDeliveryCancellation(orderId, false);

  async function reportIssue(orderId) {
    if (state.processing) return;
    const order = state.orders.find(item => String(item.id) === String(orderId));
    if (!order || !isDeliveryActive(order)) return;
    const message = window.prompt('Descreva a ocorrência para a loja (ex.: endereço fechado, cliente ausente, acidente):');
    if (!message || !message.trim()) return;
    try {
      const changedAt = new Date().toISOString();
      const issue = { message:message.trim().slice(0, 500), createdAt:changedAt, motoboyId:state.session.motoboyId, motoboyName:state.session.name, status:'open' };
      await window.updateDoc(window.doc(window.db, 'orders', String(orderId)), { deliveryIssue:issue, storeNotification:{type:'delivery_issue',title:'Ocorrência na entrega',message:issue.message,createdAt:changedAt,read:false}, updatedAt:changedAt });
      Object.assign(order, { deliveryIssue:issue, storeNotification:issue });
      setNotice('Ocorrência enviada para a loja. Aguarde orientação pelo canal combinado.', 'warning'); renderDashboard();
    } catch (error) { setNotice('Não foi possível avisar a loja agora.', 'error'); }
  }

  async function completeDelivery(orderId, submittedCode) {
    if (state.processing || state.queueAdvancing) return;
    const order = state.orders.find(item => String(item.id) === String(orderId));
    const queue = deliveryQueueSnapshot();
    if (!order || normalizedStatus(order.status) !== 'out_for_delivery') return;
    if (!queue.current || String(queue.current.id) !== String(orderId)) { setNotice('Conclua primeiro o percurso que está ativo.', 'warning'); return; }
    const code = digits(submittedCode);
    if (code.length !== CODE_DIGITS) { setNotice(`Digite exatamente os ${CODE_DIGITS} últimos dígitos informados pelo cliente.`, 'warning'); return; }
    state.processing = true; renderDashboard();
    try {
      const expected = order.deliveryCodeVersion === CODE_VERSION && order.deliveryCodeHash ? order.deliveryCodeHash : await deliveryCodeHash(order.id, getDeliveryCode(order));
      const received = await deliveryCodeHash(order.id, code);
      if (expected !== received) {
        state.processing = false;
        setNotice(`Código incorreto. Peça ao cliente os ${CODE_DIGITS} últimos dígitos do telefone cadastrado.`, 'error');
        renderDashboard();
        return;
      }
            const changedAt = new Date().toISOString();
      const confirmedDeliveryEarning = deliveryEarning(order);
      const patch = { status:'delivered', deliveredAt:changedAt, deliveryCompletedAt:changedAt, deliveryCodeConfirmedAt:changedAt, deliveryEarning:confirmedDeliveryEarning, deliveryEarningStatus:'confirmed', deliveryQueueStatus:'completed', locationSharing:'stopped', motoboyLastSeenAt:changedAt, deliveryOffer:{ ...(order.deliveryOffer || {}), status:'completed', motoboyId:state.session.motoboyId, completedAt:changedAt }, customerNotification:{type:'order_delivered',title:'Pedido entregue',message:'A entrega foi confirmada pelo código de quatro dígitos do cliente.',createdAt:changedAt,read:false}, 
updatedAt:changedAt };
      await window.updateDoc(window.doc(window.db, 'orders', String(orderId)), patch);
      const moto = allMotoboys().find(item => String(item.id) === String(state.session.motoboyId));
      await window.updateDoc(window.doc(window.db, 'motoboys', state.session.motoboyId), { status:'disponivel', isOnline:true, presence:'online', activeOrderId:'', lastSeenAt:changedAt, lastDeliveryAt:changedAt, lastDeliveryEarning:confirmedDeliveryEarning, lastDeliveryEarningAt:changedAt, entregasHoje:Number(moto?.entregasHoje || 0) + 1 });
      Object.assign(order, patch); stopLocationWatch(); state.queueActiveOrderId = null; state.session.status = 'disponivel'; try { localStorage.setItem(SESSION_KEY, JSON.stringify(state.session)); } catch (_) {} state.processing = false; state.locationError = ''; persistQueueStarted(); setNotice('Entrega concluída e registrada com sucesso. Selecionando o próximo destino mais próximo.', ''); renderDashboard();
      await activateNextQueuedDelivery('delivered');
    } catch (error) {
      state.processing = false;
      setNotice(`Não foi possível concluir a entrega${error?.message ? `: ${error.message}` : '.'}`, 'error');
      renderDashboard();
    }
  }

  function navigationTarget(orderOrAddress) {
    if (orderOrAddress && typeof orderOrAddress === 'object') {
      const destination = directDestination(orderOrAddress);
      if (destination) return `${destination.latitude},${destination.longitude}`;
      return String(orderOrAddress.address || orderOrAddress.deliveryAreaName || orderOrAddress.deliveryAddress || '').trim();
    }
    return String(orderOrAddress || '').trim();
  }
  function mapsUrl(orderOrAddress) { return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(navigationTarget(orderOrAddress))}`; }
  function wazeUrl(orderOrAddress) {
    const target = navigationTarget(orderOrAddress);
    const destination = orderOrAddress && typeof orderOrAddress === 'object' ? directDestination(orderOrAddress) : null;
    return destination ? `https://www.waze.com/ul?ll=${encodeURIComponent(`${destination.latitude},${destination.longitude}`)}&navigate=yes` : `https://www.waze.com/ul?q=${encodeURIComponent(target)}&navigate=yes`;
  }
  function externalRouteMarkup(order) {
    return `<a class="moto-button external-route google" href="${esc(mapsUrl(order))}" target="_blank" rel="noopener" aria-label="Abrir destino no Google Maps" title="Abrir destino no Google Maps"><span class="moto-action-icon" aria-hidden="true">⌖</span></a><a class="moto-button external-route waze" href="${esc(wazeUrl(order))}" target="_blank" rel="noopener" aria-label="Abrir destino no Waze" title="Abrir destino no Waze"><span class="moto-action-icon" aria-hidden="true">➤</span></a>`;
  }
  function renderOrderCard(order, queue = deliveryQueueSnapshot()) {
    const status = normalizedStatus(order.status);
    const isOffer = status === 'ready_for_delivery';
    const isCancellationRequested = status === 'cancellation_requested' || order.cancellationRequest?.status === 'requested';
    const isActive = status === 'out_for_delivery' || isCancellationRequested;
    const queueInfo = queue.positions.get(String(order.id)) || {};
    const isQueueCurrent = Boolean(queue.current && String(queue.current.id) === String(order.id));
    const isQueueNext = Boolean(!queue.current && queue.next && String(queue.next.id) === String(order.id));
    const isQueuedBehind = isOffer && !isQueueNext;
    const hasQueueDestination = Boolean(queueOrderDestination(order));
    const statusLabel = isOffer ? (!hasQueueDestination ? 'Endereço aguardando localização' : isQueueNext ? 'Próxima entrega' : 'Aguardando sequência') : isCancellationRequested ? 'Cancelamento em análise' : isActive ? (isQueueCurrent ? 'Em rota' : 'Aguardando sequência') : status === 'delivered' ? 'Concluída' : status === 'cancelled' ? 'Cancelada' : 'Atualização pendente';
    const items = (Array.isArray(order.items) ? order.items : []).map(item => `<li>${esc(item.qty || 1)}x ${esc(item.name || 'Item')} <span>${money(item.totalPrice || (Number(item.price || 0) * Number(item.qty || 1)))}</span></li>`).join('');
    const phoneLink = whatsappUrl(order.userPhone);
    const location = order.motoboyLocation;
    const earning = deliveryEarning(order);
    const locationText = location?.updatedAt ? `Última posição sincronizada às ${new Date(dateMs(location.updatedAt)).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}.` : 'Aguardando a primeira posição.';
    const mapId = window.liveDeliveryMapDomId ? window.liveDeliveryMapDomId('motoboy', order.id) : `live-delivery-map-motoboy-${String(order.id).replace(/[^a-z0-9_-]/gi, '')}`;
    const liveMapMarkup = isActive && isQueueCurrent ? `<section class="live-delivery-map-panel" data-live-map-panel="1"><div class="live-delivery-map-head"><strong>Acompanhamento da entrega</strong><div class="live-delivery-map-head-meta"><span>${isCancellationRequested ? 'Cancelamento em análise' : location ? 'Compartilhamento ativo' : 'Aguardando localização'}</span><div class="live-delivery-map-head-actions"><button type="button" class="live-map-control live-map-expand" data-live-map-toggle="expand" data-live-map-target="${esc(mapId)}" aria-label="Abrir mapa em tela cheia">Tela cheia</button><button type="button" class="live-map-control live-map-minimize" data-live-map-toggle="minimize" data-live-map-target="${esc(mapId)}" aria-label="Minimizar mapa">Fechar</button></div></div></div><div id="${esc(mapId)}" class="live-delivery-map-canvas" data-live-map-order="${esc(order.id)}" data-live-map-audience="motoboy"></div><div class="live-delivery-map-status" data-live-map-status>${isCancellationRequested ? 'A solicitação foi enviada para análise da loja.' : location ? esc(locationText) : 'Autorize a localização para mostrar sua posição no mapa.'}</div><div class="live-delivery-map-legend"><span class="store"><i></i>Loja</span><span class="customer"><i></i>Destino</span><span class="rider"><i></i>Sua posição</span></div></section>` : '';
    const manual = state.manualAcceptOrderId === String(order.id) ? `<div class="moto-error">${esc(state.locationError || 'Não foi possível compartilhar a localização.')}</div><div class="moto-order-actions"><button type="button" class="moto-button" data-action="accept-location" data-order-id="${esc(order.id)}">Tentar novamente</button></div>` : '';
    return `<article class="moto-order-card ${isOffer ? 'offer' : ''} ${isActive ? 'active' : ''}" data-order-id="${esc(order.id)}">
      <div class="moto-order-head"><div><div class="moto-order-number">PEDIDO #${orderNumber(order)}</div><span class="moto-order-status ${isOffer ? 'offer' : isActive ? 'active' : 'done'}">${statusLabel}</span></div><div class="moto-order-total"><small>${status === 'delivered' ? 'Taxa recebida' : 'Sua taxa'}</small>${money(earning)}</div></div>
      <div class="moto-order-meta"><div class="moto-meta-item"><span>Cliente</span><strong>${esc(order.userName || 'Cliente')}</strong></div><div class="moto-meta-item"><span>Contato</span><strong>Comunique-se com a loja</strong></div><div class="moto-meta-item"><span>Destino</span><strong title="${esc(order.address || order.deliveryAreaName || 'Endereço não informado')}">${esc(compactDestination(order.address || order.deliveryAreaName || 'Endereço não informado'))}</strong></div><div class="moto-meta-item"><span>Pagamento</span><strong>${esc(order.paymentMethod || 'Não informado')}</strong></div></div>
      <ul class="moto-item-list">${items || '<li>Itens não informados</li>'}</ul>
      ${isActive ? `<div class="moto-live ${isCancellationRequested ? 'pending' : location ? '' : 'warning'}">${isCancellationRequested ? 'Solicitação de cancelamento enviada. Aguarde a avaliação da loja; a entrega ainda não foi encerrada.' : location ? esc(locationText) : 'A entrega está ativa, mas a localização não foi compartilhada. O cliente continuará recebendo os status da operação.'}</div>` : ''}
      ${liveMapMarkup}
      ${isOffer ? (isQueueNext ? `<div class="moto-queue-next"><strong>Próximo percurso</strong><span>Este é o destino mais próximo da sua posição atual.</span></div><div class="moto-order-actions"><button type="button" class="moto-button primary" data-action="accept-location" data-order-id="${esc(order.id)}">Aceitar e compartilhar localização</button><button type="button" class="moto-button good" data-action="accept-manual" data-order-id="${esc(order.id)}">Aceitar sem compartilhar localização</button><button type="button" class="moto-button" data-action="decline" data-order-id="${esc(order.id)}">Recusar oferta</button>${externalRouteMarkup(order)}</div>${manual}` : `<div class="moto-queue-locked"><strong>${hasQueueDestination ? 'Aguardando sequência' : 'Destino ainda não localizado'}</strong><span>${hasQueueDestination ? `Finalize os pedidos anteriores para liberar este percurso. Posição ${esc(queueInfo.position || '—')} · ${esc(queueDistanceLabel(queueInfo.distanceKm))}.` : 'A loja precisa confirmar um endereço ou coordenada válida antes de liberar este percurso.'}</span></div>`) : ''}
      ${isActive ? `<div class="moto-order-actions">${externalRouteMarkup(order)}<button type="button" class="moto-button moto-icon-action moto-chat-button" data-action="chat" data-order-id="${esc(order.id)}" aria-label="Abrir chat do pedido" title="Abrir chat do pedido"><span class="moto-action-icon" aria-hidden="true">✉</span></button><button type="button" class="moto-button moto-icon-action" data-action="report-issue" data-order-id="${esc(order.id)}" aria-label="Avisar a loja sobre uma ocorrência" title="Avisar a loja sobre uma ocorrência"><span class="moto-action-icon" aria-hidden="true">!</span></button>${isCancellationRequested ? '<button type="button" class="moto-button pending" disabled>Cancelamento em análise</button>' : `<button type="button" class="moto-button moto-icon-action danger" data-action="request-cancel" data-order-id="${esc(order.id)}" aria-label="Solicitar cancelamento do pedido" title="Solicitar cancelamento do pedido"><span class="moto-action-icon" aria-hidden="true">×</span></button>`}</div>${isCancellationRequested ? '' : (isQueueCurrent ? `<form class="moto-code-form" data-action="finish-form" data-order-id="${esc(order.id)}"><label class="moto-visually-hidden" for="delivery-code-${esc(order.id)}">Código de 4 dígitos do cliente</label><input id="delivery-code-${esc(order.id)}" class="moto-code-input" inputmode="numeric" autocomplete="one-time-code" maxlength="4" pattern="[0-9]{4}" placeholder="0000" aria-label="Código de 4 dígitos do cliente" required><button type="submit" class="moto-button moto-icon-action primary" aria-label="Confirmar entrega" title="Confirmar entrega"><span class="moto-action-icon" aria-hidden="true">✓</span></button></form>` : '<div class="moto-queue-locked"><span>Este pedido aguarda a conclusão do percurso atual.</span></div>')}` : ''}
    </article>`;
  }

  function renderDashboard() {
    const shell = byId('motoboyApp');
    if (!shell || !state.session) return;
    const orders = [...state.orders].sort((a,b) => dateMs(b.createdAt) - dateMs(a.createdAt));
    warmQueueDestinations(orders);
    const queue = deliveryQueueSnapshot(orders);
    const offers = orders.filter(order => normalizedStatus(order.status) === 'ready_for_delivery');
    const active = orders.filter(order => isDeliveryActive(order));
    const today = new Date(); today.setHours(0,0,0,0);
    const deliveredOrders = orders.filter(order => normalizedStatus(order.status) === 'delivered');
    const deliveredTodayOrders = deliveredOrders.filter(order => dateMs(order.deliveredAt) >= today.getTime());
    const deliveredToday = deliveredTodayOrders.length;
    const accumulatedEarnings = deliveredOrders.reduce((sum, order) => sum + deliveryEarning(order), 0);
    const todayEarnings = deliveredTodayOrders.reduce((sum, order) => sum + deliveryEarning(order), 0);
    const activeOrder = queue.current;
    if (activeOrder && state.queueActiveOrderId !== String(activeOrder.id)) state.queueActiveOrderId = String(activeOrder.id);
    if (activeOrder && state.watchingOrderId !== String(activeOrder.id) && activeOrder.locationSharing === 'active') startLocationWatch(activeOrder.id);
    if (!activeOrder && state.watchingOrderId) stopLocationWatch();
    byId('motoWelcomeName').textContent = state.session.name;
    byId('motoAccountPhone').textContent = state.session.phone || 'Telefone não informado';
    byId('motoOfferCount').textContent = offers.length;
    byId('motoActiveCount').textContent = active.length;
    byId('motoDeliveredToday').textContent = deliveredToday;
    byId('motoEarningsTotal').textContent = money(accumulatedEarnings);
    byId('motoEarningsHint').textContent = `Hoje ${money(todayEarnings)} · Taxas confirmadas`;
    const last = activeOrder?.motoboyLocation || state.lastLocation;
    byId('motoLastLocation').textContent = last?.updatedAt ? new Date(dateMs(last.updatedAt)).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}) : '—';
    byId('motoLastLocationHint').textContent = last ? 'Compartilhando com o cliente' : 'Localização não iniciada';
    const automaticStatus = byId('motoAutomaticStatus'); if (automaticStatus) { const operationalStatus = activeOrder ? 'entrega' : 'disponivel'; automaticStatus.textContent = operationalStatus === 'entrega' ? 'Status: Em entrega' : 'Status: Disponível'; automaticStatus.dataset.status = operationalStatus; }
    const list = byId('motoOrdersList');
    if (list) list.innerHTML = orders.filter(order => !isTerminal(order)).map(order => renderOrderCard(order, queue)).join('') || '<div class="moto-empty">Nenhum pedido atribuído no momento. Quando a loja selecionar você, a oferta aparecerá aqui.</div>';
    restoreLiveMapFullscreenState();
    window.setTimeout(() => window.refreshLiveDeliveryMaps?.(orders), 0);
    if (!queue.current && state.queueStarted && queue.next && state.queueActivationBlockedId !== String(queue.next.id)) window.setTimeout(() => activateNextQueuedDelivery('sync'), 0);
    const history = byId('motoHistory');
    if (history) {
      if (typeof bindOrderHistoryAccordion === 'function') bindOrderHistoryAccordion();
      const completed = orders.filter(order => normalizedStatus(order.status) === 'delivered');
      history.innerHTML = completed.length
        ? completed.map(order => renderExpandableOrderCard(order, { context: 'motoboy', showClient: true })).join('')
        : '<div class="moto-empty">Nenhuma entrega concluída ainda.</div>';
    }
  }

  function notifyOffer(order) {
    const text = `Pedido #${String(order.id || '').slice(0,7).toUpperCase()} liberado pela loja. Aceite a oferta para iniciar a entrega.`;
    setNotice(text, 'warning');
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification('Nova entrega disponível', { body:text });
  }

  function attachOrdersListener() {
    detachOrderListener();
    state.initialized = false;
    if (!state.session || !window.db || !window.collection || !window.query || !window.where || !window.onSnapshot) { setNotice('A conexão de pedidos ainda não está pronta. Atualize a página.', 'error'); return; }
    try {
      const ordersRef = window.collection(window.db, 'orders');
      const scopedQuery = window.query(ordersRef, window.where('motoboyId', '==', state.session.motoboyId));
      state.unsubscribe = window.onSnapshot(scopedQuery, snapshot => {
        const next = (snapshot.docs || []).map(item => ({ id:item.id, ...item.data() })).filter(order => {
          const status = normalizedStatus(order.status);
          return isExternalDeliveryOrder(order) && (status === 'out_for_delivery' || status === 'cancellation_requested' || status === 'delivered' || (status === 'ready_for_delivery' && ['offered','assigned'].includes(String(order.deliveryOffer?.status || '').toLowerCase())));
        });
        const previousIds = new Set(state.orders.filter(order => normalizedStatus(order.status) === 'ready_for_delivery' && order.deliveryOffer?.status === 'offered').map(order => String(order.id)));
        state.orders = next;
        reconcileMotoboyPresence(next);
        if (state.initialized) next.filter(order => normalizedStatus(order.status) === 'ready_for_delivery' && order.deliveryOffer?.status === 'offered' && !previousIds.has(String(order.id))).forEach(notifyOffer);
        state.initialized = true;
        renderDashboard();
        if (!state.lastNotice || !state.lastNotice.startsWith('Pedido #')) setNotice('');
        const syncedQueue = deliveryQueueSnapshot();
        if (state.queueStarted && !syncedQueue.current && syncedQueue.next && state.queueActivationBlockedId !== String(syncedQueue.next.id)) window.setTimeout(() => activateNextQueuedDelivery('sync'), 0);
      }, error => {
        console.error('Listener do entregador falhou:', error);
        state.orders = (Array.isArray(window.orders) ? window.orders : []).filter(order => String(order.motoboyId) === String(state.session.motoboyId));
        setNotice('O tempo real do entregador encontrou um bloqueio de permissão. Exibindo a última sincronização disponível.', 'warning');
        renderDashboard();
      });
    } catch (error) {
      setNotice('Não foi possível iniciar a fila de entregas.', 'error');
    }
  }

  async function currentMotoboyCredentials() {
    const identifier = byId('loginUser')?.value.trim() || '';
    const name = byId('loginPass')?.value.trim() || '';
    const phoneKey = normalizePhone(identifier);
    if (phoneKey.length < 8 || identifier.includes('@')) return null;
    let found = findMotoboyByCredentials(phoneKey, name);
    if (found) return found;
    return found || null;
  }

  async function tryMotoboyLogin(motoboy = null) {
    if (!motoboy) motoboy = await currentMotoboyCredentials();
    if (!motoboy) return false;
    const session = exposeMotoboySession(motoboy);
    const knownOrders = Array.isArray(window.orders) ? window.orders.filter(order => String(order.motoboyId || '') === session.motoboyId) : [];
    state.orders = knownOrders;
    if (motoboy.activeOrderId && !state.orders.some(order => String(order.id) === String(motoboy.activeOrderId))) state.orders.push({ id:String(motoboy.activeOrderId), motoboyId:session.motoboyId, status:'out_for_delivery' });
    const firebaseReady = await waitForMotoboyFirebase();
    if (firebaseReady) await syncMotoboyPresence('online');
    byId('loginPass').value = '';
    byId('authModal')?.classList.remove('open');
    hideLegacyInterface();
    setupDashboardEvents(); setupCancellationEvents(); setupLiveMapControls();
    setupNotificationButton();
    requestMotoboyPermissionsOnLogin();
    startMotoboyPresenceHeartbeat();
    setNotice('Sessão de entregador iniciada. Aguardando pedidos atribuídos à sua conta.');
    attachOrdersListener();
    renderDashboard();
    return true;
  }

  function setupLoginCapture() {
    const button = byId('loginSubmit');
    if (!button || button.dataset.motoboyCapture === '1') return;
    button.dataset.motoboyCapture = '1';
    const intercept = async event => {
      const identifier = byId('loginUser')?.value.trim() || '';
      if (identifier.includes('@') || normalizePhone(identifier).length < 8) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const motoboy = await currentMotoboyCredentials();
      if (!motoboy) return;
      await tryMotoboyLogin(motoboy);
    };
    button.addEventListener('click', intercept, true);
    byId('loginPass')?.addEventListener('keydown', async event => {
      if (event.key !== 'Enter') return;
      const identifier = byId('loginUser')?.value.trim() || '';
      if (identifier.includes('@') || normalizePhone(identifier).length < 8) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const motoboy = await currentMotoboyCredentials();
      if (!motoboy) return;
      await tryMotoboyLogin(motoboy);
    }, true);

  }

  function setupMotoboyAdminRegistration() {
    const form = byId('motoboyForm');
    if (!form || form.dataset.motoboyCapture === '1') return;
    form.dataset.motoboyCapture = '1';
    form.addEventListener('submit', event => {
      if (!window.currentUser?.isAdmin) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const name = byId('motoboyName')?.value.trim() || '';
      const phone = byId('motoboyPhone')?.value.trim() || '';
      const phoneNormalized = normalizePhone(phone);
      const loginNameNormalized = normalizeName(name);
      if (!name || phoneNormalized.length < 8) { setNotice('Cadastre nome completo e telefone válido do entregador.', 'warning'); return; }
      const duplicate = allMotoboys().some(item => normalizePhone(item.phoneNormalized || item.phone) === phoneNormalized && normalizeName(item.loginNameNormalized || item.name) === loginNameNormalized);
      if (duplicate) { alert('Já existe um entregador com este telefone e nome.'); return; }
      (async () => {
        try {
          await window.addDoc(window.collection(window.db, 'motoboys'), { name, phone, phoneNormalized, loginNameNormalized, createdAt:Date.now(), status:'offline', isOnline:false, presence:'offline', active:true, entregasHoje:0 });
          form.reset(); byId('motoboyModal')?.classList.remove('open'); await window.fetchMotoboys?.(); window.renderMotoboyDashboard?.(); alert('Entregador cadastrado. O acesso é telefone + nome completo.');
        } catch (error) { console.error('Falha ao cadastrar entregador:', error); alert('Não foi possível cadastrar o entregador.'); }
      })();
    }, true);
  }

  function setupAdminAssignmentCompatibility() {
    const legacyAssign = window._updateOrderMotoboy;
    if (typeof legacyAssign === 'function' && !legacyAssign.__deliveryModuleWrapped) {
      const assign = async (orderId, motoboyId) => {
        if (!window.currentUser?.isAdmin) { alert('Apenas o administrador pode atribuir entregas.'); return false; }
        const order = (Array.isArray(window.orders) ? window.orders : []).find(item => String(item.id) === String(orderId));
        const id = String(motoboyId || '').trim();
        if (!order) { alert('Pedido não encontrado.'); return false; }
        const status = normalizedStatus(order.status);
        if (!id) {
          if (status === 'out_for_delivery') { alert('O pedido já está em rota e não pode ficar sem entregador.'); return false; }
          await window.updateDoc(window.doc(window.db, 'orders', String(orderId)), { motoboyId:'', motoboyName:'', deliveryOffer:null, updatedAt:new Date().toISOString() });
          window.renderAdminOrders?.(); return true;
        }
        const motoboy = allMotoboys().find(item => String(item.id) === id);
        if (!motoboy) { alert('Entregador não encontrado.'); return false; }
        if (status !== 'ready_for_delivery') { alert('O entregador só pode ser selecionado quando o pedido estiver pronto para entrega.'); return false; }
        const changedAt = new Date().toISOString();
        const patch = {
          motoboyId:id, motoboyName:motoboy.name || '', motoboyAssignedAt:order.motoboyAssignedAt || changedAt,
          deliveryQueueStatus:'queued', deliveryQueuedAt:order.deliveryQueuedAt || changedAt,
          deliveryOffer:{status:'assigned',motoboyId:id,assignedAt:changedAt},
          deliveryCodeHash:order.deliveryCodeVersion === CODE_VERSION && order.deliveryCodeHash ? order.deliveryCodeHash : await deliveryCodeHash(order.id, getDeliveryCode(order)), deliveryCodeVersion:CODE_VERSION,
          customerNotification:{type:'motoboy_assigned',title:'Entregador selecionado',message:`O entregador ${motoboy.name || ''} foi selecionado. A loja liberará a oferta de entrega em seguida.`,createdAt:changedAt,read:false}, updatedAt:changedAt
        };
        await window.updateDoc(window.doc(window.db, 'orders', String(orderId)), patch);
        Object.assign(order, patch); window.orders = window.orders || []; window.renderAdminOrders?.(); window.renderAdminDashboard?.();
        return true;
      };
      assign.__deliveryModuleWrapped = true;
      window._updateOrderMotoboy = assign;
    }
    const legacyStatus = window.handleStatusUpdate;
    if (typeof legacyStatus === 'function' && !legacyStatus.__deliveryModuleWrapped) {
      const statusUpdate = (orderId, newStatus) => {
        const order = (Array.isArray(window.orders) ? window.orders : []).find(item => String(item.id) === String(orderId));
        if (newStatus === 'out_for_delivery' && order && !order.motoboyId) { alert('Atribua um entregador antes de liberar a oferta de entrega.'); return; }
        if (newStatus === 'out_for_delivery' && order?.motoboyId) {
          const changedAt = new Date().toISOString();
          const offer = { ...(order.deliveryOffer || {}), status:'offered', motoboyId:String(order.motoboyId), offeredAt:changedAt };
          const patch = { status:'ready_for_delivery', deliveryOffer:offer, deliveryOfferReleasedAt:changedAt, customerNotification:{type:'delivery_offer_released',title:'Entrega acionada',message:`O pedido foi liberado para ${order.motoboyName || 'o entregador'} aceitar. O status mudará para em rota após o aceite.`,createdAt:changedAt,read:false}, updatedAt:changedAt };
          window.updateDoc(window.doc(window.db, 'orders', String(orderId)), patch).then(() => { Object.assign(order, patch); window.renderAdminOrders?.(); window.renderAdminDashboard?.(); }).catch(error => { console.error('Falha ao liberar oferta de entrega:', error); alert('Não foi possível liberar a oferta ao entregador.'); });
          return true;
        }
        if (newStatus === 'delivered' && order?.motoboyId && normalizedStatus(order.status) === 'out_for_delivery') { alert('A entrega deve ser concluída pelo entregador usando o código do cliente.'); return; }
        return legacyStatus(orderId, newStatus);
      };
      statusUpdate.__deliveryModuleWrapped = true;
      window.handleStatusUpdate = statusUpdate;
    }


  }

  function setupCustomerTrackerExtension() {
    const tracker = byId('customerOrderTracker');
    if (!tracker || state.trackerObserver) return;
    renderCustomerTrackerExtension();
  }

  function renderCustomerTrackerExtension() {
    let panel = byId('customerLiveMapModalBody');
    if (!panel) return;
    const orderId = window.__customerOrderTrackerOrderId;
    const order = (Array.isArray(window.orders) ? window.orders : []).find(item => String(item.id) === String(orderId));
    if (!order || window.currentUser?.isAdmin || window.currentUser?.isMotoboy || isMotoboyInternalOrder(order) || !order.motoboyId || isTerminal(order)) {
      if (window.__customerLiveMapOpen) closeCustomerLiveMap();
      panel.innerHTML = '';
      delete panel.dataset.liveMapOrderId;
      delete panel.dataset.liveMapRenderKey;
      return;
    }
    const code = getDeliveryCode(order);
    const location = locationFromOrder(order);
    const profile = (Array.isArray(window.motoboys) ? window.motoboys : []).find(item => String(item.id) === String(order.motoboyId)) || {};
    const riderName = String(order.motoboyName || profile.name || 'Motoboy').trim();
    const phone = String(order.motoboyPhone || profile.phone || '').trim();
    const vehicleBits = [order.motoboyVehicleModel || profile.vehicleModel || profile.vehicle, order.motoboyVehicleColor || profile.vehicleColor || profile.color].filter(Boolean).map(item => String(item).trim()).filter(Boolean);
    const vehicleLabel = vehicleBits.length ? vehicleBits.join(' · ') : 'Veículo não informado';
    const plate = String(order.motoboyPlate || profile.vehiclePlate || profile.plate || '').trim();
    const rating = order.motoboyRating || profile.rating || '';
    const photo = String(order.motoboyPhoto || profile.photoURL || profile.photo || profile.avatarUrl || '').trim();
    const initials = riderName.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'M';
    const avatarMarkup = photo ? `<img src="${esc(photo)}" alt="${esc(riderName)}">` : esc(initials);
    const phoneDigits = phone && typeof normalizePhone === 'function' ? normalizePhone(phone) : phone.replace(/\D/g, '');
    const callMarkup = phoneDigits ? `<a href="tel:${esc(phoneDigits)}" aria-label="Ligar para o motoboy" title="Ligar para o motoboy">☎</a>` : '<button type="button" disabled aria-label="Telefone do motoboy não informado" title="Telefone do motoboy não informado">☎</button>';
    const chatMarkup = `<button type="button" class="customer-live-chat-button" data-order-chat-open="1" data-order-chat-id="${esc(order.id)}" data-order-chat-role="customer">💬 Falar pelo chat</button>`;
    const destination = directDestination(order);
    const remainingKm = location && destination ? distanceKm(location, destination) : null;
    const etaMinutes = remainingKm !== null ? Math.max(1, Math.round(remainingKm * 4)) : null;
    const distanceLabel = remainingKm !== null ? `${remainingKm.toFixed(1).replace('.', ',')} km` : '—';
    const etaLabel = etaMinutes !== null ? `${etaMinutes} min` : 'Aguardando GPS';
    const approach = deliveryApproachState(location, destination);
    const approachLabel = approach.label;
    const approachClass = approach.final ? 'final' : approach.active ? 'near' : '';
    const cancellationPending = order.cancellationRequest?.status === 'requested';
    const statusLabel = cancellationPending ? 'Solicitação de cancelamento em análise' : riderName ? 'Seu motoboy está a caminho' : 'Seu pedido está a caminho';
    const statusSubline = cancellationPending ? 'A loja está avaliando a solicitação. A entrega permanece ativa até a decisão.' : location ? 'A posição é atualizada pelo aparelho do motoboy.' : 'Aguardando a primeira posição compartilhada.';
    const mapId = window.liveDeliveryMapDomId ? window.liveDeliveryMapDomId('customer', order.id) : `live-delivery-map-customer-${String(order.id).replace(/[^a-z0-9_-]/gi, '')}`;
    const locationText = location?.updatedAt ? `Posição atualizada às ${new Date(dateMs(location.updatedAt)).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}.` : 'Aguardando a primeira posição do motoboy.';
    const panelOrderKey = String(order.id);
    const mapExists = Boolean(byId(mapId));
    const needsMarkup = panel.dataset.liveMapOrderId !== panelOrderKey || !mapExists || panel.dataset.liveDeliveryUiVersion !== '3';
    if (needsMarkup) {
      panel.innerHTML = `<div class="customer-live-map-stage"><section class="live-delivery-map-panel" data-live-map-panel="1"><div class="live-delivery-map-head"><strong>Acompanhamento da entrega</strong><span>${location ? 'Localização compartilhada' : 'Aguardando localização'}</span></div><div id="${esc(mapId)}" class="live-delivery-map-canvas" data-live-map-order="${esc(order.id)}" data-live-map-audience="customer"></div><div class="live-delivery-map-status" data-live-map-status>${esc(locationText)}</div><div class="live-delivery-map-legend"><span class="store"><i></i>Loja</span><span class="customer"><i></i>Destino</span><span class="rider"><i></i>Motoboy</span></div></section><div class="customer-live-map-eta" aria-label="Distância e tempo aproximados"><strong data-live-eta-distance>${esc(distanceLabel)}</strong><span>até você</span><small data-live-eta-time>${esc(etaLabel)}</small><em class="customer-live-approach-badge ${approachClass}" data-live-approach-badge${approach.active ? '' : ' hidden'}>${esc(approachLabel)}</em></div><button type="button" class="customer-live-map-locate" data-live-map-locate aria-label="Centralizar mapa" title="Centralizar mapa">⌖</button><div class="customer-live-map-safety"><span class="customer-live-map-safety-icon" aria-hidden="true">✓</span><div><strong>Confira o entregador e o veículo</strong><small>Informe o código somente quando receber o pedido.</small></div></div></div><div class="customer-live-sheet"><div class="customer-live-status"><strong data-live-status-label>${esc(statusLabel)}</strong><small data-live-status-subline>${esc(statusSubline)}</small></div><div class="customer-live-driver"><div class="customer-live-driver-copy"><span class="customer-live-driver-badge">Entrega em andamento</span><strong class="customer-live-driver-name" data-live-driver-name>${esc(riderName)}</strong><span class="customer-live-driver-vehicle" data-live-driver-vehicle>${esc(vehicleLabel)}${plate ? ` · ${esc(plate)}` : ''}</span>${rating ? `<span class="customer-live-driver-rating" data-live-driver-rating><b>★</b> ${esc(rating)}</span>` : '<span class="customer-live-driver-rating" data-live-driver-rating>Perfil do entregador</span>'}</div><div class="customer-live-driver-avatar" data-live-driver-avatar>${avatarMarkup}</div></div><div class="customer-live-actions">${callMarkup}${chatMarkup}</div><div class="customer-live-address"><span class="customer-live-address-dot" aria-hidden="true"></span><div><small>Endereço de entrega</small><strong data-live-address>${esc(order.address || order.deliveryAddress || 'Endereço informado no pedido')}</strong></div></div><div class="customer-live-order-summary" data-live-order-summary>Pedido #${esc(order.orderNumber || String(order.id || '').substring(0, 7).toUpperCase())} · Total ${esc(money(Number(order.total) || 0))} · Código ${esc(code)}</div></div>`;
      panel.dataset.liveMapOrderId = panelOrderKey;
      panel.dataset.liveDeliveryUiVersion = '3';
      panel.querySelector('[data-live-map-locate]')?.addEventListener('click', () => window.focusLiveDeliveryMap?.(mapId, order));
    } else {
      const statusNode = panel.querySelector('[data-live-status-label]'); if (statusNode) statusNode.textContent = statusLabel;
      const sublineNode = panel.querySelector('[data-live-status-subline]'); if (sublineNode) sublineNode.textContent = statusSubline;
      const vehicleNode = panel.querySelector('[data-live-driver-vehicle]'); if (vehicleNode) vehicleNode.textContent = `${vehicleLabel}${plate ? ` · ${plate}` : ''}`;
      const ratingNode = panel.querySelector('[data-live-driver-rating]'); if (ratingNode) ratingNode.innerHTML = rating ? `<b>★</b> ${esc(rating)}` : 'Perfil do entregador';
      const distanceNode = panel.querySelector('[data-live-eta-distance]'); if (distanceNode) distanceNode.textContent = distanceLabel;
      const etaNode = panel.querySelector('[data-live-eta-time]'); if (etaNode) etaNode.textContent = etaLabel;
      const approachNode = panel.querySelector('[data-live-approach-badge]'); if (approachNode) { approachNode.hidden = !approach.active; approachNode.textContent = approachLabel; approachNode.className = `customer-live-approach-badge ${approachClass}`; }
      const addressNode = panel.querySelector('[data-live-address]'); if (addressNode) addressNode.textContent = order.address || order.deliveryAddress || 'Endereço informado no pedido';
      const summaryNode = panel.querySelector('[data-live-order-summary]'); if (summaryNode) summaryNode.textContent = `Pedido #${order.orderNumber || String(order.id || '').substring(0, 7).toUpperCase()} · Total ${money(Number(order.total) || 0)} · Código ${code}`;
      const mapStatusNode = panel.querySelector('[data-live-map-status]'); if (mapStatusNode && !mapStatusNode.classList.contains('error')) mapStatusNode.textContent = locationText;
    }
    if (!window.__customerLiveMapOpen) return;
    const mapKey = `${order.id}|${order.locationSharing || ''}|${location?.updatedAt || ''}|${Array.isArray(order.motoboyLocationHistory) ? order.motoboyLocationHistory.length : 0}|${order.deliveryLatitude || ''}|${order.deliveryLongitude || ''}`;
    if (panel.dataset.liveMapRenderKey !== mapKey) {
      panel.dataset.liveMapRenderKey = mapKey;
      window.setTimeout(() => window.renderLiveDeliveryMap?.(mapId, order, 'customer'), 0);
    }
  }
  window.renderCustomerTrackerExtension = renderCustomerTrackerExtension;

  function setupNotificationButton() {
    // O controle visual foi removido; a permissão é solicitada no login do entregador.
  }

  async function requestMotoboyPermissionsOnLogin() {
    // O navegador sempre exige a decisão do usuário; não é possível conceder permissões silenciosamente.
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') await Notification.requestPermission();
    } catch (_) {}
    try {
      if (navigator.geolocation?.getCurrentPosition && window.isSecureContext) {
        await new Promise(resolve => navigator.geolocation.getCurrentPosition(() => resolve(), () => resolve(), { enableHighAccuracy:true, timeout:12000, maximumAge:0 }));
      }
    } catch (_) {}
  }

  function setupCancellationEvents() {
    const form = byId('motoCancellationForm');
    if (!form || form.dataset.bound === '1') return;
    form.dataset.bound = '1';
    form.addEventListener('submit', event => { event.preventDefault(); requestCancellation(byId('motoCancellationOrderId')?.value || state.cancellationOrderId); });
    byId('motoCancellationModal')?.addEventListener('click', event => { if (event.target.id === 'motoCancellationModal') closeCancellationModal(); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && byId('motoCancellationModal')?.classList.contains('open')) closeCancellationModal(); });
  }

  function setupDashboardEvents() {
    const root = byId('motoboyApp');
    if (!root || root.dataset.bound === '1') return;
    root.dataset.bound = '1';
    byId('motoLogout')?.addEventListener('click', () => { leaveMotoboyMode(); });
    root.addEventListener('click', event => {
      const button = event.target.closest('[data-action]');
      if (!button) return;
      const action = button.dataset.action; const orderId = button.dataset.orderId;
      if (action === 'accept-location') acceptDelivery(orderId, true);
      if (action === 'accept-manual') acceptDelivery(orderId, false);
      if (action === 'decline') declineDelivery(orderId);
      if (action === 'report-issue') reportIssue(orderId);
      if (action === 'request-cancel') openCancellationModal(orderId);
      if (action === 'chat') window.openOrderChat?.(orderId, 'motoboy');
      if (action === 'close-cancel-modal') closeCancellationModal();
    });
    root.addEventListener('submit', event => {
      const form = event.target.closest('[data-action="finish-form"]');
      if (!form) return;
      event.preventDefault();
      completeDelivery(form.dataset.orderId, form.querySelector('input')?.value || '');
    });
  }

  function enterMotoboyMode(motoboy) {
    if (!motoboy?.id) return;
    exposeMotoboySession(motoboy);
    hideLegacyInterface();
    setupDashboardEvents(); setupCancellationEvents(); setupLiveMapControls(); setupNotificationButton();
    startMotoboyPresenceHeartbeat();
    setNotice('Sessão de entregador iniciada. Aguardando pedidos atribuídos à sua conta.');
    attachOrdersListener(); renderDashboard();
  }

  function setupLegacyMenuSearch() {
    const input = byId('q');
    const itemsRoot = byId('items');
    if (!input || !itemsRoot || input.dataset.deliverySearchBound === '1') return;
    input.dataset.deliverySearchBound = '1';

    const applySearch = () => {
      const term = normalizeName(input.value);
      const cards = Array.from(itemsRoot.querySelectorAll('.item, .menu-card'));
      let visible = 0;
      cards.forEach(card => {
        const matches = !term || normalizeName(card.textContent).includes(term);
        card.hidden = !matches;
        if (matches) visible += 1;
      });
      itemsRoot.querySelector('[data-menu-search-empty]')?.remove();
      if (term && cards.length && visible === 0) {
        const empty = document.createElement('div');
        empty.dataset.menuSearchEmpty = '1';
        empty.className = 'small';
        empty.style.cssText = 'padding:16px;text-align:center;color:var(--muted)';
        empty.textContent = 'Nenhum item encontrado para esta busca.';
        itemsRoot.appendChild(empty);
      }
    };

    input.addEventListener('input', applySearch);
    byId('cats')?.addEventListener('click', () => setTimeout(applySearch, 0));
  }

  function boot() {
    // O módulo fica isolado: não captura formulários de cadastro, não substitui
    // renderizadores dos filtros e não altera a sessão global de cliente/admin.
    setupLoginCapture();
    setupCancellationEvents();
    setupLiveMapControls();
    setupLegacyMenuSearch();
    setupAdminAssignmentCompatibility();
    setupCustomerTrackerExtension();
    try { window.fetchMotoboys?.(); } catch (_) {}
    const stored = currentSessionFromStorage();
    if (stored) setTimeout(() => enterMotoboyMode(stored), 0);
  }

  const startMotoboyModule = () => { window.__motoboyModuleReady = Promise.resolve().then(boot); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(startMotoboyModule, 0), {once:true});
  else setTimeout(startMotoboyModule, 0);
})();
