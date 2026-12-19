import { BoardRule, BotDifficulty, PlayerSymbol } from "./types";

export interface RelocateMove {
  from: number;
  to: number;
}

export interface ClassicSyncState {
  rule: BoardRule;
  board: (PlayerSymbol | null)[];
  queueX: number[];
  queueO: number[];
  currentPlayer: PlayerSymbol;
  winner: PlayerSymbol | null;
  winningCells: number[];
  isDraw: boolean;
  lastEvictedIndex: number | null;
  selectedPiece: number | null;
  lastMovedFromIndex: number | null;
  lastMovedToIndex: number | null;
}

const WIN_PATTERNS: readonly [number, number, number][] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

export class GameLogic {
  rule: BoardRule;
  board: (PlayerSymbol | null)[] = Array<PlayerSymbol | null>(9).fill(null);
  queueX: number[] = [];
  queueO: number[] = [];
  currentPlayer: PlayerSymbol = "X";
  winner: PlayerSymbol | null = null;
  winningCells: number[] = [];
  isDraw = false;
  lastEvictedIndex: number | null = null;

  selectedPiece: number | null = null;
  lastMovedFromIndex: number | null = null;
  lastMovedToIndex: number | null = null;

  scoreX = 0;
  scoreO = 0;
  scoreDraw = 0;

  constructor(rule: BoardRule = BoardRule.classic) {
    this.rule = rule;
  }

  get isGameOver(): boolean {
    return this.winner !== null || this.isDraw;
  }

  get activeQueue(): number[] {
    return this.currentPlayer === "X" ? this.queueX : this.queueO;
  }

  queueFor(player: PlayerSymbol): number[] {
    return player === "X" ? this.queueX : this.queueO;
  }

  get oldestX(): number | null {
    return this.rule === BoardRule.fifo && this.queueX.length >= 3
      ? this.queueX[0]
      : null;
  }

  get oldestO(): number | null {
    return this.rule === BoardRule.fifo && this.queueO.length >= 3
      ? this.queueO[0]
      : null;
  }

  isOldestPiece(index: number): boolean {
    if (this.rule !== BoardRule.fifo) return false;
    return index === this.oldestX || index === this.oldestO;
  }

  isCurrentPlayerOldest(index: number): boolean {
    if (this.rule !== BoardRule.fifo) return false;
    const currentOldest =
      this.currentPlayer === "X" ? this.oldestX : this.oldestO;
    return index === currentOldest;
  }

  pieceCount(player: PlayerSymbol): number {
    let count = 0;
    for (let i = 0; i < 9; i++) {
      if (this.board[i] === player) count++;
    }
    return count;
  }

  getPlayerPieces(player: PlayerSymbol): number[] {
    const pieces: number[] = [];
    for (let i = 0; i < 9; i++) {
      if (this.board[i] === player) pieces.push(i);
    }
    return pieces;
  }

  get emptyCells(): number[] {
    const empty: number[] = [];
    for (let i = 0; i < 9; i++) {
      if (this.board[i] === null) empty.push(i);
    }
    return empty;
  }

  canSelectPiece(index: number): boolean {
    if (this.isGameOver || this.rule !== BoardRule.relocate) return false;
    if (this.pieceCount(this.currentPlayer) < 3) return false;
    return this.board[index] === this.currentPlayer;
  }

  selectPiece(index: number): void {
    if (!this.canSelectPiece(index)) {
      if (this.selectedPiece === index) {
        this.selectedPiece = null;
      }
      return;
    }
    this.selectedPiece = this.selectedPiece === index ? null : index;
  }

  canMovePiece(from: number, to: number): boolean {
    if (this.isGameOver || this.rule !== BoardRule.relocate) return false;
    if (this.board[from] !== this.currentPlayer) return false;
    if (this.board[to] !== null) return false;
    return true;
  }

