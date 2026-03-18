require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const session = require('express-session');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

// ─── In-Memory Store ──────────────────────────────────────────────────────────
const rooms = new Map();
const auctions = new Map();
const users = new Map();      // socketId → user
const userBidCount = new Map(); // userId → { count, lastReset }

// Seed some demo rooms
const DEMO_ROOMS = [
  { id: 'pokemon',   name: 'Pokémon',     icon: '⚡', color: '#FFD700', description: 'Carte Pokémon TCG - tutte le serie' },
  { id: 'yugioh',    name: 'Yu-Gi-Oh!',   icon: '🎴', color: '#7B2FBE', description: 'Dueling Monsters & Master Duel' },
  { id: 'onepiece',  name: 'One Piece',   icon: '☠️', color: '#FF4444', description: 'One Piece Card Game' },
  { id: 'lorcana',   name: 'Lorcana',     icon: '✨', color: '#4ECDC4', description: 'Disney Lorcana TCG' },
  { id: 'general',   name: 'Generale',    icon: '🏆', color: '#FF8C42', description: 'Qualsiasi tipo di oggetto' },
];
DEMO_ROOMS.forEach(r => rooms.set(r.id, { ...r, users: new Set(), activeAuctions: [] }));

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
  secret: process.env.SESSION_SECRET || 'lost-in-trade-secret-2024',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: false,
    httpOnly: true,
    maxAge: 24 * 60 * 60 * 1000
  }
}));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false
});
app.use('/api', apiLimiter);

// ─── Auth Routes ──────────────────────────────────────────────────────────────
const axios = require('axios');
const jwt = require('jsonwebtoken');
const JWT_SECRET = process.env.JWT_SECRET || 'lit-jwt-secret-2024';

// --- Twitch OAuth ---
app.get('/auth/twitch', (req, res) => {
  const params = new URLSearchParams({
    client_id: process.env.TWITCH_CLIENT_ID || 'demo',
    redirect_uri: process.env.TWITCH_REDIRECT_URI || `http://localhost:${PORT}/auth/twitch/callback`,
    response_type: 'code',
    scope: 'user:read:email',
  });
  res.redirect(`https://id.twitch.tv/oauth2/authorize?${params}`);
});

app.get('/auth/twitch/callback', async (req, res) => {
  try {
    const { code } = req.query;
    if (!code) throw new Error('No code');
    const tokenRes = await axios.post('https://id.twitch.tv/oauth2/token', null, {
      params: {
        client_id: process.env.TWITCH_CLIENT_ID,
        client_secret: process.env.TWITCH_CLIENT_SECRET,
        code,
        grant_type: 'authorization_code',
        redirect_uri: process.env.TWITCH_REDIRECT_URI || `http://localhost:${PORT}/auth/twitch/callback`
      }
    });
    const { access_token } = tokenRes.data;
    const userRes = await axios.get('https://api.twitch.tv/helix/users', {
      headers: { Authorization: `Bearer ${access_token}`, 'Client-Id': process.env.TWITCH_CLIENT_ID }
    });
    const tUser = userRes.data.data[0];
    const user = { id: `twitch_${tUser.id}`, username: tUser.display_name, avatar: tUser.profile_image_url, provider: 'twitch' };
    const token = jwt.sign(user, JWT_SECRET, { expiresIn: '24h' });
    res.redirect(`/?token=${token}`);
  } catch (e) {
    console.error('Twitch OAuth error:', e.message);
    res.redirect('/?error=twitch_auth_failed');
  }
});

// --- TikTok OAuth ---
app.get('/auth/tiktok', (req, res) => {
  const params = new URLSearchParams({
    client_key: process.env.TIKTOK_CLIENT_KEY || 'demo',
    redirect_uri: process.env.TIKTOK_REDIRECT_URI || `http://localhost:${PORT}/auth/tiktok/callback`,
    response_type: 'code',
    scope: 'user.info.basic',
    state: uuidv4()
  });
  res.redirect(`https://www.tiktok.com/v2/auth/authorize/?${params}`);
});

