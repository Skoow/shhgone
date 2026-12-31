import 'package:flutter/widgets.dart';

import 'oklch.dart';

/// Les douze thèmes. Trois sont libres, les autres viennent avec Confort.
enum Teinte {
  minuit('Minuit', 260, .15, libre: true),
  petale('Pétale', 2, .16, libre: true),
  foret('Forêt', 162, .085, libre: true),
  encre('Encre', 285, .03),
  mure('Mûre', 350, .13),
  cuivre('Cuivre', 42, .125),
  orchidee('Orchidée', 325, .19),
  ocean('Océan', 228, .115),
  lavande('Lavande', 298, .15),
  braise('Braise', 36, .15),
  dune('Dune', 68, .075),
  ardoise('Ardoise', 262, .022);

  const Teinte(this.nom, this.h, this.c, {this.libre = false});
  final String nom;
  final double h, c;
  final bool libre;
}

/// Toutes les couleurs de l'app : elles viennent de la teinte du thème et du jour ou de la nuit.
class Couleurs {
  factory Couleurs(Teinte t, {required bool nuit}) {
    final h = t.h, c = t.c;
    // De jour, quelques thèmes ont une bulle plus franche que la règle générale.
    final (moi, action) = nuit
        ? ((.46, c, h - 8), (.82, c * .85, h))
        : switch (t) {
            Teinte.encre => ((.33, .035, 285.0), (.29, .04, 285.0)),
            Teinte.cuivre => ((.57, .165, 38.0), (.48, .15, 34.0)),
            Teinte.mure => ((.49, .175, 356.0), (.43, .16, 354.0)),
            Teinte.minuit => ((.54, .185, 260.0), (.47, .18, 261.0)),
            Teinte.orchidee => ((.54, .2, 325.0), (.47, .19, 320.0)),
            _ => ((.5, c * 1.05, h - 8), (.43, c, h)),
          };
    return Couleurs._(
      teinte: t,
      nuit: nuit,
      action: oklch(action.$1, action.$2, action.$3),
      sur: nuit ? oklch(.2, c * .4, h) : const Color(0xFFFFFFFF),
      envoyee: nuit ? oklch(moi.$1 * .94, moi.$2 * .68, moi.$3) : oklch(moi.$1, moi.$2 * .8, moi.$3),
      recue: nuit ? oklch(.32, .012 + c * .17, h) : oklch(.54, .018 + c * .2, h),
      fondConversation: nuit ? oklch(.13, .003 + c * .05, h) : oklch(.935, .003 + c * .06, h),
      dessin: nuit ? oklch(.3, .003 + c * .1, h) : oklch(.86, .003 + c * .12, h),
    );
  }

  const Couleurs._({
    required this.teinte,
    required this.nuit,
    required this.action,
    required this.sur,
    required this.envoyee,
    required this.recue,
    required this.fondConversation,
    required this.dessin,
    this._fond,
  });

  final Teinte teinte;
  final bool nuit;
  final Color action, sur, envoyee, recue, fondConversation, dessin;

  final Color? _fond;

  /// Les mêmes couleurs, où les feuilles prennent le fond de la conversation, ou d'une liste.
  Couleurs get enConversation => _sur(fondConversation);
  Couleurs get enListe => _sur(fondListe);

  Couleurs _sur(Color f) => Couleurs._(
    teinte: teinte,
    nuit: nuit,
    action: action,
    sur: sur,
    envoyee: envoyee,
    recue: recue,
    fondConversation: fondConversation,
    dessin: dessin,
    fond: f,
  );

  Color _jn(int jour, int nuit_) => Color(nuit ? nuit_ : jour);

  Color get fond => _fond ?? _jn(0xFFF2F2F6, 0xFF000000);
  Color get fondListe => _jn(0xFFFFFFFF, 0xFF000000);
  Color get carte => _jn(0xFFFFFFFF, 0xFF1B1B1E);
  Color get creux => _fond == fondConversation && !nuit ? const Color(0xFFFFFFFF) : _jn(0xFFE9E9EE, 0xFF2A2A2E);
  Color get encre => _jn(0xFF111216, 0xFFF5F5F7);
  Color get gris => _jn(0xFF6A6C74, 0xFF9C9CA5);
  Color get trait => _jn(0xFFE2E2E7, 0xFF2D2D31);
  Color get danger => _jn(0xFFCF2F4B, 0xFFFF7F92);
  Color get enLigne => _jn(0xFF14804A, 0xFF62E39A);
  Color get vu => _jn(0xFF178A46, 0xFF74F0A0);
  Color get epingle => nuit ? oklch(.8, .11, 190) : oklch(.55, .1, 195);

  /// Ce qui assombrit l'écran derrière une feuille.
  Color get voile => nuit
      ? oklch(.085, teinte.c * .1, teinte.h + 8)
      : switch (teinte) {
          Teinte.minuit => oklch(.17, .04, 264),
          Teinte.encre => oklch(.16, .02, 285),
          Teinte.mure => oklch(.17, .03, 350),
          Teinte.orchidee => oklch(.17, .035, 318),
          Teinte.cuivre => oklch(.18, .025, 40),
          _ => oklch(.21, teinte.c * .55, teinte.h + 8),
        };

  /// Le fond d'un appel, du centre aux bords : clair de jour, sombre la nuit ou en vidéo.
  (Color, Color) get appelClair => (oklch(.97, teinte.c * .12, teinte.h), oklch(.91, teinte.c * .3, teinte.h));
  (Color, Color) get appelSombre =>
      (nuit ? oklch(.19, teinte.c * .4, teinte.h) : oklch(.28, teinte.c * .47, teinte.h), voile);

  /// Ce qui ressort sur une bulle envoyée.
  Color get clair => oklch(.88, teinte.c * .5, teinte.h);
  Color get verre => nuit ? const Color(0xE626262A) : carte.withValues(alpha: .82);
  Color get bouclier => const Color(0xFF1557C0);
  Color get bouclierPerdu => const Color(0xFFCF2F4B);
  Color get systeme => _jn(0xFFF2B705, 0xFFF7C62F);
  Color get surSysteme => _jn(0xFF2A1E00, 0xFF1E1600);
  Color get manque => const Color(0xFFD42C47);
}

/// Le thème pour tout ce qui est dessous : l'app, ou une seule discussion.
class Th extends InheritedWidget {
  const Th({super.key, required this.c, this.police = 'Onest', required super.child});
  final Couleurs c;
  final String police;

  static Couleurs of(BuildContext x) => x.dependOnInheritedWidgetOfExactType<Th>()!.c;

  @override
  bool updateShouldNotify(Th o) =>
      o.c.teinte != c.teinte || o.c.nuit != c.nuit || o.c._fond != c._fond || o.police != police;
}

/// Un écran de lignes à même la page, sans cartes : son fond et celui de ses feuilles.
class EnListe extends StatelessWidget {
  const EnListe(this.child, {super.key});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final th = context.dependOnInheritedWidgetOfExactType<Th>()!;
    return Th(c: th.c.enListe, police: th.police, child: child);
  }
}

/// Un style de texte : taille et graisse exactes de la police variable.
TextStyle style(double taille, double graisse, [Color? couleur, double? espace]) =>
    TextStyle(fontSize: taille, fontVariations: [FontVariation.weight(graisse)], color: couleur, letterSpacing: espace);
