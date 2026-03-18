/* ═══════════════════════════════════════════════════════════════
   LOST IN TRADE — Frontend Application
   by LoZioGarga
═══════════════════════════════════════════════════════════════ */

// ─── State ──────────────────────────────────────────────────────
const State = {
  token: null,
  user: null,
  socket: null,
  currentRoom: null,
  currentAuction: null,
  auctions: new Map(),
  rooms: [],
  notifCount: 0,
  wins: 0,
  auctionTimers: new Map(),
};

// ─── DOM Helpers ────────────────────────────────────────────────
const $ = id => document.getElementById(id);
const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};
const fmt = n => Number(n).toLocaleString('it-IT', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const timeAgo = ts => {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return `${s}s fa`;
  if (s < 3600) return `${Math.floor(s/60)}m fa`;
  return `${Math.floor(s/3600)}h fa`;
};
const countdown = endsAt => {
  const rem = Math.max(0, endsAt - Date.now());
  const m = Math.floor(rem / 60000);
  const s = Math.floor((rem % 60000) / 1000);
  return { str: `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`, rem, urgent: rem < 30000 };
};

// ─── API ─────────────────────────────────────────────────────────
const api = {
  headers: () => ({
    'Content-Type': 'application/json',
    ...(State.token ? { Authorization: `Bearer ${State.token}` } : {})
  }),
  get: url => fetch(url, { headers: api.headers() }).then(r => r.json()),
  post: (url, body) => fetch(url, { method: 'POST', headers: api.headers(), body: JSON.stringify(body) }).then(r => r.json()),
  upload: (url, formData) => fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${State.token}` }, body: formData }).then(r => r.json()),
};

// ─── Token Mgmt ─────────────────────────────────────────────────
function saveToken(token) {
  State.token = token;
  localStorage.setItem('lit_token', token);
}
function clearToken() {
  State.token = null;
  State.user = null;
  localStorage.removeItem('lit_token');
}
function parseToken(token) {
  try {
    const base64 = token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
    return JSON.parse(atob(base64));
  } catch { return null; }
}

// ─── INIT ────────────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', async () => {
  // Show loading
  await sleep(1200);

  // Check URL for token (OAuth redirect)
  const urlParams = new URLSearchParams(window.location.search);
  const urlToken = urlParams.get('token');
  const urlError = urlParams.get('error');

  if (urlToken) {
    saveToken(urlToken);
    window.history.replaceState({}, '', '/');
  }
  if (urlError) {
    showToast('❌ Errore', 'Autenticazione fallita. Riprova.', 'outbid', 5000);
    window.history.replaceState({}, '', '/');
  }

  const storedToken = State.token || localStorage.getItem('lit_token');
  if (storedToken) {
    const user = parseToken(storedToken);
    if (user && user.exp * 1000 > Date.now()) {
      State.token = storedToken;
      State.user = user;
      await bootApp();
      return;
    } else {
      clearToken();
    }
  }

  // Show login
  hideLoading();
  showLogin();
});

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function hideLoading() {
  const ls = $('loading-screen');
  ls.style.opacity = '0';
  setTimeout(() => ls.style.display = 'none', 500);
}

// ─── LOGIN ───────────────────────────────────────────────────────
function showLogin() {
  $('login-page').classList.remove('hidden');
  setupLoginHandlers();
}

function setupLoginHandlers() {
  $('demo-login-btn').addEventListener('click', async () => {
    const username = $('demo-username').value.trim();
    if (!username || username.length < 3) {
      showToast('⚠️', 'Username troppo corto (min 3 caratteri)', 'outbid');
      return;
    }
    const btn = $('demo-login-btn');
    btn.textContent = 'Caricamento...'; btn.disabled = true;
    try {
      const data = await api.post('/auth/demo', { username });
      if (data.error) throw new Error(data.error);
      saveToken(data.token);
      State.user = parseToken(data.token);
      $('login-page').classList.add('hidden');
      await bootApp();
    } catch (e) {
      showToast('❌ Errore', e.message, 'outbid');
      btn.textContent = 'Entra →'; btn.disabled = false;
    }
  });

  $('demo-username').addEventListener('keydown', e => {
    if (e.key === 'Enter') $('demo-login-btn').click();
  });
}

// ─── BOOT APP ────────────────────────────────────────────────────
async function bootApp() {
  hideLoading();
  $('app').classList.remove('hidden');
  setupUI();
  initSocket();
  await loadDashboardData();
}

function setupUI() {
  const u = State.user;
  $('user-username').textContent = u.username;
  $('user-provider').textContent = u.provider || 'demo';
  $('user-avatar').src = u.avatar || `https://api.dicebear.com/7.x/bottts/svg?seed=${u.username}`;

  // Nav
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => {
      const view = btn.dataset.view;
      switchView(view);
      document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      closeSidebar();
    });
  });

  // Topbar menu toggle
  const sidebar = document.querySelector('.sidebar');
  let overlay = document.createElement('div');
  overlay.className = 'sidebar-overlay';
  document.body.appendChild(overlay);

  $('topbar-menu').addEventListener('click', () => {
    sidebar.classList.toggle('open');
    overlay.classList.toggle('visible');
  });
  overlay.addEventListener('click', closeSidebar);
  $('sidebar-toggle').addEventListener('click', closeSidebar);

  function closeSidebar() {
    sidebar.classList.remove('open');
    overlay.classList.remove('visible');
  }
  window.closeSidebar = closeSidebar;

  // Logout
  $('logout-btn').addEventListener('click', () => {
    clearToken();
    if (State.socket) State.socket.disconnect();
    $('app').classList.add('hidden');
    $('login-page').classList.remove('hidden');
  });

  // Notifications
  $('notif-btn').addEventListener('click', () => {
    $('notif-panel').classList.toggle('hidden');
    State.notifCount = 0;
    $('notif-badge').classList.add('hidden');
    $('notif-badge').textContent = '0';
  });
  $('notif-clear').addEventListener('click', () => {
    $('notif-list').innerHTML = '<p class="notif-empty">Nessuna notifica</p>';
    State.notifCount = 0;
    $('notif-badge').classList.add('hidden');
  });
  document.addEventListener('click', e => {
    if (!$('notif-btn').contains(e.target) && !$('notif-panel').contains(e.target)) {
      $('notif-panel').classList.add('hidden');
    }
  });

  // Dashboard refresh
  $('refresh-auctions').addEventListener('click', loadDashboardData);

  // Create auction modal
  setupCreateAuctionModal();

  // Auction detail modal
  setupAuctionModal();

  // Chat
  setupChat();
}

