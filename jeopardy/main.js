const { app, BrowserWindow } = require('electron');
const path = require('path');
const { createServer } = require('./server');

try {
  require('electron-reloader')(module, {
    watchRenderer: true,
    ignore: [
      path.join(__dirname, 'games'),
      path.join(__dirname, 'images'),
      path.join(__dirname, 'node_modules'),
      path.join(__dirname, '.ngrok-config.json')
    ]
  });
} catch (_) {}

let mainWindow;
let server;

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 720,
    resizable: false,
    fullscreenable: true,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    },
    title: 'Jeopardy!',
    backgroundColor: '#060CE9'
  });

  // Start the Express + Socket.IO server
  server = await createServer();
  const port = server.address().port;

  // Load the host UI from our Express server
  mainWindow.loadURL(`http://localhost:${port}/host`);
  mainWindow.setMenu(null);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});
