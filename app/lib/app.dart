import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import 'commun/barre_systeme.dart';
import 'commun/composants.dart';
import 'commun/donnees.dart';
import 'commun/route.dart';
import 'ecrans/appel.dart';
import 'ecrans/compte_fini.dart';
import 'ecrans/coquille.dart';
import 'ecrans/entree.dart';
import 'ecrans/ouverture.dart';
import 'modele/modele.dart';
import 'modele/reglages.dart';
import 'modele/source.dart';
import 'theme/couleurs.dart';

class App extends StatelessWidget {
  const App({super.key, this.source});
  final Source? source;

  @override
  Widget build(BuildContext context) {
    final s = source;
    return s == null
        ? const _Cadre(reglages: Reglages(), accueil: EcranOuverture())
        : Donnees(
            source: s,
            child: Builder(
              builder: (x) => _Cadre(
                reglages: Donnees.of(x).reglages,
                accueil: const _Accueil(),
                direct: true,
                voile: Donnees.of(x).voilee,
                fini: Donnees.of(x).compteFini,
              ),
            ),
          );
  }
}

class _Accueil extends StatelessWidget {
  const _Accueil();

  @override
  Widget build(BuildContext context) {
    final p = Donnees.of(context).porte;
    return AnimatedSwitcher(
      duration: t3,
      child: p == Porte.ouverte ? const Coquille() : EcranEntree(key: ValueKey(p), porte: p),
    );
  }
}

class _Cadre extends StatefulWidget {
  const _Cadre({
    required this.reglages,
    required this.accueil,
    this.direct = false,
    this.voile = false,
    this.fini = false,
  });

  /// Vrai avec une source : les appels passent au-dessus des pages.
  final bool direct;

  /// Couvre les pages, sans les fermer.
  final bool voile;

  /// Une page à la place de toutes les autres, qui se ferment.
  final bool fini;
  final Reglages reglages;
  final Widget accueil;

  @override
  State<_Cadre> createState() => _CadreState();
}

class _CadreState extends State<_Cadre> {
  final _nav = GlobalKey<NavigatorState>();

  /// « Réduire la transparence » de l'iPhone, que Flutter ne dit pas ; Android n'a pas ce réglage.
  static const _clarte = OptionalMethodChannel('shhgone/clarte');
  var _opaque = false;

  void _clarteChange(bool? o) {
    if (mounted && o != null && o != _opaque) setState(() => _opaque = o);
  }

  @override
  void initState() {
    super.initState();
    BarreSysteme.cherche().ignore();
    _clarte.setMethodCallHandler((a) async => _clarteChange(a.arguments as bool?));
    _clarte.invokeMethod<bool>('opaque').then(_clarteChange).ignore();
  }

  @override
  Widget build(BuildContext context) => WidgetsApp(
    title: 'Shhgone',
    color: const Color(0xFF0F1C44),
    debugShowCheckedModeBanner: false,
    locale: const Locale('fr'),
    supportedLocales: const [Locale('fr')],
    pageRouteBuilder: <T>(reglage, page) => PageGlisse<T>(page),
    navigatorKey: _nav,
    home: widget.accueil,
    builder: (x, pages) {
      final reglages = widget.reglages;
      final nuit = switch (reglages.jour) {
        Jour.auto => MediaQuery.platformBrightnessOf(x) == Brightness.dark,
        Jour.jour => false,
        Jour.nuit => true,
      };
      final c = reglages.couleurs(nuit: nuit);
      final page = AnnotatedRegion(
        value: (nuit ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark).copyWith(
          statusBarColor: const Color(0x00000000),
          systemNavigationBarColor: const Color(0x00000000),
          systemNavigationBarContrastEnforced: false,
        ),
        child: Th(
          c: c,
          police: reglages.ecriture,
          child: ScrollConfiguration(
            behavior: const _Defilement(),
            child: DefaultTextStyle(
              style: TextStyle(
                fontFamily: reglages.ecriture,
                fontSize: 16,
                height: 1.4,
                color: c.encre,
                leadingDistribution: TextLeadingDistribution.even,
                decoration: TextDecoration.none,
              ),
              child: ColoredBox(
                color: c.fond,
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    ExcludeSemantics(
                      excluding: widget.voile,
                      child: widget.fini
                          ? const EcranCompteFini()
                          : widget.direct
                          ? Direct(nav: _nav, child: pages!)
                          : pages,
                    ),
                    if (widget.voile) const EcranOuverture(),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
      final m = MediaQuery.of(x);
      return MediaQuery(
        data: m.copyWith(highContrast: m.highContrast || _opaque),
        child: page,
      );
    },
  );
}

/// Le même défilement partout : élastique, sans barre ni lueur.
class _Defilement extends ScrollBehavior {
  const _Defilement();

  @override
  ScrollPhysics getScrollPhysics(BuildContext context) => const BouncingScrollPhysics();
  @override
  Widget buildOverscrollIndicator(BuildContext context, Widget child, ScrollableDetails details) => child;
  @override
  Widget buildScrollbar(BuildContext context, Widget child, ScrollableDetails details) => child;

  // Sur le web, la page d'essai se tire aussi à la souris.
  @override
  Set<PointerDeviceKind> get dragDevices => kIsWeb ? PointerDeviceKind.values.toSet() : super.dragDevices;
}
