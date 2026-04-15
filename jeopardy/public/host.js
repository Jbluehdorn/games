const socket = io();

let currentState = null;
let selectedGame = null;
let selectedGameValid = true;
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
let allGames = [];

async function loadGameList() {
  const res = await fetch('/api/games');
  allGames = await res.json();
  // Sync validity for the currently selected game
  if (selectedGame) {
    const g = allGames.find(g => g.file === selectedGame);
    selectedGameValid = g ? g.valid : true;
  }
  renderGameTable();
  updateToolbarButtons();
}

function renderGameTable(filter = '') {
  const container = document.getElementById('game-table-body');
  container.innerHTML = '';
  const lowerFilter = filter.toLowerCase();

  const filtered = allGames.filter(g =>
    g.title.toLowerCase().includes(lowerFilter)
  );

  document.getElementById('game-count').textContent = `${filtered.length} game${filtered.length !== 1 ? 's' : ''}`;

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'file-empty';
    empty.textContent = filter ? 'No matching games' : 'No games yet — click "+ New" to create one';
    container.appendChild(empty);
    return;
  }

  filtered.forEach((g, i) => {
    const row = document.createElement('div');
    row.className = `file-row ${i % 2 === 0 ? 'row-even' : 'row-odd'} ${selectedGame === g.file ? 'selected' : ''} ${!g.valid ? 'file-row-invalid' : ''}`;
    row.dataset.file = g.file;

    const icon = document.createElement('span');
    icon.className = 'file-icon';
    icon.appendChild(lucideIcon(g.valid ? 'file-text' : 'file-warning', 16));

    const title = document.createElement('span');
    title.className = `file-title ${!g.valid ? 'file-title-invalid' : ''}`;
    title.textContent = g.title;

    row.appendChild(icon);
    row.appendChild(title);

    row.addEventListener('click', () => {
      document.querySelectorAll('.file-row').forEach(r => r.classList.remove('selected'));
      row.classList.add('selected');
      selectedGame = g.file;
      selectedGameValid = g.valid;
      updateToolbarButtons();
    });

    row.addEventListener('dblclick', () => {
      selectedGame = g.file;
      openEditor(g.file);
    });

    container.appendChild(row);
  });

  refreshIcons();
}

document.getElementById('game-search').addEventListener('input', (e) => {
  renderGameTable(e.target.value);
});

function updateToolbarButtons() {
  const hasSelection = !!selectedGame;
  document.getElementById('btn-edit-game').disabled = !hasSelection;
  document.getElementById('btn-delete-game').disabled = !hasSelection;
  document.getElementById('btn-load-game').disabled = !hasSelection || !selectedGameValid;
}

document.getElementById('btn-add-game').addEventListener('click', () => {
  openNewGame();
});

document.getElementById('btn-edit-game').addEventListener('click', () => {
  if (selectedGame) openEditor(selectedGame);
});

document.getElementById('btn-delete-game').addEventListener('click', () => {
  if (!selectedGame) return;
  const game = allGames.find(g => g.file === selectedGame);
  if (game) showDeleteModal(game);
});

// --- DELETE MODAL ---
let pendingDeleteGame = null;

function showDeleteModal(game) {
  pendingDeleteGame = game;
  document.getElementById('modal-delete-name').textContent = game.title;
  document.getElementById('modal-delete').style.display = 'flex';
}

function hideDeleteModal() {
  document.getElementById('modal-delete').style.display = 'none';
  pendingDeleteGame = null;
}

document.getElementById('btn-modal-cancel').addEventListener('click', hideDeleteModal);

document.getElementById('modal-delete').addEventListener('click', (e) => {
  if (e.target === document.getElementById('modal-delete')) hideDeleteModal();
});

document.getElementById('btn-modal-confirm').addEventListener('click', async () => {
  if (!pendingDeleteGame) return;
  await fetch(`/api/games/${encodeURIComponent(pendingDeleteGame.file)}`, { method: 'DELETE' });
  if (selectedGame === pendingDeleteGame.file) {
    selectedGame = null;
    document.getElementById('btn-load-game').disabled = true;
  }
  hideDeleteModal();
  loadGameList();
});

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
    btn.innerHTML = '<i data-lucide="clipboard-check" class="btn-lucide"></i>';
    refreshIcons();
    setTimeout(() => {
      btn.innerHTML = '<i data-lucide="clipboard" class="btn-lucide"></i>';
      refreshIcons();
    }, 2000);
  });
});