// ─── VIEW SWITCHING ──────────────────────────────────────────────
function switchView(name) {
  document.querySelectorAll('.view').forEach(v => {
    v.classList.add('hidden');
    v.classList.remove('active');
  });
  const target = $(`view-${name}`);
  if (target) {
    target.classList.remove('hidden');
    target.classList.add('active');
    $('topbar-title').textContent = {
      dashboard: 'Dashboard', rooms: 'Stanze',
      leaderboard: 'Classifica', 'room-detail': State.currentRoom?.name || 'Stanza'
    }[name] || name;
  }
  if (name === 'rooms') loadRooms();
  if (name === 'leaderboard') loadLeaderboard();
}

// ─── SOCKET ──────────────────────────────────────────────────────
function initSocket() {
  const socket = io({ auth: { token: State.token } });
  State.socket = socket;

  socket.on('connect', () => {
    $('conn-dot').classList.add('online');
  });
  socket.on('disconnect', () => {
    $('conn-dot').classList.remove('online');
    showToast('📡', 'Connessione persa. Riconnessione...', 'outbid');
  });
  socket.on('connect_error', (err) => {
    console.error('Socket error:', err.message);
  });

  socket.on('room:joined', ({ room }) => {
    State.currentRoom = room;
    renderRoomDetail(room);
  });

  socket.on('room:users', ({ count }) => {
    if ($('rd-users')) $('rd-users').textContent = count;
  });

  socket.on('room:user-joined', ({ username }) => {
    appendChatSystem(`${username} è entrato nella stanza`);
  });

  socket.on('room:message', (msg) => {
    appendChatMessage(msg);
  });

  socket.on('auction:new', (auction) => {
    State.auctions.set(auction.id, auction);
    renderNewAuction(auction);
    showToast('🎴', `Nuova asta: ${auction.name}`, 'info');
    addNotification('info', `🎴 Nuova asta: ${auction.name}`);
    updateStats();
  });

  socket.on('auction:bid', (auction) => {
    State.auctions.set(auction.id, auction);
    updateAuctionCard(auction);
    if (State.currentAuction?.id === auction.id) {
      updateAuctionModal(auction);
    }
    if (auction.latestBid) {
      appendChatSystem(`💰 ${auction.latestBid.bidder} ha offerto ${fmt(auction.latestBid.amount)} crediti per "${auction.name}"`);
    }
  });

  socket.on('auction:extended', ({ auctionId, endsAt, by }) => {
    const auction = State.auctions.get(auctionId);
    if (auction) {
      auction.endsAt = endsAt;
      State.auctions.set(auctionId, auction);
      showToast('⏱️', `Anti-sniping! Timer esteso di ${by}s`, 'info', 3000);
      if (State.currentAuction?.id === auctionId) {
        State.currentAuction.endsAt = endsAt;
      }
    }
  });

  socket.on('auction:ended', ({ auctionId, winner, finalBid, name, imageUrl, reserveMet }) => {
    State.auctions.delete(auctionId);
    clearInterval(State.auctionTimers.get(auctionId));
    State.auctionTimers.delete(auctionId);

    // Remove from UI
    const card = document.querySelector(`[data-auction-id="${auctionId}"]`);
    if (card) card.remove();

    // Close auction modal if open
    if (State.currentAuction?.id === auctionId) {
      closeAuctionModal();
    }

    updateStats();

    if (!reserveMet) {
      showToast('🔒', `"${name}" — prezzo di riserva non raggiunto`, 'info', 5000);
      return;
    }

    if (winner) {
      showWinnerOverlay({ winner, finalBid, name, imageUrl });
      if (winner.id === State.user.id) {
        State.wins++;
        $('stat-wins').textContent = State.wins;
      }
    } else {
      showToast('🔚', `Asta "${name}" terminata senza offerte`, 'info', 4000);
    }
  });

  socket.on('bid:error', ({ message }) => {
    showToast('⚠️', message, 'outbid', 4000);
  });

  socket.on('bid:outbid', ({ auctionId, name, newBid, newBidder }) => {
    showToast('🔴', `Sei stato superato su "${name}"!\n${newBidder}: ${fmt(newBid)} crediti`, 'outbid', 6000);
    addNotification('outbid', `🔴 Superato! ${newBidder} ha offerto ${fmt(newBid)} per "${name}"`);
  });

  socket.on('error', ({ message }) => {
    showToast('❌', message, 'outbid');
  });
}

