const gamesGrid = document.getElementById('games-grid');
const runningGames = new Set();

const defaultIcons = ['🎲', '🎯', '🃏', '🎪', '🎰', '🎳', '🎮', '🕹️'];

function getDefaultIcon(index) {
  return defaultIcons[index % defaultIcons.length];
}

function createGameTile(game, index) {
  const tile = document.createElement('div');
  tile.className = 'game-tile';
  tile.dataset.gameId = game.id;

  const iconEl = document.createElement('div');
  iconEl.className = 'game-icon';

  if (game.icon) {
    const img = document.createElement('img');
    img.src = game.icon;
    img.alt = game.name;
    img.onerror = () => {
      img.remove();
      iconEl.textContent = getDefaultIcon(index);
    };
    iconEl.appendChild(img);
  } else {
    iconEl.textContent = getDefaultIcon(index);
  }

  const nameEl = document.createElement('div');
  nameEl.className = 'game-name';
  nameEl.textContent = game.name;

  tile.appendChild(iconEl);
  tile.appendChild(nameEl);

  if (game.description) {
    const descEl = document.createElement('div');
    descEl.className = 'game-description';
    descEl.textContent = game.description;
    tile.appendChild(descEl);
  }

  if (game.minPlayers || game.maxPlayers) {
    const metaEl = document.createElement('div');
    metaEl.className = 'game-meta';

    let playerText = '👥 ';
    if (game.minPlayers && game.maxPlayers) {
      playerText += `${game.minPlayers}–${game.maxPlayers} players`;
    } else if (game.minPlayers) {
      playerText += `${game.minPlayers}+ players`;
    } else {
      playerText += `Up to ${game.maxPlayers} players`;
    }

    const playersSpan = document.createElement('span');
    playersSpan.textContent = playerText;
    metaEl.appendChild(playersSpan);
    tile.appendChild(metaEl);
  }

  tile.addEventListener('click', async () => {
    if (runningGames.has(game.id)) return;

    const result = await window.launcher.launchGame(game.id);
    if (result.success) {
      runningGames.add(game.id);
      updateTileStatus(game.id, true);
    } else if (result.reason === 'already_running') {
      runningGames.add(game.id);
      updateTileStatus(game.id, true);
    }
  });

  return tile;
}

function updateTileStatus(gameId, isRunning) {
  const tile = document.querySelector(`[data-game-id="${gameId}"]`);
  if (!tile) return;

  const existingStatus = tile.querySelector('.game-status');
  if (existingStatus) existingStatus.remove();

  if (isRunning) {
    tile.classList.add('running');
    const statusEl = document.createElement('div');
    statusEl.className = 'game-status';
    statusEl.textContent = '● Running';
    tile.appendChild(statusEl);
  } else {
    tile.classList.remove('running');
  }
}

async function loadGames() {
  const games = await window.launcher.getGames();

  gamesGrid.innerHTML = '';

  if (games.length === 0) {
    gamesGrid.innerHTML = `
      <div class="empty-state">
        <p>No games found</p>
        <p>Add game folders to <code>games/</code> directory</p>
      </div>
    `;
    return;
  }

  games.forEach((game, index) => {
    gamesGrid.appendChild(createGameTile(game, index));
  });
}

// Listen for game exit events
window.launcher.onGameExited((gameId) => {
  runningGames.delete(gameId);
  updateTileStatus(gameId, false);
});

loadGames();