document.getElementById('btn-start-game').addEventListener('click', () => {
  socket.emit('host-start-game');
});

document.getElementById('btn-lobby-back').addEventListener('click', () => {
  socket.emit('host-play-again');
  selectedGame = null;
  loadGameList();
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

  const questionEl = document.getElementById('overlay-question');
  if (q.image) {
    questionEl.innerHTML = `<img src="${q.image}" class="question-image">`;
  } else {
    questionEl.textContent = q.question;
    questionEl.style.fontSize = '';
    fitQuestionText(questionEl);
  }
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
    buzzStatus.textContent = `${state.currentBuzzPlayer} buzzed in!`;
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
      renderWagerStatus(state);
      document.getElementById('btn-start-final-q').disabled = !state.allWagersPlaced;
      break;

    case 'final-question':
      if (previousPhase !== 'final-question') {
        playSound(audio.finalJeopardy);
      }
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
    item.innerHTML = `<span>${escapeHtml(p.name)}</span><span class="status-icon">${hasWagered ? '<i data-lucide="circle-check-big" style="width:16px;height:16px;color:#2ECC40;"></i>' : '<i data-lucide="loader" style="width:16px;height:16px;opacity:0.4;"></i>'}</span>`;
    container.appendChild(item);
  });
  refreshIcons();
}

