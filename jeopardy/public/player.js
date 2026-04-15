const socket = io();

let playerState = null;

// Persistent player ID survives page refresh / phone lock
let persistentId = sessionStorage.getItem('jeopardy-player-id');
if (!persistentId) {
  persistentId = 'player-' + Math.random().toString(36).substring(2, 10);
  sessionStorage.setItem('jeopardy-player-id', persistentId);
}

// --- AUDIO ---
const playerAudio = {
  correct: new Audio('/public/audio/correct.mp3'),
  wrong: new Audio('/public/audio/wrong.mp3')
};
let audioUnlocked = false;

function unlockAudio() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  // Silently unlock audio on mobile by playing a tiny silent buffer
  Object.values(playerAudio).forEach(a => {
    a.volume = 0;
    a.play().then(() => {
      a.pause();
      a.currentTime = 0;
      a.volume = 1;
    }).catch(() => {
      a.volume = 1;
    });
  });
}

function playSound(sound) {
  sound.currentTime = 0;
  sound.play().catch(() => {});
}

// Unlock audio on any user interaction
document.addEventListener('touchstart', unlockAudio, { once: true });
document.addEventListener('click', unlockAudio, { once: true });

// --- PAGE MANAGEMENT ---
function showPage(pageId) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const page = document.getElementById(`page-${pageId}`);
  if (page) page.classList.add('active');
}

// --- JOIN PAGE ---
const nameInput = document.getElementById('player-name-input');
const btnJoin = document.getElementById('btn-join');

nameInput.addEventListener('input', () => {
  btnJoin.disabled = nameInput.value.trim().length === 0;
});

nameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && nameInput.value.trim()) {
    btnJoin.click();
  }
});

btnJoin.addEventListener('click', () => {
  const name = nameInput.value.trim();
  if (name) {
    socket.emit('player-join', { name, persistentId });
  }
});

// Auto-rejoin on reconnect (page refresh, phone lock/unlock)
let disconnectTimer = null;

socket.on('connect', () => {
  if (disconnectTimer) {
    clearTimeout(disconnectTimer);
    disconnectTimer = null;
  }
  socket.emit('player-rejoin', persistentId);
});

socket.on('disconnect', () => {
  disconnectTimer = setTimeout(() => {
    showPage('disconnected');
  }, 3000);
});

// --- LOBBY ---
document.getElementById('btn-edit-name').addEventListener('click', () => {
  const editForm = document.getElementById('name-edit-form');
  const editInput = document.getElementById('edit-name-input');
  editForm.style.display = editForm.style.display === 'none' ? 'flex' : 'none';
  editInput.value = playerState?.name || '';
  editInput.focus();
});

document.getElementById('btn-save-name').addEventListener('click', () => {
  const newName = document.getElementById('edit-name-input').value.trim();
  if (newName) {
    socket.emit('player-update-name', newName);
    document.getElementById('name-edit-form').style.display = 'none';
  }
});

// --- BUZZ ---
const btnBuzz = document.getElementById('btn-buzz');
btnBuzz.addEventListener('click', () => {
  socket.emit('player-buzz');
  btnBuzz.disabled = true;
  document.getElementById('buzz-feedback').textContent = 'Buzzed!';
});

// --- FINAL JEOPARDY WAGER ---
const wagerInput = document.getElementById('wager-input');

wagerInput.addEventListener('blur', () => {
  const val = parseInt(wagerInput.value) || 0;
  const max = playerState?.maxWager || 1000;
  if (val < 0) {
    wagerInput.value = 0;
  } else if (val > max) {
    wagerInput.value = max;
  }
});

document.getElementById('btn-place-wager').addEventListener('click', () => {
  const amount = parseInt(wagerInput.value) || 0;
  socket.emit('player-wager', amount);
});

// --- FINAL JEOPARDY ANSWER ---
document.getElementById('btn-submit-answer').addEventListener('click', () => {
  const answer = document.getElementById('final-answer-input').value.trim();
  if (answer) {
    socket.emit('player-final-answer', answer);
  }
});

