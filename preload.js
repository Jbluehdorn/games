const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcher', {
  getGames: () => ipcRenderer.invoke('get-games'),
  launchGame: (gameId) => ipcRenderer.invoke('launch-game', gameId),
  onGameExited: (callback) => {
    ipcRenderer.on('game-exited', (_event, gameId) => callback(gameId));
  }
});