// ─── LOAD DATA ───────────────────────────────────────────────────
async function loadDashboardData() {
  try {
    const [auctionsData, roomsData] = await Promise.all([
      api.get('/api/auctions'),
      api.get('/api/rooms')
    ]);
    State.rooms = roomsData;
    State.auctions = new Map(auctionsData.map(a => [a.id, a]));

    renderDashboardAuctions(auctionsData);
    renderRoomsPreview(roomsData.slice(0, 4));
    updateStats(auctionsData.length, roomsData.length);
  } catch (e) {
    console.error('Load error:', e);
  }
}

async function loadRooms() {
  try {
    const rooms = await api.get('/api/rooms');
    State.rooms = rooms;
    renderRoomsGrid(rooms);
  } catch (e) { console.error(e); }
}

async function loadLeaderboard() {
  try {
    const data = await api.get('/api/leaderboard');
    renderLeaderboard(data);
  } catch (e) { console.error(e); }
}

function updateStats(active, roomCount) {
  if (active !== undefined) $('stat-active').textContent = active;
  else $('stat-active').textContent = State.auctions.size;
  if (roomCount !== undefined) $('stat-rooms').textContent = roomCount;
}

// ─── RENDER FUNCTIONS ─────────────────────────────────────────────
function renderDashboardAuctions(auctions) {
  const container = $('dashboard-auctions');
  container.innerHTML = '';
  if (!auctions.length) {
    container.innerHTML = `<div class="empty-state">
      <span>🎴</span><p>Nessuna asta attiva</p>
      <small>Entra in una stanza per iniziare!</small>
    </div>`;
    return;
  }
  auctions.forEach(a => container.appendChild(createAuctionCard(a)));
  startCardTimers();
}