// --- STATE UPDATES ---
socket.on('player-state-update', (state) => {
  playerState = state;

  // Determine which page to show
  let page = state.phase;
  if (state.phase === 'config') {
    page = 'no-game';
  }

  showPage(page);

  switch (page) {
    case 'lobby':
      document.getElementById('lobby-player-name').textContent = state.name;
      break;

    case 'board':
      document.getElementById('remote-player-name').textContent = state.name;
      document.getElementById('remote-player-score').textContent = `$${state.score.toLocaleString()}`;

      // Buzz button state
      btnBuzz.disabled = !state.buzzingOpen || state.hasBuzzed;
      if (!state.buzzingOpen && !state.hasBuzzed) {
        document.getElementById('buzz-feedback').textContent = '';
      }
      if (state.buzzingOpen) {
        document.getElementById('buzz-feedback').textContent = '';
        if (!state.hasBuzzed) {
          btnBuzz.disabled = false;
        }
      }
      break;

    case 'final-lobby':
      document.getElementById('wager-player-name').textContent = state.name;
      document.getElementById('wager-player-score').textContent = `$${state.score.toLocaleString()}`;
      document.getElementById('max-wager-display').textContent = `Maximum wager: $${state.maxWager.toLocaleString()}`;
      document.getElementById('wager-input').max = state.maxWager;

      if (state.hasWagered) {
        document.getElementById('wager-form').style.display = 'none';
        document.getElementById('wager-placed').style.display = 'block';
      } else {
        document.getElementById('wager-form').style.display = 'block';
        document.getElementById('wager-placed').style.display = 'none';
      }
      break;

    case 'final-question':
      document.getElementById('fq-player-name').textContent = state.name;
      document.getElementById('fq-player-score').textContent = `Wager: $${(state.wager || 0).toLocaleString()}`;
      document.getElementById('player-final-question').textContent = state.finalJeopardy?.question || '';

      if (state.hasAnswered) {
        document.getElementById('answer-form').style.display = 'none';
        document.getElementById('answer-submitted').style.display = 'block';
      } else {
        document.getElementById('answer-form').style.display = 'block';
        document.getElementById('answer-submitted').style.display = 'none';
      }
      break;

    case 'final-results':
      document.getElementById('fr-player-name').textContent = state.name;
      document.getElementById('fr-player-score').textContent = `$${state.score.toLocaleString()}`;
      document.getElementById('fr-question').textContent = state.finalJeopardy?.question || '';
      document.getElementById('fr-answer').textContent = state.answer || '';
      document.getElementById('fr-wager').textContent = `$${(state.wager || 0).toLocaleString()}`;
      break;

    case 'game-results':
      document.getElementById('gr-player-name').textContent = state.name;
      document.getElementById('gr-player-score').textContent = `$${state.score.toLocaleString()}`;
      const resultMsg = document.getElementById('gr-result-msg');
      if (state.isWinner) {
        resultMsg.innerHTML = '<i data-lucide="trophy" style="width:28px;height:28px;color:#FFCC00;vertical-align:middle;margin-right:8px;"></i>You won!<i data-lucide="trophy" style="width:28px;height:28px;color:#FFCC00;vertical-align:middle;margin-left:8px;"></i>';
        resultMsg.className = 'result-msg result-win';
        if (window.lucide) lucide.createIcons();
      } else {
        resultMsg.textContent = `${state.winnerName} wins!`;
        resultMsg.className = 'result-msg result-lose';
      }
      break;
  }
});

socket.on('error-msg', (msg) => {
  document.getElementById('join-error').textContent = msg;
});

socket.on('buzz-in', (data) => {
  // Another player buzzed in
  if (playerState && data.playerId !== socket.id) {
    document.getElementById('buzz-feedback').textContent = `${data.playerName} buzzed in!`;
  }
});

socket.on('question-result', (result) => {
  if (result === 'correct') {
    playSound(playerAudio.correct);
  } else if (result === 'wrong') {
    playSound(playerAudio.wrong);
  }
});