function renderAnswerStatus(state) {
  const container = document.getElementById('answer-status');
  container.innerHTML = '';
  state.players.forEach(p => {
    const item = document.createElement('div');
    item.className = 'status-item';
    const hasAnswered = state.finalAnswers[p.id];
    item.innerHTML = `<span>${escapeHtml(p.name)}</span><span class="status-icon">${hasAnswered ? '<i data-lucide="circle-check-big" style="width:16px;height:16px;color:#2ECC40;"></i>' : '<i data-lucide="loader" style="width:16px;height:16px;opacity:0.4;"></i>'}</span>`;
    container.appendChild(item);
  });
  refreshIcons();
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
    winnerDisplay.innerHTML = `<div class="winner-name"><i data-lucide="trophy" style="width:32px;height:32px;color:#FFCC00;vertical-align:middle;margin-right:8px;"></i>${escapeHtml(winner.name)}<i data-lucide="trophy" style="width:32px;height:32px;color:#FFCC00;vertical-align:middle;margin-left:8px;"></i></div><div class="winner-score">$${winner.score.toLocaleString()}</div>`;
    refreshIcons();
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

function fitQuestionText(el) {
  const maxSize = 1.6;
  const minSize = 0.9;
  let size = maxSize;
  el.style.fontSize = size + 'rem';
  // Shrink until text fits without overflowing
  while (el.scrollHeight > el.clientHeight && size > minSize) {
    size -= 0.1;
    el.style.fontSize = size + 'rem';
  }
}

function lucideIcon(name, size = 16) {
  const el = document.createElement('i');
  el.setAttribute('data-lucide', name);
  el.style.width = size + 'px';
  el.style.height = size + 'px';
  return el;
}

function refreshIcons() {
  if (window.lucide) lucide.createIcons();
}

// --- EDITOR ---
let editorData = null;
let editorOriginalData = null;
let editorFile = null;
let editorIsNew = false;
let activeSection = 'game-config';
let hasUnsavedChanges = false;
let dirtySections = new Set();
let openCategories = new Set();

function markDirty(section) {
  hasUnsavedChanges = true;
  if (section) dirtySections.add(section);
  const title = document.getElementById('editor-topbar-title');
  if (!title.textContent.endsWith(' *')) {
    title.textContent = title.textContent + ' *';
  }
  updateSaveEnabled();
}

function updateSaveEnabled() {
  document.getElementById('btn-editor-save-all').disabled = !hasUnsavedChanges;
  document.getElementById('btn-editor-discard').disabled = !hasUnsavedChanges;
}

function validateEditor() {
  if (!editorData) return false;
  if (!editorData.title || !editorData.title.trim()) return false;
  const cats = editorData.categories || [];
  for (let i = 0; i < cats.length; i++) {
    if (!cats[i].title || !cats[i].title.trim()) return false;
    const isPhoto = cats[i].type === 'photo';
    const questions = cats[i].questions || {};
    for (const val of Object.keys(questions)) {
      const q = questions[val];
      if (isPhoto) {
        if (!q.image) return false;
      } else {
        if (!q.question || !q.question.trim()) return false;
      }
      if (!q.answer || !q.answer.trim()) return false;
    }
  }
  const fj = editorData.final_jeopardy;
  if (!fj || !fj.category?.trim() || !fj.question?.trim() || !fj.answer?.trim()) return false;
  return true;
}

function markClean() {
  hasUnsavedChanges = false;
  dirtySections.clear();
  const title = document.getElementById('editor-topbar-title');
  title.textContent = title.textContent.replace(/ \*$/, '');
  document.getElementById('btn-editor-save-all').disabled = true;
  document.getElementById('btn-editor-discard').disabled = true;
  buildEditorSidebar();
  updateSidebarActive(activeSection);
}

async function openEditor(filename) {
  const res = await fetch(`/api/games/${encodeURIComponent(filename)}`);
  editorData = await res.json();
  editorOriginalData = JSON.stringify(editorData);
  editorFile = filename;
  editorIsNew = false;
  activeSection = 'game-config';
  hasUnsavedChanges = false;
  dirtySections.clear();
  openCategories.clear();

  document.getElementById('editor-topbar-title').textContent = editorData.title || 'Untitled Game';
  document.getElementById('btn-editor-save-all').disabled = true;
  document.getElementById('btn-editor-discard').disabled = true;
  buildEditorSidebar();
  updateSidebarActive('game-config');
  renderEditorContent();
  showPage('editor');
}

function openNewGame() {
  const emptyQuestions = {};
  [100, 200, 300, 400, 500].forEach(v => {
    emptyQuestions[v] = { question: '', answer: '' };
  });

  editorData = {
    title: 'New Game',
    categories: Array.from({ length: 6 }, (_, i) => ({
      title: `Category ${i + 1}`,
      questions: JSON.parse(JSON.stringify(emptyQuestions))
    })),
    final_jeopardy: {
      category: '',
      question: '',
      answer: ''
    }
  };

  editorOriginalData = null;
  editorFile = null;
  editorIsNew = true;
  activeSection = 'game-config';
  hasUnsavedChanges = true;
  dirtySections.clear();
  openCategories.clear();

  document.getElementById('editor-topbar-title').textContent = 'New Game *';
  document.getElementById('btn-editor-save-all').disabled = false;
  document.getElementById('btn-editor-discard').disabled = false;
  buildEditorSidebar();
  updateSidebarActive('game-config');
  renderEditorContent();
  showPage('editor');
}

function buildEditorSidebar() {
  // Update Game Config item
  const gcItem = document.getElementById('sidebar-game-config');
  const gcDirty = dirtySections.has('game-config');
  const gcInvalid = !editorData.title || !editorData.title.trim();
  gcItem.innerHTML = `<span class="${gcInvalid ? 'sidebar-invalid' : ''}">Game Config</span>${gcDirty ? ' <span class="sidebar-dirty">*</span>' : ''}`;

  const container = document.getElementById('sidebar-categories');
  container.innerHTML = '';

  const categories = editorData.categories || [];
  for (let i = 0; i < 6; i++) {
    const cat = categories[i];
    const catName = cat ? cat.title : `Category ${i + 1}`;
    const catId = `category-${i}`;

    const catItem = document.createElement('div');
    catItem.className = 'sidebar-category';

    const catHeader = document.createElement('div');
    catHeader.className = 'sidebar-item sidebar-collapsible';
    catHeader.dataset.section = catId;
    const isEmpty = !catName || !catName.trim();
    const isDirty = dirtySections.has(catId);
    const isOpen = openCategories.has(catId);
    const displayName = isEmpty ? `Category ${i + 1}` : escapeHtml(catName);
    const dirtyMark = isDirty ? ' <span class="sidebar-dirty">*</span>' : '';
    catHeader.innerHTML = `<span class="sidebar-arrow">${isOpen ? '▼' : '▶'}</span> <span class="${isEmpty ? 'sidebar-invalid' : ''}">${displayName}</span>${dirtyMark}`;

    const subList = document.createElement('div');
    subList.className = 'sidebar-subitems';
    subList.style.display = isOpen ? 'block' : 'none';

    const values = [100, 200, 300, 400, 500];
    values.forEach(val => {
      const subItem = document.createElement('div');
      subItem.className = 'sidebar-subitem';
      subItem.dataset.section = `${catId}-${val}`;

      const qSection = `${catId}-${val}`;
      const qDirty = dirtySections.has(qSection);
      const q = cat?.questions?.[val];
      const isPhotoCat = cat?.type === 'photo';
      const qInvalid = q && (isPhotoCat ? !q.image : !q.question?.trim()) || (q && !q.answer?.trim());

      subItem.innerHTML = `<span class="${qInvalid ? 'sidebar-invalid' : ''}">$${val}</span>${qDirty ? ' <span class="sidebar-dirty">*</span>' : ''}`;

      subItem.addEventListener('click', (e) => {
        e.stopPropagation();
        activeSection = `${catId}-${val}`;
        updateSidebarActive(activeSection);
        renderEditorContent();
      });
      subList.appendChild(subItem);
    });

    catHeader.addEventListener('click', () => {
      const wasOpen = openCategories.has(catId);
      // Collapse all others (accordion)
      openCategories.clear();
      if (!wasOpen) {
        openCategories.add(catId);
      }
      // Rebuild to reflect collapsed state
      buildEditorSidebar();

      if (!wasOpen) {
        activeSection = catId;
        updateSidebarActive(catId);
        renderEditorContent();
      }
    });

    catItem.appendChild(catHeader);
    catItem.appendChild(subList);
    container.appendChild(catItem);
  }

  // Final Jeopardy sidebar item
  const fj = editorData.final_jeopardy || {};
  const fjDirty = dirtySections.has('final-jeopardy');
  const fjInvalid = !fj.category?.trim() || !fj.question?.trim() || !fj.answer?.trim();
  const fjItem = document.createElement('div');
  fjItem.className = 'sidebar-item';
  fjItem.dataset.section = 'final-jeopardy';
  fjItem.innerHTML = `<span class="${fjInvalid ? 'sidebar-invalid' : ''}">Final Jeopardy</span>${fjDirty ? ' <span class="sidebar-dirty">*</span>' : ''}`;
  fjItem.addEventListener('click', () => {
    activeSection = 'final-jeopardy';
    updateSidebarActive('final-jeopardy');
    renderEditorContent();
  });
  container.appendChild(fjItem);
}

function updateSidebarActive(sectionId) {
  document.querySelectorAll('.sidebar-item, .sidebar-subitem').forEach(el => {
    el.classList.toggle('sidebar-item-active', el.dataset.section === sectionId);
  });
}

async function saveEditorData() {
  if (editorIsNew) {
    // Generate a unique filename from the title + timestamp
    const slug = (editorData.title || 'new_game')
      .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/_+$/, '');
    const filename = `${slug}_${Date.now()}.json`;
    await fetch(`/api/games/${encodeURIComponent(filename)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editorData)
    });
    editorFile = filename;
    editorIsNew = false;
  } else {
    await fetch(`/api/games/${encodeURIComponent(editorFile)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editorData)
    });
  }
}

