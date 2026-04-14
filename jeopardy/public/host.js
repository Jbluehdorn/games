const socket = io();

let currentState = null;
let selectedGame = null;
let answerRevealed = false;
let previousPhase = null;
let previousActiveQuestion = null;

// --- AUDIO ---
const audio = {
  buzzer: new Audio('/public/audio/buzzer_sound.mp3'),
  correct: new Audio('/public/audio/correct.mp3'),
  wrong: new Audio('/public/audio/wrong.mp3'),
  newQuestion: new Audio('/public/audio/new_question.mp3'),
  finalJeopardy: new Audio('/public/audio/final_jeopardy.mp3')
};
audio.finalJeopardy.loop = true;

function playSound(sound) {
  sound.currentTime = 0;
  sound.play().catch(() => {});
}

function stopSound(sound) {
  sound.pause();
  sound.currentTime = 0;
}

// --- PAGE MANAGEMENT ---
function showPage(pageId) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const page = document.getElementById(`page-${pageId}`);
  if (page) page.classList.add('active');
}

// --- CONFIG PAGE ---
async function loadGameList() {
  const res = await fetch('/api/games');
  const games = await res.json();
  const list = document.getElementById('game-list');
  list.innerHTML = '';

  games.forEach(g => {
    const item = document.createElement('div');
    item.className = 'game-item';
    item.textContent = g.title;
    item.dataset.file = g.file;
    item.addEventListener('click', () => {
      document.querySelectorAll('.game-item').forEach(i => i.classList.remove('selected'));
      item.classList.add('selected');
      selectedGame = g.file;
      document.getElementById('btn-load-game').disabled = false;
    });
    list.appendChild(item);
  });
}

async function checkNgrokStatus() {
  const res = await fetch('/api/ngrok/status');
  const status = await res.json();

  if (!status.hasToken) {
    document.getElementById('ngrok-setup').style.display = 'block';
  } else {
    document.getElementById('ngrok-setup').style.display = 'none';
  }
}

document.getElementById('btn-save-token').addEventListener('click', async () => {
  const token = document.getElementById('ngrok-token-input').value.trim();
  const errorEl = document.getElementById('ngrok-error');
  if (!token) { errorEl.textContent = 'Please enter a token.'; return; }

  errorEl.textContent = 'Connecting...';
  try {
    const res = await fetch('/api/ngrok/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ authtoken: token })
    });
    const data = await res.json();
    if (data.success) {
      document.getElementById('ngrok-setup').style.display = 'none';
      errorEl.textContent = '';
    } else {
      errorEl.textContent = data.error || 'Failed to connect.';
    }
  } catch (e) {
    errorEl.textContent = 'Connection failed. Check your token.';
  }
});

document.getElementById('btn-skip-ngrok').addEventListener('click', () => {
  document.getElementById('ngrok-setup').style.display = 'none';
});

document.getElementById('btn-load-game').addEventListener('click', () => {
  if (selectedGame) {
    socket.emit('host-load-game', selectedGame);
  }
});

// --- LOBBY PAGE ---
async function setupLobby() {
  const res = await fetch('/api/network');
  const network = await res.json();
  const localUrl = `http://${network.ip}:${network.port}/join`;

  if (network.publicUrl) {
    const publicJoinUrl = `${network.publicUrl}/join`;
    document.getElementById('join-url').textContent = publicJoinUrl;
    document.getElementById('join-url-local').textContent = localUrl;
    document.getElementById('local-url-fallback').style.display = 'block';
  } else {
    document.getElementById('join-url').textContent = localUrl;
    document.getElementById('local-url-fallback').style.display = 'none';
  }
}

document.getElementById('btn-copy-url').addEventListener('click', () => {
  const url = document.getElementById('join-url').textContent;
  navigator.clipboard.writeText(url).then(() => {
    const btn = document.getElementById('btn-copy-url');
    btn.textContent = '✅';
    setTimeout(() => btn.textContent = '📋', 2000);
  });
});

document.getElementById('btn-start-game').addEventListener('click', () => {
  socket.emit('host-start-game');
});