  movePiece(from: number, to: number): void {
    if (!this.canMovePiece(from, to)) return;

    this.lastMovedFromIndex = from;
    this.lastMovedToIndex = to;
    this.lastEvictedIndex = null;

    this.board[from] = null;
    this.board[to] = this.currentPlayer;

    const q = this.activeQueue;
    const idx = q.indexOf(from);
    if (idx !== -1) q.splice(idx, 1);
    q.push(to);

    this.selectedPiece = null;

    for (const [a, b, c] of WIN_PATTERNS) {
      if (
        this.board[a] !== null &&
        this.board[a] === this.board[b] &&
        this.board[b] === this.board[c]
      ) {
        this.winner = this.board[a];
        this.winningCells = [a, b, c];
        this.updateScore();
        return;
      }
    }

    this.currentPlayer = this.currentPlayer === "X" ? "O" : "X";
  }

  canPlay(index: number): boolean {
    if (this.isGameOver) return false;
    if (this.rule === BoardRule.relocate) {
      if (this.pieceCount(this.currentPlayer) < 3) {
        return this.board[index] === null;
      }
      return (
        this.board[index] === this.currentPlayer ||
        (this.selectedPiece !== null && this.board[index] === null)
      );
    }
    return this.board[index] === null;
  }

  play(index: number): void {
    if (!this.canPlay(index)) return;

    this.lastEvictedIndex = null;
    this.lastMovedFromIndex = null;
    this.lastMovedToIndex = null;

    if (this.rule === BoardRule.relocate) {
      if (this.pieceCount(this.currentPlayer) < 3) {
        if (this.board[index] !== null) return;
        this.activeQueue.push(index);
        this.board[index] = this.currentPlayer;
      } else {
        if (this.board[index] === this.currentPlayer) {
          this.selectPiece(index);
          return;
        }
        if (this.selectedPiece !== null && this.board[index] === null) {
          this.movePiece(this.selectedPiece, index);
          return;
        }
        return;
      }
    } else if (this.rule === BoardRule.fifo) {
      const q = this.activeQueue;
      if (q.length >= 3) {
        this.lastEvictedIndex = q.shift() ?? null;
      }
      q.push(index);
      this.syncBoardFromQueues();
    } else {
      this.activeQueue.push(index);
      this.board[index] = this.currentPlayer;
    }

    for (const [a, b, c] of WIN_PATTERNS) {
      if (
        this.board[a] !== null &&
        this.board[a] === this.board[b] &&
        this.board[b] === this.board[c]
      ) {
        this.winner = this.board[a];
        this.winningCells = [a, b, c];
        this.updateScore();
        return;
      }
    }

    if (
      this.rule === BoardRule.classic &&
      this.board.every((cell) => cell !== null)
    ) {
      this.isDraw = true;
      this.scoreDraw++;
      return;
    }

    this.currentPlayer = this.currentPlayer === "X" ? "O" : "X";
  }

  private syncBoardFromQueues(): void {
    this.board.fill(null);
    for (const idx of this.queueX) {
      this.board[idx] = "X";
    }
    for (const idx of this.queueO) {
      this.board[idx] = "O";
    }
  }

  private updateScore(): void {
    if (this.winner === "X") {
      this.scoreX++;
    } else if (this.winner === "O") {
      this.scoreO++;
    }
  }

  reset(): void {
    this.board = Array<PlayerSymbol | null>(9).fill(null);
    this.queueX = [];
    this.queueO = [];
    this.currentPlayer = "X";
    this.winner = null;
    this.winningCells = [];
    this.isDraw = false;
    this.lastEvictedIndex = null;
    this.selectedPiece = null;
    this.lastMovedFromIndex = null;
    this.lastMovedToIndex = null;
  }

  switchRule(newRule: BoardRule): void {
    this.rule = newRule;
    this.reset();
  }

