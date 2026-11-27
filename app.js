/**
 * FunPaySoft Telegram Mini App (telegram-mini-app/app.js)
 * Zero-VPS синхронизация через GitHub Gist API + Telegram WebApp SDK.
 */

const GIST_FILENAME = 'funpaysoft_bridge.json';
const tgApp = window.Telegram?.WebApp;

let cfg = { gistId: '', token: '' };
let bridgeState = { snapshot: null, pendingActions: [], ackIds: [] };
let activeOrderTab = 'active';
let activeChatNodeId = null;

function $(id) {
  return document.getElementById(id);
}

function haptic(type = 'light') {
  try {
    tgApp?.HapticFeedback?.impactOccurred?.(type);
  } catch {}
}

function showToast(msg) {
  const el = $('mini-toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 2800);
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function parseHashConfig() {
  const hash = location.hash.replace(/^#/, '');
  if (hash) {
    const p = new URLSearchParams(hash);
    const gist = p.get('gist') || '';
    const token = p.get('token') || '';
    if (gist && token) {
      cfg = { gistId: gist, token };
      localStorage.setItem('fp_mini_cfg', JSON.stringify(cfg));
      return;
    }
  }
  try {
    const saved = JSON.parse(localStorage.getItem('fp_mini_cfg') || 'null');
    if (saved?.gistId && saved?.token) cfg = saved;
  } catch {}
}

async function ghFetch(method, path, body = null) {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.message || `GitHub HTTP ${res.status}`);
  return data;
}

async function pullBridgeState() {
  if (!cfg.gistId || !cfg.token) {
    $('setup-card').classList.remove('hidden');
    return;
  }
  $('setup-card').classList.add('hidden');
  try {
    const gist = await ghFetch('GET', `/gists/${cfg.gistId}`);
    const content = gist?.files?.[GIST_FILENAME]?.content;
    if (content) {
      bridgeState = JSON.parse(content);
      renderAll();
    }
  } catch (err) {
    showToast(`Ошибка загрузки: ${err.message}`);
  }
}

async function pushRemoteAction(type, payload = {}) {
  if (!cfg.gistId || !cfg.token) {
    showToast('Сначала подключите Gist Bridge');
    return;
  }
  haptic('medium');
  try {
    const gist = await ghFetch('GET', `/gists/${cfg.gistId}`);
    const current = JSON.parse(gist?.files?.[GIST_FILENAME]?.content || '{}');
    const pending = Array.isArray(current.pendingActions) ? current.pendingActions : [];
    pending.push({
      id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      payload,
      createdAt: Date.now()
    });
    await ghFetch('PATCH', `/gists/${cfg.gistId}`, {
      files: {
        [GIST_FILENAME]: {
          content: JSON.stringify({ ...current, pendingActions: pending })
        }
      }
    });
    showToast('Команда отправлена на ПК!');
  } catch (err) {
    showToast(`Ошибка отправки команды: ${err.message}`);
  }
}

/* ==================== Рендер графиков (Canvas без библиотек) ==================== */

function drawBarChart(canvasId, labels, values, barColor = '#6366f1') {
  const canvas = $(canvasId);
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const width = canvas.clientWidth || 320;
  const height = canvas.height;
  canvas.width = width * window.devicePixelRatio;
  canvas.height = height * window.devicePixelRatio;
  ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
  ctx.clearRect(0, 0, width, height);

  const maxVal = Math.max(1, ...values);
  const padBottom = 22;
  const padTop = 14;
  const chartH = height - padBottom - padTop;
  const step = width / Math.max(1, values.length);
  const barW = Math.max(6, step * 0.58);

  values.forEach((v, i) => {
    const h = (v / maxVal) * chartH;
    const x = i * step + (step - barW) / 2;
    const y = padTop + (chartH - h);

    ctx.fillStyle = barColor;
    ctx.beginPath();
    ctx.roundRect?.(x, y, barW, Math.max(2, h), 4);
    if (!ctx.roundRect) ctx.rect(x, y, barW, Math.max(2, h));
    ctx.fill();

    if (labels[i]) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(labels[i], x + barW / 2, height - 6);
    }
  });
}

/* ==================== Рендер экранов ==================== */

function renderAll() {
  const snap = bridgeState?.snapshot;
  if (!snap) return;

  // Заголовок и статус ПК (считаем онлайн, если обновление < 2 минут назад)
  $('hdr-account').textContent = `${snap.account?.username || 'FunPay'} (#${snap.account?.userId || '—'})`;
  const isFresh = Date.now() - (snap.updatedAt || 0) < 120000;
  const pcPill = $('hdr-pc-status');
  pcPill.textContent = isFresh ? '● ПК онлайн' : '● ПК офлайн';
  pcPill.classList.toggle('is-online', isFresh);

  // Баланс и KPI
  const bal = snap.balance || { available: 0, hold: 0, currency: '₽' };
  $('bal-available').textContent = `${bal.available} ${bal.currency}`;
  $('bal-hold').textContent = `${bal.hold} ${bal.currency}`;

  const m = snap.metrics || {};
  $('m-today').textContent = `${m.today?.revenue || 0} ₽`;
  $('m-today-cnt').textContent = `${m.today?.count || 0} зак.`;
  $('m-week').textContent = `${m.week?.revenue || 0} ₽`;
  $('m-week-cnt').textContent = `${m.week?.count || 0} зак.`;
  $('m-month').textContent = `${m.month?.revenue || 0} ₽`;
  $('m-month-cnt').textContent = `${m.month?.count || 0} зак.`;

  // График за 7 дней
  const series = m.dailySeries || [];
  drawBarChart(
    'sales-chart',
    series.map((s) => s.label),
    series.map((s) => s.revenue),
    '#6366f1'
  );

  // Тумблеры модулей
  const modDefs = [
    { key: 'enabled', label: '⚡ Работа расширения' },
    { key: 'autobump', label: '🚀 Автоподнятие лотов' },
    { key: 'autoresponder', label: '💬 Автоответчик' },
    { key: 'autodelivery', label: '📦 Автовыдача' },
    { key: 'antiAfk', label: '🟢 Вечный онлайн' }
  ];
  const swList = $('modules-switch-list');
  swList.innerHTML = modDefs
    .map(
      (md) => `
      <label class="switch-row">
        <span>${md.label}</span>
        <label class="switch">
          <input type="checkbox" data-mod-key="${md.key}" ${snap.modules?.[md.key] ? 'checked' : ''} />
          <span class="slider"></span>
        </label>
      </label>
    `
    )
    .join('');

  swList.querySelectorAll('input[data-mod-key]').forEach((inp) => {
    inp.addEventListener('change', () => {
      snap.modules[inp.dataset.modKey] = inp.checked;
      pushRemoteAction('toggle_module', { module: inp.dataset.modKey, value: inp.checked });
    });
  });

  renderOrders();
  renderChats();
  renderLotsAndStock();
  renderAnalytics();
}

function renderOrders() {
  const orders = bridgeState?.snapshot?.orders || [];
  const query = $('orders-search').value.trim().toLowerCase();

  const filtered = orders.filter((o) => {
    const isClosed = /закрыт|выполн|возврат|refund|отмен/i.test(o.status || '');
    if (activeOrderTab === 'active' && isClosed) return false;
    if (activeOrderTab === 'closed' && !isClosed) return false;
    if (!query) return true;
    return `${o.id} ${o.lotTitle} ${o.buyer}`.toLowerCase().includes(query);
  });

  const box = $('orders-list');
  if (filtered.length === 0) {
    box.innerHTML = `<div class="card muted">Заказов в этой категории не найдено.</div>`;
    return;
  }

  box.innerHTML = filtered
    .map((o) => {
      const mins = Math.max(0, Math.round((Date.now() - (o.ts || Date.now())) / 60000));
      return `
        <div class="item-card col">
          <div class="row-between">
            <b>#${escapeHtml(o.id)} · ${o.price} ₽</b>
            <span class="badge">${escapeHtml(o.status)}</span>
          </div>
          <div>${escapeHtml(o.lotTitle)}</div>
          <div class="row-between muted">
            <span>👤 ${escapeHtml(o.buyer)} · ${mins} мин.</span>
            <span>${o.hasReview ? '⭐ Есть отзыв' : 'Без отзыва'}</span>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderChats() {
  const chats = bridgeState?.snapshot?.chats || [];
  const listView = $('chats-list-view');
  if (chats.length === 0) {
    listView.innerHTML = `<div class="card muted">Список чатов пуст. Нажмите 🔄 для синхронизации.</div>`;
    return;
  }

  listView.innerHTML = chats
    .map(
      (c) => `
      <div class="item-card" data-chat-node="${escapeHtml(c.nodeId)}" style="cursor:pointer;">
        <div style="min-width:0;flex:1;">
          <div class="row-between">
            <b>${escapeHtml(c.username)}</b>
            <span class="muted">${escapeHtml(c.timeText)}</span>
          </div>
          <div class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(c.lastMessage)}</div>
        </div>
        ${c.unread ? '<span class="badge unread">Новое</span>' : ''}
      </div>
    `
    )
    .join('');

  listView.querySelectorAll('[data-chat-node]').forEach((el) => {
    el.addEventListener('click', () => {
      haptic('light');
      const nodeId = el.dataset.chatNode;
      const chat = chats.find((c) => String(c.nodeId) === String(nodeId));
      activeChatNodeId = nodeId;
      $('dialog-username').textContent = chat?.username || `Чат #${nodeId}`;
      $('dialog-preview').innerHTML = `<div class="muted">Последнее сообщение:</div><div class="mt-8">${escapeHtml(chat?.lastMessage || '—')}</div>`;
      listView.classList.add('hidden');
      $('chat-dialog-view').classList.remove('hidden');
    });
  });
}

