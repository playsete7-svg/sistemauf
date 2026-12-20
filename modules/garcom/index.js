(() => {
  'use strict';
  const SESSION_KEY = 'brasa_garcom_session_v1';
  const DRAFTS_KEY = 'brasa_garcom_drafts_v1';
  const GARCONS_CACHE_KEY = 'brasa_garcons_cache_v1';
  const state = { session:null, garcons:[], currentTableId:null, drafts:{}, processing:false, initialized:false, unsubscribeMenu:null, refreshTimer:null, addonTimer:null, search:'', readySignature:'' };
  const byId = id => document.getElementById(id);
  const bridge = () => window.__professionalPdvBridge;
  const data = () => bridge()?.getData?.() || null;
  const orders = () => Array.isArray(window.orders) ? window.orders : (bridge()?.getOrders?.() || []);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const digits = value => String(value ?? '').replace(/\D/g, '');
  const normalizeName = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const normalizePhone = value => digits(value);
  const money = value => typeof window.formatBRL === 'function' ? window.formatBRL(Number(value) || 0) : `R$ ${(Number(value) || 0).toFixed(2).replace('.', ',')}`;
  const tableId = value => String(value ?? '');
  const normalizeGarcomPhone = value => { let result = digits(value); if(result.startsWith('55') && (result.length === 12 || result.length === 13)) result = result.slice(2); if(result.startsWith('0') && (result.length === 11 || result.length === 12)) result = result.slice(1); return result; };
  const tableList = () => Array.isArray(data()?.restaurant?.tables) ? data().restaurant.tables : [];
  const orderForTable = table => table?.orderId ? orders().find(order => String(order.id) === String(table.orderId)) : null;
  const activeOrder = order => order && !['delivered','cancelled','canceled'].includes(String(order.status || '').toLowerCase());
  const normalizeOrderStatus = value => { const raw = String(value || '').toLowerCase().trim(); if(['ready','ready_for_delivery','ready_for_pickup','pronto','pronto para entrega','pronto_para_entrega'].includes(raw)) return 'ready'; if(['delivered','entregue','entregada','closed','fechado','finalizado'].includes(raw)) return 'delivered'; if(['cancelled','canceled','cancelado','cancelada'].includes(raw)) return 'cancelled'; return raw; };
  const isGarcomOrder = order => Boolean(order && (String(order.source || '').toLowerCase() === 'garcom' || order.waiterId || order.waiterName || order.closedById || order.closedByName));
  const isOrderPickedUpByWaiter = order => Boolean(order?.waiterPickedUpAt || order?.waiterAcknowledgedAt || order?.readyAcknowledgedAt);
  const isReadyGarcomOrder = order => Boolean(isGarcomOrder(order) && normalizeOrderStatus(order?.status) === 'ready' && !isOrderPickedUpByWaiter(order));
  const isAcknowledgedReadyGarcomOrder = order => Boolean(isGarcomOrder(order) && normalizeOrderStatus(order?.status) === 'ready' && isOrderPickedUpByWaiter(order));
  const orderAmount = order => Number(order?.totalGeral ?? order?.total ?? order?.subtotal ?? 0) || 0;
  const orderTimestamp = order => { const value = order?.closedAt || order?.paidAt || order?.createdAt || order?.updatedAt || 0; if(value && typeof value.toMillis === 'function') return Number(value.toMillis()) || 0; if(value && typeof value.toDate === 'function') return value.toDate().getTime(); if(value && typeof value === 'object' && 'seconds' in value) return Number(value.seconds) * 1000 || 0; if(typeof value === 'number') return value < 100000000000 ? value * 1000 : value; const parsed = Date.parse(value); return Number.isFinite(parsed) ? parsed : 0; };
  const orderBelongsToGarcom = (order, garcom) => { if(!order || !garcom) return false; const id = String(garcom.id ?? ''); const name = normalizeName(garcom.name || ''); return (id && [order.waiterId, order.closedById].some(value => String(value ?? '') === id)) || (name && [order.waiterName, order.closedByName].some(value => normalizeName(value) === name)); };
  const garcomOrders = garcom => orders().filter(order => orderBelongsToGarcom(order, garcom)).sort((a,b) => orderTimestamp(b) - orderTimestamp(a));
  const tableHasActiveOrder = table => { const order = orderForTable(table); return Boolean(table?.orderId && (!order || activeOrder(order))); };
  const itemTotal = item => Number(item?.totalPrice || (Number(item?.price || 0) * Number(item?.qty || 1))) || 0;
  const itemsTotal = items => (Array.isArray(items) ? items : []).reduce((sum, item) => sum + itemTotal(item), 0);
  const paymentLabel = value => ({pix:'PIX',credit:'Crédito',debit:'Débito',cash:'Dinheiro',pdv:'Não definido'})[value] || value || 'PIX';

  function readSession(){ try { const value = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); return value && value.id ? value : null; } catch(_) { return null; } }
  function readDrafts(){ try { return JSON.parse(localStorage.getItem(`${DRAFTS_KEY}:${state.session?.id || 'anonymous'}`) || '{}') || {}; } catch(_) { return {}; } }
  function saveDrafts(){ if(state.session?.id) localStorage.setItem(`${DRAFTS_KEY}:${state.session.id}`, JSON.stringify(state.drafts)); }
  function draftFor(id){ const key = tableId(id); if(!state.drafts[key]) state.drafts[key] = { tableId:key, orderId:null, customerName:'', payment:'pix', items:[], sentItems:[], updatedAt:Date.now() }; return state.drafts[key]; }
  function notice(message, kind=''){ const node = byId('garcomNotice'); if(node){ node.textContent = message; node.className = `garcom-notice${kind ? ` ${kind}` : ''}`; } }
  function setBridgeState(draft, table){
    const order = orderForTable(table);
    const orderId = order && !activeOrder(order) ? null : (draft.orderId || table?.orderId || order?.id || null);
    if(!bridge() || !table) return;
    draft.orderId = orderId;
    bridge().setPdvState({ tableId:table.id, items:Array.isArray(draft.items) ? draft.items.map(item => ({...item})) : [], existingOrderId:orderId, paymentMethod:draft.payment || 'pix', serviceType:'mesa', discount:0 });
    bridge().setPdvMode(true);
  }
  function persistCurrentDraft(){
    if(!state.currentTableId) return;
    const draft = draftFor(state.currentTableId);
    const current = bridge()?.getPdvState?.();
    if(current && String(current.tableId) === String(state.currentTableId)) draft.items = Array.isArray(current.items) ? current.items.map(item => ({...item})) : [];
    draft.updatedAt = Date.now(); saveDrafts();
  }
  function syncCurrentDraftFromBridge(){ persistCurrentDraft(); renderDashboard(); }

  function readCachedGarcons(){ try { const value = JSON.parse(localStorage.getItem(GARCONS_CACHE_KEY) || '[]'); return Array.isArray(value) ? value : []; } catch(_) { return []; } }
  function cacheGarcons(items){ try { localStorage.setItem(GARCONS_CACHE_KEY, JSON.stringify(Array.isArray(items) ? items : [])); } catch(_) {} }
  async function fetchGarcons(){
    const cached = readCachedGarcons();
    if(!state.garcons.length && cached.length){ state.garcons = cached; window.garcons = state.garcons; }
    if(!window.db || !window.collection || !window.getDocs){ renderAdminGarcons(); return state.garcons; }
    try {
      const snapshot = await window.getDocs(window.collection(window.db, 'garcons'));
      state.garcons = (snapshot.docs || []).map(item => ({ id:item.id, active:true, status:'disponivel', ...item.data() }));
      window.garcons = state.garcons; cacheGarcons(state.garcons); renderAdminGarcons();
    } catch(error){ console.warn('Não foi possível carregar garçons; usando a última lista disponível:', error); if(!state.garcons.length && cached.length){ state.garcons = cached; window.garcons = state.garcons; } renderAdminGarcons(); }
    return state.garcons;
  }
  function findGarcom(phone, name){
    const phoneKey = normalizeGarcomPhone(phone); const nameKey = normalizeName(name);
    return state.garcons.find(item => item.active !== false && phoneKey && normalizeGarcomPhone(item.phoneNormalized || item.phone) === phoneKey && nameKey && normalizeName(item.loginNameNormalized || item.name) === nameKey) || null;
  }
  function findStaffLoginKind(identifier, name){
    const phoneKey = normalizeGarcomPhone(identifier); const nameKey = normalizeName(name);
    if(!phoneKey || !nameKey || phoneKey.length < 8 || phoneKey.length > 15 || String(identifier).includes('@')) return '';
    const moto = (Array.isArray(window.motoboys) ? window.motoboys : []).find(item => item.active !== false && normalizePhone(item.phoneNormalized || item.phone) === phoneKey && normalizeName(item.loginNameNormalized || item.name) === nameKey);
    if(moto) return 'motoboy';
    if(findGarcom(identifier, name)) return 'garcom';
    return '';
  }
  function refreshLoginPresentation(){
    const loginPass = byId('loginPass'); const loginLabel = byId('loginPassLabel');
    if(loginPass){ loginPass.type = 'password'; loginPass.placeholder = 'Digite sua senha'; }
    if(loginLabel) loginLabel.textContent = 'Senha';
  }
  function looksLikeGarcomLogin(){ const identifier = byId('loginUser')?.value.trim() || ''; const name = byId('loginPass')?.value.trim() || ''; return findStaffLoginKind(identifier, name) === 'garcom'; }
  function exposeSession(garcom){
    state.session = { id:String(garcom.id), uid:String(garcom.id), garcomId:String(garcom.id), name:String(garcom.name || 'Garçom'), phone:String(garcom.phone || ''), isGarcom:true, isAdmin:false };
    localStorage.setItem(SESSION_KEY, JSON.stringify(state.session));
    localStorage.removeItem('brasa_local_session_v1');
    window.__garcomSession = state.session;
    window.currentUser = state.session;
    state.drafts = readDrafts();
    return state.session;
  }
  function hideLegacy(){
    document.body.classList.add('garcom-mode');
    document.querySelectorAll('.modal.open').forEach(modal => modal.classList.remove('open'));
    byId('app')?.setAttribute('aria-hidden','true');
    const shell = byId('garcomApp'); if(shell){ shell.hidden = false; shell.removeAttribute('aria-hidden'); }
  }
  function stopListeners(){
    if(typeof state.unsubscribeMenu === 'function') state.unsubscribeMenu(); state.unsubscribeMenu = null;
    if(state.refreshTimer){ clearInterval(state.refreshTimer); state.refreshTimer = null; }
    if(state.addonTimer){ clearInterval(state.addonTimer); state.addonTimer = null; }
  }
  function leaveMode(){
    persistCurrentDraft(); stopListeners(); state.session = null; state.currentTableId = null; state.drafts = {}; localStorage.removeItem(SESSION_KEY); window.__garcomSession = null; if(window.currentUser?.isGarcom) window.currentUser = null; document.body.classList.remove('garcom-mode'); byId('garcomApp')?.setAttribute('hidden','true'); byId('app')?.removeAttribute('aria-hidden'); window.location.reload();
  }
  function openTable(id){
    persistCurrentDraft();
    const table = tableList().find(item => String(item.id) === String(id));
    if(!table) return;
    state.currentTableId = table.id;
    const draft = draftFor(table.id);
    const order = orderForTable(table);
    if(order && activeOrder(order)){ draft.orderId = order.id; draft.sentItems = Array.isArray(order.items) ? order.items.map(item => ({...item})) : []; }
    else if(order && !activeOrder(order)){ draft.orderId = null; draft.sentItems = []; draft.items = []; }
    else if(table.orderId){ draft.orderId = table.orderId; }
    setBridgeState(draft, table); saveDrafts(); renderDashboard();
  }
  function addProduct(id){
    if(!state.currentTableId){ notice('Selecione uma mesa antes de adicionar itens.', 'warning'); return; }
    const item = bridge()?.getItem?.(id); if(!item) return;
    const table = tableList().find(entry => String(entry.id) === String(state.currentTableId)); if(!table) return;
    const draft = draftFor(table.id); setBridgeState(draft, table);
    if((item.addonGroups || []).length){
      const before = (bridge()?.getPdvState?.()?.items || []).length;
      bridge().openModal(item, true);
      if(state.addonTimer) clearInterval(state.addonTimer);
      state.addonTimer = setInterval(() => {
        const modal = byId('modal');
        if(modal && !modal.classList.contains('open')){ clearInterval(state.addonTimer); state.addonTimer = null; const after = bridge()?.getPdvState?.()?.items || []; if(after.length !== before) syncCurrentDraftFromBridge(); }
      }, 180);
    } else { bridge().addItemToCart(item, 1, []); syncCurrentDraftFromBridge(); }
  }
  function changeDraftQuantity(index, delta){
    const current = bridge()?.getPdvState?.(); if(!current?.items?.[index]) return;
    const item = current.items[index]; const next = Number(item.qty || 1) + Number(delta || 0);
    if(next <= 0) current.items.splice(index, 1); else { item.qty = next; item.totalPrice = (Number(item.totalPrice || 0) / Number(item.qty - delta || 1)) * next; }
    bridge().setPdvState(current); syncCurrentDraftFromBridge();
  }
  function setPayment(value){ const draft = draftFor(state.currentTableId); draft.payment = value; const current = bridge()?.getPdvState?.(); if(current){ current.paymentMethod = value; bridge().setPdvState(current); } saveDrafts(); renderDashboard(); }
  function setCustomer(){ const draft = draftFor(state.currentTableId); const value = window.prompt('Nome do cliente (opcional):', draft.customerName || ''); if(value !== null){ draft.customerName = value.trim(); saveDrafts(); renderDashboard(); } }
  async function sendToKitchen(){
    if(state.processing) return;
    const table = tableList().find(entry => String(entry.id) === String(state.currentTableId)); if(!table){ notice('Selecione uma mesa para enviar o pedido.', 'warning'); return; }
    const draft = draftFor(table.id); persistCurrentDraft();
    const current = bridge()?.getPdvState?.(); if(!current?.items?.length){ notice('Adicione pelo menos um item novo antes de enviar à cozinha.', 'warning'); return; }
    const snapshot = current.items.map(item => ({...item})); draft.payment = draft.payment || 'pix'; current.paymentMethod = draft.payment; current.serviceType = 'mesa'; bridge().setPdvState(current); state.processing = true; renderDashboard();
    try {
      const orderId = await bridge().finalizePDVOrder(draft.customerName || `Mesa ${table.name || table.id}`);
      if(!orderId) return;
      draft.orderId = orderId; draft.sentItems = [...(draft.sentItems || []), ...snapshot]; draft.items = []; draft.updatedAt = Date.now(); saveDrafts();
      bridge().setPdvState({ tableId:table.id, items:[], existingOrderId:orderId, paymentMethod:draft.payment, serviceType:'mesa', discount:0 }); bridge().setPdvMode(true);
      notice(`Pedido da ${table.name || 'mesa'} enviado para a cozinha. A mesa continua aberta.`, '');
    } catch(error){ console.error('Erro ao enviar pedido do garçom:', error); notice(`Não foi possível enviar o pedido${error?.message ? `: ${error.message}` : '.'}`, 'error'); }
    finally { state.processing = false; renderDashboard(); }
  }
  async function closeTable(){
    if(state.processing) return;
    const table = tableList().find(entry => String(entry.id) === String(state.currentTableId)); if(!table){ notice('Selecione uma mesa para fechar.', 'warning'); return; }
    const draft = draftFor(table.id); persistCurrentDraft();
    if((draft.items || []).length){ notice('Há itens novos na comanda. Envie-os para a cozinha antes de fechar a mesa.', 'warning'); return; }
    const order = orderForTable(table); const orderId = table.orderId || draft.orderId || order?.id; if(!orderId){ notice('Envie os itens para a cozinha antes de fechar a mesa.', 'warning'); return; }
    const payment = draft.payment || order?.paymentMethod || 'pix';
    if(!window.confirm(`Pagamento confirmado em ${paymentLabel(payment)}?\n\nA mesa será encerrada e liberada somente após esta confirmação.`)) return;
    state.processing = true; renderDashboard();
    try {
      const closed = await bridge().closeTableAccount(table.id, payment, state.session, true);
      if(closed){ delete state.drafts[tableId(table.id)]; saveDrafts(); state.currentTableId = null; bridge().setPdvState({tableId:null,items:[],existingOrderId:null,paymentMethod:'pix',serviceType:'mesa',discount:0}); bridge().setPdvMode(false); notice(`Mesa ${table.name || table.id} fechada e liberada após o pagamento.`, ''); }
    } catch(error){ console.error('Erro ao fechar mesa do garçom:', error); notice(`Não foi possível fechar a mesa${error?.message ? `: ${error.message}` : '.'}`, 'error'); }
    finally { state.processing = false; renderDashboard(); }
  }
  async function pickUpOrder(tableIdValue, orderIdValue){
    if(state.processing) return;
    const table = tableList().find(entry => String(entry.id) === String(tableIdValue)); const order = table ? orderForTable(table) : null;
    if(!table || !order || !isReadyGarcomOrder(order)){ renderDashboard(); return; }
    if(!window.db || !window.doc || !window.updateDoc){ notice('Não foi possível registrar o recebimento agora. Verifique a conexão e tente novamente.', 'error'); return; }
    const changedAt = new Date().toISOString(); const patch = { waiterPickedUpAt:changedAt, waiterPickedUpById:String(state.session?.id || ''), waiterPickedUpByName:String(state.session?.name || ''), readyAcknowledgedAt:changedAt, updatedAt:changedAt };
    state.processing = true; renderDashboard();
    try {
      await window.updateDoc(window.doc(window.db, 'orders', String(orderIdValue || order.id)), patch);
      Object.assign(order, patch);
      notice(`Pedido da ${table.name || 'mesa'} retirado da cozinha. A comanda continua aberta.`, '');
    } catch(error){ console.error('Erro ao registrar recebimento do pedido:', error); notice('Não foi possível registrar o recebimento do pedido. Tente novamente.', 'error'); }
    finally { state.processing = false; renderDashboard(); }
  }
  function announceReadyTables(tables){
    const ready = (tables || []).map(table => ({table, order:orderForTable(table)})).filter(entry => isReadyGarcomOrder(entry.order));
    const signature = ready.map(entry => `${entry.table.id}:${entry.order.id}:${normalizeOrderStatus(entry.order.status)}`).sort().join('|');
    if(signature && signature !== state.readySignature){
      const labels = ready.map(entry => entry.table.name || `Mesa ${entry.table.id}`);
      notice(`${labels.length === 1 ? 'Pedido pronto' : 'Pedidos prontos'}: ${labels.join(', ')}. Retire ${labels.length === 1 ? 'o pedido' : 'os pedidos'} na cozinha.`, 'warning');
    }
    state.readySignature = signature;
    return ready;
  }
  function tableCard(table){
    const draft = draftFor(table.id); const order = orderForTable(table); const busy = tableHasActiveOrder(table); const ready = isReadyGarcomOrder(order); const acknowledged = isAcknowledgedReadyGarcomOrder(order); const hasDraft = (draft.items || []).length > 0; const selected = String(state.currentTableId) === String(table.id); const className = `${busy ? 'busy' : ''}${ready ? ' ready' : ''}${acknowledged ? ' acknowledged' : ''}${hasDraft && !busy ? ' draft' : ''}${selected ? ' selected' : ''}`;
    const status = ready ? 'PEDIDO PRONTO' : acknowledged ? 'PEDIDO RETIRADO' : busy ? 'EM ATENDIMENTO' : hasDraft ? 'RASCUNHO LOCAL' : 'LIVRE';
    const description = busy ? `${esc(window.getPdvTableLabel(order?.tableId ?? order?.pdvTable ?? table.id, order?.tableName || order?.userName || table.name))} · ${money(orderAmount(order))}` : hasDraft ? `${draft.items.length} linha(s) aguardando envio` : 'Toque para abrir atendimento';
    return `<div class="garcom-table-card ${className}" data-action="table" data-table-id="${esc(table.id)}" role="button" tabindex="0" aria-label="${esc(`${table.name || 'Mesa'}${ready ? ', pedido pronto' : ''}`)}"><div class="garcom-table-card-top"><strong>${esc(table.name || 'Mesa')}</strong><em>${status}</em></div><small>${description}</small>${ready ? '<div class="garcom-ready-actions"><span class="garcom-ready-badge">Retirar na cozinha</span><button type="button" class="garcom-pickup-button" data-action="pickup" data-table-id="' + esc(table.id) + '" data-order-id="' + esc(order.id) + '">Pegar pedido</button></div>' : acknowledged ? '<span class="garcom-picked-badge">Pedido já pego</span>' : ''}</div>`;
  }
  function renderItems(title, items, sent=false){
    if(!items.length) return '';
    return `<div class="garcom-order-section"><h3>${title}</h3><div class="garcom-item-list">${items.map((item,index) => `<div class="garcom-item-row ${sent ? 'garcom-sent' : ''}"><div>${sent ? '<span class="garcom-sent-label">Enviado à cozinha</span>' : '<span class="garcom-draft-label">Ainda não enviado</span>'}<strong>${esc(item.qty || 1)}x ${esc(item.name || 'Item')}</strong><small>${item.addons?.length ? 'Adicionais registrados nesta linha' : 'Sem adicionais'}</small>${!sent ? `<div class="garcom-item-qty"><button type="button" data-action="qty" data-index="${index}" data-delta="-1">−</button><span>${item.qty || 1}</span><button type="button" data-action="qty" data-index="${index}" data-delta="1">+</button></div>` : ''}</div><b>${money(itemTotal(item))}</b></div>`).join('')}</div></div>`;
  }
  function renderCurrent(){
    const table = tableList().find(entry => String(entry.id) === String(state.currentTableId)); const content = byId('garcomOrderContent'); if(!content) return;
    if(!table){ byId('garcomCurrentTable').textContent = 'Nenhuma mesa'; byId('garcomCurrentMeta').textContent = 'Selecione uma mesa no mapa para iniciar.'; byId('garcomAccountTotal').textContent = money(0); content.innerHTML = '<div class="garcom-empty" style="margin-top:13px">Nenhuma mesa selecionada.</div>'; return; }
    const draft = draftFor(table.id); const rawOrder = orderForTable(table); const order = activeOrder(rawOrder) ? rawOrder : null; if(order){ draft.orderId = order.id; draft.sentItems = Array.isArray(order.items) ? order.items.map(item => ({...item})) : draft.sentItems; } else if(rawOrder && !activeOrder(rawOrder)){ draft.orderId = null; draft.sentItems = []; saveDrafts(); } else if(table.orderId && !draft.orderId){ draft.orderId = table.orderId; }
    const sent = Array.isArray(order?.items) && order.items.length ? order.items : (draft.sentItems || []); const pending = Array.isArray(draft.items) ? draft.items : []; const sentTotal = Number(order?.total ?? itemsTotal(sent)); const pendingTotal = itemsTotal(pending); const total = sentTotal + pendingTotal; const hasOrder = Boolean(order?.id || draft.orderId);
    byId('garcomCurrentTable').textContent = table.name || 'Mesa'; byId('garcomCurrentMeta').textContent = `${hasOrder ? 'Comanda aberta' : 'Nova comanda'} · Pagamento: ${paymentLabel(draft.payment || order?.paymentMethod)}`; byId('garcomAccountTotal').textContent = money(total); byId('garcomCurrentTotal').textContent = money(total); byId('garcomCurrentTotalHint').textContent = table.name || 'Mesa selecionada';
    content.innerHTML = `${renderItems('Itens já enviados', sent, true)}${renderItems('Novos itens', pending, false)}${!sent.length && !pending.length ? '<div class="garcom-empty" style="margin-top:13px">A comanda está vazia. Escolha um item do cardápio na área abaixo.</div>' : ''}<div class="garcom-total-lines"><div class="garcom-total-line"><span>Itens enviados</span><span>${money(sentTotal)}</span></div><div class="garcom-total-line"><span>Itens novos</span><span>${money(pendingTotal)}</span></div><div class="garcom-total-line grand"><span>Total da conta</span><strong>${money(total)}</strong></div></div><div class="garcom-order-section"><h3>Identificação e pagamento</h3><button type="button" class="garcom-button" data-action="customer" style="width:100%;justify-content:space-between">${esc(draft.customerName || 'Identificar cliente')}<span>Alterar</span></button><div class="garcom-payment-grid">${[['pix','PIX'],['credit','Crédito'],['debit','Débito'],['cash','Dinheiro']].map(([id,label]) => `<button type="button" class="${(draft.payment || 'pix') === id ? 'active' : ''}" data-action="payment" data-payment="${id}">${label}</button>`).join('')}</div></div><div class="garcom-current-actions"><button type="button" class="garcom-button primary" data-action="send" ${pending.length && !state.processing ? '' : 'disabled'}>Enviar novos itens à cozinha →</button>${hasOrder ? `<button type="button" class="garcom-button good" data-action="close" ${pending.length || state.processing ? 'disabled' : ''}>Fechar mesa após pagamento →</button>` : ''}</div><span class="garcom-note">Enviar pedido mantém a mesa aberta. O fechamento confirma o pagamento, encerra a conta e libera a mesa.</span>`;
    content.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', event => { const target = event.currentTarget; const action = target.dataset.action; if(action === 'qty') changeDraftQuantity(Number(target.dataset.index), Number(target.dataset.delta)); if(action === 'payment') setPayment(target.dataset.payment); if(action === 'customer') setCustomer(); if(action === 'send') sendToKitchen(); if(action === 'close') closeTable(); }));
  }
  function renderMenu(){
    const menu = byId('garcomMenuGrid'); if(!menu) return;
    const term = normalizeName(state.search);
    const products = (Array.isArray(data()?.items) ? data().items : []).filter(item => !item.isPaused && (!term || normalizeName(`${item.name || ''} ${item.desc || ''} ${item.id || ''}`).includes(term)));
    menu.innerHTML = products.length ? products.map(item => { const productImage = item.img || window.blankSVG?.() || ''; return `<button type="button" class="garcom-menu-item" data-action="product" data-product-id="${esc(item.id)}"><img class="garcom-menu-item-image" src="${esc(productImage)}" alt="${esc(item.name || 'Produto')}" loading="lazy"><code>${esc(item.id || 'item')} · ${esc(item.category || 'cardápio')}</code><strong>${esc(item.name || 'Item')}</strong><span>${money(window.getItemSalePrice?.(item) ?? item.price)}</span></button>`; }).join('') : '<div class="garcom-menu-empty">Nenhum produto encontrado no cardápio.</div>';
    const input = byId('garcomProductSearch'); if(input && input.value !== state.search) input.value = state.search;
    menu.querySelectorAll('[data-action="product"]').forEach(button => button.addEventListener('click', () => addProduct(button.dataset.productId)));
  }
  function renderKitchen(){
    const list = byId('garcomKitchenList'); if(!list) return; const active = orders().filter(order => activeOrder(order) && (order.tableId || order.pdvTable) && (order.serviceType === 'mesa' || order.source === 'garcom')).sort((a,b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).slice(0,8); list.innerHTML = active.length ? active.map(order => `<div class="garcom-kitchen-row"><span>${esc((order.serviceType === 'mesa' || order.source === 'garcom') ? window.getPdvTableLabel(order.tableId ?? order.pdvTable, order.tableName || order.userName) : (order.userName || `Mesa ${order.pdvTable || order.tableId}`))}</span><strong>${esc(({pending:'Em análise',preparing:'Em produção',in_production:'Em produção',ready:'Pronto para entrega',ready_for_delivery:'Pronto para entrega'}[normalizeOrderStatus(order.status)] || 'Em atendimento'))}</strong></div>`).join('') : '<div style="color:#81766d;font-size:10px">Nenhum pedido do salão aguardando atendimento da cozinha.</div>';
  }
  function renderDashboard(){
    const shell = byId('garcomApp'); if(!shell || !state.session) return; const tables = tableList(); announceReadyTables(tables); const busy = tables.filter(tableHasActiveOrder).length; const free = Math.max(0, tables.length - busy); const sentCount = tables.reduce((sum, table) => { const order = orderForTable(table); return sum + (activeOrder(order) ? (order?.items?.length || 0) : 0); }, 0); byId('garcomWelcomeName').textContent = state.session.name; byId('garcomAccountPhone').textContent = state.session.phone || 'Número não informado'; byId('garcomOpenTables').textContent = busy; byId('garcomSentOrders').textContent = sentCount; byId('garcomFreeTables').textContent = free; const selected = tableList().find(table => String(table.id) === String(state.currentTableId)); const selectedDraft = selected ? draftFor(selected.id) : null;     const selectedOrder = selected ? (activeOrder(orderForTable(selected)) ? orderForTable(selected) : null) : null; byId('garcomCurrentTotal').textContent = money((selectedOrder?.total || itemsTotal(selectedOrder?.items)) + itemsTotal(selectedDraft?.items)); byId('garcomCurrentTotalHint').textContent = selected ? selected.name || 'Mesa atual' : 'Selecione uma mesa';     const grid = byId('garcomTablesGrid'); if(grid) grid.innerHTML = tables.length ? tables.map(tableCard).join('') : '<div class="garcom-empty">Nenhuma mesa foi cadastrada pelo administrador.</div>'; grid?.querySelectorAll('[data-action="table"]').forEach(card => { card.addEventListener('click', event => { if(event.target.closest('[data-action="pickup"]')) return; openTable(card.dataset.tableId); }); card.addEventListener('keydown', event => { if((event.key === 'Enter' || event.key === ' ') && !event.target.closest('[data-action="pickup"]')){ event.preventDefault(); openTable(card.dataset.tableId); } }); }); grid?.querySelectorAll('[data-action="pickup"]').forEach(button => button.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); pickUpOrder(button.dataset.tableId, button.dataset.orderId); })); renderMenu(); renderCurrent(); renderKitchen();
  }
  function subscribeMenu(){
    if(!window.db || !window.doc || !window.onSnapshot || state.unsubscribeMenu) return;
    try { state.unsubscribeMenu = window.onSnapshot(window.doc(window.db, 'config', 'cardapioData'), snapshot => { if(!snapshot.exists()) return; const incoming = snapshot.data(); const current = data(); if(current && incoming){ Object.assign(current, incoming); renderDashboard(); renderAdminGarcons(); } }); } catch(error){ console.warn('Sincronização das mesas do garçom indisponível:', error); }
  }
  async function attemptLogin(){
    const identifier = byId('loginUser')?.value.trim() || ''; const name = byId('loginPass')?.value.trim() || ''; await fetchGarcons(); const garcom = findGarcom(identifier, name); if(!garcom){ const hint = byId('authHint'); if(hint){ hint.textContent = 'Garçom não encontrado ou cadastro inativo. Confira o número e o nome completo.'; hint.style.color = '#ff9a70'; } window.alert('Garçom não encontrado ou cadastro inativo. Confira o número e o nome completo.'); return false; } exposeSession(garcom); try { await window.updateDoc(window.doc(window.db, 'garcons', String(garcom.id)), { lastLoginAt:new Date().toISOString() }); } catch(_) {} byId('loginPass').value = ''; byId('authModal')?.classList.remove('open'); setupDashboard(); hideLegacy(); state.initialized = true; subscribeMenu(); state.refreshTimer = setInterval(renderDashboard, 1500); notice('Sessão de garçom iniciada. Selecione uma mesa para começar o atendimento.'); renderDashboard(); return true;
  }
  function setupLoginCapture(){
    const button = byId('loginSubmit'); if(!button || button.dataset.garcomCapture === '1') return; button.dataset.garcomCapture = '1'; const intercept = event => { if(!looksLikeGarcomLogin()) return; event.preventDefault(); event.stopImmediatePropagation(); attemptLogin(); }; button.addEventListener('click', intercept, true); byId('loginPass')?.addEventListener('keydown', event => { if(event.key !== 'Enter' || !looksLikeGarcomLogin()) return; event.preventDefault(); event.stopImmediatePropagation(); attemptLogin(); }, true);     const hint = byId('authHint'); if(hint) { hint.textContent = ''; hint.style.display = 'none'; } const loginUser = byId('loginUser'); const loginPass = byId('loginPass'); if(loginUser) { loginUser.placeholder = 'Digite sua identificação'; loginUser.addEventListener('input', refreshLoginPresentation); } if(loginPass) { loginPass.placeholder = 'Digite sua senha'; loginPass.addEventListener('input', refreshLoginPresentation); }
  }
    function garcomReport(garcom){
    const history = garcomOrders(garcom);
    const finished = history.filter(order => ['delivered','closed','fechado','finalizado'].includes(normalizeOrderStatus(order.status)) || String(order.paymentStatus || '').toLowerCase() === 'paid');
    const open = history.filter(order => !finished.includes(order) && !['cancelled','canceled'].includes(normalizeOrderStatus(order.status)));
    return { history, finished, open, revenue:finished.reduce((sum, order) => sum + orderAmount(order), 0) };
  }
  function ensureGarcomHistoryModal(){
    let modal = byId('garcomHistoryModal');
    if(!modal){
      document.body.insertAdjacentHTML('beforeend', `<div class="modal" id="garcomHistoryModal"><div class="card brasa-detail-card" role="dialog" aria-modal="true" aria-labelledby="garcomHistoryTitle" style="max-width:760px;max-height:88vh;overflow-y:auto"><div class="brasa-detail-header"><div><small style="color:#ff9b72;font:700 9px 'IBM Plex Mono',monospace;letter-spacing:.08em;text-transform:uppercase">Desempenho individual</small><h3 id="garcomHistoryTitle">Histórico do garçom</h3><p id="garcomHistorySubtitle" style="margin:5px 0 0;color:#9d9287;font-size:11px">Comandas atendidas e receita recebida.</p></div><button type="button" class="pill" data-close-garcom-history aria-label="Fechar">×</button></div><div id="garcomHistorySummary" class="garcom-history-summary"></div><div id="garcomHistoryList" class="garcom-history-list"></div><div class="brasa-card-actions" style="justify-content:flex-end;margin-top:12px"><button type="button" class="pill" data-close-garcom-history>Fechar histórico</button></div></div></div>`);
      modal = byId('garcomHistoryModal');
      modal?.addEventListener('click', event => { if(event.target === modal || event.target.closest('[data-close-garcom-history]')) modal.classList.remove('open'); });
    }
    return modal;
  }
  function openGarcomHistory(id){
    const garcom = state.garcons.find(item => String(item.id) === String(id)); if(!garcom) return;
    const report = garcomReport(garcom); const modal = ensureGarcomHistoryModal(); if(!modal) return; modal.classList.add('open'); modal.setAttribute('data-garcom-history-open','true');
    byId('garcomHistoryTitle').textContent = `Histórico: ${garcom.name || 'Garçom'}`;
    byId('garcomHistorySubtitle').textContent = `${garcom.phone || 'Número não informado'} · ${report.history.length} comanda(s) vinculada(s)`;
    byId('garcomHistorySummary').innerHTML = `<div class="garcom-history-kpi"><span>Comandas</span><strong>${report.history.length}</strong></div><div class="garcom-history-kpi"><span>Receita recebida</span><strong>${money(report.revenue)}</strong></div><div class="garcom-history-kpi"><span>Em aberto</span><strong>${report.open.length}</strong></div><div class="garcom-history-kpi"><span>Ticket médio</span><strong>${money(report.finished.length ? report.revenue / report.finished.length : 0)}</strong></div>`;
    const list = byId('garcomHistoryList');
    list.innerHTML = report.history.length ? report.history.map(order => { const status = ({ready:'Pronto para entrega',delivered:'Entregue',cancelled:'Cancelado',preparing:'Em produção',in_production:'Em produção',pending:'Em análise'}[normalizeOrderStatus(order.status)] || 'Em atendimento'); const table = (order.serviceType === 'mesa' || order.source === 'garcom') ? window.getPdvTableLabel(order.tableId ?? order.pdvTable, order.tableName || order.userName) : (order.userName || `Mesa ${order.tableId || order.pdvTable || '—'}`); const renderer = window.renderExpandableOrderCard; const orderDate = orderTimestamp(order) ? new Date(orderTimestamp(order)).toLocaleString('pt-BR') : 'Data não informada'; return `<div class="garcom-history-entry"><div class="brasa-card-subline" style="margin-bottom:6px"><span>${esc(table)}</span><strong>${esc(status)} · ${money(orderAmount(order))}</strong></div>${typeof renderer === 'function' ? renderer(order,{context:'admin',showClient:true}) : `<div class="garcom-history-kpi"><span>${esc(orderDate)}</span><strong>${esc(order.id || 'Pedido')}</strong></div>`}</div>`; }).join('') : '<div class="garcom-history-empty">Este garçom ainda não possui comandas vinculadas.</div>';
    modal.style.zIndex = '560';
    modal.classList.add('open');
    window.bindOrderHistoryAccordion?.();
  }
  window.openGarcomHistory = openGarcomHistory;
  function renderAdminGarcons(){
    const panel = byId('garconsPanel'); if(!panel) return; const search = (byId('garcomSearchInput')?.value || state.search || '').trim().toLowerCase(); const list = state.garcons.filter(item => !search || `${item.name || ''} ${item.phone || ''}`.toLowerCase().includes(search)); const tables = tableList(); const activeTables = tables.filter(tableHasActiveOrder).length; const kitchen = orders().filter(order => activeOrder(order) && ['pending','preparing','in_production'].includes(String(order.status || '').toLowerCase()) && (order.serviceType === 'mesa' || order.source === 'garcom')).length; byId('garcomTotalCount').textContent = state.garcons.length; byId('garcomActiveCount').textContent = state.garcons.filter(item => item.active !== false).length; byId('garcomOpenTablesCount').textContent = activeTables; byId('garcomKitchenCount').textContent = kitchen; const root = byId('garconsList'); if(!root) return; root.innerHTML = list.length ? list.map(item => { const openTables = tables.filter(table => { const order = orderForTable(table); return activeOrder(order) && orderBelongsToGarcom(order, item); }).length; const report = garcomReport(item); return `<article class="brasa-motoboy-card"><div class="brasa-card-top"><div class="brasa-avatar">G</div><div class="brasa-card-title"><strong>${esc(item.name || 'Garçom')}</strong><small>${esc(item.phone || 'Número não informado')}</small></div></div><div class="brasa-card-metrics"><div><span>Status</span><strong style="font-size:14px;color:${item.active === false ? '#ff9b70' : '#8fdda4'}">${item.active === false ? 'Inativo' : 'Ativo'}</strong></div><div><span>Comandas</span><strong>${report.history.length}</strong></div><div><span>Recebido</span><strong style="font-size:14px">${money(report.revenue)}</strong></div></div><div class="brasa-card-subline"><span>Mesas abertas</span><strong>${openTables}</strong></div><div class="brasa-card-subline"><span>Último acesso</span><strong>${item.lastLoginAt ? new Date(item.lastLoginAt).toLocaleDateString('pt-BR') : 'Ainda não entrou'}</strong></div><div class="brasa-card-actions"><button type="button" class="primary" data-garcom-action="history" data-garcom-id="${esc(item.id)}">Ver histórico</button><button type="button" data-garcom-action="toggle" data-garcom-id="${esc(item.id)}">${item.active === false ? 'Ativar acesso' : 'Desativar acesso'}</button></div></article>`; }).join('') : '<div class="garcom-empty" style="grid-column:1/-1">Nenhum garçom cadastrado. Use o botão acima para criar o primeiro acesso.</div>'; }
  async function toggleGarcom(id){ const item = state.garcons.find(entry => String(entry.id) === String(id)); if(!item || !window.updateDoc) return; const next = item.active === false; try { await window.updateDoc(window.doc(window.db, 'garcons', String(id)), { active:next, status:next ? 'disponivel' : 'inativo', updatedAt:new Date().toISOString() }); item.active = next; item.status = next ? 'disponivel' : 'inativo'; renderAdminGarcons(); window.alert(next ? 'Acesso do garçom ativado.' : 'Acesso do garçom desativado.'); } catch(error){ console.error('Erro ao alterar acesso do garçom:', error); window.alert('Não foi possível alterar o acesso do garçom.'); } }
  function setupAdmin(){
    byId('tabGarcons')?.addEventListener('click', () => { document.querySelectorAll('.admin-panel').forEach(panel => panel.classList.add('hidden')); byId('garconsPanel')?.classList.remove('hidden'); document.querySelectorAll('.admin-tabs button').forEach(button => button.classList.remove('active')); byId('tabGarcons')?.classList.add('active'); renderAdminGarcons(); });
    byId('tabEstoque')?.addEventListener('click', () => { document.querySelectorAll('.admin-panel').forEach(panel => panel.classList.add('hidden')); byId('estoquePanel')?.classList.remove('hidden'); document.querySelectorAll('.admin-tabs button').forEach(button => button.classList.remove('active')); byId('tabEstoque')?.classList.add('active'); window.EstoqueModule?.render(); });
    byId('tabFinanceiro')?.addEventListener('click', () => { document.querySelectorAll('.admin-panel').forEach(panel => panel.classList.add('hidden')); byId('financeiroPanel')?.classList.remove('hidden'); document.querySelectorAll('.admin-tabs button').forEach(button => button.classList.remove('active')); byId('tabFinanceiro')?.classList.add('active'); window.FinanceiroModule?.render(); window.FinanceiroModule?.startRefresh?.(); });
    byId('tabTotems')?.addEventListener('click', () => { document.querySelectorAll('.admin-panel').forEach(panel => panel.classList.add('hidden')); byId('totemsPanel')?.classList.remove('hidden'); document.querySelectorAll('.admin-tabs button').forEach(button => button.classList.remove('active')); byId('tabTotems')?.classList.add('active'); window.TotemModule?.renderAdmin(); });
    byId('btnOpenGarcomModal')?.addEventListener('click', () => { if(!window.currentUser?.isAdmin){ window.alert('Apenas o administrador pode cadastrar garçons.'); return; } byId('garcomForm')?.reset(); byId('garcomModal')?.classList.add('open'); });
    byId('garcomCancel')?.addEventListener('click', () => byId('garcomModal')?.classList.remove('open'));
    byId('garcomSearchInput')?.addEventListener('input', event => { state.search = event.target.value; renderAdminGarcons(); });
    byId('garconsList')?.addEventListener('click', event => { const button = event.target.closest('[data-garcom-action]'); if(!button) return; if(button.dataset.garcomAction === 'history'){ event.preventDefault(); event.stopPropagation(); openGarcomHistory(button.dataset.garcomId); return; } if(button.dataset.garcomAction === 'toggle'){ event.preventDefault(); event.stopPropagation(); toggleGarcom(button.dataset.garcomId); } });
    byId('garcomForm')?.addEventListener('submit', event => { if(!window.currentUser?.isAdmin) return; event.preventDefault(); event.stopImmediatePropagation(); const name = byId('garcomName')?.value.trim() || ''; const phone = byId('garcomPhone')?.value.trim() || ''; const phoneNormalized = normalizeGarcomPhone(phone); const loginNameNormalized = normalizeName(name); if(!name || name.split(/\s+/).length < 2 || phoneNormalized.length < 8){ window.alert('Informe nome completo e um número válido para o garçom.'); return; } if(state.garcons.some(item => normalizeGarcomPhone(item.phoneNormalized || item.phone) === phoneNormalized && normalizeName(item.loginNameNormalized || item.name) === loginNameNormalized)){ window.alert('Já existe um garçom com este número e nome.'); return; } (async () => { try { const created = await window.addDoc(window.collection(window.db, 'garcons'), { name, phone, phoneNormalized, loginNameNormalized, createdAt:Date.now(), active:true, status:'disponivel' }); const cachedGarcom = { id:created?.id || `local-${Date.now()}`, name, phone, phoneNormalized, loginNameNormalized, active:true, status:'disponivel' }; state.garcons = [...state.garcons.filter(item => String(item.id) !== String(cachedGarcom.id)), cachedGarcom]; window.garcons = state.garcons; cacheGarcons(state.garcons); byId('garcomForm')?.reset(); byId('garcomModal')?.classList.remove('open'); await fetchGarcons(); renderAdminGarcons(); window.alert('Garçom cadastrado. O acesso é número + nome completo.'); } catch(error){ console.error('Falha ao cadastrar garçom:', error); window.alert('Não foi possível cadastrar o garçom.'); } })(); }, true);
  }
  function setupDashboard(){ const root = byId('garcomApp'); if(!root || root.dataset.bound === '1') return; root.dataset.bound = '1'; byId('garcomLogout')?.addEventListener('click', leaveMode); byId('garcomRefresh')?.addEventListener('click', () => { renderDashboard(); notice('Mesas e pedidos atualizados.'); }); byId('garcomProductSearch')?.addEventListener('input', event => { state.search = event.target.value; renderMenu(); }); }
  async function enterMode(garcom){ exposeSession(garcom); hideLegacy(); setupDashboard(); subscribeMenu(); state.refreshTimer = setInterval(renderDashboard, 1500); notice('Sessão de garçom iniciada. Selecione uma mesa para começar o atendimento.'); renderDashboard(); }
  async function boot(){ setupLoginCapture(); setupAdmin(); await fetchGarcons(); const stored = readSession(); const verified = stored && state.garcons.find(item => String(item.id) === String(stored.id) && item.active !== false); if(verified) setTimeout(() => enterMode(verified), 0); else if(stored) localStorage.removeItem(SESSION_KEY); }
  const startGarcomModule = () => { window.__garcomModuleReady = Promise.resolve().then(boot); };
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(startGarcomModule, 0), {once:true}); else setTimeout(startGarcomModule, 0);
})();