// --- GAME BOARD ---
function renderBoard(state) {
  const board = document.getElementById('game-board');
  board.innerHTML = '';

  // Header row
  const headerRow = document.createElement('div');
  headerRow.className = 'board-row board-header';
  state.categories.forEach(cat => {
    const cell = document.createElement('div');
    cell.className = 'board-cell header-cell';
    cell.textContent = cat.title;
    headerRow.appendChild(cell);
  });
  board.appendChild(headerRow);

  // Value rows
  const values = [100, 200, 300, 400, 500];
  values.forEach(val => {
    const row = document.createElement('div');
    row.className = 'board-row';
    state.categories.forEach(cat => {
      const q = cat.questions.find(q => q.value === val);
      const cell = document.createElement('div');
      cell.className = 'board-cell value-cell';
      if (q && q.state === 'available') {
        cell.textContent = `$${val}`;
        cell.classList.add('available');
        cell.addEventListener('click', () => {
          socket.emit('host-select-question', { category: cat.title, value: val.toString() });
        });
      } else {
        cell.classList.add('used');
      }
      row.appendChild(cell);
    });
    board.appendChild(row);
  });
}

function renderPlayerCards(players, currentBuzzPlayerId) {
  const container = document.getElementById('player-cards');
  container.innerHTML = '';

  players.forEach(p => {
    const card = document.createElement('div');
    card.className = 'player-card';
    if (p.id === currentBuzzPlayerId) {
      card.classList.add('buzzed');
    }
    card.innerHTML = `
      <div class="card-name">${escapeHtml(p.name)}</div>
      <div class="card-score">$${p.score.toLocaleString()}</div>
    `;
    card.dataset.playerId = p.id;
    container.appendChild(card);
  });
}

function showQuestionOverlay(state) {
  const overlay = document.getElementById('question-overlay');
  const q = state.activeQuestion;

  document.getElementById('overlay-category').textContent = q.category;
  document.getElementById('overlay-value').textContent = `$${q.value}`;
  document.getElementById('overlay-question').textContent = q.question;
  document.getElementById('overlay-answer').textContent = q.answer;

  // Only reset to pre-reveal state if answer hasn't been revealed yet
  if (!answerRevealed) {
    document.getElementById('overlay-answer').style.display = 'none';
    document.getElementById('overlay-controls').style.display = 'flex';
    document.getElementById('mark-controls').style.display = 'none';
    document.getElementById('btn-reveal-answer').style.display = 'inline-block';
    // Only show re-open buzzers if someone has already buzzed
    document.getElementById('btn-reopen-buzz').style.display =
      state.currentBuzzPlayer ? 'inline-block' : 'none';
  }

  // Buzz status
  updateBuzzStatus(state);

  overlay.style.display = 'flex';
}

function updateBuzzStatus(state) {
  const buzzStatus = document.getElementById('buzz-status');
  if (state.currentBuzzPlayer) {
    buzzStatus.textContent = `🔔 ${state.currentBuzzPlayer} buzzed in!`;
    buzzStatus.className = 'buzz-status active';
  } else if (state.buzzingOpen) {
    buzzStatus.textContent = 'Waiting for buzz...';
    buzzStatus.className = 'buzz-status waiting';
  } else {
    buzzStatus.textContent = '';
    buzzStatus.className = 'buzz-status';
  }
}

// Track marking state per player for current question: unmarked, correct, wrong
let playerMarkState = {};

