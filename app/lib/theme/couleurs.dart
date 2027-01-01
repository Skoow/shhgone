import 'dart:math';

import 'package:flutter/widgets.dart';

import 'oklch.dart';
import 'theme_cree.dart';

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

const _noir = Color(0xFF000000), _blanc = Color(0xFFFFFFFF), _sombre = Color(0xFF14162A);

/// Toutes les couleurs de l'app : elles viennent de la teinte du thème et du jour ou de la nuit.
class Couleurs {
  factory Couleurs(Teinte t, {required bool nuit}) {
    final h = t.h, c = t.c;
    // De jour, quelques thèmes ont une bulle plus franche que la règle générale.
    final (moi, action) = nuit
        ? (_moi(h, c, nuit), _action(h, c, nuit))
        : switch (t) {
            Teinte.encre => ((.33, .035, 285.0), (.29, .04, 285.0)),
            Teinte.cuivre => ((.57, .165, 38.0), (.48, .15, 34.0)),
            Teinte.mure => ((.49, .175, 356.0), (.43, .16, 354.0)),
            Teinte.minuit => ((.54, .185, 260.0), (.47, .18, 261.0)),
            Teinte.orchidee => ((.54, .2, 325.0), (.47, .19, 320.0)),
            _ => (_moi(h, c, nuit), _action(h, c, nuit)),
          };
    return Couleurs._base(h, c, moi, action, teinte: t, nuit: nuit);
  }

  /// Une [Teinte] ou un [ThemeCree].
  factory Couleurs.du(Object t, {required bool nuit}) =>
      t is ThemeCree ? Couleurs.cree(t, nuit: nuit) : Couleurs(t as Teinte, nuit: nuit);

  /// Un thème créé. Aucun choix ne rend un message ni un bouton illisible.
  factory Couleurs.cree(ThemeCree t, {required bool nuit}) {
    final page = Color(nuit ? 0xFF08090C : 0xFFECEEF3);
    (Color, Color?, Color)? rendu(Cible q) => switch (t.nuances[q]) {
      final n? => _rendu(n, page),
      null => null,
    };
    final envoyees = rendu(Cible.envoyees), recues = rendu(Cible.recues), boutons = rendu(Cible.boutons);
    final coches = t.nuances[Cible.coches]?.debut;
    final base = Couleurs._base(t.h, t.c, _moi(t.h, t.c, nuit), _action(t.h, t.c, nuit), nuit: nuit);
    // Un peu plus que les 4,5 voulus : sur la nuit, le texte du bouton n'est pas tout à fait noir.
    final action = boutons == null ? base.action : lisible(boutons.$1, page, 5.1), bulle = envoyees?.$1 ?? base.envoyee;
    return Couleurs._(
      theme: t,
      nuit: nuit,
      h: t.h,
      c: t.c,
      action: action,
      sur: boutons == null ? base.sur : _encreSur([action]),
      envoyee: bulle,
      envoyeeFin: envoyees?.$2,
      surEnvoyee: envoyees?.$3 ?? _blanc,
      recue: recues?.$1 ?? base.recue,
      recueFin: recues?.$2,
      surRecue: recues?.$3 ?? _blanc,
      fondConversation: base.fondConversation,
      dessin: base.dessin,
      vuBulle: lisible(coches ?? _cocheSur(bulle), melange(_noir, bulle, .25), coches == null ? 4.5 : 3),
      vuChoisi: coches == null ? null : lisible(coches, page, 3),
    );
  }

  factory Couleurs._base(
    double h,
    double c,
    (double, double, double) moi,
    (double, double, double) action, {
    Teinte? teinte,
    required bool nuit,
  }) => Couleurs._(
    teinte: teinte,
    nuit: nuit,
    h: h,
    c: c,
    action: oklch(action.$1, action.$2, action.$3),
    sur: nuit ? oklch(.2, c * .4, h) : _blanc,
    envoyee: nuit ? oklch(moi.$1 * .94, moi.$2 * .68, moi.$3) : oklch(moi.$1, moi.$2 * .8, moi.$3),
    recue: nuit ? oklch(.32, .012 + c * .17, h) : oklch(.54, .018 + c * .2, h),
    fondConversation: nuit ? oklch(.13, .003 + c * .05, h) : oklch(.935, .003 + c * .06, h),
    dessin: nuit ? oklch(.3, .003 + c * .1, h) : oklch(.86, .003 + c * .12, h),
  );