function showSaveFeedback() {
  const btn = document.getElementById('btn-editor-save');
  if (!btn) return;
  btn.textContent = 'Saved!';
  btn.disabled = true;
  setTimeout(() => {
    btn.textContent = 'Save';
    btn.disabled = false;
  }, 1500);
}

function showEditorError(message) {
  // Reuse the modal system for errors
  const modal = document.getElementById('modal-invalid-save');
  document.querySelector('#modal-invalid-save .modal-title').textContent = 'Error';
  document.querySelector('#modal-invalid-save .modal-body').innerHTML = escapeHtml(message);
  document.getElementById('btn-invalid-save').style.display = 'none';
  document.getElementById('btn-invalid-cancel').textContent = 'OK';
  modal.style.display = 'flex';

  // Restore modal to original state when closed
  const restore = () => {
    document.querySelector('#modal-invalid-save .modal-title').textContent = 'Incomplete Game Config';
    document.querySelector('#modal-invalid-save .modal-body').innerHTML = 'This game has missing questions, answers, or titles. It will be saved but <strong>cannot be used to play</strong> until all fields are filled in.';
    document.getElementById('btn-invalid-save').style.display = '';
    document.getElementById('btn-invalid-cancel').textContent = 'Go Back';
  };
  document.getElementById('btn-invalid-cancel').addEventListener('click', restore, { once: true });
}