  toSyncMap(): ClassicSyncState {
    return {
      rule: this.rule,
      board: [...this.board],
      queueX: [...this.queueX],
      queueO: [...this.queueO],
      currentPlayer: this.currentPlayer,
      winner: this.winner,
      winningCells: [...this.winningCells],
      isDraw: this.isDraw,
      lastEvictedIndex: this.lastEvictedIndex,
      selectedPiece: this.selectedPiece,
      lastMovedFromIndex: this.lastMovedFromIndex,
      lastMovedToIndex: this.lastMovedToIndex,
    };
  }

  applySyncMap(map: Record<string, unknown>): void {
    const ruleName = map.rule;
    if (
      ruleName === BoardRule.classic ||
      ruleName === BoardRule.fifo ||
      ruleName === BoardRule.relocate
    ) {
      this.rule = ruleName;
    }
    if (Array.isArray(map.board) && map.board.length === 9) {
      this.board = map.board.map((e) =>
        e === "X" || e === "O" ? e : null
      );
    }
    if (Array.isArray(map.queueX)) {
      this.queueX = map.queueX
        .filter((e): e is number => typeof e === "number")
        .map((n) => Math.trunc(n));
    }
    if (Array.isArray(map.queueO)) {
      this.queueO = map.queueO
        .filter((e): e is number => typeof e === "number")
        .map((n) => Math.trunc(n));
    }
    this.currentPlayer = map.currentPlayer === "O" ? "O" : "X";
    this.winner =
      map.winner === "X" || map.winner === "O" ? map.winner : null;
    this.winningCells = Array.isArray(map.winningCells)
      ? map.winningCells
          .filter((e): e is number => typeof e === "number")
          .map((n) => Math.trunc(n))
      : [];
    this.isDraw = map.isDraw === true;
    this.lastEvictedIndex =
      typeof map.lastEvictedIndex === "number"
        ? Math.trunc(map.lastEvictedIndex)
        : null;
    this.selectedPiece =
      typeof map.selectedPiece === "number"
        ? Math.trunc(map.selectedPiece)
        : null;
    this.lastMovedFromIndex =
      typeof map.lastMovedFromIndex === "number"
        ? Math.trunc(map.lastMovedFromIndex)
        : null;
    this.lastMovedToIndex =
      typeof map.lastMovedToIndex === "number"
        ? Math.trunc(map.lastMovedToIndex)
        : null;
  }

  getBotMove(difficulty: BotDifficulty, botSymbol: PlayerSymbol): number {
    const availableMoves = this.emptyCells;
    if (availableMoves.length === 0) return -1;

    if (difficulty === BotDifficulty.easy && Math.random() < 0.7) {
      return availableMoves[Math.floor(Math.random() * availableMoves.length)];
    }

    if (difficulty === BotDifficulty.medium && Math.random() < 0.35) {
      return availableMoves[Math.floor(Math.random() * availableMoves.length)];
    }

    const humanSymbol: PlayerSymbol = botSymbol === "X" ? "O" : "X";

    if (this.rule === BoardRule.relocate) {
      for (const move of availableMoves) {
        this.board[move] = botSymbol;
        if (this.checkWinner(this.board) === botSymbol) {
          this.board[move] = null;
          return move;
        }
        this.board[move] = null;
      }

      for (const move of availableMoves) {
        this.board[move] = humanSymbol;
        if (this.checkWinner(this.board) === humanSymbol) {
          this.board[move] = null;
          return move;
        }
        this.board[move] = null;
      }

      if (availableMoves.includes(4)) return 4;

      const corners = [0, 2, 6, 8].filter((c) => availableMoves.includes(c));
      if (corners.length > 0) {
        return corners[Math.floor(Math.random() * corners.length)];
      }
      return availableMoves[Math.floor(Math.random() * availableMoves.length)];
    }

    if (this.rule === BoardRule.classic) {
      if (availableMoves.length === 9) {
        const openings = [0, 2, 4, 6, 8];
        return openings[Math.floor(Math.random() * openings.length)];
      }

      let bestScore = -10000;
      let bestMove = availableMoves[0];

      for (const move of availableMoves) {
        this.board[move] = botSymbol;
        const score = this.minimax(
          this.board,
          0,
          false,
          botSymbol,
          humanSymbol
        );
        this.board[move] = null;
        if (score > bestScore) {
          bestScore = score;
          bestMove = move;
        }
      }
      return bestMove;
    }

    // 3-Piece FIFO
    const botQ = this.queueFor(botSymbol);
    const humanQ = this.queueFor(humanSymbol);

    for (const move of availableMoves) {
      if (this.wouldWinFifo(botQ, move)) return move;
    }

    for (const move of availableMoves) {
      if (this.wouldWinFifo(humanQ, move)) return move;
    }

    if (availableMoves.includes(4)) return 4;

    let bestScore = -10000;
    let bestMove = availableMoves[0];
    const simBotQ = [...botQ];
    const simHumanQ = [...humanQ];

    for (const move of availableMoves) {
      const evicted = simBotQ.length >= 3 ? simBotQ.shift() : undefined;
      simBotQ.push(move);

      const score = this.minimaxFifo(
        simBotQ,
        simHumanQ,
        0,
        false,
        botSymbol,
        humanSymbol,
        3
      );

      simBotQ.pop();
      if (evicted !== undefined) simBotQ.unshift(evicted);

      if (score > bestScore) {
        bestScore = score;
        bestMove = move;
      }
    }

    return bestMove;
  }