app.get('/auth/tiktok/callback', async (req, res) => {
  try {
    const { code } = req.query;
    if (!code) throw new Error('No code');
    const tokenRes = await axios.post('https://open.tiktokapis.com/v2/oauth/token/', {
      client_key: process.env.TIKTOK_CLIENT_KEY,
      client_secret: process.env.TIKTOK_CLIENT_SECRET,
      code,
      grant_type: 'authorization_code',
      redirect_uri: process.env.TIKTOK_REDIRECT_URI || `http://localhost:${PORT}/auth/tiktok/callback`
    });
    const { access_token, open_id } = tokenRes.data;
    const userRes = await axios.get('https://open.tiktokapis.com/v2/user/info/', {
      params: { fields: 'display_name,avatar_url' },
      headers: { Authorization: `Bearer ${access_token}` }
    });
    const tUser = userRes.data.data.user;
    const user = { id: `tiktok_${open_id}`, username: tUser.display_name, avatar: tUser.avatar_url, provider: 'tiktok' };
    const token = jwt.sign(user, JWT_SECRET, { expiresIn: '24h' });
    res.redirect(`/?token=${token}`);
  } catch (e) {
    console.error('TikTok OAuth error:', e.message);
    res.redirect('/?error=tiktok_auth_failed');
  }
});

// --- Demo Login (for testing without OAuth credentials) ---
app.post('/auth/demo', (req, res) => {
  const { username } = req.body;
  if (!username || username.length < 3 || username.length > 20) {
    return res.status(400).json({ error: 'Username non valido (3-20 caratteri)' });
  }
  const sanitized = username.replace(/[^a-zA-Z0-9_]/g, '');
  const user = {
    id: `demo_${uuidv4().slice(0, 8)}`,
    username: sanitized,
    avatar: `https://api.dicebear.com/7.x/bottts/svg?seed=${sanitized}`,
    provider: 'demo'
  };
  const token = jwt.sign(user, JWT_SECRET, { expiresIn: '24h' });
  res.json({ token });
});

// --- Token Verify ---
app.get('/auth/me', (req, res) => {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const token = auth.split(' ')[1];
    const user = jwt.verify(token, JWT_SECRET);
    res.json({ user });
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
});

app.post('/auth/logout', (req, res) => {
  res.json({ success: true });
});