function renderEditorContent() {
  const content = document.getElementById('editor-content');

  if (activeSection === 'game-config') {
    content.innerHTML = `
      <div class="editor-section">
        <h3 class="editor-section-title">Game Config</h3>
        <div class="editor-field">
          <label class="editor-label">Game Title</label>
          <input type="text" id="editor-game-title" class="editor-input" value="${escapeHtml(editorData.title || '')}" autocomplete="off">
        </div>
      </div>
    `;

    document.getElementById('editor-game-title').addEventListener('input', (e) => {
      editorData.title = e.target.value.trim();
      document.getElementById('editor-topbar-title').textContent = (editorData.title || 'Untitled Game') + ' *';
      markDirty('game-config');
      e.target.classList.toggle('editor-input-invalid', !e.target.value.trim());
      buildEditorSidebar();
      updateSidebarActive(activeSection);
    });
  } else if (activeSection.match(/^category-\d+$/)) {
    const catIndex = parseInt(activeSection.split('-')[1]);
    if (!editorData.categories) editorData.categories = [];
    if (!editorData.categories[catIndex]) editorData.categories[catIndex] = { title: `Category ${catIndex + 1}`, questions: {} };
    const cat = editorData.categories[catIndex];
    const isPhoto = cat.type === 'photo';

    content.innerHTML = `
      <div class="editor-section">
        <h3 class="editor-section-title">Category ${catIndex + 1}</h3>
        <div class="editor-field">
          <label class="editor-label">Category Name</label>
          <input type="text" id="editor-cat-name" class="editor-input" value="${escapeHtml(cat.title || '')}" autocomplete="off">
        </div>
        <div class="editor-field">
          <label class="editor-toggle-label">
            <input type="checkbox" id="editor-cat-photo" ${isPhoto ? 'checked' : ''}>
            <span>Photo Category</span>
          </label>
          <span class="editor-hint">Questions will use images instead of text.</span>
        </div>
      </div>
    `;

    document.getElementById('editor-cat-name').addEventListener('input', (e) => {
      editorData.categories[catIndex].title = e.target.value.trim();
      buildEditorSidebar();
      updateSidebarActive(activeSection);
      markDirty(`category-${catIndex}`);
      e.target.classList.toggle('editor-input-invalid', !e.target.value.trim());
    });

    document.getElementById('editor-cat-photo').addEventListener('change', (e) => {
      editorData.categories[catIndex].type = e.target.checked ? 'photo' : 'text';
      markDirty(`category-${catIndex}`);
    });
  } else if (activeSection.match(/^category-\d+-\d+$/)) {
    const parts = activeSection.split('-');
    const catIndex = parseInt(parts[1]);
    const value = parts[2];

    if (!editorData.categories) editorData.categories = [];
    if (!editorData.categories[catIndex]) editorData.categories[catIndex] = { title: `Category ${catIndex + 1}`, questions: {} };
    if (!editorData.categories[catIndex].questions) editorData.categories[catIndex].questions = {};
    if (!editorData.categories[catIndex].questions[value]) editorData.categories[catIndex].questions[value] = { question: '', answer: '' };

    const q = editorData.categories[catIndex].questions[value];
    const cat = editorData.categories[catIndex];
    const catName = cat.title || `Category ${catIndex + 1}`;
    const isPhoto = cat.type === 'photo';

    if (isPhoto) {
      const hasImage = !!q.image;
      content.innerHTML = `
        <div class="editor-section">
          <h3 class="editor-section-title">${escapeHtml(catName)} $${value}</h3>
          <div class="editor-field">
            <label class="editor-label">Question Image</label>
            <div class="editor-image-picker">
              ${hasImage ? `<img src="${q.image}" class="editor-image-preview">` : '<div class="editor-image-empty">No image selected</div>'}
              <div class="editor-image-actions">
                <label class="btn btn-secondary btn-small editor-file-label">
                  <i data-lucide="image-plus" style="width:14px;height:14px;margin-right:4px;vertical-align:middle;"></i> Choose Image
                  <input type="file" id="editor-image-file" accept="image/*" style="display:none;">
                </label>
                ${hasImage ? '<button id="btn-remove-image" class="btn btn-wrong btn-small">Remove</button>' : ''}
              </div>
            </div>
          </div>
          <div class="editor-field">
            <label class="editor-label">Answer</label>
            <input type="text" id="editor-answer" class="editor-input ${!q.answer?.trim() ? 'editor-input-invalid' : ''}" value="${escapeHtml(q.answer || '')}" autocomplete="off">
            <span class="editor-hint">Answers should be in "What is..." or "Who is..." format.</span>
          </div>
        </div>
      `;

      refreshIcons();

      document.getElementById('editor-image-file').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        if (file.size > 10 * 1024 * 1024) {
          showEditorError('Image is too large. Maximum size is 10MB.');
          return;
        }

        const reader = new FileReader();
        reader.onerror = () => {
          showEditorError('Failed to read the image file.');
        };
        reader.onload = async () => {
          try {
            const res = await fetch('/api/upload-image', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ data: reader.result, filename: file.name })
            });
            const result = await res.json();
            if (result.success) {
              editorData.categories[catIndex].questions[value].image = result.path;
              markDirty(activeSection);
              buildEditorSidebar();
              updateSidebarActive(activeSection);
              renderEditorContent();
            } else {
              showEditorError(`Upload failed: ${result.error || 'Unknown error'}`);
            }
          } catch (err) {
            showEditorError(`Upload failed: ${err.message}`);
          }
        };
        reader.readAsDataURL(file);
      });

      if (hasImage) {
        document.getElementById('btn-remove-image').addEventListener('click', () => {
          delete editorData.categories[catIndex].questions[value].image;
          markDirty(activeSection);
          buildEditorSidebar();
          updateSidebarActive(activeSection);
          renderEditorContent();
        });
      }

      document.getElementById('editor-answer').addEventListener('input', (e) => {
        editorData.categories[catIndex].questions[value].answer = e.target.value;
        e.target.classList.toggle('editor-input-invalid', !e.target.value.trim());
        markDirty(activeSection);
        buildEditorSidebar();
        updateSidebarActive(activeSection);
      });
    } else {
      content.innerHTML = `
        <div class="editor-section">
          <h3 class="editor-section-title">${escapeHtml(catName)} $${value}</h3>
          <div class="editor-field">
            <label class="editor-label">Question</label>
            <textarea id="editor-question" class="editor-input editor-textarea ${!q.question?.trim() ? 'editor-input-invalid' : ''}" rows="3">${escapeHtml(q.question || '')}</textarea>
            <span class="editor-hint">Questions should be statements, e.g. "This planet is known as the Red Planet."</span>
          </div>
          <div class="editor-field">
            <label class="editor-label">Answer</label>
            <input type="text" id="editor-answer" class="editor-input ${!q.answer?.trim() ? 'editor-input-invalid' : ''}" value="${escapeHtml(q.answer || '')}" autocomplete="off">
            <span class="editor-hint">Answers should be in "What is..." or "Who is..." format.</span>
          </div>
        </div>
      `;

      document.getElementById('editor-question').addEventListener('input', (e) => {
        editorData.categories[catIndex].questions[value].question = e.target.value;
        e.target.classList.toggle('editor-input-invalid', !e.target.value.trim());
        markDirty(activeSection);
        buildEditorSidebar();
        updateSidebarActive(activeSection);
      });

      document.getElementById('editor-answer').addEventListener('input', (e) => {
        editorData.categories[catIndex].questions[value].answer = e.target.value;
        e.target.classList.toggle('editor-input-invalid', !e.target.value.trim());
        markDirty(activeSection);
        buildEditorSidebar();
        updateSidebarActive(activeSection);
      });
    }
  } else if (activeSection === 'final-jeopardy') {
    if (!editorData.final_jeopardy) editorData.final_jeopardy = { category: '', question: '', answer: '' };
    const fj = editorData.final_jeopardy;

    content.innerHTML = `
      <div class="editor-section">
        <h3 class="editor-section-title">Final Jeopardy</h3>
        <div class="editor-field">
          <label class="editor-label">Category</label>
          <input type="text" id="editor-fj-category" class="editor-input ${!fj.category?.trim() ? 'editor-input-invalid' : ''}" value="${escapeHtml(fj.category || '')}" autocomplete="off">
        </div>
        <div class="editor-field">
          <label class="editor-label">Question</label>
          <textarea id="editor-fj-question" class="editor-input editor-textarea ${!fj.question?.trim() ? 'editor-input-invalid' : ''}" rows="3">${escapeHtml(fj.question || '')}</textarea>
          <span class="editor-hint">Questions should be statements, e.g. "This planet is known as the Red Planet."</span>
        </div>
        <div class="editor-field">
          <label class="editor-label">Answer</label>
          <input type="text" id="editor-fj-answer" class="editor-input ${!fj.answer?.trim() ? 'editor-input-invalid' : ''}" value="${escapeHtml(fj.answer || '')}" autocomplete="off">
          <span class="editor-hint">Answers should be in "What is..." or "Who is..." format.</span>
        </div>
      </div>
    `;

    ['category', 'question', 'answer'].forEach(field => {
      const elId = `editor-fj-${field}`;
      document.getElementById(elId).addEventListener('input', (e) => {
        editorData.final_jeopardy[field] = field === 'question' ? e.target.value : e.target.value.trim();
        e.target.classList.toggle('editor-input-invalid', !e.target.value.trim());
        markDirty('final-jeopardy');
        buildEditorSidebar();
        updateSidebarActive(activeSection);
      });
    });
  } else {
    content.innerHTML = `<div class="editor-placeholder">Editing: <strong>${activeSection}</strong><br>Content editor coming soon.</div>`;
  }
}

