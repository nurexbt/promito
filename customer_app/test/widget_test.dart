import 'package:flutter_test/flutter_test.dart';
import 'package:shuddhoccaron_app/screens/home_screen.dart';
import 'package:flutter/material.dart';

void main() {
  testWidgets('HomeScreen renders প্রমিত title', (WidgetTester tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: HomeScreen(
          isDarkMode: false,
          onToggleTheme: () {},
        ),
      ),
    );
    expect(find.text('প্রমিত'), findsWidgets);
  });
}