function createAuctionCard(a) {
  const card = el('div', 'auction-card');
  card.dataset.auctionId = a.id;

  const { str, urgent } = countdown(a.endsAt);

  const imgHtml = a.imageUrl
    ? `<img class="auction-card-img" src="${escapeHtml(a.imageUrl)}" alt="${escapeHtml(a.name)}" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"/>
       <div class="auction-card-img-placeholder" style="display:none">🎴</div>`
    : `<div class="auction-card-img-placeholder">🎴</div>`;

  card.innerHTML = `
    ${imgHtml}
    <span class="auction-live-badge">LIVE</span>
    <div class="auction-card-body">
      <div class="auction-card-name">${escapeHtml(a.name)}</div>
      <div class="auction-card-bid">
        <div>
          <div class="auction-bid-amount">${fmt(a.currentBid)}</div>
          <div class="auction-bid-credits">crediti</div>
        </div>
      </div>
      <div class="auction-card-timer${urgent ? ' urgent' : ''}" data-timer="${a.id}">${str}</div>
      <div class="auction-card-bidder">${a.currentBidder ? `👤 ${escapeHtml(a.currentBidder.username)}` : 'Nessuna offerta'}</div>
    </div>`;

  card.addEventListener('click', () => openAuctionModal(a.id));
  return card;
}

function updateAuctionCard(auction) {
  const card = document.querySelector(`[data-auction-id="${auction.id}"]`);
  if (!card) {
    // New card needed in dashboard
    const container = $('dashboard-auctions');
    const newCard = createAuctionCard(auction);
    const empty = container.querySelector('.empty-state');
    if (empty) empty.remove();
    container.appendChild(newCard);
    return;
  }

  const bidEl = card.querySelector('.auction-bid-amount');
  const bidderEl = card.querySelector('.auction-card-bidder');
  if (bidEl) {
    bidEl.textContent = fmt(auction.currentBid);
    bidEl.style.animation = 'none';
    requestAnimationFrame(() => bidEl.style.animation = '');
    bidEl.style.color = 'var(--amber)';
    setTimeout(() => bidEl.style.color = '', 1000);
  }
  if (bidderEl) {
    bidderEl.textContent = auction.currentBidder ? `👤 ${escapeHtml(auction.currentBidder.username)}` : 'Nessuna offerta';
  }
}

function renderNewAuction(auction) {
  const containers = [$('dashboard-auctions'), $('room-auctions-list')].filter(Boolean);
  containers.forEach(container => {
    const empty = container.querySelector('.empty-state');
    if (empty) empty.remove();
    const existing = container.querySelector(`[data-auction-id="${auction.id}"]`);
    if (!existing) container.appendChild(createAuctionCard(auction));
  });
}

