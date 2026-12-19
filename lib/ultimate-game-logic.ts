import { BotDifficulty, PlayerSymbol } from "./types";

export interface UltimateSyncState {
  localBoards: (PlayerSymbol | null)[][];
  globalBoard: (PlayerSymbol | null)[];
  localWinningCells: number[][];
  globalWinningCells: number[];
  currentPlayer: PlayerSymbol;
  winner: PlayerSymbol | null;
  isDraw: boolean;
  activeBoardIndex: number | null;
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

export class UltimateGameLogic {
  localBoards: (PlayerSymbol | null)[][] = Array.from({ length: 9 }, () =>
    Array<PlayerSymbol | null>(9).fill(null)
  );
  globalBoard: (PlayerSymbol | null)[] = Array<PlayerSymbol | null>(9).fill(
    null
  );
  localWinningCells: number[][] = Array.from({ length: 9 }, () => []);
  globalWinningCells: number[] = [];

  currentPlayer: PlayerSymbol = "X";
  winner: PlayerSymbol | null = null;
  isDraw = false;
  activeBoardIndex: number | null = null;

  scoreX = 0;
  scoreO = 0;
  scoreDraw = 0;

  get isGameOver(): boolean {
    return this.winner !== null || this.isDraw;
  }

  canPlay(boardIndex: number, cellIndex: number): boolean {
    if (this.isGameOver) return false;
    if (this.activeBoardIndex !== null && this.activeBoardIndex !== boardIndex)
      return false;
    if (this.globalBoard[boardIndex] !== null) return false;
    if (this.localBoards[boardIndex][cellIndex] !== null) return false;
    return true;
  }

  play(boardIndex: number, cellIndex: number): void {
    if (!this.canPlay(boardIndex, cellIndex)) return;

    this.localBoards[boardIndex][cellIndex] = this.currentPlayer;

    const localWinner = this.checkWinner(this.localBoards[boardIndex]);
    if (localWinner !== null) {
      this.globalBoard[boardIndex] = localWinner;
      this.localWinningCells[boardIndex] = this.getWinningCells(
        this.localBoards[boardIndex]
      );

      const globalWinner = this.checkWinner(this.globalBoard);
      if (globalWinner !== null) {
        this.winner = globalWinner;
        this.globalWinningCells = this.getWinningCells(this.globalBoard);
        this.updateScore();
      } else if (this.isGlobalDraw()) {
        this.isDraw = true;
        this.scoreDraw++;
      }
    } else if (this.isBoardFull(this.localBoards[boardIndex])) {
      if (this.isGlobalDraw()) {
        this.isDraw = true;
        this.scoreDraw++;
      }
    }

    if (!this.isGameOver) {
      if (
        this.globalBoard[cellIndex] !== null ||
        this.isBoardFull(this.localBoards[cellIndex])
      ) {
        this.activeBoardIndex = null;
      } else {
        this.activeBoardIndex = cellIndex;
      }
      this.currentPlayer = this.currentPlayer === "X" ? "O" : "X";
    }
  }

  private isGlobalDraw(): boolean {
    for (let i = 0; i < 9; i++) {
      if (
        this.globalBoard[i] === null &&
        !this.isBoardFull(this.localBoards[i])
      ) {
        return false;
      }
    }
    return true;
  }

  isBoardFull(board: (PlayerSymbol | null)[]): boolean {
    return board.every((cell) => cell !== null);
  }

  private checkWinner(board: (PlayerSymbol | null)[]): PlayerSymbol | null {
    for (const [a, b, c] of WIN_PATTERNS) {
      if (board[a] !== null && board[a] === board[b] && board[b] === board[c]) {
        return board[a];
      }
    }
    return null;
  }

  private getWinningCells(board: (PlayerSymbol | null)[]): number[] {
    for (const [a, b, c] of WIN_PATTERNS) {
      if (board[a] !== null && board[a] === board[b] && board[b] === board[c]) {
        return [a, b, c];
      }
    }
    return [];
  }

  private updateScore(): void {
    if (this.winner === "X") {
      this.scoreX++;
    } else if (this.winner === "O") {
      this.scoreO++;
    }
  }

  reset(): void {
    this.localBoards = Array.from({ length: 9 }, () =>
      Array<PlayerSymbol | null>(9).fill(null)
    );
    this.globalBoard = Array<PlayerSymbol | null>(9).fill(null);
    this.localWinningCells = Array.from({ length: 9 }, () => []);
    this.globalWinningCells = [];
    this.currentPlayer = "X";
    this.winner = null;
    this.isDraw = false;
    this.activeBoardIndex = null;
  }