document.querySelector('[data-section="game-config"]').addEventListener('click', () => {
  activeSection = 'game-config';
  updateSidebarActive('game-config');
  renderEditorContent();
});

// Bottom bar save/discard
async function performSave() {
  await saveEditorData();
  editorOriginalData = JSON.stringify(editorData);
  loadGameList();
  markClean();
  document.getElementById('editor-topbar-title').textContent = editorData.title || 'Untitled Game';
}

document.getElementById('btn-editor-save-all').addEventListener('click', () => {
  if (!validateEditor()) {
    document.getElementById('modal-invalid-save').style.display = 'flex';
    document.getElementById('modal-invalid-save')._afterSave = null;
  } else {
    performSave();
  }
});

document.getElementById('btn-invalid-cancel').addEventListener('click', () => {
  document.getElementById('modal-invalid-save').style.display = 'none';
});

document.getElementById('btn-invalid-save').addEventListener('click', async () => {
  document.getElementById('modal-invalid-save').style.display = 'none';
  await performSave();
  const afterSave = document.getElementById('modal-invalid-save')._afterSave;
  if (afterSave) afterSave();
});

document.getElementById('modal-invalid-save').addEventListener('click', (e) => {
  if (e.target === document.getElementById('modal-invalid-save')) {
    document.getElementById('modal-invalid-save').style.display = 'none';
  }
});