function startCardTimers() {
  // Clear all existing timers
  State.auctionTimers.forEach(t => clearInterval(t));
  State.auctionTimers.clear();

  document.querySelectorAll('[data-timer]').forEach(el => {
    const id = el.dataset.timer;
    const interval = setInterval(() => {
      const a = State.auctions.get(id);
      if (!a) { clearInterval(interval); return; }
      const { str, urgent } = countdown(a.endsAt);
      el.textContent = str;
      el.classList.toggle('urgent', urgent);
    }, 1000);
    State.auctionTimers.set(id, interval);
  });
}

function renderRoomsPreview(rooms) {
  const container = $('rooms-preview');
  if (!container) return;
  container.innerHTML = '';
  rooms.forEach(r => container.appendChild(createRoomCard(r)));
}

function renderRoomsGrid(rooms) {
  const container = $('rooms-grid');
  container.innerHTML = '';
  rooms.forEach(r => container.appendChild(createRoomCard(r)));
}

function createRoomCard(r) {
  const card = el('div', 'room-card');
  card.style.setProperty('--room-color', r.color || 'var(--neon)');
  card.innerHTML = `
    <div class="room-icon">${r.icon || '🎴'}</div>
    <div class="room-name">${escapeHtml(r.name)}</div>
    <div class="room-desc">${escapeHtml(r.description || '')}</div>
    <div class="room-meta">
      <span>👥 ${r.users || 0}</span>
      <span>🔥 ${r.activeAuctions || 0} aste</span>
    </div>`;
  card.addEventListener('click', () => joinRoom(r.id));
  return card;
}

function renderRoomDetail(room) {
  switchView('room-detail');
  $('rd-icon').textContent = room.icon || '🎴';
  $('rd-name').textContent = room.name;
  $('rd-desc').textContent = room.description || '';
  $('rd-users').textContent = room.users || 1;

  const list = $('room-auctions-list');
  list.innerHTML = '';

  const auctions = room.activeAuctions || [];
  if (!auctions.length) {
    list.innerHTML = `<div class="empty-state small"><span>🎴</span><p>Nessuna asta attiva</p></div>`;
  } else {
    auctions.forEach(a => {
      State.auctions.set(a.id, a);
      list.appendChild(createAuctionCard(a));
    });
    startCardTimers();
  }

  $('chat-messages').innerHTML = '';
  $('topbar-title').textContent = room.name;
}

