class GameState {
  constructor() {
    this.reset();
  }

  reset() {
    this.phase = 'config'; // config, lobby, board, final-lobby, final-question, final-results, game-results
    this.gameData = null;
    this.players = {};       // socketId -> { id, name, score }
    this.playerOrder = [];   // ordered array of socket IDs
    this.boardState = {};    // "cat-val" -> 'available' | 'used'
    this.activeQuestion = null;
    this.buzzes = [];        // ordered array of { playerId, timestamp }
    this.buzzingOpen = false;
    this.currentBuzzPlayer = null;
    this.answeredPlayers = []; // players who already buzzed for current question
    this.questionsAsked = 0;
    this.totalQuestions = 0;

    // Final Jeopardy state
    this.finalWagers = {};   // playerId -> amount
    this.finalAnswers = {};  // playerId -> answer string
    this.finalRevealIndex = 0;
    this.finalMarked = {};   // playerId -> 'correct' | 'wrong'
  }

  loadGame(gameData) {
    this.reset();
    this.gameData = gameData;
    this.phase = 'lobby';

    // Build board state
    this.boardState = {};
    this.totalQuestions = 0;
    for (const category of gameData.categories) {
      for (const value of Object.keys(category.questions)) {
        const key = `${category.title}-${value}`;
        this.boardState[key] = 'available';
        this.totalQuestions++;
      }
    }
  }

  addPlayer(socketId, name) {
    if (Object.keys(this.players).length >= 5) return false;
    if (this.phase !== 'lobby') return false;

    this.players[socketId] = {
      id: socketId,
      name: name,
      score: 0
    };
    this.playerOrder.push(socketId);
    return true;
  }

  removePlayer(socketId) {
    delete this.players[socketId];
    this.playerOrder = this.playerOrder.filter(id => id !== socketId);
    delete this.finalWagers[socketId];
    delete this.finalAnswers[socketId];
  }

  updatePlayerName(socketId, name) {
    if (this.players[socketId]) {
      this.players[socketId].name = name;
    }
  }

  startGame() {
    if (this.phase !== 'lobby') return false;
    if (this.playerOrder.length === 0) return false;
    this.phase = 'board';
    return true;
  }

  selectQuestion(categoryTitle, value) {
    const key = `${categoryTitle}-${value}`;
    if (this.boardState[key] !== 'available') return null;

    const category = this.gameData.categories.find(c => c.title === categoryTitle);
    if (!category) return null;

    const question = category.questions[value];
    if (!question) return null;

    this.boardState[key] = 'used';
    this.activeQuestion = {
      category: categoryTitle,
      value: parseInt(value),
      question: question.question,
      answer: question.answer,
      image: question.image || null
    };
    this.buzzes = [];
    this.buzzingOpen = true;
    this.currentBuzzPlayer = null;
    this.answeredPlayers = [];
    this.lastMark = {};
    this.questionsAsked++;

    return this.activeQuestion;
  }

  buzz(socketId) {
    if (!this.buzzingOpen) return false;
    if (this.answeredPlayers.includes(socketId)) return false;
    if (this.buzzes.find(b => b.playerId === socketId)) return false;

    this.buzzes.push({ playerId: socketId, timestamp: Date.now() });

    // First buzz wins
    if (!this.currentBuzzPlayer) {
      this.currentBuzzPlayer = socketId;
      this.buzzingOpen = false;
      return true;
    }
    return false;
  }

  markCorrect(socketId) {
    if (!this.activeQuestion) return;
    const player = this.players[socketId];
    if (!player) return;

    player.score += this.activeQuestion.value;
    this.lastMark = this.lastMark || {};
    this.lastMark[socketId] = 'correct';
  }

  markWrong(socketId) {
    if (!this.activeQuestion) return;
    const player = this.players[socketId];
    if (!player) return;

    player.score -= this.activeQuestion.value;
    this.lastMark = this.lastMark || {};
    this.lastMark[socketId] = 'wrong';
  }

  undoMark(socketId) {
    if (!this.activeQuestion) return;
    const player = this.players[socketId];
    if (!player || !this.lastMark || !this.lastMark[socketId]) return;

    if (this.lastMark[socketId] === 'correct') {
      player.score -= this.activeQuestion.value;
    } else if (this.lastMark[socketId] === 'wrong') {
      player.score += this.activeQuestion.value;
    }
    delete this.lastMark[socketId];
  }

  reopenBuzzing() {
    this.buzzingOpen = true;
    this.currentBuzzPlayer = null;
    this.buzzes = [];
  }

  closeQuestion() {
    this.activeQuestion = null;
    this.buzzes = [];
    this.buzzingOpen = false;
    this.currentBuzzPlayer = null;
    this.answeredPlayers = [];
  }

  allQuestionsUsed() {
    return Object.values(this.boardState).every(s => s === 'used');
  }

  startFinalLobby() {
    this.phase = 'final-lobby';
    this.finalWagers = {};
    this.finalAnswers = {};
    this.finalRevealIndex = 0;
  }