  const Couleurs._({
    this.teinte,
    this.theme,
    required this.nuit,
    required this.h,
    required this.c,
    required this.action,
    required this.sur,
    required this.envoyee,
    this.envoyeeFin,
    this.surEnvoyee = _blanc,
    required this.recue,
    this.recueFin,
    this.surRecue = _blanc,
    required this.fondConversation,
    required this.dessin,
    this.vuBulle = const Color(0xFF74F0A0),
    this.vuChoisi,
    this._fond,
    this._glace = false,
  });

  static (double, double, double) _moi(double h, double c, bool nuit) => nuit ? (.46, c, h - 8) : (.5, c * 1.05, h - 8);
  static (double, double, double) _action(double h, double c, bool nuit) => nuit ? (.82, c * .85, h) : (.43, c, h);

  /// Clair ou foncé : ce qui se lit le mieux sur toutes ces couleurs.
  static Color _encreSur(List<Color> l) {
    double note(Color t) => l.map((x) => contraste(x, t)).reduce(min);
    return note(_blanc) >= 4.5 || note(_blanc) > note(_sombre) ? _blanc : _sombre;
  }

  /// Les deux bouts d'une nuance et son texte ; s'il manque un peu de contraste, la couleur bouge juste assez.
  static (Color, Color?, Color) _rendu(Nuance n, Color page) {
    var a = melange(n.debut, page, n.force), b = melange(n.fin ?? n.debut, page, n.force);
    List<Color> tout() => [for (var i = 0; i < 5; i++) melange(b, a, i / 4)];
    final texte = _encreSur(tout()), pas = texte == _blanc ? -.02 : .02;
    for (var i = 0; i < 40 && tout().any((x) => contraste(x, texte) < 4.5); i++) {
      (a, b) = (eclaire(a, pas), eclaire(b, pas));
    }
    return (a, n.fin == null ? null : b, texte);
  }

  /// « Vu » est vert, ou jaune quand la bulle l'est déjà.
  static Color _cocheSur(Color bulle) {
    final (_, c, h) = versOklch(bulle);
    return Color(c > .04 && (h - 155).abs() < 35 ? 0xFFFFD66B : 0xFF74F0A0);
  }

  final Teinte? teinte;
  final ThemeCree? theme;
  final bool nuit;
  final double h, c;
  final Color action, sur, envoyee, surEnvoyee, recue, surRecue, fondConversation, dessin;
  final Color? envoyeeFin, recueFin;

  /// « Vu » sur une bulle, et ailleurs s'il a été choisi.
  final Color vuBulle;
  final Color? vuChoisi;

  final Color? _fond;
  final bool _glace;

  /// Les mêmes couleurs, où les feuilles prennent le fond de la conversation, ou d'une liste.
  Couleurs get enConversation => _sur(fondConversation);
  Couleurs get enListe => _sur(fondListe);

  /// Dans une feuille de glace, ce qui est posé dessus laisse passer un peu de lumière.
  Couleurs get surGlace => _sur(_fond, glace: true);

  Couleurs _sur(Color? f, {bool glace = false}) => Couleurs._(
    teinte: teinte,
    theme: theme,
    nuit: nuit,
    h: h,
    c: c,
    action: action,
    sur: sur,
    envoyee: envoyee,
    envoyeeFin: envoyeeFin,
    surEnvoyee: surEnvoyee,
    recue: recue,
    recueFin: recueFin,
    surRecue: surRecue,
    fondConversation: fondConversation,
    dessin: dessin,
    vuBulle: vuBulle,
    vuChoisi: vuChoisi,
    fond: f,
    glace: glace,
  );

  bool pareil(Couleurs o) =>
      teinte == o.teinte && identical(theme, o.theme) && nuit == o.nuit && _fond == o._fond && _glace == o._glace;

  Color _jn(int jour, int nuit_) => Color(nuit ? nuit_ : jour);

  Color get fond => _fond ?? _jn(0xFFF2F2F6, 0xFF000000);
  Color get fondListe => _jn(0xFFFFFFFF, 0xFF000000);
  Color get carte => _glace ? _jn(0xB8FFFFFF, 0x14FFFFFF) : _jn(0xFFFFFFFF, 0xFF1B1B1E);
  Color get creux => _glace
      ? _jn(0x120F1A30, 0x1AFFFFFF)
      : _fond == fondConversation && !nuit
      ? const Color(0xFFFFFFFF)
      : _jn(0xFFE9E9EE, 0xFF2A2A2E);