  toSyncMap(): UltimateSyncState {
    return {
      localBoards: this.localBoards.map((b) => [...b]),
      globalBoard: [...this.globalBoard],
      localWinningCells: this.localWinningCells.map((c) => [...c]),
      globalWinningCells: [...this.globalWinningCells],
      currentPlayer: this.currentPlayer,
      winner: this.winner,
      isDraw: this.isDraw,
      activeBoardIndex: this.activeBoardIndex,
    };
  }

  applySyncMap(map: Record<string, unknown>): void {
    if (Array.isArray(map.localBoards) && map.localBoards.length === 9) {
      this.localBoards = map.localBoards.map((row) =>
        Array.isArray(row)
          ? row.map((e) => (e === "X" || e === "O" ? e : null))
          : Array<PlayerSymbol | null>(9).fill(null)
      );
    }
    if (Array.isArray(map.globalBoard) && map.globalBoard.length === 9) {
      this.globalBoard = map.globalBoard.map((e) =>
        e === "X" || e === "O" ? e : null
      );
    }
    if (
      Array.isArray(map.localWinningCells) &&
      map.localWinningCells.length === 9
    ) {
      this.localWinningCells = map.localWinningCells.map((row) =>
        Array.isArray(row)
          ? row
              .filter((e): e is number => typeof e === "number")
              .map((n) => Math.trunc(n))
          : []
      );
    }
    this.globalWinningCells = Array.isArray(map.globalWinningCells)
      ? map.globalWinningCells
          .filter((e): e is number => typeof e === "number")
          .map((n) => Math.trunc(n))
      : [];
    this.currentPlayer = map.currentPlayer === "O" ? "O" : "X";
    this.winner =
      map.winner === "X" || map.winner === "O" ? map.winner : null;
    this.isDraw = map.isDraw === true;
    this.activeBoardIndex =
      typeof map.activeBoardIndex === "number"
        ? Math.trunc(map.activeBoardIndex)
        : null;
  }

  getBotMove(difficulty: BotDifficulty, botSymbol: PlayerSymbol): number {
    const availableMoves: number[] = [];
    for (let b = 0; b < 9; b++) {
      if (this.activeBoardIndex === null || this.activeBoardIndex === b) {
        if (this.globalBoard[b] === null) {
          for (let c = 0; c < 9; c++) {
            if (this.localBoards[b][c] === null) {
              availableMoves.push(b * 9 + c);
            }
          }
        }
      }
    }

    if (availableMoves.length === 0) return -1;

    if (difficulty === BotDifficulty.easy && Math.random() < 0.6) {
      return availableMoves[Math.floor(Math.random() * availableMoves.length)];
    }

    if (difficulty === BotDifficulty.medium && Math.random() < 0.3) {
      return availableMoves[Math.floor(Math.random() * availableMoves.length)];
    }

    let maxDepth = difficulty === BotDifficulty.hard ? 4 : 3;
    if (availableMoves.length > 30 && maxDepth > 3) {
      maxDepth = 3;
    } else if (availableMoves.length > 50) {
      maxDepth = 2;
    }

    let bestScore = -1000000;
    let bestMoves: number[] = [];
    const humanSymbol: PlayerSymbol = botSymbol === "X" ? "O" : "X";

    for (const move of availableMoves) {
      const b = Math.floor(move / 9);
      const c = move % 9;

      this.localBoards[b][c] = botSymbol;
      const prevGlobal = this.globalBoard[b];
      let boardWon = false;
      if (this.checkWinner(this.localBoards[b]) === botSymbol) {
        this.globalBoard[b] = botSymbol;
        boardWon = true;
      }
      const prevActive = this.activeBoardIndex;
      this.activeBoardIndex =
        this.globalBoard[c] !== null || this.isBoardFull(this.localBoards[c])
          ? null
          : c;

      const score = this.minimax(
        maxDepth - 1,
        -1000000,
        1000000,
        false,
        botSymbol,
        humanSymbol
      );

      this.localBoards[b][c] = null;
      if (boardWon) this.globalBoard[b] = prevGlobal;
      this.activeBoardIndex = prevActive;

      if (score > bestScore) {
        bestScore = score;
        bestMoves = [move];
      } else if (score === bestScore) {
        bestMoves.push(move);
      }
    }

    if (bestMoves.length === 0) {
      return availableMoves[Math.floor(Math.random() * availableMoves.length)];
    }
    return bestMoves[Math.floor(Math.random() * bestMoves.length)];
  }