  private wouldWinFifo(q: number[], move: number): boolean {
    const simQ = [...q];
    if (simQ.length >= 3) simQ.shift();
    simQ.push(move);

    for (const [a, b, c] of WIN_PATTERNS) {
      if (simQ.includes(a) && simQ.includes(b) && simQ.includes(c)) {
        return true;
      }
    }
    return false;
  }

  private minimaxFifo(
    simBotQ: number[],
    simHumanQ: number[],
    depth: number,
    isMaximizing: boolean,
    botSymbol: PlayerSymbol,
    humanSymbol: PlayerSymbol,
    maxDepth: number
  ): number {
    for (const [a, b, c] of WIN_PATTERNS) {
      if (simBotQ.includes(a) && simBotQ.includes(b) && simBotQ.includes(c)) {
        return 100 - depth;
      }
      if (
        simHumanQ.includes(a) &&
        simHumanQ.includes(b) &&
        simHumanQ.includes(c)
      ) {
        return depth - 100;
      }
    }

    if (depth >= maxDepth) {
      return this.evaluateFifo(simBotQ, simHumanQ);
    }

    const moves: number[] = [];
    for (let i = 0; i < 9; i++) {
      if (!simBotQ.includes(i) && !simHumanQ.includes(i)) {
        moves.push(i);
      }
    }
    if (moves.length === 0) return 0;

    if (isMaximizing) {
      let bestScore = -10000;
      for (const move of moves) {
        const evicted = simBotQ.length >= 3 ? simBotQ.shift() : undefined;
        simBotQ.push(move);
        const score = this.minimaxFifo(
          simBotQ,
          simHumanQ,
          depth + 1,
          false,
          botSymbol,
          humanSymbol,
          maxDepth
        );
        simBotQ.pop();
        if (evicted !== undefined) simBotQ.unshift(evicted);
        bestScore = Math.max(bestScore, score);
      }
      return bestScore;
    } else {
      let bestScore = 10000;
      for (const move of moves) {
        const evicted = simHumanQ.length >= 3 ? simHumanQ.shift() : undefined;
        simHumanQ.push(move);
        const score = this.minimaxFifo(
          simBotQ,
          simHumanQ,
          depth + 1,
          true,
          botSymbol,
          humanSymbol,
          maxDepth
        );
        simHumanQ.pop();
        if (evicted !== undefined) simHumanQ.unshift(evicted);
        bestScore = Math.min(bestScore, score);
      }
      return bestScore;
    }
  }

