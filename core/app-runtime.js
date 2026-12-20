// === FUNÇÃO PARA LISTAR CLIENTES COM PEDIDOS (FIREBASE) ===

async function renderCustomers() {
  const container = document.getElementById("customersList");
  container.innerHTML = `<p style="color:#888;">Carregando clientes...</p>`;

  try {
    let orders = [];
    const snapshot = await getDocs(ordersCollectionRef);
    orders = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

    if (orders.length === 0) {
      container.innerHTML = `<p style="color:#777;">Nenhum cliente com pedidos encontrados.</p>`;
      return;
    }

    const clientsMap = {};
    for (const o of orders) {
      if (!o.userId || !o.userPhone) continue;
      const nome = (o.userName || "").toLowerCase();
      if (nome.includes("mesa") || nome.includes("comanda")) continue;

      if (!clientsMap[o.userId]) {
        clientsMap[o.userId] = {
          id: o.userId,
          name: o.userName || "Cliente sem nome",
          email: o.userEmail || "",
          phone: o.userPhone || "",
          address: o.address || "Endereço não informado",
          totalOrders: 1,
          totalSpent: o.total || 0,
          lastOrderDate: new Date(o.createdAt).getTime(),
          firstOrderDate: new Date(o.createdAt).getTime(), // Novo campo para o primeiro pedido
        };
      } else {
        clientsMap[o.userId].totalOrders++;
        clientsMap[o.userId].totalSpent += o.total || 0;
        const currentOrderDate = new Date(o.createdAt).getTime();
        if (currentOrderDate > clientsMap[o.userId].lastOrderDate) {
            clientsMap[o.userId].lastOrderDate = currentOrderDate;
        }
        if (currentOrderDate < clientsMap[o.userId].firstOrderDate) {
            clientsMap[o.userId].firstOrderDate = currentOrderDate;
        }
      }
    }

    // Adiciona o activityScore (ex: totalOrders * 1000 + (lastOrderDate / 100000000000))
	    // Isso prioriza pedidos e usa a data como desempate.
	    Object.values(clientsMap).forEach(client => {
	        const daysSinceLastOrder = (Date.now() - client.lastOrderDate) / (1000 * 60 * 60 * 24);
	        // Uma pontuação simples: mais pedidos e menos dias desde o último pedido = mais ativo
	        client.activityScore = client.totalOrders / (daysSinceLastOrder + 1);
	        
	        // === Cálculo do Indicador de Frequência ===
	        const daysBetweenOrders = (client.lastOrderDate - client.firstOrderDate) / (1000 * 60 * 60 * 24);
	        client.frequency = daysBetweenOrders / client.totalOrders; // Média de dias entre pedidos
	    });
	    
	    // === Detecção de Possíveis Duplicados (Simples) ===
	    const clientsArray = Object.values(clientsMap);
	    clientsArray.forEach(clientA => {
	        clientA.isPossibleDuplicate = false;
	        const phoneA = clientA.phone.replace(/\D/g, '');
	        const nameA = clientA.name.toLowerCase().trim();
	        
	        for (const clientB of clientsArray) {
	            if (clientA.id === clientB.id) continue;
	            
	            const phoneB = clientB.phone.replace(/\D/g, '');
	            const nameB = clientB.name.toLowerCase().trim();
	            
	            // Comparação de telefone: se o telefone for o mesmo, mas o ID for diferente (o que não deveria acontecer, mas pode indicar um erro de dados)
	            // Ou se o telefone for parecido (ex: um com 9 dígitos e outro com 10, mas o final é o mesmo)
	            const isPhoneMatch = phoneA === phoneB || (phoneA.length > 5 && phoneB.length > 5 && (phoneA.includes(phoneB) || phoneB.includes(phoneA)));
	            
	            // Comparação de nome: se os nomes forem muito parecidos (ex: usando uma métrica simples de substring ou distância)
	            // Aqui, vamos usar uma comparação simples de que um nome é substring do outro (ex: "João Silva" e "João")
	            const isNameSimilar = nameA.includes(nameB) || nameB.includes(nameA);
	            
	            if (isPhoneMatch && isNameSimilar) {
	                clientA.isPossibleDuplicate = true;
	                break;
	            }
	        }
	    });

    // Variável global para armazenar a lista de clientes para filtragem/ordenação
    window.allCustomers = Object.values(clientsMap);
    
    // Chama a função de filtro e ordenação inicial
    filterAndSortCustomers();
    
    return; // A renderização será feita por filterAndSortCustomers()
    
  } catch (err) {
    console.error("Erro ao carregar clientes:", err);
    container.innerHTML = `<p style="color:red;">Erro ao carregar clientes do Firebase.</p>`;
  }
}
window.renderCustomers = renderCustomers;

// =========================================================================
// === FUNÇÕES DE FILTRO E ORDENAÇÃO DE CLIENTES (CRM) ===
// =========================================================================

// Variável global para armazenar a lista de clientes (populada em renderCustomers)
// window.allCustomers

// Função auxiliar para gerar tags automáticas (VIP, Fiel, Inativo)
// Função auxiliar para formatar a frequência de pedidos
function formatFrequency(frequencyDays) {
    if (frequencyDays === 0) return '1 pedido/dia (Novo)';
    if (frequencyDays <= 7) return `${(7 / frequencyDays).toFixed(1)} pedidos/semana`;
    if (frequencyDays <= 30) return `${(30 / frequencyDays).toFixed(1)} pedidos/mês`;
    if (frequencyDays > 30 && frequencyDays <= 90) return 'Cliente Recorrente';
    return 'Cliente Esporádico';
}

function generateCustomerTags(client) {
    const tags = [];
    const daysInactivity = 60;
    const msInDay = 1000 * 60 * 60 * 24;
    const daysSinceLastOrder = (Date.now() - client.lastOrderDate) / msInDay;

    // VIP → total gasto > R$ 500
    if (client.totalSpent > 500) {
        tags.push({ name: 'VIP', color: '#ffc107' }); // Amarelo/Dourado
    }

    // Fiel → mais de 20 pedidos
    if (client.totalOrders > 20) {
        tags.push({ name: 'Fiel', color: '#28a745' }); // Verde
    }

    // Inativo → sem pedidos há mais de 60 dias
    if (daysSinceLastOrder > daysInactivity) {
        tags.push({ name: 'Inativo', color: '#dc3545' }); // Vermelho
    }
    
    return tags;
}

function filterAndSortCustomers() {
    const container = document.getElementById("customersList");
    if (!window.allCustomers) {
        container.innerHTML = `<p style="color:#888;">Nenhum dado de cliente carregado.</p>`;
        return;
    }

    let filteredCustomers = [...window.allCustomers];
    const searchTerm = document.getElementById("customerSearchInput").value.toLowerCase().trim();
    const sortKey = document.getElementById("customerSortSelect").value;

    // 1. Filtragem
    if (searchTerm) {
        filteredCustomers = filteredCustomers.filter(u => 
            u.name.toLowerCase().includes(searchTerm) || 
            u.phone.replace(/\D/g,'').includes(searchTerm.replace(/\D/g,''))
        );
    }

    // 2. Ordenação
    filteredCustomers.sort((a, b) => {
        switch (sortKey) {
            case 'totalOrdersDesc':
                return b.totalOrders - a.totalOrders;
            case 'totalOrdersAsc':
                return a.totalOrders - b.totalOrders;
            case 'totalSpentDesc':
                return b.totalSpent - a.totalSpent;
            case 'totalSpentAsc':
                return a.totalSpent - b.totalSpent;
            case 'lastOrderDateDesc':
                return b.lastOrderDate - a.lastOrderDate; // Mais recente (maior timestamp)
            case 'lastOrderDateAsc':
                return a.lastOrderDate - b.lastOrderDate; // Mais antigo (menor timestamp)
            case 'activityScoreDesc':
                return b.activityScore - a.activityScore;
            default:
                return 0;
        }
    });

    // 3. Renderização
    if (filteredCustomers.length === 0) {
        container.innerHTML = `<p style="color:#777;">Nenhum cliente encontrado com os critérios de busca/filtro.</p>`;
        return;
    }

    const html = filteredCustomers.map(u => {
        const lastOrderDate = u.lastOrderDate ? new Date(u.lastOrderDate).toLocaleDateString('pt-BR') : 'N/A';
        const totalSpent = formatBRL(u.totalSpent);
        
        // =========================================================
        // [NOVO] CHAMADA DE INJEÇÃO PARA STATUS DE CUPOM INTELIGENTE NO ADMIN
        // =========================================================
        const clientOrders = (orders || []).filter(o => o.userId === u.id); // Busca pedidos
        const adminSmartCoupon = generateSmartCoupons(u, clientOrders);
        
        const smartCouponStatus = adminSmartCoupon 
            ? `<div style="font-size:12px; color:#dc3545; font-weight:bold;">🏆 Cupom: ${adminSmartCoupon.code}</div>`
            : `<div style="font-size:12px; color:#28a745;">Cupom: Nenhum</div>`;
        // =========================================================
        
        // Geração das tags
	        // Geração das tags
	        const tags = generateCustomerTags(u);
	        
	        // Adiciona a tag de Duplicado, se aplicável
	        if (u.isPossibleDuplicate) {
	            tags.push({ name: 'Possível duplicado', color: '#ff4500' }); // Laranja/Vermelho para aviso
	        }
	        
	        const tagsHtml = tags.map(tag => `
            <span style="
                background-color: ${tag.color}; 
                color: white; 
                padding: 2px 8px; 
                border-radius: 10px; 
                font-size: 10px; 
                font-weight: bold; 
                margin-right: 5px;
            ">${tag.name}</span>
        `).join('');
        
	        return `
	            <div style="
	                background:#fff;
	                padding:14px 16px;
	                border-radius:12px;
	                margin-bottom:10px;
	                box-shadow:0 3px 10px rgba(0,0,0,0.05);
	                display:flex;
	                justify-content:space-between;
	                align-items:center;
	                flex-wrap:wrap;
	            ">
	                <div style="flex:1; min-width:200px;">
	                    <div style="font-weight:bold; font-size:16px;">${u.name}</div>
	                    <div style="font-size:12px; color:#666;">${u.phone}</div>
	                </div>
	                <div style="text-align:right; min-width:150px;">
	                    <div style="font-size:12px; color:#666;">Frequência: 
	                        <span style="font-weight:bold; color: ${u.frequency <= 7 ? '#28a745' : u.frequency <= 30 ? '#ffc107' : '#dc3545'};">
	                            ${formatFrequency(u.frequency)}
	                        </span>
	                    </div>
	                    <div style="font-size:12px; color:#666;">Último pedido: ${lastOrderDate}</div>
	                </div>
	                <div style="min-width:100px; text-align:right;">
	                    <div style="font-weight:bold;">${totalSpent}</div>
	                    <div style="font-size:12px; color:#666;">${u.totalOrders} pedidos</div>
	                </div>
<div style="margin-top:10px; width:100%;">
		                    ${tagsHtml}
		                    ${renderLoyaltyBadge(u)}
		                    ${smartCouponStatus}
		                    ${window.CashbackModule ? window.CashbackModule.renderSaldoCard(u.id) : ''}
		                    ${window.FiadoModule ? window.FiadoModule.renderFiadoButton(u.id, u.name) : ''}
	                    <button onclick="showOrderHistory('${u.id}', '${u.name}')" style="
                        background-color: var(--primary);
                        color: white;
                        border: none;
                        padding: 5px 10px;
                        border-radius: 5px;
                        cursor: pointer;
                        font-size: 12px;
                        margin-left: 10px;
                    ">Ver Histórico</button>
                    <button onclick="window.open('https://wa.me/55${u.phone ? u.phone.replace(/\\D/g, '') : ''}', '_blank')" style="
                        background-color: #25D366;
                        color: white;
                        border: none;
                        padding: 5px 10px;
                        border-radius: 5px;
                        cursor: pointer;
                        font-size: 12px;
                        margin-left: 5px;
                        display: inline-flex;
                        align-items: center;
                        gap: 5px;
                    " title="Entrar em contato via WhatsApp">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="white" xmlns="http://www.w3.org/2000/svg">
                            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/>
                        </svg>
                        WhatsApp
                    </button>
	                </div>
		            </div>
        `;
	    }).join("");
	
	    container.innerHTML = html;
	}
	
	window.filterAndSortCustomers = filterAndSortCustomers;

// =========================================================================
// === FUNÇÕES DO MODAL DE HISTÓRICO DE PEDIDOS (CRM) ===
// =========================================================================

// Função auxiliar para formatar o status do pedido
function formatOrderStatus(status, order = null) {
    if (order?.decisionStatus === 'expired') return '<span style="color:#c97878;font-weight:600;">Cancelado · prazo de aceite expirado</span>';
    if (order?.decisionStatus === 'rejected' || status === 'cancelled' || status === 'canceled') return '<span style="color:#c97878;font-weight:600;">Recusado pela loja</span>';
    if (order?.decisionStatus === 'accepted') return '<span style="color:#72b78b;font-weight:600;">Aceito pela loja</span>';
    const statusMap = {
        'pending': 'Em análise',
        'preparing': 'Em produção',
        'accepted': 'Em produção',
        'in_production': 'Em produção',
        'ready': 'Pronto para entrega',
        'ready_for_delivery': 'Pronto para entrega',
        'delivering': 'Em entrega',
        'out_for_delivery': 'Saiu para entrega',
        'cancellation_requested': 'Cancelamento em análise',
        'delivered': 'Entregue'
    };
    const statusColor = {
        'pending': '#d99a68', 'preparing': '#7fa6a0', 'accepted': '#7fa6a0', 'in_production': '#7fa6a0',
        'ready': '#79aeb7', 'ready_for_delivery': '#79aeb7', 'delivering': '#79aeb7', 'out_for_delivery': '#79aeb7', 'delivered': '#72b78b'
    };
    const text = statusMap[status] || 'Em análise';
    const color = statusColor[status] || '#d99a68';
    return `<span style="color: ${color}; font-weight: 600;">${text}</span>`;
}

function ensureOrderHistoryModal() {
    let modal = document.getElementById('orderHistoryModal');
    if (modal) return modal;
    if (!document.body) return null;

    document.body.insertAdjacentHTML('beforeend', `
      <div class="modal" id="orderHistoryModal">
        <div class="card brasa-detail-card" role="dialog" aria-modal="true" aria-labelledby="historyModalTitle" style="max-width:680px;max-height:85vh;overflow-y:auto;">
          <div class="brasa-detail-header">
            <div>
              <small>Relacionamento e pedidos</small>
              <h3 id="historyModalTitle">Histórico de pedidos</h3>
              <p id="historyClientInfo">Pedidos do cliente selecionado.</p>
            </div>
            <button type="button" class="pill" onclick="closeOrderHistoryModal()" aria-label="Fechar histórico">&times;</button>
          </div>
          <div id="historyOrdersList" class="order-history-list">
            <p style="color:#888;">Carregando histórico...</p>
          </div>
          <div style="display:flex;justify-content:flex-end;margin-top:16px;">
            <button type="button" class="btn" onclick="closeOrderHistoryModal()">Fechar</button>
          </div>
        </div>
      </div>
    `);
    return document.getElementById('orderHistoryModal');
}

function bindOrderHistoryAccordion() {
    if (window.__orderHistoryAccordionBound) return;
    document.addEventListener('click', event => {
        if (!(event.target instanceof Element)) return;
        const toggle = event.target.closest('[data-order-history-toggle]');
        if (!toggle) return;
        const detailsId = toggle.getAttribute('aria-controls');
        const details = detailsId ? document.getElementById(detailsId) : null;
        if (!details) return;
        const shouldExpand = toggle.getAttribute('aria-expanded') !== 'true';
        toggle.setAttribute('aria-expanded', String(shouldExpand));
        details.hidden = !shouldExpand;
        toggle.closest('.order-history-card')?.classList.toggle('is-expanded', shouldExpand);
    });
    window.__orderHistoryAccordionBound = true;
}

function orderHistoryEscape(value) {
    if (typeof escapeOrderText === 'function') return escapeOrderText(value);
    return String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
}

function orderHistoryMoney(value) {
    const amount = Number(value);
    return formatBRL(Number.isFinite(amount) ? amount : 0);
}

function orderHistoryDateObject(value) {
    try {
        if (value?.toDate) return value.toDate();
        if (value?.toMillis) return new Date(value.toMillis());
        if (value && typeof value === 'object' && Number.isFinite(Number(value.seconds))) {
            return new Date(Number(value.seconds) * 1000 + Math.floor(Number(value.nanoseconds || 0) / 1000000));
        }
    } catch (_) {
        // Usa o fallback abaixo para manter o histórico renderizável mesmo com data legada.
    }
    return new Date(value);
}

function orderHistoryDateTime(value) {
    const date = orderHistoryDateObject(value);
    if (!Number.isFinite(date.getTime())) return { date: 'Data não informada', time: '' };
    return {
        date: date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }),
        time: date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    };
}

function orderHistoryPaymentLabel(value) {
    const labels = { cash: 'Dinheiro', credit: 'Cartão de crédito', debit: 'Cartão de débito', pix: 'PIX' };
    return labels[value] || value || 'Não informado';
}

function renderExpandableOrderCard(order, options = {}) {
    const rawId = String(order?.id ?? 'sem-id');
    const sequence = (window.__orderHistoryCardSequence = (window.__orderHistoryCardSequence || 0) + 1);
    const detailsId = `order-history-details-${sequence}`;
    const summaryId = `order-history-summary-${sequence}`;
    const orderNumber = order?.orderNumber || rawId.slice(0, 7).toUpperCase();
    const dateTime = orderHistoryDateTime(order?.createdAt);
    const total = Number(order?.total ?? order?.totalGeral ?? 0);
    const statusHtml = typeof formatOrderStatus === 'function' ? formatOrderStatus(order?.status, order) : orderHistoryEscape(order?.status || 'Em análise');
    const payment = orderHistoryPaymentLabel(order?.paymentMethod);
    const address = order?.address || order?.deliveryAddress || 'Endereço não informado';
    const subtotal = order?.subtotal !== undefined ? Number(order.subtotal) : total - Number(order?.deliveryFee || 0) + Number(order?.discount || 0);
    const deliveryFee = Number(order?.deliveryFee || 0);
    const discount = Number(order?.discount || order?.discountValue || 0);
    const quantityText = item => Math.max(1, Number(item?.qty ?? item?.quantity ?? 1) || 1);
    const items = Array.isArray(order?.items) ? order.items : [];
    const itemsHtml = items.length ? items.map(item => {
        const quantity = quantityText(item);
        const itemTotal = Number(item?.totalPrice ?? item?.total ?? ((Number(item?.price) || 0) * quantity));
        const addons = Array.isArray(item?.addons) && item.addons.length
            ? `<small>Adicionais: ${item.addons.map(addon => `${Math.max(1, Number(addon?.qty ?? addon?.quantity ?? 1) || 1)}x ${orderHistoryEscape(addon?.name || 'Adicional')}`).join(', ')}</small>`
            : '';
        return `<div class="order-history-item"><span>${quantity}x ${orderHistoryEscape(item?.name || item?.title || 'Produto')}${addons}</span><strong>${orderHistoryMoney(itemTotal)}</strong></div>`;
    }).join('') : '<div class="order-history-item"><span>Itens não informados.</span></div>';
    const clientLine = options.showClient ? `<div class="order-history-detail-line"><span class="order-history-detail-label">Cliente</span><span class="order-history-detail-value">${orderHistoryEscape(order?.userName || 'Cliente não informado')}</span></div>` : '';
    const motoboyLine = order?.motoboyName ? `<div class="order-history-detail-line"><span class="order-history-detail-label">Motoboy</span><span class="order-history-detail-value">${orderHistoryEscape(order.motoboyName)}</span></div>` : '';
    const deliveredLine = order?.deliveredAt ? `<div class="order-history-detail-line"><span class="order-history-detail-label">Concluído em</span><span class="order-history-detail-value">${orderHistoryDateTime(order.deliveredAt).date} às ${orderHistoryDateTime(order.deliveredAt).time}</span></div>` : '';
    const riderEarningLine = options.context === 'motoboy' ? `<div class="order-history-total-line rider-earning"><span>Valor recebido pela entrega</span><strong>${orderHistoryMoney(Number(order?.deliveryEarning ?? order?.deliveryFee ?? 0))}</strong></div>` : '';
    const extraDetails = options.extraDetails || '';
    const actions = options.actionsHtml ? `<div class="order-history-actions">${options.actionsHtml}</div>` : '';
    const statusLabel = order?.decisionStatus === 'rejected' ? 'Recusado pela loja' : order?.decisionStatus === 'accepted' ? 'Aceito pela loja' : (order?.status || 'Em análise');

    return `<article class="order-history-card" data-order-id="${orderHistoryEscape(rawId)}">
      <button type="button" class="order-history-summary" data-order-history-toggle aria-expanded="false" aria-controls="${detailsId}" id="${summaryId}">
        <span class="order-history-summary-main"><span class="order-history-summary-title">Pedido #${orderHistoryEscape(orderNumber)}</span><span class="order-history-summary-meta">${dateTime.date}${dateTime.time ? ` às ${dateTime.time}` : ''} · ${orderHistoryEscape(statusLabel)}</span></span>
        <span class="order-history-summary-total">${orderHistoryMoney(total)}</span>
        <span class="order-history-summary-status">${statusHtml}</span>
        <span class="order-history-chevron" aria-hidden="true">⌄</span>
      </button>
      <div class="order-history-details" id="${detailsId}" role="region" aria-labelledby="${summaryId}" hidden>
        <div class="order-history-detail-grid">
          <div class="order-history-detail-line"><span class="order-history-detail-label">ID do pedido</span><span class="order-history-detail-value">${orderHistoryEscape(rawId)}</span></div>
          <div class="order-history-detail-line"><span class="order-history-detail-label">Data e hora</span><span class="order-history-detail-value">${dateTime.date}${dateTime.time ? ` às ${dateTime.time}` : ''}</span></div>
          <div class="order-history-detail-line"><span class="order-history-detail-label">Status</span><span class="order-history-detail-value">${statusHtml}</span></div>
          <div class="order-history-detail-line"><span class="order-history-detail-label">Pagamento</span><span class="order-history-detail-value">${orderHistoryEscape(payment)}</span></div>
          ${clientLine}
          ${motoboyLine}
          ${deliveredLine}
          <div class="order-history-detail-line wide"><span class="order-history-detail-label">Endereço</span><span class="order-history-detail-value">${orderHistoryEscape(address)}</span></div>
        </div>
        <div class="order-history-items"><span class="order-history-items-title">Itens do pedido</span>${itemsHtml}</div>
        <div class="order-history-totals">
          <div class="order-history-total-line"><span>Subtotal</span><span>${orderHistoryMoney(subtotal)}</span></div>
          ${deliveryFee ? `<div class="order-history-total-line"><span>Taxa de entrega</span><span>${orderHistoryMoney(deliveryFee)}</span></div>` : ''}
          ${riderEarningLine}
          ${discount ? `<div class="order-history-total-line"><span>Desconto</span><span>- ${orderHistoryMoney(discount)}</span></div>` : ''}
          <div class="order-history-total-line final"><span>Total</span><span>${orderHistoryMoney(total)}</span></div>
        </div>
        ${extraDetails ? `<div class="order-history-extra">${extraDetails}</div>` : ''}
        ${actions}
      </div>
    </article>`;
}

// Função para abrir o modal e carregar o histórico
async function showOrderHistoryModal(userId, userName) {
    const modal = ensureOrderHistoryModal();
    if (!modal) return;
    bindOrderHistoryAccordion();
    const listContainer = document.getElementById('historyOrdersList');
    const infoContainer = document.getElementById('historyClientInfo');
    if (!listContainer || !infoContainer) return;

    infoContainer.textContent = `Cliente: ${userName} (ID: ${userId})`;
    listContainer.innerHTML = `<p style="color:#888;">Carregando pedidos de ${userName}...</p>`;
    modal.style.zIndex = '560';
    modal.classList.add('open');

    try {
        const clientOrders = (Array.isArray(orders) ? orders : [])
            .filter(order => String(order?.userId ?? '') === String(userId))
            .sort((a, b) => orderHistoryDateObject(b.createdAt) - orderHistoryDateObject(a.createdAt));

        if (clientOrders.length === 0) {
            listContainer.innerHTML = `<p style="color:#777;">Nenhum pedido encontrado para este cliente.</p>`;
            return;
        }

        listContainer.innerHTML = clientOrders.map(order => renderExpandableOrderCard(order, { context: 'admin', showClient: true })).join('');
    } catch (err) {
        console.error('Erro ao carregar histórico de pedidos:', err);
        listContainer.innerHTML = '<p style="color:#c97878;">Erro ao carregar histórico. Verifique o console.</p>';
    }
}

// Função para fechar o modal
function closeOrderHistoryModal() {
    document.getElementById("orderHistoryModal")?.classList.remove('open');
}

// Função wrapper para compatibilidade (corrige o erro de referência)
function showOrderHistory(userId, userName) {
    showOrderHistoryModal(userId, userName);
}

window.showOrderHistory = showOrderHistory;
window.showOrderHistoryModal = showOrderHistoryModal;
window.closeOrderHistoryModal = closeOrderHistoryModal;
window.renderExpandableOrderCard = renderExpandableOrderCard;
window.bindOrderHistoryAccordion = bindOrderHistoryAccordion;

// =========================================================================
// === FUNÇÕES DO MODAL DE LINHA DO TEMPO DO PEDIDO ===
// =========================================================================

/**
 * Abre o modal de timeline do pedido e exibe o histórico de status.
 * @param {string} orderId - ID do pedido
 */
function getOrderProgressState(order) {
    const rawStatus = String(order?.status || 'pending');
    const status = ({
        accepted: 'in_production',
        preparing: 'in_production',
        ready: 'ready_for_delivery',
        delivering: 'out_for_delivery'
    })[rawStatus] || rawStatus;
    const riderName = String(order?.motoboyName || '').trim();
    if (order?.decisionStatus === 'rejected') {
        return { percent: 100, label: 'Pedido recusado pela loja', hint: 'A loja encerrou este pedido e a decisão já foi registrada na sua conta.', className: 'is-rejected', active: false };
    }
    if (status === 'cancelled' || status === 'canceled') {
        const approvedByStore = order?.cancellationDecision === 'approved' || order?.cancellationRequest?.status === 'approved';
        return { percent: 100, label: approvedByStore ? 'Pedido cancelado pela loja' : 'Pedido cancelado', hint: approvedByStore ? 'A loja aprovou a solicitação de cancelamento do entregador.' : 'Este pedido foi encerrado como cancelado.', className: 'is-rejected', active: false };
    }
    if (status === 'cancellation_requested' || order?.cancellationRequest?.status === 'requested') {
        return { percent: 80, label: 'Cancelamento em análise', hint: 'A loja está avaliando a solicitação do entregador. A entrega continua ativa até a decisão.', active: true };
    }
    const states = {
        pending: { percent: 18, label: 'Pedido em análise', hint: 'A loja recebeu seu pedido e está confirmando o atendimento.', active: true },
        accepted: { percent: 38, label: 'Pedido aceito', hint: 'A loja aceitou o pedido e está iniciando a preparação.', active: true },
        in_production: { percent: 44, label: 'Em produção', hint: 'Seu pedido está sendo preparado pela equipe da loja.', active: true },
        ready_for_delivery: { percent: 62, label: 'Pronto para entrega', hint: riderName ? `Motoboy ${riderName} foi selecionado e está preparando a saída.` : 'Seu pedido ficou pronto e aguarda a saída para entrega.', active: true },
        out_for_delivery: { percent: 80, label: riderName ? `Saiu com ${riderName}` : 'Saiu para entrega', hint: riderName ? `O motoboy ${riderName} já saiu para entregar o seu pedido.` : 'Seu pedido está a caminho do endereço informado.', active: true },
        delivered: { percent: 100, label: 'Pedido entregue', hint: 'Pedido concluído. Obrigado por pedir com a BrasaBurger!', className: 'is-final', active: false }
    };
    return states[status] || states.pending;
}

function updateOrderTimelineProgress(order) {
    const progress = getOrderProgressState(order);
    const fill = document.getElementById('timelineProgressFill');
    const label = document.getElementById('timelineProgressLabel');
    const percent = document.getElementById('timelineProgressPercent');
    const hint = document.getElementById('timelineProgressHint');
    const track = document.querySelector('#orderProgressCard .order-progress-track');
    if (!fill || !label || !percent || !hint || !track) return progress;
    fill.style.width = `${progress.percent}%`;
    fill.classList.toggle('is-active', Boolean(progress.active));
    fill.classList.toggle('is-final', progress.className === 'is-final');
    fill.classList.toggle('is-rejected', progress.className === 'is-rejected');
    label.textContent = progress.label;
    percent.textContent = `${progress.percent}%`;
    hint.textContent = progress.hint;
    track.setAttribute('aria-valuenow', String(progress.percent));
    return progress;
}

function customerOrderTrackerIsTerminal(order) {
    const status = String(order?.status || 'pending');
    return order?.decisionStatus === 'rejected' || ['delivered', 'cancelled', 'canceled'].includes(status);
}

function renderCustomerOrderTracker(order) {
    const tracker = document.getElementById('customerOrderTracker');
    if (!tracker) return;
    const isCustomerOrder = Boolean(currentUser && !currentUser.isAdmin && order && String(order.userId) === String(currentUser.id));
    if (!isCustomerOrder || window.__customerOrderTrackerDismissedOrderId === order.id) {
        tracker.hidden = true;
        tracker.classList.remove('is-live-delivery');
        if (window.__customerOrderTrackerDismissedOrderId === order.id && order) {
            const reopenBtn = document.getElementById('customerTrackerReopenBtn');
            if (reopenBtn) reopenBtn.classList.toggle('is-visible', !customerOrderTrackerIsTerminal(order));
        }
        return;
    }
    const progress = getOrderProgressState(order);
    const rawDeliveryStatus = String(order?.status || '').toLowerCase();
    const isLiveDelivery = progress.active && ['out_for_delivery', 'delivering', 'cancellation_requested'].includes(rawDeliveryStatus) && Boolean(order?.motoboyId);
    tracker.classList.toggle('is-live-delivery', isLiveDelivery);
    tracker.setAttribute('aria-label', isLiveDelivery ? 'Acompanhamento da entrega em tempo real' : 'Acompanhamento do pedido');
    const orderNumber = order.orderNumber || String(order.id || '').substring(0, 7).toUpperCase();
    const fill = document.getElementById('customerTrackerFill');
    const label = document.getElementById('customerTrackerLabel');
    const percent = document.getElementById('customerTrackerPercent');
    const hint = document.getElementById('customerTrackerHint');
    const rider = document.getElementById('customerTrackerRider');
    const track = tracker.querySelector('.customer-order-tracker-track');
    const riderName = String(order?.motoboyName || '').trim();
    if (rider) {
        rider.textContent = riderName ? `Motoboy responsável: ${riderName}` : '';
        rider.classList.toggle('is-visible', Boolean(riderName));
        rider.setAttribute('aria-hidden', riderName ? 'false' : 'true');
    }
    if (fill) {
        fill.style.width = `${progress.percent}%`;
        fill.classList.toggle('is-active', Boolean(progress.active));
        fill.classList.toggle('is-final', progress.className === 'is-final');
        fill.classList.toggle('is-rejected', progress.className === 'is-rejected');
    }
    if (label) label.textContent = `Pedido #${orderNumber} · ${progress.label}`;
    if (percent) percent.textContent = `${progress.percent}%`;
    if (hint) hint.textContent = progress.hint;
    if (track) track.setAttribute('aria-valuenow', String(progress.percent));
    tracker.classList.toggle('is-terminal', !progress.active);
    tracker.classList.toggle('is-rejected', progress.className === 'is-rejected');
    tracker.hidden = false;
    const reopenBtn = document.getElementById('customerTrackerReopenBtn');
    if (reopenBtn) reopenBtn.classList.remove('is-visible');
    const mapBtn = document.getElementById('customerOrderTrackerMapBtn');
    if (mapBtn) mapBtn.style.display = isLiveDelivery ? '' : 'none';
    window.renderCustomerTrackerExtension?.();
}

function restoreCustomerOrderTrackerForCurrentUser() {
    const tracker = document.getElementById('customerOrderTracker');
    if (!tracker) return;
    if (!currentUser || currentUser.isAdmin) {
        tracker.hidden = true;
        return;
    }
    const trackerKey = `brasa_active_order_tracker_${currentUser.id}`;
    const storedOrderId = localStorage.getItem(trackerKey);
    const orderId = window.__customerOrderTrackerOrderId || storedOrderId;
    if (!orderId || window.__customerOrderTrackerDismissedOrderId === orderId) return;
    const activeOrder = (orders || []).find(item => String(item.id) === String(orderId));
    if (!activeOrder) return;
    window.__customerOrderTrackerOrderId = activeOrder.id;
    renderCustomerOrderTracker(activeOrder);
}

function showCustomerOrderTracker(orderId, fallbackOrder = null) {
    const order = (orders || []).find(item => String(item.id) === String(orderId)) || (fallbackOrder ? { ...fallbackOrder, id: orderId } : null);
    if (!order || !currentUser || currentUser.isAdmin) return;
    window.__customerOrderTrackerOrderId = order.id;
    window.__customerOrderTrackerDismissedOrderId = null;
    if (currentUser?.id) localStorage.setItem(`brasa_active_order_tracker_${currentUser.id}`, String(order.id));
    renderCustomerOrderTracker(order);
}

function hideCustomerOrderTracker() {
    const orderId = window.__customerOrderTrackerOrderId || null;
    window.__customerOrderTrackerDismissedOrderId = orderId;
    const tracker = document.getElementById('customerOrderTracker');
    if (tracker) {
        tracker.hidden = true;
        tracker.classList.remove('is-live-delivery');
    }
    closeCustomerLiveMap();
    const reopenBtn = document.getElementById('customerTrackerReopenBtn');
    if (reopenBtn && orderId) {
        const activeOrder = (orders || []).find(item => String(item.id) === String(orderId));
        const isTerminal = activeOrder ? customerOrderTrackerIsTerminal(activeOrder) : false;
        reopenBtn.classList.toggle('is-visible', !isTerminal);
    }
}

function resetCustomerOrderTrackerOnLogout() {
    const trackerUserId = currentUser?.id || window.currentUser?.id || null;
    if (trackerUserId) localStorage.removeItem(`brasa_active_order_tracker_${trackerUserId}`);
    Object.keys(localStorage)
      .filter(key => key.startsWith('brasa_active_order_tracker_'))
      .forEach(key => localStorage.removeItem(key));
    window.__customerOrderTrackerOrderId = null;
    window.__customerOrderTrackerDismissedOrderId = null;
    const tracker = document.getElementById('customerOrderTracker');
    if (tracker) {
        tracker.hidden = true;
        tracker.classList.remove('is-live-delivery');
        tracker.setAttribute('aria-hidden', 'true');
    }
    closeCustomerLiveMap();
    const reopenBtn = document.getElementById('customerTrackerReopenBtn');
    if (reopenBtn) reopenBtn.classList.remove('is-visible');
}

window.showCustomerOrderTracker = showCustomerOrderTracker;
window.renderCustomerOrderTracker = renderCustomerOrderTracker;
window.restoreCustomerOrderTrackerForCurrentUser = restoreCustomerOrderTrackerForCurrentUser;
window.hideCustomerOrderTracker = hideCustomerOrderTracker;

function openCustomerLiveMap() {
    const modal = document.getElementById('customerLiveMapModal');
    if (!modal) return;
    modal.classList.add('open');
    window.__customerLiveMapOpen = true;
    window.renderCustomerTrackerExtension?.();
}

function closeCustomerLiveMap() {
    const modal = document.getElementById('customerLiveMapModal');
    if (modal) modal.classList.remove('open');
    window.__customerLiveMapOpen = false;
}

window.openCustomerLiveMap = openCustomerLiveMap;
window.closeCustomerLiveMap = closeCustomerLiveMap;

function showOrderTimeline(orderId) {
    const order = orders.find(o => o.id === orderId);
    if (!order) {
        alert('Pedido não encontrado.');
        return;
    }

    const modal = document.getElementById('orderTimelineModal');
    const infoContainer = document.getElementById('timelineOrderInfo');
    const listContainer = document.getElementById('timelineList');
    window.__activeTimelineOrderId = orderId;
    updateOrderTimelineProgress(order);

    // Define informações do pedido
    const orderNumber = order.orderNumber || order.id.substring(0, 7).toUpperCase();
    infoContainer.textContent = `Pedido #${orderNumber} - ${order.userName || 'Cliente'}`;

    // Uma recusa é um desfecho próprio e precisa aparecer claramente ao cliente.
    if (order.decisionStatus === 'rejected' || order.status === 'cancelled') {
        listContainer.innerHTML = `<li class="current"><div class="timeline-title">❌ Pedido recusado pela loja</div><div class="timeline-time">${order.rejectedAt ? new Date(order.rejectedAt).toLocaleString('pt-BR') : 'Agora'} · ${escapeOrderText(order.rejectionReason || 'A loja não poderá preparar este pedido neste momento.')}</div></li>`;
        modal.classList.add('open');
        return;
    }

    // Mapeamento de status para timeline
    const statusTimeline = [
        { key: 'pending', label: '📥 Pedido Recebido', icon: '📥' },
        { key: 'in_production', label: '🍳 Entrou em Produção', icon: '🍳' },
        { key: 'ready_for_delivery', label: '✅ Ficou Pronto', icon: '✅' },
        { key: 'out_for_delivery', label: '🚚 Saiu para Entrega', icon: '🚚' },
        { key: 'delivered', label: '✔️ Entregue', icon: '✔️' }
    ];

    // Normaliza o status atual do pedido
    const currentStatus = order.status || 'pending';
    
    // Mapeamento de status antigos para novos
    const statusMap = {
        'pending': 'pending',
        'accepted': 'in_production',
        'in_production': 'in_production',
        'ready': 'ready_for_delivery',
        'ready_for_delivery': 'ready_for_delivery',
        'delivering': 'out_for_delivery',
        'out_for_delivery': 'out_for_delivery',
        'cancellation_requested': 'out_for_delivery',
        'delivered': 'delivered'
    };

    const normalizedStatus = statusMap[currentStatus] || currentStatus;

    // Encontra o índice do status atual na timeline
    const currentIndex = statusTimeline.findIndex(s => s.key === normalizedStatus);

    // Gera o HTML da timeline
    const timelineHtml = statusTimeline.map((step, index) => {
        let className = '';
        let timeInfo = '';

        if (index < currentIndex) {
            className = 'completed';
            timeInfo = '<div class="timeline-time">Concluído</div>';
        } else if (index === currentIndex) {
            className = 'current';
            const orderDate = new Date(order.createdAt);
            const formattedDate = orderDate.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
            const formattedTime = orderDate.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
            timeInfo = `<div class="timeline-time">Atual - ${formattedDate} às ${formattedTime}</div>`;
        } else {
            timeInfo = '<div class="timeline-time">Aguardando atualização</div>';
        }

        return `
            <li class="${className}">
                <div class="timeline-title">${step.label}</div>
                ${timeInfo}
            </li>
        `;
    }).join('');

    listContainer.innerHTML = timelineHtml;
    modal.classList.add('open');
}

/**
 * Fecha o modal de timeline do pedido.
 */
function closeOrderTimelineModal() {
    document.getElementById('orderTimelineModal').classList.remove('open');
    window.__activeTimelineOrderId = null;
}

window.showOrderTimeline = showOrderTimeline;
window.closeOrderTimelineModal = closeOrderTimelineModal;
window.getOrderProgressState = getOrderProgressState;
window.updateOrderTimelineProgress = updateOrderTimelineProgress;



// =========================================================================
// === CONFIGURAÇÃO DO FIREBASE (CHAVES INSERIDAS PELO GÊMINI) ===
// =========================================================================
const firebaseConfig = {
    apiKey: "AIzaSyBYxYq65hf2zwBTKrwuFAg5AmS5iM88aLU", 
    authDomain: "luk123-b1986.firebaseapp.com", 
    projectId: "luk123-b1986", 
    messagingSenderId: "55447377903", 
    appId: "1:55447377903:web:e9cbbcdba3a4ed5dc4081a"
};
// =========================================================================

// === INICIALIZAÇÃO DO FIREBASE E SDKs NECESSÁRIOS ===
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.1.0/firebase-app.js";
import { 
    getFirestore, collection, doc, getDoc, setDoc, updateDoc, 
    addDoc, query, orderBy, onSnapshot, deleteDoc, getDocs, where, limit, startAfter, serverTimestamp 
} from "https://www.gstatic.com/firebasejs/9.1.0/firebase-firestore.js";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/9.1.0/firebase-auth.js";


const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);
window.db = db;
window.auth = auth;
window.doc = doc;
window.updateDoc = updateDoc;
window.firebaseConfig = firebaseConfig;
window.configureStoreIdentity?.({ storeId: `store-${firebaseConfig.projectId}` });

// Módulos e listeners de entrega locais são iniciados pelos respectivos fluxos do sistema.
// Documento único para o cardápio e configurações da loja
const menuDocRef = doc(db, "config", "cardapioData"); 
// Coleção para pedidos, permitindo queries e tempo real
const ordersCollectionRef = collection(db, "orders");
const motoboysCollectionRef = collection(db, "motoboys"); 
// Coleção para usuários (opcional, mantendo o local storage para a demo)
const usersCollectionRef = collection(db, "users");

// === EXPOSIÇÃO GLOBAL DE FUNÇÕES FIREBASE (Para uso em funções fora do escopo do módulo) ===
window.db = db;
window.collection = collection;
window.doc = doc;
window.getDoc = getDoc;
window.setDoc = setDoc;
window.updateDoc = updateDoc;
window.addDoc = addDoc;
window.query = query;
window.orderBy = orderBy;
window.onSnapshot = onSnapshot;
window.deleteDoc = deleteDoc;
window.getDocs = getDocs;
window.where = where;
window.limit = limit;
window.startAfter = startAfter;
window.serverTimestamp = serverTimestamp;
// ===========================================================================================

// Variáveis globais
let DATA = null;
window.DATA = null;
window.getRestaurantLocation = () => {
  const restaurant = DATA?.restaurant || {};
  const latitude = Number(restaurant.restaurantLat);
  const longitude = Number(restaurant.restaurantLng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || (latitude === 0 && longitude === 0)) return null;
  return { latitude, longitude, name: restaurant.name || 'Loja', address: restaurant.address || '' };
};
window.liveDeliveryMapDomId = (audience, orderId) => `live-delivery-map-${String(audience || 'map').replace(/[^a-z0-9_-]/gi, '')}-${String(orderId || 'order').replace(/[^a-z0-9_-]/gi, '')}`;
let orders = [];
window.orders = orders;
let motoboys = [];
window.motoboys = motoboys;
let users = []; 

const CART_KEY = "cardapio_cart_v1";
const ORDERS_KEY = "cardapio_orders_v1";

const ORDER_STATUSES = {
  pending: { label: 'Em análise', color: '#d99a68' },
  preparing: { label: 'Em produção', color: '#7fa6a0' },
  accepted: { label: 'Aceito pela loja', color: '#72b78b' },
  in_production: { label: 'Em produção', color: '#7fa6a0' },
  ready: { label: 'Pronto para entrega', color: '#79aeb7' },
  ready_for_delivery: { label: 'Pronto para entrega', color: '#79aeb7' },
  delivered: { label: 'Entregue', color: '#72b78b' },
  cancelled: { label: 'Recusado pela loja', color: '#c97878' }
};

// =========================================================================
// === AUTENTICAÇÃO LOCAL DO PDV (SEM DEPENDÊNCIA DO FIREBASE AUTH) ===
// =========================================================================
// Altere somente estes dois valores quando quiser trocar o acesso administrativo.
// Esta credencial fica no código por solicitação do proprietário do PDV.
const LOCAL_ADMIN_CREDENTIALS = Object.freeze({
  username: "admin",
  password: "admin123",
  name: "Administrador",
  id: "local_admin"
});
const LOCAL_SESSION_KEY = "brasa_local_session_v1";

let activeCat = null;
let cart = loadCart();
let modalState = null;
let pdvCartState = { tableId: null, items: [] }; // PDV temporary cart (admin use)

let itemState = null;
let promotionState = null;
let addonManagerState = null;
let currentUser = null;
let isAdmin = false;
let appearanceWriteTimer = null;
let appearanceSnapshotUnsubscribe = null;
let sharedAppearanceReady = false;
let sharedAppearanceFound = false;
let appearanceSeedInProgress = false;
function setAppearanceFeedback(message) {
  const node = document.getElementById('appearanceFeedback');
  if (node) node.textContent = message;
}
function normalizeStoreAppearance(value) {
  if (!value || typeof value !== 'object') return null;
  const current = window.CardapioAppearance?.get?.() || { theme: 'dark', primary: '#ff5a1f' };
  return {
    theme: value.theme === 'light' ? 'light' : (value.theme === 'dark' ? 'dark' : current.theme),
    primary: /^#[0-9a-f]{6}$/i.test(String(value.primary || '')) ? String(value.primary).toLowerCase() : current.primary
  };
}
function applySharedStoreAppearance(value) {
  const appearance = normalizeStoreAppearance(value);
  if (!appearance) return;
  if (DATA) DATA.appearance = appearance;
  window.CardapioAppearance?.applyShared?.(appearance);
}
function hasStoredStoreAppearance(value) {
  return Boolean(value && typeof value === 'object' &&
    (value.theme === 'light' || value.theme === 'dark' || /^#[0-9a-f]{6}$/i.test(String(value.primary || ''))));
}
function seedStoreAppearanceIfNeeded() {
  if (!sharedAppearanceReady || sharedAppearanceFound || !isAdmin || appearanceSeedInProgress) return;
  const current = window.CardapioAppearance?.get?.();
  if (!current) return;
  appearanceSeedInProgress = true;
  persistSharedStoreAppearance(current);
}
function watchSharedStoreAppearance() {
  if (appearanceSnapshotUnsubscribe || typeof onSnapshot !== 'function') return;
  appearanceSnapshotUnsubscribe = onSnapshot(menuDocRef, snapshot => {
    sharedAppearanceReady = true;
    const stored = snapshot.exists() ? snapshot.data()?.appearance : null;
    sharedAppearanceFound = hasStoredStoreAppearance(stored);
    if (sharedAppearanceFound) {
      appearanceSeedInProgress = false;
      applySharedStoreAppearance(stored);
    } else {
      seedStoreAppearanceIfNeeded();
    }
  }, error => console.warn('A aparência compartilhada não pôde ser acompanhada em tempo real:', error));
}
function persistSharedStoreAppearance(value) {
  const appearance = normalizeStoreAppearance(value);
  if (!appearance) return;
  if (!isAdmin) {
    setAppearanceFeedback('A alteração está aplicada neste dispositivo, mas só a administração pode sincronizá-la com a loja.');
    return;
  }
  if (DATA) DATA.appearance = appearance;
  window.clearTimeout(appearanceWriteTimer);
  setAppearanceFeedback('Sincronizando a aparência para todos os dispositivos…');
  appearanceWriteTimer = window.setTimeout(async () => {
    try {
      await updateDoc(menuDocRef, { appearance });
      sharedAppearanceFound = true;
      appearanceSeedInProgress = false;
      setAppearanceFeedback('Aparência salva para toda a loja e sincronizada entre dispositivos.');
    } catch (error) {
      appearanceSeedInProgress = false;
      console.error('Não foi possível sincronizar a aparência da loja:', error);
      setAppearanceFeedback('Não foi possível sincronizar. A aparência continua aplicada apenas neste dispositivo. Verifique a conexão e as permissões do Firebase.');
    }
  }, 300);
}
window.addEventListener('cardapio:appearance-change', event => {
  if (event.detail?.source === 'local') persistSharedStoreAppearance(event.detail);
});
let salesChartInstance = null;
let lastPendingCount = 0; // Para notificação

// O painel administrativo trabalha com uma janela limitada em tempo real.
// O restante do histórico só é buscado quando o operador pede explicitamente.
const ADMIN_ORDERS_REALTIME_PAGE_SIZE = 24;
const ADMIN_ORDERS_HISTORY_PAGE_SIZE = 24;
let adminOrdersLivePage = [];
let adminOrdersHistoryPage = [];
let adminOrdersHistoryCursor = null;
let adminOrdersHistoryHasMore = false;
let adminOrdersHistoryLoading = false;
let adminOrdersBackgroundLoading = false;
let adminOrdersHistoryError = '';
let adminOrdersRealtimeError = '';
let adminOrdersRealtimeInitialized = false;

function adminOrderDateValue(value) {
  if (value?.toMillis) return value.toMillis();
  if (value?.toDate) return value.toDate().getTime();
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function mergeAdminOrdersPages(livePage, historyPage) {
  const byId = new Map();
  (historyPage || []).forEach(order => byId.set(String(order.id), order));
  (livePage || []).forEach(order => byId.set(String(order.id), order));
  return [...byId.values()].sort((a, b) => adminOrderDateValue(b.createdAt) - adminOrderDateValue(a.createdAt));
}

const $ = sel => document.querySelector(sel);


// Funções de Storage (Mantidas para Carrinho e Login SIMPLIFICADO de Cliente)
function loadCart(){ try{ return JSON.parse(localStorage.getItem(CART_KEY)) || []; }catch(e){ return []; } }
function saveCart(){ localStorage.setItem(CART_KEY, JSON.stringify(cart)); }
function loadUsers(){ try{ return JSON.parse(localStorage.getItem("cardapio_users_v1")) || []; }catch(e){ return []; } }
function saveUsers(){ localStorage.setItem("cardapio_users_v1", JSON.stringify(users)); }

// =========================================================================
// === FUNÇÕES DE PERSISTÊNCIA (FIREBASE) ===
// =========================================================================

/**
 * Carrega o cardápio do Firestore (config/cardapioData).
 */
function hideInitialPageLoader(){
    document.documentElement.classList.remove('initial-loading');
    document.body?.classList.remove('initial-loading');
    const loader = document.getElementById('initialPageLoader');
    if (!loader || loader.dataset.dismissed === '1') return;
    loader.dataset.dismissed = '1';
    loader.classList.add('is-hidden');
    window.setTimeout(() => loader.remove(), 420);
}

const MENU_ASSETS_COLLECTION = 'menuImages';
const MENU_IMAGE_FIELDS = ['img', 'image', 'imageUrl', 'logo', 'logoUrl', 'coverImage', 'cover', 'banner'];
function menuAssetKey(scope, id, field) {
    return `${scope}_${String(id || 'root').replace(/[^a-zA-Z0-9_-]/g, '_')}_${field}`;
}
function extractMenuImageAssets(menu) {
    const assets = {};
    const take = (object, scope, id, field) => {
        if (!object || !(field in object)) return;
        const value = String(object[field] || '');
        if (!value.startsWith('data:image/')) return;
        const key = menuAssetKey(scope, id, field);
        object[field] = `__menu_asset__${key}`;
        assets[key] = value;
    };
    (menu.categories || []).forEach(category => MENU_IMAGE_FIELDS.slice(0, 3).forEach(field => take(category, 'category', category.id, field)));
    (menu.items || []).forEach(item => MENU_IMAGE_FIELDS.slice(0, 3).forEach(field => take(item, 'item', item.id, field)));
    MENU_IMAGE_FIELDS.slice(3).forEach(field => take(menu.restaurant || {}, 'restaurant', 'store', field));
    const walk = (value, path = 'root') => {
        if (Array.isArray(value)) return value.forEach((item, index) => walk(item, `${path}_${index}`));
        if (!value || typeof value !== 'object') return;
        Object.entries(value).forEach(([field, item]) => {
            const itemPath = `${path}_${field}`;
            if (typeof item === 'string' && item.startsWith('data:image/')) {
                const key = menuAssetKey('data', itemPath, 'value');
                assets[key] = item;
                value[field] = `__menu_asset__${key}`;
            } else walk(item, itemPath);
        });
    };
    walk(menu);
    return assets;
}
async function hydrateMenuImageAssets(menu) {
    try {
        if (typeof getDocs !== 'function' || typeof collection !== 'function') return;
        const snapshot = await getDocs(collection(db, MENU_ASSETS_COLLECTION));
        const assets = new Map((snapshot.docs || []).map(item => [item.id, item.data()?.value]).filter(([, value]) => typeof value === 'string' && value));
        const restore = value => {
            if (Array.isArray(value)) return value.forEach(restore);
            if (!value || typeof value !== 'object') return;
            Object.keys(value).forEach(field => {
                const marker = String(value[field] || '');
                if (marker.startsWith('__menu_asset__')) value[field] = assets.get(marker.slice('__menu_asset__'.length)) || '';
                else restore(value[field]);
            });
        };
        restore(menu);
    } catch (error) {
        console.warn('Imagens separadas do cardápio não puderam ser carregadas:', error);
    }
}

const MENU_CHUNKS_COLLECTION = 'menuDataChunks';
const MENU_CORE_MAX_BYTES = 780000;
const MENU_CHUNK_MAX_BYTES = 650000;
function jsonBytes(value) { return new TextEncoder().encode(JSON.stringify(value)).length; }
function splitMenuItems(items) {
    const chunks = []; let current = [];
    for (const item of (Array.isArray(items) ? items : [])) {
        const candidate = [...current, item];
        if (current.length && jsonBytes({ items: candidate }) > MENU_CHUNK_MAX_BYTES) { chunks.push(current); current = [item]; }
        else current = candidate;
    }
    if (current.length || !chunks.length) chunks.push(current);
    return chunks;
}
async function hydrateMenuChunks(menu) {
    const count = Number(menu?.__menuItemChunkCount || 0);
    if (!count || typeof getDocs !== 'function' || typeof collection !== 'function') return;
    try {
        const snapshot = await getDocs(collection(db, MENU_CHUNKS_COLLECTION));
        const chunks = (snapshot.docs || []).map(item => ({ id:item.id, data:item.data() })).filter(item => /^items_\d+$/.test(item.id)).sort((a,b) => Number(a.id.slice(6)) - Number(b.id.slice(6)));
        menu.items = chunks.slice(0, count).flatMap(item => Array.isArray(item.data?.items) ? item.data.items : []);
    } catch (error) {
        console.warn('Produtos divididos do cardápio não puderam ser carregados:', error);
        menu.items = [];
    }
}
async function fetchMenuData() {
    try {
        // A página pode estar visível no celular antes da resposta assíncrona.
        // Nesse intervalo, mostra um estado de carregamento em vez de uma lista vazia.
        if (!DATA) renderAll();
        // 1. Carrega o Cardápio
        const menuSnap = await getDoc(menuDocRef);
        watchSharedStoreAppearance();
        if (menuSnap.exists()) {
            DATA = menuSnap.data();
            applySharedStoreAppearance(DATA.appearance);
            await hydrateMenuChunks(DATA);
            await hydrateMenuImageAssets(DATA);
            window.DATA = DATA; // CORREÇÃO: expõe DATA no escopo global para o módulo do totem
            
            // Garante que os novos campos de entrega por raio existam
            if (DATA.restaurant.useRadiusDelivery === undefined) {
                DATA.restaurant.useRadiusDelivery = false;
            }
            if (DATA.restaurant.deliveryBaseFee === undefined) {
                DATA.restaurant.deliveryBaseFee = 0;
            }
            if (DATA.restaurant.deliveryFeePerKm === undefined) {
                DATA.restaurant.deliveryFeePerKm = 0;
            }
            if (DATA.restaurant.restaurantLat === undefined) {
                DATA.restaurant.restaurantLat = 0;
            }
            if (DATA.restaurant.restaurantLng === undefined) {
                DATA.restaurant.restaurantLng = 0;
            }
            // NOVO: Garante que o campo de tempo de preparo exista
            if (DATA.restaurant.preparationTime === undefined) {
                DATA.restaurant.preparationTime = 30;
            }
            
            console.log("Cardápio carregado do Firebase.");
        } else {
            console.warn("Nenhum dado de cardápio encontrado no Firebase. Usando Demo e salvando.");
            DATA = loadDemoData();
            // Salva a demo usando o mesmo particionamento de imagens do cardápio
            await saveMenuData();
        }

        // Inicializa somente uma categoria válida antes da primeira renderização.
        if (Array.isArray(DATA.categories) && DATA.categories.length > 0) {
            const activeCategoryExists = DATA.categories.some(category => category.id === activeCat);
            if (!activeCategoryExists) activeCat = DATA.categories[0].id;
        }

        if (window.loadMarketingFlyers) await window.loadMarketingFlyers();
        renderAll();
        // Começa a monitorar pedidos em tempo real imediatamente (ou após login)
        setupRealtimeOrdersListener();
        hideInitialPageLoader();

        // Notifica o módulo do totem que o cardápio carregou
        if (window.TotemModule && window.TotemModule.onDataReady) {
            window.TotemModule.onDataReady();
        }

        return true;
    } catch (e) {
        console.error("Erro ao carregar cardápio do Firebase:", e);
        alert("Erro ao conectar com o banco de dados. Carregando dados de demonstração local.");
        DATA = loadDemoData();
        window.DATA = DATA; // CORREÇÃO: expõe DATA no escopo global para o módulo do totem
        activeCat = DATA.categories?.[0]?.id || null;
        renderAll();
        // Mantém o Business disponível mesmo quando o cardápio precisou usar o fallback local.
        setupRealtimeOrdersListener();
        hideInitialPageLoader();

        // Notifica o módulo do totem que o cardápio carregou (mesmo demo)
        if (window.TotemModule && window.TotemModule.onDataReady) {
            window.TotemModule.onDataReady();
        }

        return false;
    }
}


/**
 * Salva o cardápio (DATA) de volta para o Firestore.
 */
function sanitizeFirestoreValue(value, path = 'DATA') {
    if (value === undefined) return undefined;
    if (typeof value === 'number' && !Number.isFinite(value)) return null;
    if (Array.isArray(value)) return value.map((item, index) => sanitizeFirestoreValue(item, `${path}[${index}]`)).filter(item => item !== undefined);
    if (value && typeof value === 'object' && !(value instanceof Date)) {
        return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).map(([key, item]) => [key, sanitizeFirestoreValue(item, `${path}.${key}`)]));
    }
    return value;
}

async function saveMenuData() {
    if (!isAdmin && !window.__garcomSession) {
        alert("Acesso negado. Entre com a conta administrativa antes de salvar o cardápio.");
        return false;
    }
    if (!DATA || typeof DATA !== 'object') {
        alert("Não foi possível salvar: os dados do cardápio ainda não foram carregados.");
        return false;
    }
    try {
        const sanitizedData = sanitizeFirestoreValue(JSON.parse(JSON.stringify(DATA)));
        const assets = extractMenuImageAssets(sanitizedData);
        await Promise.all(Object.entries(assets).map(([key, value]) => setDoc(doc(db, MENU_ASSETS_COLLECTION, key), { value, updatedAt: new Date().toISOString() }, { merge: true })));
        const itemChunks = jsonBytes(sanitizedData) > MENU_CORE_MAX_BYTES ? splitMenuItems(sanitizedData.items) : null;
        if (itemChunks) {
            const coreData = { ...sanitizedData, items: [], __menuItemChunkCount: itemChunks.length, __menuSplitVersion: 1 };
            await setDoc(menuDocRef, coreData);
            await Promise.all(itemChunks.map((items, index) => setDoc(doc(db, MENU_CHUNKS_COLLECTION, `items_${index}`), { items, updatedAt: new Date().toISOString() }, { merge: true })));
            console.log("Dados do cardápio salvos em blocos", { projectId: firebaseConfig.projectId, document: 'config/cardapioData', itemChunks: itemChunks.length, separatedImages: Object.keys(assets).length });
        } else {
            delete sanitizedData.__menuItemChunkCount; delete sanitizedData.__menuSplitVersion;
            await setDoc(menuDocRef, sanitizedData);
            console.log("Dados do cardápio salvos no Firebase com sucesso!", { projectId: firebaseConfig.projectId, document: 'config/cardapioData', separatedImages: Object.keys(assets).length });
        }
        return true;
    } catch (e) {
        const code = String(e?.code || '').trim();
        const message = String(e?.message || e || 'Erro desconhecido');
        console.error("Erro ao salvar cardápio no Firebase:", { code, message, projectId: firebaseConfig.projectId, document: 'config/cardapioData', isAdmin, hasGarcomSession: Boolean(window.__garcomSession) });
        if (code === 'permission-denied') {
            alert("O Firebase recusou a gravação (permission-denied). Confira se a regra permite write em config/cardapioData e se este projeto é luk123-b1986.");
        } else {
            alert(`Falha ao salvar o cardápio: ${message}`);
        }
        return false;
    }
}
// Ponte pública para módulos independentes, como Marketing, usarem o mesmo salvamento do produto.
window.saveMenuData = saveMenuData;
/**
 * Mantém o array 'orders' atualizado em tempo real e notifica o admin.
 */
function setupRealtimeOrdersListener() {
    adminOrdersRealtimeError = '';
    const handleRealtimeError = (error) => {
        const code = String(error?.code || '').trim();
        const detail = code === 'permission-denied'
            ? 'Permissão negada para consultar os pedidos.'
            : code === 'failed-precondition'
                ? 'O Firebase exige um índice para esta consulta.'
                : 'Não foi possível conectar ao Firebase.';
        adminOrdersRealtimeError = detail;
        console.error('Erro no listener de pedidos:', error);
        const summary = document.getElementById('ordersHistorySummary');
        if (summary) summary.textContent = `${detail} Verifique a conexão e atualize a página.`;
        if (document.querySelector('#adminModal')?.classList.contains('open')) renderAdminOrders();
    };
    if (typeof query !== 'function' || typeof orderBy !== 'function' || typeof limit !== 'function' || typeof onSnapshot !== 'function' || typeof ordersCollectionRef === 'undefined') {
        handleRealtimeError(new Error('Dependências do Firebase ainda não estão disponíveis.'));
        return false;
    }
    let q;
    try {
        // Busca todos os pedidos, ordenados pelo mais recente
        q = query(ordersCollectionRef, orderBy("createdAt", "desc"), limit(ADMIN_ORDERS_REALTIME_PAGE_SIZE));
    } catch (error) {
        handleRealtimeError(error);
        return false;
    }

    // onSnapshot: mantém a conexão aberta para updates em tempo real
    try {
    onSnapshot(q, (snapshot) => {
        const newOrders = ((snapshot.docs || [])).map(doc => ({ id: doc.id, ...doc.data() }));
        if (adminOrdersRealtimeInitialized) {
            const incomingIds = new Set(newOrders.map(order => String(order.id)));
            const evictedFromLiveWindow = adminOrdersLivePage.filter(order => !incomingIds.has(String(order.id)));
            const knownHistoryIds = new Set(adminOrdersHistoryPage.map(order => String(order.id)));
            adminOrdersHistoryPage = [...adminOrdersHistoryPage, ...evictedFromLiveWindow.filter(order => !knownHistoryIds.has(String(order.id)))];
        }
        adminOrdersLivePage = newOrders;
        if (!adminOrdersRealtimeInitialized) {
            adminOrdersRealtimeInitialized = true;
            adminOrdersHistoryCursor = snapshot.docs?.[snapshot.docs.length - 1] || null;
            adminOrdersHistoryHasMore = (snapshot.docs || []).length === ADMIN_ORDERS_REALTIME_PAGE_SIZE;
        }
        
        // Verifica se há novos pedidos pendentes APENAS se for Admin
        if (isAdmin && !window.__garcomSession) {
            const operationalPendingOrders = ((newOrders || [])).filter(o => o.status === "pending" && isOperationalOrder(o));
            const currentPending = operationalPendingOrders.length;
            if (currentPending > lastPendingCount) {
                // Novo pedido detectado
                const newPendingOrders = operationalPendingOrders;
                const latestNewOrder = newPendingOrders[0]; // O primeiro é o mais recente, pois a query é decrescente

                // 1. Notificação Sonora
                const audio = new Audio('https://www.soundjay.com/misc/bell-ringing-05.mp3'); // Som de sino de mesa 
                // O navegador pode bloquear autoplay; isso não deve gerar um erro funcional no painel.
                audio.play().catch(() => {});
                // 2. Janela visual dentro da página
                const popup = document.createElement("div");
                popup.innerHTML = `
                  <div style="
                    position: fixed;
                    bottom: 20px;
                    right: 20px;
                    background: #fff;
                    border-radius: 12px;
                    box-shadow: 0 4px 20px rgba(0,0,0,0.25);
                    padding: 16px 20px;
                    z-index: 9999;
                    display: flex;
                    align-items: center;
                    gap: 12px;
                    font-family: Arial, sans-serif;
                    border-left: 6px solid #28a745;
                    animation: fadeIn 0.4s ease;
                  ">
                    <img src="https://cdn-icons-png.flaticon.com/512/2331/2331970.png" 
                         style="width:42px;height:42px;border-radius:50%;object-fit:cover;">
                    <div>
                      <div style="font-weight:700;font-size:15px;color:#222;">🛒 Novo pedido em análise</div>
                      <div style="font-size:13px;color:#555;">
                        Pedido #${latestNewOrder.id.substring(0,7)} — Total ${formatBRL(latestNewOrder.total)}
                      </div>
                    </div>
                  </div>
                `;
                document.body.appendChild(popup);
                setTimeout(() => popup.remove(), 8000);


                // 2. Notificação Visual (API de Notificação do Navegador)
                if (Notification.permission === "granted") {
                    new Notification("Novo Pedido Recebido!", {
                        body: `Pedido #${latestNewOrder.id.substring(0, 7)} em análise - Total: ${formatBRL(latestNewOrder.total)}`,
                        icon: 'https://i.imgur.com/2Jt9r0X.png'
                    });
                }
            }
            lastPendingCount = currentPending;
        }

        orders = mergeAdminOrdersPages(adminOrdersLivePage, adminOrdersHistoryPage);
        window.orders = orders;
        if (isAdmin) startPendingAcceptanceMonitor();
        window.__ordersVersion = (window.__ordersVersion || 0) + 1;
        notifyCustomerDecision(newOrders);
        
        // Atualiza as visualizações se estiverem abertas
        if (document.querySelector("#adminModal").classList.contains('open')) {
            renderAdminOrders();
            window.renderAdminDashboard?.();
        }
        if (document.querySelector("#profileModal").classList.contains('open')) {
            renderProfileOrders();
        }
        restoreCustomerOrderTrackerForCurrentUser();
        if (document.querySelector("#orderTimelineModal")?.classList.contains('open') && window.__activeTimelineOrderId) {
            const activeTimelineOrder = newOrders.find(order => order.id === window.__activeTimelineOrderId);
            if (activeTimelineOrder) showOrderTimeline(activeTimelineOrder.id);
        }
    }, (error) => {
        handleRealtimeError(error);
    });
    return true;
    } catch (error) {
        handleRealtimeError(error);
        return false;
    }
}
// === MOTOBOYS FUNCTIONS (single clean block) ===

  /**
   * O status operacional é automático: a sessão define presença e uma entrega ativa
   * define o estado de operação. O administrador não altera mais esse campo.
   */
  const MOTOBOY_PRESENCE_TTL_MS = 120000;
  function motoboyPresenceMs(value) {
    if (value?.toDate) return value.toDate().getTime();
    const parsed = typeof value === 'number' ? value : Date.parse(String(value || ''));
    return Number.isFinite(parsed) ? parsed : NaN;
  }
  function isMotoboyOnline(motoboy, now = Date.now()) {
    if (!motoboy || motoboy.active === false) return false;
    if (motoboy.isOnline === false || String(motoboy.presence || '').toLowerCase() === 'offline') return false;
    const lastSeen = motoboyPresenceMs(motoboy.lastSeenAt || motoboy.lastHeartbeatAt || motoboy.lastLoginAt);
    return Number.isFinite(lastSeen) && now - lastSeen >= 0 && now - lastSeen <= MOTOBOY_PRESENCE_TTL_MS;
  }
  function automaticMotoboyStatus(motoboy) {
    if (!isMotoboyOnline(motoboy)) return 'offline';
    return motoboy.activeOrderId || ['entrega', 'ocupado'].includes(String(motoboy.status || '').toLowerCase()) ? 'entrega' : 'disponivel';
  }
  function isMotoboySelectable(motoboy) { return isMotoboyOnline(motoboy); }
  window.isMotoboyOnline = isMotoboyOnline;
  window.automaticMotoboyStatus = automaticMotoboyStatus;
  window.updateMotoboyStatus = async function updateMotoboyStatus() {
    console.warn('O status do motoboy é controlado automaticamente pela sessão e pelas entregas.');
    return false;
  };

async function fetchMotoboys() {
  try {
    const snap = await getDocs(motoboysCollectionRef);
    motoboys = snap.docs.map(d => {
      const item = { id: d.id, status: "offline", entregasHoje: 0, ...d.data() };
      item.status = automaticMotoboyStatus(item);
      return item;
    });
    window.motoboys = motoboys;
    window.renderMotoboys?.();
  } catch (e) {
    console.error("Erro ao carregar motoboys:", e);
  }
}

window.fetchMotoboys = fetchMotoboys;

let motoboyPresenceUnsubscribe = null;
function subscribeMotoboysPresence() {
  if (motoboyPresenceUnsubscribe || !motoboysCollectionRef || typeof onSnapshot !== 'function') return;
  const applySnapshot = snap => {
    motoboys = snap.docs.map(d => {
      const item = { id: d.id, status: 'offline', entregasHoje: 0, ...d.data() };
      item.status = automaticMotoboyStatus(item);
      return item;
    });
    window.motoboys = motoboys;
    window.renderMotoboys?.();
    window.renderMotoboyDashboard?.();
    if (document.querySelector('#adminModal')?.classList.contains('open')) {
      if (typeof renderAdminOrders === 'function') renderAdminOrders();
      window.renderAdminDashboard?.();
    }
  };
  try {
    motoboyPresenceUnsubscribe = onSnapshot(motoboysCollectionRef, applySnapshot, error => {
      motoboyPresenceUnsubscribe = null;
      console.warn('Sincronização de presença dos motoboys indisponível:', error);
      fetchMotoboys();
    });
  } catch (error) {
    console.warn('Não foi possível iniciar a presença em tempo real dos motoboys:', error);
  }
}
window.subscribeMotoboysPresence = subscribeMotoboysPresence;

function renderMotoboys() {
  const statusMap = {
    "disponivel": { label: "Disponível", color: "#28a745" }, // Verde
    "entrega": { label: "Em entrega", color: "#ffc107" },
    "ocupado": { label: "Em entrega", color: "#ffc107" }, // Compatibilidade
    "offline": { label: "Offline", color: "#dc3545" } // Vermelho
  };
  const container = document.getElementById("motoboysList");
  if(!container) return;
  if(!motoboys || motoboys.length === 0){
    container.innerHTML = '<div class="small" style="color:var(--muted);">Nenhum motoboy cadastrado.</div>';
    return;
  }
  container.innerHTML = motoboys.map(m => {
    const currentStatus = automaticMotoboyStatus(m);
    const statusInfo = statusMap[currentStatus] || statusMap["offline"];
    const deliveredCount = m.entregasHoje || 0;
    const phoneDigits = (m.phone || '').replace(/\D/g, '');
    return `
      <div class='menu-card' style='text-align:left;display:flex;flex-direction:column;'>
        <div class='menu-card-body' style='display:flex;flex-direction:column;justify-content:space-between;height:100%;'><div>
            <div>
              <div class='menu-card-title'>${m.name}</div>
              <div style='font-size:13px;color:var(--muted);margin-top:6px;'>📞 ${m.phone || '—'}</div>
              <div style="font-size:13px;margin-top:6px;font-weight:bold;color:${statusInfo.color};">
                <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${statusInfo.color};margin-right:5px;"></span>
                ${statusInfo.label}
              </div>
              <div style="font-size:13px;color:var(--muted);margin-top:6px;">📞 ${m.phone || "—"}</div>
              <div style="font-size:13px;color:var(--muted);margin-top:6px;">🧾 Entregues Hoje: <strong>${deliveredCount}</strong></div>
            </div>
            <div style='display:flex;flex-direction:column;gap:8px;margin-top:10px;'>
              <div style="padding:8px 10px;border:1px solid #d9d9d9;border-radius:8px;background:#f7f7f7;color:${statusInfo.color};font-size:13px;font-weight:700;">Status automático · ${statusInfo.label}</div>
              <button onclick="openMotoboyProfile('${m.id}')" class="menu-card-btn" style="background:var(--primary);color:#fff;border:none;cursor:pointer;padding:8px 12px;border-radius:10px;font-weight:600;">📈 Ver Perfil</button>
              <a href="https://wa.me/${phoneDigits}" target="_blank" class="menu-card-btn" style="background:#25D366;color:#fff;text-decoration:none;text-align:center;padding:8px 12px;border-radius:10px;">💬 WhatsApp</a>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

window.renderMotoboys = renderMotoboys;

// Abre modal de cadastro
document.getElementById('btnOpenMotoboyModal')?.addEventListener('click', () => {
  document.getElementById('motoboyModal').classList.add('open');
});

// Cadastro profissional de motoboy — dados operacionais e identificação do cliente.
let motoboyPhotoDataUrl = '';

function setMotoboyPhotoPreview(value) {
  const preview = document.getElementById('motoboyPhotoPreview');
  if (!preview) return;
  preview.innerHTML = '';
  if (value) {
    const image = document.createElement('img');
    image.src = value;
    image.alt = 'Prévia da foto do motoboy';
    preview.appendChild(image);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'motoboy-photo-remove';
    remove.textContent = 'Remover foto';
    remove.addEventListener('click', () => { motoboyPhotoDataUrl = ''; setMotoboyPhotoPreview(''); });
    preview.appendChild(remove);
    return;
  }
  preview.innerHTML = '<span>+</span><strong>Adicionar foto</strong><small>JPG, PNG ou WEBP · até 5 MB</small>';
}

function compressMotoboyPhoto(file) {
  if (!file) return Promise.resolve('');
  const accepted = ['image/jpeg', 'image/png', 'image/webp'];
  if (!accepted.includes(file.type)) return Promise.reject(new Error('Escolha uma imagem JPG, PNG ou WEBP.'));
  if (file.size > 5 * 1024 * 1024) return Promise.reject(new Error('A foto deve ter no máximo 5 MB.'));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler a foto.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('A imagem não pôde ser carregada.'));
      image.onload = () => {
        const maxSize = 480;
        const ratio = Math.min(1, maxSize / Math.max(image.width || maxSize, image.height || maxSize));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((image.width || maxSize) * ratio));
        canvas.height = Math.max(1, Math.round((image.height || maxSize) * ratio));
        const context = canvas.getContext('2d');
        if (!context) return reject(new Error('Seu navegador não conseguiu preparar a foto.'));
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

document.getElementById('motoboyPhoto')?.addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    motoboyPhotoDataUrl = await compressMotoboyPhoto(file);
    setMotoboyPhotoPreview(motoboyPhotoDataUrl);
  } catch (error) {
    event.target.value = '';
    motoboyPhotoDataUrl = '';
    setMotoboyPhotoPreview('');
    alert(error.message || 'Não foi possível usar esta foto.');
  }
});

function openMotoboyEditor(id = '') {
  const form = document.getElementById('motoboyForm');
  if (!form) return;
  form.reset();
  delete form.dataset.editingId;
  motoboyPhotoDataUrl = '';
  setMotoboyPhotoPreview('');
  const title = document.getElementById('motoboyModalTitle');
  const submit = document.getElementById('motoboySubmitButton');
  const source = Array.isArray(window.motoboys) ? window.motoboys : (typeof motoboys !== 'undefined' ? motoboys : []);
  const current = id ? source.find(item => String(item.id) === String(id)) : null;
  if (current) {
    form.dataset.editingId = current.id;
    document.getElementById('motoboyName').value = current.name || '';
    document.getElementById('motoboyPhone').value = current.phone || '';
    document.getElementById('motoboyVehicleModel').value = current.vehicleModel || current.vehicle || '';
    document.getElementById('motoboyVehicleColor').value = current.vehicleColor || current.color || '';
    document.getElementById('motoboyVehiclePlate').value = current.vehiclePlate || current.plate || '';
    motoboyPhotoDataUrl = current.photo || current.photoURL || current.avatarUrl || '';
    setMotoboyPhotoPreview(motoboyPhotoDataUrl);
    if (title) title.textContent = 'Editar cadastro';
    if (submit) submit.textContent = 'Salvar alterações';
  } else {
    if (title) title.textContent = 'Cadastrar motoboy';
    if (submit) submit.textContent = 'Salvar cadastro';
  }
  document.getElementById('motoboyModal')?.classList.add('open');
}
window.openMotoboyEditor = openMotoboyEditor;

document.getElementById('btnOpenMotoboyModal')?.addEventListener('click', () => openMotoboyEditor());

document.getElementById('motoboyForm')?.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const nameInput = document.getElementById('motoboyName');
  const name = nameInput?.value.trim() || '';
  if (!name) { alert('Informe o nome completo do motoboy.'); nameInput?.focus(); return; }
  const payload = {
    name,
    phone: document.getElementById('motoboyPhone')?.value.trim() || '',
    vehicleModel: document.getElementById('motoboyVehicleModel')?.value.trim() || '',
    vehicleColor: document.getElementById('motoboyVehicleColor')?.value.trim() || '',
    vehiclePlate: (document.getElementById('motoboyVehiclePlate')?.value.trim() || '').toUpperCase(),
    photo: motoboyPhotoDataUrl || null,
    updatedAt: new Date().toISOString()
  };
  try {
    const editingId = form.dataset.editingId;
    if (editingId) {
      await updateDoc(doc(motoboysCollectionRef, editingId), payload);
    } else {
      await addDoc(motoboysCollectionRef, { ...payload, createdAt: Date.now(), status: 'offline', entregasHoje: 0 });
    }
    form.reset();
    delete form.dataset.editingId;
    motoboyPhotoDataUrl = '';
    setMotoboyPhotoPreview('');
    document.getElementById('motoboyModal')?.classList.remove('open');
    await fetchMotoboys();
    renderMotoboyDashboard?.();
    alert(editingId ? 'Cadastro do motoboy atualizado com sucesso!' : 'Motoboy cadastrado com sucesso!');
  } catch (error) {
    console.error('Erro ao salvar cadastro de motoboy:', error);
    alert(`Falha ao salvar cadastro${error?.message ? `: ${error.message}` : '.'}`);
  }
});

// Atualiza o vínculo motoboy <-> pedido.
// A seleção é idempotente: ela grava somente o vínculo atual e não conta
// uma atribuição como entrega concluída.
window._updateOrderMotoboy = async function(orderId, motoboyId) {
  if (!isAdmin) return false;
  const safeOrderId = String(orderId || '').trim();
  const safeMotoboyId = String(motoboyId || '').trim();
  if (!safeOrderId) {
    console.error('Não foi possível vincular motoboy: pedido sem ID.');
    return false;
  }
  const orderToUpdate = (orders || []).find(order => String(order.id) === safeOrderId);
  if (!orderToUpdate) {
    alert('Pedido não encontrado. Atualize os pedidos e tente novamente.');
    return false;
  }

  const selectedMotoboy = safeMotoboyId
    ? motoboys.find(item => String(item.id) === safeMotoboyId)
    : null;
  if (safeMotoboyId && !selectedMotoboy) {
    alert('Motoboy não encontrado. Atualize a lista e tente novamente.');
    return false;
  }
  if (safeMotoboyId && !isMotoboySelectable(selectedMotoboy)) {
    alert('Este motoboy está offline. Ele precisa entrar na própria conta para receber entregas.');
    return false;
  }
  const normalizedStatus = STATUS_MAP?.[orderToUpdate.status] || orderToUpdate.status || 'pending';
  if (safeMotoboyId && normalizedStatus !== 'ready_for_delivery') {
    alert('O motoboy só pode ser selecionado quando o pedido estiver pronto para entrega.');
    return false;
  }
  if (!safeMotoboyId && normalizedStatus === 'out_for_delivery') {
    alert('Este pedido já saiu para entrega e não pode ficar sem motoboy.');
    return false;
  }

  try {
    const changedAt = new Date().toISOString();
    const update = {
      motoboyId: safeMotoboyId,
      motoboyName: selectedMotoboy?.name || '',
      motoboyPhone: selectedMotoboy?.phone || '',
      motoboyPhoto: selectedMotoboy?.photo || selectedMotoboy?.photoURL || selectedMotoboy?.avatarUrl || '',
      motoboyVehicleModel: selectedMotoboy?.vehicleModel || selectedMotoboy?.vehicle || '',
      motoboyVehicleColor: selectedMotoboy?.vehicleColor || selectedMotoboy?.color || '',
      motoboyPlate: selectedMotoboy?.vehiclePlate || selectedMotoboy?.plate || '',
      updatedAt: changedAt
    };
    if (safeMotoboyId) {
      update.status = 'ready_for_delivery';
      update.deliveryQueueStatus = 'queued';
      update.deliveryQueuedAt = orderToUpdate.deliveryQueuedAt || changedAt;
      update.deliveryOffer = { status:'assigned', motoboyId:safeMotoboyId, assignedAt:changedAt };
      update.motoboyAssignedAt = orderToUpdate.motoboyAssignedAt || changedAt;
      update.customerNotification = {
        type: 'motoboy_assigned',
        title: 'Pedido saiu para entrega',
        message: `O motoboy ${selectedMotoboy.name} já saiu para entregar o seu pedido.`,
        createdAt: changedAt,
        read: false
      };
    }
    await updateDoc(doc(ordersCollectionRef, safeOrderId), update);

    const orderIndex = orders.findIndex(order => String(order.id) === safeOrderId);
    if (orderIndex !== -1) Object.assign(orders[orderIndex], update);
    window.orders = orders;

    // Atualiza a tela imediatamente; o listener em tempo real confirmará a
    // mesma alteração quando o Firestore devolver o snapshot.
    renderAdminOrders();
    window.renderAdminDashboard?.();
    return true;
  } catch (error) {
    console.error('Erro ao vincular motoboy:', error);
    alert(`Falha ao salvar o motoboy no pedido${error?.message ? `: ${error.message}` : '.'}`);
    return false;
  }
};

// A presença deve ser atualizada em tempo real para o painel e o seletor administrativo.
subscribeMotoboysPresence();
fetchMotoboys();
// === END MOTOBOYS ===

/**
 * Calcula e renderiza o dashboard de motoboys.
 */
function renderMotoboyDashboard() {
    // 1. Motoboys Disponíveis
    const motoboysDisponiveis = (motoboys || []).filter(m => m.status === 'disponivel').length;

    // 2. Entregas em Andamento (Pedidos atribuídos a motoboy, mas não entregues)
    const entregasEmAndamento = (orders || []).filter(o => 
        o.motoboyId && o.motoboyId !== "" && o.status !== 'delivered' && o.status !== 'cancelled'
    ).length;

    // 3. Tempo Médio de Entrega Hoje
    const hoje = new Date().toLocaleDateString();
    let totalTempoEntrega = 0;
    let entregasHojeCount = 0;

    (orders || []).forEach(o => {
        if (o.status === 'delivered' && o.createdAt && o.deliveredAt) {
            const dataCriacao = new Date(o.createdAt);
            const dataEntrega = new Date(o.deliveredAt);
            
            // Verifica se a entrega foi hoje (comparação simples de data)
            if (dataEntrega.toLocaleDateString() === hoje) {
                const tempoEntregaMs = dataEntrega.getTime() - dataCriacao.getTime();
                totalTempoEntrega += tempoEntregaMs;
                entregasHojeCount++;
            }
        }
    });

    let tempoMedioMinutos = 0;
    if (entregasHojeCount > 0) {
        tempoMedioMinutos = Math.round((totalTempoEntrega / entregasHojeCount) / 60000); // Converte ms para minutos
    }
    
    const tempoMedioFormatado = tempoMedioMinutos > 0 ? `${tempoMedioMinutos} min` : 'N/A';

    // === NOVAS MÉTRICAS ADICIONADAS ===
    
    // 4. Entregas por Hora (últimas 24h)
    const agora = Date.now();
    const ultimas24h = agora - (24 * 60 * 60 * 1000);
    const entregasUltimas24h = (orders || []).filter(o => 
        o.status === 'delivered' && o.deliveredAt && o.deliveredAt >= ultimas24h
    ).length;
    const entregasPorHora = entregasUltimas24h > 0 ? (entregasUltimas24h / 24).toFixed(1) : '0';

    // 5. Ticket Médio por Motoboy (considerando entregas com motoboy atribuído)
    let totalValorEntregas = 0;
    let totalEntregasComMotoboy = 0;
    (orders || []).forEach(o => {
        if (o.motoboyId && o.motoboyId !== "" && o.status === 'delivered') {
            totalValorEntregas += (o.total || 0);
            totalEntregasComMotoboy++;
        }
    });
    const ticketMedio = totalEntregasComMotoboy > 0 ? (totalValorEntregas / totalEntregasComMotoboy) : 0;
    const ticketMedioFormatado = ticketMedio > 0 ? formatBRL(ticketMedio) : 'R$ 0,00';

    // 6. Atraso Médio (diferença entre tempo estimado e tempo real)
    // Assumindo tempo estimado padrão de 45 minutos
    const tempoEstimadoMinutos = 45;
    let totalAtraso = 0;
    let entregasComAtraso = 0;
    (orders || []).forEach(o => {
        if (o.status === 'delivered' && o.createdAt && o.deliveredAt) {
            const dataCriacao = new Date(o.createdAt);
            const dataEntrega = new Date(o.deliveredAt);
            const tempoRealMinutos = (dataEntrega.getTime() - dataCriacao.getTime()) / 60000;
            const atraso = tempoRealMinutos - tempoEstimadoMinutos;
            if (atraso > 0) {
                totalAtraso += atraso;
                entregasComAtraso++;
            }
        }
    });
    const atrasoMedio = entregasComAtraso > 0 ? Math.round(totalAtraso / entregasComAtraso) : 0;
    const atrasoMedioFormatado = atrasoMedio > 0 ? `+${atrasoMedio} min` : '0 min';

    // 7. % de Entregas no Prazo
    let entregasNoPrazo = 0;
    let totalEntregasAvaliadas = 0;
    (orders || []).forEach(o => {
        if (o.status === 'delivered' && o.createdAt && o.deliveredAt) {
            const dataCriacao = new Date(o.createdAt);
            const dataEntrega = new Date(o.deliveredAt);
            const tempoRealMinutos = (dataEntrega.getTime() - dataCriacao.getTime()) / 60000;
            totalEntregasAvaliadas++;
            if (tempoRealMinutos <= tempoEstimadoMinutos) {
                entregasNoPrazo++;
            }
        }
    });
    const percentualNoPrazo = totalEntregasAvaliadas > 0 ? Math.round((entregasNoPrazo / totalEntregasAvaliadas) * 100) : 0;

    // Renderiza no HTML
    const container = document.getElementById("motoboyDashboard");
    if (!container) return;

    container.innerHTML = `
        <div class="dashboard-card">
            <div class="value">${motoboysDisponiveis}</div>
            <div class="label">Motoboys Disponíveis</div>
        </div>
        <div class="dashboard-card">
            <div class="value">${entregasEmAndamento}</div>
            <div class="label">Entregas em Andamento</div>
        </div>
        <div class="dashboard-card">
            <div class="value">${tempoMedioFormatado}</div>
            <div class="label">Tempo Médio de Entrega Hoje</div>
        </div>
        <div class="dashboard-card">
            <div class="value">${entregasPorHora}</div>
            <div class="label">Entregas por Hora (24h)</div>
        </div>
        <div class="dashboard-card">
            <div class="value">${ticketMedioFormatado}</div>
            <div class="label">Ticket Médio por Motoboy</div>
        </div>
        <div class="dashboard-card">
            <div class="value">${atrasoMedioFormatado}</div>
            <div class="label">Atraso Médio</div>
        </div>
        <div class="dashboard-card">
            <div class="value">${percentualNoPrazo}%</div>
            <div class="label">Entregas no Prazo</div>
        </div>
    `;
}

window.renderMotoboyDashboard = renderMotoboyDashboard;

// === FUNÇÕES DO MODAL DE PERFIL DO MOTOBOY ===

let motoboyChartInstance = null; // Instância do gráfico para evitar duplicação

/**
 * Abre o modal de perfil do motoboy com todas as estatísticas
 * @param {string} motoboyId - ID do motoboy
 */
window.openMotoboyProfile = function(motoboyId) {
  const motoboy = motoboys.find(m => m.id === motoboyId);
  if (!motoboy) {
    alert('Motoboy não encontrado.');
    return;
  }

  // Filtra pedidos deste motoboy
  const motoboyOrders = (orders || []).filter(o => o.motoboyId === motoboyId);
  const deliveredOrders = motoboyOrders.filter(o => o.status === 'delivered');

  // 1. Entregas Totais
  const totalEntregas = deliveredOrders.length;

  // 2. Média por Entrega
  let totalValor = 0;
  deliveredOrders.forEach(o => {
    totalValor += (o.total || 0);
  });
  const mediaEntrega = totalEntregas > 0 ? (totalValor / totalEntregas) : 0;

  // 3. Tempo Médio
  let totalTempo = 0;
  let countTempo = 0;
  deliveredOrders.forEach(o => {
    if (o.createdAt && o.deliveredAt) {
      const tempo = (o.deliveredAt - o.createdAt) / 60000; // minutos
      totalTempo += tempo;
      countTempo++;
    }
  });
  const tempoMedio = countTempo > 0 ? Math.round(totalTempo / countTempo) : 0;

  // 4. Entregues Hoje
  const hoje = new Date().toLocaleDateString();
  const entregasHoje = deliveredOrders.filter(o => {
    if (o.deliveredAt) {
      const dataEntrega = new Date(o.deliveredAt);
      return dataEntrega.toLocaleDateString() === hoje;
    }
    return false;
  }).length;

  // 5. Áreas que mais entrega
  const areaStats = {};
  deliveredOrders.forEach(o => {
    const area = o.neighborhood || o.address || 'Não informado';
    if (!areaStats[area]) {
      areaStats[area] = 0;
    }
    areaStats[area]++;
  });
  const topAreas = Object.entries(areaStats)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 5);

  // 6. Entregas por dia (últimos 7 dias)
  const ultimos7Dias = [];
  const entregasPorDia = [];
  for (let i = 6; i >= 0; i--) {
    const data = new Date();
    data.setDate(data.getDate() - i);
    const dataStr = data.toLocaleDateString();
    ultimos7Dias.push(data.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }));
    
    const count = deliveredOrders.filter(o => {
      if (o.deliveredAt) {
        const dataEntrega = new Date(o.deliveredAt);
        return dataEntrega.toLocaleDateString() === dataStr;
      }
      return false;
    }).length;
    entregasPorDia.push(count);
  }

  // Atualiza o modal
  document.getElementById('motoboyProfileName').textContent = `Perfil: ${motoboy.name}`;
  document.getElementById('profileTotalEntregas').textContent = totalEntregas;
  document.getElementById('profileMediaEntrega').textContent = formatBRL(mediaEntrega);
  document.getElementById('profileTempoMedio').textContent = `${tempoMedio} min`;
  document.getElementById('profileEntregasHoje').textContent = entregasHoje;

  // Renderiza áreas
  const areasContainer = document.getElementById('profileTopAreas');
  if (topAreas.length === 0) {
    areasContainer.innerHTML = '<div style="color:var(--muted);font-size:13px;">Nenhuma entrega registrada ainda.</div>';
  } else {
    areasContainer.innerHTML = topAreas.map(([area, count]) => {
      const percentual = totalEntregas > 0 ? Math.round((count / totalEntregas) * 100) : 0;
      return `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:8px;background:#fff;border-radius:8px;">
          <div style="flex:1;">
            <div style="font-weight:600;font-size:14px;">${area}</div>
            <div style="font-size:12px;color:var(--muted);">${count} entregas</div>
          </div>
          <div style="font-weight:700;color:var(--primary);font-size:16px;">${percentual}%</div>
        </div>
      `;
    }).join('');
  }

  // Renderiza gráfico
  const ctx = document.getElementById('motoboyDeliveriesChart');
  if (ctx && window.Chart) {
    // Destrói instância anterior se existir
    if (motoboyChartInstance) {
      motoboyChartInstance.destroy();
    }
    
    motoboyChartInstance = new window.Chart(ctx, {
      type: 'bar',
      data: {
        labels: ultimos7Dias,
        datasets: [{
          label: 'Entregas',
          data: entregasPorDia,
          backgroundColor: 'rgba(128, 0, 128, 0.6)',
          borderColor: 'rgba(128, 0, 128, 1)',
          borderWidth: 1
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: true,
        scales: {
          y: {
            beginAtZero: true,
            ticks: {
              stepSize: 1
            }
          }
        },
        plugins: {
          legend: {
            display: false
          }
        }
      }
    });
  }

  // Abre o modal
  document.getElementById('motoboyProfileModal').classList.add('open');
};

/**
 * Fecha o modal de perfil do motoboy
 */
window.closeMotoboyProfile = function() {
  document.getElementById('motoboyProfileModal').classList.remove('open');
  // Destrói o gráfico ao fechar
  if (motoboyChartInstance) {
    motoboyChartInstance.destroy();
    motoboyChartInstance = null;
  }
};

// === FIM DAS FUNÇÕES DO MODAL DE PERFIL ===

/**
 * Atualiza o status de um pedido no Firestore.
 * AGORA EXPOSTA GLOBALMENTE para uso no onchange do HTML
 */
let pendingRejectionOrderId = null;

function escapeOrderText(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}

function customerOrderStatusInfo(order) {
  if (order?.decisionStatus === 'rejected' || order?.status === 'cancelled') {
    return { label: order?.decisionStatus === 'rejected' ? 'Recusado pela loja' : 'Cancelado', color: '#c97878' };
  }
  if (order?.decisionStatus === 'accepted') {
    return { label: 'Aceito pela loja', color: '#72b78b' };
  }
  const normalized = STATUS_MAP?.[order?.status] || order?.status;
  return ({
    pending: { label: 'Em análise', color: '#d99a68' },
    in_production: { label: 'Em produção', color: '#7fa6a0' },
    ready_for_delivery: { label: 'Pronto para entrega', color: '#79aeb7' },
    out_for_delivery: { label: 'Saiu para entrega', color: '#6d9ec1' },
    delivered: { label: 'Entregue', color: '#72b78b' }
  })[normalized] || { label: 'Em análise', color: '#d99a68' };
}

function customerMotoboyMessage(order) {
  const normalized = STATUS_MAP?.[order?.status] || order?.status;
  const riderName = String(order?.motoboyName || '').trim();
  if (!riderName || normalized !== 'out_for_delivery') return '';
  return `<div class="order-customer-alert" style="background:rgba(86,137,176,.10);border:1px solid rgba(109,158,193,.28);color:#3f6f95;"><strong>🏍️ O motoboy ${escapeOrderText(riderName)} já saiu para entregar o seu pedido.</strong></div>`;
}

function isOnlinePaymentOrder(order) {
  const method = String(order?.paymentMethod || '').toLowerCase();
  const paymentMode = String(order?.payment?.mode || '').toLowerCase();
  const provider = String(order?.payment?.provider || '').toLowerCase();
  return Boolean(order?.payment?.requiresOnlineConfirmation)
    || paymentMode === 'online'
    || method === 'pix'
    || method === 'pix online'
    || provider === 'mercadopago';
}
function isPaymentApproved(order) {
  const status = String(order?.paymentStatus || '').toLowerCase();
  const providerStatus = String(order?.payment?.status || '').toLowerCase();
  return status === 'paid' || ['approved','processed','accredited','succeeded','confirmed','completed'].includes(providerStatus);
}
function isOperationalOrder(order) {
  if (!isOnlinePaymentOrder(order)) return true;
  return isPaymentApproved(order);
}
function workerApiBase() { return typeof API_BASE === 'function' ? API_BASE() : (window.FOODFLOW_API_BASE || ''); }
async function requestOrderRefund(order, reason) {
  if (!order?.id || !isPaymentApproved(order)) throw new Error('O pedido não possui pagamento confirmado; nenhum estorno será solicitado.');
  const operatorId = String(currentUser?.id || currentUser?.uid || 'local_admin');
  const idempotencyKey = String(order.payment?.refundIdempotencyKey || `refund-${order.id}`);
  const headers = { 'Content-Type':'application/json', 'X-Operator-Id':operatorId };
  try { const token = await window.auth?.currentUser?.getIdToken?.(); if (token) headers.Authorization = `Bearer ${token}`; } catch (_) {}
  const response = await fetch(`${workerApiBase()}/payments/refund`, { method:'POST', headers, credentials:'include', body:JSON.stringify({ foodFlowOrderId:String(order.id), reason, operatorId, idempotencyKey }) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.sucesso === false) throw new Error(result.erro || 'O Mercado Pago não confirmou o estorno.');
  return result;
}

async function updateOrderStatus(orderId, newStatus, metadata = {}) {
  if (!isAdmin) throw new Error('Acesso negado.');
  const currentOrder = (orders || []).find(order => order.id === orderId);
  if (!currentOrder) throw new Error('Pedido não encontrado.');
  if (newStatus === 'in_production' && isPendingAcceptanceOrder(currentOrder) && getOrderAcceptanceState(currentOrder)?.expired) {
    await expirePendingAcceptanceOrder(currentOrder);
    throw new Error('O prazo de cinco minutos para aceitar este pedido terminou. Ele foi cancelado automaticamente.');
  }
  if (newStatus === 'in_production' && currentOrder?.payment?.requiresOnlineConfirmation && !isPaymentApproved(currentOrder)) {
    throw new Error('A confirmação do pagamento online ainda não foi recebida.');
  }
  if (newStatus === 'in_production' && isOnlinePaymentOrder(currentOrder) && !isPaymentApproved(currentOrder)) {
    throw new Error('O pedido só pode ser aceito após a confirmação do pagamento.');
  }
  if (newStatus === 'in_production' && ['rejected','refunded','refund_pending','refund_failed'].includes(String(currentOrder.paymentStatus || '').toLowerCase())) {
    throw new Error('Pedido recusado ou estornado não pode entrar em produção.');
  }

  try {
    const changedAt = new Date().toISOString();
    const patch = { status: newStatus, updatedAt: changedAt };
    if (newStatus === 'in_production') {
      patch.decisionStatus = 'accepted';
      patch.acceptedAt = currentOrder.acceptedAt || changedAt;
      patch.acceptedBy = currentOrder.acceptedBy || (currentUser?.name || 'Administrador');
      patch.customerNotification = {
        type: 'order_accepted',
        title: 'Pedido aceito',
        message: 'A loja aceitou seu pedido e já iniciou a preparação.',
        createdAt: changedAt,
        read: false
      };
    }
    if (newStatus === 'cancelled') {
      const reason = String(metadata.rejectionReason || 'A loja não poderá preparar este pedido neste momento.').trim();
      patch.status = 'rejected';
      patch.decisionStatus = 'rejected';
      patch.rejectionReason = reason;
      patch.rejectedAt = changedAt;
      patch.rejectedBy = currentUser?.id || currentUser?.name || 'Administrador';
      patch.customerNotification = { type:'order_rejected', title:'Pedido recusado', message:reason, createdAt:changedAt, read:false };
      if (isPaymentApproved(currentOrder)) {
        patch.paymentStatus = 'refund_pending';
        patch.payment = { ...(currentOrder.payment || {}), status:'refund_pending', refundIdempotencyKey: currentOrder.payment?.refundIdempotencyKey || `refund-${orderId}` };
      } else {
        patch.paymentStatus = currentOrder.paymentStatus === 'awaiting_payment' ? 'cancelled' : (currentOrder.paymentStatus || 'cancelled');
        patch.payment = { ...(currentOrder.payment || {}), status: patch.paymentStatus };
      }
    }
    const orderDocRef = doc(db, "orders", orderId);
    await updateDoc(orderDocRef, patch);
    if (newStatus === 'cancelled' && isPaymentApproved(currentOrder)) {
      try {
        const refundResult = await requestOrderRefund({ ...currentOrder, ...patch }, patch.rejectionReason);
        if (refundResult.paymentStatus === 'refunded') await updateDoc(orderDocRef, { paymentStatus:'refunded', 'payment.status':'refunded', 'payment.refundId':refundResult.refundId || patch.payment?.refundIdempotencyKey, 'payment.refundedAt':new Date().toISOString(), updatedAt:new Date().toISOString() });
      } catch (refundError) {
        await updateDoc(orderDocRef, { paymentStatus:'refund_failed', 'payment.status':'refund_failed', 'payment.refundError':String(refundError.message || 'Falha no estorno').slice(0,500), 'payment.refundFailedAt':new Date().toISOString(), updatedAt:new Date().toISOString() }).catch(() => {});
        throw refundError;
      }
    }

    // === INTEGRAÇÃO DE MÓDULOS NOVOS ===
    // Quando o pedido é marcado como entregue:
    if (newStatus === 'delivered') {
      patch.deliveredAt = changedAt;
      // 1. Baixa de estoque automática
      if (window.EstoqueModule) {
        try { window.EstoqueModule.baixarEstoquePedido(currentOrder); } catch(e) { console.error('Erro baixa estoque:', e); }
      }
      // 2. Acúmulo de cashback para o cliente
      if (window.CashbackModule && currentOrder.userId) {
        try { window.CashbackModule.acumular(currentOrder.userId, currentOrder.total || 0); } catch(e) { console.error('Erro cashback:', e); }
      }
      // 3. Registro no fiado (se o cliente tiver fiado ativado)
      if (window.FiadoModule && currentOrder.userId && window.FiadoModule.isFiado(currentOrder.userId)) {
        try { window.FiadoModule.registrarLancamento(currentOrder.userId, currentOrder); } catch(e) { console.error('Erro fiado:', e); }
      }
      // 4. Emissão fiscal: indisponível neste HTML; nenhuma tentativa é feita.
      // A emissão só deve ser reintroduzida após integrar backend/provedor homologado, com retorno autorizado.
    }
    // === FIM INTEGRAÇÃO ===

    if (newStatus === 'cancelled') {
      let pendingOrders = JSON.parse(localStorage.getItem('pendingOrders')) || [];
      pendingOrders = pendingOrders.filter(id => id !== orderId);
      localStorage.setItem('pendingOrders', JSON.stringify(pendingOrders));
    }
    return true;
  } catch (e) {
    console.error("Erro ao atualizar status no Firebase:", e);
    throw e;
  }
}

function notifyCustomerDecision(newOrders) {
  if (!currentUser || currentUser.isAdmin) return;
  const relevant = (newOrders || []).filter(order => order.userId === currentUser.id && order.customerNotification && order.customerNotification.createdAt);
  if (!relevant.length) return;
  const seenKey = `brasa_seen_order_notifications_${currentUser.id}`;
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem(seenKey) || '[]'); } catch (_) { seen = []; }
  const fresh = relevant.filter(order => !seen.includes(`${order.id}:${order.customerNotification.createdAt}`));
  if (!fresh.length) return;
  const latest = fresh.sort((a,b) => String(b.customerNotification.createdAt).localeCompare(String(a.customerNotification.createdAt)))[0];
  const notice = document.createElement('div');
  notice.className = 'brasa-customer-decision-toast';
  notice.innerHTML = `<strong>${escapeOrderText(latest.customerNotification.title || 'Atualização do pedido')}</strong>${escapeOrderText(latest.customerNotification.message || '')}`;
  document.body.appendChild(notice);
  setTimeout(() => notice.remove(), 8000);
  seen = [...new Set([...seen, ...fresh.map(order => `${order.id}:${order.customerNotification.createdAt}`)])].slice(-40);
  localStorage.setItem(seenKey, JSON.stringify(seen));
}

function openRejectOrderModal(orderId) {
  const order = (orders || []).find(item => item.id === orderId);
  if (!order) { alert('Pedido não encontrado.'); return; }
  pendingRejectionOrderId = orderId;
  const summary = document.getElementById('rejectOrderSummary');
  const reason = document.getElementById('rejectOrderReason');
  if (summary) summary.textContent = `Pedido #${order.id.substring(0, 7)} · ${formatBRL(order.total)}. O cliente verá a decisão na própria conta.`;
  if (reason) reason.value = '';
  document.getElementById('rejectOrderModal')?.classList.add('open');
  setTimeout(() => reason?.focus(), 50);
}

function closeRejectOrderModal() {
  pendingRejectionOrderId = null;
  document.getElementById('rejectOrderModal')?.classList.remove('open');
}

async function confirmRejectOrder() {
  const orderId = pendingRejectionOrderId;
  if (!orderId) return;
  const reason = document.getElementById('rejectOrderReason')?.value.trim() || 'A loja não poderá preparar este pedido neste momento.';
  closeRejectOrderModal();
  try {
    await updateOrderStatus(orderId, 'cancelled', { rejectionReason: reason });
    const index = orders.findIndex(order => order.id === orderId);
    if (index !== -1) { orders[index].status = 'cancelled'; orders[index].decisionStatus = 'rejected'; orders[index].rejectionReason = reason; }
    renderAdminOrders();
  } catch (error) {
    console.error('Erro ao recusar pedido:', error);
    alert('Não foi possível recusar o pedido. Tente novamente.');
  }
}

window.openRejectOrderModal = openRejectOrderModal;
window.closeRejectOrderModal = closeRejectOrderModal;
window.confirmRejectOrder = confirmRejectOrder;

// =========================================================================
// === FUNÇÕES DE AUTENTICAÇÃO LOCAL DO PDV ===
// =========================================================================

function getLocalSession(){
    try {
        const stored = JSON.parse(localStorage.getItem(LOCAL_SESSION_KEY) || 'null');
        return stored && stored.id ? stored : null;
    } catch(error) {
        console.warn('Sessão local inválida; iniciando como visitante.', error);
        return null;
    }
}

function normalizeSavedAddressRecords(user) {
    const rawRecords = Array.isArray(user?.savedAddressRecords) ? user.savedAddressRecords : [];
    const records = rawRecords.map((record, index) => {
        const baseAddress = String(record?.baseAddress || '').trim();
        const houseNumber = baseAddress ? normalizeCheckoutHouseNumber(record?.houseNumber) : '';
        const address = String(record?.address || composeCheckoutAddress(baseAddress, houseNumber)).trim();
        const latitude = Number(record?.latitude);
        const longitude = Number(record?.longitude);
        if (!address || !Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
        return { id: String(record?.id || `location_${index}_${latitude.toFixed(6)}_${longitude.toFixed(6)}`), address, baseAddress, houseNumber, latitude, longitude, accuracy: Number.isFinite(Number(record?.accuracy)) ? Number(record.accuracy) : null, updatedAt: record?.updatedAt || '', source: 'browser_geolocation' };
    }).filter(Boolean);
    const legacyBaseAddress = String(user?.deliveryAddressBase || '').trim();
    const legacyHouseNumber = legacyBaseAddress ? normalizeCheckoutHouseNumber(user?.deliveryHouseNumber) : '';
    const legacyAddress = String(user?.deliveryAddress || composeCheckoutAddress(legacyBaseAddress, legacyHouseNumber)).trim();
    const legacyLatitude = Number(user?.deliveryLatitude);
    const legacyLongitude = Number(user?.deliveryLongitude);
    if (legacyAddress && Number.isFinite(legacyLatitude) && Number.isFinite(legacyLongitude) && !records.some(record => record.address.toLowerCase() === legacyAddress.toLowerCase())) {
        records.unshift({ id:`current_${legacyLatitude.toFixed(6)}_${legacyLongitude.toFixed(6)}`, address:legacyAddress, baseAddress:legacyBaseAddress, houseNumber:legacyHouseNumber, latitude:legacyLatitude, longitude:legacyLongitude, accuracy:Number.isFinite(Number(user?.deliveryAccuracy)) ? Number(user.deliveryAccuracy) : null, updatedAt:user?.deliveryLocationUpdatedAt || '', source:'browser_geolocation' });
    }
    const seen = new Set();
    return records.filter(record => { const key = record.address.toLowerCase(); if (seen.has(key)) return false; seen.add(key); return true; }).slice(0, 10);
}

function confirmedSavedAddressRecords(user = currentUser) {
    return normalizeSavedAddressRecords(user);
}

function sanitizeLocalUser(user){
    if(!user) return null;
    const id = user.id || user.uid;
    const savedAddressRecords = confirmedSavedAddressRecords(user);
    return {
        id,
        uid: user.uid || id,
        name: user.name || user.displayName || 'Cliente',
        email: user.email || '',
        phone: user.phone || '',
        isAdmin: user.isAdmin === true,
        savedAddresses: savedAddressRecords.map(record => record.address),
        savedAddressRecords,
        deliveryAddress: String(user.deliveryAddress || '').trim(),
        deliveryAddressBase: String(user.deliveryAddressBase || '').trim(),
        deliveryHouseNumber: user.deliveryAddressBase ? normalizeCheckoutHouseNumber(user.deliveryHouseNumber) : '',
        deliveryLatitude: Number.isFinite(Number(user.deliveryLatitude)) ? Number(user.deliveryLatitude) : null,
        deliveryLongitude: Number.isFinite(Number(user.deliveryLongitude)) ? Number(user.deliveryLongitude) : null,
        deliveryAccuracy: Number.isFinite(Number(user.deliveryAccuracy)) ? Number(user.deliveryAccuracy) : null,
        deliveryLocationUpdatedAt: user.deliveryLocationUpdatedAt || ''
    };
}

function saveLocalSession(user){
    const safeUser = sanitizeLocalUser(user);
    if(safeUser) localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(safeUser));
    else localStorage.removeItem(LOCAL_SESSION_KEY);
    return safeUser;
}

function clearLocalSession(){
    localStorage.removeItem(LOCAL_SESSION_KEY);
}

function applyLocalSession(user = getLocalSession()){
    currentUser = sanitizeLocalUser(user);
    isAdmin = Boolean(currentUser?.isAdmin);
    window.currentUser = currentUser;
    updateUserBadge();
    toggleAdminUI();
    restoreCustomerOrderTrackerForCurrentUser();
    if(DATA){ renderCategories(); renderItems(); }
    if (isAdmin) {
        startPendingAcceptanceMonitor();
        seedStoreAppearanceIfNeeded();
    }
    else stopPendingAcceptanceMonitor();
    return currentUser;
}

async function hydrateSupremoMarketplaceCustomer(){
    try{
        const params = new URLSearchParams(window.location.search);
        const customerId = String(params.get('supremoCustomerId') || '').trim();
        const source = String(params.get('supremoSource') || '').trim();
        if(!customerId || source !== 'supremo-marketplace' || typeof getDoc !== 'function' || typeof doc !== 'function') return null;
        const remoteRef = doc(db, 'users', customerId);
        const remoteSnap = await getDoc(remoteRef);
        if(!remoteSnap.exists()) return null;
        const remoteData = remoteSnap.data() || {};
        const marketplaceUser = sanitizeLocalUser({
            ...remoteData,
            id: customerId,
            uid: remoteData.uid || customerId,
            isAdmin: false,
            source: 'supremo-marketplace'
        });
        if(!marketplaceUser) return null;
        saveLocalSession(marketplaceUser);
        applyLocalSession(marketplaceUser);
        if(typeof closeAuthModal === 'function') closeAuthModal();
        window.__supremoMarketplaceCustomer = marketplaceUser;
        return marketplaceUser;
    }catch(error){
        console.warn('Não foi possível carregar a conta do Supremo Marketplace:', error);
        return null;
    }
}
window.hydrateSupremoMarketplaceCustomer = hydrateSupremoMarketplaceCustomer;
window.addEventListener('load', () => { hydrateSupremoMarketplaceCustomer(); });

async function hashLocalPassword(password){
    const value = String(password || '');
    if(window.crypto?.subtle && window.TextEncoder){
        const buffer = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
        return Array.from(new Uint8Array(buffer)).map(byte => byte.toString(16).padStart(2, '0')).join('');
    }
    // Fallback determinístico para ambientes locais sem Web Crypto.
    let hash = 2166136261;
    for(let index = 0; index < value.length; index++){
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return `fallback_${(hash >>> 0).toString(16)}`;
}

function localUserId(email){
    return `local_${String(email).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 60)}`;
}

function normalizedLocalEmail(user){
    return String(user?.email || user?.username || '').trim().toLowerCase();
}

function showAuthError(message){
    const hint = document.querySelector('#authHint');
    if(hint){
        hint.textContent = message;
        hint.style.color = '#ff9a70';
        hint.style.display = 'block';
    }
    alert(message);
}

function readMarketplaceLocalAccounts(){try{const value=JSON.parse(localStorage.getItem('supremo_mp_users_v2')||'[]');return Array.isArray(value)?value:[]}catch{return[]}}
async function importMarketplaceAccount(identifier,password){const normalized=String(identifier||'').trim().toLowerCase(),phone=String(identifier||'').replace(/\D/g,''),passwordHash=await hashLocalPassword(password),candidate=readMarketplaceLocalAccounts().find(item=>(String(item.email||'').toLowerCase()===normalized||String(item.phone||'').replace(/\D/g,'')===phone)&&item.passwordHash===passwordHash);if(!candidate)return null;const imported=sanitizeLocalUser({...candidate,id:String(candidate.uid||candidate.id||localUserId(candidate.email||normalized)),uid:String(candidate.uid||candidate.id||localUserId(candidate.email||normalized)),isAdmin:false,source:'supremo-marketplace'});if(!imported)return null;const index=users.findIndex(item=>String(item.uid||item.id)===String(imported.uid||imported.id)||normalizedLocalEmail(item)===normalizedLocalEmail(imported));if(index>=0)users[index]={...users[index],...imported};else users.push(imported);saveUsers();return imported}
function mirrorStoreAccountToMarketplace(user){if(!user||user.isAdmin)return;try{const list=JSON.parse(localStorage.getItem('supremo_mp_users_v2')||'[]'),key=String(user.uid||user.id||user.email),index=list.findIndex(item=>String(item.uid||item.id)===key||String(item.email||'').toLowerCase()===String(user.email||'').toLowerCase()),copy={...user,id:String(user.id||key),uid:String(user.uid||user.id||key),displayName:user.name,passwordHash:user.passwordHash,addresses:user.addresses||[],savedAddresses:user.savedAddresses||[],savedAddressRecords:user.savedAddressRecords||[],source:'loja'};if(index>=0)list[index]={...list[index],...copy};else list.push(copy);localStorage.setItem('supremo_mp_users_v2',JSON.stringify(list))}catch(error){console.warn('Conta local não espelhada no marketplace:',error)}}

async function doLogin(){
    const identifier = document.querySelector('#loginUser').value.trim();
    const pass = document.querySelector('#loginPass').value;
    if(!identifier || !pass){ showAuthError('Preencha os campos para continuar.'); return; }
    if(identifier.toLowerCase() === LOCAL_ADMIN_CREDENTIALS.username.toLowerCase() && pass === LOCAL_ADMIN_CREDENTIALS.password){
        const adminUser = saveLocalSession({ id:LOCAL_ADMIN_CREDENTIALS.id, name:LOCAL_ADMIN_CREDENTIALS.name, email:'', phone:'', savedAddresses:[], isAdmin:true });
        applyLocalSession(adminUser); document.querySelector('#loginPass').value=''; closeAuthModal(); alert('Acesso administrativo liberado.'); return;
    }
    if(window.TotemModule && window.TotemModule.isTotemLogin && window.TotemModule.isTotemLogin(identifier, pass)){
        const totem = window.TotemModule.authenticate(identifier, pass); if(totem){ document.querySelector('#loginPass').value=''; closeAuthModal(); window.TotemModule.launchKiosk(totem); return; }
    }
    if(!/^\S+@\S+\.\S+$/.test(identifier)){ showAuthError('Digite um e-mail válido para entrar.'); return; }
    const email = identifier.toLowerCase();
    try {
        const credential = await signInWithEmailAndPassword(auth, email, pass);
        const authUser = credential.user;
        let profile = {};
        try { const profileSnap = await getDoc(doc(db, 'users', authUser.uid)); if(profileSnap.exists()) profile = profileSnap.data() || {}; } catch (_) {}
        const user = sanitizeLocalUser({ ...profile, id:authUser.uid, uid:authUser.uid, name:profile.name || authUser.displayName || email.split('@')[0], email:authUser.email || email, phone:profile.phone || '', isAdmin:false, source:'firebase-auth' });
        const index = users.findIndex(item => String(item.uid || item.id) === authUser.uid || normalizedLocalEmail(item) === email);
        if(index >= 0) users[index] = { ...users[index], ...user }; else users.push(user);
        saveUsers();
        const sessionUser = saveLocalSession(user); applyLocalSession(sessionUser); document.querySelector('#loginPass').value=''; closeAuthModal(); alert(`Sessão iniciada. Bem-vindo, ${sessionUser.name.split(' ')[0]}!`); return;
    } catch (firebaseError) {
        console.warn('Login Firebase indisponível; tentando compatibilidade local:', firebaseError);
    }
    const user = (users || []).find(candidate => normalizedLocalEmail(candidate) === email);
    if(!user){ showAuthError('Usuário não encontrado ou o acesso Firebase ainda não está habilitado para este projeto.'); return; }
    const passwordHash = await hashLocalPassword(pass);
    if(user.passwordHash !== passwordHash && !(user.passwordHash == null && user.password === pass)){ showAuthError('Senha incorreta. Confira os dados e tente novamente.'); return; }
    if(!user.passwordHash){ user.passwordHash=passwordHash; delete user.password; saveUsers(); }
    try {
        const migrated = await createUserWithEmailAndPassword(auth, email, pass);
        const oldId = user.id;
        user.id = migrated.user.uid; user.uid = migrated.user.uid; user.source = 'firebase-auth';
        const oldIndex = users.findIndex(item => String(item.id) === String(oldId));
        if (oldIndex >= 0) users[oldIndex] = user; else users.push(user);
        await setDoc(doc(db, 'users', migrated.user.uid), { id:migrated.user.uid, uid:migrated.user.uid, name:user.name, email, phone:user.phone || '', savedAddresses:user.savedAddresses || [], isAdmin:false, source:'firebase-auth', syncedAt:typeof serverTimestamp==='function'?serverTimestamp():new Date().toISOString() }, { merge:true });
        saveUsers();
    } catch (migrationError) {
        console.warn('Conta local mantida sem migração Firebase:', migrationError);
    }
    const sessionUser=saveLocalSession(user); applyLocalSession(sessionUser); document.querySelector('#loginPass').value=''; closeAuthModal(); alert(`Sessão iniciada. Bem-vindo, ${sessionUser.name.split(' ')[0]}!`);
}
async function doRegister(){
    const name=document.querySelector('#regName').value.trim(), email=document.querySelector('#regEmail').value.trim().toLowerCase(), phone=document.querySelector('#regPhone').value.trim(), pass=document.querySelector('#regPass').value;
    if(!name||!email||!pass){showAuthError('Preencha nome, e-mail e senha.');return;}
    if(!/^\S+@\S+\.\S+$/.test(email)){showAuthError('Digite um e-mail válido.');return;}
    if(pass.length<6){showAuthError('A senha deve ter pelo menos 6 caracteres.');return;}
    if(email===LOCAL_ADMIN_CREDENTIALS.username||email===`${LOCAL_ADMIN_CREDENTIALS.username}@local`){showAuthError('Esse identificador é reservado para o administrador.');return;}
    try {
        const credential=await createUserWithEmailAndPassword(auth,email,pass), authUser=credential.user;
        const user={id:authUser.uid,uid:authUser.uid,name,email,phone,passwordHash:await hashLocalPassword(pass),savedAddresses:[],isAdmin:false,createdAt:new Date().toISOString(),source:'firebase-auth'};
        await setDoc(doc(db,'users',authUser.uid),{id:authUser.uid,uid:authUser.uid,name,email,phone,savedAddresses:[],isAdmin:false,createdAt:user.createdAt,source:'firebase-auth',syncedAt:typeof serverTimestamp==='function'?serverTimestamp():new Date().toISOString()},{merge:true});
        users.push(user); saveUsers(); mirrorStoreAccountToMarketplace(user); const sessionUser=saveLocalSession(user); applyLocalSession(sessionUser); document.querySelector('#regPass').value=''; closeAuthModal(); alert(`Cadastro realizado. Bem-vindo, ${name.split(' ')[0]}!`);
    } catch(error) {
        console.error('Falha no cadastro Firebase:',error);
        const code=String(error?.code||'');
        showAuthError(code.includes('email-already-in-use')?'Este e-mail já possui cadastro. Use Entrar.':code.includes('operation-not-allowed')?'Ative o provedor E-mail/senha em Authentication > Sign-in method no Firebase.':'Não foi possível criar a conta agora. Verifique a conexão e tente novamente.');
    }
}
async function logoutUser(){
    try { await signOut(auth); } catch (_) {}
    resetCustomerOrderTrackerOnLogout();
    clearLocalSession();
    applyLocalSession(null);
    closeProfileModal();
    alert('Sessão encerrada.');
}


// =========================================================================
// === FUNÇÃO DE PEDIDO (AGORA PERSISTENTE FIREBASE) ===
// =========================================================================


async function finalizeOrder(e) {
  e.preventDefault();
  if (window.__foodFlowFinalizingOrder) return;
  if (checkoutStep !== 4 || !validateCheckoutStep(4)) return;
  
  if (!currentUser) {
      alert("Você precisa estar logado para fazer o pedido.");
      return;
  }
  if (!validateCheckoutStep(2)) { setCheckoutStep(2); return; }

  window.__foodFlowFinalizingOrder = true;
  const submitButton = document.getElementById('checkoutSubmit');
  const originalSubmitLabel = submitButton?.textContent || 'Enviar pedido';
  if (submitButton) { submitButton.disabled = true; submitButton.textContent = 'Processando…'; }
  
  // Variáveis para armazenar informações de entrega
  let deliveryFee = 0;
  let deliveryAreaName = "";
  let deliveryAreaId = "";
  let deliveryDistanceKm = null;
  const deliveryCoordinates = checkoutLocationCoordinates();
  const deliveryAddressBase = String(checkoutLocationBaseAddress || '').trim();
  const deliveryHouseNumber = normalizeCheckoutHouseNumber(document.querySelector('#checkoutHouseNumber')?.value);
  const deliveryAddress = composeCheckoutAddress(deliveryAddressBase, deliveryHouseNumber);
  
  // Verifica se o modo automático por raio está ativado
  if (DATA.restaurant.useRadiusDelivery && hasAutoDeliveryQuote()) {
    // Usa valores calculados automaticamente
    deliveryFee = window.autoDeliveryFee;
    deliveryAreaName = window.autoDeliveryDistanceKm.toFixed(1) + " km";
    deliveryAreaId = "radius_auto";
    deliveryDistanceKm = window.autoDeliveryDistanceKm;
  } else {
    // Usa o sistema tradicional de áreas de entrega
    const selectedOption = document.querySelector("#deliveryAreaSelect").options[document.querySelector("#deliveryAreaSelect").selectedIndex];
    if (!selectedOption || selectedOption.value === "") {
        alert("Por favor, selecione sua Área de Entrega para calcular a taxa.");
        return;
    }
    deliveryFee = parseFloat(selectedOption.dataset.fee);
    deliveryAreaName = selectedOption.textContent.split('(')[0].trim();
    deliveryAreaId = selectedOption.value;
  }
  const subtotal = cart.reduce((sum, item) => sum + item.totalPrice, 0);
  
  let discount = 0;
  let couponCode = null;
  
  if (appliedCoupon) {
    if (["percent", "percentage", "product_percentage"].includes(appliedCoupon.type)) {
      const rate = appliedCoupon.type === 'percent'
        ? (Number(appliedCoupon.value) || 0) / 100
        : (Number(appliedCoupon.value) || 0);
      discount = subtotal * rate;
    } else {
      discount = Number(appliedCoupon.value) || 0;
    }

    if (discount > subtotal) {
      discount = subtotal;
    }

    couponCode = appliedCoupon.code;
  }
  
  const total = subtotal - discount + deliveryFee;
  
  const paymentMethod = document.querySelector('input[name="paymentMethod"]:checked').value;
  let changeNeeded = 0;

  if (paymentMethod === 'cash') {
    changeNeeded = parseFloat(document.querySelector("#cashChange").value) || 0;
    if (changeNeeded > 0 && changeNeeded < total) {
      alert("O valor do troco deve ser maior ou igual ao total do pedido.");
      return;
    }
  }

  // Pagamentos online entram em uma etapa separada: a loja só recebe o pedido após a confirmação.
  const paymentPolicy = window.PaymentHub?.getPolicy?.(paymentMethod) || {
    requiresOnlineConfirmation: false,
    ready: true,
    provider: 'manual',
    providerLabel: 'Pagamento manual'
  };
  if (paymentPolicy.requiresOnlineConfirmation && paymentPolicy.ready === false) {
    alert('O pagamento online desta loja ainda não está conectado. Escolha pagamento na entrega ou conecte a conta no painel administrativo.');
    return;
  }

  // Calcula o prazo fixo e obrigatório para aceite do pedido.
  const preparationTime = DATA.restaurant.preparationTime || 30;
  const estimatedReadyTime = new Date(Date.now() + preparationTime * 60 * 1000);
  const acceptanceStartedAt = paymentPolicy.requiresOnlineConfirmation ? null : new Date().toISOString();
  const acceptanceDeadlineAt = acceptanceStartedAt ? new Date(new Date(acceptanceStartedAt).getTime() + ORDER_ACCEPTANCE_TIMEOUT_MS).toISOString() : null;
  
  const newOrder = {
    userId: currentUser.id,
    userEmail: String(currentUser?.email || currentUser?.username || '').trim().toLowerCase(),
    userName: document.querySelector("#checkoutName").value.trim(),
    userPhone: document.querySelector("#checkoutPhone").value.trim(),
    address: deliveryAddress,
    deliveryAddressBase: deliveryAddressBase,
    deliveryHouseNumber: deliveryHouseNumber,
    deliveryLatitude: deliveryCoordinates?.latitude ?? null,
    deliveryLongitude: deliveryCoordinates?.longitude ?? null,
    deliveryLocationAccuracy: Number.isFinite(Number(window.autoDeliveryAccuracy)) ? Number(window.autoDeliveryAccuracy) : (Number.isFinite(Number(currentUser?.deliveryAccuracy)) ? Number(currentUser.deliveryAccuracy) : null),
    deliveryLocationUpdatedAt: window.autoDeliveryLocationUpdatedAt || currentUser?.deliveryLocationUpdatedAt || null,
    deliveryLocationSource: 'browser_geolocation',
    deliveryAreaId: deliveryAreaId,
    deliveryAreaName: deliveryAreaName,
    deliveryFee: deliveryFee,
    deliveryDistanceKm: deliveryDistanceKm || null,
    customerDeliveryPricing: {
      automatic: Boolean(DATA.restaurant.useRadiusDelivery),
      mode: DATA.restaurant.useRadiusDelivery ? 'automatic' : 'manual',
      baseFee: Number(DATA.restaurant.deliveryBaseFee || 0),
      feePerKm: Number(DATA.restaurant.deliveryFeePerKm || 0),
      storeToCustomerKm: deliveryDistanceKm || null,
      customerToStoreKm: deliveryDistanceKm || null,
      storeLatitude: Number(DATA.restaurant.restaurantLat) || null,
      storeLongitude: Number(DATA.restaurant.restaurantLng) || null,
      calculatedAt: new Date().toISOString()
    },
    storeId: window.STORE_IDENTITY?.storeId || 'store-luk123-b1986',
    storeName: window.STORE_IDENTITY?.storeName || DATA.restaurant.name || '',
    storeAddress: window.STORE_IDENTITY?.storeAddress || DATA.restaurant.address || '',
    storeLatitude: Number(window.STORE_IDENTITY?.storeLat ?? DATA.restaurant.restaurantLat) || null,
    storeLongitude: Number(window.STORE_IDENTITY?.storeLng ?? DATA.restaurant.restaurantLng) || null,
    preparationTime: preparationTime,
    estimatedReadyTime: estimatedReadyTime.toISOString(),
    items: ((cart || [])).map(item => ({
        itemId: item.itemId,
        name: item.name,
        qty: item.qty,
        totalPrice: item.totalPrice,
        addons: item.addons.flatMap(group => {
            const originalItem = getItem(item.itemId);
            if (!originalItem || !originalItem.addonGroups) return [];

            const originalGroup = originalItem.addonGroups.find(g => g.id === group.groupId);
            if (!originalGroup) return [];

            return group.selected
                .filter(a => a.qty > 0)
                .map(a => {
                    const addonDef = originalGroup.addons.find(x => x.id === a.addonId);
                    return {
                        groupName: originalGroup.name,
                        name: addonDef ? addonDef.name : 'Adicional',
                        qty: a.qty,
                        price: addonDef ? addonDef.price : 0
                    };
                });
        })
    })),
    subtotal: subtotal,
    discount: discount,
    couponCode: couponCode,
    total: total,
    paymentMethod: paymentMethod,
    changeNeeded: changeNeeded,
    paymentStatus: paymentPolicy.requiresOnlineConfirmation ? 'awaiting_payment' : (paymentMethod === 'cash' ? 'pending_cash' : 'pending'),
    payment: {
      provider: paymentPolicy.provider,
      providerLabel: paymentPolicy.providerLabel,
      mode: paymentPolicy.requiresOnlineConfirmation ? 'online' : 'manual',
      requiresOnlineConfirmation: Boolean(paymentPolicy.requiresOnlineConfirmation),
      status: paymentPolicy.requiresOnlineConfirmation ? 'awaiting_payment' : (paymentMethod === 'cash' ? 'pending_cash' : 'pending'),
      amount: Number(total.toFixed(2)),
      createdAt: new Date().toISOString()
    },
    status: paymentPolicy.requiresOnlineConfirmation ? 'awaiting_payment' : 'pending',
    acceptanceStartedAt,
    acceptanceDeadlineAt,
    createdAt: new Date().toISOString()
  };
  
  try {
      const docRef = await addDoc(ordersCollectionRef, newOrder);
      if (deliveryCoordinates) persistCustomerDeliveryLocation({ address: deliveryAddress, baseAddress: deliveryAddressBase, houseNumber: deliveryHouseNumber, latitude: deliveryCoordinates.latitude, longitude: deliveryCoordinates.longitude, accuracy: window.autoDeliveryAccuracy || currentUser?.deliveryAccuracy, updatedAt: window.autoDeliveryLocationUpdatedAt });
      
      // Incrementa o contador de uso do cupom
      if (appliedCoupon) {
        // Verifica se é cupom inteligente
        if (appliedCoupon.isSmart) {
          // Registra uso do cupom inteligente
          const discountValue = ["percentage", "product_percentage"].includes(appliedCoupon.type)
            ? newOrder.subtotal * (Number(appliedCoupon.value) || 0)
            : appliedCoupon.type === 'percent'
              ? newOrder.subtotal * ((Number(appliedCoupon.value) || 0) / 100)
              : (Number(appliedCoupon.value) || 0);
          logSmartCouponUsage(
            currentUser.id, 
            currentUser.name || currentUser.email, 
            appliedCoupon, 
            discountValue
          );
        } else {
          // Cupom manual
          const coupon = DATA.restaurant.coupons.find(c => c.id === appliedCoupon.id);
          if (coupon) {
            coupon.usedCount = (coupon.usedCount || 0) + 1;
            await saveMenuData();
          }
        }
      }
      
      // NOVO: Lógica de Recompensa de Indicação (Referral)
      const referrerId = sessionStorage.getItem('referrerId');
      const referralCodeUsed = sessionStorage.getItem('referralCodeUsed');
      
      // Verifica se é o primeiro pedido do cliente (indicado)
      // Assumindo que se o cliente usou um código de indicação, ele é um novo cliente
      // E que o código de indicação só é aplicado no primeiro pedido.
      if (referrerId && referralCodeUsed) {
        // Concede a recompensa ao indicador
        await grantReferralReward(referrerId, currentUser.uid);
        
        // Limpa o sessionStorage
        sessionStorage.removeItem('referrerId');
        sessionStorage.removeItem('referralCodeUsed');
      }
      
      cart = [];
      saveCart();
      appliedCoupon = null; // Limpa o cupom aplicado
      const savedOrder = { ...newOrder, id: docRef.id };
      if (paymentMethod === 'pix') {
        closeCheckoutModal();
        renderCart();
        const checkoutResult = await window.PaymentHub?.startPixCheckout?.(savedOrder);
        if (!checkoutResult?.started) {
          window.PaymentHub?.closePix?.();
          alert(checkoutResult?.message || 'Não foi possível gerar o pagamento Pix. Tente novamente.');
        }
      } else {
        closeCheckoutModal();
        renderCart();
        showCustomerOrderTracker(docRef.id, savedOrder);
        showConfirmationModal(savedOrder);
        if (paymentPolicy.requiresOnlineConfirmation) {
          const checkoutResult = await window.PaymentHub?.startCheckout?.(savedOrder);
          if (!checkoutResult?.redirected) {
            alert('Pedido registrado e aguardando pagamento. Assim que o gateway confirmar, ele será enviado para análise da loja.');
          }
        }
      }
  } catch (e) {
      console.error("Falha ao salvar pedido no Firebase:", e);
      alert("Falha ao finalizar pedido. Verifique sua conexão ou as regras do Firebase.");
  } finally {
      window.__foodFlowFinalizingOrder = false;
      if (submitButton) { submitButton.disabled = false; submitButton.textContent = originalSubmitLabel; }
  }
}


// =========================================================================
// === FUNÇÕES DE DEMONSTRAÇÃO E MANUTENÇÃO (Adaptadas para Firebase) ===
// =========================================================================
function loadDemoData(){
    return {
        restaurant:{
            name:"Creamy Purple (FIREBASE TEST)",
            tables: [],
            address:"Rua Fictícia, 61",
            status:"Aberto até as 23:00",
            hours:"Todos os dias, 18h às 23h",
            description:"Hambúrgueres artesanais, combos e acompanhamentos preparados na hora.",
            logo:blankSVG(),
            cover:"",
            whatsapp:"",
            socialLinks:{ instagram:"", facebook:"", tiktok:"", website:"" },
            deliveryAreas: [
                { id: 'area1', name: 'Centro da Cidade', fee: 5.00 },
                { id: 'area2', name: 'Região Oeste', fee: 8.00 }
            ],
            coupons: [],
            useRadiusDelivery: false,
            deliveryBaseFee: 0,
            deliveryFeePerKm: 0,
            restaurantLat: 0,
            restaurantLng: 0
        },
        categories:[
            {id:"lanc", title:"LANÇAMENTOS"},
            {id:"trad", title:"Lanches Tradicionais"}
        ],
        items:[
            { 
                id:"cmb1", 
                category:"lanc", 
                name:"Combo Real-Time", 
                desc:"Este item está salvo no Firebase!", 
                price:57.00, 
                img:blankSVG(), 
                addonGroups:[
                    { 
                        id: 'g1', 
                        name: 'Escolha o Pão', 
                        max: 1, 
                        free: 0, 
                        required: true, 
                        addons: [
                            { id: 'a1', name: 'Pão Brioche', price: 0.00 },
                            { id: 'a2', name: 'Pão Australiano', price: 2.50 }
                        ]
                    },
                    { 
                        id: 'g2', 
                        name: 'Adicionar Molho', 
                        max: 3, 
                        free: 1, 
                        required: false, 
                        addons: [
                            { id: 'a3', name: 'Maionese da Casa', price: 1.00 },
                            { id: 'a4', name: 'Molho Barbecue', price: 1.00 },
                            { id: 'a5', name: 'Molho Picante', price: 1.50 }
                        ]
                    }
                ] 
            },
            { 
                id:"xcal", 
                category:"trad", 
                name:"X-Salada Firestore", 
                desc:"Este cardápio é persistente.", 
                price:24.00, 
                img:blankSVG(), 
                addonGroups:[] 
            }
        ]
    };
}

// Altera a função resetDemo para salvar a demo no Firebase
async function resetDemo(){
    if(confirm("Restaurar demo? Perderá alterações salvas no Firebase e reescreverá o cardápio no banco.")){
        DATA = loadDemoData();
        cart=[];
        saveCart();
        await saveMenuData(); // Salva a demo no Firebase
        renderAll();
    }
}



function notifyNewOrder() {
    if (Notification.permission === "granted") {
        new Notification("🛍️ Novo Pedido Recebido!", { 
            body: "Um novo pedido em análise chegou ao painel.",
            icon: "https://cdn-icons-png.flaticon.com/512/2331/2331970.png"
        });
    }
}

// =========================================================================
// === FUNÇÕES AUXILIARES (LÓGICA INALTERADA) ===
// =========================================================================
function blankSVG(){
    return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(`<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'400\' height=\'400\'><rect fill=\'#fff\' width=\'100%\' height=\'100%\'/><text x=\'50%\' y=\'50%\' dominant-baseline=\'middle\' text-anchor=\'middle\' font-size=\'28\' fill=\'#ff3b3b\' font-family=\'Arial\'>Logo</text></svg>`);
}

function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = error => reject(error);
        reader.readAsDataURL(file);
    });
}
// Ponte global para módulos independentes que precisam usar o mesmo upload das fotos dos produtos.
window.fileToBase64 = fileToBase64;

function escapeStoreAttr(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function compressStoreCoverImage(file) {
    if (!file) return Promise.resolve('');
    const accepted = ['image/jpeg', 'image/png', 'image/webp'];
    if (!accepted.includes(file.type)) return Promise.reject(new Error('Escolha uma imagem JPG, PNG ou WEBP para a capa.'));
    if (file.size > 5 * 1024 * 1024) return Promise.reject(new Error('A capa deve ter no máximo 5 MB.'));
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Não foi possível ler a imagem da capa.'));
        reader.onload = () => {
            const image = new Image();
            image.onerror = () => reject(new Error('A imagem da capa não pôde ser carregada.'));
            image.onload = () => {
                const maxWidth = 1200;
                const sourceWidth = image.width || maxWidth;
                const sourceHeight = image.height || Math.round(maxWidth * 0.45);
                const ratio = Math.min(1, maxWidth / sourceWidth);
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(sourceWidth * ratio));
                canvas.height = Math.max(1, Math.round(sourceHeight * ratio));
                const context = canvas.getContext('2d');
                if (!context) return reject(new Error('Seu navegador não conseguiu preparar a capa.'));
                context.fillStyle = '#21150f';
                context.fillRect(0, 0, canvas.width, canvas.height);
                context.drawImage(image, 0, 0, canvas.width, canvas.height);
                resolve(canvas.toDataURL('image/jpeg', 0.82));
            };
            image.src = reader.result;
        };
        reader.readAsDataURL(file);
    });
}

function normalizeStoreExternalUrl(value, platform = '') {
    let raw = String(value || '').trim();
    if (!raw) return '';
    if (platform === 'instagram' || platform === 'tiktok') {
        raw = raw.replace(/^@+/, '');
        if (!/^https?:\/\//i.test(raw) && !raw.includes('/') && !raw.includes('.')) {
            raw = `https://${platform}.com/${platform === 'tiktok' ? '@' : ''}${raw}`;
        }
    }
    if (!/^https?:\/\//i.test(raw)) raw = `https://${raw.replace(/^\/\//, '')}`;
    try {
        const parsed = new URL(raw);
        return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : '';
    } catch (_) {
        return '';
    }
}

function normalizeStoreWhatsApp(value) {
    let digits = String(value || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
    if (digits.length < 12 || digits.length > 15) return '';
    return `https://wa.me/${digits}?text=${encodeURIComponent('Olá! Vim pelo cardápio digital da loja.')}`;
}

function isStoreCurrentlyOpen(status) {
    const value = String(status || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return !/(fechad|encerrad|pausad|indisponivel|closed|offline)/.test(value);
}

function updateStoreInfoSocialLinks(restaurant) {
    const block = document.getElementById('storeInfoSocialBlock');
    const list = document.getElementById('storeInfoSocialLinks');
    if (!block || !list) return;
    const social = restaurant.socialLinks && typeof restaurant.socialLinks === 'object' ? restaurant.socialLinks : {};
    const channels = [
        { key: 'instagram', label: 'Instagram', icon: '◎', url: normalizeStoreExternalUrl(social.instagram, 'instagram') },
        { key: 'facebook', label: 'Facebook', icon: 'f', url: normalizeStoreExternalUrl(social.facebook, 'facebook') },
        { key: 'tiktok', label: 'TikTok', icon: '♪', url: normalizeStoreExternalUrl(social.tiktok, 'tiktok') },
        { key: 'website', label: 'Site oficial', icon: '↗', url: normalizeStoreExternalUrl(social.website, 'website') },
        { key: 'whatsapp', label: 'Falar no WhatsApp', icon: '◉', url: normalizeStoreWhatsApp(restaurant.whatsapp) }
    ].filter(channel => channel.url);
    list.innerHTML = channels.map(channel => `<a class="store-info-social-link${channel.key === 'whatsapp' ? ' whatsapp' : ''}" href="${escapeStoreAttr(channel.url)}" target="_blank" rel="noopener noreferrer"><b aria-hidden="true">${channel.icon}</b><span>${channel.label}</span></a>`).join('');
    block.hidden = channels.length === 0;
}

function updateStoreHeader() {
    const restaurant = DATA?.restaurant || {};
    const name = String(restaurant.name || 'Loja').trim();
    const address = String(restaurant.address || 'Endereço não informado').trim();
    const status = String(restaurant.status || 'Aberta').trim();
    const hours = String(restaurant.hours || status || 'Horário não informado').trim();
    const description = String(restaurant.description || '').trim();
    const isOpen = isStoreCurrentlyOpen(status);
    const logo = restaurant.logo || blankSVG();
    const cover = String(restaurant.cover || restaurant.coverImage || '').trim();
    const setText = (id, value) => { const node = document.getElementById(id); if (node) node.textContent = value; };
    setText('name', name);
    setText('storeHeaderAddress', address);
    setText('storeHeaderHours', hours);
    setText('storeHeaderDescription', description);
    setText('storeInfoTitle', name);
    setText('storeInfoAddress', address);
    setText('storeInfoHours', hours);
    setText('storeInfoDescription', description);
    setText('storeHeaderStatusText', isOpen ? 'Aberta' : 'Fechada');
    setText('storeInfoStatusText', isOpen ? 'Aberta' : 'Fechada');
    setText('storeInfoStatusDetail', isOpen ? hours : 'A loja está fechada no momento.');
    const descriptionRow = document.getElementById('storeInfoDescriptionRow');
    if (descriptionRow) descriptionRow.hidden = !description;
    const logoNode = document.getElementById('logo');
    if (logoNode) { logoNode.src = logo; logoNode.alt = `Logo da ${name}`; }
    const coverNode = document.getElementById('storeCoverImg');
    if (coverNode) { coverNode.src = cover; coverNode.hidden = !cover; coverNode.alt = `Capa da ${name}`; }
    ['storeHeaderStatus', 'storeInfoStatus'].forEach(id => {
        const node = document.getElementById(id);
        if (!node) return;
        node.classList.toggle('is-open', isOpen);
        node.classList.toggle('is-closed', !isOpen);
    });
    updateStoreInfoSocialLinks(restaurant);
}

function setStoreInfoModal(open) {
    const modal = document.getElementById('storeInfoModal');
    const button = document.getElementById('storeInfoButton');
    if (!modal) return;
    modal.hidden = !open;
    document.body.classList.toggle('store-info-open', Boolean(open));
    if (button) button.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) document.querySelector('.store-info-close')?.focus();
}

function renderAll(){
    if (!DATA) {
        renderMenuLoadState();
        return;
    }
    updateStoreHeader();
    renderCategories();
    renderItems();
    renderCart();
    updateUserBadge();
    renderPDVTables();
    toggleAdminUI();
    window.refreshLiveDeliveryMaps?.();
}

function renderMenuLoadState(){
    const itemsEl = document.querySelector('#items');
    if (!itemsEl) return;
    itemsEl.innerHTML = `
      <div class="menu-load-state" role="status" aria-live="polite" aria-busy="true">
        <span class="menu-load-state__spinner" aria-hidden="true"></span>
        <div>
          <strong>Carregando cardápio...</strong>
          <small>Aguarde enquanto conectamos você à loja.</small>
        </div>
      </div>`;
}

function updateUserBadge(){
    if(currentUser){
        // userBadge agora está apenas no footer e é sempre o mesmo elemento
        document.querySelector("#userIcon").textContent = currentUser.isAdmin ? "⚙️" : "👤";
        document.querySelector("#userName").textContent = currentUser.name.split(" ")[0];
        document.querySelector("#footerStatus").textContent = currentUser.isAdmin ? "Modo Administrador ativo" : `Logado como ${currentUser.name.split(" ")[0]}`;
    } else {
        document.querySelector("#userIcon").textContent = "👤";
        document.querySelector("#userName").textContent = "Entrar";
        document.querySelector("#footerStatus").textContent = "Faça login para fazer pedidos";
    }
}

function toggleAdminUI() {
    const adminControls = document.querySelector("#adminControls");
    const adminBar = document.querySelector("#adminBar");
    if (isAdmin) {
        adminControls.classList.remove("hidden");
        document.querySelector("#btnReset").classList.remove("hidden"); // Mostrar o botão reset que salva no Firebase
    } else {
        adminControls.classList.add("hidden");
        document.querySelector("#btnReset").classList.add("hidden");
    }
}

function openAuthModal(){
    document.querySelector("#authModal").classList.add("open");
    showLoginForm();
}

function closeAuthModal(){
    document.querySelector("#authModal").classList.remove("open");
    clearAuthForms();
}

function showLoginForm(){
    document.querySelector("#tabLogin").classList.add("active");
    document.querySelector("#tabRegister").classList.remove("active");
    document.querySelector("#loginForm").classList.remove("hidden");
    document.querySelector("#registerForm").classList.add("hidden");
    const hint = document.querySelector('#authHint');
    if(hint){ hint.textContent = ''; hint.style.color = 'var(--muted)'; hint.style.display = 'none'; }
    const loginUser = document.querySelector('#loginUser');
    const loginPass = document.querySelector('#loginPass');
    const loginLabel = document.querySelector('#loginPassLabel');
    if(loginUser) loginUser.placeholder = 'Digite sua identificação';
    if(loginPass){ loginPass.type = 'password'; loginPass.placeholder = 'Digite sua senha'; }
    if(loginLabel) loginLabel.textContent = 'Senha';
}

function showRegisterForm(){
    document.querySelector("#tabRegister").classList.add("active");
    document.querySelector("#tabLogin").classList.remove("active");
    document.querySelector("#registerForm").classList.remove("hidden");
    document.querySelector("#loginForm").classList.add("hidden");
    const hint = document.querySelector('#authHint');
    if(hint){ hint.textContent = ''; hint.style.color = 'var(--muted)'; hint.style.display = 'none'; }
}

function clearAuthForms(){
    document.querySelector("#loginUser").value = "";
    document.querySelector("#loginPass").value = "";
    document.querySelector("#regName").value = "";
    document.querySelector("#regEmail").value = "";
    document.querySelector("#regPhone").value = "";
    document.querySelector("#regPass").value = "";
    const loginPass = document.querySelector('#loginPass');
    const loginLabel = document.querySelector('#loginPassLabel');
    const hint = document.querySelector('#authHint');
    if(loginPass){ loginPass.type = 'password'; loginPass.placeholder = 'Digite sua senha'; }
    if(loginLabel) loginLabel.textContent = 'Senha';
    if(hint){ hint.textContent = ''; hint.style.color = 'var(--muted)'; hint.style.display = 'none'; }
}

function profileInitials(name){
    return String(name || 'Cliente').trim().split(/\s+/).filter(Boolean).slice(0,2).map(part => part[0]).join('').toUpperCase() || 'CL';
}

function activateProfileSection(targetId, button = null){
    const target = document.getElementById(targetId);
    const main = document.querySelector('.client-profile-main');
    if (!target || !main) return;
    main.scrollTo({ top: Math.max(0, target.offsetTop - 14), behavior: 'smooth' });
    document.querySelectorAll('.client-profile-nav [data-profile-target]').forEach(item => item.classList.toggle('is-active', item === button || item.dataset.profileTarget === targetId));
}

function openProfileModal(){
    if(!currentUser || currentUser.isAdmin){ 
        // Admin usa o Painel Admin
        openAdminModal('settings');
        return;
    }
    document.querySelector("#profileName").textContent = currentUser.name || 'Cliente';
    document.querySelector("#profileAvatar").textContent = profileInitials(currentUser.name);
    document.querySelector("#profileEmail").textContent = currentUser.email || 'E-mail não informado';
    document.querySelector("#profilePhone").textContent = currentUser.phone || 'Telefone não informado';
    renderProfileAddresses();
    renderProfileOrders();
    // Renderiza o painel de indicação sem alterar o conteúdo existente da conta.
    if (typeof renderReferralPanel === 'function') {
        renderReferralPanel();
    }
    const modal = document.querySelector("#profileModal");
    modal.classList.add("open");
    document.querySelectorAll('.client-profile-nav [data-profile-target]').forEach(item => item.classList.toggle('is-active', item.dataset.profileTarget === 'profileOverviewSection'));
    requestAnimationFrame(() => document.querySelector('.client-profile-main')?.scrollTo({top:0,behavior:'instant'}));
}

function closeProfileModal(){
    document.querySelector("#profileModal").classList.remove("open");
}

function renderProfileAddresses() {
  const list = document.querySelector("#savedUserAddressesList");
  if (!list) return;
  list.innerHTML = '';
  const records = confirmedSavedAddressRecords(currentUser);
  if (!records.length) {
    list.innerHTML = '<div class="small" style="color:var(--muted)">Nenhum endereço confirmado por localização.</div>';
    return;
  }
  const activeAddress = String(currentUser?.deliveryAddress || '').trim().toLowerCase();
  records.forEach((record, index) => {
    const div = document.createElement('div');
    div.classList.add('delivery-area-row', 'client-profile-address-row');
    const active = record.address.toLowerCase() === activeAddress && Number(currentUser?.deliveryLatitude) === record.latitude && Number(currentUser?.deliveryLongitude) === record.longitude;
    div.innerHTML = `
      <div style="flex:1;">📍 ${escapeOrderText(record.address)}${active ? '<small style="display:block;color:#9be6aa;margin-top:3px;">Endereço selecionado</small>' : ''}</div>
      <button type="button" class="pill" onclick="selectUserAddress(${index})">${active ? 'Selecionado' : 'Selecionar'}</button>
      <button type="button" class="pill" onclick="removeUserAddress(${index})">Remover</button>
    `;
    list.appendChild(div);
  });
}

function updateCurrentUserAddressRecord(record) {
  if (!currentUser || !record) return false;
  const normalizedRecords = confirmedSavedAddressRecords(currentUser);
  const baseAddress = String(record.baseAddress || '').trim();
  const houseNumber = baseAddress ? normalizeCheckoutHouseNumber(record.houseNumber) : '';
  const patch = { deliveryAddress:record.address, deliveryAddressBase:baseAddress, deliveryHouseNumber:houseNumber, deliveryLatitude:record.latitude, deliveryLongitude:record.longitude, deliveryAccuracy:record.accuracy ?? null, deliveryLocationUpdatedAt:record.updatedAt || new Date().toISOString(), savedAddressRecords:normalizedRecords, savedAddresses:normalizedRecords.map(item => item.address) };
  currentUser = { ...currentUser, ...patch };
  window.currentUser = currentUser;
  const userToUpdate = Array.isArray(users) ? users.find(user => String(user.id) === String(currentUser.id)) : null;
  if (userToUpdate) Object.assign(userToUpdate, patch);
  if (typeof saveUsers === 'function') saveUsers();
  if (typeof saveLocalSession === 'function') saveLocalSession(currentUser);
  return true;
}

function selectUserAddress(index) {
  const record = confirmedSavedAddressRecords(currentUser)[Number(index)];
  if (!record || !updateCurrentUserAddressRecord(record)) return;
  renderProfileAddresses();
  alert('Endereço confirmado selecionado.');
}

function removeUserAddress(index) {
  const records = confirmedSavedAddressRecords(currentUser);
  const removed = records.splice(Number(index), 1)[0];
  if (!removed || !currentUser) return;
  const remaining = records;
  const activeMatches = String(currentUser.deliveryAddress || '').toLowerCase() === removed.address.toLowerCase() && Number(currentUser.deliveryLatitude) === removed.latitude && Number(currentUser.deliveryLongitude) === removed.longitude;
  currentUser = { ...currentUser, savedAddressRecords:remaining, savedAddresses:remaining.map(record => record.address) };
  if (activeMatches) {
    const next = remaining[0];
    if (next) { currentUser.deliveryAddress = next.address; currentUser.deliveryAddressBase = next.baseAddress || ''; currentUser.deliveryHouseNumber = next.baseAddress ? normalizeCheckoutHouseNumber(next.houseNumber) : ''; currentUser.deliveryLatitude = next.latitude; currentUser.deliveryLongitude = next.longitude; currentUser.deliveryAccuracy = next.accuracy; currentUser.deliveryLocationUpdatedAt = next.updatedAt || ''; }
    else { currentUser.deliveryAddress = ''; currentUser.deliveryAddressBase = ''; currentUser.deliveryHouseNumber = ''; currentUser.deliveryLatitude = null; currentUser.deliveryLongitude = null; currentUser.deliveryAccuracy = null; currentUser.deliveryLocationUpdatedAt = ''; }
  }
  window.currentUser = currentUser;
  const userToUpdate = Array.isArray(users) ? users.find(user => String(user.id) === String(currentUser.id)) : null;
  if (userToUpdate) Object.assign(userToUpdate, { savedAddressRecords:currentUser.savedAddressRecords, savedAddresses:currentUser.savedAddresses, deliveryAddress:currentUser.deliveryAddress, deliveryAddressBase:currentUser.deliveryAddressBase, deliveryHouseNumber:currentUser.deliveryHouseNumber, deliveryLatitude:currentUser.deliveryLatitude, deliveryLongitude:currentUser.deliveryLongitude, deliveryAccuracy:currentUser.deliveryAccuracy, deliveryLocationUpdatedAt:currentUser.deliveryLocationUpdatedAt });
  if (typeof saveUsers === 'function') saveUsers();
  if (typeof saveLocalSession === 'function') saveLocalSession(currentUser);
  renderProfileAddresses();
  alert('Endereço removido.');
}

/**
 * Retorna o status do cliente baseado na quantidade de pedidos.
 * @param {number} orderCount - Número total de pedidos do cliente.
 * @returns {{text: string, color: string}}
 */
/**
 * Calcula as métricas de consumo e favoritos do cliente.
 * @param {Array} userOrders - Lista de pedidos do cliente.
 * @returns {Object} - Métricas calculadas.
 */
function calculateClientMetrics(userOrders) {
    const billableOrders = (userOrders || []).filter(order => order.decisionStatus !== 'rejected' && order.status !== 'cancelled');
    const metrics = {
        totalSpent: 0,
        totalOrders: billableOrders.length,
        averageTicket: 0,
        mostOrderedProduct: 'N/A',
        preferredPaymentMethod: 'N/A',
        favoriteProducts: [],
        averageDeliveryTime: null
    };

    if (billableOrders.length === 0) {
        return metrics;
    }

    let totalSum = 0;
    const productCounts = {};
    const paymentCounts = {};
    let totalDeliveryTime = 0;
    let deliveredOrdersCount = 0;

    billableOrders.forEach(order => {
        // 1. Total Gasto: pedidos recusados/cancelados ficam fora das métricas financeiras.
        totalSum += Number(order.total) || 0;

        // 2. Contagem de Produtos e Forma de Pagamento
        (order.items || []).forEach(item => {
            const itemName = item.name;
            productCounts[itemName] = (productCounts[itemName] || 0) + (item.qty || 1);
        });

        const paymentMethod = order.paymentMethod || 'Não Informado';
        paymentCounts[paymentMethod] = (paymentCounts[paymentMethod] || 0) + 1;
        
        // 3. Cálculo do Tempo Médio de Entrega (Apenas para pedidos 'delivered')
        if (order.status === 'delivered' && order.createdAt && order.deliveredAt) {
            const timeCreated = new Date(order.createdAt).getTime();
            const timeDelivered = new Date(order.deliveredAt).getTime();
            const deliveryDurationMinutes = (timeDelivered - timeCreated) / (1000 * 60); // Diferença em minutos
            
            if (deliveryDurationMinutes > 0) {
                totalDeliveryTime += deliveryDurationMinutes;
                deliveredOrdersCount++;
            }
        }
    });

    metrics.totalSpent = totalSum;
    
    // 4. Tempo Médio de Entrega
    metrics.averageDeliveryTime = deliveredOrdersCount > 0 
        ? Math.round(totalDeliveryTime / deliveredOrdersCount) 
        : null;
    
    // 3. Ticket Médio
    metrics.averageTicket = totalSum / billableOrders.length;

    // 4. Produto Mais Pedido
    let maxProductCount = 0;
    let mostOrderedProduct = 'N/A';
    for (const product in productCounts) {
        if (productCounts[product] > maxProductCount) {
            maxProductCount = productCounts[product];
            mostOrderedProduct = product;
        }
    }
    metrics.mostOrderedProduct = mostOrderedProduct;

    // 5. Forma de Pagamento Preferida
    let maxPaymentCount = 0;
    let preferredPaymentMethod = 'N/A';
    for (const method in paymentCounts) {
        if (paymentCounts[method] > maxPaymentCount) {
            maxPaymentCount = paymentCounts[method];
            preferredPaymentMethod = method;
        }
    }
    metrics.preferredPaymentMethod = preferredPaymentMethod;

    // 6. Produtos Favoritos (Top 5)
    metrics.favoriteProducts = Object.entries(productCounts)
        .sort(([, countA], [, countB]) => countB - countA)
        .slice(0, 5)
        .map(([name, count]) => ({ name, count }));

    return metrics;
}

function getClientStatus(orderCount) {
    if (orderCount === 0) {
        return { text: '⭐ Novo Cliente', color: '#007bff' }; // Azul
    } else if (orderCount >= 1 && orderCount <= 5) {
        return { text: '⭐⭐ Cliente Recorrente', color: '#ffc107' }; // Amarelo
    } else {
        return { text: '⭐⭐⭐ Cliente VIP', color: '#dc3545' }; // Vermelho (VIP)
    }
}

function renderProfileOrders() {
  bindOrderHistoryAccordion();
  const list = document.querySelector("#profileOrders");
  list.innerHTML = '';
  
  const userOrders = ((orders || [])).filter(o => o.userId === currentUser.id);
  
  // 1. Calcula as métricas e atualiza o Card de Status do Cliente
    const metrics = calculateClientMetrics(userOrders); // [Linha Existente]
    
    // =========================================================
    // [NOVO] CHAMADA DE INJEÇÃO PARA PAINEL DE FIDELIDADE
    // =========================================================
    renderClientLoyaltyPanel(metrics); 
    // =========================================================
    
    // =========================================================
    // [NOVO] CHAMADA DE INJEÇÃO PARA CUPOM INTELIGENTE
    // É essencial garantir que 'currentUser' e 'userOrders' estejam disponíveis.
    // =========================================================
    const smartCoupon = generateSmartCoupons(currentUser, userOrders);
    renderSmartCouponOffer(smartCoupon);
    // =========================================================
    
    const status = getClientStatus(metrics.totalOrders);
  const statusElement = document.querySelector("#clientStatusText");
  if (statusElement) {
      statusElement.textContent = status.text;
      statusElement.style.color = status.color;
  }
  
  // 2. Preenche o Painel Meu Consumo
  document.querySelector("#totalSpent").textContent = formatBRL(metrics.totalSpent);
  document.querySelector("#averageTicket").textContent = formatBRL(metrics.averageTicket);
  document.querySelector("#totalOrders").textContent = metrics.totalOrders;
  document.querySelector("#mostOrderedProduct").textContent = metrics.mostOrderedProduct;
  document.querySelector("#preferredPaymentMethod").textContent = metrics.preferredPaymentMethod;
  
  // 3. Preenche o Badge de Tempo Médio de Entrega
  const deliveryTimeCard = document.querySelector("#averageDeliveryTimeCard");
  const deliveryTimeText = document.querySelector("#averageDeliveryTimeText");
  const averageDeliveryMinutes = Number(metrics.averageDeliveryTime);
  if (Number.isFinite(averageDeliveryMinutes) && averageDeliveryMinutes > 0) {
      deliveryTimeText.textContent = `${Math.round(averageDeliveryMinutes)} min`;
      deliveryTimeCard.style.display = 'block';
  } else {
      deliveryTimeText.textContent = '-- min';
      deliveryTimeCard.style.display = 'none';
  }
  
  // 4. Preenche Meus Favoritos
  const favoritesList = document.querySelector("#favoriteProductsList");
  if (metrics.favoriteProducts.length > 0) {
      favoritesList.innerHTML = metrics.favoriteProducts.map(fav => `
          <div style="display:flex; justify-content:space-between; padding: 6px 0; border-bottom: 1px dashed #eee;">
              <span style="font-weight: 600;">${fav.name}</span>
              <span class="pill" style="background: var(--primary); color: white; padding: 2px 8px;">${fav.count} pedidos</span>
          </div>
      `).join('');
  } else {
      favoritesList.innerHTML = '<div class="small" style="color:var(--muted)">Nenhum favorito ainda. Faça mais pedidos!</div>';
  }
  
  // 5. Preenche Cupons Disponíveis
  const couponsList = document.querySelector("#availableCouponsList");
  const allCoupons = DATA.restaurant.coupons || [];
  const validCoupons = allCoupons.filter(coupon => {
      // Verifica se o cupom está ativo
      if (!coupon.active) return false;
      
      // Verifica a data de expiração
      const today = new Date().toISOString().split('T')[0];
      if (coupon.expiresAt < today) return false;
      
      // Verifica o limite de uso
      if (coupon.usedCount >= coupon.maxUses) return false;
      
      return true;
  });
  
  if (validCoupons.length > 0) {
      couponsList.innerHTML = validCoupons.map(coupon => {
          const typeLabel = coupon.type === 'percent' ? '%' : 'R$';
          return `
              <div style="
                  border: 1px solid #ffc107; 
                  border-radius: 8px; 
                  padding: 10px; 
                  margin-bottom: 8px; 
                  background: #fffbe6;
                  display: flex;
                  justify-content: space-between;
                  align-items: center;
              ">
                  <div>
                      <strong style="color: #ffc107; font-size: 16px;">${coupon.code}</strong>
                      <div class="small" style="color:var(--muted); margin-top: 4px;">
                          Desconto de ${coupon.value}${typeLabel} | Mínimo: ${formatBRL(coupon.minSubtotal)}
                      </div>
                  </div>
                  <span class="pill" style="background: #ffc107; color: #333; font-weight: 700;">
                      Válido
                  </span>
              </div>
          `;
      }).join('');
  } else {
      couponsList.innerHTML = '<div class="small" style="color:var(--muted)">Nenhum cupom disponível no momento.</div>';
  }

  if (userOrders.length === 0) {
    list.innerHTML = '<div class="small" style="color:var(--muted)">Nenhum pedido realizado.</div>';
    return;
  }
  
  ((userOrders || [])).forEach(order => {
    const statusInfo = customerOrderStatusInfo(order);
    const decisionMessage = order.decisionStatus === 'rejected'
      ? `<div class="order-customer-alert" style="background:rgba(150,84,84,.10);border:1px solid rgba(190,116,116,.22);color:#a85f5f;"><strong>Pedido recusado pela loja.</strong> ${escapeOrderText(order.rejectionReason || 'A loja não poderá preparar este pedido neste momento.')}</div>`
      : order.decisionStatus === 'accepted'
        ? '<div class="order-customer-alert" style="background:rgba(91,147,119,.10);border:1px solid rgba(91,147,119,.24);color:#4f8667;"><strong>Pedido aceito.</strong> A loja já iniciou a preparação.</div>'
        : '';
    const motoboyMessage = customerMotoboyMessage(order);
    const phoneDigits = String(order.userPhone || currentUser?.phone || '').replace(/\D/g, '');
    const deliveryCode = (phoneDigits.slice(-4) || String(order.id || '').replace(/\D/g, '').slice(-4)).padStart(4, '0');
    const isDeliveryActive = Boolean(order.motoboyId) && !['delivered', 'cancelled', 'canceled'].includes(String(order.status || '').toLowerCase());
    const deliveryCodeMessage = isDeliveryActive
      ? `<div class="order-customer-alert" style="background:#f1edff;border:1px solid rgba(93,65,160,.22);color:#4a3578;"><strong>Código de entrega: <span style="letter-spacing:.12em;font-size:16px;">${deliveryCode}</span></strong><br><span style="font-size:12px;">Informe estes quatro dígitos ao entregador somente quando receber seu pedido.</span></div>`
      : '';
    const feedbackItems = JSON.stringify(order.items || []).replace(/"/g, '&quot;');
    const liveTrackingAction = isDeliveryActive && !isInternalOrder(order) && ['out_for_delivery','delivering','cancellation_requested'].includes(String(order.status || '').toLowerCase()) ? `<button type="button" onclick="showCustomerOrderTracker('${escapeOrderText(order.id)}')" style="background-color:#e66f32;color:white;border:none;padding:5px 10px;border-radius:5px;cursor:pointer;font-size:12px;">Acompanhar entrega ao vivo</button>` : '';
    const actionsHtml = `<button type="button" onclick="showOrderTimeline('${escapeOrderText(order.id)}')" style="background-color:var(--primary);color:white;border:none;padding:5px 10px;border-radius:5px;cursor:pointer;font-size:12px;">Ver histórico de etapas</button>${liveTrackingAction}${order.status === 'delivered' && !order.feedbackGiven ? `<button type="button" onclick="openFeedbackModal('${escapeOrderText(order.id)}', ${feedbackItems})" style="background-color:#28a745;color:white;border:none;padding:5px 10px;border-radius:5px;cursor:pointer;font-size:12px;">Avaliar pedido</button>` : ''}${order.feedbackGiven ? '<span style="color:#28a745;font-size:11px;align-self:center;">Pedido avaliado</span>' : ''}`;
    const div = document.createElement('div');
    div.innerHTML = renderExpandableOrderCard(order, {
      context: 'customer',
      extraDetails: `${decisionMessage}${motoboyMessage}${deliveryCodeMessage}`,
      actionsHtml
    });
    list.appendChild(div.firstElementChild);
  });
}

function getItem(id){
    const targetId = String(id ?? '');
    return (DATA?.items || []).find(item => String(item?.id ?? '') === targetId);
}

// === PROMOÇÕES POR PRODUTO ===
// A promoção trabalha com preço final e duração em dias. Itens antigos sem
// este campo continuam usando normalmente o preço original.
function getItemPromotion(item) {
    const promotion = item?.promotion;
    if (!promotion || promotion.enabled === false) return null;

    const originalPrice = Number(item?.price) || 0;
    const promotionalPrice = Number(promotion.price);
    const expiresAt = promotion.expiresAt ? new Date(promotion.expiresAt).getTime() : 0;

    if (!Number.isFinite(promotionalPrice) || promotionalPrice <= 0 || promotionalPrice >= originalPrice) return null;
    if (expiresAt && expiresAt <= Date.now()) return null;

    return {
        ...promotion,
        price: promotionalPrice,
        expiresAt,
        discountPercent: originalPrice > 0 ? Math.round((1 - promotionalPrice / originalPrice) * 100) : 0
    };
}

function getItemSalePrice(item) {
    return getItemPromotion(item)?.price ?? (Number(item?.price) || 0);
}

function formatPromotionExpiry(expiresAt) {
    if (!expiresAt) return '';
    return new Date(expiresAt).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

window.getItemPromotion = getItemPromotion;
window.getItemSalePrice = getItemSalePrice;

function getCategory(id){
    return DATA.categories.find(c => c.id === id);
}

let categoryEditorState = null;

function getCategoryImage(category) {
    return String(category?.image || category?.imageUrl || category?.img || '').trim();
}

function getCategoryInitial(category) {
    return String(category?.title || category?.name || 'C').trim().charAt(0).toUpperCase() || 'C';
}

function isUsableCategoryImage(value) {
    const image = String(value || '').trim();
    if (!image) return false;
    const placeholder = typeof blankSVG === 'function' ? String(blankSVG()).trim() : '';
    return !placeholder || image !== placeholder;
}

function getCategoryVisualImage(category) {
    const configuredImage = getCategoryImage(category);
    if (isUsableCategoryImage(configuredImage)) return configuredImage;
    const representativeItem = (DATA?.items || []).find(item => String(item?.category || '') === String(category?.id || '') && isUsableCategoryImage(item?.img));
    return isUsableCategoryImage(representativeItem?.img) ? String(representativeItem.img).trim() : '';
}

function slugifyCategoryName(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || `categoria_${Date.now()}`;
}

function compressCategoryImage(file) {
    if (!file) return Promise.resolve('');
    const accepted = ['image/jpeg', 'image/png', 'image/webp'];
    if (!accepted.includes(file.type)) return Promise.reject(new Error('Escolha uma imagem JPG, PNG ou WEBP.'));
    if (file.size > 5 * 1024 * 1024) return Promise.reject(new Error('A imagem deve ter no máximo 5 MB.'));
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Não foi possível ler a imagem.'));
        reader.onload = () => {
            const image = new Image();
            image.onerror = () => reject(new Error('A imagem não pôde ser carregada.'));
            image.onload = () => {
                const maxSize = 520;
                const ratio = Math.min(1, maxSize / Math.max(image.width || maxSize, image.height || maxSize));
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round((image.width || maxSize) * ratio));
                canvas.height = Math.max(1, Math.round((image.height || maxSize) * ratio));
                const context = canvas.getContext('2d');
                if (!context) return reject(new Error('Seu navegador não conseguiu preparar a imagem.'));
                context.drawImage(image, 0, 0, canvas.width, canvas.height);
                resolve(canvas.toDataURL('image/jpeg', 0.84));
            };
            image.src = reader.result;
        };
        reader.readAsDataURL(file);
    });
}

function setCategoryEditorPreview(imageValue, titleValue) {
    const preview = document.getElementById('categoryEditorImagePreview');
    if (!preview) return;
    preview.innerHTML = '';
    if (imageValue) {
        const image = document.createElement('img');
        image.src = imageValue;
        image.alt = `Prévia da categoria ${titleValue || ''}`.trim();
        preview.appendChild(image);
    } else {
        preview.textContent = getCategoryInitial({ title: titleValue });
    }
}

function ensureCategoryEditorBindings() {
    const modal = document.getElementById('categoryEditorModal');
    if (!modal || modal.dataset.bound === 'true') return;
    modal.dataset.bound = 'true';
    document.getElementById('categoryEditorClose')?.addEventListener('click', closeCategoryEditor);
    document.getElementById('categoryEditorCancel')?.addEventListener('click', closeCategoryEditor);
    modal.addEventListener('click', event => { if (event.target === modal) closeCategoryEditor(); });
    document.getElementById('categoryEditorName')?.addEventListener('input', event => {
        if (!categoryEditorState) return;
        setCategoryEditorPreview(categoryEditorState.image, event.target.value);
    });
    document.getElementById('categoryEditorImageRemove')?.addEventListener('click', () => {
        if (!categoryEditorState) return;
        categoryEditorState.image = '';
        const input = document.getElementById('categoryEditorImage');
        if (input) input.value = '';
        setCategoryEditorPreview('', document.getElementById('categoryEditorName')?.value || '');
    });
    document.getElementById('categoryEditorImage')?.addEventListener('change', async event => {
        const file = event.target.files?.[0];
        if (!file || !categoryEditorState) return;
        const feedback = document.getElementById('categoryEditorFeedback');
        if (feedback) feedback.textContent = 'Preparando imagem…';
        try {
            categoryEditorState.image = await compressCategoryImage(file);
            setCategoryEditorPreview(categoryEditorState.image, document.getElementById('categoryEditorName')?.value || '');
            if (feedback) feedback.textContent = 'Imagem pronta para salvar.';
        } catch (error) {
            event.target.value = '';
            if (feedback) feedback.textContent = error.message || 'Não foi possível usar esta imagem.';
        }
    });
    document.getElementById('categoryEditorForm')?.addEventListener('submit', saveCategoryEditor);
}

function openCategoryEditor(id = null) {
    ensureCategoryEditorBindings();
    const category = id ? DATA.categories.find(item => item.id === id) : null;
    categoryEditorState = { id: category?.id || null, image: getCategoryImage(category) };
    const nameInput = document.getElementById('categoryEditorName');
    const title = document.getElementById('categoryEditorTitleLabel');
    const feedback = document.getElementById('categoryEditorFeedback');
    const imageInput = document.getElementById('categoryEditorImage');
    if (title) title.textContent = category ? 'Editar categoria' : 'Nova categoria';
    if (nameInput) nameInput.value = category?.title || '';
    if (feedback) feedback.textContent = '';
    if (imageInput) imageInput.value = '';
    setCategoryEditorPreview(categoryEditorState.image, category?.title || '');
    document.getElementById('categoryEditorModal')?.classList.add('open');
    window.setTimeout(() => nameInput?.focus(), 40);
}

function closeCategoryEditor() {
    document.getElementById('categoryEditorModal')?.classList.remove('open');
    document.getElementById('categoryEditorForm')?.reset();
    categoryEditorState = null;
}

async function saveCategoryEditor(event) {
    event?.preventDefault();
    const nameInput = document.getElementById('categoryEditorName');
    const feedback = document.getElementById('categoryEditorFeedback');
    const title = String(nameInput?.value || '').trim();
    if (!title) {
        if (feedback) feedback.textContent = 'Informe o nome da categoria.';
        nameInput?.focus();
        return;
    }
    const image = categoryEditorState?.image || '';
    if (categoryEditorState?.id) {
        const category = DATA.categories.find(item => item.id === categoryEditorState.id);
        if (!category) return;
        category.title = title;
        category.image = image;
        if ('imageUrl' in category) category.imageUrl = image;
        if ('img' in category) category.img = image;
    } else {
        let id = slugifyCategoryName(title);
        let suffix = 2;
        while (DATA.categories.some(item => item.id === id)) id = `${slugifyCategoryName(title)}_${suffix++}`;
        DATA.categories.push({ id, title, image });
        activeCat = id;
    }
    const saved = await saveMenuData();
    if (!saved) return;
    closeCategoryEditor();
    renderCategories();
    renderItems();
}

function editCategory(id) {
    openCategoryEditor(id);
}

async function removeCategory(id) {
    if (confirm("Ao remover a categoria, todos os itens associados a ela serão perdidos. Tem certeza?")) {
        DATA.categories = ((DATA.categories || [])).filter(c => c.id !== id);
        DATA.items = ((DATA.items || [])).filter(i => i.category !== id);
        activeCat = DATA.categories.length > 0 ? DATA.categories[0].id : null;
        await saveMenuData();
        renderCategories();
        renderItems();
    }
}

function renderCategories(){
    const catsEl = document.querySelector("#cats");
    if (!catsEl) return;
    catsEl.innerHTML = '';
    catsEl.classList.toggle('menu-category-visual-nav', !isAdmin);
    catsEl.classList.toggle('menu-category-admin-nav', isAdmin);

    ((DATA.categories || [])).forEach(cat => {
        const btn = document.createElement('button');
        btn.dataset.id = cat.id;
        if(cat.id === activeCat) btn.classList.add('active');
        btn.addEventListener("click", () => { activeCat = cat.id; renderCategories(); renderItems(); });

        if (isAdmin) {
          btn.textContent = cat.title;
          const container = document.createElement("div");
          container.style.display = 'flex'; container.style.alignItems = 'center'; container.style.gap = '4px';
          btn.style.margin = '0';
          container.appendChild(btn);

          const editBtn = document.createElement("button");
          editBtn.textContent = '✏️'; editBtn.classList.add('pill');
          editBtn.style.cssText = 'padding: 6px 8px; font-size: 14px; margin: 0;';
          editBtn.addEventListener('click', (e) => { e.stopPropagation(); editCategory(cat.id); });
          container.appendChild(editBtn);

          const removeBtn = document.createElement("button");
          removeBtn.textContent = '❌'; removeBtn.classList.add('pill');
          removeBtn.style.cssText = 'padding: 6px 8px; font-size: 14px; margin: 0;';
          removeBtn.addEventListener('click', (e) => { e.stopPropagation(); removeCategory(cat.id); });
          container.appendChild(removeBtn);
          catsEl.appendChild(container);
        } else {
          btn.className = 'menu-category-card';
          if (cat.id === activeCat) btn.classList.add('active');
          const imageWrap = document.createElement('span');
          imageWrap.className = 'menu-category-image';
          const imageSource = getCategoryVisualImage(cat);
          if (imageSource) {
              const image = document.createElement('img');
              image.src = imageSource;
              image.alt = cat.title || 'Categoria';
              image.loading = 'lazy';
              imageWrap.appendChild(image);
          } else {
              const fallback = document.createElement('span');
              fallback.className = 'menu-category-image-fallback';
              fallback.textContent = getCategoryInitial(cat);
              imageWrap.appendChild(fallback);
          }
          const name = document.createElement('span');
          name.className = 'menu-category-name';
          name.textContent = cat.title || 'Categoria';
          btn.append(imageWrap, name);
          catsEl.appendChild(btn);
        }
    });

    if (isAdmin) {
        const btnAdd = document.createElement('button');
        btnAdd.textContent = '+ Adicionar Categoria';
        btnAdd.style.cssText = 'background:#e6ffe6; color:#28a745; font-weight:700; border: 1px dashed #28a745; margin-top: 10px;';
        btnAdd.addEventListener('click', () => openCategoryEditor());
        catsEl.appendChild(btnAdd);
    }
}


let promotionCardResizeObserver = null;

function renderItems(){
    const itemsEl = document.querySelector("#items");
    if (!itemsEl) return;
    if (!DATA || !Array.isArray(DATA.items)) {
      renderMenuLoadState();
      return;
    }
    itemsEl.innerHTML = '';
    renderMarketingFlyerCarousel(itemsEl);
    
      const categories = Array.isArray(DATA.categories) ? DATA.categories : [];
      const activeCategoryExists = categories.some(category => category.id === activeCat);
      if (!activeCategoryExists && categories.length > 0 && !['todas', 'todos', 'all'].includes(String(activeCat || '').trim().toLowerCase())) {
        activeCat = categories[0].id;
      }
      const categoryKey = String(activeCat || '').trim().toLowerCase();
      const isAllCategory = ['todas', 'todos', 'all'].includes(categoryKey);
      const allItems = isAllCategory
        ? (DATA.items || [])
        : ((DATA.items || [])).filter(i => i.category === activeCat);
    const items = isAdmin ? allItems : allItems.filter(i => !i.isPaused);
    
    // === ADMIN: layout antigo ===
    if (isAdmin) {
      const btnNew = document.createElement('button');
      btnNew.classList.add('btn');
      btnNew.style.cssText = 'background:#28a745; margin-bottom: 12px;';
      btnNew.textContent = '+ Adicionar Novo Item';
      btnNew.addEventListener('click', () => openItemDetailsModal());
      itemsEl.appendChild(btnNew);

      if(items.length === 0){
          itemsEl.innerHTML += '<div class="small" style="color:var(--muted); text-align:center;">Nenhum item nesta categoria.</div>';
          return;
      }

      ((items || [])).forEach(item => {
          const addonGroups = Array.isArray(item.addonGroups) ? item.addonGroups : [];
          const itemEl = document.createElement('div');
          itemEl.classList.add('item');
          const promotion = getItemPromotion(item);
          const priceMarkup = promotion
            ? `<span class="promo-price-wrap"><strong class="promo-current-price">${formatBRL(promotion.price)}</strong><del class="promo-original-price">${formatBRL(item.price)}</del></span>`
            : `<span style="color:var(--primary); font-weight:800">${formatBRL(item.price)}</span>`;
          const promotionMarkup = promotion
            ? `<span class="product-promo-badge">-${promotion.discountPercent}% OFF · até ${formatPromotionExpiry(promotion.expiresAt)}</span>`
            : '';
          itemEl.innerHTML = `
              <img src="${item.img || blankSVG()}" alt="${item.name}">
              <div class="info" style="flex:1;">
                  <h3>
                      <span>${item.name}</span>
                      ${priceMarkup}
                  </h3>
                  <p>${item.desc}</p>
                  ${promotionMarkup}
                  <div class="actions">
                      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
                          <button class="pill" data-id="${item.id}" data-action="manage-addons">Adicionais</button>
                          <button class="pill" data-id="${item.id}" data-action="edit-image">Imagem</button>
                          <button class="pill" data-id="${item.id}" data-action="edit-item">Editar</button>
                        <button class=\"pill\" data-id=\"${item.id}\" data-action=\"delete-item\" style=\"background:#dc3545; color:white;\">Deletar</button>\n<button class=\"pill\" data-id=\"${item.id}\" data-action=\"toggle-pause\" style=\"background:${item.isPaused ? '#28a745' : '#ffc107'}; color:white;\">${item.isPaused ? 'Reativar' : 'Pausar'}</button>
                      <button class=\"pill promotion-admin-button\" data-id=\"${item.id}\" data-action=\"promotion\">Promoção</button>
                      <button class=\"btn\" data-id=\"${item.id}\" data-action=\"add-to-cart\">${addonGroups.length > 0 ? 'Ver Opções' : 'Adicionar'}</button>
                  </div>
              </div>
          `;
          itemsEl.appendChild(itemEl);
      });

      itemsEl.querySelectorAll('[data-action]').forEach(btn => {
          btn.addEventListener('click', (e) => handleItemAction(e.target.dataset.action, e.target.dataset.id));
      });
      return;
    }

    // === CLIENTE: layout tipo iFood ===
    const renderCustomerCard = (item) => {
        const promotion = getItemPromotion(item);
        const card = document.createElement('div');
        card.classList.add('menu-card');
        if (promotion) card.classList.add('menu-card-promotion');
        card.dataset.itemId = item.id;
        card.innerHTML = `
            <img src="${item.img || blankSVG()}" alt="${item.name}" class="menu-card-img">
            <div class="menu-card-body">
                <h3 class="menu-card-title">${item.name}</h3>
                ${promotion ? `<span class="product-promo-badge">-${promotion.discountPercent}% OFF</span>` : ''}
                <p class="menu-card-price">${promotion ? `<span class="promo-current-price">${formatBRL(promotion.price)}</span> <del class="promo-original-price">${formatBRL(item.price)}</del>` : formatBRL(item.price)}</p>
                <button class="btn menu-card-btn" data-id="${item.id}" data-action="add-to-cart">Comprar</button>
            </div>
        `;
        return card;
    };

    const promotionalItems = (DATA.items || []).filter(item => !item.isPaused && getItemPromotion(item));
    const regularItems = items.filter(item => !getItemPromotion(item));

    if (promotionalItems.length) {
        const promotionsSection = document.createElement('section');
        const promotionsUseCarousel = promotionalItems.length > 3;
        promotionsSection.className = `menu-promotions-section${promotionsUseCarousel ? ' has-promotion-carousel' : ' is-promotion-row'}`;
        promotionsSection.setAttribute('aria-label', 'Ofertas em destaque');
        promotionsSection.innerHTML = `
          <div class="menu-promotions-heading">
            <h3>Promoções em destaque</h3>
          </div>
          <div class="menu-promotions-carousel${promotionsUseCarousel ? ' is-carousel' : ' is-static'}" data-promo-carousel="${promotionsUseCarousel ? 'true' : 'false'}">
            ${promotionsUseCarousel ? '<button type="button" class="menu-promotions-nav" data-promo-nav="-1" aria-label="Promoção anterior">‹</button>' : ''}
            <div class="menu-promotions-grid" tabindex="0" aria-label="${promotionsUseCarousel ? 'Carrossel de promoções' : 'Ofertas em destaque'}"></div>
            ${promotionsUseCarousel ? '<button type="button" class="menu-promotions-nav" data-promo-nav="1" aria-label="Próxima promoção">›</button>' : ''}
          </div>`;
        const promoGrid = promotionsSection.querySelector('.menu-promotions-grid');
        const realPromoCards = promotionalItems.map(item => renderCustomerCard(item));
        realPromoCards.forEach(card => promoGrid.appendChild(card));
        if (promotionsUseCarousel) {
            const firstCloneBlock = realPromoCards.map(card => card.cloneNode(true));
            const secondCloneBlock = realPromoCards.map(card => card.cloneNode(true));
            firstCloneBlock.forEach(card => { card.dataset.promoClone = 'true'; promoGrid.appendChild(card); });
            secondCloneBlock.forEach(card => { card.dataset.promoClone = 'true'; promoGrid.appendChild(card); });
        }
        promoGrid.dataset.promoCount = String(promotionalItems.length);
        promoGrid.dataset.promoBlockSize = String(promotionalItems.length);
        promoGrid.dataset.promoMode = promotionsUseCarousel ? 'carousel' : 'static';
        itemsEl.appendChild(promotionsSection);
    }

    if (regularItems.length) {
        const grid = document.createElement('div');
        grid.classList.add('menu-grid');
        regularItems.forEach(item => grid.appendChild(renderCustomerCard(item)));
        itemsEl.appendChild(grid);
    } else if (!promotionalItems.length && !marketingData().flyers.length) {
        itemsEl.innerHTML = '<div class="small" style="color:var(--muted); text-align:center;">Nenhum item nesta categoria.</div>';
    }

        itemsEl.querySelectorAll('[data-action="add-to-cart"]').forEach(btn => {
        btn.addEventListener('click', (e) => handleItemAction('add-to-cart', e.currentTarget.dataset.id));
    });

    if (promotionCardResizeObserver) {
        promotionCardResizeObserver.disconnect();
        promotionCardResizeObserver = null;
    }

    const promotionsGrid = itemsEl.querySelector('.menu-promotions-grid');
    const regularGrid = itemsEl.querySelector(':scope > .menu-grid');
    const regularReferenceCard = regularGrid?.querySelector('.menu-card');
    const syncPromotionCardDimensions = () => {
        if (!promotionsGrid?.isConnected) return;
        if (regularReferenceCard?.isConnected) {
            const referenceRect = regularReferenceCard.getBoundingClientRect();
            const firstGridTrack = getComputedStyle(regularGrid).gridTemplateColumns.split(/\s+/)[0];
            const measuredWidth = /^\d+(?:\.\d+)?px$/.test(firstGridTrack) ? firstGridTrack : `${referenceRect.width}px`;
            if (referenceRect.width > 0) promotionsGrid.style.setProperty('--promo-card-width', measuredWidth);
            if (referenceRect.height > 0) promotionsGrid.style.setProperty('--promo-card-height', `${referenceRect.height}px`);
            const imageRect = regularReferenceCard.querySelector('.menu-card-img')?.getBoundingClientRect();
            if (imageRect?.height > 0) promotionsGrid.style.setProperty('--promo-image-height', `${imageRect.height}px`);
        } else {
            promotionsGrid.style.removeProperty('--promo-card-width');
            promotionsGrid.style.removeProperty('--promo-card-height');
            promotionsGrid.style.removeProperty('--promo-image-height');
        }
    };
    syncPromotionCardDimensions();
    window.requestAnimationFrame(syncPromotionCardDimensions);
    window.setTimeout(syncPromotionCardDimensions, 100);
    if (promotionsGrid && regularGrid && window.ResizeObserver) {
        promotionCardResizeObserver = new ResizeObserver(syncPromotionCardDimensions);
        promotionCardResizeObserver.observe(regularGrid);
        if (regularReferenceCard) promotionCardResizeObserver.observe(regularReferenceCard);
    }

    if (promotionsGrid) {
        const carousel = promotionsGrid.closest('[data-promo-carousel="true"]');
        const promoCount = Number(promotionsGrid.dataset.promoCount) || 0;
        const isCircularCarousel = promotionsGrid.dataset.promoMode === 'carousel' && promoCount > 3 && Boolean(carousel);
        if (isCircularCarousel) {
            let settleTimer = 0;
            let motionFrame = 0;
            let userInteracted = false;
            let pointerActive = false;
            let programmaticUntil = 0;

            const getCards = () => [...promotionsGrid.querySelectorAll('.menu-card')];
            const getBlockSize = () => Number(promotionsGrid.dataset.promoBlockSize) || promoCount;
            const getStep = () => {
                const first = getCards()[0]?.getBoundingClientRect();
                const styles = getComputedStyle(promotionsGrid);
                const gap = parseFloat(styles.columnGap || styles.gap || '0') || 0;
                return first ? Math.max(1, first.width + gap) : 220;
            };
            const getBlockWidth = () => getBlockSize() * getStep();
            const getMaxScroll = () => Math.max(0, promotionsGrid.scrollWidth - promotionsGrid.clientWidth);
            const getMiddleRange = () => {
                const blockWidth = getBlockWidth();
                const maxScroll = getMaxScroll();
                return { blockWidth, min: blockWidth, max: Math.min(maxScroll, blockWidth * 2) };
            };
            const cancelMotion = () => {
                if (motionFrame) window.cancelAnimationFrame(motionFrame);
                motionFrame = 0;
            };
            const setScrollInstant = (left) => {
                promotionsGrid.scrollLeft = Math.max(0, Math.min(getMaxScroll(), left));
            };
            const normalizeMiddlePosition = () => {
                const {blockWidth, min, max} = getMiddleRange();
                if (blockWidth <= 0) return;
                let current = promotionsGrid.scrollLeft;
                const tolerance = Math.max(1, getStep() * 0.04);
                while (current < min - tolerance) current += blockWidth;
                while (current >= max - tolerance) current -= blockWidth;
                if (Math.abs(current - promotionsGrid.scrollLeft) > 0.5) setScrollInstant(current);
            };
            const animateTo = target => {
                cancelMotion();
                const start = promotionsGrid.scrollLeft;
                const distance = target - start;
                if (Math.abs(distance) < 0.5) {
                    setScrollInstant(target);
                    return;
                }
                const startedAt = performance.now();
                const duration = Math.min(360, Math.max(220, Math.abs(distance) * 1.25));
                const tick = now => {
                    const progress = Math.min(1, (now - startedAt) / duration);
                    const eased = progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;
                    setScrollInstant(start + distance * eased);
                    if (progress < 1) motionFrame = window.requestAnimationFrame(tick);
                    else { motionFrame = 0; normalizeMiddlePosition(); }
                };
                motionFrame = window.requestAnimationFrame(tick);
            };
            const scheduleBoundaryCheck = () => {
                window.clearTimeout(settleTimer);
                settleTimer = window.setTimeout(() => {
                    if (!userInteracted || pointerActive || motionFrame || performance.now() < programmaticUntil) return;
                    normalizeMiddlePosition();
                }, 160);
            };
            const movePromoCarousel = (direction) => {
                const step = getStep();
                const {blockWidth, min, max} = getMiddleRange();
                if (!direction || step <= 1 || max <= min) return;
                cancelMotion();
                userInteracted = true;
                pointerActive = false;
                programmaticUntil = performance.now() + 720;
                let current = promotionsGrid.scrollLeft;
                const tolerance = Math.max(1, step * 0.04);
                while (current < min - tolerance) current += blockWidth;
                while (current >= max - tolerance) current -= blockWidth;
                const target = current + Number(direction) * step;
                animateTo(target);
            };

            window.requestAnimationFrame(() => setScrollInstant(getBlockWidth()));
            promotionsGrid.addEventListener('pointerdown', () => {
                cancelMotion();
                userInteracted = true;
                pointerActive = true;
                programmaticUntil = 0;
            }, { passive: true });
            ['pointerup', 'pointercancel'].forEach(type => {
                promotionsGrid.addEventListener(type, () => {
                    pointerActive = false;
                    scheduleBoundaryCheck();
                }, { passive: true });
            });
            promotionsGrid.addEventListener('wheel', () => {
                cancelMotion();
                userInteracted = true;
                programmaticUntil = 0;
                scheduleBoundaryCheck();
            }, { passive: true });
            promotionsGrid.addEventListener('scroll', scheduleBoundaryCheck, { passive: true });
            promotionsGrid.addEventListener('scrollend', scheduleBoundaryCheck, { passive: true });
            promotionsGrid.addEventListener('keydown', event => {
                if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                    event.preventDefault();
                    movePromoCarousel(event.key === 'ArrowRight' ? 1 : -1);
                }
            });
            carousel.querySelectorAll('[data-promo-nav]').forEach(button => {
                button.addEventListener('click', () => movePromoCarousel(Number(button.dataset.promoNav) || 1));
            });
        }
    }
}
function handleItemAction(action, itemId){
    if (action === 'add-to-cart' && !isAdmin && !isPdvMode && !isStoreCurrentlyOpen(DATA?.restaurant?.status)) { showStoreClosedModal(); return; }
    const item = getItem(itemId);
    if (!item) return;
    const purchaseItem = { ...item, addonGroups: Array.isArray(item.addonGroups) ? item.addonGroups : [] };
    
    switch(action){
        case 'add-to-cart':
            if (purchaseItem.addonGroups.length > 0) {
                openModal(purchaseItem);
            } else {
                addItemToCart(purchaseItem, 1, []);
            }
            break;
        case 'edit-item':
            openItemDetailsModal(item);
            break;
        case 'edit-image':
            openImageEditModal(item);
            break;
        case 'promotion':
            openPromotionModal(item);
            break;
        case 'manage-addons':
            openAddonManagementModal(item);
            break;
        case 'toggle-pause':
                const itemToToggle = getItem(itemId);
                if (itemToToggle) {
                    itemToToggle.isPaused = !itemToToggle.isPaused;
                    saveMenuData();
                    renderItems();
                }
                break;
            case 'delete-item':
            if(confirm(`Tem certeza que deseja deletar o item "${item.name}"?`)){
                DATA.items = ((DATA.items || [])).filter(i => i.id !== itemId);
                saveMenuData();
                renderItems();
            }
            break;
    }
}


function addItemToCart(item, qty, addons){
    const addonGroups = Array.isArray(item?.addonGroups) ? item.addonGroups : [];
    const salePrice = getItemSalePrice(item);
    // Se estiver no modo PDV, adiciona ao carrinho PDV
    if(isPdvMode && pdvCartState && pdvCartState.tableId){
        const cartItem = {
            itemId: item.id,
            name: item.name,
            price: salePrice,
            qty: qty,
            addons: addons,
            totalPrice: 0
        };
        let totalAddons = 0;
        ((addons || [])).forEach(group => { ((group.selected || [])).forEach(addon => { const originalGroup = addonGroups.find(g => g.id === group.groupId); const originalAddon = originalGroup ? originalGroup.addons.find(a => a.id === addon.addonId) : null; totalAddons += (originalAddon ? originalAddon.price : 0) * addon.qty; }); });
        cartItem.totalPrice = (salePrice + totalAddons) * qty;
        pdvCartState.items.push(cartItem);
        window.syncProfessionalPdvDraftFromState?.();
        renderPDVCart();
        closeModal();
        return;
    }

    const cartItem = {
        itemId: item.id,
        name: item.name,
        price: salePrice,
        qty: qty,
        addons: addons,
        totalPrice: 0 // Será calculado abaixo
    };
    
    let totalAddons = 0;
    
    ((addons || [])).forEach(group => {
        ((group.selected || [])).forEach(addon => {
            const originalGroup = addonGroups.find(g => g.id === group.groupId);
            const originalAddon = originalGroup ? originalGroup.addons.find(a => a.id === addon.addonId) : null;
            totalAddons += (originalAddon ? originalAddon.price : 0) * addon.qty;
        });
    });
    
    cartItem.totalPrice = (salePrice + totalAddons) * qty;
    
    cart.push(cartItem);
    saveCart();
    renderCart();
    closeModal();
    
    // Se estiver em mobile (<1024px), mostra o carrinho
    if(window.innerWidth <= 1024){
        document.querySelector("#cartPanel").style.display = 'block'; 
        // Em um app real, aqui o JS faria a transição do carrinho
    }
}

function renderCart(){
    const list = document.querySelector("#cartList");
    list.innerHTML = '';
    
    let subtotal = 0;
    
    if(cart.length === 0){
        list.innerHTML = '<div class="small" style="color:var(--muted); text-align:center;">Seu carrinho está vazio.</div>';
        document.querySelector("#btnCheckout").setAttribute('disabled', 'true');
        document.querySelector("#btnViewCart").classList.remove('active');
        document.querySelector("#btnViewCart").textContent = `Ver Carrinho (0)`;
    } else {
        document.querySelector("#btnCheckout").removeAttribute('disabled');
        document.querySelector("#btnViewCart").classList.add('active');
    }
    
    ((cart || [])).forEach((item, index) => {
        subtotal += item.totalPrice;
        
        const itemEl = document.createElement('div');
        itemEl.style.cssText = 'border-bottom: 1px solid #eee; padding: 8px 0;';
        
        const mainLine = document.createElement('div');
        mainLine.style.cssText = 'display:flex; justify-content:space-between; align-items:center;';
        mainLine.innerHTML = `
            <div>
                <strong style="font-size:14px;">${item.name}</strong> 
                <span class="small" style="color:var(--muted)">(${formatBRL(item.totalPrice / item.qty)} cada)</span>
            </div>
            <div style="font-weight:700;">${formatBRL(item.totalPrice)}</div>
        `;
        itemEl.appendChild(mainLine);
        
        // Quantidade e Ações
        const qtyActions = document.createElement('div');
        qtyActions.style.cssText = 'display:flex; justify-content:space-between; align-items:center; margin-top:4px;';
        qtyActions.innerHTML = `
            <div class="small" style="color:var(--muted);">Qtd: ${item.qty}</div>
            <button class="pill" data-index="${index}" data-action="remove-item" style="padding: 4px 8px; background:#fbe6e6; color:#dc3545;">Remover</button>
        `;
        itemEl.appendChild(qtyActions);
        
        // Adicionais
        if(item.addons && item.addons.length > 0){
            ((item.addons || [])).forEach(group => {
                ((group.selected || [])).forEach(addon => {
                    // Obtém os dados originais do item para o nome
                    const originalItem = getItem(item.itemId);
                    const originalGroup = originalItem.addonGroups.find(g => g.id === group.groupId);
                    const originalAddon = originalGroup ? originalGroup.addons.find(a => a.id === addon.addonId) : null;
                    
                    if (originalAddon && addon.qty > 0) {
                        const addonLine = document.createElement('div');
                        addonLine.classList.add('small');
                        addonLine.style.cssText = 'color:var(--muted); margin-left: 10px; border-top: 1px dotted #f5f5f5; padding-top: 2px;';
                        addonLine.textContent = `+ ${addon.qty}x ${originalAddon.name} ${originalAddon.price > 0 ? '(' + formatBRL(originalAddon.price) + ')' : ''}`;
                        itemEl.appendChild(addonLine);
                    }
                });
            });
        }
        
        list.appendChild(itemEl);
    });
    
    document.querySelector("#subtotal").textContent = formatBRL(subtotal);
    document.querySelector("#btnViewCart").textContent = `Ver Carrinho (${cart.length})`;

    // =========================================================
    // [NOVO] CÁLCULO DE DESCONTO DE FIDELIDADE
    // =========================================================
    // Assumindo que o total de pedidos do usuário logado (currentUser) é conhecido ou buscado
    const userTotalOrders = currentUser ? (currentUser.totalOrders || 0) : 0; 
    const loyaltyDiscount = calculateLoyaltyDiscount(subtotal, userTotalOrders);
    
    const discountRow = document.getElementById("loyaltyDiscountRow");
    const discountValueSpan = document.getElementById("loyaltyDiscountValue");

    let totalDiscount = 0;
    if (loyaltyDiscount.discountApplied) {
        totalDiscount = loyaltyDiscount.discountValue;
        discountValueSpan.textContent = `- ${formatBRL(totalDiscount)}`;
        discountRow.style.display = 'flex';
    } else {
        discountRow.style.display = 'none';
    }
    // =========================================================

    // CALCULAR O TOTAL FINAL COM O NOVO DESCONTO
    const deliveryFee = parseFloat(document.getElementById("deliveryFee").textContent.replace(/[^\d,]/g, '').replace(',', '.')) || 0;
    const finalTotal = subtotal + deliveryFee - totalDiscount;

    // Atualiza os valores na tela
    document.getElementById("total").textContent = formatBRL(finalTotal);

    list.querySelectorAll('[data-action="remove-item"]').forEach(btn => {
        btn.addEventListener('click', (e) => removeItemFromCart(e.target.dataset.index));
    });
}

function removeItemFromCart(index){
    cart.splice(index, 1);
    saveCart();
    renderCart();
    
    // Se o carrinho estiver vazio em mobile, esconde o painel do carrinho
    if(cart.length === 0 && window.innerWidth <= 1024){
        document.querySelector("#cartPanel").style.display = 'none';
    }
}


let isPdvMode = false; // Variável global para rastrear o modo PDV

function openModal(item, isPdv = false){
    const safeItem = { ...item, addonGroups: Array.isArray(item?.addonGroups) ? item.addonGroups : [] };
    isPdvMode = isPdv;
    modalState = { item: safeItem, qty: 1, addons: generateAddonState(safeItem.addonGroups) };
    
    document.querySelector("#modalTitle").textContent = "Personalizar " + safeItem.name;
    document.querySelector("#modalItemName").textContent = safeItem.name;
    document.querySelector("#modalItemQty").textContent = modalState.qty;

    const productImage = document.querySelector("#modalProductImage");
    if (productImage) {
        productImage.src = safeItem.img || safeItem.image || blankSVG();
        productImage.alt = safeItem.name || "Produto";
    }
    const productDescription = document.querySelector("#modalProductDescription");
    if (productDescription) {
        productDescription.textContent = safeItem.desc || safeItem.description || "Descrição não cadastrada.";
    }
    
    renderModalAddons();
    calculateModalTotal();
    
    // Carrega avaliações do produto
    if (typeof renderReviewsOnItemPage === 'function') {
        renderReviewsOnItemPage(safeItem.id);
    }
    
    document.querySelector("#modal").classList.add('open');
}

function closeModal(){
    document.querySelector("#modal").classList.remove('open');
    modalState = null;
    isPdvMode = false;
}

function generateAddonState(groups){
    return ((groups || [])).map(group => ({
        groupId: group.id,
        selected: ((group.addons || [])).map(addon => ({ addonId: addon.id, qty: 0 }))
    }));
}

function renderModalAddons(){
    const addonsEl = document.querySelector("#modalAddons");
    addonsEl.innerHTML = '';
    
    ((modalState.item.addonGroups || [])).forEach(group => {
        const groupState = modalState.addons.find(g => g.groupId === group.id);
        const currentCount = groupState.selected.reduce((sum, addon) => sum + addon.qty, 0);
        
        const groupEl = document.createElement('div');
        groupEl.classList.add('addon-group');
        groupEl.innerHTML = `
            <div class="addon-header">
                <strong style="font-size:15px;">${group.name}</strong>
                <div class="small" style="color:var(--muted);">${group.required ? '(Obrigatório)' : `(Max ${group.max}, ${group.free > 0 ? group.free + ' grátis' : 'todos pagos'})`}</div>
            </div>
        `;
        
        ((group.addons || [])).forEach(addon => {
            const addonState = groupState.selected.find(a => a.addonId === addon.id);
            const addonEl = document.createElement('div');
            addonEl.classList.add('addon-row');
            
            addonEl.innerHTML = `
                <div>
                    ${addon.name} 
                    ${addon.price > 0 ? `<span style="font-weight:600; color:var(--primary);"> (+${formatBRL(addon.price)})</span>` : ''}
                </div>
                <div class="addon-controls">
                    <button data-group="${group.id}" data-addon="${addon.id}" data-action="decrement" ${addonState.qty === 0 ? 'disabled' : ''}>-</button>
                    <span class="count">${addonState.qty}</span>
                    <button data-group="${group.id}" data-addon="${addon.id}" data-action="increment" ${currentCount >= group.max && addonState.qty === 0 ? 'disabled' : ''}>+</button>
                </div>
            `;
            groupEl.appendChild(addonEl);
        });
        
        addonsEl.appendChild(groupEl);
    });
    
    addonsEl.querySelectorAll('.addon-controls button').forEach(btn => {
        btn.addEventListener('click', (e) => handleAddonChange(
            e.target.dataset.group, 
            e.target.dataset.addon, 
            e.target.dataset.action
        ));
    });
}

function handleAddonChange(groupId, addonId, action){
    const group = modalState.item.addonGroups.find(g => g.id === groupId);
    const groupState = modalState.addons.find(g => g.groupId === groupId);
    const addonState = groupState.selected.find(a => a.addonId === addonId);
    
    let currentCount = groupState.selected.reduce((sum, addon) => sum + addon.qty, 0);
    
    if(action === 'increment'){
        if(currentCount < group.max){
            addonState.qty += 1;
        }
    } else if(action === 'decrement'){
        if(addonState.qty > 0){
            addonState.qty -= 1;
        }
    }
    
    renderModalAddons();
    calculateModalTotal();
}

function calculateModalTotal(){
    let basePrice = getItemSalePrice(modalState.item);
    let totalAddonsPrice = 0;
    
    ((modalState.addons || [])).forEach(groupState => {
        const originalGroup = modalState.item.addonGroups.find(g => g.id === groupState.groupId);
        let currentCount = 0;
        
        ((groupState.selected || [])).forEach(addonState => {
            currentCount += addonState.qty;
            const originalAddon = originalGroup.addons.find(a => a.id === addonState.addonId);
            
            // Lógica de grátis
            let paidQty = addonState.qty;
            if(originalGroup.free > 0){
                const groupTotal = groupState.selected.reduce((sum, a) => sum + a.qty, 0);
                const freeToApply = Math.min(groupTotal, originalGroup.free);
                
                // Distribui o "grátis" de forma simples (pode ser ajustado)
                // A forma mais simples é aplicar o free até o limite e depois cobrar.
                // Aqui, vou manter a lógica de que o preço do adicional é cobrado *sempre* se for > 0, 
                // e o "grátis" é apenas um indicador de limite/info para o usuário.
                // Para uma lógica de desconto real, o JS seria mais complexo. 
                // Mantenho a implementação mais simples (todos os adicionais pagos contam para o total)
                
                // Assumindo que o `free` é apenas um limite visual ou simplificado:
                totalAddonsPrice += (originalAddon.price * addonState.qty);
            } else {
                 totalAddonsPrice += (originalAddon.price * addonState.qty);
            }
        });
    });
    
    let itemTotal = (basePrice + totalAddonsPrice) * modalState.qty;
    document.querySelector("#modalTotal").textContent = formatBRL(itemTotal);
    
    // Validação de grupos obrigatórios
    let canConfirm = true;
    ((modalState.item.addonGroups || [])).forEach(group => {
        if(group.required){
            const groupState = modalState.addons.find(g => g.groupId === group.id);
            const currentCount = groupState.selected.reduce((sum, addon) => sum + addon.qty, 0);
            if(currentCount === 0){
                canConfirm = false;
            }
        }
    });
    
    if(canConfirm){
        document.querySelector("#modalConfirm").removeAttribute('disabled');
        document.querySelector("#modalConfirm").textContent = `Adicionar ${formatBRL(itemTotal)}`;
    } else {
        document.querySelector("#modalConfirm").setAttribute('disabled', 'true');
        document.querySelector("#modalConfirm").textContent = `Faltam opções obrigatórias`;
    }
}

function handleQtyChange(action){
    if(action === 'increment-qty'){
        modalState.qty += 1;
    } else if(action === 'decrement-qty'){
        if(modalState.qty > 1) modalState.qty -= 1;
    }
    document.querySelector("#modalItemQty").textContent = modalState.qty;
    calculateModalTotal();
}



// ---------------- PDV (Ponto de Venda) ----------------


function getPdvTableRecord(tableIdValue){
  return (DATA?.restaurant?.tables || []).find(table => String(table?.id) === String(tableIdValue)) || null;
}
function getPdvTableLabel(tableIdValue, fallbackName = ''){
  const table = getPdvTableRecord(tableIdValue); const raw = String(table?.name || fallbackName || '').trim();
  const withoutRepeatedPrefix = raw.replace(/^(?:mesa[\s-]*)+/i, '').trim();
  return `Mesa ${withoutRepeatedPrefix || String(tableIdValue || '').trim() || 'sem identificação'}`;
}
window.getPdvTableLabel = getPdvTableLabel;

// finalize PDV order: save to Firestore and update DATA.tables
async function finalizePDVOrder(clientName = "") {
  const isAddingItems = !!pdvCartState.existingOrderId;
  const existingOrderId = pdvCartState.existingOrderId;
  try {
    if (!isAdmin && !window.__garcomSession) {
      alert("Apenas administradores ou garçons autenticados podem finalizar pedidos de mesa.");
      return;
    }

    // Se não está adicionando itens, e não tem itens no carrinho, não faz nada.
    if (!isAddingItems && (!pdvCartState || !pdvCartState.tableId || (pdvCartState.items || []).length === 0)) {
        alert("Nenhum item no pedido da mesa.");
        return;
    }

    const newItemsSubtotal = (pdvCartState.items || []).reduce((sum, item) => sum + item.totalPrice, 0);

    let orderToSave = {};
    let docRef;

    if(isAddingItems){
      let existingOrder = orders.find(o => o.id === existingOrderId);
      if(!existingOrder && typeof getDoc === 'function'){
        try {
          const existingSnap = await getDoc(doc(ordersCollectionRef, existingOrderId));
          if(existingSnap.exists()) existingOrder = { id: existingSnap.id, ...existingSnap.data() };
        } catch(fetchExistingError) { console.warn('Não foi possível ler a comanda antes da sincronização:', fetchExistingError); }
      }
      if(!existingOrder){
        alert("Erro: Pedido existente não encontrado para adicionar itens.");
        return;
      }

      // 1. Merge dos itens: Novos itens + Itens existentes
      const newItems = (pdvCartState.items || []).map(item => {
        const originalItem = getItem(item.itemId);
        return {
          itemId: item.itemId,
          name: item.name,
          qty: item.qty,
          totalPrice: item.totalPrice,
          addons: (item.addons || []).flatMap(group => {
            if (!originalItem || !originalItem.addonGroups) return [];
            const originalGroup = originalItem.addonGroups.find(g => g.id === group.groupId);
            if (!originalGroup) return [];

            return group.selected
              .filter(a => a.qty > 0)
              .map(a => {
                const addonDef = originalGroup.addons.find(x => x.id === a.addonId);
                return {
                  groupName: originalGroup.name,
                  name: addonDef ? addonDef.name : "Adicional",
                  qty: a.qty,
                  price: addonDef ? addonDef.price : 0
                };
              });
          })
        };
      });
      
      const allItems = [...(Array.isArray(existingOrder.items) ? existingOrder.items : []), ...newItems];
      const newSubtotal = allItems.reduce((sum, item) => sum + item.totalPrice, 0);

      const existingIsTableOrder = existingOrder.serviceType === 'mesa' || (existingOrder.source === 'garcom' && Boolean(existingOrder.tableId || existingOrder.pdvTable));
      const existingTableLabel = existingIsTableOrder ? getPdvTableLabel(existingOrder.tableId ?? existingOrder.pdvTable, existingOrder.userName) : existingOrder.userName;
      orderToSave = {
        items: allItems,
        subtotal: newSubtotal,
        total: newSubtotal, // No PDV, total = subtotal
        updatedAt: new Date().toISOString(),
        userName: existingIsTableOrder ? existingTableLabel : existingOrder.userName,
        ...(existingIsTableOrder ? { tableName: existingTableLabel } : {}),
        waiterId: window.__garcomSession?.id || existingOrder.waiterId || '',
        waiterName: window.__garcomSession?.name || existingOrder.waiterName || '',
        // Mantém o status como 'pending'
      };

      // 2. Atualiza o pedido existente no Firestore
      const orderDocRef = doc(ordersCollectionRef, existingOrderId);
      await updateDoc(orderDocRef, orderToSave);
      docRef = orderDocRef; // Para a mensagem de sucesso
      
    } else {
      // Criação de um NOVO pedido (Comportamento original)
      const subtotal = newItemsSubtotal;
      const pdvDiscount = Math.min(Number(pdvCartState.discount || 0), subtotal);
      const pdvTotal = Math.max(0, subtotal - pdvDiscount);
      const serviceType = pdvCartState.serviceType || "mesa";
      const serviceLabel = {
        mesa: "Atendimento no salão (PDV)",
        balcao: "Atendimento no balcão (PDV)",
        retirada: "Retirada no balcão (PDV)",
        delivery: "Delivery (PDV)"
      }[serviceType] || "Atendimento no local (PDV)";
      const tableLabel = serviceType === "mesa" ? (pdvCartState.tableLabel || getPdvTableLabel(pdvCartState.tableId, clientName)) : '';
      const paidImmediately = Boolean(pdvCartState.finalizeAsDelivered);
      const orderCreatedAt = new Date().toISOString();
      orderToSave = {
        userId: "pdv_" + pdvCartState.tableId,
        userName: serviceType === "mesa" ? tableLabel : (clientName || serviceLabel),
        ...(serviceType === "mesa" ? { tableName: tableLabel } : {}),
        address: serviceType === 'delivery' ? (pdvCartState.deliveryAddress || serviceLabel) : serviceLabel,
        deliveryAddress: serviceType === 'delivery' ? (pdvCartState.deliveryAddress || '') : '',
        motoboyId: serviceType === 'delivery' ? (pdvCartState.motoboyId || '') : '',
        motoboyName: serviceType === 'delivery' ? (pdvCartState.motoboyName || '') : '',
        deliveryAreaId: null,
        deliveryAreaName: "PDV",
        deliveryFee: 0,
        items: (pdvCartState.items || []).map(item => {
          const originalItem = getItem(item.itemId);

          return {
            itemId: item.itemId,
            name: item.name,
            qty: item.qty,
            totalPrice: item.totalPrice,
            addons: (item.addons || []).flatMap(group => {
              if (!originalItem || !originalItem.addonGroups) return [];
              const originalGroup = originalItem.addonGroups.find(g => g.id === group.groupId);
              if (!originalGroup) return [];

              return group.selected
                .filter(a => a.qty > 0)
                .map(a => {
                  const addonDef = originalGroup.addons.find(x => x.id === a.addonId);
                  return {
                    groupName: originalGroup.name,
                    name: addonDef ? addonDef.name : "Adicional",
                    qty: a.qty,
                    price: addonDef ? addonDef.price : 0
                  };
                });
            })
          };
        }),
        subtotal: subtotal,
        discount: pdvDiscount,
        total: pdvTotal,
        paymentMethod: pdvCartState.paymentMethod || "pdv",
        serviceType: serviceType,
        changeNeeded: 0,
        status: paidImmediately ? "delivered" : "pending",
        paymentStatus: paidImmediately ? "paid" : "pending",
        paidAt: paidImmediately ? orderCreatedAt : null,
        deliveredAt: paidImmediately ? orderCreatedAt : null,
        createdAt: orderCreatedAt,
        acceptanceStartedAt: orderCreatedAt,
        acceptanceDeadlineAt: new Date(Date.now() + ORDER_ACCEPTANCE_TIMEOUT_MS).toISOString(),
        ...(serviceType === "mesa" ? { pdvTable: pdvCartState.tableId, tableId: pdvCartState.tableId } : {}),
        waiterId: window.__garcomSession?.id || '',
        waiterName: window.__garcomSession?.name || '',
        source: window.__garcomSession ? 'garcom' : 'pdv'
      };

      docRef = await addDoc(ordersCollectionRef, orderToSave);

      // 3. Atualiza o status da mesa para 'ocupada' e associa o orderId
      const table = (DATA.restaurant.tables || []).find(t => t.id === pdvCartState.tableId);
      if(table){
        table.orderId = docRef.id;
        await saveMenuData();
        renderPDVTables(); // Renderiza novamente para mudar a cor da mesa
      }
    }

    pdvCartState.items = [];
    pdvCartState.existingOrderId = null; // Limpa o estado
    renderPDVCart();
    closePDVOrderModal();

    const serviceLabels = {
      mesa: getPdvTableLabel(pdvCartState.tableId),
      balcao: 'Atendimento de balcão',
      retirada: 'Pedido para retirada',
      delivery: 'Pedido de delivery'
    };
    const orderChannel = serviceLabels[pdvCartState.serviceType] || `Pedido ${pdvCartState.tableId}`;
    alert(`${orderChannel} ${isAddingItems ? 'atualizado' : 'enviado'} para a cozinha com sucesso!`);
    return docRef?.id || null;

  } catch (e) {
    console.error("Erro ao finalizar pedido PDV:", e);
    alert("Falha ao enviar pedido da mesa. Verifique o console ou sua conexão com o Firebase.");
  }
}

async function closeTableAccount(tableId, paymentOverride = null, closedBy = null, skipConfirmation = false){
    if(!isAdmin && !window.__garcomSession){ alert('Apenas administradores ou garçons autenticados podem fechar mesas.'); return false; }
    const table = (DATA.restaurant.tables || []).find(t => t.id === tableId);
    if(!table || !table.orderId){ alert('Mesa não possui pedido associado.'); return false; }
    
    // Encontra o pedido no array global 'orders'
    let order = orders.find(o => o.id === table.orderId);
    if(!order && typeof getDoc === 'function'){
        try {
            const orderSnap = await getDoc(doc(ordersCollectionRef, table.orderId));
            if(orderSnap.exists()) order = { id: orderSnap.id, ...orderSnap.data() };
        } catch(fetchOrderError) { console.warn('Não foi possível ler a comanda para fechamento:', fetchOrderError); }
    }
    if(!order){
        alert('Pedido não encontrado nos pedidos (pode levar um momento para sincronizar).');
        return false;
    }
    
    // Calcula o total incluindo comandas avulsas
    let totalComandas = 0;
    if (table.comandasAvulsas && table.comandasAvulsas.length > 0) {
        totalComandas = table.comandasAvulsas.reduce((sum, c) => sum + (c.totalCalculado || 0), 0);
    }
    
    const totalGeral = (order.total || 0) + totalComandas;
    
    // 1. Confirmação e Fechamento
    let resumo = `Resumo do pedido (#${order.id.substring(0,7)})\\n`;
    resumo += `Itens do cardápio: ${formatBRL(order.total || 0)}\\n`;
    if (totalComandas > 0) {
        resumo += `Comandas avulsas: ${formatBRL(totalComandas)}\\n`;
    }
    resumo += `Total: ${formatBRL(totalGeral)}\\nConfirma pagamento e fechamento da mesa?`;
    
    if(skipConfirmation || confirm(resumo)){
        
        // 2. Marca o pedido como "delivered" (entregue/finalizado) no Firestore
        // e salva as comandas avulsas junto com o pedido
        try {
            const orderDocRef = doc(ordersCollectionRef, order.id);
            await updateDoc(orderDocRef, { 
                status: 'delivered', 
                closedAt: new Date().toISOString(),
                comandasAvulsas: table.comandasAvulsas || [],
                totalComandas: totalComandas,
                totalGeral: totalGeral,
                paymentMethod: paymentOverride || order.paymentMethod || 'pdv',
                paymentStatus: 'paid',
                paidAt: new Date().toISOString(),
                closedById: closedBy?.id || window.__garcomSession?.id || '',
                closedByName: closedBy?.name || window.__garcomSession?.name || ''
            });
        } catch(e){
            console.error("Erro ao atualizar status do pedido no Firestore:", e);
            alert("Erro ao finalizar pedido no sistema. Verifique o console.");
            return false;
        }
        
        // 3. Libera a mesa (limpa orderId, status e comandas avulsas)
        table.orderId = null;
        table.comandasAvulsas = []; // Limpa as comandas avulsas ao fechar a mesa
        // table.status = 'livre'; // O status agora é determinado pela presença de orderId
        await saveMenuData();
        window.clearProfessionalPdvDraftForTable?.(tableId);
        
        // 4. Feedback e Renderização
        alert('Conta fechada. Mesa liberada.');
        renderPDVTables();
        closeTableDetailsModal();
        return true;
    }
    return false;
}

// ------------------------------------------------------

// === COMANDAS AVULSAS ===

// Variável global para armazenar a mesa atual ao abrir modal de comanda
let currentComandaTableId = null;

/**
 * Abre o modal de escolha do tipo de comanda (valor ou peso)
 */
function openComandaChoiceModal(tableId) {
    currentComandaTableId = tableId;
    document.querySelector("#comandaChoiceModal").classList.add('open');
    // Garante que o modal de escolha esteja acima do modal de detalhes da mesa
    document.querySelector("#comandaChoiceModal").style.zIndex = 1000;
}

/**
 * Abre o modal de comanda por valor
 */
function openComandaValorModal() {
    document.querySelector("#comandaChoiceModal").classList.remove('open');
    document.querySelector("#comandaModal").classList.add('open');
    document.querySelector("#comandaModal").style.zIndex = 1001; // Acima do modal de escolha e detalhes
    // Limpa o formulário
    document.querySelector("#comandaForm").reset();
}

/**
 * Abre o modal de comanda por peso
 */
function openComandaPesoModal() {
    document.querySelector("#comandaChoiceModal").classList.remove('open');
    document.querySelector("#comandaPesoModal").classList.add('open');
    document.querySelector("#comandaPesoModal").style.zIndex = 1001; // Acima do modal de escolha e detalhes
    // Limpa o formulário
    document.querySelector("#comandaPesoForm").reset();
    document.querySelector("#comandaPesoTotal").value = '';
}

/**
 * Calcula automaticamente o total da comanda por peso
 */
function calculatePesoTotal() {
    const peso = parseFloat(document.querySelector("#comandaPesoWeight").value) || 0;
    const valorKg = parseFloat(document.querySelector("#comandaPesoValuePerKg").value) || 0;
    const total = peso * valorKg;
    document.querySelector("#comandaPesoTotal").value = formatBRL(total);
}

/**
 * Salva uma comanda avulsa por valor
 */
async function saveComandaValor(e) {
    e.preventDefault();
    
    if (!isAdmin) {
        alert("Apenas administradores podem criar comandas avulsas.");
        return;
    }
    
    if (!currentComandaTableId) {
        alert("Erro: Mesa não identificada.");
        return;
    }
    
    const table = (DATA.restaurant.tables || []).find(t => t.id === currentComandaTableId);
    if (!table) {
        alert("Erro: Mesa não encontrada.");
        return;
    }
    
    // Coleta dados do formulário
    const cliente = document.querySelector("#comandaName").value.trim();
    const valorFixo = parseFloat(document.querySelector("#comandaValue").value) || 0;
    const pagamento = document.querySelector("#comandaPayment").value;
    const cpf = document.querySelector("#comandaCPF").value.trim();
    
    if (!cliente || valorFixo <= 0) {
        alert("Preencha o nome do cliente e o valor.");
        return;
    }
    
    // Cria a comanda
    const comanda = {
        id: Date.now().toString(),
        tipo: "valor",
        cliente: cliente,
        cpf: cpf || null,
        pagamento: pagamento,
        valorFixo: valorFixo,
        totalCalculado: valorFixo,
        criadoEm: new Date().toISOString()
    };
    
    // Inicializa o array de comandas se não existir
    if (!table.comandasAvulsas) {
        table.comandasAvulsas = [];
    }
    
    // Adiciona a comanda à mesa
    table.comandasAvulsas.push(comanda);
    
    // Salva no Firebase
    try {
        await saveMenuData();
        alert(`Comanda por valor adicionada: ${cliente} - ${formatBRL(valorFixo)}`);
    closeComandaModals();
    document.querySelector("#comandaForm").reset();
    
    // Atualiza o modal de detalhes se estiver aberto
    if (currentTableId === currentComandaTableId) {
        updateTableDetailsComandas();
    }
    } catch (e) {
        console.error("Erro ao salvar comanda:", e);
        alert("Falha ao salvar comanda. Verifique o console.");
    }
}

/**
 * Salva uma comanda avulsa por peso
 */
async function saveComandaPeso(e) {
    e.preventDefault();
    
    if (!isAdmin) {
        alert("Apenas administradores podem criar comandas avulsas.");
        return;
    }
    
    if (!currentComandaTableId) {
        alert("Erro: Mesa não identificada.");
        return;
    }
    
    const table = (DATA.restaurant.tables || []).find(t => t.id === currentComandaTableId);
    if (!table) {
        alert("Erro: Mesa não encontrada.");
        return;
    }
    
    // Coleta dados do formulário
    const cliente = document.querySelector("#comandaPesoName").value.trim();
    const peso = parseFloat(document.querySelector("#comandaPesoWeight").value) || 0;
    const valorKg = parseFloat(document.querySelector("#comandaPesoValuePerKg").value) || 0;
    const pagamento = document.querySelector("#comandaPesoPayment").value;
    const cpf = document.querySelector("#comandaPesoCPF").value.trim();
    
    if (!cliente || peso <= 0 || valorKg <= 0) {
        alert("Preencha todos os campos obrigatórios.");
        return;
    }
    
    const total = peso * valorKg;
    
    // Cria a comanda
    const comanda = {
        id: Date.now().toString(),
        tipo: "peso",
        cliente: cliente,
        cpf: cpf || null,
        pagamento: pagamento,
        peso: peso,
        valorKg: valorKg,
        totalCalculado: total,
        criadoEm: new Date().toISOString()
    };
    
    // Inicializa o array de comandas se não existir
    if (!table.comandasAvulsas) {
        table.comandasAvulsas = [];
    }
    
    // Adiciona a comanda à mesa
    table.comandasAvulsas.push(comanda);
    
    // Salva no Firebase
    try {
        await saveMenuData();
        alert(`Comanda por peso adicionada: ${cliente} - ${peso}kg x ${formatBRL(valorKg)}/kg = ${formatBRL(total)}`);
    closeComandaModals();
    document.querySelector("#comandaPesoForm").reset();
    
    // Atualiza o modal de detalhes se estiver aberto
    if (currentTableId === currentComandaTableId) {
        updateTableDetailsComandas();
    }
    } catch (e) {
        console.error("Erro ao salvar comanda:", e);
        alert("Falha ao salvar comanda. Verifique o console.");
    }
}

/**
 * Atualiza a exibição das comandas avulsas no modal de detalhes da mesa
 */
function updateTableDetailsComandas() {
    if (!currentTableId) return;
    
    const table = (DATA.restaurant.tables || []).find(t => t.id === currentTableId);
    if (!table) return;
    
    const comandasList = document.querySelector("#tableDetailsComandasAvulsas");
    if (!comandasList) return;
    
    comandasList.innerHTML = '';
    
    const comandas = table.comandasAvulsas || [];
    
    if (comandas.length === 0) {
        comandasList.innerHTML = '<div class="small" style="color:var(--muted);">Nenhuma comanda avulsa nesta mesa.</div>';
        return;
    }
    
    comandas.forEach((comanda, index) => {
        const div = document.createElement('div');
        div.style.cssText = 'font-size:14px; margin-bottom: 8px; padding: 8px; border: 1px solid #ddd; border-radius: 6px; background: #f9f9f9;';
        
        let detalhes = '';
        if (comanda.tipo === 'valor') {
            detalhes = `<strong>Valor Fixo:</strong> ${formatBRL(comanda.valorFixo)}`;
        } else if (comanda.tipo === 'peso') {
            detalhes = `<strong>Peso:</strong> ${comanda.peso}kg x ${formatBRL(comanda.valorKg)}/kg`;
        }
        
        const pagamentoLabel = {
            'pix': 'PIX',
            'credit': 'Crédito',
            'debit': 'Débito',
            'cash': 'Dinheiro'
        }[comanda.pagamento] || comanda.pagamento;
        
        div.innerHTML = `
            <div style="display:flex; justify-content:space-between; margin-bottom: 4px;">
                <span style="font-weight:600;">📋 ${comanda.cliente}</span>
                <span style="font-weight:700; color:var(--primary);">${formatBRL(comanda.totalCalculado)}</span>
            </div>
            <div class="small" style="color:var(--muted); margin-bottom: 4px;">
                ${detalhes}
            </div>
            <div class="small" style="color:var(--muted);">
                <strong>Pagamento:</strong> ${pagamentoLabel}
                ${comanda.cpf ? ` | <strong>CPF:</strong> ${comanda.cpf}` : ''}
            </div>
            <button class="pill" style="margin-top:6px; background:#fbe6e6; color:#dc3545; font-size:12px; padding:4px 8px;" onclick="removeComanda('${currentTableId}', ${index})">Remover</button>
        `;
        
        comandasList.appendChild(div);
    });
    
    // Atualiza o total da mesa incluindo comandas
    updateTableDetailsTotal();
}

/**
 * Atualiza o total da mesa incluindo itens do cardápio e comandas avulsas
 */
function updateTableDetailsTotal() {
    if (!currentTableId) return;
    
    const table = (DATA.restaurant.tables || []).find(t => t.id === currentTableId);
    if (!table || !table.orderId) return;
    
    const order = orders.find(o => o.id === table.orderId);
    if (!order) return;
    
    // Total dos itens do cardápio
    let totalItens = order.total || 0;
    
    // Total das comandas avulsas
    let totalComandas = 0;
    if (table.comandasAvulsas && table.comandasAvulsas.length > 0) {
        totalComandas = table.comandasAvulsas.reduce((sum, c) => sum + (c.totalCalculado || 0), 0);
    }
    
    const totalGeral = totalItens + totalComandas;
    
    document.querySelector("#tableDetailsTotal").textContent = formatBRL(totalGeral);
}

/**
 * Remove uma comanda avulsa da mesa
 */
window.removeComanda = async function(tableId, comandaIndex) {
    if (!isAdmin) {
        alert("Apenas administradores podem remover comandas.");
        return;
    }
    
    const table = (DATA.restaurant.tables || []).find(t => t.id === tableId);
    if (!table || !table.comandasAvulsas) return;
    
    if (!confirm("Deseja realmente remover esta comanda?")) return;
    
    table.comandasAvulsas.splice(comandaIndex, 1);
    
    try {
        await saveMenuData();
        alert("Comanda removida com sucesso.");
        
        if (currentTableId === tableId) {
            updateTableDetailsComandas();
        }
    } catch (e) {
        console.error("Erro ao remover comanda:", e);
        alert("Falha ao remover comanda. Verifique o console.");
    }
};

// Event Listeners para os modais de comanda
document.addEventListener("DOMContentLoaded", () => {
    // Botões de escolha do tipo de comanda
    const btnComandaValor = document.querySelector("#btnComandaValor");
    if (btnComandaValor) {
        btnComandaValor.addEventListener("click", openComandaValorModal);
    }
    
    const btnComandaPeso = document.querySelector("#btnComandaPeso");
    if (btnComandaPeso) {
        btnComandaPeso.addEventListener("click", openComandaPesoModal);
    }
    
    // Formulário de comanda por valor
    const comandaForm = document.querySelector("#comandaForm");
    if (comandaForm) {
        comandaForm.addEventListener("submit", saveComandaValor);
    }
    
    const comandaCancel = document.querySelector("#comandaCancel");
    if (comandaCancel) {
        comandaCancel.addEventListener("click", closeComandaModals);
    }
    
    // Formulário de comanda por peso
    const comandaPesoForm = document.querySelector("#comandaPesoForm");
    if (comandaPesoForm) {
        comandaPesoForm.addEventListener("submit", saveComandaPeso);
    }
    
    const comandaPesoCancel = document.querySelector("#comandaPesoCancel");
    if (comandaPesoCancel) {
        comandaPesoCancel.addEventListener("click", closeComandaModals);
    }
    
    // Cálculo automático do total por peso
    const pesoWeight = document.querySelector("#comandaPesoWeight");
    const pesoValuePerKg = document.querySelector("#comandaPesoValuePerKg");
    
    if (pesoWeight) {
        pesoWeight.addEventListener("input", calculatePesoTotal);
    }
    
    if (pesoValuePerKg) {
        pesoValuePerKg.addEventListener("input", calculatePesoTotal);
    }
});

// ------------------------------------------------------

// === Table Details Modal (Gerenciamento de Mesa Ocupada) ===

let currentTableId = null;

function openTableDetailsModal(tableId){
    const table = (DATA.restaurant.tables || []).find(t => t.id === tableId);
    if(!table) return;
    
    currentTableId = tableId;
    const order = table.orderId ? orders.find(o => o.id === table.orderId) : null;
    
    document.querySelector("#tableDetailsTableName").textContent = table.name || 'Mesa ' + table.id.substring(0,4);
    
    // Oculta/Exibe seções baseadas na existência de um pedido (orderId)
    const hasOrder = !!order;
    document.querySelector("#tableDetailsClientName").textContent = hasOrder ? getPdvTableLabel(order.tableId ?? order.pdvTable ?? table.id, order.tableName || order.userName) : 'N/A';
    document.querySelector("#tableDetailsPaymentMethod").value = hasOrder ? (order.paymentMethod || 'cash') : 'cash';
    
    const itemsList = document.querySelector("#tableDetailsOrderItems");
    itemsList.innerHTML = '';
    
    if(hasOrder){
        // Renderiza itens do cardápio
        (order.items || []).forEach(item => {
            const div = document.createElement('div');
            div.style.cssText = 'font-size:14px; margin-bottom: 8px; padding-bottom: 4px; border-bottom: 1px dashed #eee;';
            div.innerHTML = `
                <div style="display:flex; justify-content:space-between;">
                    <span style="font-weight:600;">${item.qty}x ${item.name}</span>
                    <span>${formatBRL(item.totalPrice)}</span>
                </div>
                ${item.addons && item.addons.length > 0 ? `
                    <div class="small" style="color:var(--muted); margin-left: 10px; font-size:12px;">
                        + ${((item.addons || [])).map(a => `${a.qty}x ${a.name}`).join(', ')}
                    </div>
                ` : ''}
            `;
            itemsList.appendChild(div);
        });
        
        // Exibe botões de itens e fechamento
        document.querySelector("#tableDetailsAddItems").style.display = 'inline-block';
        document.querySelector("#tableDetailsCloseTable").style.display = 'inline-block';
        document.querySelector("#tableDetailsAddItems").textContent = 'Enviar Mais Itens';
        document.querySelector("#tableDetailsCloseTable").textContent = 'Fechar Mesa';
        document.querySelector("#tableDetailsTotal").textContent = formatBRL(order.total); // Total inicial dos itens
        
    } else {
        itemsList.innerHTML = '<div class="small" style="color:var(--muted);">Nenhum item de cardápio adicionado.</div>';
        // Se não tem orderId, o botão "Adicionar Itens" deve aparecer para criar o primeiro pedido
        document.querySelector("#tableDetailsAddItems").style.display = 'inline-block';
        document.querySelector("#tableDetailsAddItems").textContent = 'Adicionar Itens';
        document.querySelector("#tableDetailsCloseTable").style.display = 'none'; // Não pode fechar se não tem pedido
        document.querySelector("#tableDetailsTotal").textContent = formatBRL(0);
    }
    
    // Renderiza comandas avulsas (sempre visível)
    updateTableDetailsComandas();

    document.querySelector("#tableDetailsModal").classList.add('open');
}

function closeTableDetailsModal(){
    const paymentMethodElement = document.querySelector("#tableDetailsPaymentMethod");
    const paymentMethod = paymentMethodElement ? paymentMethodElement.value : null;
    if(currentTableId){
        const table = (DATA.restaurant.tables || []).find(t => t.id === currentTableId);
        if(table && table.orderId){
            const order = orders.find(o => o.id === table.orderId);
            if(order && order.paymentMethod !== paymentMethod){
                order.paymentMethod = paymentMethod;
                // Atualiza o pedido no Firebase (assumindo que existe uma função para isso)
                // updateOrderInFirebase(order); 
                // Como não tenho acesso ao Firebase, vou apenas atualizar o objeto localmente.
                // Em um ambiente real, a linha acima seria descomentada.
                console.log('Forma de pagamento da mesa ' + currentTableId + ' atualizada para: ' + paymentMethod);
            }
        }
    }
    document.querySelector("#tableDetailsModal").classList.remove('open');
    currentTableId = null;
}

// Listeners para o novo modal
document.addEventListener("DOMContentLoaded", () => {
    const modal = document.querySelector("#tableDetailsModal");
    if(!modal) return;

    document.querySelector("#tableDetailsCancel").addEventListener("click", closeTableDetailsModal);
    
    document.querySelector("#tableDetailsAddItems").addEventListener("click", () => {
        if(!currentTableId) return;
        const table = (DATA.restaurant.tables || []).find(t => t.id === currentTableId);
        if(!table) return;

        const tableIdToOpen = currentTableId;
        const orderIdToOpen = table.orderId || null; // Pode ser null se for o primeiro item

        closeTableDetailsModal();
        
        // Abre o modal PDV no modo de adição de itens (ou criação de novo pedido)
        openPDVOrderModal(tableIdToOpen, orderIdToOpen);
    });
    
    document.querySelector("#tableDetailsCloseTable").addEventListener("click", () => {
        if(!currentTableId) return;
        closeTableAccount(currentTableId);
    });
    
    document.querySelector("#tableDetailsAddComanda").addEventListener("click", () => {
        if(!currentTableId) return;
        openComandaChoiceModal(currentTableId);
    });
});

// ------------------------------------------------------


// === ADMIN MODALS ===

// --- Item Details Modal (CRUD item) ---

function openItemDetailsModal(item = null){
    itemState = item ? { ...item } : { id: Date.now().toString(), category: activeCat || DATA.categories[0].id, name: '', desc: '', price: 0.00, img: blankSVG(), addonGroups: [] };
    
    document.querySelector("#itemDetailsModalTitle").textContent = item ? "Editar Item: " + item.name : "Adicionar Novo Item";
    document.querySelector("#itemIdDetails").value = itemState.id;
    document.querySelector("#itemName").value = itemState.name;
    document.querySelector("#itemDesc").value = itemState.desc;
    document.querySelector("#itemPrice").value = itemState.price;
    
    // Preencher categorias
    const catSelect = document.querySelector("#itemCategory");
    catSelect.innerHTML = '';
    ((DATA.categories || [])).forEach(cat => {
        const opt = document.createElement('option');
        opt.value = cat.id;
        opt.textContent = cat.title;
        if(cat.id === itemState.category) opt.selected = true;
        catSelect.appendChild(opt);
    });
    
    document.querySelector("#itemDetailsModal").classList.add('open');
}

function closeItemDetailsModal(){
    document.querySelector("#itemDetailsModal").classList.remove('open');
    itemState = null;
    document.querySelector("#itemDetailsForm").reset();
}

function openPromotionModal(item) {
    promotionState = item;
    const promotion = item.promotion || {};
    document.querySelector('#promotionModalTitle').textContent = `Promoção: ${item.name}`;
    document.querySelector('#promotionItemLabel').textContent = `Preço original: ${formatBRL(item.price)}. Defina o valor final e a duração da oferta.`;
    document.querySelector('#promotionItemId').value = item.id;
    document.querySelector('#promotionPrice').value = promotion.price || '';
    const remainingDays = promotion.expiresAt
        ? Math.max(1, Math.ceil((new Date(promotion.expiresAt).getTime() - Date.now()) / 86400000))
        : 7;
    document.querySelector('#promotionDurationDays').value = remainingDays;
    document.querySelector('#promotionEnabled').checked = promotion.enabled !== false;
    renderPromotionPreview();
    document.querySelector('#promotionModal').classList.add('open');
}

function closePromotionModal() {
    document.querySelector('#promotionModal').classList.remove('open');
    promotionState = null;
    document.querySelector('#promotionForm')?.reset();
}

function renderPromotionPreview() {
    const preview = document.querySelector('#promotionPreview');
    if (!preview || !promotionState) return;
    const price = parseFloat(document.querySelector('#promotionPrice').value);
    const days = parseInt(document.querySelector('#promotionDurationDays').value, 10);
    const original = Number(promotionState.price) || 0;
    const enabled = document.querySelector('#promotionEnabled').checked;
    if (!enabled) {
        preview.innerHTML = 'A promoção ficará desativada e o produto voltará ao preço original.';
        return;
    }
    if (!(price > 0) || !(price < original) || !(days >= 1)) {
        preview.innerHTML = `Informe um valor menor que ${formatBRL(original)} e uma duração de pelo menos 1 dia.`;
        return;
    }
    const percent = Math.round((1 - price / original) * 100);
    preview.innerHTML = `Exibição: <strong>${formatBRL(price)}</strong> <del>${formatBRL(original)}</del> · <strong>-${percent}% OFF</strong> por ${days} dia${days === 1 ? '' : 's'}.`;
}

async function savePromotion(e) {
    e.preventDefault();
    if (!isAdmin || !promotionState) return;
    const price = parseFloat(document.querySelector('#promotionPrice').value);
    const days = parseInt(document.querySelector('#promotionDurationDays').value, 10);
    const enabled = document.querySelector('#promotionEnabled').checked;
    const original = Number(promotionState.price) || 0;

    if (enabled && (!(price > 0) || !(price < original))) {
        alert(`O valor promocional deve ser maior que R$ 0,00 e menor que ${formatBRL(original)}.`);
        return;
    }
    if (enabled && (!Number.isInteger(days) || days < 1)) {
        alert('Informe uma duração válida de pelo menos 1 dia.');
        return;
    }

    if (enabled) {
        promotionState.promotion = {
            enabled: true,
            price: Number(price.toFixed(2)),
            createdAt: new Date().toISOString(),
            expiresAt: new Date(Date.now() + days * 86400000).toISOString()
        };
    } else if (promotionState.promotion) {
        promotionState.promotion.enabled = false;
    }

    const saved = await saveMenuData();
    if (saved === false) return;
    renderItems();
    window.renderProfessionalPdv?.();
    closePromotionModal();
    alert(enabled ? 'Promoção salva com sucesso!' : 'Promoção desativada com sucesso!');
}

async function clearPromotion() {
    if (!promotionState) return;
    delete promotionState.promotion;
    const saved = await saveMenuData();
    if (saved === false) return;
    renderItems();
    window.renderProfessionalPdv?.();
    closePromotionModal();
    alert('Promoção removida com sucesso!');
}

window.openPromotionModal = openPromotionModal;
window.closePromotionModal = closePromotionModal;

function saveItemDetails(e){
    e.preventDefault();
    if (!isAdmin) return;
    
    const isNew = !DATA.items.find(i => i.id === itemState.id);
    
    itemState.name = document.querySelector("#itemName").value;
    itemState.desc = document.querySelector("#itemDesc").value;
    itemState.price = parseFloat(document.querySelector("#itemPrice").value) || 0;
    itemState.category = document.querySelector("#itemCategory").value;
    
    if(isNew){
        DATA.items.push(itemState);
    } else {
        // Encontra o índice e substitui
        const index = DATA.items.findIndex(i => i.id === itemState.id);
        if(index !== -1){
            // Mantém os grupos de adicionais e imagem existentes se não estiverem sendo editados em outra modal
            DATA.items[index] = { ...DATA.items[index], ...itemState };
        }
    }
    
    saveMenuData();
    renderItems();
    closeItemDetailsModal();
}

// --- Image Edit Modal ---

function openImageEditModal(item){
  itemState = item;
  document.querySelector("#imageEditModalTitle").textContent = "Editar Imagem para: ";
  document.querySelector("#imageItemName").textContent = item.name;
  document.querySelector("#itemIdImage").value = item.id;
  document.querySelector("#currentImagePreview").src = item.img || blankSVG();
  document.querySelector("#itemImgUrl").value = item.img || "";
  
  document.querySelector("#imageEditModal").classList.add('open');
}

function closeImageEditModal(){
  document.querySelector("#imageEditModal").classList.remove('open');
  itemState = null;
  document.querySelector("#imageEditForm").reset();
}

async function saveImageEdit(e){
  e.preventDefault();
  if (!isAdmin) return;
  
  const fileInput = document.querySelector("#itemImgFile");
  let newImgUrl = itemState.img || blankSVG();

  if (fileInput.files.length > 0) {
      try {
          // Converte a imagem para Base64 para salvar no banco de dados
          newImgUrl = await fileToBase64(fileInput.files[0]);
      } catch (error) {
          alert("Erro ao ler o arquivo de imagem.");
          return;
      }
  }
  
  const index = DATA.items.findIndex(i => i.id === itemState.id);
  if(index !== -1){
      DATA.items[index].img = newImgUrl;
      saveMenuData();
      renderItems();
      // Atualiza a prévia da imagem se o modal for reaberto
  }
  
  closeImageEditModal();
}

// --- Addon Management Modal ---

function openAddonManagementModal(item){
    addonManagerState = item;
    const modal = document.querySelector("#addonManagementModal");
    document.querySelector("#addonManagementTitle").textContent = "Gerenciar Adicionais para ";
    document.querySelector("#addonItemName").textContent = item.name;

    const productImage = modal?.querySelector(".addon-product-image");
    if (productImage) {
        productImage.src = item.img || item.image || blankSVG();
        productImage.alt = item.name || "Produto";
    }
    const productDescription = modal?.querySelector(".addon-product-description");
    if (productDescription) {
        productDescription.textContent = item.desc || item.description || "Descrição não cadastrada.";
    }
    
    renderAddonGroups();
    
    modal?.classList.add('open');
}

function closeAddonManagementModal(){
    document.querySelector("#addonManagementModal").classList.remove('open');
    addonManagerState = null;
}

function renderAddonGroups(){
    const list = document.querySelector("#addonGroupsList");
    list.innerHTML = '';
    
    if (!addonManagerState || addonManagerState.addonGroups.length === 0) {
        list.innerHTML = '<div class="item-management-note">Este item ainda não possui grupos de adicionais. Clique em "+ Adicionar Grupo".</div>';
    }
    
    ((addonManagerState.addonGroups || [])).forEach((group, groupIndex) => {
        const groupEl = document.createElement('div');
        groupEl.classList.add('addon-group-settings');
        groupEl.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom: 10px; border-bottom: 1px solid #eee; padding-bottom: 8px;">
                <input type="text" value="${group.name}" placeholder="Nome do Grupo (ex: Escolha o Molho)" 
                       onchange="updateAddonGroupProp('${group.id}', 'name', this.value)" style="flex:1; margin-right: 10px; font-weight: 600;">
                <button type="button" class="pill" style="background:#dc3545; color:white; padding:4px 8px;" onclick="removeAddonGroup('${group.id}')">Remover Grupo</button>
            </div>
            
            <div class="meta-addon-info">
                <strong>Configurações:</strong>
                <label style="margin-right:15px;">Max: <input type="number" value="${group.max}" min="1" style="width:50px; padding:4px; display:inline;" 
                       onchange="updateAddonGroupProp('${group.id}', 'max', parseInt(this.value))"></label>
                <label style="margin-right:15px;">Grátis: <input type="number" value="${group.free}" min="0" style="width:50px; padding:4px; display:inline;" 
                       onchange="updateAddonGroupProp('${group.id}', 'free', parseInt(this.value))"></label>
                <label>Obrigatório: <input type="checkbox" ${group.required ? 'checked' : ''} 
                       onchange="updateAddonGroupProp('${group.id}', 'required', this.checked)"></label>
            </div>
            
            <h5 style="margin-top:15px; margin-bottom: 8px;">Itens do Grupo:</h5>
            <div id="addonItemsList-${group.id}">
                ${((group.addons || [])).map(addon => `
                    <div class="addon-item-row">
                        <input type="text" value="${addon.name}" placeholder="Nome do Adicional" onchange="updateAddonItemProp('${group.id}', '${addon.id}', 'name', this.value)">
                        <input type="number" value="${addon.price}" step="0.01" placeholder="Preço" style="max-width:80px;" onchange="updateAddonItemProp('${group.id}', '${addon.id}', 'price', parseFloat(this.value))">
                        <button type="button" class="pill" style="background:#dc3545; color:white; padding:4px 8px;" onclick="removeAddonItem('${group.id}', '${addon.id}')">X</button>
                    </div>
                `).join('')}
            </div>
            <button type="button" class="pill" style="background:#e6ffe6; color:#28a745; margin-top:10px; border: 1px dashed #28a745;" onclick="addAddonItem('${group.id}')">+ Adicionar Opção</button>
        `;
        list.appendChild(groupEl);
    });
}

function addAddonGroup() {
    if (!addonManagerState) return;
    const newGroup = {
        id: Date.now().toString(),
        name: "Novo Grupo de Adicionais",
        max: 1,
        free: 0,
        required: false,
        addons: [
            { id: Date.now().toString() + 'a', name: 'Opção Padrão', price: 0.00 }
        ]
    };
    addonManagerState.addonGroups.push(newGroup);
    renderAddonGroups();
}

function removeAddonGroup(groupId) {
    if (!addonManagerState || !confirm("Tem certeza que deseja remover este grupo de adicionais?")) return;
    addonManagerState.addonGroups = ((addonManagerState.addonGroups || [])).filter(g => g.id !== groupId);
    renderAddonGroups();
}

function updateAddonGroupProp(groupId, prop, value) {
    const group = addonManagerState.addonGroups.find(g => g.id === groupId);
    if (group) {
        group[prop] = value;
        // Não precisa re-renderizar, mas é bom para garantir o estado
        // renderAddonGroups(); 
    }
}

function addAddonItem(groupId) {
    const group = addonManagerState.addonGroups.find(g => g.id === groupId);
    if (group) {
        group.addons.push({ id: Date.now().toString(), name: 'Nova Opção', price: 0.00 });
        renderAddonGroups();
    }
}

function removeAddonItem(groupId, addonId) {
    const group = addonManagerState.addonGroups.find(g => g.id === groupId);
    if (group && confirm("Tem certeza que deseja remover este adicional?")) {
        group.addons = ((group.addons || [])).filter(a => a.id !== addonId);
        renderAddonGroups();
    }
}

function updateAddonItemProp(groupId, addonId, prop, value) {
    const group = addonManagerState.addonGroups.find(g => g.id === groupId);
    const addon = group ? group.addons.find(a => a.id === addonId) : null;
    if (addon) {
        addon[prop] = value;
        // renderAddonGroups(); // Não precisa re-renderizar
    }
}

function saveAddonManagement(){
    if (!isAdmin || !addonManagerState) return;
    
    // Encontra o item no array principal e atualiza os grupos de adicionais
    const index = DATA.items.findIndex(i => i.id === addonManagerState.id);
    if(index !== -1){
        DATA.items[index].addonGroups = addonManagerState.addonGroups;
        saveMenuData();
        renderItems();
    }
    closeAddonManagementModal();
}

// --- Admin Panel Modal ---

function openAdminModal(tabId = 'orders'){
    if (!isAdmin) return;
    
    // Renderiza a tab correta
    showAdminTab(tabId);
    
    // Se for settings, carrega os dados atuais
    if (tabId === 'settings') {
        loadStoreSettings();
        renderDeliveryAreas();
    }
    
    document.querySelector("#adminModal").classList.add('open');
}

function closeAdminModal(){
    document.querySelector("#adminModal").classList.remove('open');
}

function showAdminTab(tabId) {
  // Oculta todos os painéis
  document.querySelectorAll('.admin-panel').forEach(p => p.classList.add('hidden'));
  
  // Mostra o painel correspondente
  const panel = document.getElementById(tabId + 'Panel');
  if (panel) {
    panel.classList.remove('hidden');
  } else {
    console.warn('Painel não encontrado:', tabId);
    return;
  }

  // Atualiza botão ativo
  document.querySelectorAll('.admin-tabs button').forEach(btn => btn.classList.remove('active'));
  const tabButton = document.getElementById('tab' + tabId.charAt(0).toUpperCase() + tabId.slice(1));
  if (tabButton) tabButton.classList.add('active');

  // Lógica de renderização
  if (tabId === 'menu') {
    renderAdminMenu();
  } else if (tabId === 'orders') {
    renderAdminOrders();
  } else if (tabId === 'sales') {
    window.renderAdminDashboard?.();
  } else if (tabId === 'customers') {
    window.renderCustomers?.();
    if (window.FiadoModule) window.FiadoModule.renderFiadoPanelIntoRoot();
  } else if (tabId === 'payments') {
    window.PaymentHub?.render();
  } else if (tabId === 'settings') {
    renderAdminSettings();
    // Carrega painel de avaliações
    if (typeof renderReviewsAdminPanel === 'function') {
      renderReviewsAdminPanel();
    }
    // Carrega painel de indicação
    if (typeof renderAdminReferralPanel === 'function') {
      renderAdminReferralPanel();
    }
    // Carrega painel de cashback
    if (window.CashbackModule) {
      const cc = document.getElementById('cashbackConfigContainer');
      if (cc) { cc.innerHTML = window.CashbackModule.renderConfigPanel(); window.CashbackModule.attachConfigHandlers(); }
    }
  } else if (tabId === 'pdv') {
    // 🔥 Aqui garantimos renderização segura
    if (typeof renderPDVTables === 'function') {
      renderPDVTables();
    }
  } else if (tabId === 'totems') {
    window.TotemModule?.renderAdmin();
  } else if (tabId === 'estoque') {
    window.EstoqueModule?.render();
  } else if (tabId === 'financeiro') {
    window.FinanceiroModule?.render();
  } else if (tabId === 'marketing') {
    window.MarketingModule?.render();
  }
}





const ORDER_STATUSES_LIST = [
  { id: 'pending', label: 'Em Análise', color: '#ff9800' },
  { id: 'in_production', label: 'Em produção', color: '#7fa6a0' }, // Status operacional
  { id: 'ready_for_delivery', label: 'Pronto para entrega', color: '#79aeb7' }, // Status operacional
  { id: 'out_for_delivery', label: 'Saiu para entrega', color: '#6d9ec1' }, // Status operacional
  { id: 'delivered', label: 'Concluído', color: '#4CAF50' }, // Status final
  { id: 'cancelled', label: 'Cancelar Pedido', color: '#F44336' } // Opção de cancelamento
];

// Mapeamento de status antigos para novos (para compatibilidade e lógica)
// 'accepted' será tratado como 'in_production'
const STATUS_MAP = {
    'accepted': 'in_production',
    'preparing': 'in_production', // Mapeia 'preparing' para 'in_production'
    'ready': 'ready_for_delivery', // Mapeia 'ready' para 'ready_for_delivery'
    'delivered': 'delivered',
    'pending': 'pending',
    'in_production': 'in_production',
    'ready_for_delivery': 'ready_for_delivery',
    'out_for_delivery': 'out_for_delivery',
    'delivering': 'out_for_delivery',
    'cancellation_requested': 'out_for_delivery',
    'cancelled': 'cancelled'
};

window.openStatusSelector = function(button, orderId) {
  // Remove qualquer seletor de status aberto
  document.querySelectorAll('.status-selector').forEach(s => s.remove());

  const selector = document.createElement('div');
  selector.className = 'status-selector';
  selector.style.position = 'absolute';
  selector.style.top = '100%';
  selector.style.left = '0';
  selector.style.zIndex = '10';
  selector.style.background = '#24211f';
  selector.style.border = '1px solid rgba(255,255,255,.16)';
  selector.style.borderRadius = '5px';
  selector.style.boxShadow = '0 10px 24px rgba(0,0,0,0.28)';
  selector.style.minWidth = '180px';
  selector.style.padding = '5px 0';

  // Filtra apenas os status que o usuário pode selecionar (Em Produção, Pronto para Entregar, Concluído, Cancelar)
  const selectableStatuses = ORDER_STATUSES_LIST.filter(s => s.id !== 'pending');

  selectableStatuses.forEach(status => {
    const item = document.createElement('div');
    item.textContent = status.label;
    item.style.padding = '9px 12px';
    item.style.cursor = 'pointer';
    item.style.color = '#eee5dd';
    item.style.fontWeight = '600';
    item.style.fontSize = '12px';
    item.onmouseover = () => item.style.background = 'rgba(255,255,255,.09)';
    item.onmouseout = () => item.style.background = 'transparent';
    item.onclick = (e) => {
      e.stopPropagation();
      handleStatusUpdate(orderId, status.id);
      selector.remove();
    };
    selector.appendChild(item);
  });

  button.parentNode.appendChild(selector);

  // Fecha o seletor se clicar fora
  function closeSelector(e) {
    if (!selector.contains(e.target) && e.target !== button) {
      selector.remove();
      document.removeEventListener('click', closeSelector);
    }
  }
  document.addEventListener('click', closeSelector);
}

window.openMotoboySelector = function(orderId, currentMotoboyId) {
  // Remove qualquer seletor de motoboy aberto
  document.querySelectorAll('.motoboy-selector').forEach(s => s.remove());

  const orderCard = document.querySelector(`.order-card[data-order-id="${orderId}"]`);
  if (!orderCard) return;

  const selector = document.createElement('div');
  selector.className = 'motoboy-selector';
  selector.style.position = 'absolute';
  selector.style.top = '100%';
  selector.style.left = '0';
  selector.style.zIndex = '10';
  selector.style.background = '#fff';
  selector.style.border = '1px solid #ccc';
  selector.style.borderRadius = '5px';
  selector.style.boxShadow = '0 2px 5px rgba(0,0,0,0.2)';
  selector.style.minWidth = '180px';
  selector.style.padding = '5px 0';

  // Opção para desvincular
  const unassignItem = document.createElement('div');
  unassignItem.textContent = '❌ Desvincular Motoboy';
  unassignItem.style.padding = '8px 12px';
  unassignItem.style.cursor = 'pointer';
  unassignItem.style.color = '#dc3545';
  unassignItem.onmouseover = () => unassignItem.style.background = '#fbe6e6';
  unassignItem.onmouseout = () => unassignItem.style.background = 'none';
  unassignItem.onclick = (e) => {
    e.stopPropagation();
    window._updateOrderMotoboy(orderId, null);
    selector.remove();
  };
  selector.appendChild(unassignItem);

  // Lista de motoboys conectados
  (motoboys || []).filter(isMotoboySelectable).forEach(motoboy => {
    const item = document.createElement('div');
    const isCurrent = motoboy.id === currentMotoboyId;
    item.textContent = (isCurrent ? '✅ ' : '') + motoboy.name;
    item.style.padding = '8px 12px';
    item.style.cursor = 'pointer';
    item.style.fontWeight = isCurrent ? 'bold' : 'normal';
    item.onmouseover = () => item.style.background = '#f0f0f0';
    item.onmouseout = () => item.style.background = 'none';
    item.onclick = (e) => {
      e.stopPropagation();
      window._updateOrderMotoboy(orderId, motoboy.id);
      selector.remove();
    };
    selector.appendChild(item);
  });

  if (!(motoboys || []).some(isMotoboySelectable)) {
    const empty = document.createElement('div');
    empty.textContent = 'Nenhum motoboy conectado no momento.';
    empty.style.cssText = 'padding:8px 12px;color:#777;font-size:12px;';
    selector.appendChild(empty);
  }

  // Adiciona o seletor ao botão que foi clicado
  const button = event.target.closest('button');
  if (button) {
    button.parentNode.appendChild(selector);
  } else {
    // Fallback: adiciona ao card
    orderCard.querySelector('.order-btns').appendChild(selector);
  }

  // Fecha o seletor se clicar fora
  function closeSelector(e) {
    if (!selector.contains(e.target) && e.target !== button) {
      selector.remove();
      document.removeEventListener('click', closeSelector);
    }
  }
  document.addEventListener('click', closeSelector);
}

window.handleStatusUpdate = function(orderId, newStatus) {
  // Encontra o pedido no array global 'orders'
  const orderIndex = orders.findIndex(o => o.id === orderId);
  if (orderIndex === -1) {
    alert('Pedido não encontrado.');
    return;
  }

  // 1. Chama a função global para atualizar o status no Firebase
  window.updateOrderStatus(orderId, newStatus)
    .then(() => {
      // 2. Atualiza o status no array local para re-renderização
      orders[orderIndex].status = newStatus;
      // 3. Re-renderiza o quadro Kanban para mover o card
      renderAdminOrders();
      // 4. Replica para Gestor Geral e Central de Clientes
      if(window.syncOrderStatusToGestorAndCRM)syncOrderStatusToGestorAndCRM(orderId,newStatus,orders[orderIndex]);
    })
    .catch(error => {
      console.error("Erro ao atualizar status:", error);
      alert("Falha ao atualizar o status do pedido.");
    });
}

function isInternalOrder(order) {
  if (!order) return false;
  const source = String(order.source || '').trim().toLowerCase();
  const serviceType = String(order.serviceType || '').trim().toLowerCase();
  const address = String(order.address || order.deliveryAddress || '').trim().toLowerCase();
  const userId = String(order.userId || '').trim().toLowerCase();
  return source === 'garcom'
    || source === 'pdv'
    || serviceType === 'mesa'
    || Boolean(order.tableId || order.pdvTable)
    || address.includes('(pdv)')
    || userId.startsWith('pdv_');
}
window.isInternalOrder = isInternalOrder;

function internalOrderDisplayName(order) {
  const tableId = order?.tableId ?? order?.pdvTable;
  if (order?.serviceType === 'mesa' || order?.source === 'garcom' || tableId) {
    return getPdvTableLabel(tableId, order?.tableName || order?.userName);
  }
  const labels = { balcao: 'Balcão', retirada: 'Retirada', delivery: 'Delivery' };
  const channel = labels[String(order?.serviceType || '').toLowerCase()] || 'Atendimento interno';
  return `PDV — ${channel}`;
}

function formatDeliveryCancellationDate(value) {
  const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString('pt-BR', {day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}) : 'Não informado';
}

const ORDER_ACCEPTANCE_TIMEOUT_MS = 5 * 60 * 1000;
let orderAcceptanceMonitorHandle = null;
function acceptanceValueToMs(value) {
  if (value?.toDate) return value.toDate().getTime();
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value > 1e12 ? value : value * 1000;
  const parsed = value ? new Date(value).getTime() : NaN;
  return Number.isFinite(parsed) ? parsed : NaN;
}
function isPendingAcceptanceOrder(order) {
  if (!order) return false;
  const normalized = STATUS_MAP?.[order.status] || order.status || 'pending';
  return normalized === 'pending' && !['accepted','rejected','expired'].includes(String(order.decisionStatus || '').toLowerCase());
}
function getOrderAcceptanceDeadline(order) {
  if (!isPendingAcceptanceOrder(order)) return null;
  const explicitDeadline = acceptanceValueToMs(order.acceptanceDeadlineAt);
  if (Number.isFinite(explicitDeadline)) return explicitDeadline;
  // Pedidos legados sem marcadores não podem ser expirados retroativamente.
  // Os fluxos de criação/confirmação devem gravar acceptanceStartedAt.
  const startedAt = acceptanceValueToMs(order.acceptanceStartedAt);
  return Number.isFinite(startedAt) ? startedAt + ORDER_ACCEPTANCE_TIMEOUT_MS : null;
}
function getOrderAcceptanceState(order, now = Date.now()) {
  const deadline = getOrderAcceptanceDeadline(order);
  if (!Number.isFinite(deadline)) return null;
  const remainingMs = deadline - now;
  return { deadline, remainingMs, expired: remainingMs <= 0, urgent: remainingMs <= 60 * 1000 };
}
function formatAcceptanceCountdown(remainingMs) {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
function updateAcceptanceCountdowns() {
  const now = Date.now();
  document.querySelectorAll('[data-acceptance-countdown]').forEach(node => {
    const orderId = node.getAttribute('data-acceptance-countdown');
    const order = (Array.isArray(window.orders) ? window.orders : orders || []).find(item => String(item.id) === String(orderId));
    if (!order || !isPendingAcceptanceOrder(order)) { node.remove(); return; }
    const state = getOrderAcceptanceState(order, now);
    if (!state) return;
    node.classList.toggle('urgent', state.urgent && !state.expired);
    node.classList.toggle('expired', state.expired);
    node.textContent = state.expired ? '⏳ Prazo encerrado — cancelando automaticamente' : `⏱️ Aceite em até ${formatAcceptanceCountdown(state.remainingMs)}`;
    const acceptButton = node.parentElement?.querySelector('.accept-order-btn');
    const rejectButton = node.parentElement?.querySelector('.reject-order-btn');
    if (acceptButton) acceptButton.disabled = state.expired;
    if (rejectButton) rejectButton.disabled = state.expired;
  });
}
async function expirePendingAcceptanceOrder(order) {
  if (!order || !isPendingAcceptanceOrder(order) || order.__acceptanceExpiryInFlight) return false;
  const state = getOrderAcceptanceState(order);
  if (!state?.expired) return false;
  order.__acceptanceExpiryInFlight = true;
  const changedAt = new Date().toISOString();
  const reason = 'O pedido foi cancelado automaticamente porque a loja não confirmou o aceite em cinco minutos.';
  const patch = {
    status: 'cancelled',
    decisionStatus: 'expired',
    rejectionReason: reason,
    acceptanceExpiredAt: changedAt,
    expiredAt: changedAt,
    updatedAt: changedAt,
    customerNotification: { type:'order_expired', title:'Pedido cancelado', message:reason, createdAt:changedAt, read:false }
  };
  if (isPaymentApproved(order)) {
    patch.status = 'rejected';
    patch.paymentStatus = 'refund_pending';
    patch.payment = { ...(order.payment || {}), status:'refund_pending', refundIdempotencyKey: order.payment?.refundIdempotencyKey || `refund-${order.id}` };
  } else {
    patch.paymentStatus = order.paymentStatus === 'awaiting_payment' ? 'expired' : (order.paymentStatus || 'expired');
    patch.payment = { ...(order.payment || {}), status: patch.paymentStatus };
    patch.cancellationReason = 'pix_expired';
  }
  try {
    if (typeof window.updateDoc !== 'function' || typeof window.doc !== 'function' || !window.db) throw new Error('Firebase indisponível para cancelar o pedido.');
    await window.updateDoc(window.doc(window.db, 'orders', String(order.id)), patch);
    if (isPaymentApproved(order)) {
      try {
        const result = await requestOrderRefund({ ...order, ...patch }, reason);
        const refundPatch = result.paymentStatus === 'refunded' ? { paymentStatus:'refunded', 'payment.status':'refunded', 'payment.refundId':result.refundId || patch.payment.refundIdempotencyKey, 'payment.refundedAt':new Date().toISOString(), updatedAt:new Date().toISOString() } : { paymentStatus:'refund_failed', 'payment.status':'refund_failed', 'payment.refundError':'O Mercado Pago não confirmou o estorno.', 'payment.refundFailedAt':new Date().toISOString(), updatedAt:new Date().toISOString() };
        await window.updateDoc(window.doc(window.db, 'orders', String(order.id)), refundPatch); Object.assign(patch, refundPatch);
      } catch (error) {
        const refundPatch = { paymentStatus:'refund_failed', 'payment.status':'refund_failed', 'payment.refundError':String(error.message || 'Falha no estorno').slice(0,500), 'payment.refundFailedAt':new Date().toISOString(), updatedAt:new Date().toISOString() };
        await window.updateDoc(window.doc(window.db, 'orders', String(order.id)), refundPatch).catch(() => {}); Object.assign(patch, refundPatch);
      }
    }
    Object.assign(order, patch);
    delete order.__acceptanceExpiryInFlight;
    let pendingOrders = [];
    try { pendingOrders = JSON.parse(localStorage.getItem('pendingOrders') || '[]'); } catch (_) { pendingOrders = []; }
    localStorage.setItem('pendingOrders', JSON.stringify(pendingOrders.filter(id => String(id) !== String(order.id))));
    renderAdminOrders();
    return true;
  } catch (error) {
    order.__acceptanceExpiryInFlight = false;
    order.__acceptanceExpiryError = 'Não foi possível cancelar automaticamente. Verifique a conexão.';
    console.error('Falha ao cancelar pedido por prazo de aceite:', error);
    updateAcceptanceCountdowns();
    return false;
  }
}
function stopPendingAcceptanceMonitor() {
  if (orderAcceptanceMonitorHandle) {
    window.clearInterval(orderAcceptanceMonitorHandle);
    orderAcceptanceMonitorHandle = null;
  }
}
function startPendingAcceptanceMonitor() {
  if (!isAdmin || orderAcceptanceMonitorHandle) return;
  orderAcceptanceMonitorHandle = window.setInterval(() => {
    if (!isAdmin) {
      window.clearInterval(orderAcceptanceMonitorHandle);
      orderAcceptanceMonitorHandle = null;
      return;
    }
    updateAcceptanceCountdowns();
    (Array.isArray(window.orders) ? window.orders : orders || []).filter(isPendingAcceptanceOrder).forEach(order => {
      if (getOrderAcceptanceState(order)?.expired) expirePendingAcceptanceOrder(order);
    });
  }, 1000);
  updateAcceptanceCountdowns();
}
function compactOrderAddress(order) {
  const raw = String(order?.address || order?.deliveryAddress || '').trim();
  if (!raw) return 'N/A';
  const base = String(order?.deliveryAddressBase || '').trim();
  const source = base || raw;
  const street = source.split(',')[0].trim() || source;
  const number = String(order?.deliveryHouseNumber || order?.houseNumber || '').trim()
    || (raw.match(/(?:,|\bn[º°o]?|\bnúmero)\s*([0-9]+[A-Za-z-]*)/i)?.[1] || '');
  const cep = raw.match(/\b[0-9]{5}-?[0-9]{3}\b/)?.[0] || '';
  return `${street}${number ? `, nº ${number}` : ''}${cep ? ` · CEP ${cep}` : ''}`;
}

function renderAdminOrders(){
  const colPending = document.getElementById("col_pending");
  const colInProduction = document.getElementById("col_in_production"); // Novo ID
  const colReadyForDelivery = document.getElementById("col_ready_for_delivery"); // Novo ID
    const colDelivered = document.getElementById("col_delivered");
  const liveOrders = Array.isArray(window.orders) ? window.orders : (orders || []);
  colPending.innerHTML = `<div class='kanban-title'>🟧 Em análise</div>`;

  colInProduction.innerHTML = `<div class='kanban-title'>🟨 Em produção</div>`;
  colReadyForDelivery.innerHTML = `<div class='kanban-title'>🟦 Pronto para entrega</div>`;
  colDelivered.innerHTML = `<div class='kanban-title'>✔️ Entregues</div>`;

  liveOrders.forEach(order => {
    // Pagamentos online só entram no Kanban após confirmação real do provedor.
    if (!isOperationalOrder(order)) return;
    // Normaliza o status para os novos IDs, tratando 'accepted' como 'in_production'
    const normalizedStatus = STATUS_MAP[order.status] || order.status;
    const cancellationRequested = order.cancellationRequest?.status === 'requested';

    const div=document.createElement("div");
    const internalOrder = isInternalOrder(order);
    div.className="order-card";
    div.dataset.orderId = order.id;
    div.dataset.orderOrigin = internalOrder ? 'internal' : 'delivery';
    div.style.cursor="pointer";

    let itemsHTML = (order.items || []).map(item => {
        let itemStr = `<b>${item.qty}x ${item.name}</b> (${formatBRL(item.totalPrice / item.qty)})`;
        if (item.addons && item.addons.length > 0) {
            itemStr += item.addons.map(a => `<br>+ ${a.qty}x ${a.name}`).join('');
        }
        return itemStr;
    }).join('<br>');
    let paymentDisplay = order.paymentMethod;
    if (order.paymentMethod === 'Dinheiro' && order.change) {
        paymentDisplay += ` (Troco: ${formatBRL(order.change)})`;
    } else if (order.paymentMethod === 'Débito') {
        paymentDisplay = 'Débito';
    } else if (order.paymentMethod === 'Crédito') {
        paymentDisplay = 'Crédito';
    } else if (order.paymentMethod === 'PIX') {
        paymentDisplay = 'PIX';
    }
    
    let totalDisplay = formatBRL(order.total);
    const deliveryAreaDisplay = String(order.deliveryAreaName || order.deliveryArea || order.neighborhood || '').trim() || 'N/A';
    const deliveryFeeDisplay = formatBRL(Number(order.deliveryFee) || 0);
    const isTableOrder = order.serviceType === 'mesa' || order.source === 'garcom' || Boolean(order.tableId || order.pdvTable);
    const displayClientName = internalOrder ? internalOrderDisplayName(order) : (isTableOrder ? getPdvTableLabel(order.tableId ?? order.pdvTable, order.tableName || order.userName) : (order.userName || 'N/A'));
    
    let discountInfo = '';
    if (order.discount && order.discount > 0) {
      discountInfo = `<b>Desconto (${order.couponCode}):</b> <span style="color:#28a745;">- ${formatBRL(order.discount)}</span><br>`;
    }
    
    // NOVO: Exibe o tempo de preparo e ETA
    let preparationInfo = '';
    let decisionHTML = '';
    const paymentState = String(order.paymentStatus || order.payment?.status || '').toLowerCase();
    const paymentInfo = order.payment?.requiresOnlineConfirmation
      ? `<div class="payment-order-state ${paymentState === 'paid' ? 'paid' : paymentState.includes('refund') ? 'refund' : 'waiting'}"><b>Pagamento:</b> ${paymentState === 'paid' ? 'Confirmado' : paymentState === 'refund_pending' ? 'Estorno pendente' : paymentState === 'refunded' ? 'Estornado' : 'Aguardando confirmação'} · ${escapeOrderText(order.payment?.providerLabel || order.payment?.provider || 'Gateway')}</div>`
      : '';
    if (normalizedStatus === 'awaiting_payment') {
      decisionHTML = `<div class="payment-waiting-note">Aguardando confirmação do pagamento pelo gateway. Este pedido ainda não pode ser aceito pela loja.</div>`;
    } else if (normalizedStatus === 'pending') {
      const acceptanceState = getOrderAcceptanceState(order);
      const acceptanceText = acceptanceState?.expired ? '⏳ Prazo encerrado — cancelando automaticamente' : acceptanceState ? `⏱️ Aceite em até ${formatAcceptanceCountdown(acceptanceState.remainingMs)}` : '⏱️ Prazo de aceite não iniciado para este pedido';
      const acceptanceClass = acceptanceState?.expired ? ' expired' : acceptanceState?.urgent ? ' urgent' : acceptanceState ? '' : ' not-started';
      const acceptanceDisabled = acceptanceState?.expired ? ' disabled' : '';
      const acceptanceCountdown = acceptanceState
        ? `<div class="acceptance-countdown${acceptanceClass}" data-acceptance-countdown="${escapeOrderText(order.id)}" aria-live="polite">${acceptanceText}</div>`
        : `<div class="acceptance-countdown${acceptanceClass}" aria-live="polite">${acceptanceText}</div>`;
      decisionHTML = `
        <div class="decision-actions">
          <span class="decision-label">Ação necessária · confirmar este pedido</span>
          ${acceptanceCountdown}
          <button type="button" class="accept-order-btn"${acceptanceDisabled} onclick='event.stopPropagation(); handleStatusUpdate("${escapeOrderText(order.id)}", "in_production")'>✓ Aceitar pedido</button>
          <button type="button" class="reject-order-btn"${acceptanceDisabled} onclick='event.stopPropagation(); openRejectOrderModal("${escapeOrderText(order.id)}")'>× Recusar pedido</button>
        </div>`;
    } else if (order.decisionStatus === 'accepted') {
      decisionHTML = `<div class="order-customer-alert">✓ Aceito pela loja · ${order.acceptedAt ? new Date(order.acceptedAt).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}) : 'agora'}</div>`;
    }
    if (order.preparationTime && order.estimatedReadyTime) {
      const readyTime = new Date(order.estimatedReadyTime);
      const formattedTime = readyTime.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      const now = new Date();
      const minutesRemaining = Math.max(0, Math.floor((readyTime - now) / 60000));
      
      preparationInfo = `
        <div class="preparation-info" style="background: #fff7e6; padding: 8px; border-radius: 6px; margin: 8px 0; border-left: 3px solid #ff9800;">
          <b style="color: #ff9800;">⏱️ Tempo de Preparo:</b> ${order.preparationTime} min<br>
          <span style="font-size: 12px; color: #663300;">Pronto às: ${formattedTime} (${minutesRemaining > 0 ? `faltam ${minutesRemaining} min` : 'já deveria estar pronto'})</span>
        </div>
      `;
    }

    const internalOrderInfo = internalOrder
      ? `<b>Atendimento:</b> ${escapeOrderText(displayClientName)}<br><b>Origem:</b> ${escapeOrderText(order.source === 'garcom' ? 'Garçom' : 'PDV')}<br>`
      : `<b>Cliente:</b> ${escapeOrderText(displayClientName)}<br><b>Endereço:</b> ${escapeOrderText(compactOrderAddress(order))}<br><b>Área de Entrega:</b> ${escapeOrderText(deliveryAreaDisplay)}<br><b>Taxa de Entrega:</b> ${deliveryFeeDisplay}<br>`;
    const operationalControls = internalOrder
      ? `<span class="internal-order-badge" style="display:inline-flex;align-items:center;padding:5px 8px;border:1px solid rgba(217,154,104,.38);border-radius:5px;color:#9a603f;background:rgba(217,154,104,.1);font-size:11px;">${escapeOrderText(order.source === 'garcom' ? '🍽️ Pedido do salão' : '▣ Pedido do PDV')}</span>`
      : (normalizedStatus === 'ready_for_delivery' ? `
            <div class="motoboy-select-wrapper" style="display:flex; flex:1 1 100%; min-width:0; flex-wrap:wrap; gap:5px; margin-right:0;">
              <select class="pill motoboy-select" aria-label="Selecionar motoboy da loja" onclick="event.stopPropagation()" onchange="event.stopPropagation(); window._updateOrderMotoboy && window._updateOrderMotoboy('${order.id}', this.value)" style="width:min(100%, 150px); max-width:150px; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:5px 6px; border:1px solid #03a9f4; border-radius:5px; cursor:pointer; background:#fff; color:#03a9f4; font-size:10px;">
                <option value="">— Selecionar motoboy —</option>
                ${(motoboys||[]).filter(isMotoboySelectable).map(m => `<option value="${m.id}" ${order.motoboyId === m.id ? 'selected' : ''}>${m.name} · ${automaticMotoboyStatus(m) === 'entrega' ? 'Em entrega' : 'Disponível'}</option>`).join('') || '<option value="" disabled>Nenhum motoboy da loja conectado</option>'}
              </select>
              <button type="button" class="pill partner-motoboy-search" title="Buscar motoboy" onclick="event.stopPropagation(); window.openPartnerMotoboyPicker && window.openPartnerMotoboyPicker('${order.id}')">Buscar motoboy</button>
            </div>` : order.motoboyName ? `<span class="order-motoboy-assigned" style="display:inline-flex;align-items:center;padding:5px 8px;border:1px solid rgba(90,160,120,.35);border-radius:5px;color:#3f8059;background:rgba(90,160,120,.08);font-size:11px;">🏍️ ${escapeOrderText(order.motoboyName)} em entrega</span>` : '');
    const storeChatControl = !internalOrder && order.userId ? `<button type='button' class='order-chat-admin-btn order-icon-btn' aria-label='Abrir chat do pedido' title='Chat do pedido' data-order-chat-open='1' data-order-chat-id='${escapeOrderText(order.id)}' data-order-chat-role='store' onclick='event.stopPropagation()'>💬</button>` : '';
    const timelineControl = '';
    const cancellationReview = !internalOrder && cancellationRequested ? `<div class="delivery-cancellation-review"><strong>Solicitação de cancelamento em análise</strong><small>Motivo: ${escapeOrderText(order.cancellationRequest.reasonLabel || order.cancellationRequest.reason || 'Não informado')} · Solicitado por ${escapeOrderText(order.cancellationRequest.motoboyName || order.motoboyName || 'Motoboy')} em ${escapeOrderText(formatDeliveryCancellationDate(order.cancellationRequest.requestedAt))}</small>${order.cancellationRequest.details ? `<small>Detalhes: ${escapeOrderText(order.cancellationRequest.details)}</small>` : ''}<div class="delivery-cancellation-review-actions"><button type="button" class="approve" onclick='event.stopPropagation(); window.approveDeliveryCancellation && window.approveDeliveryCancellation("${order.id}")'>Aprovar cancelamento</button><button type="button" class="keep" onclick='event.stopPropagation(); window.rejectDeliveryCancellation && window.rejectDeliveryCancellation("${order.id}")'>Manter entrega ativa</button></div></div>` : '';

    const adminMapId = window.liveDeliveryMapDomId ? window.liveDeliveryMapDomId('admin', order.id) : `live-delivery-map-admin-${String(order.id).replace(/[^a-z0-9_-]/gi, '')}`;
    const adminLiveMapMarkup = !internalOrder && (normalizedStatus === 'out_for_delivery' || cancellationRequested) && order.motoboyId
      ? `<section class="live-delivery-map-panel admin" data-live-map-panel="1"><div class="live-delivery-map-head"><strong>Localização da entrega</strong><div class="live-delivery-map-head-meta"><span>${order.locationSharing === 'active' ? 'Compartilhamento ativo' : 'Aguardando localização'}</span><div class="live-delivery-map-head-actions"><button type="button" class="live-map-control live-map-expand" data-live-map-toggle="expand" data-live-map-target="${escapeOrderText(adminMapId)}" aria-label="Abrir mapa em tela cheia">Tela cheia</button><button type="button" class="live-map-control live-map-minimize" data-live-map-toggle="minimize" data-live-map-target="${escapeOrderText(adminMapId)}" aria-label="Minimizar mapa">Fechar</button></div></div></div><div id="${escapeOrderText(adminMapId)}" class="live-delivery-map-canvas" data-live-map-order="${escapeOrderText(order.id)}" data-live-map-audience="admin"></div><div class="live-delivery-map-status" data-live-map-status>${order.locationSharing === 'active' ? 'Carregando a posição do motoboy.' : 'O motoboy aceitou sem compartilhar a localização.'}</div><div class="live-delivery-map-legend"><span class="store"><i></i>Loja</span><span class="customer"><i></i>Destino</span><span class="rider"><i></i>Motoboy</span></div></section>`
      : '';

    let detailsHTML = `
      <div class='order-details' style='margin-top:8px;font-size:13px;color:#444;'>
        ${internalOrderInfo}
        ${!internalOrder ? '' : `<b>Pagamento:</b> ${escapeOrderText(paymentDisplay || 'Não informado')}<br>`}
        ${discountInfo}
        ${paymentInfo}
        <b>Total:</b> ${totalDisplay}<br>
        ${preparationInfo}
        ${decisionHTML}
        ${cancellationReview}
        <hr style="border: 0; border-top: 1px dashed #ccc; margin: 5px 0;">
        ${itemsHTML}
        <hr style="border: 0; border-top: 1px dashed #ccc; margin: 5px 0;">
        <div class='order-btns' style='display:flex; gap: 5px; flex-wrap: wrap; position: relative;'>
          <!-- Botão 'Atualizar Status' -->
          <button type='button' class='status-update-btn' aria-label='Atualizar status do pedido' title='Atualizar status do pedido' onclick='event.stopPropagation(); openStatusSelector(this, "${order.id}")'>Atualizar status</button>
          ${operationalControls}
          <button type='button' class='print-order-btn order-icon-btn' aria-label='Imprimir pedido' title='Imprimir pedido' style='background:#4caf50;color:#fff; padding:5px 8px; border:none; border-radius:5px; cursor:pointer;' onclick='event.stopPropagation(); printOrder("${order.id}")'>🖨️</button>
          ${storeChatControl}
          ${timelineControl}
        </div>
        ${adminLiveMapMarkup}
      </div>`;

    const isAlreadyExpanded = window.__expandedOrders && window.__expandedOrders.has(order.id);
    const isDeliveryOrder = !internalOrder;
    const hasLiveTracking = isDeliveryOrder && (normalizedStatus === 'out_for_delivery' || cancellationRequested) && order.motoboyId;
    const statusLabelMap = {pending:'Em análise',in_production:'Em produção',ready_for_delivery:'Pronto p/ entrega',out_for_delivery:'Saiu p/ entrega',delivered:'Entregue',awaiting_payment:'Aguard. pagamento'};
    const compactStatusLabel = statusLabelMap[normalizedStatus] || normalizedStatus || '—';
    const compactStatusClass = normalizedStatus === 'pending' ? 'new' : (normalizedStatus === 'in_production' ? 'in_production' : (normalizedStatus === 'delivered' ? 'delivered' : (['ready_for_delivery','out_for_delivery'].includes(normalizedStatus) ? 'ready' : 'pending')));

    div.innerHTML=`<div class='order-card-header'>
        <span>Pedido #${order.id.substring(0,7)} · ${escapeOrderText(displayClientName)}</span>
        <span>${formatBRL(order.total)}</span>
      </div>
      <div class='order-card-compact'>
        <span class='order-compact-badge'>💰 ${escapeOrderText(paymentDisplay || 'N/A')}</span>
        <span class='order-compact-status-badge ${compactStatusClass}'>${compactStatusLabel}</span>
        ${hasLiveTracking ? `<button type='button' class='order-track-btn' onclick='event.stopPropagation(); window.trackOrderLive("${order.id}")'>📍 Acompanhar pedido</button>` : ''}
        <button type='button' class='order-expand-btn' data-expand-order='${order.id}' onclick='event.stopPropagation(); window.toggleOrderExpand("${order.id}")'>${isAlreadyExpanded ? '▲ Saber menos' : '▶ Saber mais'}</button>
      </div>
      <div class='order-card-expanded' style='display:${isAlreadyExpanded ? 'block' : 'none'}' data-expanded-details='${order.id}'>
        ${detailsHTML}
      </div>
    `;

    

    if(normalizedStatus==="pending" || normalizedStatus==="awaiting_payment") colPending.appendChild(div);
    else if(normalizedStatus==="in_production" || order.status==="accepted") colInProduction.appendChild(div);
    else if(normalizedStatus==="ready_for_delivery" || normalizedStatus==="out_for_delivery" || normalizedStatus==="cancellation_requested") colReadyForDelivery.appendChild(div);
    else if(normalizedStatus==="delivered") colDelivered.appendChild(div);
    // Pedidos cancelados não são exibidos no Kanban
  });

  const columnDefinitions = [
    ['pending', colPending],
    ['in_production', colInProduction],
    ['ready_for_delivery', colReadyForDelivery],
    ['delivered', colDelivered]
  ];
  columnDefinitions.forEach(([columnKey, column]) => {
    if (columnKey !== 'delivered') return;
    const footer = document.createElement('div');
    footer.className = 'orders-load-more-wrap';
    footer.dataset.ordersMore = columnKey;
    const count = column.querySelectorAll('.order-card').length;
    if (adminOrdersHistoryLoading) {
      footer.innerHTML = `<span class="orders-load-more-loading">Carregando mais pedidos…</span>`;
    } else if (adminOrdersHistoryError) {
      footer.innerHTML = `<button type="button" class="orders-load-more-btn" onclick="window.loadMoreAdminOrders()">↻ Tentar novamente</button><small class="orders-load-more-note">Não foi possível carregar a próxima página.</small>`;
    } else if (adminOrdersHistoryHasMore) {
      footer.innerHTML = `<button type="button" class="orders-load-more-btn" onclick="window.loadMoreAdminOrders()">＋ Carregar mais pedidos</button><small class="orders-load-more-note">${count} exibidos nesta etapa · histórico sob demanda</small>`;
    } else {
      footer.innerHTML = `<span class="orders-load-more-end">✓ Histórico completo nesta sessão</span><small class="orders-load-more-note">${count} exibidos nesta etapa</small>`;
    }
    column.appendChild(footer);
  });

  const historySummary = document.getElementById('ordersHistorySummary');
  if (historySummary) {
    const loaded = liveOrders.length;
    historySummary.textContent = adminOrdersHistoryLoading
      ? `Exibindo ${loaded} pedidos carregados · buscando a próxima página…`
      : adminOrdersHistoryError
        ? `Exibindo ${loaded} pedidos carregados · houve uma falha ao buscar mais histórico.`
        : adminOrdersHistoryHasMore
          ? `Exibindo ${loaded} pedidos carregados · os pedidos mais antigos permanecem no Firebase até você clicar em “Carregar mais pedidos”.`
          : `Exibindo ${loaded} pedidos · histórico carregado até o fim desta sessão.`;
    }
    if (isAdmin) {
       startPendingAcceptanceMonitor();
       window.setTimeout(() => window.loadAllAdminOrders?.(), 180);
   }
 window.setTimeout(() => window.refreshLiveDeliveryMaps?.(), 0);
    window.restoreLiveMapFullscreenState?.();
}
window.renderAdminOrders = renderAdminOrders;


window.loadAllAdminOrders = async function loadAllAdminOrders() {
  if (!isAdmin || adminOrdersBackgroundLoading || !adminOrdersHistoryHasMore || !adminOrdersHistoryCursor) return false;
  adminOrdersBackgroundLoading = true;
  try {
    while (adminOrdersHistoryHasMore && adminOrdersHistoryCursor) {
      const before = adminOrdersHistoryPage.length;
      const loaded = await window.loadMoreAdminOrders();
      if (!loaded || adminOrdersHistoryPage.length === before) break;
      await new Promise(resolve => setTimeout(resolve, 120));
    }
    return true;
  } finally {
    adminOrdersBackgroundLoading = false;
  }
};

window.loadMoreAdminOrders = async function loadMoreAdminOrders() {
  if (adminOrdersHistoryLoading || !adminOrdersHistoryHasMore || !adminOrdersHistoryCursor) return false;
  if (typeof getDocs !== 'function' || typeof startAfter !== 'function') {
    adminOrdersHistoryError = 'Paginação indisponível.';
    renderAdminOrders();
    return false;
  }
  adminOrdersHistoryLoading = true;
  adminOrdersHistoryError = '';
  renderAdminOrders();
  try {
    const nextQuery = query(
      ordersCollectionRef,
      orderBy('createdAt', 'desc'),
      startAfter(adminOrdersHistoryCursor),
      limit(ADMIN_ORDERS_HISTORY_PAGE_SIZE)
    );
    const snapshot = await getDocs(nextQuery);
    const nextPage = (snapshot.docs || []).map(doc => ({ id: doc.id, ...doc.data() }));
    const existingIds = new Set([...adminOrdersLivePage, ...adminOrdersHistoryPage].map(order => String(order.id)));
    adminOrdersHistoryPage = [...adminOrdersHistoryPage, ...nextPage.filter(order => !existingIds.has(String(order.id)))];
    adminOrdersHistoryCursor = snapshot.docs?.[snapshot.docs.length - 1] || adminOrdersHistoryCursor;
    adminOrdersHistoryHasMore = (snapshot.docs || []).length === ADMIN_ORDERS_HISTORY_PAGE_SIZE;
    adminOrdersHistoryError = '';
    orders = mergeAdminOrdersPages(adminOrdersLivePage, adminOrdersHistoryPage);
    window.orders = orders;
    window.__ordersVersion = (window.__ordersVersion || 0) + 1;
    renderAdminOrders();
    window.renderAdminDashboard?.();
    return nextPage.length > 0;
  } catch (error) {
    console.error('Erro ao carregar mais pedidos:', error);
    adminOrdersHistoryError = 'Não foi possível carregar mais pedidos.';
    renderAdminOrders();
    return false;
  } finally {
    adminOrdersHistoryLoading = false;
    if (document.querySelector('#adminModal')?.classList.contains('open')) renderAdminOrders();
  }
};

// === CONTROLE DE EXPANDIR/RECOLHER CARDS DO KANBAN ===
window.__expandedOrders = window.__expandedOrders || new Set();

window.toggleOrderExpand = function(orderId) {
  const expanded = document.querySelector('[data-expanded-details="' + orderId + '"]');
  const btn = document.querySelector('[data-expand-order="' + orderId + '"]');
  if (!expanded) return;
  if (expanded.style.display === 'none') {
    expanded.style.display = 'block';
    window.__expandedOrders.add(orderId);
    if (btn) btn.textContent = '▲ Saber menos';
  } else {
    expanded.style.display = 'none';
    window.__expandedOrders.delete(orderId);
    if (btn) btn.textContent = '▶ Saber mais';
  }
};

window.trackOrderLive = function(orderId) {
  // Primeiro expande o card
  const expanded = document.querySelector('[data-expanded-details="' + orderId + '"]');
  if (expanded && expanded.style.display === 'none') {
    window.toggleOrderExpand(orderId);
  }
  // Rola até o mapa e destaca
  setTimeout(() => {
    const mapCanvas = document.querySelector('[data-live-map-order="' + orderId + '"][data-live-map-audience="admin"]');
    if (mapCanvas) {
      mapCanvas.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const panel = mapCanvas.closest('.live-delivery-map-panel');
      if (panel) {
        panel.style.transition = 'box-shadow 0.3s ease';
        panel.style.boxShadow = '0 0 0 3px #ff5a1f, 0 4px 20px rgba(255,90,31,0.3)';
        setTimeout(() => { panel.style.boxShadow = ''; }, 2500);
      }
      window.refreshLiveDeliveryMaps?.();
    }
  }, 200);
};



window.filterOrdersByPeriod = function(orders, period) {
  const now = new Date();
  let startDate;

  switch (period) {
    case 'day':
      startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      break;
    case 'week':
      // Começa no domingo (0)
      const dayOfWeek = now.getDay();
      startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek);
      startDate.setHours(0, 0, 0, 0);
      break;
    case 'month':
      startDate = new Date(now.getFullYear(), now.getMonth(), 1);
      break;
    case 'custom':
      const startInput = document.getElementById('startDate');
      const endInput = document.getElementById('endDate');
      
      if (!startInput.value || !endInput.value) {
        alert('Por favor, selecione as datas de início e fim para o filtro personalizado.');
        return []; // Retorna lista vazia se as datas não estiverem preenchidas
      }
      
      // Converte as strings de data para objetos Date
      const customStart = new Date(startInput.value + 'T00:00:00');
      const customEnd = new Date(endInput.value + 'T23:59:59'); // Inclui o dia final
      
      return orders.filter(order => {
        const orderDate = new Date(order.createdAt);
        return orderDate >= customStart && orderDate <= customEnd;
      });
    case 'total':
    default:
      // Não filtra, retorna todos os pedidos
      return orders;
  }

  return orders.filter(order => {
    const orderDate = new Date(order.createdAt);
    return orderDate >= startDate;
  });
}

window.calculateDailySales = function() {
  const salesByDay = {}; // { 'YYYY-MM-DD': total }
  
  // Filtra apenas pedidos entregues
  const deliveredOrders = ((orders || [])).filter(o => o.status === 'delivered');
  
  ((deliveredOrders || [])).forEach(order => {
    // O createdAt é um timestamp do Firebase, convertemos para objeto Date
    const date = new Date(order.createdAt);
    // Formata a data para o formato 'YYYY-MM-DD'
    const dateKey = date.toISOString().split('T')[0];
    
    // O total do pedido já inclui subtotal e taxa de entrega
    const total = order.total || 0; 
    
    salesByDay[dateKey] = (salesByDay[dateKey] || 0) + total;
  });
  
  // Prepara os dados para o Chart.js (últimos 7 dias)
  const chartData = { labels: [], data: [] };
  const today = new Date();
  
  for (let i = 6; i >= 0; i--) {
    const date = new Date(today);
    date.setDate(today.getDate() - i);
    const dateKey = date.toISOString().split('T')[0];
    
    // Rótulo: Dia da Semana (DD/MM)
    const dayOfWeek = date.toLocaleDateString('pt-BR', { weekday: 'short' });
    const dayMonth = date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    const label = `${dayOfWeek} (${dayMonth})`;
    
    const sales = salesByDay[dateKey] || 0;
    
    chartData.labels.push(label);
    chartData.data.push(sales);
  }
  
  return chartData;
}

window.renderSalesMetrics = function() {
  // 1. Filtra pedidos entregues
  const allDeliveredOrders = ((orders || [])).filter(o => o.status === 'delivered');
  
  // Filtra os pedidos pelo período selecionado
  const filteredOrders = filterOrdersByPeriod(allDeliveredOrders, currentSalesPeriod);
  
  // Calcula métricas com base nos pedidos filtrados
  const totalSales = filteredOrders.reduce((sum, order) => sum + (order.total || 0), 0);
  const totalCount = filteredOrders.length;
  const avgTicket = totalCount > 0 ? totalSales / totalCount : 0;

  // 2. Calcula Top Produtos
  const productSales = {};
  filteredOrders.forEach(order => {
    (order.items || []).forEach(item => {
      const name = item.name;
      productSales[name] = (productSales[name] || 0) + item.qty;
    });
  });
  const topProducts = Object.entries(productSales)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 10);

  // 3. Calcula Formas de Pagamento
  const paymentCounts = {};
  filteredOrders.forEach(order => {
    const method = order.paymentMethod || 'Outro';
    paymentCounts[method] = (paymentCounts[method] || 0) + 1;
  });
  const totalPayments = Object.values(paymentCounts).reduce((sum, count) => sum + count, 0);
  const paymentStats = Object.entries(paymentCounts).map(([method, count]) => ({
    method,
    count,
    percentage: totalPayments > 0 ? (count / totalPayments) * 100 : 0
  }));

  // 4. Calcula Performance por Área de Entrega
  const areaStats = {};
  filteredOrders.forEach(order => {
    const area = order.deliveryAreaName || 'Retirada/Local';
    areaStats[area] = areaStats[area] || { count: 0, total: 0 };
    areaStats[area].count += 1;
    areaStats[area].total += (order.total || 0);
  });
  const topArea = Object.entries(areaStats).sort(([, a], [, b]) => b.count - a.count)[0];

  // NOVO: 4.6. Calcula Relatório de Motoboys
  const motoboyStats = {};
  filteredOrders.forEach(order => {
    if (order.motoboyId && order.motoboyName) {
      const id = order.motoboyId;
      const name = order.motoboyName;
      const total = order.total || 0;

      if (!motoboyStats[id]) {
        motoboyStats[id] = { name: name, count: 0, total: 0 };
      }
      motoboyStats[id].count += 1;
      motoboyStats[id].total += total;
    }
  });

  const motoboyReport = Object.values(motoboyStats)
    .map(m => ({ ...m, avg: m.count > 0 ? m.total / m.count : 0 }))
    .sort((a, b) => b.count - a.count); // Ordena por total de entregas

  // NOVO: 4.5. Calcula Top Clientes
  const customerStats = {};
  filteredOrders.forEach(order => {
    const customerId = order.userId || 'cliente_anonimo';
    const customerName = order.userName || 'Cliente Anônimo';
    if (!customerStats[customerId]) {
      customerStats[customerId] = { name: customerName, count: 0, total: 0 };
    }
    customerStats[customerId].count += 1;
    customerStats[customerId].total += (order.total || 0);
  });

  const topCustomers = Object.values(customerStats)
    .map(c => ({ ...c, avg: c.count > 0 ? c.total / c.count : 0 }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 10);

  // 5. Renderiza Cards
  const cardCount = document.getElementById('cardCount');
  if (cardCount) cardCount.textContent = totalCount;
  const cardAvg = document.getElementById('cardAvg');
  if (cardAvg) cardAvg.textContent = formatBRL(avgTicket);
  const cardRevenue = document.getElementById('cardRevenue');
  if (cardRevenue) cardRevenue.textContent = formatBRL(totalSales); // Total de Vendas (Corrigido o ID)
  const cardTopArea = document.getElementById('cardTopArea');
  if (cardTopArea) cardTopArea.textContent = topArea ? topArea[0] : 'N/A';

  // NOVO: 5.6. Renderiza Tabela Relatório de Motoboys
  const tableMotoboyReportBody = document.querySelector('#tableMotoboyReport tbody');
  if (tableMotoboyReportBody) {
    tableMotoboyReportBody.innerHTML = '';
    if (motoboyReport.length === 0) {
        tableMotoboyReportBody.innerHTML = '<tr><td colspan="4" style="padding:8px;color:var(--muted);text-align:center;">Nenhum motoboy com entregas no período.</td></tr>';
    } else {
        motoboyReport.forEach(motoboy => {
            tableMotoboyReportBody.innerHTML += `
              <tr>
                <td style="padding:8px;border-bottom:1px solid #eee">${motoboy.name}</td>
                <td style="padding:8px;border-bottom:1px solid #eee">${motoboy.count}</td>
                <td style="padding:8px;border-bottom:1px solid #eee">${formatBRL(motoboy.total)}</td>
                <td style="padding:8px;border-bottom:1px solid #eee">${formatBRL(motoboy.avg)}</td>
              </tr>
            `;
        });
    }
  }

  // NOVO: 5.5. Renderiza Tabela Top Clientes
  const tableTopCustomersBody = document.querySelector('#tableTopCustomers tbody');
  if (tableTopCustomersBody) {
    tableTopCustomersBody.innerHTML = '';
    if (topCustomers.length === 0) {
        tableTopCustomersBody.innerHTML = '<tr><td colspan="5" style="padding:8px;color:var(--muted);text-align:center;">Nenhum cliente encontrado no período.</td></tr>';
    } else {
        topCustomers.forEach((customer, index) => {
            tableTopCustomersBody.innerHTML += `
              <tr>
                <td style="padding:8px;border-bottom:1px solid #eee">${index + 1}</td>
                <td style="padding:8px;border-bottom:1px solid #eee">${customer.name}</td>
                <td style="padding:8px;border-bottom:1px solid #eee">${customer.count}</td>
                <td style="padding:8px;border-bottom:1px solid #eee">${formatBRL(customer.total)}</td>
                <td style="padding:8px;border-bottom:1px solid #eee">${formatBRL(customer.avg)}</td>
              </tr>
            `;
        });
    }
  }
  
  // Garante que o botão ativo está com o estilo correto após a renderização
  document.querySelectorAll('.period-btn').forEach(btn => btn.classList.remove('active'));
  const activeBtn = document.querySelector(`#periodFilters button[data-period="${currentSalesPeriod}"]`);
  if (activeBtn) {
    activeBtn.classList.add('active');
  }

  // 6. Renderiza Tabela Top Produtos
  const tableTopProductsBody = document.querySelector('#tableTopProducts tbody');
  if (!tableTopProductsBody) return;
  tableTopProductsBody.innerHTML = '';
  topProducts.forEach(([name, qty], index) => {
    tableTopProductsBody.innerHTML += `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #eee">${index + 1}</td>
        <td style="padding:8px;border-bottom:1px solid #eee">${name}</td>
        <td style="padding:8px;border-bottom:1px solid #eee">${qty}</td>
      </tr>
    `;
  });

  // 7. Renderiza Tabela Formas de Pagamento
  const tablePaymentsBody = document.querySelector('#tablePayments tbody');
  if (!tablePaymentsBody) return;
  tablePaymentsBody.innerHTML = '';
  paymentStats.forEach(stat => {
    tablePaymentsBody.innerHTML += `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #eee">${stat.method}</td>
        <td style="padding:8px;border-bottom:1px solid #eee">${stat.count}</td>
        <td style="padding:8px;border-bottom:1px solid #eee">${stat.percentage.toFixed(1)}%</td>
      </tr>
    `;
  });

  // 8. Renderiza Tabela Performance por Área
  const tableAreasBody = document.querySelector('#tableAreas tbody');
  if (!tableAreasBody) return;
  tableAreasBody.innerHTML = '';
  Object.entries(areaStats).forEach(([area, stats]) => {
    tableAreasBody.innerHTML += `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #eee">${area}</td>
        <td style="padding:8px;border-bottom:1px solid #eee">${stats.count}</td>
        <td style="padding:8px;border-bottom:1px solid #eee">${formatBRL(stats.total)}</td>
      </tr>
    `;
  });

  // NOVO: 9. Calcula e Renderiza Gráfico de Picos de Horário
  const peakHoursData = calculatePeakHours(filteredOrders);
  renderPeakHoursChart(peakHoursData);
}

/**
 * Calcula a quantidade de pedidos por hora do dia.
 * @param {Array} orders - Lista de pedidos filtrados.
 * @returns {Object} - { labels: Array, data: Array }
 */
function calculatePeakHours(orders) {
    const hourlyCounts = new Array(24).fill(0); // 0 a 23 horas

    orders.forEach(order => {
        const date = new Date(order.createdAt);
        const hour = date.getHours();
        if (hour >= 0 && hour <= 23) {
            hourlyCounts[hour]++;
        }
    });

    const labels = hourlyCounts.map((_, index) => `${index}h`);
    
    return { labels: labels, data: hourlyCounts };
}

let peakHoursChartInstance = null;

/**
 * Renderiza o gráfico de picos de horário.
 * @param {Object} data - Dados do gráfico.
 */
function renderPeakHoursChart(data) {
    if (!window.Chart) return;
    const chartCanvas = document.getElementById('peakHoursChart');
    if (!chartCanvas) return;

    const ctx = chartCanvas.getContext('2d');
    if (!ctx) return;

    if (peakHoursChartInstance) {
        // Atualiza os dados do gráfico existente
        peakHoursChartInstance.data.labels = data.labels;
        peakHoursChartInstance.data.datasets[0].data = data.data;
        peakHoursChartInstance.update();
    } else {
        // Cria um novo gráfico
        peakHoursChartInstance = new window.Chart(ctx, {
            type: 'bar',
            data: {
                labels: data.labels,
                datasets: [{
                    label: 'Quantidade de Pedidos',
                    data: data.data,
                    backgroundColor: 'rgba(255, 99, 132, 0.6)',
                    borderColor: 'rgba(255, 99, 132, 1)',
                    borderWidth: 1
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    y: {
                        beginAtZero: true,
                        title: {
                            display: true,
                            text: 'Pedidos'
                        }
                    },
                    x: {
                        title: {
                            display: true,
                            text: 'Hora do Dia'
                        }
                    }
                }
            }
        });
    }
}

let currentSalesPeriod = 'total'; // Variável global para o período de vendas

window.setSalesPeriod = function(period) {
  // Lógica de validação para o filtro 'custom'
  if (period === 'custom') {
    const startInput = document.getElementById('startDate');
    const endInput = document.getElementById('endDate');
    
    if (!startInput.value || !endInput.value) {
      alert('Por favor, selecione as datas de início e fim para o filtro personalizado.');
      // Não muda o período atual se a validação falhar
      return; 
    }
  }
  
  currentSalesPeriod = period;
  
  // Remove a classe 'active' de todos os botões
  document.querySelectorAll('.period-btn').forEach(btn => {
    btn.classList.remove('active');
  });
  
  // Adiciona a classe 'active' ao botão clicado
  const activeBtn = document.querySelector(`#periodFilters button[data-period="${period}"]`);
  if (activeBtn) {
    activeBtn.classList.add('active');
  }
  
  // Recalcula e renderiza o dashboard com o novo período
  renderAdminDashboard();
}

window.renderAdminDashboard = function() {
  // O gráfico de vendas diárias (calculateDailySales) é mantido para os últimos 7 dias,
  // mas as métricas (renderSalesMetrics) serão filtradas pelo período.
  const { labels, data } = calculateDailySales();
  
  renderSalesMetrics(); // Adicionado: Renderiza as métricas e tabelas
  // O gráfico de picos de horário é renderizado dentro de renderSalesMetrics, que usa os pedidos filtrados.

  if (!window.Chart) return;

  if (!salesChartInstance) {
    const chartCanvas = document.getElementById('salesChart');
    if(chartCanvas){
      const ctx = chartCanvas.getContext('2d');
      if (!ctx) return; // Adiciona verificação de segurança para o contexto
    salesChartInstance = new window.Chart(ctx, {
      type: 'bar', // Pode ser 'line', 'bar', 'pie', etc.
      data: {
        labels: labels,
        datasets: [{
          label: 'Vendas Diárias (R$)',
          data: data,
          backgroundColor: 'rgba(128, 0, 128, 0.6)',
          borderColor: 'rgba(128, 0, 128, 1)',
          borderWidth: 1
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false, // Permite que o gráfico preencha o contêiner
        scales: {
          y: {
            beginAtZero: true
          }
        }
      }
    });
    }
  } else {
    // Atualiza os dados do gráfico existente
    salesChartInstance.data.labels = labels;
    salesChartInstance.data.datasets[0].data = data;
    salesChartInstance.update();
  }
}

function renderAdminCustomers() {
  const list = document.querySelector("#customersList");
  list.innerHTML = '';
  
  if (users.length === 0) {
    list.innerHTML = '<div class="item-management-note" style="border-left: 4px solid #17a2b8;">Nenhum cliente encontrado no Firebase.</div>';
    return;
  }
  
  // Cria uma lista simples de clientes (dados locais para a demo)
  ((users || [])).forEach(user => {
    const div = document.createElement('div');
    div.style.cssText = 'border: 1px solid #eee; border-radius: 6px; padding: 10px; margin-bottom: 8px;';
    div.innerHTML = `
      <div style="font-weight: 600;">${user.name}</div>
      <div class="small" style="color:var(--muted);">Email: ${user.email} • Tel: ${user.phone || 'N/A'}</div>
    `;
    list.appendChild(div);
  });
}

// --- Funções de Renderização da Aba de Configurações ---
function renderAdminSettings() {
    loadStoreSettings();
    renderDeliveryAreas();
}

// --- Store Settings ---

function setSettingsFeedback(message = '', type = '') {
    const node = document.getElementById('storeSettingsFeedback');
    if (!node) return;
    node.textContent = message;
    node.className = `settings-pro-feedback${type ? ` ${type}` : ''}`;
}

function updateSettingsSummary() {
    const restaurant = DATA.restaurant || {};
    const set = (id, value) => { const node = document.getElementById(id); if (node) node.textContent = value; };
    const status = String(restaurant.status || 'Não informado');
    set('settingsSummaryName', restaurant.name || 'Loja sem nome');
    set('settingsSummaryAddress', restaurant.address || 'Endereço não informado');
    set('settingsSummaryPrep', `${Number(restaurant.preparationTime || 30)} min`);
    set('settingsSummaryDelivery', restaurant.useRadiusDelivery ? 'Por raio' : 'Por área');
    set('settingsStatusBadge', status);
    set('settingsUpdatedHint', 'Valores atuais carregados');
}

function loadStoreSettings() {
    DATA.restaurant = DATA.restaurant || {};
    const restaurant = DATA.restaurant;
    const setValue = (id, value) => { const node = document.getElementById(id); if (node) node.value = value ?? ''; };
    const setChecked = (id, value) => { const node = document.getElementById(id); if (node) node.checked = Boolean(value); };
    setValue('restaurantName', restaurant.name || '');
    setValue('restaurantAddress', restaurant.address || '');
    setStoreStatusControls(restaurant.status || 'Aberta');
    setValue('restaurantHours', restaurant.hours || restaurant.status || '');
    setValue('restaurantDescription', restaurant.description || '');
    setValue('preparationTime', restaurant.preparationTime || 30);
    setValue('restaurantLogoUrl', restaurant.logo || '');
    setValue('restaurantCoverUrl', restaurant.cover || restaurant.coverImage || '');
    setValue('restaurantWhatsapp', restaurant.whatsapp || '');
    setValue('restaurantInstagram', restaurant.socialLinks?.instagram || '');
    setValue('restaurantFacebook', restaurant.socialLinks?.facebook || '');
    setValue('restaurantTikTok', restaurant.socialLinks?.tiktok || '');
    setValue('restaurantWebsite', restaurant.socialLinks?.website || '');
    setValue('deliveryBaseFee', Number.isFinite(Number(restaurant.deliveryBaseFee)) ? restaurant.deliveryBaseFee : 0);
    setValue('deliveryFeePerKm', Number.isFinite(Number(restaurant.deliveryFeePerKm)) ? restaurant.deliveryFeePerKm : 0);
    setValue('restaurantLat', restaurant.restaurantLat || 0);
    setValue('restaurantLng', restaurant.restaurantLng || 0);
    setValue('restaurantLocationCaptured', 'false');
    const locationFeedback = document.getElementById('restaurantLocationFeedback');
    if (locationFeedback) locationFeedback.textContent = '';
    setChecked('useRadiusDelivery', restaurant.useRadiusDelivery);
    const preview = document.getElementById('currentLogoPreview');
    if (preview) preview.src = restaurant.logo || blankSVG();
    const coverPreview = document.getElementById('currentCoverPreview');
    if (coverPreview) coverPreview.src = restaurant.cover || restaurant.coverImage || blankSVG();
    restaurant.deliveryAreas = Array.isArray(restaurant.deliveryAreas) ? restaurant.deliveryAreas : [];
    restaurant.coupons = Array.isArray(restaurant.coupons) ? restaurant.coupons : [];
    renderDeliveryAreas();
    renderCoupons();
    renderSmartCouponAdminPanel();
    updateSettingsSummary();
    setSettingsFeedback('Configurações carregadas.', 'success');
}

// Função para geocodificar endereço usando LocationIQ (Mais precisa que Nominatim)
async function geocodeNominatim(address) {
    const LOCATIONIQ_TOKEN = "pk.5397f7129040e1f4b75902dabfe31805";
    const url = `https://us1.locationiq.com/v1/search.php?key=${LOCATIONIQ_TOKEN}&q=${encodeURIComponent(address)}&format=json&limit=1`;

    const response = await fetch(url);

    const data = await response.json();
    
    // LocationIQ retorna um array vazio ou um objeto de erro
    if (!Array.isArray(data) || !data.length) {
        // Verifica se é um erro de API (ex: limite excedido)
        if (data.error) {
            throw new Error(`Erro na API LocationIQ: ${data.error}`);
        }
        throw new Error("Endereço não encontrado");
    }

    return {
        lat: parseFloat(data[0].lat),
        lng: parseFloat(data[0].lon)
    };
}
window.geocodeAddress = geocodeNominatim;

async function reverseGeocodeLocation(latitude, longitude) {
    const LOCATIONIQ_TOKEN = "pk.5397f7129040e1f4b75902dabfe31805";
    const url = `https://us1.locationiq.com/v1/reverse.php?key=${LOCATIONIQ_TOKEN}&lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}&format=json&accept-language=pt-BR`;
    const response = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if (!response.ok) throw new Error(`Reverse geocoding HTTP ${response.status}`);
    const data = await response.json();
    const displayName = String(data?.display_name || '').trim();
    if (!displayName) throw new Error('O serviço não retornou um endereço para esta posição.');
    return displayName;
}
window.reverseGeocodeLocation = reverseGeocodeLocation;

async function requestRestaurantLocation() {
    const button = document.getElementById('restaurantLocationButton');
    const addressInput = document.getElementById('restaurantAddress');
    const latitudeInput = document.getElementById('restaurantLat');
    const longitudeInput = document.getElementById('restaurantLng');
    const capturedInput = document.getElementById('restaurantLocationCaptured');
    const feedback = document.getElementById('restaurantLocationFeedback');
    if (!button || !addressInput || !latitudeInput || !longitudeInput) return;
    const setFeedback = (message, isError = false) => {
        if (!feedback) return;
        feedback.textContent = message;
        feedback.classList.toggle('is-error', isError);
        feedback.classList.toggle('is-success', !isError);
    };
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = 'Localizando…';
    setFeedback('Aguardando permissão de localização…');
    try {
        const position = await readCurrentDevicePosition();
        const latitude = Number(position?.coords?.latitude);
        const longitude = Number(position?.coords?.longitude);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || (latitude === 0 && longitude === 0)) throw new Error('Não foi possível obter coordenadas válidas.');
        setFeedback('Localização recebida. Convertendo para endereço…');
        const address = await reverseGeocodeLocation(latitude, longitude);
        addressInput.value = address;
        latitudeInput.value = String(latitude);
        longitudeInput.value = String(longitude);
        if (capturedInput) capturedInput.value = 'true';
        const accuracy = Number(position.coords.accuracy);
        const accuracyText = Number.isFinite(accuracy) && accuracy > 0 ? ` (precisão aproximada de ${Math.round(accuracy)} m)` : '';
        setFeedback(`Endereço e coordenadas preenchidos${accuracyText}. Salve as configurações para aplicar.`, false);
    } catch (error) {
        const message = error?.code ? checkoutLocationErrorMessage(error) : (error?.message || 'Não foi possível localizar esta loja.');
        setFeedback(message, true);
    } finally {
        button.disabled = false;
        button.textContent = originalText;
    }
}

// Função para calcular distância entre dois pontos usando fórmula de Haversine
function calculateDistance(lat1, lng1, lat2, lng2) {
    const R = 6371; // Raio da Terra em km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLng / 2) * Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c; // Distância em km
}

async function saveStoreSettings(e) {
    e.preventDefault();
    if (!isAdmin) return;
    const get = id => document.getElementById(id);
    const name = get('restaurantName')?.value.trim() || '';
    const address = get('restaurantAddress')?.value.trim() || '';
    const status = get('restaurantStatus')?.value.trim() || '';
    const hours = get('restaurantHours')?.value.trim() || status;
    const description = get('restaurantDescription')?.value.trim() || '';
    const whatsapp = get('restaurantWhatsapp')?.value.trim() || '';
    const preparationTime = Number(get('preparationTime')?.value || 30);
    const baseFee = Number(get('deliveryBaseFee')?.value || 0);
    const feePerKm = Number(get('deliveryFeePerKm')?.value || 0);
    if (!name || !address || !status) {
        setSettingsFeedback('Preencha nome, endereço e status da loja antes de salvar.', 'error');
        return;
    }
    if (!Number.isFinite(preparationTime) || preparationTime < 5 || preparationTime > 120) {
        setSettingsFeedback('O tempo de preparo deve estar entre 5 e 120 minutos.', 'error');
        return;
    }
    if (!Number.isFinite(baseFee) || baseFee < 0 || !Number.isFinite(feePerKm) || feePerKm < 0) {
        setSettingsFeedback('As taxas de entrega devem ser números iguais ou maiores que zero.', 'error');
        return;
    }

    const fileInput = get('restaurantLogoFile');
    let newLogoUrl = DATA.restaurant?.logo || blankSVG();
    if (fileInput?.files?.length) {
        try { newLogoUrl = await fileToBase64(fileInput.files[0]); }
        catch (error) { setSettingsFeedback('Não foi possível ler o arquivo de logo.', 'error'); return; }
    }
    const coverFileInput = get('restaurantCoverFile');
    let newCoverUrl = DATA.restaurant?.cover || DATA.restaurant?.coverImage || '';
    if (coverFileInput?.files?.length) {
        try { newCoverUrl = await compressStoreCoverImage(coverFileInput.files[0]); }
        catch (error) { setSettingsFeedback(error.message || 'Não foi possível preparar o arquivo da capa.', 'error'); return; }
    }

    DATA.restaurant = DATA.restaurant || {};
    DATA.restaurant.deliveryAreas = Array.isArray(DATA.restaurant.deliveryAreas) ? DATA.restaurant.deliveryAreas : [];
    DATA.restaurant.coupons = Array.isArray(DATA.restaurant.coupons) ? DATA.restaurant.coupons : [];
    DATA.restaurant.name = name;
    DATA.restaurant.address = address;
    DATA.restaurant.status = status;
    DATA.restaurant.hours = hours;
    DATA.restaurant.description = description;
    DATA.restaurant.logo = newLogoUrl;
    DATA.restaurant.cover = newCoverUrl;
    DATA.restaurant.whatsapp = whatsapp;
    DATA.restaurant.socialLinks = {
        instagram: get('restaurantInstagram')?.value.trim() || '',
        facebook: get('restaurantFacebook')?.value.trim() || '',
        tiktok: get('restaurantTikTok')?.value.trim() || '',
        website: get('restaurantWebsite')?.value.trim() || ''
    };
    DATA.restaurant.preparationTime = Math.round(preparationTime);
    DATA.restaurant.useRadiusDelivery = Boolean(get('useRadiusDelivery')?.checked);
    DATA.restaurant.deliveryBaseFee = Number(baseFee.toFixed(2));
    DATA.restaurant.deliveryFeePerKm = Number(feePerKm.toFixed(2));

    let geocodeWarning = '';
    const locationCaptured = get('restaurantLocationCaptured')?.value === 'true';
    if (locationCaptured) {
        const latitude = Number(get('restaurantLat')?.value);
        const longitude = Number(get('restaurantLng')?.value);
        if (Number.isFinite(latitude) && Number.isFinite(longitude) && (latitude !== 0 || longitude !== 0)) {
            DATA.restaurant.restaurantLat = latitude;
            DATA.restaurant.restaurantLng = longitude;
        } else {
            geocodeWarning = ' As coordenadas capturadas não são válidas; verifique a localização da loja.';
        }
    } else if (DATA.restaurant.useRadiusDelivery) {
        try {
            const coords = await geocodeNominatim(address);
            DATA.restaurant.restaurantLat = Number(coords.lat);
            DATA.restaurant.restaurantLng = Number(coords.lng);
            setValueIfPresent('restaurantLat', coords.lat);
            setValueIfPresent('restaurantLng', coords.lng);
        } catch (error) {
            geocodeWarning = ' Endereço salvo sem atualizar as coordenadas; verifique a localização quando houver conexão.';
        }
    } else {
        DATA.restaurant.restaurantLat = Number(get('restaurantLat')?.value || 0);
        DATA.restaurant.restaurantLng = Number(get('restaurantLng')?.value || 0);
    }

    try {
        await saveMenuData();
        renderAll();
        renderDeliveryAreas();
        renderCheckoutDeliveryAreas();
        updateSettingsSummary();
        const message = geocodeWarning ? `Configurações salvas.${geocodeWarning}` : 'Configurações salvas com sucesso.';
        setSettingsFeedback(message, geocodeWarning ? 'warning' : 'success');
        const updated = document.getElementById('settingsUpdatedHint');
        if (updated) updated.textContent = `Atualizado às ${new Date().toLocaleTimeString('pt-BR', {hour:'2-digit', minute:'2-digit'})}`;
    } catch (error) {
        setSettingsFeedback(`Não foi possível salvar as configurações: ${error.message || error}`, 'error');
    }
}

function setValueIfPresent(id, value) {
    const node = document.getElementById(id);
    if (node) node.value = value ?? '';
}

function renderDeliveryAreas() {
  const list = document.querySelector("#deliveryAreasList");
  if (!list) return;
  DATA.restaurant = DATA.restaurant || {};
  DATA.restaurant.deliveryAreas = Array.isArray(DATA.restaurant.deliveryAreas) ? DATA.restaurant.deliveryAreas : [];
  list.innerHTML = '';
  
  if (DATA.restaurant.deliveryAreas.length === 0) {
    list.innerHTML = '<div class="item-management-note">Nenhuma área de entrega cadastrada. Os clientes não conseguirão finalizar o pedido sem uma taxa.</div>';
    return;
  }
  
  ((DATA.restaurant.deliveryAreas || [])).forEach((area, index) => {
    const div = document.createElement('div');
    div.classList.add('delivery-area-row');
    div.innerHTML = `
      <input type="text" value="${area.name}" placeholder="Nome da Área (ex: Bairro X)" class="area-name-input" 
             onchange="updateDeliveryAreaProp('${area.id}', 'name', this.value)">
      <input type="number" value="${area.fee}" step="0.01" placeholder="Taxa (R$)" class="area-fee-input" 
             onchange="updateDeliveryAreaProp('${area.id}', 'fee', parseFloat(this.value))">
      <button type="button" class="pill" style="background:#dc3545; color:white; padding:4px 8px;" onclick="removeDeliveryArea('${area.id}')">Remover</button>
    `;
    list.appendChild(div);
  });

  // Atualiza o seletor de checkout
  renderCheckoutDeliveryAreas();
}

async function addDeliveryArea() {
  if (!isAdmin) return;
  DATA.restaurant = DATA.restaurant || {};
  DATA.restaurant.deliveryAreas = Array.isArray(DATA.restaurant.deliveryAreas) ? DATA.restaurant.deliveryAreas : [];
  const newArea = {
    id: Date.now().toString(),
    name: "Nova Área",
    fee: 0.00
  };
  DATA.restaurant.deliveryAreas.push(newArea);
  if (typeof saveMenuData === 'function') await saveMenuData();
  renderDeliveryAreas();
}

async function removeDeliveryArea(areaId) {
  if (!isAdmin || !confirm("Tem certeza que deseja remover esta área de entrega?")) return;
  DATA.restaurant.deliveryAreas = ((DATA.restaurant.deliveryAreas || [])).filter(a => a.id !== areaId);
  if (typeof saveMenuData === 'function') await saveMenuData();
  renderDeliveryAreas();
}

async function updateDeliveryAreaProp(areaId, prop, value) {
  const area = DATA.restaurant.deliveryAreas.find(a => a.id === areaId);
  if (area) {
    area[prop] = value;
    // Salva imediatamente para evitar perda de dados ao trocar de aba ou atualizar
    if (typeof saveMenuData === 'function') {
        await saveMenuData();
    }
  }
}

// --- Cupons de Desconto ---

let appliedCoupon = null; // Armazena o cupom aplicado no checkout

function renderCoupons() {
  const list = document.querySelector("#couponsList");
  list.innerHTML = '';
  
  if (!DATA.restaurant.coupons) {
    DATA.restaurant.coupons = [];
  }
  
  if (DATA.restaurant.coupons.length === 0) {
    list.innerHTML = '<div class="item-management-note">Nenhum cupom cadastrado.</div>';
    return;
  }
  
  ((DATA.restaurant.coupons || [])).forEach((coupon) => {
    const div = document.createElement('div');
    div.classList.add('delivery-area-row');
    
    const typeLabel = coupon.type === 'percent' ? '%' : 'R$';
    const statusLabel = coupon.active ? '✅ Ativo' : '❌ Inativo';
    const expiryDate = new Date(coupon.expiresAt).toLocaleDateString('pt-BR');
    
    div.innerHTML = `
      <div style="flex:1; padding:8px; background:#f9f9f9; border-radius:6px;">
        <strong>${coupon.code}</strong> - ${coupon.value}${typeLabel} | Mín: ${formatBRL(coupon.minSubtotal)}<br>
        <small>Expira: ${expiryDate} | Usos: ${coupon.usedCount || 0}/${coupon.maxUses} | ${statusLabel}</small>
      </div>
      <button type="button" class="pill" style="background:#dc3545; color:white;" 
              onclick="removeCoupon('${coupon.id}')">Excluir</button>
    `;
    list.appendChild(div);
  });
}

function openCouponModal(couponId = null) {
  if (!isAdmin) return;
  
  const modal = document.querySelector("#couponModal");
  const form = document.querySelector("#couponForm");
  form.reset();
  
  if (couponId) {
    const coupon = DATA.restaurant.coupons.find(c => c.id === couponId);
    if (coupon) {
      document.querySelector("#couponModalTitle").textContent = "Editar Cupom";
      document.querySelector("#couponIdEdit").value = coupon.id;
      document.querySelector("#couponCode").value = coupon.code;
      document.querySelector("#couponType").value = coupon.type;
      document.querySelector("#couponValue").value = coupon.value;
      document.querySelector("#couponMinSubtotal").value = coupon.minSubtotal;
      document.querySelector("#couponExpiresAt").value = coupon.expiresAt;
      document.querySelector("#couponMaxUses").value = coupon.maxUses;
      document.querySelector("#couponActive").checked = coupon.active;
    }
  } else {
    document.querySelector("#couponModalTitle").textContent = "Criar Novo Cupom";
    document.querySelector("#couponActive").checked = true;
  }
  
  modal.classList.add('open');
}

function closeCouponModal() {
  document.querySelector("#couponModal").classList.remove('open');
  document.querySelector("#couponForm").reset();
}

async function saveCoupon(e) {
  e.preventDefault();
  if (!isAdmin) return;
  
  const couponId = document.querySelector("#couponIdEdit").value;
  const code = document.querySelector("#couponCode").value.trim().toUpperCase();
  const type = document.querySelector("#couponType").value;
  const value = parseFloat(document.querySelector("#couponValue").value);
  const minSubtotal = parseFloat(document.querySelector("#couponMinSubtotal").value);
  const expiresAt = document.querySelector("#couponExpiresAt").value;
  const maxUses = parseInt(document.querySelector("#couponMaxUses").value);
  const active = document.querySelector("#couponActive").checked;
  
  // Validações
  if (!code) {
    alert("Código do cupom é obrigatório.");
    return;
  }
  
  if (value <= 0) {
    alert("Valor do desconto deve ser maior que zero.");
    return;
  }
  
  if (type === 'percent' && value > 100) {
    alert("Desconto percentual não pode ser maior que 100%.");
    return;
  }
  
  // Verifica duplicação de código
  const existingCoupon = DATA.restaurant.coupons.find(c => c.code === code && c.id !== couponId);
  if (existingCoupon) {
    alert("Já existe um cupom com este código.");
    return;
  }
  
  if (couponId) {
    // Editar cupom existente
    const coupon = DATA.restaurant.coupons.find(c => c.id === couponId);
    if (coupon) {
      coupon.code = code;
      coupon.type = type;
      coupon.value = value;
      coupon.minSubtotal = minSubtotal;
      coupon.expiresAt = expiresAt;
      coupon.maxUses = maxUses;
      coupon.active = active;
    }
  } else {
    // Criar novo cupom
    const newCoupon = {
      id: Date.now().toString(),
      code: code,
      type: type,
      value: value,
      minSubtotal: minSubtotal,
      expiresAt: expiresAt,
      maxUses: maxUses,
      usedCount: 0,
      active: active
    };
    DATA.restaurant.coupons.push(newCoupon);
  }
  
  await saveMenuData();
  renderCoupons();
  closeCouponModal();
  alert("Cupom salvo com sucesso!");
}

function removeCoupon(couponId) {
  if (!isAdmin || !confirm("Tem certeza que deseja remover este cupom?")) return;
  DATA.restaurant.coupons = ((DATA.restaurant.coupons || [])).filter(c => c.id !== couponId);
  renderCoupons();
}

/**
 * [FUNÇÃO NOVA] Lida com a aplicação do código de indicação no checkout.
 * @param {string} code - Código de indicação digitado.
 */
async function handleReferralCode(code) {
  const messageEl = document.querySelector("#referralMessage");
  const inputEl = document.querySelector("#referralCodeInput");
  
  // 1. Limpar estados anteriores
  messageEl.textContent = '';
  inputEl.style.borderColor = '';
  sessionStorage.removeItem('referrerId');
  sessionStorage.removeItem('referralCodeUsed');

  if (!code) return;

  // 2. Verificar se o usuário já fez pedidos (não é a primeira compra)
  const userOrders = currentUser ? (window.orders || []).filter(o => o.userId === currentUser.id) : [];
  if (userOrders.length > 0) {
    messageEl.textContent = '❌ Código de indicação é válido apenas para o primeiro pedido.';
    messageEl.style.color = '#dc3545';
    inputEl.style.borderColor = '#dc3545';
    return;
  }
  
  // 3. Aplicar o código de indicação
  const result = await applyReferralCode(code);

  if (result.success) {
    messageEl.textContent = result.message;
    messageEl.style.color = '#28a745';
    inputEl.style.borderColor = '#28a745';
    // O cupom de desconto é simulado e aplicado no finalizeOrder
    // Não interfere no appliedCoupon do sistema de cupons manual/inteligente
  } else {
    messageEl.textContent = '❌ ' + result.message;
    messageEl.style.color = '#dc3545';
    inputEl.style.borderColor = '#dc3545';
  }
}

function applyCoupon() {
  const code = document.querySelector("#checkoutCoupon").value.trim().toUpperCase();
  const messageEl = document.querySelector("#couponMessage");
  
  if (!code) {
    messageEl.textContent = "Digite um código de cupom.";
    messageEl.style.color = "#dc3545";
    return;
  }
  
  // =========================================================
  // [NOVO] LÓGICA DE VALIDAÇÃO DE CUPOM INTELIGENTE
  // =========================================================
  // Assume que 'currentUser' e 'orders' são globais
  const userOrders = currentUser ? (window.orders || []).filter(o => o.userId === currentUser.id) : [];
  const smartCoupon = currentUser ? generateSmartCoupons(currentUser, userOrders) : null;
  
  if (smartCoupon && code === smartCoupon.code) {
    // Encontrou um cupom inteligente válido!
    console.log(`Cupom Inteligente '${smartCoupon.code}' aplicado com sucesso!`);
    
    // Cria um objeto de cupom compatível com a estrutura existente
    appliedCoupon = {
      ...smartCoupon,
      id: 'smart-' + smartCoupon.code,
      code: smartCoupon.code,
      type: smartCoupon.type,
      value: smartCoupon.value,
      minSubtotal: 0, // Cupom inteligente não tem mínimo
      active: true,
      isSmart: true
    };
    
    messageEl.textContent = `✅ ${smartCoupon.description}`;
    messageEl.style.color = "#28a745";
    updateCheckoutTotalWithCoupon();
    return;
  }
  // =========================================================
  
  const coupon = DATA.restaurant.coupons.find(c => c.code === code);
  
  if (!coupon) {
    messageEl.textContent = "❌ Cupom inválido.";
    messageEl.style.color = "#dc3545";
    appliedCoupon = null;
    updateCheckoutTotalWithCoupon();
    return;
  }
  
  if (!coupon.active) {
    messageEl.textContent = "❌ Cupom inativo.";
    messageEl.style.color = "#dc3545";
    appliedCoupon = null;
    updateCheckoutTotalWithCoupon();
    return;
  }
  
  const today = new Date().toISOString().split('T')[0];
  if (coupon.expiresAt < today) {
    messageEl.textContent = "❌ Cupom expirado.";
    messageEl.style.color = "#dc3545";
    appliedCoupon = null;
    updateCheckoutTotalWithCoupon();
    return;
  }
  
  if (coupon.usedCount >= coupon.maxUses) {
    messageEl.textContent = "❌ Limite de uso atingido.";
    messageEl.style.color = "#dc3545";
    appliedCoupon = null;
    updateCheckoutTotalWithCoupon();
    return;
  }
  
  const subtotal = cart.reduce((sum, item) => sum + item.totalPrice, 0);
  
  if (subtotal < coupon.minSubtotal) {
    messageEl.textContent = `❌ Valor mínimo de ${formatBRL(coupon.minSubtotal)} não atingido.`;
    messageEl.style.color = "#dc3545";
    appliedCoupon = null;
    updateCheckoutTotalWithCoupon();
    return;
  }
  
  // Cupom válido!
  appliedCoupon = coupon;
  messageEl.textContent = `✅ Cupom aplicado com sucesso!`;
  messageEl.style.color = "#28a745";
  updateCheckoutTotalWithCoupon();
}

function updateCheckoutTotalWithCoupon() {
  let deliveryFee = 0;
  let areaName = "N/A";
  const areaSelect = document.querySelector("#deliveryAreaSelect");

  if (hasAutoDeliveryQuote()) {
    deliveryFee = Number(window.autoDeliveryFee);
    areaName = window.autoDeliveryDistanceKm !== null && window.autoDeliveryDistanceKm !== undefined && Number.isFinite(Number(window.autoDeliveryDistanceKm))
      ? Number(window.autoDeliveryDistanceKm).toFixed(1) + " km"
      : "Entrega por raio";
  } else if (areaSelect && areaSelect.selectedIndex >= 0) {
    const selectedOption = areaSelect.options[areaSelect.selectedIndex];
    if (selectedOption && selectedOption.dataset.fee) {
      deliveryFee = parseFloat(selectedOption.dataset.fee) || 0;
      areaName = selectedOption.textContent.split('(')[0].trim();
    }
  }

  const subtotal = ((cart || [])).reduce((sum, item) => sum + (Number(item.totalPrice) || 0), 0);
  let discount = 0;

  if (appliedCoupon) {
    if (["percent", "percentage", "product_percentage"].includes(appliedCoupon.type)) {
      const rate = appliedCoupon.type === "percent"
        ? (Number(appliedCoupon.value) || 0) / 100
        : (Number(appliedCoupon.value) || 0);
      discount = subtotal * rate;
    } else {
      discount = Number(appliedCoupon.value) || 0;
    }
    discount = Math.min(Math.max(discount, 0), subtotal);
  }

  const total = Math.max(0, subtotal - discount + deliveryFee);
  const values = {
    checkoutSubtotal: formatBRL(subtotal),
    checkoutDeliveryFee: formatBRL(deliveryFee),
    checkoutTotal: formatBRL(total),
    checkoutDeliverySubtotal: formatBRL(subtotal),
    checkoutDeliveryFeePreview: formatBRL(deliveryFee),
    checkoutDeliveryTotal: formatBRL(total),
    checkoutReviewSubtotal: formatBRL(subtotal),
    checkoutReviewDeliveryFee: formatBRL(deliveryFee),
    checkoutReviewTotal: formatBRL(total)
  };
  Object.entries(values).forEach(([id, value]) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  });

  const areaNameElement = document.querySelector("#checkoutAreaName");
  if (areaNameElement) areaNameElement.textContent = areaName;

  const discountRows = [document.querySelector("#checkoutDiscountRow")];
  const reviewDiscount = document.querySelector("#checkoutReviewDiscount");
  if (reviewDiscount) reviewDiscount.textContent = "- " + formatBRL(discount);
  discountRows.forEach(row => {
    if (!row) return;
    if (appliedCoupon && discount > 0) {
      row.style.display = 'flex';
      row.dataset.visible = 'true';
      const code = document.querySelector("#checkoutCouponCode");
      if (code) code.textContent = appliedCoupon.code || '';
      const amount = document.querySelector("#checkoutDiscount");
      if (amount) amount.textContent = "- " + formatBRL(discount);
    } else {
      row.style.display = 'none';
      row.dataset.visible = 'false';
    }
  });

  const submit = document.querySelector("#checkoutSubmit");
  if (submit) submit.disabled = !(total > 0);
  if (typeof updateCheckoutReview === 'function') updateCheckoutReview();
}
// --- Checkout Modal ---

let checkoutStep = 1;

function showCheckoutFeedback(message = '', type = '') {
  const status = document.getElementById('checkoutStatus');
  if (!status) return;
  status.textContent = message;
  status.className = 'brasa-checkout-status' + (type ? ' is-' + type : '');
}

function hasAutoDeliveryQuote() {
  return Boolean(DATA?.restaurant?.useRadiusDelivery)
    && window.autoDeliveryFee !== null
    && window.autoDeliveryFee !== undefined
    && Number.isFinite(Number(window.autoDeliveryFee));
}

function getCheckoutPaymentLabel() {
  const labels = { pix: 'Pix', credit: 'Cartão de crédito', debit: 'Cartão de débito', cash: 'Dinheiro' };
  const selected = document.querySelector('input[name="paymentMethod"]:checked');
  return selected ? (labels[selected.value] || selected.value) : 'Selecione uma forma de pagamento';
}

function getCheckoutDeliverySummary() {
  const areaSelect = document.querySelector('#deliveryAreaSelect');
  if (hasAutoDeliveryQuote()) {
    return 'Entrega por raio · ' + Number(window.autoDeliveryFee).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }
  if (areaSelect && areaSelect.selectedIndex >= 0) {
    const option = areaSelect.options[areaSelect.selectedIndex];
    if (option && option.value) return option.textContent;
  }
  return 'Área de entrega ainda não selecionada';
}

function updateCheckoutReview() {
  const set = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value || '—';
  };
  set('checkoutReviewName', document.getElementById('checkoutName')?.value.trim());
  set('checkoutReviewPhone', document.getElementById('checkoutPhone')?.value.trim());
  set('checkoutReviewAddress', document.getElementById('checkoutAddress')?.value.trim());
  set('checkoutReviewArea', getCheckoutDeliverySummary());
  set('checkoutReviewPayment', getCheckoutPaymentLabel());
  const selectedPayment = document.querySelector('input[name="paymentMethod"]:checked');
  const pixNotice = document.getElementById('checkoutReviewPixNotice');
  if (pixNotice) pixNotice.hidden = selectedPayment?.value !== 'pix';
  const cashChange = Number(document.getElementById('cashChange')?.value) || 0;
  set('checkoutReviewChange', selectedPayment?.value === 'cash' && cashChange > 0 ? `Troco para ${formatBRL(cashChange)}` : '');

  const miniItems = document.getElementById('checkoutDeliveryMiniItems');
  const reviewItems = document.getElementById('checkoutReviewItems');
  const items = ((cart || [])).map(item => {
    const qty = Number(item.qty) || 1;
    return `<div class="brasa-mini-item"><span><strong>${qty}x</strong> ${item.name}</span><span>${formatBRL(Number(item.totalPrice) || 0)}</span></div>`;
  }).join('');
  if (miniItems) miniItems.innerHTML = items || '<div class="small">Sua sacola está vazia.</div>';
  if (reviewItems && !reviewItems.innerHTML.trim()) reviewItems.innerHTML = items || '<div class="small">Sua sacola está vazia.</div>';
}

function setCheckoutStep(step, options = {}) {
  const nextStep = Math.max(1, Math.min(4, Number(step) || 1));
  checkoutStep = nextStep;
  document.querySelectorAll('[data-checkout-panel]').forEach(panel => {
    const active = Number(panel.dataset.checkoutPanel) === checkoutStep;
    panel.hidden = !active;
    panel.classList.toggle('hidden', !active);
  });
  document.querySelectorAll('[data-checkout-step]').forEach(button => {
    const buttonStep = Number(button.dataset.checkoutStep);
    button.classList.toggle('is-current', buttonStep === checkoutStep);
    button.classList.toggle('is-complete', buttonStep < checkoutStep);
    button.setAttribute('aria-selected', buttonStep === checkoutStep ? 'true' : 'false');
    button.disabled = buttonStep > checkoutStep;
  });

  const previous = document.getElementById('checkoutPrevious');
  const next = document.getElementById('checkoutNext');
  const submit = document.getElementById('checkoutSubmit');
  if (previous) previous.hidden = checkoutStep === 1;
  if (next) next.hidden = checkoutStep === 4;
  if (submit) submit.hidden = checkoutStep !== 4;
  const titles = { 1: 'Confira sua sacola', 2: 'Onde vamos entregar?', 3: 'Como você prefere pagar?', 4: 'Revise sua comanda antes de enviar' };
  if (!options.keepMessage) showCheckoutFeedback(titles[checkoutStep]);
  updateCheckoutReview();

  if (options.focus !== false) {
    const panel = document.querySelector(`[data-checkout-panel="${checkoutStep}"]`);
    const target = panel?.querySelector('input:not([type="hidden"]), select, [tabindex="0"]');
    if (target) window.setTimeout(() => target.focus({ preventScroll: true }), 0);
  }
}

function getCheckoutTotalNumber() {
  const subtotal = ((cart || [])).reduce((sum, item) => sum + (Number(item.totalPrice) || 0), 0);
  let delivery = 0;
  if (hasAutoDeliveryQuote()) delivery = Number(window.autoDeliveryFee);
  else {
    const option = document.querySelector('#deliveryAreaSelect option:checked');
    delivery = Number(option?.dataset.fee) || 0;
  }
  let discount = 0;
  if (appliedCoupon) {
    const rate = ["percentage", "product_percentage"].includes(appliedCoupon.type)
      ? Number(appliedCoupon.value) || 0
      : appliedCoupon.type === 'percent' ? (Number(appliedCoupon.value) || 0) / 100 : 0;
    discount = appliedCoupon.type === 'fixed' ? Number(appliedCoupon.value) || 0 : subtotal * rate;
  }
  return Math.max(0, subtotal - Math.min(discount, subtotal) + delivery);
}

let checkoutLocationRequestInFlight = false;
let checkoutLocationBaseAddress = '';

function normalizeCheckoutHouseNumber(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').slice(0, 20);
}

function composeCheckoutAddress(baseAddress = checkoutLocationBaseAddress, houseNumber = document.getElementById('checkoutHouseNumber')?.value) {
  const base = String(baseAddress || '').trim();
  const number = normalizeCheckoutHouseNumber(houseNumber);
  if (!base) return '';
  return number ? `${base}, nº ${number}` : base;
}

function checkoutHouseNumberIsValid() {
  return Boolean(normalizeCheckoutHouseNumber(document.getElementById('checkoutHouseNumber')?.value));
}

function updateCheckoutAddressDisplay() {
  const value = composeCheckoutAddress();
  const hidden = document.getElementById('checkoutAddress');
  const display = document.getElementById('checkoutLocationAddress');
  if (hidden) hidden.value = value;
  if (display) display.textContent = value || 'Ative sua localização para preencher o endereço automaticamente.';
  const numberRow = document.querySelector('.checkout-location-number-row');
  if (numberRow) numberRow.style.display = checkoutLocationBaseAddress ? 'grid' : 'none';
  const hint = document.getElementById('checkoutHouseNumberHint');
  if (hint) {
    hint.textContent = checkoutLocationBaseAddress
      ? (checkoutHouseNumberIsValid() ? 'Número incluído no endereço de entrega.' : 'Informe o número para concluir o endereço.')
      : 'Informe o número depois que a localização for confirmada.';
    hint.classList.toggle('is-ready', checkoutHouseNumberIsValid());
  }
  updateCheckoutReview();
}

function setCheckoutHouseNumber(value) {
  const input = document.getElementById('checkoutHouseNumber');
  if (input) input.value = normalizeCheckoutHouseNumber(value);
  updateCheckoutAddressDisplay();
}

function checkoutLocationCoordinates(source = window.autoDeliveryCoordinates) {
  if (!source) return null;
  const latitude = Number(source.latitude ?? source.lat);
  const longitude = Number(source.longitude ?? source.lng ?? source.lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

function hasCheckoutLocation() {
  return Boolean(checkoutLocationCoordinates() && String(document.getElementById('checkoutAddress')?.value || '').trim());
}

function setCheckoutLocationStatus(message, type = '') {
  const node = document.getElementById('checkoutLocationStatus');
  if (!node) return;
  node.textContent = message || '';
  node.classList.toggle('is-error', type === 'error');
  node.classList.toggle('is-success', type === 'success');
}

function setCheckoutLocationAddress(address, options = {}) {
  checkoutLocationBaseAddress = String(options.baseAddress ?? address ?? '').trim();
  const houseNumber = options.houseNumber !== undefined
    ? options.houseNumber
    : document.getElementById('checkoutHouseNumber')?.value;
  const input = document.getElementById('checkoutHouseNumber');
  if (input && options.houseNumber !== undefined) input.value = normalizeCheckoutHouseNumber(houseNumber);
  updateCheckoutAddressDisplay();
}

function applySavedCheckoutAddress(record) {
  if (!record) return false;
  window.autoDeliveryCoordinates = { lat:record.latitude, lng:record.longitude };
  window.autoDeliveryAccuracy = record.accuracy ?? null;
  window.autoDeliveryLocationUpdatedAt = record.updatedAt || '';
  const savedBaseAddress = String(record.baseAddress || record.address || '').trim();
  const savedHouseNumber = record.baseAddress ? normalizeCheckoutHouseNumber(record.houseNumber) : '';
  setCheckoutLocationAddress(savedBaseAddress, { baseAddress: savedBaseAddress, houseNumber: savedHouseNumber });
  setCheckoutLocationStatus(savedHouseNumber ? 'Endereço salvo e confirmado pela localização do aparelho.' : 'Localização salva. Informe o número da casa para concluir o endereço.', savedHouseNumber ? 'success' : 'error');
  applyCheckoutDeliveryQuote({ latitude:record.latitude, longitude:record.longitude });
  const select = document.getElementById('checkoutSavedAddresses');
  if (select) select.value = record.id;
  const button = document.getElementById('checkoutLocationButton');
  if (button) button.textContent = 'Atualizar localização';
  return true;
}

function applyCheckoutDeliveryQuote(coordinates = checkoutLocationCoordinates()) {
  if (!coordinates || !DATA?.restaurant?.useRadiusDelivery) {
    if (!DATA?.restaurant?.useRadiusDelivery) updateCheckoutTotalWithCoupon();
    return !DATA?.restaurant?.useRadiusDelivery;
  }
  const restaurantLat = Number(DATA.restaurant.restaurantLat);
  const restaurantLng = Number(DATA.restaurant.restaurantLng);
  if (!Number.isFinite(restaurantLat) || !Number.isFinite(restaurantLng) || (restaurantLat === 0 && restaurantLng === 0)) return false;
  const distance = calculateDistance(restaurantLat, restaurantLng, coordinates.latitude, coordinates.longitude);
  const fee = Number(DATA.restaurant.deliveryBaseFee || 0) + (distance * Number(DATA.restaurant.deliveryFeePerKm || 0));
  window.autoDeliveryDistanceKm = distance;
  window.autoDeliveryFee = fee;
  window.autoDeliveryCoordinates = { lat: coordinates.latitude, lng: coordinates.longitude };
  updateCheckoutTotal(fee, `${distance.toFixed(1)} km`);
  updateCheckoutReview();
  return true;
}

function prepareCheckoutLocation() {
  const group = document.getElementById('checkoutSavedAddressesGroup');
  if (group) group.style.display = 'none';
  const select = document.getElementById('checkoutSavedAddresses');
  if (select) select.value = '';
  window.autoDeliveryFee = null;
  window.autoDeliveryDistanceKm = null;
  window.autoDeliveryCoordinates = null;
  window.autoDeliveryAccuracy = null;
  window.autoDeliveryLocationUpdatedAt = '';
  checkoutLocationBaseAddress = '';
  setCheckoutHouseNumber('');
  const savedRecords = confirmedSavedAddressRecords(currentUser);
  renderCheckoutSavedAddresses();
  const savedCoordinates = checkoutLocationCoordinates({ latitude: currentUser?.deliveryLatitude, longitude: currentUser?.deliveryLongitude });
  const savedAddress = String(currentUser?.deliveryAddress || '').trim();
  const currentRecord = savedRecords.find(record => savedCoordinates && savedAddress && record.address.toLowerCase() === savedAddress.toLowerCase() && record.latitude === savedCoordinates.latitude && record.longitude === savedCoordinates.longitude);
  const button = document.getElementById('checkoutLocationButton');
  if (currentRecord) {
    applySavedCheckoutAddress(currentRecord);
  } else if (savedCoordinates && savedAddress) {
    window.autoDeliveryCoordinates = { lat: savedCoordinates.latitude, lng: savedCoordinates.longitude };
    const savedBaseAddress = String(currentUser?.deliveryAddressBase || savedAddress).trim();
    const savedHouseNumber = currentUser?.deliveryAddressBase ? normalizeCheckoutHouseNumber(currentUser?.deliveryHouseNumber) : '';
    setCheckoutLocationAddress(savedBaseAddress, { baseAddress: savedBaseAddress, houseNumber: savedHouseNumber });
    setCheckoutLocationStatus(savedHouseNumber ? 'Endereço confirmado pela última localização autorizada.' : 'Localização confirmada. Informe o número da casa para continuar.', savedHouseNumber ? 'success' : 'error');
    if (button) button.textContent = 'Atualizar localização';
    applyCheckoutDeliveryQuote(savedCoordinates);
  } else {
    setCheckoutLocationAddress('');
    setCheckoutLocationStatus(savedAddress ? 'Para confirmar o endereço antigo, ative sua localização novamente.' : 'O endereço será confirmado a partir da posição do seu aparelho.');
    if (button) button.textContent = 'Sua localização';
  }
}

function checkoutLocationErrorMessage(error) {
  if (!navigator.geolocation) return 'Este navegador não oferece localização automática.';
  if (error?.code === 1) return 'Permita o acesso à localização para preencher o endereço automaticamente.';
  if (error?.code === 2) return 'Não foi possível obter sua posição. Verifique o sinal e tente novamente.';
  if (error?.code === 3) return 'A localização demorou demais. Tente novamente em um local com sinal.';
  return 'Não foi possível confirmar sua localização. Tente novamente.';
}

function readCurrentDevicePosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation?.getCurrentPosition) { reject(new Error('geolocation-unavailable')); return; }
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });
}

async function requestCheckoutLocation() {
  if (checkoutLocationRequestInFlight) return false;
  const button = document.getElementById('checkoutLocationButton');
  const previousAddress = String(document.getElementById('checkoutAddress')?.value || '').trim();
  const previousCoordinates = checkoutLocationCoordinates();
  checkoutLocationRequestInFlight = true;
  if (button) { button.disabled = true; button.textContent = 'Localizando…'; }
  setCheckoutLocationStatus('Solicitando a localização do seu aparelho…');
  try {
    const position = await readCurrentDevicePosition();
    const latitude = Number(position?.coords?.latitude);
    const longitude = Number(position?.coords?.longitude);
    const accuracy = Number(position?.coords?.accuracy);
    const coordinates = checkoutLocationCoordinates({ latitude, longitude });
    if (!coordinates) throw new Error('invalid-coordinates');
    setCheckoutLocationStatus('Posição confirmada. Identificando o endereço…');
    const address = await reverseGeocodeLocation(coordinates.latitude, coordinates.longitude);
    window.autoDeliveryCoordinates = { lat: coordinates.latitude, lng: coordinates.longitude };
    window.autoDeliveryAccuracy = Number.isFinite(accuracy) ? accuracy : null;
    window.autoDeliveryLocationUpdatedAt = new Date().toISOString();
    setCheckoutLocationAddress(address, { baseAddress: address, houseNumber: '' });
    const quoteReady = !DATA?.restaurant?.useRadiusDelivery || applyCheckoutDeliveryQuote(coordinates);
    setCheckoutLocationStatus(quoteReady ? 'Localização confirmada. Agora informe o número da casa.' : 'Localização confirmada. Informe o número da casa; a loja ainda precisa configurar sua posição para calcular a taxa por raio.', quoteReady ? '' : 'error');
    window.setTimeout(() => document.getElementById('checkoutHouseNumber')?.focus(), 0);
    if (button) button.textContent = 'Atualizar localização';
    return quoteReady;
  } catch (error) {
    window.autoDeliveryFee = null;
    window.autoDeliveryDistanceKm = null;
    if (previousCoordinates && previousAddress) {
      window.autoDeliveryCoordinates = { lat: previousCoordinates.latitude, lng: previousCoordinates.longitude };
      setCheckoutLocationAddress(previousAddress);
      setCheckoutLocationStatus('Não foi possível atualizar agora. O endereço confirmado anteriormente foi mantido.', 'error');
      if (button) button.textContent = 'Atualizar localização';
    } else {
      window.autoDeliveryCoordinates = null;
      setCheckoutLocationAddress('');
      setCheckoutLocationStatus(error?.message === 'restaurant-location-unavailable' ? 'A localização foi obtida, mas a loja ainda não configurou sua posição para calcular a entrega.' : checkoutLocationErrorMessage(error), 'error');
      if (button) button.textContent = 'Sua localização';
    }
    updateCheckoutTotalWithCoupon();
    if (previousCoordinates && previousAddress) applyCheckoutDeliveryQuote(previousCoordinates);
    return false;
  } finally {
    checkoutLocationRequestInFlight = false;
    if (button) button.disabled = false;
  }
}

function persistCustomerDeliveryLocation(location) {
  const coordinates = checkoutLocationCoordinates(location);
  const baseAddress = String(location?.baseAddress || '').trim();
  const houseNumber = normalizeCheckoutHouseNumber(location?.houseNumber);
  const address = String(location?.address || composeCheckoutAddress(baseAddress, houseNumber)).trim();
  if (!currentUser || !coordinates || !address || !houseNumber) return false;
  const updatedAt = location.updatedAt || new Date().toISOString();
  const record = { id:`location_${Date.now()}_${coordinates.latitude.toFixed(6)}_${coordinates.longitude.toFixed(6)}`, address, baseAddress: baseAddress || address, houseNumber, latitude:coordinates.latitude, longitude:coordinates.longitude, accuracy:Number.isFinite(Number(location.accuracy)) ? Number(location.accuracy) : null, updatedAt, source:'browser_geolocation' };
  const previous = confirmedSavedAddressRecords(currentUser).filter(item => item.address.toLowerCase() !== address.toLowerCase());
  const savedAddressRecords = [record, ...previous].slice(0, 10);
  const patch = { deliveryAddress: address, deliveryAddressBase: record.baseAddress, deliveryHouseNumber: houseNumber, deliveryLatitude: coordinates.latitude, deliveryLongitude: coordinates.longitude, deliveryAccuracy: record.accuracy, deliveryLocationUpdatedAt: updatedAt, deliveryLocationSource: 'browser_geolocation', savedAddressRecords, savedAddresses: savedAddressRecords.map(item => item.address) };
  currentUser = { ...currentUser, ...patch };
  window.currentUser = currentUser;
  const userRecord = (typeof users !== 'undefined' && Array.isArray(users)) ? users.find(user => String(user.id) === String(currentUser.id)) : null;
  if (userRecord) Object.assign(userRecord, patch);
  if (typeof saveUsers === 'function') saveUsers();
  if (typeof saveLocalSession === 'function') saveLocalSession(currentUser);
  return true;
}

function validateCheckoutStep(step) {
  if (step === 1) {
    if (!cart || cart.length === 0) {
      showCheckoutFeedback('Sua sacola está vazia.', 'error');
      return false;
    }
    return true;
  }
  if (step === 2) {
    const name = document.getElementById('checkoutName');
    const phone = document.getElementById('checkoutPhone');
    const address = document.getElementById('checkoutAddress');
    const houseNumber = document.getElementById('checkoutHouseNumber');
    if (!name?.value.trim() || !phone?.value.trim() || !address?.value.trim() || !houseNumber?.value.trim()) {
      showCheckoutFeedback('Preencha nome, telefone, endereço e número da casa para continuar.', 'error');
      const firstInvalid = [name, phone, address, houseNumber].find(field => !field?.value.trim());
      firstInvalid?.focus();
      return false;
    }
    if (!hasCheckoutLocation()) {
      showCheckoutFeedback('Ative “Sua localização” para confirmar o endereço da entrega.', 'error');
      setCheckoutLocationStatus('É necessário confirmar sua localização antes de continuar.', 'error');
      document.getElementById('checkoutLocationButton')?.focus();
      return false;
    }
    if (DATA.restaurant.useRadiusDelivery) {
      if (!hasAutoDeliveryQuote()) {
        showCheckoutFeedback('Aguarde o cálculo da taxa de entrega pelo endereço informado.', 'error');
        address.focus();
        return false;
      }
    } else {
      const area = document.getElementById('deliveryAreaSelect');
      if (!area?.value) {
        showCheckoutFeedback('Selecione sua área de entrega para continuar.', 'error');
        area?.focus();
        return false;
      }
    }
    return true;
  }
  if (step === 3) {
    const selected = document.querySelector('input[name="paymentMethod"]:checked');
    if (!selected) {
      showCheckoutFeedback('Escolha uma forma de pagamento.', 'error');
      return false;
    }
    if (selected.value === 'cash') {
      const change = Number(document.getElementById('cashChange')?.value) || 0;
      const total = getCheckoutTotalNumber();
      if (change > 0 && change < total) {
        showCheckoutFeedback('O valor do troco deve ser igual ou maior que o total do pedido.', 'error');
        document.getElementById('cashChange')?.focus();
        return false;
      }
    }
    return getCheckoutTotalNumber() > 0;
  }
  if (step === 4) {
    if (!validateCheckoutStep(1) || !validateCheckoutStep(2) || !validateCheckoutStep(3)) return false;
    updateCheckoutReview();
    return getCheckoutTotalNumber() > 0;
  }
  return true;
}

function goToNextCheckoutStep() {
  if (!validateCheckoutStep(checkoutStep)) return;
  setCheckoutStep(checkoutStep + 1);
}

function openCheckoutModal(){
    if (!cart || cart.length === 0) {
        alert("Seu carrinho está vazio!");
        return;
    }
    if (!currentUser) {
        alert("Por favor, faça login ou cadastre-se para finalizar o pedido.");
        openAuthModal();
        return;
    }

    // Fecha o carrinho em qualquer largura antes de abrir o checkout completo.
    const cartPanel = document.querySelector("#cartPanel");
    if (cartPanel) {
        cartPanel.style.display = 'none';
        cartPanel.classList.remove('cart-fullscreen-open');
    }
    document.body.classList.remove('cart-screen-open');

    appliedCoupon = null;
    document.querySelector("#checkoutName").value = currentUser.name || currentUser.displayName || '';
    document.querySelector("#checkoutPhone").value = currentUser.phone || '';
    renderCheckoutCartSummary();
    renderCheckoutDeliveryAreas();
    renderCheckoutSavedAddresses();
    window.PaymentHub?.syncCheckoutOptions?.();

    const deliveryAreaSelect = document.querySelector("#deliveryAreaSelect");
    const deliveryAreaGroup = document.querySelector("#deliveryAreaGroup") || deliveryAreaSelect?.closest('.form-group');
    if (DATA.restaurant.useRadiusDelivery) {
      if (deliveryAreaGroup) deliveryAreaGroup.style.display = 'none';
      deliveryAreaSelect?.removeAttribute('required');
    } else {
      if (deliveryAreaGroup) deliveryAreaGroup.style.display = 'block';
      deliveryAreaSelect?.setAttribute('required', 'required');
    }

    document.querySelector('#checkoutForm')?.setAttribute('novalidate', 'novalidate');
    prepareCheckoutLocation();
    setCheckoutStep(1, { focus: false });
    updateCheckoutTotalWithCoupon();
    document.querySelector("#checkoutModal").classList.add('open');
}

function closeCheckoutModal(){
    document.querySelector("#checkoutModal").classList.remove('open');
    document.querySelector("#checkoutForm").reset();
    appliedCoupon = null;
    window.autoDeliveryFee = null;
    window.autoDeliveryDistanceKm = null;
    window.autoDeliveryCoordinates = null;
    window.autoDeliveryAccuracy = null;
    window.autoDeliveryLocationUpdatedAt = null;
    checkoutLocationBaseAddress = '';
    setCheckoutHouseNumber('');
    setCheckoutLocationAddress('');
    setCheckoutLocationStatus('O endereço será confirmado a partir da posição do seu aparelho.');
    const locationButton = document.getElementById('checkoutLocationButton');
    if (locationButton) { locationButton.disabled = false; locationButton.textContent = 'Sua localização'; }
    document.querySelector("#couponMessage").textContent = '';
    document.querySelector("#checkoutDiscountRow").style.display = 'none';
    setCheckoutStep(1, { focus: false, keepMessage: true });
    showCheckoutFeedback('');
}


function renderCheckoutCartSummary() {
    const itemMarkup = ((cart || [])).map(item => {
        const addonLines = [];
        ((item.addons || [])).forEach(group => {
            const originalItem = getItem(item.itemId);
            const originalGroup = originalItem?.addonGroups?.find(g => g.id === group.groupId);
            ((group.selected || [])).forEach(addon => {
                if (!addon.qty || addon.qty <= 0) return;
                const originalAddon = originalGroup?.addons?.find(a => a.id === addon.addonId);
                addonLines.push(`<div class="brasa-checkout-addon">+ ${addon.qty}x ${originalAddon?.name || 'Adicional'}</div>`);
            });
        });
        const qty = Number(item.qty) || 1;
        return `<div class="brasa-checkout-item">
          <div class="brasa-checkout-item-main">
            <div class="brasa-checkout-item-name"><span class="brasa-checkout-item-qty">${qty}x</span>${item.name}</div>
            <div class="brasa-checkout-item-price">${formatBRL(Number(item.totalPrice) || 0)}</div>
          </div>${addonLines.join('')}
        </div>`;
    }).join('');
    const emptyMarkup = '<div class="small" style="color:var(--muted);text-align:center;padding:18px 0;">Sua sacola está vazia.</div>';
    ['checkoutCartSummary', 'checkoutReviewItems'].forEach(id => {
        const container = document.getElementById(id);
        if (container) container.innerHTML = itemMarkup || emptyMarkup;
    });
    updateCheckoutReview();
}

function renderCheckoutDeliveryAreas() {
    const select = document.querySelector("#deliveryAreaSelect");
    select.innerHTML = '<option value="" disabled selected>Selecione sua área...</option>';
    
    ((DATA.restaurant.deliveryAreas || [])).forEach(area => {
        const opt = document.createElement('option');
        opt.value = area.id;
        opt.dataset.fee = area.fee;
        opt.textContent = `${area.name} (${formatBRL(area.fee)})`;
        select.appendChild(opt);
    });
}

function renderCheckoutSavedAddresses() {
  const select = document.querySelector('#checkoutSavedAddresses');
  const group = document.querySelector('#checkoutSavedAddressesGroup');
  if (!select || !group) return;
  const records = confirmedSavedAddressRecords(currentUser);
  select.innerHTML = '<option value="" disabled selected>Selecione um endereço salvo...</option>';
  if (!records.length) {
    group.style.display = 'none';
    return;
  }
  group.style.display = 'block';
  records.forEach(record => {
    const opt = document.createElement('option');
    opt.value = record.id;
    opt.textContent = record.address;
    select.appendChild(opt);
  });
  const currentAddress = String(currentUser?.deliveryAddress || '').trim().toLowerCase();
  const currentCoordinates = checkoutLocationCoordinates({ latitude:currentUser?.deliveryLatitude, longitude:currentUser?.deliveryLongitude });
  const current = records.find(record => currentCoordinates && record.address.toLowerCase() === currentAddress && record.latitude === currentCoordinates.latitude && record.longitude === currentCoordinates.longitude);
  if (current) select.value = current.id;
}


function updateCheckoutTotal(deliveryFee, areaName) {
    updateCheckoutTotalWithCoupon();
}


// --- Confirmation Modal ---

function showConfirmationModal(order) {
  const summary = document.querySelector("#confirmationSummaryContent");
  summary.innerHTML = '';
  summary.classList.remove('ifood-summary-open');

  // Nome do restaurante
  const restaurantName = (typeof DATA !== 'undefined' && DATA?.restaurant?.name) ? DATA.restaurant.name : 'Restaurante';
  const restaurantEl = document.getElementById('ifoodConfirmRestaurant');
  if (restaurantEl) restaurantEl.textContent = restaurantName;

  // Código de entrega
  const confirmationPhone = String(order?.userPhone || currentUser?.phone || '').replace(/\D/g, '');
  const deliveryConfirmationCode = (confirmationPhone.slice(-4) || String(order?.id || '').replace(/\D/g, '').slice(-4)).padStart(4, '0');
  const isDelivery = String(order?.deliveryAreaName || '') !== 'Totem / Balcão' && Number(order?.deliveryFee || 0) >= 0 && order?.source !== 'totem';
  const isTotemOrder = order?.source === 'totem' || order?.serviceType === 'totem';
  const showCode = isDelivery && !isTotemOrder;

  const codeBox = document.getElementById('ifoodConfirmCodeBox');
  if (codeBox) {
    codeBox.style.display = showCode ? 'block' : 'none';
    const codeNum = document.getElementById('ifoodConfirmCode');
    if (codeNum) codeNum.textContent = deliveryConfirmationCode;
  }

  // Tempo estimado
  const etaTimeEl = document.getElementById('ifoodEtaTime');
  const etaLabelEl = document.getElementById('ifoodEtaLabel');
  if (order.preparationTime && etaTimeEl) {
    etaTimeEl.textContent = `${order.preparationTime} min`;
    if (order.estimatedReadyTime && etaLabelEl) {
      const readyTime = new Date(order.estimatedReadyTime);
      const formattedTime = readyTime.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      etaLabelEl.textContent = `Previsão: ${formattedTime}`;
    }
  } else if (etaTimeEl) {
    etaTimeEl.textContent = 'Aguarde';
    if (etaLabelEl) etaLabelEl.textContent = 'Tempo a confirmar pela loja';
  }

  // Timeline — marca etapa atual
  const statusStepMap = {pending:0, awaiting_payment:0, in_production:1, accepted:1, ready_for_delivery:2, ready:2, out_for_delivery:3, delivering:3, delivered:4};
  const currentStep = statusStepMap[order.status] !== undefined ? statusStepMap[order.status] : 0;
  const timeline = document.getElementById('ifoodConfirmTimeline');
  if (timeline) {
    timeline.querySelectorAll('.ifood-step').forEach(step => {
      const stepNum = parseInt(step.dataset.step, 10);
      step.classList.remove('ifood-step-active', 'ifood-step-done');
      if (stepNum < currentStep) step.classList.add('ifood-step-done');
      else if (stepNum === currentStep) step.classList.add('ifood-step-active');
    });
  }

  // Resumo do pedido (colapsável)
  let summaryHTML = '';
  ((order.items || [])).forEach(item => {
    summaryHTML += `
      <div class="ifood-summary-item">
        <b>${item.qty}x ${item.name}</b>
        <span>${formatBRL(item.totalPrice)}</span>
      </div>
      ${item.addons && item.addons.length > 0 ? `
        <div class="ifood-summary-addons">+ ${((item.addons || [])).map(a => `${a.qty}x ${a.name}`).join(', ')}</div>
      ` : ''}
    `;
  });

  let discountLine = '';
  if (order.discount && order.discount > 0) {
    discountLine = `
      <div class="ifood-summary-item" style="color:#28a745;">
        <b>Desconto (${order.couponCode || 'cupom'})</b>
        <span>- ${formatBRL(order.discount)}</span>
      </div>
    `;
  }

  summaryHTML += `
    <div class="ifood-summary-totals">
      <div class="ifood-summary-item">
        <span>Subtotal</span>
        <span>${formatBRL(order.subtotal)}</span>
      </div>
      ${discountLine}
      ${!isTotemOrder ? `<div class="ifood-summary-item">
        <span>Taxa de entrega (${escapeOrderText(order.deliveryAreaName || '—')})</span>
        <span>${formatBRL(order.deliveryFee)}</span>
      </div>` : ''}
      <div class="ifood-summary-item">
        <span>Pagamento</span>
        <span>${escapeOrderText(order.paymentMethod || '—')}</span>
      </div>
      <div class="ifood-summary-total-row">
        <span>TOTAL</span>
        <span>${formatBRL(order.total)}</span>
      </div>
    </div>
  `;
  summary.innerHTML = summaryHTML;

  // Toggle do resumo
  const toggleBtn = document.getElementById('ifoodSummaryToggle');
  if (toggleBtn) {
    toggleBtn.onclick = function() {
      const isOpen = summary.classList.contains('ifood-summary-open');
      if (isOpen) {
        summary.classList.remove('ifood-summary-open');
        toggleBtn.textContent = 'Ver resumo do pedido ▼';
      } else {
        summary.classList.add('ifood-summary-open');
        toggleBtn.textContent = 'Ocultar resumo ▲';
      }
    };
  }

  document.querySelector("#orderNumberDisplay").textContent = `#${order.id.substring(0, 7).toUpperCase()}`;
  document.querySelector("#confirmationModal").classList.add('open');
}

function closeConfirmationModal(){
    document.querySelector("#confirmationModal").classList.remove('open');
}


// =========================================================================
// === LISTENERS ===
// =========================================================================

function initListeners(){
  // --- Modals de Checkout/Adicionais ---
  document.querySelector("#modalCancel").addEventListener("click", closeModal);
  document.querySelector("#modalConfirm").addEventListener("click", () => {
      if (!document.querySelector("#modalConfirm").disabled) {
          addItemToCart(modalState.item, modalState.qty, modalState.addons);
      }
  });
  
  document.querySelector("#itemQtyControls").addEventListener("click", (e) => {
      if(e.target.dataset.action){
          handleQtyChange(e.target.dataset.action);
      }
  });
  
  document.querySelector("#btnCheckout").addEventListener("click", openCheckoutModal);
  document.querySelector("#checkoutCancel").addEventListener("click", closeCheckoutModal);
  document.querySelector("#checkoutClose").addEventListener("click", closeCheckoutModal);
  document.querySelector("#checkoutPrevious").addEventListener("click", () => setCheckoutStep(checkoutStep - 1));
  document.querySelector("#checkoutNext").addEventListener("click", goToNextCheckoutStep);
  document.querySelector("#checkoutForm").addEventListener("submit", finalizeOrder);
  document.querySelector("#customerOrderTrackerClose")?.addEventListener("click", hideCustomerOrderTracker);
  document.querySelector("#customerOrderTrackerDetails")?.addEventListener("click", () => {
    const orderId = window.__customerOrderTrackerOrderId;
    if (orderId) showOrderTimeline(orderId);
  });
  document.querySelector("#customerOrderTrackerMapBtn")?.addEventListener("click", () => {
    openCustomerLiveMap();
  });
  document.querySelector("#customerTrackerReopenBtn")?.addEventListener("click", () => {
    const orderId = window.__customerOrderTrackerOrderId;
    if (orderId) showCustomerOrderTracker(orderId);
  });
  document.querySelector("#customerLiveMapModalClose")?.addEventListener("click", closeCustomerLiveMap);
  document.querySelector("#customerLiveMapModal")?.addEventListener("click", (e) => {
    if (e.target.id === "customerLiveMapModal") closeCustomerLiveMap();
  });
  document.querySelectorAll("[data-checkout-step]").forEach(button => {
    button.addEventListener("click", () => {
      const targetStep = Number(button.dataset.checkoutStep);
      if (targetStep < checkoutStep) setCheckoutStep(targetStep);
      else if (targetStep === checkoutStep) setCheckoutStep(targetStep, { focus: false });
    });
  });
  document.querySelectorAll("[data-edit-checkout-step]").forEach(button => {
    button.addEventListener("click", () => setCheckoutStep(Number(button.dataset.editCheckoutStep)));
  });
  document.querySelector("#checkoutBackToMenu").addEventListener("click", closeCheckoutModal);
  
  // Lógica para mostrar o campo de troco
  document.querySelectorAll('input[name="paymentMethod"]').forEach(input => {
    input.addEventListener('change', (e) => {
        if (e.target.value === 'cash') {
            document.querySelector("#cashChangeGroup").style.display = 'block';
        } else {
            document.querySelector("#cashChangeGroup").style.display = 'none';
            document.querySelector("#cashChange").value = ''; // Limpa o valor do troco
        }
        updateCheckoutReview();
    });
  });

  // Lógica para atualizar o total ao selecionar a área de entrega
  document.querySelector("#deliveryAreaSelect").addEventListener('change', (e) => {
    const selectedOption = e.target.options[e.target.selectedIndex];
    if (selectedOption && selectedOption.dataset.fee) {
        const fee = parseFloat(selectedOption.dataset.fee);
        const name = selectedOption.textContent.split('(')[0].trim();
        updateCheckoutTotal(fee, name);
    }
    updateCheckoutReview();
  });
  
  document.querySelector('#checkoutLocationButton')?.addEventListener('click', requestCheckoutLocation);
  document.querySelector('#checkoutHouseNumber')?.addEventListener('input', event => { event.target.value = normalizeCheckoutHouseNumber(event.target.value); updateCheckoutAddressDisplay(); });
  document.querySelector('#checkoutSavedAddresses')?.addEventListener('change', event => {
    const record = confirmedSavedAddressRecords(currentUser).find(item => String(item.id) === String(event.target.value));
    if (record) applySavedCheckoutAddress(record);
  });

  // --- Modals de Admin ---
  document.querySelector("#btnAdminPanel").addEventListener("click", () => openAdminModal('orders'));
  document.querySelector("#tabOrders").addEventListener("click", () => showAdminTab('orders'));
  document.querySelector("#tabSales").addEventListener("click", () => showAdminTab('sales'));
  document.querySelector("#tabCustomers").addEventListener("click", () => showAdminTab('customers'));
  document.querySelector("#tabSettings").addEventListener("click", () => showAdminTab('settings'));
  document.querySelector("#tabPDV").addEventListener("click", () => showAdminTab('pdv'));
  document.querySelector("#tabMarketing")?.addEventListener("click", () => showAdminTab('marketing'));
  document.querySelector("#closeAdminModal").addEventListener("click", closeAdminModal);
  document.querySelector("#btnReset").addEventListener("click", resetDemo);

  // Formulário de Configurações da Loja
  document.querySelector("#storeSettingsForm").addEventListener("submit", saveStoreSettings);
  document.querySelector('#restaurantLocationButton')?.addEventListener('click', requestRestaurantLocation);
  document.querySelector('#restaurantAddress')?.addEventListener('input', () => {
    const captured = document.getElementById('restaurantLocationCaptured');
    if (captured?.value === 'true') {
      captured.value = 'false';
      const feedback = document.getElementById('restaurantLocationFeedback');
      if (feedback) { feedback.textContent = 'Endereço editado manualmente. Use Localização novamente para atualizar as coordenadas.'; feedback.classList.remove('is-success'); feedback.classList.add('is-error'); }
    }
  });
  document.querySelector("#btnAddDeliveryArea").addEventListener("click", addDeliveryArea);
  
  // Cupons de Desconto
  document.querySelector("#btnAddCoupon").addEventListener("click", openCouponModal);
  document.querySelector("#couponForm").addEventListener("submit", saveCoupon);
  document.querySelector("#couponCancel").addEventListener("click", closeCouponModal);
  document.querySelector("#applyCouponBtn").addEventListener("click", applyCoupon);

  // Preview da logo e da capa
  const bindImagePreview = (inputId, previewId, fit = 'contain') => {
    const input = document.getElementById(inputId);
    const preview = document.getElementById(previewId);
    if (!input || !preview) return;
    input.addEventListener('change', event => {
      const file = event.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = result => { preview.src = result.target.result; preview.style.objectFit = fit; };
      reader.readAsDataURL(file);
    });
  };
  bindImagePreview('restaurantLogoFile', 'currentLogoPreview', 'contain');
  bindImagePreview('restaurantCoverFile', 'currentCoverPreview', 'cover');

  // Informações públicas da loja
  document.querySelector('#storeInfoButton')?.addEventListener('click', () => {
    updateStoreHeader();
    setStoreInfoModal(true);
  });
  document.querySelectorAll('[data-store-info-close]').forEach(node => node.addEventListener('click', () => setStoreInfoModal(false)));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !document.getElementById('storeInfoModal')?.hidden) setStoreInfoModal(false);
  });
  
  // --- Modals de Item CRUD ---
  document.querySelector("#itemDetailsForm").addEventListener("submit", saveItemDetails);
  document.querySelector("#itemDetailsCancel").addEventListener("click", closeItemDetailsModal);

  // --- Promoções por produto ---
  document.querySelector("#promotionForm")?.addEventListener("submit", savePromotion);
  document.querySelector("#promotionCancel")?.addEventListener("click", closePromotionModal);
  document.querySelector("#promotionClear")?.addEventListener("click", clearPromotion);
  ['#promotionPrice', '#promotionDurationDays', '#promotionEnabled'].forEach(selector => {
    document.querySelector(selector)?.addEventListener('input', renderPromotionPreview);
    document.querySelector(selector)?.addEventListener('change', renderPromotionPreview);
  });
  
  // --- Modals de Imagem ---
  document.querySelector("#imageEditForm").addEventListener("submit", saveImageEdit);
  document.querySelector("#imageEditCancel").addEventListener("click", closeImageEditModal);
  document.querySelector("#itemImgFile").addEventListener("change", (e) => {
    if (e.target.files && e.target.files[0]) {
      const reader = new FileReader();
      reader.onload = (r) => {
        document.querySelector("#currentImagePreview").src = r.target.result;
      };
      reader.readAsDataURL(e.target.files[0]);
    }
  });
  
  // --- Modals de Adicionais ---
  document.querySelector("#addonManagementCancel").addEventListener("click", closeAddonManagementModal);
  document.querySelector("#addonManagementSubmit").addEventListener("click", saveAddonManagement);
  document.querySelector("#btnAddAddonGroup").addEventListener("click", addAddonGroup);

  // --- Botões de Export/Import ---
  document.querySelector("#btnExport").addEventListener("click", () => {
    const json = JSON.stringify(DATA, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cardapio_export.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });
  
  document.querySelector("#btnImport").addEventListener("click", () => {
    document.querySelector("#fileImport").click();
  });
  
  document.querySelector("#fileImport").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (file && confirm("Importar o arquivo JSON irá substituir TODO o cardápio e configurações atuais. Continuar?")) {
      const reader = new FileReader();
      reader.onload = async (event) => {
        try {
          const importedData = JSON.parse(event.target.result);
          DATA = importedData;
          await saveMenuData(); // Salva os dados importados no Firebase
          renderAll();
          alert("Cardápio importado e salvo no Firebase com sucesso!");
        } catch (err) {
          alert("Erro ao processar o arquivo JSON. Verifique o formato.");
          console.error(err);
        }
      };
      reader.readAsText(file);
    }
    // Limpa o input file para permitir importar o mesmo arquivo novamente
    e.target.value = null; 
  });


  // --- Botões de Autenticação/Perfil ---
  document.querySelector("#userBadge").addEventListener("click", () => {
      if(currentUser){
          openProfileModal();
      } else {
          openAuthModal();
      }
  });
  document.querySelector("#tabLogin").addEventListener("click", showLoginForm);
  document.querySelector("#tabRegister").addEventListener("click", showRegisterForm);
  const openPartnerApplication = () => { document.querySelector("#authModal")?.classList.remove("open"); document.querySelector("#partnerApplicationModal")?.classList.add("open"); document.querySelector("#partnerAppName")?.focus(); };
  document.querySelector("#storeCourierInvite")?.addEventListener("click", openPartnerApplication);
  document.querySelector("#partnerApplicationClose")?.addEventListener("click", () => document.querySelector("#partnerApplicationModal")?.classList.remove("open"));
  document.querySelector("#partnerApplicationCancel")?.addEventListener("click", () => document.querySelector("#partnerApplicationModal")?.classList.remove("open"));
  function showPartnerApplicationStatus(kind = 'success', title = 'Solicitação em análise', message = 'Sua ficha foi recebida e está em análise pela Central. Retornaremos pelo WhatsApp informado.') {
    let modal = document.getElementById('partnerApplicationStatusModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'partnerApplicationStatusModal';
      modal.className = 'modal';
      modal.innerHTML = '<div class="card partner-status-card" role="dialog" aria-modal="true" aria-labelledby="partnerStatusTitle"><div class="partner-status-icon" aria-hidden="true">✓</div><div><small class="partner-status-kicker">Rede Supremo</small><h3 id="partnerStatusTitle"></h3><p id="partnerStatusMessage"></p></div><button type="button" class="btn partner-status-close" id="partnerApplicationStatusClose">Fechar</button></div>';
      document.body.appendChild(modal);
      document.getElementById('partnerApplicationStatusClose')?.addEventListener('click', () => {
        modal.classList.remove('open');
        document.getElementById('partnerApplicationModal')?.classList.remove('open');
      });
      modal.addEventListener('click', event => {
        if (event.target === modal) {
          modal.classList.remove('open');
          document.getElementById('partnerApplicationModal')?.classList.remove('open');
        }
      });
    }
    document.getElementById('partnerStatusTitle').textContent = title;
    document.getElementById('partnerStatusMessage').textContent = message;
    modal.classList.toggle('is-error', kind === 'error');
    document.getElementById('partnerApplicationModal')?.classList.remove('open');
    document.getElementById('authModal')?.classList.remove('open');
    modal.classList.add('open');
  }

  document.querySelector("#partnerApplicationForm")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const value = id => form.querySelector(`#${id}`)?.value.trim() || '';
    const name = value('partnerAppName'), phone = value('partnerAppPhone'), phoneNormalized = phone.replace(/\D/g, ''), email = value('partnerAppEmail').toLowerCase(), cpf = (form.querySelector('#partnerAppCpf')?.value || '').replace(/\D/g, ''), city = value('partnerAppCity');
    if(!name || name.split(/\s+/).length < 2 || phoneNormalized.length < 8 || !/^\S+@\S+\.\S+$/.test(email) || cpf.length !== 11 || !city || !form.querySelector('#partnerAppConsent')?.checked){ alert('Preencha nome completo, WhatsApp, e-mail, CPF, cidade e aceite o termo.'); return; }
    const submit = form.querySelector('button[type="submit"]'), originalLabel = submit?.textContent || 'Enviar ficha';
    if(submit){submit.disabled=true;submit.textContent='Enviando…';}
    const applicationId = `store_app_${Date.now()}_${Math.random().toString(36).slice(2,8)}`;
    const application = {id:applicationId,name,phone,phoneNormalized,email,cpf,city,vehicleType:form.querySelector('#partnerAppVehicle')?.value || 'Moto',vehicleModel:value('partnerAppModel'),vehiclePlate:(form.querySelector('#partnerAppPlate')?.value || '').trim().toUpperCase(),availability:form.querySelector('#partnerAppAvailability')?.value || '',experience:value('partnerAppExperience'),status:'under_review',requestType:'courier',source:'store_partner_application',storeId:(window.STORE_IDENTITY || {}).storeId || '',storeName:(window.STORE_IDENTITY || {}).storeName || '',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
    try {
      const local = JSON.parse(localStorage.getItem('cardapio_courier_applications_v1') || '[]');
      local.push(application); localStorage.setItem('cardapio_courier_applications_v1', JSON.stringify(local.slice(-100)));
      form.reset(); document.querySelector('#partnerApplicationModal')?.classList.remove('open'); showPartnerApplicationStatus('success');
    } catch(error) {
      console.error('Falha ao salvar candidatura de parceiro neste dispositivo:', error);
      alert('Não foi possível salvar a ficha neste dispositivo. Verifique o armazenamento e tente novamente.');
    } finally { if(submit){submit.disabled=false;submit.textContent=originalLabel;} }
  });
  document.querySelector("#loginCancel").addEventListener("click", closeAuthModal);
  document.querySelector("#registerCancel").addEventListener("click", closeAuthModal);
  document.querySelector("#loginSubmit").addEventListener("click", doLogin);
  document.querySelector("#registerSubmit").addEventListener("click", doRegister);
  document.querySelector("#logoutBtn").addEventListener("click", () => {
      if(confirm("Deseja realmente sair da conta?")) logoutUser();
  });
  document.querySelector("#closeProfile").addEventListener("click", closeProfileModal);
  document.querySelector("#closeProfileTop")?.addEventListener("click", closeProfileModal);
  document.querySelector("#profileLogoutBtn")?.addEventListener("click", () => {
      if(confirm("Deseja realmente sair da sua conta?")) logoutUser();
  });
  document.querySelectorAll(".client-profile-nav [data-profile-target]").forEach(button => {
      button.addEventListener("click", () => activateProfileSection(button.dataset.profileTarget, button));
  });
  
  // --- Footer/Carrinho Mobile ---
  // Usa delegação de eventos para continuar funcionando mesmo quando o rodapé
  // ou o painel são re-renderizados por outras rotinas da loja.
  document.addEventListener("click", (event) => {
    const button = event.target.closest?.("#btnViewCart");
    if (!button) return;
    const cartPanel = document.querySelector("#cartPanel");
    if (!cartPanel) return;
    event.preventDefault();
    // Retira o painel do grid da página e o transforma em overlay real de viewport.
    if (cartPanel.parentElement !== document.body) document.body.appendChild(cartPanel);
    cartPanel.classList.add('cart-fullscreen-open');
    cartPanel.style.display = 'block';
    document.body.classList.add('cart-screen-open');
  });



  // --- Fechar modais ao clicar no overlay ---
  document.querySelector("#modal").addEventListener("click", (e) => { if(e.target.id === "modal"){ closeModal(); } });
  document.querySelector("#itemDetailsModal").addEventListener("click", (e) => { if(e.target.id === "itemDetailsModal"){ closeItemDetailsModal(); } });
  document.querySelector("#addonManagementModal").addEventListener("click", (e) => { if(e.target.id === "addonManagementModal"){ closeAddonManagementModal(); } });
  document.querySelector("#imageEditModal").addEventListener("click", (e) => { if(e.target.id === "imageEditModal"){ closeImageEditModal(); } });
  document.querySelector("#authModal").addEventListener("click", (e) => { if(e.target.id === "authModal"){ closeAuthModal(); } });
  document.querySelector("#profileModal").addEventListener("click", (e) => { if(e.target.id === "profileModal"){ closeProfileModal(); } });
  document.querySelector("#checkoutModal").addEventListener("click", (e) => { if(e.target.id === "checkoutModal"){ closeCheckoutModal(); } });
  document.querySelector("#adminModal").addEventListener("click", (e) => { if(e.target.id === "adminModal"){ closeAdminModal(); } });
  document.querySelector("#confirmationModal").addEventListener("click", (e) => { if(e.target.id === "confirmationModal"){ closeConfirmationModal(); } });
  document.querySelector("#couponModal").addEventListener("click", (e) => { if(e.target.id === "couponModal"){ closeCouponModal(); } });
  document.querySelector("#closeConfirmationModal").addEventListener("click", closeConfirmationModal);
}

// === INICIALIZAÇÃO FINAL ===

document.addEventListener("DOMContentLoaded", () => {
  users = loadUsers().map(user => ({ ...user }));
  saveUsers();
  initListeners();
  applyLocalSession();
  fetchMenuData(); // Firebase permanece apenas como fonte de dados do PDV.
  mountBrasaPdvShell();
});

function mountBrasaPdvShell(){
  // A faixa operacional foi removida do cardápio público para manter a experiência limpa.
  // Esta atualização permanece inócua para preservar a chamada existente no boot.
  const refreshRail = () => {
    const items = Array.isArray(cart) ? cart : [];
    const quantity = items.reduce((total, item) => total + (item.qty || 1), 0);
    const selection = document.getElementById("brasaPdvSelection");
    const total = document.getElementById("brasaPdvTotal");
    const kitchen = document.getElementById("brasaPdvKitchen");
    if(selection) selection.textContent = quantity ? `${quantity} item${quantity > 1 ? "s" : ""} na comanda` : "Escolha os itens";
    if(total) total.textContent = document.getElementById("total")?.textContent || "R$ 0,00";
    if(kitchen) kitchen.textContent = quantity ? "Pronto para enviar" : "Aguardando comanda";
  };

  const previousRenderCart = renderCart;
  renderCart = function(){ previousRenderCart(); refreshRail(); };
  refreshRail();
}

// =========================================================================
// === EXPOSIÇÃO GLOBAL DE FUNÇÕES (CORREÇÃO DE ONCLICK/ONCHANGE) ===
// Funções chamadas a partir de HTML gerado dinamicamente precisam estar no escopo global (window)
// =========================================================================
window.updateOrderStatus = updateOrderStatus;
window.removeUserAddress = removeUserAddress;
window.addAddonGroup = addAddonGroup;
window.removeAddonGroup = removeAddonGroup;
window.addAddonItem = addAddonItem;
window.removeAddonItem = removeAddonItem;
window.updateAddonGroupProp = updateAddonGroupProp;
window.updateAddonItemProp = updateAddonItemProp;
window.removeDeliveryArea = removeDeliveryArea;
window.updateDeliveryAreaProp = updateDeliveryAreaProp;
window.removeCoupon = removeCoupon;

// Callbacks dos painéis dinâmicos de Configurações da Loja.
// O HTML desses painéis é gerado em um script de módulo; por isso os handlers
// chamados por onclick/onchange precisam ser publicados explicitamente em window.
window.toggleSmartCouponRule = toggleSmartCouponRule;
window.editSmartCouponRule = editSmartCouponRule;
window.editAreaRule = editAreaRule;
window.deleteAreaRule = deleteAreaRule;
window.addNewAreaRule = addNewAreaRule;
window.exportSmartCouponHistory = exportSmartCouponHistory;
window.saveReferralConfig = saveReferralConfig;

window.editCategory = editCategory;
window.removeCategory = removeCategory;
window.openCategoryEditor = openCategoryEditor;
window.closeCategoryEditor = closeCategoryEditor;
window.saveCategoryEditor = saveCategoryEditor;

// === FUNÇÕES DE AVALIAÇÃO ===
window.openFeedbackModal = openFeedbackModal;
window.submitFeedback = submitFeedback;
window.renderReviewsOnItemPage = renderReviewsOnItemPage;
window.renderReviewsAdminPanel = renderReviewsAdminPanel;

// === FUNÇÕES DE REFERRAL ===
window.handleReferralCode = handleReferralCode;
window.copyReferralCode = copyReferralCode;
window.renderReferralPanel = renderReferralPanel;




// ======= PDV (Mesas) — Inserido automaticamente =======

/**
 * Renderiza as mesas no painel PDV (#pdvTablesGrid).
 * Usa DATA.restaurant.tables — mantido em Firestore via saveMenuData().
 */
document.addEventListener("DOMContentLoaded", () => {
    const grid = document.querySelector("#pdvTablesGrid");
    if (!grid) return;

    grid.addEventListener("click", (e) => {
        const button = e.target.closest("button[data-table-id]");
        if (!button) return;

        const tableId = button.dataset.tableId;
        const action = button.dataset.action;

        if (action === "show-details") {
            // Se a mesa estiver ocupada, abre o modal de detalhes.
            // Se estiver livre, abre o modal de detalhes para adicionar a primeira comanda avulsa ou item.
            openTableDetailsModal(tableId);
        } else if (action === "open-comanda") {
            // Este bloco não é mais necessário, pois o show-details cobre ambos os casos
            openPDVOrderModal(tableId);
        }
    });
});

function renderPDVTables(){
    if(window.renderProfessionalPdv){ window.renderProfessionalPdv(); return; }
    const grid = document.querySelector("#pdvTablesGrid");
    if(!grid) return;
    grid.innerHTML = '';

    const tables = (DATA && DATA.restaurant && DATA.restaurant.tables) ? DATA.restaurant.tables : [];

    tables.forEach(table => {
        const div = document.createElement('div');
        // Novo status: 'livre' (padrão), 'ocupada' (tem orderId), 'fechada' (status final, não usado aqui)
        const isOccupied = !!table.orderId;
        const status = isOccupied ? 'ocupada' : 'livre';
        
        let bg = '#f1f1f1';
        let color = '#555';
        if(status === 'livre') {
            bg = '#e6ffe6'; // Verde claro
            color = '#28a745';
        }
        if(status === 'ocupada') {
            bg = '#fff3cd'; // Amarelo claro
            color = '#ffc107';
        }
        
        div.style.cssText = `background:${bg};border-radius:10px;padding:16px;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,0.05);border:1px solid #eee;`;
        
        let html = `<strong style="display:block;margin-bottom:6px">${table.name || 'Mesa'}</strong><small style="color:${color}">Status: ${status.toUpperCase()}</small>`;
        
        // Se a mesa estiver ocupada, mostra "Pedidos", senão mostra "Abrir Comanda"
        // O botão "Pedidos" agora abre o modal de detalhes, que permite adicionar itens ou comandas
        html += `<button class=\"btn\" style=\"margin-top:10px; padding: 8px 12px; font-size: 14px; background: var(--primary);\" data-action=\"show-details\" data-table-id=\"${table.id}\">${isOccupied ? 'Pedidos' : 'Abrir Comanda'}</button>`;
        
        div.innerHTML = html;
        grid.appendChild(div);
    });

    // botão adicionar mesa (admin)
    if(isAdmin){
        const btn = document.createElement('button');
        btn.className = 'btn';
        btn.style.cssText = 'background:#28a745;color:#fff;width:100%;margin-top:8px;padding:12px;border-radius:8px;';
        btn.textContent = '+ Adicionar Nova Mesa';
        btn.addEventListener('click', async () => {
            const name = prompt('Nome da nova mesa:', 'Mesa ' + ((tables && tables.length) ? (tables.length + 1) : 1));
            if(!name) return;
            const newTable = { id: Date.now().toString(), name: name, status: 'livre', pedidos: [] };
            if(!DATA.restaurant) DATA.restaurant = {};
            if(!Array.isArray(DATA.restaurant.tables)) DATA.restaurant.tables = [];
            DATA.restaurant.tables.push(newTable);
            await saveMenuData();
            renderPDVTables();
            alert('Mesa adicionada: ' + name);
        });
        grid.appendChild(btn);
    }
}

/**
 * Abre o modal de pedido para a mesa selecionada.
 * Se admin clicar em um item, usa addItemToCart que já suporta PDV quando pdvCartState.tableId está setado.
 */
function openPDVOrderModal(tableId, existingOrderId = null){
    if (window.openProfessionalPdvOrder) {
        window.openProfessionalPdvOrder(tableId, existingOrderId);
    }
}

/**
 * Renderiza o carrinho local do PDV com base em pdvCartState.items
 */
function renderPDVCart(){
    if (window.renderProfessionalPdv) window.renderProfessionalPdv();
}

/**
 * Fecha modal PDV e limpa estado de pdvCartState.tableId (mantém itens até finalizar)
 */
function closePDVOrderModal(){
    if (window.renderProfessionalPdv) window.renderProfessionalPdv();
}

// Função auxiliar para fechar os modais de comanda e restaurar o z-index
function closeComandaModals() {
    document.querySelector("#comandaChoiceModal").classList.remove('open');
    document.querySelector("#comandaModal").classList.remove('open');
    document.querySelector("#comandaPesoModal").classList.remove('open');
    document.querySelector("#comandaChoiceModal").style.zIndex = '';
    document.querySelector("#comandaModal").style.zIndex = '';
    document.querySelector("#comandaPesoModal").style.zIndex = '';
}

// ==== Drawer de Pedidos ====
(function(){
  const root = document;
  function $(sel){ return root.querySelector(sel); }
  // Guard: if elements not yet present, retry
  function openOrdersDrawerHandler(){
    if (!currentUser) { openAuthModal(); return; }
    renderOrdersDrawer();
    document.getElementById('ordersDrawer').classList.add('open');
  }
  function closeOrdersDrawerHandler(){
    document.getElementById('ordersDrawer').classList.remove('open');
  }
  // attach when DOM ready
  document.addEventListener('DOMContentLoaded', function(){
    if(document.querySelector("#btnViewOrders")) document.querySelector("#btnViewOrders").addEventListener('click', openOrdersDrawerHandler);
    if(document.querySelector("#closeOrdersDrawer")) document.querySelector("#closeOrdersDrawer").addEventListener('click', closeOrdersDrawerHandler);
  });
  // also attach immediately if possible
  if(document.querySelector("#btnViewOrders")) document.querySelector("#btnViewOrders").addEventListener('click', openOrdersDrawerHandler);
  if(document.querySelector("#closeOrdersDrawer")) document.querySelector("#closeOrdersDrawer").addEventListener('click', closeOrdersDrawerHandler);

window.reorderItems = async function(orderId) { // Tornando a função assíncrona
  const order = orders.find(o => o.id === orderId);
  if (!order) {
    alert('Pedido não encontrado.');
    return;
  }

  // === CORREÇÃO: Garantir que o DATA (cardápio) esteja carregado ===
  if (!DATA || !DATA.items) {
    alert('Carregando dados do cardápio. Tente novamente em instantes.');
    // Tenta carregar os dados. A função fetchMenuData é assíncrona.
    if (typeof fetchMenuData === 'function') {
      await fetchMenuData();
    } else {
      console.error('fetchMenuData não está definida. Não é possível carregar o cardápio.');
      alert('Erro ao carregar o cardápio. Verifique o console.');
      return;
    }
  }
  // =================================================================

  let itemsAdded = 0;
  
  order.items.forEach(item => {
    // Tenta encontrar o item original no menu (DATA.items)
    const originalItem = DATA.items.find(i => i.id === item.itemId);
    
    if (originalItem) {
      // A função addItemToCart espera: item, qty, addons.
      // O parâmetro `addons` deve ser a estrutura de seleção do modal:
      // [ { groupId: '...', selected: [ { addonId: '...', qty: 1 } ] } ]
      
      // O `item.addons` do pedido anterior (item) é provavelmente uma lista plana de addons selecionados.
      // Vamos tentar reconstruir a estrutura de seleção.
      
      const addonsToReorder = [];
      
      // Verifica se o item do pedido tem addons e se o item original tem grupos de addons
      if (Array.isArray(item.addons) && Array.isArray(originalItem.addonGroups)) {
        
        // Itera sobre os grupos de addons do item original (menu)
        originalItem.addonGroups.forEach(group => {
          const selectedAddons = [];
          
          // Itera sobre os addons do pedido anterior para encontrar os que pertencem a este grupo
          item.addons.forEach(addonFromOrder => {
            // Tenta encontrar o addon correspondente no grupo atual do item original
            // A busca é feita pelo NOME, pois é a informação mais estável no objeto de pedido.
            const originalAddon = group.addons.find(a => a.name === addonFromOrder.name);
            
            // Se o addon for encontrado no grupo, adiciona à lista de selecionados
            if (originalAddon) {
              selectedAddons.push({
                addonId: originalAddon.id,
                qty: addonFromOrder.qty // Usa a quantidade do pedido anterior
              });
            }
          });
          
          // Se houver addons selecionados neste grupo, adiciona ao array de reconstrução
          if (selectedAddons.length > 0) {
            addonsToReorder.push({
              groupId: group.id,
              selected: selectedAddons
            });
          }
        });
      }
      
      // Passa a estrutura reconstruída para addItemToCart
      addItemToCart(originalItem, item.qty, addonsToReorder);
      itemsAdded++;
    } else {
      console.warn(`Item com ID ${item.itemId} não encontrado no menu atual.`);
    }
  });

  if (itemsAdded > 0) {
    alert(`${itemsAdded} itens do pedido #${order.id.substring(0, 7)} foram adicionados ao seu carrinho!`);
    // Fecha o modal de pedidos
    document.getElementById('ordersDrawer').classList.remove('open');
  } else {
    alert('Nenhum item do pedido pôde ser adicionado ao carrinho. Verifique se os itens ainda estão disponíveis.');
  }
}

  window.renderOrdersDrawer = function() {
    // O drawer do cliente não usa o cadastro de motoboys. A antiga chamada
    // `loadMotoboys()` pertencia ao bloco legado removido e gerava ReferenceError.
    const list = document.getElementById('ordersDrawerList');
    if(!list) return;
    list.innerHTML = '';
    const userOrders = ((orders || [])).filter(o => currentUser && o.userId === currentUser.id);
    if (!userOrders || userOrders.length === 0) {
      list.innerHTML = '<div class="small" style="color:var(--muted);text-align:center;">Nenhum pedido encontrado.</div>';
      return;
    }
    userOrders.forEach(order => {
      const statusInfo = customerOrderStatusInfo(order);
      const div = document.createElement('div');
      div.className = 'order-item';
      div.style.cssText = 'border:1px solid #eee;border-radius:10px;padding:10px;margin-bottom:8px;box-shadow:0 4px 8px rgba(0,0,0,0.03);';
      // Geração da lista de itens detalhada
      const decisionMessage = order.decisionStatus === 'rejected' ? `<div class="order-customer-alert" style="background:rgba(150,84,84,.10);border:1px solid rgba(190,116,116,.22);color:#a85f5f;"><strong>Pedido recusado pela loja.</strong> ${escapeOrderText(order.rejectionReason || 'A loja não poderá preparar este pedido neste momento.')}</div>` : order.decisionStatus === 'accepted' ? '<div class="order-customer-alert" style="background:rgba(91,147,119,.10);border:1px solid rgba(91,147,119,.24);color:#4f8667;"><strong>Pedido aceito.</strong> A loja já iniciou a preparação.</div>' : '';
    const motoboyMessage = customerMotoboyMessage(order);
      const itemsListHtml = (order.items || []).map(item => {
        let itemHtml = `<div style="margin-left:10px; margin-top:4px; border-left:2px solid #eee; padding-left:6px;">
          ${item.qty}x ${item.name} (${formatBRL(item.totalPrice / item.qty)} cada)
          ${item.addons && item.addons.length > 0 ? `<div class="small" style="color:var(--muted); margin-left:5px;">+ ${(item.addons || []).map(a => `${a.qty}x ${a.name}`).join(', ')}</div>` : ''}
        </div>`;
        return itemHtml;
      }).join('');

      div.innerHTML = ''
        + '<div style="display:flex;justify-content:space-between;align-items:flex-start;">'
        + '<strong style="font-size:15px;">Pedido #' + (order.id ? order.id.substring(0,7) : '') + '</strong>'
        + '<span style="font-weight:600;color:' + (statusInfo.color || '#000') + '; margin-left: 10px;">' + (statusInfo.label || '') + '</span>'
        + '</div>'
        + '<div class="small" style="color:var(--muted);margin:4px 0;">'
        + 'Data: ' + (new Date(order.createdAt).toLocaleDateString()) + ' ' + (new Date(order.createdAt).toLocaleTimeString()) + '<br>'
        + 'Total: ' + formatBRL(order.total) + '<br>'
        + 'Endereço: ' + (order.address || 'Retirada no Local') + '<br>'
        + 'Pagamento: ' + (order.paymentMethod || 'N/A')
        + '</div>'
        + decisionMessage
        + motoboyMessage
        + '<div style="font-size:14px; margin-bottom:10px;">'
        + '<strong>Itens:</strong>'
        + itemsListHtml
        + '</div>'
        + '<div style="text-align:right; margin-top: 10px;">'
        + `<button class="pill" style="background: var(--primary); color: white; padding: 6px 12px; font-size: 13px;" onclick="window.reorderItems('${order.id}')">Pedir Novamente</button>`
        + '</div>';
      list.appendChild(div);
    });
  };
})();


// ==== Compatibilidade: logout (profile modal + admin) ====
document.addEventListener("DOMContentLoaded", () => {
  function attachLogout(el) {
    if (!el) return;
    el.removeEventListener("click", el._logoutHandler);
    el._logoutHandler = () => {
      if (confirm("Deseja realmente sair da conta?")) {
        if (typeof logoutUser === "function") {
          logoutUser();
        } else {
          // fallback: clear currentUser and reload UI
          currentUser = null;
          isAdmin = false;
          saveUsers();
          renderAll();
          alert("Você saiu da conta (logout fallback).");
        }
      }
    };
    el.addEventListener("click", el._logoutHandler);
  }

  const els = Array.from(document.querySelectorAll("#logoutBtn, #btnLogout, [data-action='logout']"));
  els.forEach(attachLogout);

  // Observe mutations to catch dynamically added buttons (e.g., modal injected later)
  const obs = new MutationObserver(muts => {
    muts.forEach(m => {
      m.addedNodes && m.addedNodes.forEach(node => {
        if (!(node instanceof HTMLElement)) return;
        const found = node.querySelectorAll && node.querySelectorAll("#logoutBtn, #btnLogout, [data-action='logout']");
        if (found && found.length) found.forEach(attachLogout);
        if (node.matches && (node.matches("#logoutBtn") || node.matches("#btnLogout") || node.matches("[data-action='logout']"))) attachLogout(node);
      });
    });
  });
  obs.observe(document.body, { childList: true, subtree: true });
});


// === FORÇAR: Carrinho inicia oculto em telas pequenas (mobile) ===
document.addEventListener("DOMContentLoaded", () => {
  const cartPanel = document.getElementById("cartPanel");
  if (cartPanel && window.innerWidth <= 1024) {
    cartPanel.style.display = "none";
  }
});

// === Comanda Avulsa: handler UI e envio ===
document.addEventListener("DOMContentLoaded", () => {
  // Elementos existentes
  const btnComandaAvulsa = document.getElementById("btnComandaAvulsa");
  const comandaModal = document.getElementById("comandaModal");
  const comandaForm = document.getElementById("comandaForm");
  const comandaCancel = document.getElementById("comandaCancel");

  // Novos elementos
  const comandaChoiceModal = document.getElementById("comandaChoiceModal");
  const btnComandaValor = document.getElementById("btnComandaValor");
  const btnComandaPeso = document.getElementById("btnComandaPeso");
  const comandaPesoModal = document.getElementById("comandaPesoModal");
  const comandaPesoForm = document.getElementById("comandaPesoForm");
  const comandaPesoCancel = document.getElementById("comandaPesoCancel");
  const comandaPesoWeight = document.getElementById("comandaPesoWeight");
  const comandaPesoValuePerKg = document.getElementById("comandaPesoValuePerKg");
  const comandaPesoTotal = document.getElementById("comandaPesoTotal");

  // 1. Botão principal abre o modal de escolha
  if (btnComandaAvulsa && comandaChoiceModal) {
    btnComandaAvulsa.addEventListener("click", () => {
      comandaChoiceModal.classList.add("open");
    });
  }

  // 2. Botão Comanda-Valor abre o modal existente
  if (btnComandaValor && comandaModal) {
    btnComandaValor.addEventListener("click", () => {
      comandaChoiceModal.classList.remove("open");
      comandaModal.classList.add("open");
      comandaForm.reset();
      // focus no primeiro campo
      const f = document.getElementById("comandaName");
      if (f) f.focus();
    });
  }

  // 3. Botão Comanda-Peso abre o novo modal
  if (btnComandaPeso && comandaPesoModal) {
    btnComandaPeso.addEventListener("click", () => {
      comandaChoiceModal.classList.remove("open");
      comandaPesoModal.classList.add("open");
      comandaPesoForm.reset();
      if(comandaPesoTotal) comandaPesoTotal.value = formatBRL(0);
      // focus no primeiro campo
      const f = document.getElementById("comandaPesoName");
      if (f) f.focus();
    });
  }

  // --- Comanda Avulsa (Valor Fixo) ---
  if (comandaCancel) {
    comandaCancel.addEventListener("click", () => {
      comandaModal.classList.remove("open");
      comandaForm.reset();
    });
  }

  if (comandaForm) {
    comandaForm.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const name = document.getElementById("comandaName").value.trim();
      // Adicionado replace para garantir que o ponto seja usado como separador decimal
      const value = parseFloat(document.getElementById("comandaValue").value.replace(',', '.')) || 0; 
      const payment = document.getElementById("comandaPayment").value;
      const cpf = document.getElementById("comandaCPF").value.trim();

      if (!name || value <= 0) {
        alert("Preencha o nome do cliente e um valor maior que zero.");
        return;
      }

      // Monta o objeto do pedido semelhante aos pedidos normais
      const newOrder = {
        userId: "comanda_" + Date.now().toString(),
        userName: name,
        userPhone: "",
        address: "",
        deliveryAreaId: "",
        deliveryAreaName: "Comanda Avulsa",
        deliveryFee: 0,
        items: [], // comanda avulsa não tem itens detalhados
        subtotal: value,
        total: value,
        paymentMethod: payment,
        cpfOnReceipt: cpf || null,
        type: "comandaAvulsa",
        status: "pending",
        createdAt: new Date().toISOString()
      };

      try {
        // usa a mesma coleção de pedidos em tempo real
        await addDoc(ordersCollectionRef, newOrder);
        // fecha modal e limpa form
        comandaModal.classList.remove("open");
        comandaForm.reset();
        alert("Comanda avulsa criada com sucesso.");
      } catch (err) {
        console.error("Falha ao salvar comanda avulsa:", err);
        alert("Erro ao criar comanda. Verifique a conexão.");
      }
    });
  }

  // --- Comanda Avulsa (Por Peso) ---
  // Lógica de cálculo automático
  function updateComandaPesoTotal() {
    // Adicionado replace para garantir que o ponto seja usado como separador decimal
    const weight = parseFloat(comandaPesoWeight.value.replace(',', '.')) || 0;
    const valuePerKg = parseFloat(comandaPesoValuePerKg.value.replace(',', '.')) || 0;
    const total = weight * valuePerKg;
    if(comandaPesoTotal) comandaPesoTotal.value = formatBRL(total);
  }

  if (comandaPesoWeight) {
    comandaPesoWeight.addEventListener("input", updateComandaPesoTotal);
  }
  if (comandaPesoValuePerKg) {
    comandaPesoValuePerKg.addEventListener("input", updateComandaPesoTotal);
  }

  // Lógica de cancelamento
  if (comandaPesoCancel) {
    comandaPesoCancel.addEventListener("click", () => {
      comandaPesoModal.classList.remove("open");
      comandaPesoForm.reset();
    });
  }

  // Lógica de submissão
  if (comandaPesoForm) {
    comandaPesoForm.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const name = document.getElementById("comandaPesoName").value.trim();
      const weight = parseFloat(comandaPesoWeight.value.replace(',', '.')) || 0;
      const valuePerKg = parseFloat(comandaPesoValuePerKg.value.replace(',', '.')) || 0;
      const total = weight * valuePerKg;
      const payment = document.getElementById("comandaPesoPayment").value;
      const cpf = document.getElementById("comandaPesoCPF").value.trim();

      if (!name || total <= 0) {
        alert("Preencha o nome do cliente, peso e valor/kg corretamente para calcular um total maior que zero.");
        return;
      }

      // Monta o objeto do pedido
      const newOrder = {
        userId: "comanda_peso_" + Date.now().toString(),
        userName: name,
        userPhone: "",
        address: "",
        deliveryAreaId: "",
        deliveryAreaName: "Comanda Avulsa (Peso)",
        deliveryFee: 0,
        items: [{
            name: `Comanda por Peso (${weight.toFixed(3)}kg @ ${formatBRL(valuePerKg)}/kg)`,
            qty: 1,
            price: total,
            totalPrice: total,
            isComandaPeso: true,
            weight: weight,
            valuePerKg: valuePerKg
        }],
        subtotal: total,
        total: total,
        paymentMethod: payment,
        cpfOnReceipt: cpf || null,
        type: "comandaAvulsaPeso",
        status: "pending",
        createdAt: new Date().toISOString()
      };

      try {
        // usa a mesma coleção de pedidos em tempo real
        await addDoc(ordersCollectionRef, newOrder);
        // fecha modal e limpa form
        comandaPesoModal.classList.remove("open");
        comandaPesoForm.reset();
        alert("Comanda por peso criada com sucesso.");
      } catch (err) {
        console.error("Falha ao salvar comanda por peso:", err);
        alert("Erro ao criar comanda. Verifique a conexão.");
      }
    });
  }
});

window.printOrder = function(orderId) {
  const order = orders.find(o => o.id === orderId);
  if (!order) return alert('Pedido não encontrado.');

  // Funções auxiliares (assumindo que já existem no escopo global do HTML)
  // formatBRL(value)
  // formatCPFCNPJ(value) - Precisa ser criada ou assumida

  // Dados fictícios ou extraídos do objeto 'order'
  const orderDate = new Date(order.createdAt).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const orderTime = new Date(order.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const deliveryTime = order.deliveryTime || '30min a 1h'; // Assumindo que o tempo de entrega está em 'order.deliveryTime' ou um valor padrão
  const storeName = order.storeName || 'Acaiteria Creamy Purple'; // Assumindo que o nome da loja está em 'order.storeName' ou um valor padrão
  const orderNumber = order.orderNumber || order.id.substring(0, 7); // Número do pedido

  // Informações do Cliente
  const clientName = order.userName || 'N/A';
  const clientCpfCnpj = order.userCpfCnpj ? formatCPFCNPJ(order.userCpfCnpj) : 'N/A'; // Assumindo formatCPFCNPJ existe
  const clientPhone = order.userPhone || 'N/A';
  const clientOrderCount = order.userOrderCount || 'N/A'; // Assumindo que a contagem de pedidos está em 'order.userOrderCount'
  const clientAddress = order.address || 'N/A';
  const clientNeighborhood = order.neighborhood || 'N/A'; // Bairro informado no endereço, quando disponível
  const clientDeliveryArea = order.deliveryAreaName || order.deliveryArea || order.neighborhood || 'N/A';

  // Informações de Pagamento
  let paymentMethod = 'N/A';
  if (order.paymentMethod === 'cash') {
    paymentMethod = 'Dinheiro' + (order.changeNeeded > 0 ? ` (Troco: ${formatBRL(order.changeNeeded)})` : '');
  } else if (order.paymentMethod === 'credit') {
    paymentMethod = 'Cartão de Crédito';
  } else if (order.paymentMethod === 'debit') {
    paymentMethod = 'Cartão de Débito';
  } else if (order.paymentMethod === 'pix') {
    paymentMethod = 'PIX';
  }

  // Valores
  const subtotal = order.subtotal || order.total - (order.deliveryFee || 0); // Assumindo que subtotal existe ou pode ser calculado
  const deliveryFee = order.deliveryFee || 0;
  const total = order.total || 0;

  // Geração da lista de itens
  const itemsList = (order.items || []).map(item => {
    let itemHtml = `<div class="footer-line"><span>${item.qty}x ${item.name}</span><span>${formatBRL(item.totalPrice / item.qty)}</span></div>`;
    if (item.addons && item.addons.length > 0) {
      item.addons.forEach(a => {
        itemHtml += `<div class="item-addon"> &nbsp; &nbsp; + ${a.qty}x ${a.name}</div>`;
      });
    }
    return itemHtml;
  }).join('');
  
  // Geração da lista de comandas avulsas
  let comandasAvulsasHtml = '';
  let totalComandas = 0;
  if (order.comandasAvulsas && order.comandasAvulsas.length > 0) {
    comandasAvulsasHtml = '<div class="line"></div><div class="bold">Comandas Avulsas:</div>';
    order.comandasAvulsas.forEach(comanda => {
      totalComandas += comanda.totalCalculado || 0;
      let detalhes = '';
      if (comanda.tipo === 'valor') {
        detalhes = `Valor Fixo`;
      } else if (comanda.tipo === 'peso') {
        detalhes = `${comanda.peso}kg x ${formatBRL(comanda.valorKg)}/kg`;
      }
      const pagamentoLabel = {
        'pix': 'PIX',
        'credit': 'Crédito',
        'debit': 'Débito',
        'cash': 'Dinheiro'
      }[comanda.pagamento] || comanda.pagamento;
      
      comandasAvulsasHtml += `<div class="footer-line"><span>${comanda.cliente} (${detalhes})</span><span>${formatBRL(comanda.totalCalculado)}</span></div>`;
      comandasAvulsasHtml += `<div class="item-addon">Pagamento: ${pagamentoLabel}${comanda.cpf ? ' | CPF: ' + comanda.cpf : ''}</div>`;
    });
  }
  
  // Total geral incluindo comandas
  const totalGeral = (order.totalGeral !== undefined) ? order.totalGeral : (total + totalComandas);

  const printContent = `
    <html>
      <head>
        <title>Comanda - Pedido #${orderNumber}</title>
        <style>
          @page { size: 58mm auto; margin: 5mm; }
          body { font-family: monospace; font-size: 10px; line-height: 1.2; white-space: pre; }
          .center { text-align: center; }
          .right { text-align: right; }
          .line { border-top: 1px dashed #000; margin: 5px 0; }
          .bold { font-weight: bold; }
          .item-line { margin-left: 5px; }
          .footer-line { display: flex; justify-content: space-between; }
          .item-addon { margin-left: 10px; }
        </style>
      

</head>
      <body>
===============================================
               COMANDA - PEDIDO
===============================================
<div class="center">${orderDate} ${orderTime}</div>
<div class="center">Entrega prevista: ${deliveryTime}</div>
<div class="center">${storeName}</div>
<div class="center bold">===============================================</div>
<div class="center bold">                Pedido:</div>
<div class="line"></div>
<div class="bold">Itens:</div>
<div class="items-list">${itemsList}</div>
${comandasAvulsasHtml}
<div class="line"></div>
<div class="bold">Cliente</div>

Nome: ${clientName}
CPF/CNPJ: ${clientCpfCnpj}
Telefone: ${clientPhone}
Quantidade de pedidos: ${clientOrderCount}
Endereço: ${clientAddress}
Área de entrega: ${clientDeliveryArea}
${clientNeighborhood !== 'N/A' ? `Bairro: ${clientNeighborhood}` : ''}
<div class="line"></div>
<div class="bold">Pagamento</div>

Forma de Pagamento: ${paymentMethod}
<div class="line"></div>
<div class="footer-line"><span>Subtotal:</span><span>${formatBRL(subtotal)}</span></div>
<div class="footer-line"><span>Taxa de entrega:</span><span>${formatBRL(deliveryFee)}</span></div>
${totalComandas > 0 ? `<div class="footer-line"><span>Comandas Avulsas:</span><span>${formatBRL(totalComandas)}</span></div>` : ''}
<div class="footer-line"><span>Total:</span><span>${formatBRL(totalGeral)}</span></div>
<div class="line"></div>
      
</body>
    </html>
  `;

  const win = window.open('', 'PRINT', 'height=600,width=400');
  win.document.write(printContent);
  win.document.close();
  win.focus();
  win.print();
}



window.__professionalPdvBridge = {
  markPdvOrderDelivered: async (orderId, paymentMethod) => {
    const order = orders.find(item => String(item.id) === String(orderId));
    const changedAt = new Date().toISOString();
    const patch = { status:'delivered', paymentStatus:'paid', paidAt:changedAt, deliveredAt:changedAt, updatedAt:changedAt, paymentMethod, payment:{...(order?.payment || {}), method:paymentMethod, status:'paid', paidAt:changedAt} };
    if (window.updateDoc && window.doc && window.db) await window.updateDoc(window.doc(window.db, 'orders', String(orderId)), patch);
    if (order) Object.assign(order, patch);
    return true;
  },
  getData: () => DATA,
  getOrders: () => orders,
  getPdvState: () => pdvCartState,
  setPdvState: (nextState) => { pdvCartState = nextState; },
  setPdvMode: (value) => { isPdvMode = value; },
  getIsAdmin: () => isAdmin || Boolean(window.__garcomSession),
  getItem,
  addItemToCart,
  openModal,
  finalizePDVOrder,
  closeTableAccount,
  saveMenuData,
  formatBRL,
  getItemSalePrice
};
