const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const os = require('os');
const ngrok = require('@ngrok/ngrok');
const GameState = require('./gameState');

const CONFIG_PATH = path.join(__dirname, '.ngrok-config.json');

function getLocalIP() {
  const interfaces = os.networkInterfaces();
  const candidates = [];
  for (const [name, addrs] of Object.entries(interfaces)) {
    for (const iface of addrs) {
      if (iface.family === 'IPv4' && !iface.internal) {
        candidates.push({ name, address: iface.address });
      }
    }
  }
  // Prefer Wi-Fi/Ethernet adapters over virtual switches (Hyper-V, WSL, etc.)
  const preferred = candidates.find(c =>
    /^(wi-fi|wifi|ethernet|en\d|eth\d|wlan)/i.test(c.name)
  );
  return preferred?.address || candidates[0]?.address || 'localhost';
}

let publicUrl = null;
let ngrokListener = null;

async function startNgrokTunnel(port, authtoken) {
  try {
    if (ngrokListener) {
      await ngrokListener.close();
    }
  } catch (e) { /* ignore */ }

  try {
    ngrokListener = await ngrok.forward({
      addr: port,
      authtoken: authtoken
    });
    publicUrl = ngrokListener.url();
    console.log(`ngrok tunnel: ${publicUrl}`);
  } catch (e) {
    console.error('ngrok failed:', e.message);
    publicUrl = null;
    ngrokListener = null;
    throw e;
  }
}