function renderLeaderboard(data) {
  const container = $('leaderboard-table');
  if (!data.length) {
    container.innerHTML = '<div class="empty-state"><span>🏆</span><p>Nessun dato</p></div>';
    return;
  }

  container.innerHTML = data.map((u, i) => {
    const rankClass = i === 0 ? 'gold' : i === 1 ? 'silver' : i === 2 ? 'bronze' : '';
    const rankIcon = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i+1}`;
    return `<div class="leaderboard-row">
      <div class="lb-rank ${rankClass}">${rankIcon}</div>
      <div class="lb-user">
        <img class="lb-avatar" src="${escapeHtml(u.avatar || `https://api.dicebear.com/7.x/bottts/svg?seed=${u.username}`)}" alt=""/>
        <span class="lb-username">${escapeHtml(u.username)}</span>
      </div>
      <div class="lb-stat">
        <div class="lb-stat-val">${u.wins}</div>
        <div class="lb-stat-label">Vittorie</div>
      </div>
      <div class="lb-stat">
        <div class="lb-stat-val">${u.bids}</div>
        <div class="lb-stat-label">Rilanci</div>
      </div>
    </div>`;
  }).join('');
}

// ─── ROOM JOIN ────────────────────────────────────────────────────
function joinRoom(roomId) {
  if (State.socket) {
    State.socket.emit('room:join', roomId);
  }

  // Update nav
  document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));

  $('back-to-rooms').onclick = () => {
    State.socket?.emit('room:leave', roomId);
    State.currentRoom = null;
    switchView('rooms');
    loadRooms();
    document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
    document.querySelector('[data-view="rooms"]').classList.add('active');
  };

  $('create-auction-btn').onclick = () => {
    $('create-auction-modal').classList.remove('hidden');
  };
}

// ─── CREATE AUCTION MODAL ─────────────────────────────────────────
function setupCreateAuctionModal() {
  const modal = $('create-auction-modal');

  $('close-create-modal').addEventListener('click', () => modal.classList.add('hidden'));
  $('cancel-create').addEventListener('click', () => modal.classList.add('hidden'));
  modal.addEventListener('click', e => { if (e.target === modal) modal.classList.add('hidden'); });

  // Image upload
  const uploadArea = $('image-upload-area');
  const fileInput = $('image-file');
  const preview = $('image-preview');
  const placeholder = $('upload-placeholder');

  uploadArea.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (!file) return;
    const formData = new FormData();
    formData.append('image', file);
    try {
      const data = await api.upload('/api/upload', formData);
      if (data.url) {
        preview.src = data.url;
        preview.classList.remove('hidden');
        placeholder.style.display = 'none';
        $('image-url').value = data.url;
      }
    } catch { showToast('❌', 'Upload fallito', 'outbid'); }
  });

  $('image-url').addEventListener('input', e => {
    const url = e.target.value.trim();
    if (url) {
      preview.src = url;
      preview.classList.remove('hidden');
      placeholder.style.display = 'none';
    } else {
      preview.classList.add('hidden');
      placeholder.style.display = '';
    }
  });

  // Reserve toggle
  $('reserve-active').addEventListener('change', e => {
    $('auction-reserve').disabled = !e.target.checked;
    if (e.target.checked) $('auction-reserve').focus();
  });

  // Submit
  $('submit-create').addEventListener('click', async () => {
    const name = $('auction-name').value.trim();
    const startingBid = parseFloat($('auction-start').value);
    const minIncrement = parseFloat($('auction-increment').value);
    const duration = parseInt($('auction-duration').value);
    const imageUrl = $('image-url').value.trim();
    const reserveActive = $('reserve-active').checked;
    const reservePrice = parseFloat($('auction-reserve').value);

    if (!name) { showToast('⚠️', 'Inserisci il nome dell\'oggetto', 'outbid'); return; }
    if (!startingBid || startingBid < 1) { showToast('⚠️', 'Valore iniziale non valido', 'outbid'); return; }
    if (reserveActive && (!reservePrice || reservePrice <= startingBid)) {
      showToast('⚠️', 'Il prezzo di riserva deve essere superiore al valore iniziale', 'outbid'); return;
    }

    const btn = $('submit-create');
    btn.disabled = true; btn.textContent = 'Lancio...';

    if (!State.currentRoom) { showToast('❌', 'Entra in una stanza prima', 'outbid'); btn.disabled = false; btn.textContent = '🔥 Lancia Asta'; return; }

    State.socket?.emit('auction:create', {
      roomId: State.currentRoom.id,
      name, imageUrl, startingBid, minIncrement, duration,
      reservePrice, reserveActive
    });

    modal.classList.add('hidden');
    btn.disabled = false; btn.textContent = '🔥 Lancia Asta';

    // Reset form
    $('auction-name').value = '';
    $('auction-start').value = '100';
    $('auction-increment').value = '10';
    $('image-url').value = '';
    preview.classList.add('hidden');
    placeholder.style.display = '';
    $('reserve-active').checked = false;
    $('auction-reserve').value = '';
    $('auction-reserve').disabled = true;
  });
}

// ─── AUCTION MODAL ────────────────────────────────────────────────
let auctionModalInterval = null;

function setupAuctionModal() {
  const modal = $('auction-modal');
  $('close-auction-modal').addEventListener('click', closeAuctionModal);
  modal.addEventListener('click', e => { if (e.target === modal) closeAuctionModal(); });

  $('submit-bid').addEventListener('click', placeBid);
  $('bid-amount').addEventListener('keydown', e => {
    if (e.key === 'Enter') placeBid();
  });
}

function openAuctionModal(auctionId) {
  const auction = State.auctions.get(auctionId);
  if (!auction) return;

  State.currentAuction = auction;
  const modal = $('auction-modal');

  updateAuctionModal(auction);
  modal.classList.remove('hidden');

  // Start timer
  clearInterval(auctionModalInterval);
  auctionModalInterval = setInterval(() => {
    const a = State.auctions.get(auctionId) || State.currentAuction;
    if (!a) { clearInterval(auctionModalInterval); return; }
    const { str, urgent } = countdown(a.endsAt);
    const timerEl = $('am-timer');
    timerEl.textContent = str;
    timerEl.className = `auction-timer-big${urgent ? ' urgent' : ''}`;
  }, 500);
}

function closeAuctionModal() {
  $('auction-modal').classList.add('hidden');
  State.currentAuction = null;
  clearInterval(auctionModalInterval);
}

function updateAuctionModal(a) {
  $('am-name').textContent = escapeHtml(a.name);

  const imgEl = $('am-image');
  if (a.imageUrl) {
    imgEl.src = a.imageUrl;
    imgEl.style.display = '';
  } else {
    imgEl.style.display = 'none';
  }

  const { str, urgent } = countdown(a.endsAt);
  $('am-timer').textContent = str;
  $('am-timer').className = `auction-timer-big${urgent ? ' urgent' : ''}`;

  $('am-current-bid').textContent = `${fmt(a.currentBid)} cr.`;
  $('am-bidder').textContent = a.currentBidder
    ? `👤 ${escapeHtml(a.currentBidder.username)}`
    : 'Nessuna offerta ancora';

  $('am-reserve').textContent = a.reserveMet
    ? '✅ Riserva raggiunta'
    : (a.reservePrice ? '🔒 Prezzo di riserva non raggiunto' : '');
  $('am-reserve').style.color = a.reserveMet ? 'var(--neon)' : 'var(--text-2)';

  const minBid = a.currentBid + a.minIncrement;
  $('bid-hint').textContent = `Rilancio minimo: ${fmt(minBid)} crediti`;

  // Bid suggestions
  const suggestions = $('bid-suggestions');
  suggestions.innerHTML = '';
  [1, 2, 5].forEach(mult => {
    const amount = a.currentBid + a.minIncrement * mult;
    const btn = el('button', 'bid-suggestion', `+${mult === 1 ? 'min' : mult + 'x'} (${fmt(amount)})`);
    btn.addEventListener('click', () => {
      $('bid-amount').value = amount;
    });
    suggestions.appendChild(btn);
  });

  // Bid history
  const histList = $('bid-history-list');
  histList.innerHTML = '';
  const history = (a.bidHistory || []).slice().reverse();
  history.forEach(b => {
    const item = el('div', 'bid-history-item');
    item.innerHTML = `
      <span class="bid-history-user">${escapeHtml(b.bidder)}</span>
      <span class="bid-history-amount">${fmt(b.amount)} cr.</span>
      <span class="bid-history-time">${timeAgo(b.timestamp)}</span>`;
    histList.appendChild(item);
  });

  // Auto-set min bid
  if (!$('bid-amount').value || parseFloat($('bid-amount').value) < minBid) {
    $('bid-amount').value = minBid;
  }
}

function placeBid() {
  if (!State.currentAuction || !State.socket) return;
  const amount = parseFloat($('bid-amount').value);
  if (isNaN(amount)) { showToast('⚠️', 'Inserisci un\'offerta valida', 'outbid'); return; }

  State.socket.emit('auction:bid', {
    auctionId: State.currentAuction.id,
    amount
  });

  $('bid-amount').value = '';
}

// ─── CHAT ─────────────────────────────────────────────────────────
function setupChat() {
  $('chat-send').addEventListener('click', sendChatMessage);
  $('chat-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') sendChatMessage();
  });
}

function sendChatMessage() {
  const input = $('chat-input');
  const msg = input.value.trim();
  if (!msg || !State.currentRoom) return;
  State.socket?.emit('room:message', { roomId: State.currentRoom.id, message: msg });
  input.value = '';
}

function appendChatMessage({ username, avatar, message, timestamp }) {
  const container = $('chat-messages');
  if (!container) return;
  const div = el('div', 'chat-msg');
  const safeAvatar = avatar || `https://api.dicebear.com/7.x/bottts/svg?seed=${username}`;
  div.innerHTML = `
    <img class="chat-msg-avatar" src="${escapeHtml(safeAvatar)}" alt=""/>
    <div class="chat-msg-body">
      <span class="chat-msg-user">${escapeHtml(username)}</span>
      <span class="chat-msg-time"> · ${timeAgo(timestamp)}</span>
      <div class="chat-msg-text">${escapeHtml(message)}</div>
    </div>`;
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
}

function appendChatSystem(text) {
  const container = $('chat-messages');
  if (!container) return;
  const div = el('div', 'chat-system', escapeHtml(text));
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
}

// ─── WINNER OVERLAY ───────────────────────────────────────────────
function showWinnerOverlay({ winner, finalBid, name, imageUrl }) {
  $('winner-item-name').textContent = name;
  $('winner-username').textContent = winner ? winner.username : '???';
  $('winner-bid').textContent = `${fmt(finalBid)} crediti`;

  const img = $('winner-img');
  if (imageUrl) { img.src = imageUrl; img.style.display = ''; }
  else img.style.display = 'none';

  // Confetti
  launchConfetti();

  $('winner-overlay').classList.remove('hidden');
  $('winner-close').onclick = () => {
    $('winner-overlay').classList.add('hidden');
    $('confetti').innerHTML = '';
  };
}

function launchConfetti() {
  const container = $('confetti');
  container.innerHTML = '';
  const colors = ['#00f5d4', '#ffb800', '#ff3366', '#9b5de5', '#ffffff'];
  for (let i = 0; i < 80; i++) {
    const piece = el('div', 'confetti-piece');
    piece.style.cssText = `
      left: ${Math.random() * 100}%;
      background: ${colors[Math.floor(Math.random() * colors.length)]};
      width: ${6 + Math.random() * 8}px;
      height: ${6 + Math.random() * 8}px;
      border-radius: ${Math.random() > 0.5 ? '50%' : '2px'};
      animation-duration: ${1.5 + Math.random() * 2}s;
      animation-delay: ${Math.random() * 0.8}s;
      opacity: ${0.7 + Math.random() * 0.3};
    `;
    container.appendChild(piece);
  }
}

// ─── NOTIFICATIONS ────────────────────────────────────────────────
function addNotification(type, text) {
  const list = $('notif-list');
  const empty = list.querySelector('.notif-empty');
  if (empty) empty.remove();

  const item = el('div', `notif-item ${type}`, escapeHtml(text));
  list.insertBefore(item, list.firstChild);

  State.notifCount++;
  const badge = $('notif-badge');
  badge.textContent = State.notifCount;
  badge.classList.remove('hidden');
}

// ─── TOASTS ───────────────────────────────────────────────────────
function showToast(icon, message, type = 'info', duration = 4000) {
  const container = $('toast-container');
  const toast = el('div', `toast ${type}`);
  toast.innerHTML = `
    <span class="toast-icon">${icon}</span>
    <div class="toast-body">
      <div class="toast-title">${escapeHtml(message.split('\n')[0])}</div>
      ${message.includes('\n') ? `<div class="toast-msg">${escapeHtml(message.split('\n').slice(1).join(' '))}</div>` : ''}
    </div>`;
  container.appendChild(toast);
  toast.addEventListener('click', () => toast.remove());
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(40px)';
    toast.style.transition = '0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

// ─── SECURITY HELPERS ─────────────────────────────────────────────
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