  private evaluateFifo(simBotQ: number[], simHumanQ: number[]): number {
    let score = 0;
    for (const pattern of WIN_PATTERNS) {
      let botCount = 0;
      let humanCount = 0;
      for (const idx of pattern) {
        if (simBotQ.includes(idx)) botCount++;
        if (simHumanQ.includes(idx)) humanCount++;
      }
      if (botCount > 0 && humanCount === 0) {
        score += botCount === 2 ? 10 : 1;
      } else if (humanCount > 0 && botCount === 0) {
        score -= humanCount === 2 ? 10 : 1;
      }
    }
    if (simBotQ.includes(4)) score += 3;
    if (simHumanQ.includes(4)) score -= 3;
    return score;
  }

  private minimax(
    tempBoard: (PlayerSymbol | null)[],
    depth: number,
    isMaximizing: boolean,
    botSymbol: PlayerSymbol,
    humanSymbol: PlayerSymbol
  ): number {
    const currentWinner = this.checkWinner(tempBoard);
    if (currentWinner === botSymbol) return 10 - depth;
    if (currentWinner === humanSymbol) return depth - 10;
    if (tempBoard.every((cell) => cell !== null)) return 0;

    if (isMaximizing) {
      let bestScore = -10000;
      for (let i = 0; i < 9; i++) {
        if (tempBoard[i] === null) {
          tempBoard[i] = botSymbol;
          const score = this.minimax(
            tempBoard,
            depth + 1,
            false,
            botSymbol,
            humanSymbol
          );
          tempBoard[i] = null;
          bestScore = Math.max(bestScore, score);
        }
      }
      return bestScore;
    } else {
      let bestScore = 10000;
      for (let i = 0; i < 9; i++) {
        if (tempBoard[i] === null) {
          tempBoard[i] = humanSymbol;
          const score = this.minimax(
            tempBoard,
            depth + 1,
            true,
            botSymbol,
            humanSymbol
          );
          tempBoard[i] = null;
          bestScore = Math.min(bestScore, score);
        }
      }
      return bestScore;
    }
  }

  private checkWinner(b: (PlayerSymbol | null)[]): PlayerSymbol | null {
    for (const [a, b1, c] of WIN_PATTERNS) {
      if (b[a] !== null && b[a] === b[b1] && b[b1] === b[c]) {
        return b[a];
      }
    }
    return null;
  }

  getAvailableRelocateMoves(player: PlayerSymbol): RelocateMove[] {
    const pieces = this.getPlayerPieces(player);
    const empty = this.emptyCells;
    const moves: RelocateMove[] = [];
    for (const from of pieces) {
      for (const to of empty) {
        moves.push({ from, to });
      }
    }
    return moves;
  }

  private wouldWinRelocate(player: PlayerSymbol, move: RelocateMove): boolean {
    this.board[move.from] = null;
    this.board[move.to] = player;
    const wins = this.checkWinner(this.board) === player;
    this.board[move.from] = player;
    this.board[move.to] = null;
    return wins;
  }