function createServer() {
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server);
  const game = new GameState();

  // Serve static files
  app.use('/public', express.static(path.join(__dirname, 'public')));

  // Host pages
  app.get('/host', (req, res) => {
    res.sendFile(path.join(__dirname, 'renderer', 'host', 'index.html'));
  });

  // Player pages
  app.get('/join', (req, res) => {
    res.sendFile(path.join(__dirname, 'renderer', 'player', 'index.html'));
  });

  // API: list available game files
  app.get('/api/games', (req, res) => {
    const gamesDir = path.join(__dirname, 'games');
    try {
      const files = fs.readdirSync(gamesDir).filter(f => f.endsWith('.json'));
      const games = files.map(f => {
        const data = JSON.parse(fs.readFileSync(path.join(gamesDir, f), 'utf8'));
        return { file: f, title: data.title || f };
      });
      res.json(games);
    } catch (e) {
      res.json([]);
    }
  });

  // API: get local IP for join URL
  app.get('/api/network', (req, res) => {
    const addr = server.address();
    res.json({
      ip: getLocalIP(),
      port: addr.port,
      publicUrl: publicUrl
    });
  });

  // API: check if ngrok auth token is configured
  app.get('/api/ngrok/status', (req, res) => {
    try {
      if (fs.existsSync(CONFIG_PATH)) {
        const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
        res.json({ hasToken: !!config.authtoken, publicUrl });
      } else {
        res.json({ hasToken: false, publicUrl: null });
      }
    } catch (e) {
      res.json({ hasToken: false, publicUrl: null });
    }
  });

  // API: save ngrok auth token and start tunnel
  app.use(express.json());
  app.post('/api/ngrok/auth', async (req, res) => {
    const { authtoken } = req.body;
    if (!authtoken) return res.status(400).json({ error: 'Token required' });

    try {
      fs.writeFileSync(CONFIG_PATH, JSON.stringify({ authtoken }), 'utf8');
      await startNgrokTunnel(server.address().port, authtoken);
      res.json({ success: true, publicUrl });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // Socket.IO events
  const socketToPersistent = {}; // socketId -> persistentId
  const persistentToSocket = {}; // persistentId -> socketId

  io.on('connection', (socket) => {
    console.log(`Connection: ${socket.id}`);

    // Helper: get persistent ID for this socket
    function getPid() { return socketToPersistent[socket.id]; }

    // Helper: broadcast state to all players using current socket mappings
    function broadcastState() {
      try {
        io.emit('state-update', { host: game.getHostState() });
        for (const pid of game.playerOrder) {
          const sid = persistentToSocket[pid];
          if (sid) io.to(sid).emit('player-state-update', game.getPlayerState(pid));
        }
      } catch (e) {
        console.error('broadcastState error:', e.message, e.stack);
      }
    }

    // --- HOST EVENTS ---

    socket.on('host-load-game', (filename) => {
      const filePath = path.join(__dirname, 'games', filename);
      try {
        const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        game.loadGame(data);
        broadcastState();
      } catch (e) {
        socket.emit('error-msg', 'Failed to load game file.');
      }
    });

    socket.on('host-start-game', () => {
      if (game.startGame()) broadcastState();
    });

    socket.on('host-select-question', ({ category, value }) => {
      if (game.selectQuestion(category, value)) broadcastState();
    });

    socket.on('host-reveal-answer', () => {
      broadcastState();
    });

    socket.on('host-close-buzzing', () => {
      game.buzzingOpen = false;
      game.currentBuzzPlayer = null;
      broadcastState();
    });

    socket.on('host-mark-correct', (playerId) => {
      game.markCorrect(playerId);
      io.emit('state-update', { host: game.getHostState() });
    });

    socket.on('host-mark-wrong', (playerId) => {
      game.markWrong(playerId);
      io.emit('state-update', { host: game.getHostState() });
    });

    socket.on('host-undo-mark', (playerId) => {
      game.undoMark(playerId);
      io.emit('state-update', { host: game.getHostState() });
    });

    socket.on('host-reopen-buzzing', () => {
      game.reopenBuzzing();
      broadcastState();
    });

    socket.on('host-close-question', () => {
      // Send each player their result before closing
      const marks = game.lastMark || {};
      for (const pid of game.playerOrder) {
        const sid = persistentToSocket[pid];
        if (sid && marks[pid]) {
          io.to(sid).emit('question-result', marks[pid]);
        }
      }
      game.closeQuestion();
      broadcastState();
    });

    socket.on('host-start-final', () => {
      game.startFinalLobby();
      broadcastState();
    });

    socket.on('host-start-final-question', () => {
      game.startFinalQuestion();
      broadcastState();
    });

    socket.on('host-start-final-results', () => {
      game.startFinalResults();
      broadcastState();
    });

    socket.on('host-mark-final-correct', () => {
      const pid = game.playerOrder[game.finalRevealIndex];
      game.markFinalCorrect();
      // Send result to the player's device
      const sid = persistentToSocket[pid];
      if (sid) io.to(sid).emit('question-result', 'correct');
      broadcastState();
    });

    socket.on('host-mark-final-wrong', () => {
      const pid = game.playerOrder[game.finalRevealIndex];
      game.markFinalWrong();
      const sid = persistentToSocket[pid];
      if (sid) io.to(sid).emit('question-result', 'wrong');
      broadcastState();
    });

    socket.on('host-next-reveal', () => {
      const hasMore = game.nextReveal();
      if (!hasMore) game.showGameResults();
      broadcastState();
    });

    socket.on('host-play-again', () => {
      game.reset();
      broadcastState();
    });

    // --- PLAYER EVENTS ---

    socket.on('player-rejoin', (pid) => {
      if (!pid || !game.players[pid]) return;

      // Remap socket to existing persistent player
      const oldSid = persistentToSocket[pid];
      if (oldSid) delete socketToPersistent[oldSid];

      socketToPersistent[socket.id] = pid;
      persistentToSocket[pid] = socket.id;

      console.log(`Rejoin: ${pid} -> ${socket.id}`);
      socket.emit('player-state-update', game.getPlayerState(pid));
    });

    socket.on('player-join', (data) => {
      if (!data || typeof data !== 'object') return;
      const { name, persistentId: pid } = data;
      if (!name || !pid) return;
      // Check if already in game (reconnecting with same persistent ID)
      if (pid && game.players[pid]) {
        socketToPersistent[socket.id] = pid;
        persistentToSocket[pid] = socket.id;
        socket.emit('player-state-update', game.getPlayerState(pid));
        io.emit('state-update', { host: game.getHostState() });
        return;
      }

      const success = game.addPlayer(pid, name);
      if (success) {
        socketToPersistent[socket.id] = pid;
        persistentToSocket[pid] = socket.id;
        socket.emit('player-state-update', game.getPlayerState(pid));
        io.emit('state-update', { host: game.getHostState() });
      } else {
        socket.emit('error-msg', 'Could not join. Game may be full or already started.');
      }
    });

    socket.on('player-update-name', (name) => {
      const pid = getPid();
      if (!pid) return;
      game.updatePlayerName(pid, name);
      socket.emit('player-state-update', game.getPlayerState(pid));
      io.emit('state-update', { host: game.getHostState() });
    });

    socket.on('player-buzz', () => {
      const pid = getPid();
      if (!pid) return;
      const won = game.buzz(pid);
      if (won) {
        io.emit('buzz-in', { playerId: pid, playerName: game.players[pid]?.name });
        broadcastState();
      }
    });

    socket.on('player-wager', (amount) => {
      const pid = getPid();
      if (!pid) return;
      game.placeWager(pid, amount);
      socket.emit('player-state-update', game.getPlayerState(pid));
      io.emit('state-update', { host: game.getHostState() });
    });

    socket.on('player-final-answer', (answer) => {
      const pid = getPid();
      if (!pid) return;
      game.submitFinalAnswer(pid, answer);
      socket.emit('player-state-update', game.getPlayerState(pid));
      io.emit('state-update', { host: game.getHostState() });
    });

    socket.on('disconnect', () => {
      console.log(`Disconnected: ${socket.id}`);
      const pid = getPid();
      // Only remove player if still in lobby
      if (pid && game.phase === 'lobby') {
        game.removePlayer(pid);
        delete persistentToSocket[pid];
        delete socketToPersistent[socket.id];
        io.emit('state-update', { host: game.getHostState() });
      }
      // Don't delete mapping during game — they may reconnect
    });
  });

  // Start server on a random available port
  return new Promise((resolve) => {
    server.listen(0, '0.0.0.0', async () => {
      const addr = server.address();
      console.log(`Server running on http://${getLocalIP()}:${addr.port}`);

      // Auto-connect ngrok if token is saved
      try {
        if (fs.existsSync(CONFIG_PATH)) {
          const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
          if (config.authtoken) {
            await startNgrokTunnel(addr.port, config.authtoken);
          }
        }
      } catch (e) {
        console.error('Auto ngrok connect failed:', e.message);
      }

      resolve(server);
    });
  });
}

module.exports = { createServer };