document.getElementById('btn-reveal-answer').addEventListener('click', () => {
  answerRevealed = true;
  document.getElementById('overlay-answer').style.display = 'block';
  document.getElementById('btn-reveal-answer').style.display = 'none';
  document.getElementById('overlay-controls').style.display = 'none';

  // Close buzzing on the server
  socket.emit('host-close-buzzing');

  // Build player name bank — all players
  const state = currentState;
  const markButtons = document.getElementById('mark-buttons');
  markButtons.innerHTML = '';
  playerMarkState = {};

  state.players.forEach(p => {
    playerMarkState[p.id] = 'unmarked'; // unmarked -> correct -> wrong -> unmarked

    const nameBtn = document.createElement('button');
    nameBtn.className = 'name-bank-btn';
    nameBtn.textContent = escapeHtml(p.name);
    nameBtn.dataset.playerId = p.id;

    nameBtn.addEventListener('click', () => {
      const current = playerMarkState[p.id];
      if (current === 'unmarked') {
        playerMarkState[p.id] = 'correct';
        nameBtn.className = 'name-bank-btn mark-correct';
        socket.emit('host-mark-correct', p.id);
      } else if (current === 'correct') {
        playerMarkState[p.id] = 'wrong';
        nameBtn.className = 'name-bank-btn mark-wrong';
        // Undo the correct, then apply wrong
        socket.emit('host-undo-mark', p.id);
        socket.emit('host-mark-wrong', p.id);
      } else {
        playerMarkState[p.id] = 'unmarked';
        nameBtn.className = 'name-bank-btn';
        // Undo the wrong
        socket.emit('host-undo-mark', p.id);
      }
    });

    markButtons.appendChild(nameBtn);
  });

  document.getElementById('mark-controls').style.display = 'flex';
});

document.getElementById('btn-reopen-buzz').addEventListener('click', () => {
  socket.emit('host-reopen-buzzing');
});

document.getElementById('btn-close-question').addEventListener('click', () => {
  answerRevealed = false;
  socket.emit('host-close-question');
  document.getElementById('question-overlay').style.display = 'none';
});

document.getElementById('btn-final-jeopardy').addEventListener('click', () => {
  socket.emit('host-start-final');
});

// --- FINAL JEOPARDY ---
document.getElementById('btn-start-final-q').addEventListener('click', () => {
  socket.emit('host-start-final-question');
});

document.getElementById('btn-start-final-results').addEventListener('click', () => {
  socket.emit('host-start-final-results');
});

document.getElementById('btn-final-correct').addEventListener('click', () => {
  socket.emit('host-mark-final-correct');
});

document.getElementById('btn-final-wrong').addEventListener('click', () => {
  socket.emit('host-mark-final-wrong');
});

document.getElementById('btn-next-reveal').addEventListener('click', () => {
  document.getElementById('reveal-card').classList.remove('correct', 'wrong');
  socket.emit('host-next-reveal');
});

// --- GAME RESULTS ---
document.getElementById('btn-play-again').addEventListener('click', () => {
  socket.emit('host-play-again');
  selectedGame = null;
  loadGameList();
});

// --- STATE UPDATES ---
socket.on('state-update', (data) => {
  const state = data.host;
  if (!state) return;
  currentState = state;

  showPage(state.phase);

  switch (state.phase) {
    case 'lobby':
      setupLobby();
      renderLobbyPlayers(state.players);
      document.getElementById('btn-start-game').disabled = state.players.length === 0;
      break;

    case 'board':
      renderBoard(state);
      renderPlayerCards(state.players, state.currentBuzzPlayerId);
      if (state.activeQuestion) {
        // Play new question sound when a new question appears
        if (!previousActiveQuestion || previousActiveQuestion.question !== state.activeQuestion.question) {
          playSound(audio.newQuestion);
        }
        showQuestionOverlay(state);
      } else {
        document.getElementById('question-overlay').style.display = 'none';
      }
      previousActiveQuestion = state.activeQuestion;
      break;

    case 'final-lobby':
      stopSound(audio.finalJeopardy);
      document.getElementById('final-category').textContent = state.finalJeopardy?.category || '';
      renderWagerStatus(state);
      document.getElementById('btn-start-final-q').disabled = !state.allWagersPlaced;
      break;

    case 'final-question':
      if (previousPhase !== 'final-question') {
        playSound(audio.finalJeopardy);
      }
      document.getElementById('final-q-category').textContent = state.finalJeopardy?.category || '';
      document.getElementById('final-question-text').textContent = state.finalJeopardy?.question || '';
      renderAnswerStatus(state);
      document.getElementById('btn-start-final-results').disabled = !state.allAnswersIn;
      break;

    case 'final-results':
      stopSound(audio.finalJeopardy);
      renderFinalReveal(state);
      break;

    case 'game-results':
      stopSound(audio.finalJeopardy);
      renderGameResults(state);
      break;
  }

  previousPhase = state.phase;
});