  private minimax(
    depth: number,
    alpha: number,
    beta: number,
    isMaximizing: boolean,
    botSymbol: PlayerSymbol,
    humanSymbol: PlayerSymbol
  ): number {
    const currentWinner = this.checkWinner(this.globalBoard);
    if (currentWinner === botSymbol) return 100000 + depth;
    if (currentWinner === humanSymbol) return -100000 - depth;

    if (depth === 0) {
      return this.evaluateBoard(botSymbol, humanSymbol);
    }

    const availableMoves: number[] = [];
    for (let b = 0; b < 9; b++) {
      if (this.activeBoardIndex === null || this.activeBoardIndex === b) {
        if (this.globalBoard[b] === null) {
          for (let c = 0; c < 9; c++) {
            if (this.localBoards[b][c] === null) {
              availableMoves.push(b * 9 + c);
            }
          }
        }
      }
    }

    if (availableMoves.length === 0) {
      return this.evaluateBoard(botSymbol, humanSymbol);
    }

    if (isMaximizing) {
      let maxEval = -1000000;
      for (const move of availableMoves) {
        const b = Math.floor(move / 9);
        const c = move % 9;

        this.localBoards[b][c] = botSymbol;
        const prevGlobal = this.globalBoard[b];
        let boardWon = false;
        if (this.checkWinner(this.localBoards[b]) === botSymbol) {
          this.globalBoard[b] = botSymbol;
          boardWon = true;
        }
        const prevActive = this.activeBoardIndex;
        this.activeBoardIndex =
          this.globalBoard[c] !== null || this.isBoardFull(this.localBoards[c])
            ? null
            : c;

        const evalScore = this.minimax(
          depth - 1,
          alpha,
          beta,
          false,
          botSymbol,
          humanSymbol
        );

        this.localBoards[b][c] = null;
        if (boardWon) this.globalBoard[b] = prevGlobal;
        this.activeBoardIndex = prevActive;

        maxEval = Math.max(maxEval, evalScore);
        alpha = Math.max(alpha, evalScore);
        if (beta <= alpha) break;
      }
      return maxEval;
    } else {
      let minEval = 1000000;
      for (const move of availableMoves) {
        const b = Math.floor(move / 9);
        const c = move % 9;

        this.localBoards[b][c] = humanSymbol;
        const prevGlobal = this.globalBoard[b];
        let boardWon = false;
        if (this.checkWinner(this.localBoards[b]) === humanSymbol) {
          this.globalBoard[b] = humanSymbol;
          boardWon = true;
        }
        const prevActive = this.activeBoardIndex;
        this.activeBoardIndex =
          this.globalBoard[c] !== null || this.isBoardFull(this.localBoards[c])
            ? null
            : c;

        const evalScore = this.minimax(
          depth - 1,
          alpha,
          beta,
          true,
          botSymbol,
          humanSymbol
        );

        this.localBoards[b][c] = null;
        if (boardWon) this.globalBoard[b] = prevGlobal;
        this.activeBoardIndex = prevActive;

        minEval = Math.min(minEval, evalScore);
        beta = Math.min(beta, evalScore);
        if (beta <= alpha) break;
      }
      return minEval;
    }
  }

  private evaluateBoard(
    botSymbol: PlayerSymbol,
    humanSymbol: PlayerSymbol
  ): number {
    let score = 0;
    score += this.evaluateLine(this.globalBoard, botSymbol, humanSymbol) * 100;

    for (let b = 0; b < 9; b++) {
      if (this.globalBoard[b] === botSymbol) {
        score += 50;
      } else if (this.globalBoard[b] === humanSymbol) {
        score -= 50;
      } else {
        score += this.evaluateLine(this.localBoards[b], botSymbol, humanSymbol);
      }
    }

    return score;
  }

  private evaluateLine(
    board: (PlayerSymbol | null)[],
    bot: PlayerSymbol,
    human: PlayerSymbol
  ): number {
    let score = 0;
    for (const pattern of WIN_PATTERNS) {
      let botCount = 0;
      let humanCount = 0;
      for (let i = 0; i < 3; i++) {
        if (board[pattern[i]] === bot) botCount++;
        else if (board[pattern[i]] === human) humanCount++;
      }

      if (botCount > 0 && humanCount === 0) {
        if (botCount === 1) score += 1;
        else if (botCount === 2) score += 10;
        else if (botCount === 3) score += 100;
      } else if (humanCount > 0 && botCount === 0) {
        if (humanCount === 1) score -= 1;
        else if (humanCount === 2) score -= 10;
        else if (humanCount === 3) score -= 100;
      }
    }
    return score;
  }
}