  placeWager(socketId, amount) {
    const player = this.players[socketId];
    if (!player) return false;

    const maxWager = Math.max(player.score, 1000);
    const wager = Math.min(Math.max(0, parseInt(amount) || 0), maxWager);
    this.finalWagers[socketId] = wager;
    return true;
  }

  allWagersPlaced() {
    return this.playerOrder.every(id => !this.players[id] || this.finalWagers[id] !== undefined);
  }

  startFinalQuestion() {
    this.phase = 'final-question';
  }

  submitFinalAnswer(socketId, answer) {
    this.finalAnswers[socketId] = answer;
  }

  allAnswersIn() {
    return this.playerOrder.every(id => !this.players[id] || this.finalAnswers[id] !== undefined);
  }

  startFinalResults() {
    this.phase = 'final-results';
    this.finalRevealIndex = 0;
    this.finalMarked = {}; // pid -> 'correct' | 'wrong'
  }

  getCurrentRevealPlayer() {
    if (this.finalRevealIndex >= this.playerOrder.length) return null;
    const id = this.playerOrder[this.finalRevealIndex];
    if (!this.players[id]) return null;
    return {
      ...this.players[id],
      wager: this.finalWagers[id] || 0,
      answer: this.finalAnswers[id] || '(no answer)',
      marked: (this.finalMarked && this.finalMarked[id]) || null
    };
  }

  markFinalCorrect() {
    const id = this.playerOrder[this.finalRevealIndex];
    if (!id || this.finalMarked[id]) return;
    this.finalMarked[id] = 'correct';
    this.players[id].score += this.finalWagers[id] || 0;
  }

  markFinalWrong() {
    const id = this.playerOrder[this.finalRevealIndex];
    if (!id || this.finalMarked[id]) return;
    this.finalMarked[id] = 'wrong';
    this.players[id].score -= this.finalWagers[id] || 0;
  }

  nextReveal() {
    this.finalRevealIndex++;
    return this.finalRevealIndex < this.playerOrder.length;
  }

  isLastReveal() {
    return this.finalRevealIndex >= this.playerOrder.length - 1;
  }

  showGameResults() {
    this.phase = 'game-results';
  }

  getWinner() {
    let winner = null;
    let maxScore = -Infinity;
    for (const player of Object.values(this.players)) {
      if (player.score > maxScore) {
        maxScore = player.score;
        winner = player;
      }
    }
    return winner;
  }

  getPlayerList() {
    return this.playerOrder
      .filter(id => this.players[id])
      .map(id => ({
        id: this.players[id].id,
        name: this.players[id].name,
        score: this.players[id].score
      }));
  }

  getHostState() {
    return {
      phase: this.phase,
      gameTitle: this.gameData?.title || '',
      categories: this.gameData?.categories?.map(c => ({
        title: c.title,
        questions: Object.keys(c.questions).map(v => ({
          value: parseInt(v),
          state: this.boardState[`${c.title}-${v}`]
        }))
      })) || [],
      players: this.getPlayerList(),
      activeQuestion: this.activeQuestion,
      buzzingOpen: this.buzzingOpen,
      currentBuzzPlayer: this.currentBuzzPlayer ? this.players[this.currentBuzzPlayer]?.name : null,
      currentBuzzPlayerId: this.currentBuzzPlayer,
      questionsAsked: this.questionsAsked,
      totalQuestions: this.totalQuestions,
      allQuestionsUsed: this.allQuestionsUsed(),
      finalJeopardy: this.gameData?.final_jeopardy || null,
      finalWagers: Object.fromEntries(
        this.playerOrder.map(id => [id, this.finalWagers[id] !== undefined])
      ),
      allWagersPlaced: this.allWagersPlaced(),
      finalAnswers: Object.fromEntries(
        this.playerOrder.map(id => [id, this.finalAnswers[id] !== undefined])
      ),
      allAnswersIn: this.allAnswersIn(),
      finalRevealIndex: this.finalRevealIndex,
      currentRevealPlayer: this.getCurrentRevealPlayer(),
      isLastReveal: this.isLastReveal(),
      playerCount: this.playerOrder.length
    };
  }

  getPlayerState(socketId) {
    const player = this.players[socketId];
    if (!player) return { phase: 'no-game' };

    const winner = this.phase === 'game-results' ? this.getWinner() : null;

    return {
      phase: this.phase === 'config' ? 'join' : this.phase,
      name: player.name,
      score: player.score,
      isWinner: winner ? winner.id === socketId : null,
      winnerName: winner?.name || null,
      buzzingOpen: this.buzzingOpen,
      hasBuzzed: this.buzzes.some(b => b.playerId === socketId),
      activeQuestion: this.activeQuestion ? { category: this.activeQuestion.category } : null,
      finalJeopardy: this.gameData?.final_jeopardy || null,
      maxWager: Math.max(player.score, 1000),
      hasWagered: this.finalWagers[socketId] !== undefined,
      wager: this.finalWagers[socketId],
      hasAnswered: this.finalAnswers[socketId] !== undefined,
      answer: this.finalAnswers[socketId]
    };
  }
}

module.exports = GameState;