// ─── API Routes ───────────────────────────────────────────────────────────────
function authMiddleware(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ error: 'Unauthorized' });
  try {
    req.user = jwt.verify(auth.split(' ')[1], JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

// Rooms
app.get('/api/rooms', (req, res) => {
  const list = Array.from(rooms.values()).map(r => ({
    ...r,
    users: r.users.size,
    activeAuctions: r.activeAuctions.length
  }));
  res.json(list);
});

app.get('/api/rooms/:id', (req, res) => {
  const room = rooms.get(req.params.id);
  if (!room) return res.status(404).json({ error: 'Room not found' });
  const auctionList = room.activeAuctions.map(aid => {
    const a = auctions.get(aid);
    return a ? sanitizeAuction(a) : null;
  }).filter(Boolean);
  res.json({ ...room, users: room.users.size, activeAuctions: auctionList });
});

// Auctions
app.get('/api/auctions', (req, res) => {
  const list = Array.from(auctions.values())
    .filter(a => a.status === 'active')
    .map(sanitizeAuction);
  res.json(list);
});

app.get('/api/auctions/:id', (req, res) => {
  const a = auctions.get(req.params.id);
  if (!a) return res.status(404).json({ error: 'Auction not found' });
  res.json(sanitizeAuction(a));
});

// Upload image (base64 stored in memory for demo)
const multer = require('multer');
const storage = multer.memoryStorage();
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

app.post('/api/upload', authMiddleware, upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file' });
  const b64 = req.file.buffer.toString('base64');
  const dataUrl = `data:${req.file.mimetype};base64,${b64}`;
  res.json({ url: dataUrl });
});

// Create auction via API (also via socket)
app.post('/api/auctions', authMiddleware, (req, res) => {
  const { roomId, name, imageUrl, startingBid, minIncrement, duration, reservePrice, reserveActive } = req.body;
  if (!roomId || !name || !startingBid || !duration) {
    return res.status(400).json({ error: 'Campi obbligatori mancanti' });
  }
  const room = rooms.get(roomId);
  if (!room) return res.status(404).json({ error: 'Room not found' });

  const auction = createAuction({ roomId, name, imageUrl, startingBid: parseFloat(startingBid),
    minIncrement: parseFloat(minIncrement) || 1, duration: parseInt(duration),
    reservePrice: reserveActive ? parseFloat(reservePrice) : null, creator: req.user });

  io.to(roomId).emit('auction:new', sanitizeAuction(auction));
  res.json(sanitizeAuction(auction));
});

// Leaderboard
app.get('/api/leaderboard', (req, res) => {
  const board = [];
  users.forEach(u => {
    if (u.wins > 0 || u.bids > 0) board.push({ username: u.username, avatar: u.avatar, wins: u.wins || 0, bids: u.bids || 0 });
  });
  board.sort((a, b) => (b.wins * 10 + b.bids) - (a.wins * 10 + a.bids));
  res.json(board.slice(0, 20));
});

// ─── Helpers ──────────────────────────────────────────────────────────────────
function createAuction(data) {
  const id = uuidv4();
  const now = Date.now();
  const auction = {
    id, roomId: data.roomId, name: data.name,
    imageUrl: data.imageUrl || null,
    startingBid: data.startingBid,
    currentBid: data.startingBid,
    minIncrement: data.minIncrement || 1,
    duration: data.duration, // seconds
    endsAt: now + data.duration * 1000,
    reservePrice: data.reservePrice || null,
    reserveMet: !data.reservePrice,
    creator: data.creator,
    currentBidder: null,
    bidHistory: [],
    status: 'active',
    createdAt: now
  };
  auctions.set(id, auction);
  const room = rooms.get(data.roomId);
  if (room) room.activeAuctions.push(id);
  // Start timer
  scheduleAuctionEnd(auction);
  return auction;
}

function sanitizeAuction(a) {
  return {
    id: a.id, roomId: a.roomId, name: a.name,
    imageUrl: a.imageUrl, startingBid: a.startingBid,
    currentBid: a.currentBid, minIncrement: a.minIncrement,
    endsAt: a.endsAt, reserveMet: a.reserveMet,
    currentBidder: a.currentBidder,
    bidHistory: a.bidHistory.slice(-20),
    status: a.status, creator: a.creator?.username,
    createdAt: a.createdAt
  };
}

const auctionTimers = new Map();

function scheduleAuctionEnd(auction) {
  const delay = auction.endsAt - Date.now();
  if (delay <= 0) { endAuction(auction.id); return; }
  const timer = setTimeout(() => endAuction(auction.id), delay);
  auctionTimers.set(auction.id, timer);
}

function endAuction(auctionId) {
  const auction = auctions.get(auctionId);
  if (!auction || auction.status !== 'active') return;
  auction.status = 'ended';
  auctionTimers.delete(auctionId);

  const room = rooms.get(auction.roomId);
  if (room) {
    room.activeAuctions = room.activeAuctions.filter(id => id !== auctionId);
  }

  const winner = auction.reserveMet && auction.currentBidder ? auction.currentBidder : null;

  // Update winner stats
  if (winner) {
    const wUser = Array.from(users.values()).find(u => u.username === winner.username);
    if (wUser) { wUser.wins = (wUser.wins || 0) + 1; }
  }

  io.to(auction.roomId).emit('auction:ended', {
    auctionId, winner, finalBid: auction.currentBid,
    name: auction.name, imageUrl: auction.imageUrl, reserveMet: auction.reserveMet
  });
}

// Anti-sniping: extend timer if bid in last N seconds
const ANTI_SNIPE_SECONDS = 15;
const ANTI_SNIPE_EXTENSION = 15;

// ─── Socket.IO ────────────────────────────────────────────────────────────────
io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) return next(new Error('Authentication required'));
  try {
    socket.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    next(new Error('Invalid token'));
  }
});

