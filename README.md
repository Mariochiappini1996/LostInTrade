# 🎴 Lost In Trade
### Sistema di Aste Real-Time · by **Mario Chiappini**

> Piattaforma moderna per aste online real-time di carte collezionabili (Pokémon, Yu-Gi-Oh!, One Piece, ecc.) — senza denaro reale.

---

## 🖼️ Preview

- **Design**: Dark cyberpunk · Neon accents · Mobile-first
- **Stack**: Node.js + Express + Socket.IO + HTML/CSS/JS vanilla
- **Auth**: Twitch OAuth · TikTok OAuth · Modalità Demo

---

## 🚀 Avvio Rapido (Locale)

### Prerequisiti
- Node.js ≥ 18.x
- npm ≥ 9.x

### 1. Clona e installa dipendenze

```bash
git clone https://github.com/lozoigarga/lost-in-trade.git
cd lost-in-trade
npm install
```

### 2. Configura le variabili d'ambiente

```bash
cp .env.example .env
# Modifica .env con i tuoi valori
```

> **⚠️ Nota**: Puoi avviare l'app anche **senza** configurare Twitch/TikTok OAuth — usa la **Modalità Demo** nella pagina di login.

### 3. Avvia il server

```bash
# Produzione
npm start

# Sviluppo (con auto-reload)
npm run dev
```

### 4. Apri il browser
```
http://localhost:3000
```

---

## 🐳 Docker

```bash
# Build e avvio con Docker Compose
cp .env.example .env
# (modifica .env)
docker-compose up -d

# Logs
docker-compose logs -f

# Stop
docker-compose down
```

---

## 🔐 Configurazione OAuth

### Twitch
1. Vai su [dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps)
2. Crea una nuova applicazione
3. Imposta la **Redirect URI**: `http://localhost:3000/auth/twitch/callback`
4. Copia **Client ID** e **Client Secret** nel tuo `.env`

### TikTok
1. Vai su [developers.tiktok.com](https://developers.tiktok.com/)
2. Crea un'app e richiedi l'accesso a `user.info.basic`
3. Imposta la **Redirect URI**: `http://localhost:3000/auth/tiktok/callback`
4. Copia **Client Key** e **Client Secret** nel tuo `.env`

---

## 🏗️ Struttura Progetto

```
lost-in-trade/
├── server.js              # Backend principale (Express + Socket.IO)
├── package.json           # Dipendenze Node.js
├── .env.example           # Template variabili d'ambiente
├── Dockerfile             # Container Docker
├── docker-compose.yml     # Orchestrazione Docker
├── README.md              # Questo file
└── public/                # Frontend (servito staticamente)
    ├── index.html         # Single Page App
    ├── css/
    │   └── style.css      # Stili (Dark Cyberpunk theme)
    └── js/
        └── app.js         # Logica frontend + Socket.IO client
```

---

## ✨ Funzionalità

| Feature | Stato |
|---------|-------|
| 🔐 Login Twitch OAuth | ✅ |
| 🔐 Login TikTok OAuth | ✅ |
| 🎮 Modalità Demo | ✅ |
| 🏠 Stanze per categoria | ✅ |
| 🎴 Creazione aste | ✅ |
| ⚡ Offerte real-time | ✅ |
| ⏱️ Timer sincronizzato | ✅ |
| 🛡️ Anti-sniping | ✅ |
| 🔒 Prezzo di riserva | ✅ |
| 💬 Chat per stanza | ✅ |
| 🔔 Notifiche live | ✅ |
| 🏆 Classifica utenti | ✅ |
| 🎉 Overlay vincitore | ✅ |
| 📱 Mobile responsive | ✅ |
| 🚫 Anti-spam rilanci | ✅ |
| 📷 Upload immagine | ✅ |

---

## 🛡️ Sicurezza

- **JWT** per autenticazione stateless
- **OAuth 2.0** per Twitch e TikTok (nessuna password salvata)
- **Rate limiting** sulle API (200 req/15min)
- **Anti-spam** sui rilanci (max 10/minuto per utente)
- **Escape HTML** su tutti gli input utente
- **Helmet.js** per header HTTP sicuri
- ❌ **Nessun pagamento reale** — solo crediti virtuali

---

## 🎨 Design

- **Font**: Syne (display) + Space Mono (dati/timer)
- **Palette**: `#07080d` background · `#00f5d4` neon · `#ffb800` amber · `#ff3366` red
- **Animazioni**: Confetti, glow effects, anti-snipe flash, winner overlay
- **Layout**: Dashboard → Stanze → Asta detail

---

## 📡 API Reference

```
GET  /api/rooms              → Lista tutte le stanze
GET  /api/rooms/:id          → Dettaglio stanza + aste attive
GET  /api/auctions           → Tutte le aste attive
GET  /api/auctions/:id       → Dettaglio asta
GET  /api/leaderboard        → Top 20 utenti
POST /api/auctions           → Crea asta (auth required)
POST /api/upload             → Upload immagine (auth required)
POST /auth/demo              → Login demo
GET  /auth/twitch            → OAuth Twitch
GET  /auth/tiktok            → OAuth TikTok
GET  /auth/me                → Profilo corrente
```

## 📡 Socket.IO Events

### Client → Server
| Evento | Payload |
|--------|---------|
| `room:join` | `roomId` |
| `room:leave` | `roomId` |
| `room:message` | `{ roomId, message }` |
| `auction:create` | `{ roomId, name, ... }` |
| `auction:bid` | `{ auctionId, amount }` |

### Server → Client
| Evento | Descrizione |
|--------|-------------|
| `room:joined` | Entrato nella stanza |
| `room:users` | Conteggio utenti aggiornato |
| `room:message` | Nuovo messaggio chat |
| `auction:new` | Nuova asta creata |
| `auction:bid` | Nuovo rilancio |
| `auction:extended` | Timer esteso (anti-sniping) |
| `auction:ended` | Asta terminata + vincitore |
| `bid:error` | Errore rilancio |
| `bid:outbid` | Sei stato superato |

---

## ❤️ Supporta il Progetto

Se ti piace **Lost In Trade**, considera una donazione!

[![PayPal](https://img.shields.io/badge/PayPal-Dona-blue?logo=paypal)](https://paypal.me/Chiappini1996)

---

*Lost In Trade © 2024 — LoZioGarga. Nessun utilizzo di denaro reale.*