socket.on('buzz-in', (data) => {
  playSound(audio.buzzer);
  // Highlight the player card
  document.querySelectorAll('.player-card').forEach(card => {
    card.classList.remove('buzzed');
    if (card.dataset.playerId === data.playerId) {
      card.classList.add('buzzed');
    }
  });
});

function renderLobbyPlayers(players) {
  const list = document.getElementById('player-list');
  const count = document.getElementById('player-count');
  list.innerHTML = '';
  count.textContent = players.length;

  players.forEach(p => {
    const item = document.createElement('div');
    item.className = 'player-item';
    item.textContent = p.name;
    list.appendChild(item);
  });
}

function renderWagerStatus(state) {
  const container = document.getElementById('wager-status');
  container.innerHTML = '';
  state.players.forEach(p => {
    const item = document.createElement('div');
    item.className = 'status-item';
    const hasWagered = state.finalWagers[p.id];
    item.innerHTML = `<span>${escapeHtml(p.name)}</span><span>${hasWagered ? '✅' : '⏳'}</span>`;
    container.appendChild(item);
  });
}

function renderAnswerStatus(state) {
  const container = document.getElementById('answer-status');
  container.innerHTML = '';
  state.players.forEach(p => {
    const item = document.createElement('div');
    item.className = 'status-item';
    const hasAnswered = state.finalAnswers[p.id];
    item.innerHTML = `<span>${escapeHtml(p.name)}</span><span>${hasAnswered ? '✅' : '⏳'}</span>`;
    container.appendChild(item);
  });
}

function renderFinalReveal(state) {
  const player = state.currentRevealPlayer;
  if (!player) return;

  document.getElementById('reveal-name').textContent = player.name;
  document.getElementById('reveal-answer').textContent = `Answer: "${player.answer}"`;

  const wagerEl = document.getElementById('reveal-wager');
  wagerEl.textContent = `Wager: $${player.wager.toLocaleString()}`;
  wagerEl.className = 'reveal-wager';

  const revealCard = document.getElementById('reveal-card');
  revealCard.classList.remove('correct', 'wrong');

  const btnCorrect = document.getElementById('btn-final-correct');
  const btnWrong = document.getElementById('btn-final-wrong');

  if (player.marked === 'correct') {
    revealCard.classList.add('correct');
    wagerEl.classList.add('wager-correct');
    btnCorrect.disabled = true;
    btnWrong.disabled = true;
  } else if (player.marked === 'wrong') {
    revealCard.classList.add('wrong');
    wagerEl.classList.add('wager-wrong');
    btnCorrect.disabled = true;
    btnWrong.disabled = true;
  } else {
    btnCorrect.disabled = false;
    btnWrong.disabled = false;
  }

  document.getElementById('reveal-score').textContent = `Current Score: $${player.score.toLocaleString()}`;

  // Change button text for last player
  const nextBtn = document.getElementById('btn-next-reveal');
  nextBtn.textContent = state.isLastReveal ? 'Final Results' : 'Next Player';
}

function renderGameResults(state) {
  const winner = state.players.reduce((best, p) => (!best || p.score > best.score) ? p : best, null);
  const winnerDisplay = document.getElementById('winner-display');

  if (winner) {
    winnerDisplay.innerHTML = `<div class="winner-name">🏆 ${escapeHtml(winner.name)} 🏆</div><div class="winner-score">$${winner.score.toLocaleString()}</div>`;
  }

  const scores = document.getElementById('final-scores');
  scores.innerHTML = '';
  const sorted = [...state.players].sort((a, b) => b.score - a.score);
  sorted.forEach((p, i) => {
    const item = document.createElement('div');
    item.className = 'score-item';
    item.innerHTML = `<span class="score-rank">${i + 1}.</span><span class="score-name">${escapeHtml(p.name)}</span><span class="score-value">$${p.score.toLocaleString()}</span>`;
    scores.appendChild(item);
  });
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Init
loadGameList();
checkNgrokStatus();