document.getElementById('btn-editor-discard').addEventListener('click', () => {
  if (editorIsNew) {
    closeEditor();
    return;
  }
  editorData = JSON.parse(editorOriginalData);
  markClean();
  document.getElementById('editor-topbar-title').textContent = editorData.title || 'Untitled Game';
  buildEditorSidebar();
  updateSidebarActive(activeSection);
  renderEditorContent();
});

// Back button with unsaved changes check
document.getElementById('btn-editor-back').addEventListener('click', () => {
  if (hasUnsavedChanges) {
    document.getElementById('modal-unsaved').style.display = 'flex';
  } else {
    closeEditor();
  }
});

function closeEditor() {
  editorData = null;
  editorOriginalData = null;
  editorFile = null;
  editorIsNew = false;
  hasUnsavedChanges = false;
  showPage('config');
  loadGameList();
}

document.getElementById('btn-unsaved-leave').addEventListener('click', () => {
  document.getElementById('modal-unsaved').style.display = 'none';
  closeEditor();
});

document.getElementById('btn-unsaved-save').addEventListener('click', async () => {
  document.getElementById('modal-unsaved').style.display = 'none';
  if (!validateEditor()) {
    document.getElementById('modal-invalid-save').style.display = 'flex';
    document.getElementById('modal-invalid-save')._afterSave = closeEditor;
  } else {
    await performSave();
    closeEditor();
  }
});

document.getElementById('modal-unsaved').addEventListener('click', (e) => {
  if (e.target === document.getElementById('modal-unsaved')) {
    document.getElementById('modal-unsaved').style.display = 'none';
  }
});

// Init
loadGameList();
checkNgrokStatus();