io.on('connection', (socket) => {
  const user = socket.user;
  users.set(socket.id, { ...user, wins: 0, bids: 0, socketId: socket.id });
  console.log(`[+] ${user.username} connected (${socket.id})`);

  socket.emit('connected', { userId: user.id, username: user.username });

  // Join room
  socket.on('room:join', (roomId) => {
    socket.rooms.forEach(r => { if (r !== socket.id) socket.leave(r); });
    const room = rooms.get(roomId);
    if (!room) return socket.emit('error', { message: 'Stanza non trovata' });

    socket.join(roomId);
    room.users.add(socket.id);

    const auctionList = room.activeAuctions
      .map(aid => auctions.get(aid)).filter(Boolean).map(sanitizeAuction);

    socket.emit('room:joined', { room: { ...room, users: room.users.size, activeAuctions: auctionList } });
    io.to(roomId).emit('room:users', { count: room.users.size });
    socket.to(roomId).emit('room:user-joined', { username: user.username });
  });

  socket.on('room:leave', (roomId) => {
    socket.leave(roomId);
    const room = rooms.get(roomId);
    if (room) {
      room.users.delete(socket.id);
      io.to(roomId).emit('room:users', { count: room.users.size });
    }
  });

  // Create auction via socket
  socket.on('auction:create', (data) => {
    const { roomId, name, imageUrl, startingBid, minIncrement, duration, reservePrice, reserveActive } = data;
    if (!roomId || !name || !startingBid || !duration) {
      return socket.emit('error', { message: 'Dati asta incompleti' });
    }
    if (parseFloat(startingBid) < 0 || parseInt(duration) < 30 || parseInt(duration) > 3600) {
      return socket.emit('error', { message: 'Valori non validi' });
    }
    const auction = createAuction({
      roomId, name, imageUrl: imageUrl || null,
      startingBid: parseFloat(startingBid),
      minIncrement: parseFloat(minIncrement) || 1,
      duration: parseInt(duration),
      reservePrice: reserveActive ? parseFloat(reservePrice) : null,
      creator: user
    });
    io.to(roomId).emit('auction:new', sanitizeAuction(auction));
  });

  // Place bid
  socket.on('auction:bid', (data) => {
    const { auctionId, amount } = data;
    const auction = auctions.get(auctionId);
    if (!auction) return socket.emit('bid:error', { message: 'Asta non trovata' });
    if (auction.status !== 'active') return socket.emit('bid:error', { message: 'Asta terminata' });
    if (Date.now() >= auction.endsAt) return socket.emit('bid:error', { message: 'Asta scaduta' });

    const bidAmount = parseFloat(amount);
    const minBid = auction.currentBid + auction.minIncrement;

    if (isNaN(bidAmount) || bidAmount < minBid) {
      return socket.emit('bid:error', { message: `Rilancio minimo: ${minBid.toFixed(2)} crediti` });
    }

    // Anti-spam: max 10 bids per minute per user
    const now = Date.now();
    const bc = userBidCount.get(user.id) || { count: 0, reset: now + 60000 };
    if (now > bc.reset) { bc.count = 0; bc.reset = now + 60000; }
    if (bc.count >= 10) return socket.emit('bid:error', { message: 'Troppi rilanci! Attendi un momento.' });
    bc.count++;
    userBidCount.set(user.id, bc);

    // Cannot outbid yourself
    if (auction.currentBidder?.id === user.id) {
      return socket.emit('bid:error', { message: 'Sei già il miglior offerente!' });
    }

    const prevBidder = auction.currentBidder;
    auction.currentBid = bidAmount;
    auction.currentBidder = { id: user.id, username: user.username, avatar: user.avatar };
    auction.bidHistory.push({
      bidder: user.username, amount: bidAmount, timestamp: now
    });

    // Check reserve
    if (auction.reservePrice && bidAmount >= auction.reservePrice) auction.reserveMet = true;

    // Update stats
    const u = users.get(socket.id);
    if (u) u.bids = (u.bids || 0) + 1;

    // Anti-sniping
    const remaining = auction.endsAt - now;
    if (remaining < ANTI_SNIPE_SECONDS * 1000) {
      auction.endsAt = now + ANTI_SNIPE_EXTENSION * 1000;
      clearTimeout(auctionTimers.get(auctionId));
      scheduleAuctionEnd(auction);
      io.to(auction.roomId).emit('auction:extended', { auctionId, endsAt: auction.endsAt, by: ANTI_SNIPE_EXTENSION });
    }

    const payload = sanitizeAuction(auction);
    io.to(auction.roomId).emit('auction:bid', { ...payload, latestBid: { bidder: user.username, amount: bidAmount } });

    // Notify outbid user
    if (prevBidder) {
      const prevSocket = Array.from(users.entries()).find(([, u]) => u.id === prevBidder.id);
      if (prevSocket) {
        io.to(prevSocket[0]).emit('bid:outbid', { auctionId, name: auction.name, newBid: bidAmount, newBidder: user.username });
      }
    }
  });

  // Chat / spectator message
  socket.on('room:message', (data) => {
    const { roomId, message } = data;
    if (!message || message.length > 200) return;
    const clean = message.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    io.to(roomId).emit('room:message', { username: user.username, avatar: user.avatar, message: clean, timestamp: Date.now() });
  });

  socket.on('disconnect', () => {
    users.delete(socket.id);
    rooms.forEach(room => {
      if (room.users.has(socket.id)) {
        room.users.delete(socket.id);
        io.to(room.id).emit('room:users', { count: room.users.size });
      }
    });
    console.log(`[-] ${user.username} disconnected`);
  });
});

// ─── Start ────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n🎴 Lost In Trade server running on http://localhost:${PORT}`);
  console.log(`   Created by LoZioGarga\n`);
});
