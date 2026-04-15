const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

try {
  require('electron-reloader')(module, {
    watchRenderer: true,
    ignore: [
      path.join(__dirname, 'games'),
      path.join(__dirname, 'node_modules')
    ]
  });
} catch (_) {}

let mainWindow;
const runningGames = new Map();

function discoverGames() {
  const gamesDir = path.join(__dirname, 'games');
  const games = [];

  if (!fs.existsSync(gamesDir)) return games;

  const entries = fs.readdirSync(gamesDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;

    const pkgPath = path.join(gamesDir, entry.name, 'package.json');
    if (!fs.existsSync(pkgPath)) continue;

    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
      const launcher = pkg.launcher || {};

      games.push({
        id: entry.name,
        name: launcher.displayName || pkg.name || entry.name,
        description: launcher.description || pkg.description || '',
        icon: launcher.icon || null,
        minPlayers: launcher.minPlayers || null,
        maxPlayers: launcher.maxPlayers || null,
        path: path.join(gamesDir, entry.name)
      });
    } catch (err) {
      console.error(`Failed to read package.json for ${entry.name}:`, err.message);
    }
  }

  return games;
}

function launchGame(gameId) {
  if (runningGames.has(gameId)) {
    console.log(`Game "${gameId}" is already running.`);
    return { success: false, reason: 'already_running' };
  }

  const gamesDir = path.join(__dirname, 'games');
  const gamePath = path.join(gamesDir, gameId);

  if (!fs.existsSync(gamePath)) {
    return { success: false, reason: 'not_found' };
  }

  // Find the electron executable
  const electronPath = require('electron');

  const child = spawn(electronPath, ['.'], {
    cwd: gamePath,
    stdio: 'ignore',
    detached: true
  });

  child.unref();

  runningGames.set(gameId, child);

  child.on('exit', () => {
    runningGames.delete(gameId);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('game-exited', gameId);
    }
  });

  return { success: true };
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 600,
    minWidth: 600,
    minHeight: 400,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    title: 'Party Game Launcher',
    backgroundColor: '#1a1a2e'
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.setMenu(null);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// IPC Handlers
ipcMain.handle('get-games', () => discoverGames());
ipcMain.handle('launch-game', (_event, gameId) => launchGame(gameId));

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  // Kill all running games
  for (const [id, child] of runningGames) {
    try { child.kill(); } catch (_) {}
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});
