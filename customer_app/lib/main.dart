import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'screens/splash_screen.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const ShuddhoccaronApp());
}

class ShuddhoccaronApp extends StatefulWidget {
  const ShuddhoccaronApp({super.key});

  @override
  State<ShuddhoccaronApp> createState() => _ShuddhoccaronAppState();
}

class _ShuddhoccaronAppState extends State<ShuddhoccaronApp> {
  bool _isDarkMode = false;

  // Bangladesh Flag Palette
  static const Color bdGreen = Color(0xFF006A4E);
  static const Color bdRed = Color(0xFFF42A41);

  @override
  Widget build(BuildContext context) {
    final lightTheme = ThemeData(
      useMaterial3: true,
      brightness: Brightness.light,
      scaffoldBackgroundColor: const Color(0xFFF7FAF8),
      cardColor: Colors.white,
      colorScheme: ColorScheme.fromSeed(
        seedColor: bdGreen,
        primary: bdGreen,
        secondary: bdRed,
        brightness: Brightness.light,
      ),
      textTheme: GoogleFonts.hindSiliguriTextTheme(),
    );

    final darkTheme = ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      scaffoldBackgroundColor: const Color(0xFF091612),
      cardColor: const Color(0xFF10241D),
      colorScheme: ColorScheme.fromSeed(
        seedColor: bdGreen,
        primary: const Color(0xFF10B981),
        secondary: bdRed,
        brightness: Brightness.dark,
      ),
      textTheme: GoogleFonts.hindSiliguriTextTheme(ThemeData.dark().textTheme),
    );

    return MaterialApp(
      title: 'প্রমিত',
      debugShowCheckedModeBanner: false,
      theme: lightTheme,
      darkTheme: darkTheme,
      themeMode: _isDarkMode ? ThemeMode.dark : ThemeMode.light,
      home: SplashScreen(
        isDarkMode: _isDarkMode,
        onToggleTheme: () => setState(() => _isDarkMode = !_isDarkMode),
      ),
    );
  }
}