  /// Un bouton discret : plus clair que la feuille de glace qui le porte.
  Color get doux => _glace ? carte : creux;
  Color get encre => _jn(0xFF111216, 0xFFF5F5F7);
  Color get gris => _jn(0xFF6A6C74, 0xFF9C9CA5);
  Color get trait => _jn(0xFFE2E2E7, 0xFF2D2D31);
  Color get danger => _jn(0xFFCF2F4B, 0xFFFF7F92);
  Color get enLigne => _jn(0xFF14804A, 0xFF62E39A);
  Color get vu => vuChoisi ?? _jn(0xFF178A46, 0xFF74F0A0);
  Color get epingle => nuit ? oklch(.8, .11, 190) : oklch(.55, .1, 195);

  /// Ce qui assombrit l'écran derrière une feuille.
  Color get voile => nuit
      ? oklch(.085, c * .1, h + 8)
      : switch (teinte) {
          Teinte.minuit => oklch(.17, .04, 264),
          Teinte.encre => oklch(.16, .02, 285),
          Teinte.mure => oklch(.17, .03, 350),
          Teinte.orchidee => oklch(.17, .035, 318),
          Teinte.cuivre => oklch(.18, .025, 40),
          _ => oklch(.21, c * .55, h + 8),
        };

  /// Les deux lueurs du fond d'une page.
  List<({Color ton, double x, double y, double large, double haut})> get lueurs {
    final (l, k, t) = versOklch(action);
    return [
      (ton: oklch(l, k, t + 48).withValues(alpha: nuit ? .17 : .09), x: 1.04, y: .06, large: .8, haut: .36),
      (ton: action.withValues(alpha: nuit ? .26 : .13), x: .04, y: -.04, large: .95, haut: .4),
    ];
  }

  /// Le fond d'un appel : la couleur de la personne, sa teinte [h], en quatre lueurs.
  static (Color, List<({Color ton, double x, double y, double large, double haut})>) appel(
    double h, {
    required bool nuit,
  }) => nuit
      ? (
          oklch(.11, .03, h),
          [
            (ton: oklch(.34, .11, h + 30).withValues(alpha: .5), x: .94, y: .22, large: .7, haut: .3),
            (ton: oklch(.36, .11, h - 34).withValues(alpha: .6), x: .12, y: .08, large: .7, haut: .3),
            (ton: oklch(.38, .14, h).withValues(alpha: .7), x: .08, y: .96, large: .75, haut: .38),
            (ton: oklch(.42, .13, h + 42).withValues(alpha: .6), x: .88, y: .88, large: .7, haut: .34),
          ],
        )
      : (
          oklch(.95, .025, h),
          [
            (ton: oklch(.82, .1, h + 30).withValues(alpha: .45), x: .94, y: .22, large: .7, haut: .3),
            (ton: oklch(.84, .1, h - 34).withValues(alpha: .6), x: .12, y: .08, large: .7, haut: .3),
            (ton: oklch(.74, .14, h).withValues(alpha: .6), x: .08, y: .96, large: .75, haut: .38),
            (ton: oklch(.78, .13, h + 42).withValues(alpha: .55), x: .88, y: .88, large: .7, haut: .34),
          ],
        );

  /// Derrière une caméra éteinte ou un film.
  (Color, Color) get appelSombre => (nuit ? oklch(.19, c * .4, h) : oklch(.28, c * .47, h), voile);

  /// Ce qui ressort sur une bulle envoyée.
  Color get clair => theme?.nuances[Cible.envoyees] != null ? surEnvoyee : oklch(.88, c * .5, h);

  /// Ce qui se détache sur de la glace, sans en être.
  Color get creuxGlace => encre.withValues(alpha: nuit ? .11 : .07);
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

  static String policeDe(BuildContext x) => x.dependOnInheritedWidgetOfExactType<Th>()!.police;

  /// Une seule lecture, sans suivre les changements.
  static Couleurs lis(BuildContext x) => x.getInheritedWidgetOfExactType<Th>()!.c;

  @override
  bool updateShouldNotify(Th o) => !c.pareil(o.c) || o.police != police;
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

/// La couleur du texte ici : sur une bulle, elle dépend de celle de la bulle.
Color encreDe(BuildContext context) => DefaultTextStyle.of(context).style.color!;