  getBotRelocateMove(
    difficulty: BotDifficulty,
    botSymbol: PlayerSymbol
  ): RelocateMove | null {
    const moves = this.getAvailableRelocateMoves(botSymbol);
    if (moves.length === 0) return null;

    if (difficulty === BotDifficulty.easy && Math.random() < 0.7) {
      return moves[Math.floor(Math.random() * moves.length)];
    }

    if (difficulty === BotDifficulty.medium && Math.random() < 0.35) {
      return moves[Math.floor(Math.random() * moves.length)];
    }

    for (const move of moves) {
      if (this.wouldWinRelocate(botSymbol, move)) return move;
    }

    const humanSymbol: PlayerSymbol = botSymbol === "X" ? "O" : "X";
    const humanMoves = this.getAvailableRelocateMoves(humanSymbol);
    let humanThreat: RelocateMove | null = null;
    for (const hMove of humanMoves) {
      if (this.wouldWinRelocate(humanSymbol, hMove)) {
        humanThreat = hMove;
        break;
      }
    }

    if (humanThreat !== null) {
      for (const move of moves) {
        if (move.to === humanThreat.to) {
          this.board[move.from] = null;
          this.board[move.to] = botSymbol;
          let stillLoses = false;
          for (const remainingHMove of this.getAvailableRelocateMoves(
            humanSymbol
          )) {
            if (this.wouldWinRelocate(humanSymbol, remainingHMove)) {
              stillLoses = true;
              break;
            }
          }
          this.board[move.from] = botSymbol;
          this.board[move.to] = null;
          if (!stillLoses) return move;
        }
      }
    }

    let bestScore = -10000;
    let bestMove = moves[0];

    for (const move of moves) {
      this.board[move.from] = null;
      this.board[move.to] = botSymbol;

      const score = this.minimaxRelocate(
        0,
        false,
        botSymbol,
        humanSymbol,
        3,
        -10000,
        10000
      );

      this.board[move.from] = botSymbol;
      this.board[move.to] = null;

      if (score > bestScore) {
        bestScore = score;
        bestMove = move;
      }
    }

    return bestMove;
  }

  private minimaxRelocate(
    depth: number,
    isMaximizing: boolean,
    botSymbol: PlayerSymbol,
    humanSymbol: PlayerSymbol,
    maxDepth: number,
    alpha: number,
    beta: number
  ): number {
    const currentWinner = this.checkWinner(this.board);
    if (currentWinner === botSymbol) return 100 - depth;
    if (currentWinner === humanSymbol) return depth - 100;

    if (depth >= maxDepth) {
      return this.evaluateRelocate(botSymbol, humanSymbol);
    }

    if (isMaximizing) {
      let maxEval = -10000;
      for (const move of this.getAvailableRelocateMoves(botSymbol)) {
        this.board[move.from] = null;
        this.board[move.to] = botSymbol;
        const evalScore = this.minimaxRelocate(
          depth + 1,
          false,
          botSymbol,
          humanSymbol,
          maxDepth,
          alpha,
          beta
        );
        this.board[move.from] = botSymbol;
        this.board[move.to] = null;
        maxEval = Math.max(maxEval, evalScore);
        alpha = Math.max(alpha, evalScore);
        if (beta <= alpha) break;
      }
      return maxEval;
    } else {
      let minEval = 10000;
      for (const move of this.getAvailableRelocateMoves(humanSymbol)) {
        this.board[move.from] = null;
        this.board[move.to] = humanSymbol;
        const evalScore = this.minimaxRelocate(
          depth + 1,
          true,
          botSymbol,
          humanSymbol,
          maxDepth,
          alpha,
          beta
        );
        this.board[move.from] = humanSymbol;
        this.board[move.to] = null;
        minEval = Math.min(minEval, evalScore);
        beta = Math.min(beta, evalScore);
        if (beta <= alpha) break;
      }
      return minEval;
    }
  }

  private evaluateRelocate(
    botSymbol: PlayerSymbol,
    humanSymbol: PlayerSymbol
  ): number {
    let score = 0;
    for (const pattern of WIN_PATTERNS) {
      let botCount = 0;
      let humanCount = 0;
      for (const idx of pattern) {
        if (this.board[idx] === botSymbol) botCount++;
        if (this.board[idx] === humanSymbol) humanCount++;
      }
      if (botCount > 0 && humanCount === 0) {
        score += botCount === 2 ? 10 : 1;
      } else if (humanCount > 0 && botCount === 0) {
        score -= humanCount === 2 ? 10 : 1;
      }
    }
    if (this.board[4] === botSymbol) score += 3;
    if (this.board[4] === humanSymbol) score -= 3;
    return score;
  }
}
