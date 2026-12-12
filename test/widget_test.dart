import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:oxo/game_mode.dart';
import 'package:oxo/game_screen.dart';
import 'package:oxo/main.dart';
import 'package:oxo/ultimate_game_screen.dart';

void main() {
  testWidgets('OXO App smoke test', (WidgetTester tester) async {
    // Build our app and trigger a frame.
    await tester.pumpWidget(const OXOApp());

    // Verify that OXO title is displayed on MenuScreen
    expect(find.text('TIC TAC TOE'), findsOneWidget);
  });

  testWidgets('GameScreen and UltimateGameScreen do not overflow on compact viewports',
      (WidgetTester tester) async {
    for (final height in <double>[415, 360, 300]) {
      await tester.pumpWidget(
        MaterialApp(
          home: MediaQuery(
            data: MediaQueryData(size: Size(360, height)),
            child: SizedBox(
              width: 360,
              height: height,
              child: const GameScreen(
                gameMode: GameMode.vsBot,
                playerSymbol: 'X',
              ),
            ),
          ),
        ),
      );
      await tester.pump();
      expect(tester.takeException(), isNull);

      await tester.pumpWidget(
        MaterialApp(
          home: MediaQuery(
            data: MediaQueryData(size: Size(360, height)),
            child: SizedBox(
              width: 360,
              height: height,
              child: const UltimateGameScreen(
                gameMode: GameMode.ultimateVsBot,
                playerSymbol: 'X',
              ),
            ),
          ),
        ),
      );
      await tester.pump();
      expect(tester.takeException(), isNull);
    }
  });
}
