import 'dart:async';
import 'package:flutter/material.dart';
import 'ultimate_game_logic.dart';
import 'game_mode.dart';
import 'p2p_service.dart';
import 'score_storage.dart';
import 'theme_controller.dart';

class UltimateGameScreen extends StatefulWidget {
  final GameMode gameMode;
  final BotDifficulty difficulty;
  final String playerSymbol;
  final String? roomCode;
  final bool isOnlineHost;

  const UltimateGameScreen({
    super.key,
    this.gameMode = GameMode.ultimateVsBot,
    this.difficulty = BotDifficulty.medium,
    this.playerSymbol = 'X',
    this.roomCode,
    this.isOnlineHost = true,
  });

  @override
  State<UltimateGameScreen> createState() => _UltimateGameScreenState();
}

class _UltimateGameScreenState extends State<UltimateGameScreen>
    with TickerProviderStateMixin {
  late UltimateGameLogic _game;
  bool _isBotThinking = false;
  Timer? _botTimer;

  late String _playerSymbol;
  String get _botSymbol => _playerSymbol == 'X' ? 'O' : 'X';
  bool get _isOnline => widget.gameMode == GameMode.ultimateOnlineMultiplayer;
  String get _scoreBucket => _isOnline
      ? ScoreStorage.ultimateOnlineBucket
      : ScoreStorage.ultimateBotBucket;

  int _humanScore = 0;
  int _botScore = 0;
  bool _peerDisconnected = false;
  StreamSubscription<P2PMessage>? _p2pMsgSub;
  StreamSubscription<P2PConnectionStatus>? _p2pStatusSub;

  // Animation controllers
  late AnimationController _winnerBannerController;
  late Animation<double> _winnerBannerAnimation;

  late AnimationController _boardShakeController;
  late Animation<Offset> _boardShakeAnimation;

  // We will just use basic state rebuilding for cells in UTTT due to 81 cells
  // Adding 81 animation controllers might be overkill, but we can do a simple fade/scale
  // For simplicity and performance, we'll just use AnimatedContainer and standard Flutter animations.

  OxoThemePalette get _p => OxoThemeController.instance.palette;

  @override
  void initState() {
    super.initState();
    _game = UltimateGameLogic();
    _playerSymbol = widget.playerSymbol;

    final savedScores = ScoreStorage.load(_scoreBucket);
    _humanScore = savedScores.left;
    _botScore = savedScores.right;
    _game.scoreDraw = savedScores.draw;

    // Winner banner animation
    _winnerBannerController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 500),
    );
    _winnerBannerAnimation = CurvedAnimation(
      parent: _winnerBannerController,
      curve: Curves.elasticOut,
    );

    // Board shake animation for draw
    _boardShakeController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 500),
    );
    _boardShakeAnimation = TweenSequence<Offset>([
      TweenSequenceItem(
        tween: Tween(begin: Offset.zero, end: const Offset(0.02, 0)),
        weight: 1,
      ),
      TweenSequenceItem(
        tween: Tween(begin: const Offset(0.02, 0), end: const Offset(-0.02, 0)),
        weight: 2,
      ),
      TweenSequenceItem(
        tween: Tween(begin: const Offset(-0.02, 0), end: Offset.zero),
        weight: 1,
      ),
    ]).animate(CurvedAnimation(
      parent: _boardShakeController,
      curve: Curves.easeInOut,
    ));

    if (widget.gameMode == GameMode.ultimateVsBot && _game.currentPlayer == _botSymbol) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _scheduleBotMove();
      });
    }

    if (_isOnline) {
      _p2pMsgSub = P2PService.instance.messages.listen(_handleP2PMessage);
      _p2pStatusSub = P2PService.instance.statusStream.listen((status) {
        if (!mounted) return;
        if (status == P2PConnectionStatus.peerLeft) {
          setState(() {
            _peerDisconnected = true;
          });
        } else if (status == P2PConnectionStatus.connected) {
          setState(() {
            _peerDisconnected = false;
          });
        }
      });
    }
  }

  @override
  void dispose() {
    _p2pMsgSub?.cancel();
    _p2pStatusSub?.cancel();
    if (_isOnline) {
      P2PService.instance.disconnect();
    }
    _botTimer?.cancel();
    _winnerBannerController.dispose();
    _boardShakeController.dispose();
    super.dispose();
  }

  void _handleP2PMessage(P2PMessage msg) {
    if (!mounted) return;
    switch (msg.type) {
      case 'ultimate_tap':
        final b = (msg.data['board'] as num?)?.toInt();
        final c = (msg.data['cell'] as num?)?.toInt();
        if (b != null && c != null && _game.canPlay(b, c)) {
          _executeMove(b, c);
        }
        break;
      case 'state_sync':
        final stateMap = msg.data['state'] as Map<String, dynamic>?;
        if (stateMap != null) {
          final wasGameOver = _game.isGameOver;
          setState(() {
            _game.applySyncMap(stateMap);
          });
          _handlePostMoveOutcome(wasGameOver);
        }
        break;
      case 'rematch':
        _performReset(isRemote: true);
        break;
    }
  }

  void _onCellTap(int boardIndex, int cellIndex) {
    if (_isBotThinking) return;
    if (_isOnline && _peerDisconnected) return;
    if (!_game.canPlay(boardIndex, cellIndex)) return;
    if (_game.currentPlayer != _playerSymbol) return;

    _executeMove(boardIndex, cellIndex);

    if (_isOnline) {
      if (widget.isOnlineHost) {
        P2PService.instance.send('state_sync', <String, dynamic>{
          'state': _game.toSyncMap(),
        });
      } else {
        P2PService.instance.send('ultimate_tap', <String, dynamic>{
          'board': boardIndex,
          'cell': cellIndex,
        });
      }
    } else if (widget.gameMode == GameMode.ultimateVsBot &&
        !_game.isGameOver &&
        _game.currentPlayer == _botSymbol) {
      _scheduleBotMove();
    }
  }

  void _executeMove(int boardIndex, int cellIndex) {
    final wasGameOver = _game.isGameOver;
    setState(() {
      _game.play(boardIndex, cellIndex);
    });

    _handlePostMoveOutcome(wasGameOver);
    if (_isOnline && widget.isOnlineHost) {
      P2PService.instance.send('state_sync', <String, dynamic>{
        'state': _game.toSyncMap(),
      });
    }
  }

  void _handlePostMoveOutcome(bool wasGameOver) {
    if (!wasGameOver && _game.winner != null) {
      if (_game.winner == _playerSymbol) {
        _humanScore++;
      } else {
        _botScore++;
      }
      _persistScores();
      _winnerBannerController.forward(from: 0);
    } else if (!wasGameOver && _game.isDraw) {
      _persistScores();
      _boardShakeController.forward(from: 0);
    }
  }

  void _persistScores() {
    final record = ScoreRecord(
      left: _humanScore,
      right: _botScore,
      draw: _game.scoreDraw,
    );
    ScoreStorage.save(_scoreBucket, record);
  }

  void _resetSavedScores() {
    setState(() {
      _humanScore = 0;
      _botScore = 0;
      _game.scoreX = 0;
      _game.scoreO = 0;
      _game.scoreDraw = 0;
    });
    ScoreStorage.reset(_scoreBucket);
  }

  void _scheduleBotMove() {
    setState(() {
      _isBotThinking = true;
    });

    _botTimer?.cancel();
    _botTimer = Timer(const Duration(milliseconds: 600), () {
      if (!mounted || _game.isGameOver) {
        setState(() {
          _isBotThinking = false;
        });
        return;
      }

      final botMove = _game.getBotMove(widget.difficulty, _botSymbol);
      if (botMove != -1) {
        int b = botMove ~/ 9;
        int c = botMove % 9;
        if (_game.canPlay(b, c)) {
          _executeMove(b, c);
        }
      }

      if (mounted) {
        setState(() {
          _isBotThinking = false;
        });
      }
    });
  }

  void _resetGame() {
    _performReset(isRemote: false);
  }

  void _performReset({required bool isRemote}) {
    _botTimer?.cancel();
    final wasGameOver = _game.isGameOver;
    setState(() {
      if ((widget.gameMode == GameMode.ultimateVsBot && wasGameOver) ||
          _isOnline) {
        _playerSymbol = _playerSymbol == 'X' ? 'O' : 'X';
      }
      _game.reset();
      _isBotThinking = false;
    });
    _winnerBannerController.reset();
    _boardShakeController.reset();

    if (_isOnline && !isRemote) {
      P2PService.instance.send('rematch', <String, dynamic>{});
    } else if (widget.gameMode == GameMode.ultimateVsBot &&
        _game.currentPlayer == _botSymbol) {
      _scheduleBotMove();
    }
  }

  Color _playerColor(String? player) {
    if (player == 'X') return _p.accentX;
    if (player == 'O') return _p.accentO;
    return _p.textPrimary;
  }

  @override
  Widget build(BuildContext context) {
    final size = MediaQuery.of(context).size;
    final maxBoardSize = (size.width < size.height ? size.width : size.height) * 0.95;
    final nextSymbol = widget.gameMode == GameMode.ultimateVsBot && _game.isGameOver
        ? (_playerSymbol == 'X' ? 'O' : 'X')
        : _playerSymbol;

    return PopScope<String?>(
      canPop: false,
      onPopInvokedWithResult: (didPop, result) {
        if (didPop) return;
        Navigator.pop(context, widget.gameMode == GameMode.ultimateVsBot ? nextSymbol : null);
      },
      child: ListenableBuilder(
        listenable: OxoThemeController.instance,
        builder: (context, _) {
          return Scaffold(
            backgroundColor: _p.bgColor,
            body: SafeArea(
              child: Column(
                children: [
                  const SizedBox(height: 10),
                  _buildTopAppBar(nextSymbol),
                  const SizedBox(height: 10),
                  _buildScoreBoard(),
                  const SizedBox(height: 10),
                  _buildTurnIndicator(),
                  const SizedBox(height: 10),
                  Expanded(
                    child: LayoutBuilder(
                      builder: (context, constraints) {
                        final minSide = constraints.maxWidth < constraints.maxHeight
                            ? constraints.maxWidth
                            : constraints.maxHeight;
                        final fittedSize = minSide < maxBoardSize ? minSide : maxBoardSize;
                        return Center(
                          child: SlideTransition(
                            position: _boardShakeAnimation,
                            child: _buildUltimateBoard(fittedSize.clamp(0.0, maxBoardSize)),
                          ),
                        );
                      },
                    ),
                  ),
                  _buildStatusArea(),
                  const SizedBox(height: 10),
                  _buildResetButton(),
                  const SizedBox(height: 12),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Widget _buildTopAppBar(String nextSymbol) {
    final p = _p;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          // Back to menu button
          IconButton(
            onPressed: () => Navigator.pop(
              context,
              widget.gameMode == GameMode.ultimateVsBot ? nextSymbol : null,
            ),
            icon: Container(
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: p.surfaceColor,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: p.lineColor, width: 1),
              ),
              child: Icon(Icons.arrow_back_rounded, color: p.textPrimary, size: 20),
            ),
          ),

          // Logo / Title
          Flexible(
            child: FittedBox(
              fit: BoxFit.scaleDown,
              child: Row(
                children: [
                  Text('ULTIMATE ', style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: p.textSecondary)),
                  Text('O', style: TextStyle(fontSize: 24, fontWeight: FontWeight.w900, color: p.accentO)),
                  Text('X', style: TextStyle(fontSize: 24, fontWeight: FontWeight.w900, color: p.accentX)),
                  Text('O', style: TextStyle(fontSize: 24, fontWeight: FontWeight.w900, color: p.accentO)),
                ],
              ),
            ),
          ),

          // Game mode badge + theme toggle
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                decoration: BoxDecoration(
                  color: _isOnline
                      ? p.accentOnline.withAlpha(25)
                      : _playerColor(_playerSymbol).withAlpha(25),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(
                    color: _isOnline
                        ? p.accentOnline
                        : _playerColor(_playerSymbol),
                    width: 1,
                  ),
                ),
                child: Text(
                  _isOnline ? 'ONLINE • ${widget.roomCode ?? "P2P"}' : 'BOT',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    color: _isOnline
                        ? p.accentOnline
                        : _playerColor(_playerSymbol),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              const ThemeToggleButton(),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildScoreBoard() {
    final p = _p;
    final labelLeft = 'YOU ($_playerSymbol)';
    final scoreLeft = _humanScore;
    final colorLeft = _playerColor(_playerSymbol);

    final labelRight = _isOnline ? 'RIVAL ($_botSymbol)' : 'BOT ($_botSymbol)';
    final scoreRight = _botScore;
    final colorRight = _playerColor(_botSymbol);

    final hasScores = (scoreLeft + _game.scoreDraw + scoreRight) > 0;

    return Container(
      margin: const EdgeInsets.symmetric(horizontal: 24),
      decoration: BoxDecoration(
        color: p.surfaceColor,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: p.lineColor, width: 1),
        boxShadow: p.isDark
            ? []
            : [
                BoxShadow(
                  color: p.shadowColor,
                  blurRadius: 12,
                  offset: const Offset(0, 4),
                ),
              ],
      ),
      child: Stack(
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 20),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
              children: [
                _buildScoreItem(labelLeft, scoreLeft, colorLeft),
                _buildDivider(),
                _buildScoreItem('DRAW', _game.scoreDraw, p.textMuted),
                _buildDivider(),
                _buildScoreItem(labelRight, scoreRight, colorRight),
              ],
            ),
          ),
          if (hasScores)
            Positioned(
              top: 4,
              right: 4,
              child: IconButton(
                key: const ValueKey('reset_scores_button'),
                tooltip: 'Reset scores',
                onPressed: _resetSavedScores,
                icon: Icon(
                  Icons.delete_sweep_outlined,
                  size: 16,
                  color: p.textSubtle,
                ),
                constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
                padding: EdgeInsets.zero,
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildScoreItem(String label, int score, Color color) {
    return Column(
      children: [
        Text(
          label,
          style: TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w700,
            color: color.withAlpha(_p.isDark ? 180 : 215),
            letterSpacing: 1,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          '$score',
          style: TextStyle(
            fontSize: 22,
            fontWeight: FontWeight.w800,
            color: color,
          ),
        ),
      ],
    );
  }

  Widget _buildDivider() {
    return Container(
      width: 1,
      height: 30,
      color: _p.lineColor,
    );
  }

  Widget _buildTurnIndicator() {
    final p = _p;
    if (_isOnline && _peerDisconnected) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 8),
        decoration: BoxDecoration(
          color: p.accentO.withAlpha(30),
          borderRadius: BorderRadius.circular(30),
          border: Border.all(color: p.accentO, width: 1),
        ),
        child: Text(
          'Opponent disconnected from room',
          style: TextStyle(
            fontSize: 13,
            fontWeight: FontWeight.w700,
            color: p.accentO,
          ),
        ),
      );
    }

    if (_game.isGameOver) return const SizedBox(height: 24);

    final isBotTurn = widget.gameMode == GameMode.ultimateVsBot && _game.currentPlayer == _botSymbol;
    final isRemoteOpponentTurn = _isOnline && _game.currentPlayer != _playerSymbol;
    final color = _playerColor(_game.currentPlayer);
    final text = isBotTurn
        ? "Bot is thinking..."
        : isRemoteOpponentTurn
            ? "Opponent's turn (${_game.currentPlayer})..."
            : "Your turn ($_playerSymbol)";

    return AnimatedSwitcher(
      duration: const Duration(milliseconds: 300),
      child: Container(
        key: ValueKey("${_game.currentPlayer}_${isBotTurn}_$isRemoteOpponentTurn"),
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 8),
        decoration: BoxDecoration(
          color: color.withAlpha(25),
          borderRadius: BorderRadius.circular(30),
          border: Border.all(color: color.withAlpha(80), width: 1),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (isBotTurn || isRemoteOpponentTurn) ...[
              SizedBox(
                width: 14,
                height: 14,
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  valueColor: AlwaysStoppedAnimation<Color>(color),
                ),
              ),
              const SizedBox(width: 10),
            ],
            Text(
              text,
              style: TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w600,
                color: color,
                letterSpacing: 0.5,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildUltimateBoard(double size) {
    final p = _p;
    return Container(
      width: size,
      height: size,
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: p.surfaceColor,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: p.lineColor, width: 2),
        boxShadow: p.isDark
            ? []
            : [
                BoxShadow(
                  color: p.shadowColor,
                  blurRadius: 14,
                  offset: const Offset(0, 6),
                ),
              ],
      ),
      child: Column(
        children: List.generate(3, (row) {
          return Expanded(
            child: Row(
              children: List.generate(3, (col) {
                final boardIndex = row * 3 + col;
                return Expanded(
                  child: _buildLocalBoard(boardIndex),
                );
              }),
            ),
          );
        }),
      ),
    );
  }

  Widget _buildLocalBoard(int boardIndex) {
    final p = _p;
    bool isActive = _game.activeBoardIndex == null || _game.activeBoardIndex == boardIndex;
    bool isWon = _game.globalBoard[boardIndex] != null;
    bool isFull = _game.localBoards[boardIndex].every((cell) => cell != null);
    
    // If the game is over, no board is 'active' for playing
    if (_game.isGameOver) isActive = false;
    if (isWon || isFull) isActive = false;

    // Highlight the active board
    Color boardBorderColor = isActive
        ? p.activeBoardColor.withAlpha(p.isDark ? 150 : 210)
        : p.lineColor.withAlpha(p.isDark ? 100 : 180);
    double borderWidth = isActive ? 2.5 : 1.0;

    return Container(
      margin: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: isActive ? p.activeBoardColor.withAlpha(p.isDark ? 15 : 18) : Colors.transparent,
        border: Border.all(color: boardBorderColor, width: borderWidth),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Stack(
        children: [
          // The 3x3 local grid
          Column(
            children: List.generate(3, (localRow) {
              return Expanded(
                child: Row(
                  children: List.generate(3, (localCol) {
                    final cellIndex = localRow * 3 + localCol;
                    return Expanded(
                      child: _buildLocalCell(boardIndex, cellIndex, isActive),
                    );
                  }),
                ),
              );
            }),
          ),
          // Giant X/O Overlay if won
          if (isWon)
            Container(
              decoration: BoxDecoration(
                color: p.overlayBg,
                borderRadius: BorderRadius.circular(8),
              ),
              child: Center(
                child: Text(
                  _game.globalBoard[boardIndex]!,
                  style: TextStyle(
                    fontSize: 80,
                    fontWeight: FontWeight.w900,
                    color: _playerColor(_game.globalBoard[boardIndex]),
                    shadows: [
                      Shadow(
                        color: _playerColor(_game.globalBoard[boardIndex]).withAlpha(p.isDark ? 100 : 60),
                        blurRadius: 10,
                      )
                    ],
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildLocalCell(int boardIndex, int cellIndex, bool isBoardActive) {
    final p = _p;
    final value = _game.localBoards[boardIndex][cellIndex];
    final color = _playerColor(value);
    
    bool isCellWin = false;
    if (_game.globalBoard[boardIndex] != null && _game.localWinningCells[boardIndex].contains(cellIndex)) {
      isCellWin = true;
    }

    final showRight = (cellIndex % 3) < 2;
    final showBottom = (cellIndex ~/ 3) < 2;

    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: () => _onCellTap(boardIndex, cellIndex),
      child: Container(
        decoration: BoxDecoration(
          border: Border(
            right: showRight ? BorderSide(color: p.lineColor.withAlpha(p.isDark ? 100 : 180), width: 1) : BorderSide.none,
            bottom: showBottom ? BorderSide(color: p.lineColor.withAlpha(p.isDark ? 100 : 180), width: 1) : BorderSide.none,
          ),
          color: isCellWin ? color.withAlpha(30) : Colors.transparent,
        ),
        child: Center(
          child: value != null
              ? Text(
                  value,
                  style: TextStyle(
                    fontSize: 24,
                    fontWeight: FontWeight.bold,
                    color: isCellWin ? color : color.withAlpha(200),
                  ),
                )
              : isBoardActive && !_game.isGameOver
                  ? Container(
                      width: 4,
                      height: 4,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: p.lineColor,
                      ),
                    )
                  : const SizedBox.shrink(),
        ),
      ),
    );
  }

  Widget _buildStatusArea() {
    final p = _p;
    if (_game.winner != null) {
      final color = _playerColor(_game.winner);
      final winText = _isOnline
          ? (_game.winner == _playerSymbol ? '🎉 You Won!' : '⚔️ Opponent Won!')
          : (_game.winner == _playerSymbol ? '🎉 You Won!' : '🤖 Bot Won!');

      return ScaleTransition(
        scale: _winnerBannerAnimation,
        child: Container(
          margin: const EdgeInsets.symmetric(horizontal: 32),
          padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 28),
          decoration: BoxDecoration(
            color: color.withAlpha(30),
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: color.withAlpha(100), width: 1.5),
          ),
          child: Text(
            winText,
            style: TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.w700,
              color: color,
            ),
          ),
        ),
      );
    } else if (_game.isDraw) {
      return Container(
        margin: const EdgeInsets.symmetric(horizontal: 32),
        padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 28),
        decoration: BoxDecoration(
          color: p.drawBannerBg,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: p.drawBannerBorder, width: 1.5),
        ),
        child: Text(
          "It's a draw!",
          style: TextStyle(
            fontSize: 16,
            fontWeight: FontWeight.w700,
            color: p.textSecondary,
          ),
        ),
      );
    }
    return const SizedBox(height: 36);
  }

  Widget _buildResetButton() {
    final p = _p;
    final isVsBot = widget.gameMode == GameMode.ultimateVsBot;
    final String buttonText;
    if (_game.isGameOver) {
      if (isVsBot) {
        buttonText = 'Next Match (${_playerSymbol == 'X' ? 'Play 2nd' : 'Play 1st'})';
      } else {
        buttonText = 'Next Match';
      }
    } else {
      buttonText = 'Restart';
    }

    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: _resetGame,
      child: Container(
        margin: const EdgeInsets.symmetric(horizontal: 32),
        padding: const EdgeInsets.symmetric(vertical: 12),
        decoration: BoxDecoration(
          gradient: LinearGradient(
            colors: [p.accentX, const Color(0xFF9B59B6)],
            begin: Alignment.centerLeft,
            end: Alignment.centerRight,
          ),
          borderRadius: BorderRadius.circular(16),
          boxShadow: [
            BoxShadow(
              color: p.accentX.withAlpha(80),
              blurRadius: 16,
              offset: const Offset(0, 6),
            ),
          ],
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            const Icon(Icons.refresh_rounded, color: Colors.white, size: 20),
            const SizedBox(width: 8),
            FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(
                buttonText,
                style: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                  color: Colors.white,
                  letterSpacing: 0.5,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