function renderLotsAndStock() {
  const snap = bridgeState?.snapshot;
  const cats = snap?.categories || [];
  $('mini-cats-list').innerHTML = cats.length
    ? cats.map((c) => `
        <div class="item-card col">
          <div class="row-between">
            <b>${escapeHtml(c.title)}</b>
            <span class="badge">${c.enabled ? 'Активен' : 'Выкл'}</span>
          </div>
          <div class="muted">${escapeHtml(c.status || 'Готов к проверке')}</div>
        </div>
      `).join('')
    : '<div class="muted">Разделы автоподнятия ещё не загружены на ПК.</div>';

  const stock = snap?.stock || [];
  $('mini-stock-list').innerHTML = stock.length
    ? stock.map((s) => `
        <div class="item-card">
          <span>${escapeHtml(s.name)}</span>
          <span class="badge">${s.count} шт.</span>
        </div>
      `).join('')
    : '<div class="muted">Товары автовыдачи ещё не настроены.</div>';

  const select = $('mini-stock-select');
  select.innerHTML = stock.length
    ? stock.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (${s.count} шт.)</option>`).join('')
    : '<option value="">Нет товаров</option>';
}

function renderAnalytics() {
  const m = bridgeState?.snapshot?.metrics || {};
  const top = m.topLots || [];
  $('analytics-top-lots').innerHTML = top.length
    ? top.map((l, i) => `
        <div class="item-card">
          <span>${i + 1}. ${escapeHtml(l.title)}</span>
          <b>${l.revenue} ₽ (${l.count} шт.)</b>
        </div>
      `).join('')
    : '<div class="muted">Недостаточно данных для рейтинга.</div>';

  const hourly = m.hourly || new Array(24).fill(0);
  drawBarChart(
    'hourly-chart',
    hourly.map((_, h) => (h % 4 === 0 ? `${h}ч` : '')),
    hourly,
    '#10b981'
  );
  $('analytics-extra').textContent = `Всего закрытых заказов: ${m.closedCount || 0} · Отзывов: ${m.reviewsCount || 0}`;
}

/* ==================== События и запуск ==================== */

function setupEvents() {
  $('bottom-nav').addEventListener('click', (e) => {
    const btn = e.target.closest('.bnav-btn');
    if (!btn) return;
    haptic('light');
    const scr = btn.dataset.scr;
    document.querySelectorAll('.bnav-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('is-active', s.id === `scr-${scr}`));
  });

  $('btn-refresh').addEventListener('click', async () => {
    haptic('light');
    await pushRemoteAction('sync_now');
    setTimeout(pullBridgeState, 2000);
  });

  $('btn-save-cfg').addEventListener('click', () => {
    cfg = {
      gistId: $('cfg-gist-id').value.trim(),
      token: $('cfg-gh-token').value.trim()
    };
    localStorage.setItem('fp_mini_cfg', JSON.stringify(cfg));
    pullBridgeState();
  });

  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      haptic('light');
      activeOrderTab = btn.dataset.ordTab;
      document.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderOrders();
    });
  });

  $('orders-search').addEventListener('input', renderOrders);

  $('btn-chat-back').addEventListener('click', () => {
    $('chat-dialog-view').classList.add('hidden');
    $('chats-list-view').classList.remove('hidden');
    activeChatNodeId = null;
  });

  $('btn-dialog-send').addEventListener('click', async () => {
    const txt = $('dialog-reply-input').value.trim();
    if (!txt || !activeChatNodeId) return;
    await pushRemoteAction('send_chat', { nodeId: activeChatNodeId, text: txt });
    $('dialog-reply-input').value = '';
  });

  $('btn-mini-bump').addEventListener('click', () => pushRemoteAction('bump_all'));

  $('btn-mini-add-stock').addEventListener('click', async () => {
    const itemId = $('mini-stock-select').value;
    const lines = $('mini-stock-lines').value.trim();
    if (!itemId || !lines) {
      showToast('Выберите товар и введите строки.');
      return;
    }
    await pushRemoteAction('add_stock', { itemId, lines });
    $('mini-stock-lines').value = '';
  });
}

function init() {
  if (tgApp) {
    tgApp.ready();
    tgApp.expand();
  }
  parseHashConfig();
  setupEvents();
  pullBridgeState();
  setInterval(pullBridgeState, 10000);
}

init();
