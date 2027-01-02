import 'dart:async';
import 'dart:math';

import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/route.dart';
import '../commun/systeme.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'voix.dart';

void appelle(BuildContext context, String discussion, {bool video = false}) {
  final s = Donnees.lis(context);
  if (s.appel != null) return dit(context, 'Un appel est déjà en cours', icone: 'phone');
  s.appelle(discussion, video: video);
}

const _enreg = Color(0xFFCF2B43);
const _blanc = Color(0xFFFFFFFF), _vert = Color(0xFF1F9D57), _rouge = Color(0xFFD42C47);

/// Au-dessus de toutes les pages : ouvre l'écran d'un appel qui commence, montre sa barre quand il est réduit, et vide
/// la pile des pages quand l'app se ferme à clé.
class Direct extends StatefulWidget {
  const Direct({super.key, required this.nav, required this.child});
  final GlobalKey<NavigatorState> nav;
  final Widget child;

  @override
  State<Direct> createState() => _DirectState();
}

class _DirectState extends State<Direct> {
  Route<void>? _page;
  var _enCours = false, _ouverte = true;
  EtatDirect? _etat;
  Source? _s;

  void _dit(Suite x) {
    final (texte, icone) = switch (x) {
      Suite.attente => ('En cours…', 'clock'),
      Suite.faite => ('Fait', 'check'),
      Suite.tardive => ('Fait, avec du retard', 'check'),
      Suite.ratee => ('Non fait, à refaire', 'x-circle'),
      Suite.gardee => ('Gardé, part au retour du réseau', 'clock'),
      Suite.refusee => ('Fait sans réseau, puis refusé', 'x-circle'),
      Suite.enAppel => ("Impossible pendant l'appel", 'phone'),
    };
    dit(widget.nav.currentContext!, texte, icone: icone, reste: x == Suite.attente);
  }

  @override
  void dispose() {
    _s?.suite = null;
    super.dispose();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final s = _s = Donnees.of(context)..suite = _dit;
    final oui = s.appel != null, ouverte = s.porte == Porte.ouverte;
    if (_ouverte && !ouverte) _apres(_vide);
    if (oui && !_enCours) _apres(_montre);
    if (!oui && _enCours) _apres(_ferme);
    _enCours = oui;
    _ouverte = ouverte;
    final etat = s.appel?.etat;
    if (_etat == EtatDirect.sonne && etat == EtatDirect.enCours) HapticFeedback.mediumImpact();
    _etat = etat;
  }

  void _apres(VoidCallback f) => WidgetsBinding.instance.addPostFrameCallback((_) {
    if (mounted) f();
  });

  void _montre() {
    final p = PageGlisse<void>((_) => const EcranAppel());
    setState(() => _page = p);
    widget.nav.currentState!.push(p);
    p.popped.then((_) {
      if (mounted && _page == p) setState(() => _page = null);
    });
  }

  void _ferme() {
    final p = _page;
    if (p == null || !p.isActive) return;
    widget.nav.currentState!
      ..popUntil((r) => r == p)
      ..pop();
  }

  /// Sans animation : rien ne reste à l'écran une fois l'app fermée à clé.
  void _vide() {
    final nav = widget.nav.currentState!;
    while (nav.canPop()) {
      late Route<dynamic> haut;
      nav.popUntil((r) {
        haut = r;
        return true;
      });
      nav.removeRoute(haut);
    }
  }

  @override
  Widget build(BuildContext context) {
    final a = Donnees.of(context).appel, barre = a != null && _page == null && a.etat != EtatDirect.entrant;
    // La barre est peinte après les pages : avant, elles la cacheraient aux lecteurs d'écran.
    return Column(
      verticalDirection: VerticalDirection.up,
      children: [
        Expanded(
          child: MediaQuery.removePadding(context: context, removeTop: barre, child: widget.child),
        ),
        AnimatedSize(
          duration: t3,
          curve: vite,
          alignment: Alignment.bottomCenter,
          child: barre ? _Barre(a, onTap: _montre) : const SizedBox(width: double.infinity),
        ),
      ],
    );
  }
}

class _Barre extends StatelessWidget {
  const _Barre(this.a, {required this.onTap});
  final AppelDirect a;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), nom = _nom(context, a);
    Widget rond(String icone, String dit, VoidCallback f, {Color? fond, bool allume = false}) => Rond(
      icone,
      nom: dit,
      taille: 46,
      verre: false,
      fond: fond ?? (allume ? _blanc : const Color(0x26FFFFFF)),
      couleur: allume ? const Color(0xFF0E7A49) : _blanc,
      onTap: f,
    );
    return AnnotatedRegion(
      value: SystemUiOverlayStyle.light,
      child: Container(
        padding: EdgeInsets.fromLTRB(14, MediaQuery.paddingOf(context).top, 14, 0),
        decoration: const BoxDecoration(gradient: LinearGradient(colors: [Color(0xFF118A53), Color(0xFF0B6A41)])),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 60),
          child: Row(
            spacing: 10,
            children: [
              Expanded(
                child: Touche(
                  nom: "Revenir à l'appel, $nom",
                  onTap: onTap,
                  child: Row(
                    children: [
                      SizedBox.square(
                        dimension: 47,
                        child: Stack(
                          clipBehavior: Clip.none,
                          children: [
                            Avatar(a.gens.first, taille: 47, rond: true, bouclier: false),
                            Positioned(
                              right: -5,
                              bottom: -3,
                              child: Container(
                                width: 26,
                                height: 26,
                                alignment: Alignment.center,
                                decoration: const BoxDecoration(color: _blanc, shape: BoxShape.circle),
                                child: const Ic('phone!', taille: 17, couleur: Color(0xFF0E7A49)),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 13),
                      Expanded(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              nom,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: style(19, 650, _blanc).copyWith(height: 1.25),
                            ),
                            _Chrono(a, style(15, 550, _blanc).copyWith(height: 1.25)),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              rond(
                'speaker-high!',
                a.hautParleur ? 'Couper le haut-parleur' : 'Haut-parleur',
                () => s.hautParleur(!a.hautParleur),
                allume: a.hautParleur,
              ),
              rond('phone-x!', 'Raccrocher', s.raccroche, fond: const Color(0xFFD8324E)),
            ],
          ),
        ),
      ),
    );
  }
}

String _nom(BuildContext context, AppelDirect a) {
  final s = Donnees.of(context), d = s.discussion(a.avec);
  if (d?.groupe ?? false) return d!.nom;
  return a.gens.length > 1 ? 'Appel à ${a.gens.length + 1}' : a.gens.first.nom;
}

/// Où en est l'appel : ce qui sonne, puis le temps passé.
class _Chrono extends StatefulWidget {
  const _Chrono(this.a, this.style);
  final AppelDirect a;
  final TextStyle style;

  @override
  State<_Chrono> createState() => _ChronoState();
}

class _ChronoState extends State<_Chrono> {
  late final Timer _tic = Timer.periodic(const Duration(seconds: 1), (_) => setState(() {}));

  @override
  void initState() {
    super.initState();
    _tic;
  }

  @override
  void dispose() {
    _tic.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final a = widget.a, d = Donnees.of(context).maintenant.difference(a.debut ?? DateTime(0));
    String deux(int n) => '$n'.padLeft(2, '0');
    if (a.repondeur case final depuis?) {
      final d = Donnees.of(context).maintenant.difference(depuis);
      return Row(
        mainAxisSize: MainAxisSize.min,
        spacing: 9,
        children: [
          const DecoratedBox(
            decoration: BoxDecoration(color: _rouge, shape: BoxShape.circle),
            child: SizedBox.square(dimension: 11),
          ),
          Flexible(
            child: Text(
              'Répondeur ${d.inMinutes}:${deux(d.inSeconds % 60)}',
              style: widget.style.copyWith(fontFeatures: const [FontFeature.tabularFigures()]),
            ),
          ),
        ],
      );
    }
    return Text(switch (a.etat) {
      EtatDirect.entrant => a.video ? 'Appel vidéo' : 'Appel vocal',
      EtatDirect.sonne => a.attendus.every(a.injoignables.contains) ? 'Ne sonne pas' : 'Sonne…',
      EtatDirect.sansReponse => 'Pas de réponse',
      EtatDirect.enCours =>
        '${d.inHours > 0 ? '${d.inHours}:' : ''}${deux(d.inMinutes % 60)}:${deux(d.inSeconds % 60)}',
    }, style: widget.style.copyWith(fontFeatures: const [FontFeature.tabularFigures()]));
  }
}

/// Sur l'écran de chacun tant que l'appel s'enregistre.
class _Temoin extends StatelessWidget {
  const _Temoin(this.texte);
  final String texte;

  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: true,
    child: Container(
      constraints: const BoxConstraints(minHeight: 28),
      margin: const EdgeInsets.symmetric(horizontal: 8),
      padding: const EdgeInsets.fromLTRB(11, 4, 13, 4),
      decoration: BoxDecoration(color: _enreg, borderRadius: BorderRadius.circular(14)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        spacing: 7,
        children: [
          const DecoratedBox(
            decoration: BoxDecoration(color: _blanc, shape: BoxShape.circle),
            child: SizedBox.square(dimension: 9),
          ),
          Flexible(
            child: Text(
              texte,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: style(13.5, 560, _blanc).copyWith(height: 1.3),
            ),
          ),
        ],
      ),
    ),
  );
}

class _Barre45 extends CustomPainter {
  _Barre45(this.couleur);
  final Color couleur;

  @override
  void paint(Canvas z, Size t) => z.drawLine(
    Offset(t.width * .3, t.height * .7),
    Offset(t.width * .7, t.height * .3),
    Paint()
      ..color = couleur
      ..strokeWidth = 2
      ..strokeCap = StrokeCap.round,
  );

  @override
  bool shouldRepaint(_Barre45 o) => o.couleur != couleur;
}

class EcranAppel extends StatefulWidget {
  const EcranAppel({super.key});
  @override
  State<EcranAppel> createState() => _EcranAppelState();
}

class _EcranAppelState extends State<EcranAppel> {
  // Gardé le temps que la page parte, une fois l'appel fini.
  late AppelDirect _a;
  AppelDirect? _vu;
  var _plie = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final a = Donnees.of(context).appel, avant = _vu;
    if (a != null) _a = a;
    _vu = a;
    if (avant != null) _annonce(avant, a);
  }

  /// Ce que l'enregistrement est devenu.
  void _annonce(AppelDirect avant, AppelDirect? a) {
    if (avant.enregistre == a?.enregistre) return;
    final s = Donnees.lis(context);
    final mot = switch (a?.enregistre) {
      null when avant.enregistre == Enregistre.parMoi => ('record', 'Enregistrement rangé dans Appels'),
      Enregistre.non when avant.enregistre == Enregistre.parMoi => ('record', 'Enregistrement rangé dans Appels'),
      Enregistre.parMoi => ('check', a!.gens.length > 1 ? 'Tout le monde a accepté' : '${a.gens.first.nom} a accepté'),
      Enregistre.refuse when a!.qui == s.moi.id => ('prohibit', "Refusé. Rien n'est gardé, d'aucun côté"),
      Enregistre.refuse => ('prohibit', "${s.personne(a!.qui!)?.nom ?? ''} a refusé. Rien n'est gardé"),
      _ => null,
    };
    if (mot == null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) dit(context, mot.$2, icone: mot.$1);
    });
  }

  void _enregistre() {
    final s = Donnees.lis(context);
    if (_a.etat != EtatDirect.enCours) return dit(context, "Disponible une fois l'appel commencé", icone: 'record');
    switch (_a.enregistre) {
      case Enregistre.refuse:
        dit(context, 'Refusé : aucun enregistrement pendant cet appel', icone: 'prohibit');
      case Enregistre.parAutre || Enregistre.demande:
        break;
      case Enregistre.non || Enregistre.attend || Enregistre.parMoi:
        s.enregistreAppel(_a.enregistre == Enregistre.non);
    }
  }

  void _ajoute() {
    final s = Donnees.lis(context),
        l = [
          for (final p in s.visibles)
            if (!_a.gens.any((g) => g.id == p.id)) p,
        ];
    feuille<void>(
      context,
      titre: "Ajouter à l'appel",
      contenu: (f) {
        final c = Th.of(f);
        return l.isEmpty
            ? Text('Tous les contacts sont déjà membres', style: style(16, 400, c.gris))
            : Column(
                children: [
                  for (final p in l)
                    Touche(
                      onTap: () {
                        Navigator.of(f).pop();
                        s.ajouteAppel(p.id);
                      },
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
                        child: Row(
                          spacing: 14,
                          children: [
                            Avatar(p, bouclier: false),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(p.nom, style: style(17, 600, c.encre)),
                                  Text('@${p.compte}', style: style(15.5, 400, c.gris)),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                ],
              );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), a = _a;
    final entrant = a.etat == EtatDirect.entrant, fini = a.etat == EtatDirect.sansReponse;
    final sombre = c.nuit || a.camera, encre = sombre ? _blanc : c.encre;
    final d = s.discussion(a.avec), salle = !entrant && (a.gens.length > 1 || (d?.groupe ?? false));

    final temoin = switch (a.enregistre) {
      Enregistre.parMoi => 'Appel enregistré',
      Enregistre.parAutre => "${s.personne(a.qui!)?.nom ?? ''} enregistre l'appel",
      _ => null,
    };

    final calme = switch (a.enregistre) {
      Enregistre.attend => ('record', 'Demande envoyée'),
      _ => ('lock-simple!', 'Chiffré de bout en bout'),
    };

    final haut = Column(
      children: [
        if (!entrant)
          SizedBox(
            height: 44,
            child: Row(
              children: [
                if (fini)
                  const SizedBox(width: 44)
                else
                  Rond(
                    'arrows-in-simple',
                    nom: "Réduire l'appel",
                    verre: !a.camera,
                    glace: Glace.vitre,
                    lisse: true,
                    fond: const Color(0x24FFFFFF),
                    couleur: encre,
                    onTap: () => Navigator.of(context).pop(),
                  ),
                Expanded(
                  child: Center(
                    child: temoin != null
                        ? _Temoin(temoin)
                        : Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 6),
                            child: Verre(
                              rayon: 14,
                              glace: Glace.vitre,
                              lisse: true,
                              child: Padding(
                                padding: const EdgeInsets.fromLTRB(8, 5, 10, 5),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  spacing: 5,
                                  children: [
                                    Ic(calme.$1, taille: 13, couleur: sombre ? const Color(0xD9FFFFFF) : c.gris),
                                    Flexible(
                                      child: FittedBox(
                                        fit: BoxFit.scaleDown,
                                        child: Text(
                                          calme.$2,
                                          style: style(
                                            13.5,
                                            560,
                                            sombre ? const Color(0xD9FFFFFF) : c.gris,
                                          ).copyWith(height: 1.3),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                  ),
                ),
                if (!fini && s.sait(Fonction.enregistrement) && a.enregistre != Enregistre.parAutre)
                  Opacity(
                    opacity: a.enregistre == Enregistre.refuse ? .4 : 1,
                    child: CustomPaint(
                      foregroundPainter: a.enregistre == Enregistre.refuse ? _Barre45(encre) : null,
                      child: Rond(
                        'record',
                        nom: switch (a.enregistre) {
                          Enregistre.attend => 'Annuler la demande',
                          Enregistre.parMoi => "Arrêter l'enregistrement",
                          Enregistre.refuse => 'Enregistrement refusé pour cet appel',
                          _ => "Enregistrer l'appel",
                        },
                        verre: !a.camera && a.enregistre != Enregistre.parMoi,
                        glace: Glace.vitre,
                        lisse: true,
                        fond: a.enregistre == Enregistre.parMoi ? _rouge : const Color(0x24FFFFFF),
                        couleur: switch (a.enregistre) {
                          Enregistre.parMoi => _blanc,
                          Enregistre.attend => c.danger,
                          _ => encre,
                        },
                        onTap: _enregistre,
                      ),
                    ),
                  )
                else
                  const SizedBox(width: 44),
              ],
            ),
          ),
        const SizedBox(height: 12),
        Semantics(
          header: true,
          child: Text(
            _nom(context, a),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: style(33, 600, encre, -.73).copyWith(height: 1.15),
          ),
        ),
        const SizedBox(height: 4),
        Semantics(
          liveRegion: a.etat != EtatDirect.enCours,
          child: _Chrono(a, style(21, 560, sombre ? const Color(0xE6FFFFFF) : c.gris).copyWith(height: 1.4)),
        ),
        if (a.enregistre == Enregistre.parAutre)
          Padding(
            padding: const EdgeInsets.only(top: 14),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              spacing: 8,
              children: [
                Touche(
                  onTap: s.refuseEnregistrement,
                  child: Verre(
                    rayon: 22,
                    glace: Glace.vitre,
                    lisse: true,
                    child: Container(
                      constraints: const BoxConstraints(minHeight: 44),
                      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 6),
                      child: Center(
                        widthFactor: 1,
                        heightFactor: 1,
                        child: Text('Arrêter', style: style(15.5, 620, encre)),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
      ],
    );

    // Sous une feuille, elle attend qu'on la voie.
    final demande = _vu?.enregistre == Enregistre.demande && ModalRoute.isCurrentOf(context) != false;
    final (ton, lueurs) = Couleurs.appel(teinteDe(a.gens.first), nuit: c.nuit);
    // L'appel fini, la page s'en va : ses boutons ne commandent plus rien.
    return IgnorePointer(
      ignoring: _vu == null,
      child: AnnotatedRegion(
        value: sombre ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
        child: CustomPaint(
          painter: a.camera
              ? _Fond(c.appelSombre, .8)
              : Lueurs(MediaQuery.highContrastOf(context) ? const [] : lueurs, fond: ton),
          child: Stack(
            children: [
              Padding(
                padding: EdgeInsets.fromLTRB(14, max(16, MediaQuery.paddingOf(context).top + 4), 14, 0),
                child: Column(
                  children: [
                    haut,
                    Expanded(
                      child: Stack(
                        children: [
                          Positioned.fill(
                            child: salle
                                ? Padding(
                                    padding: EdgeInsets.only(top: demande ? _DemandeEnreg.haut : 0),
                                    child: _Salle(a, encre: encre, gris: sombre ? const Color(0xB3FFFFFF) : c.gris),
                                  )
                                : LayoutBuilder(
                                    builder: (_, b) {
                                      final h = b.maxHeight;
                                      var t = min(186.0, min(MediaQuery.sizeOf(context).height * .25, h * .9)), y = 0.0;
                                      // La photo ne descend ou ne rétrécit que si la demande la toucherait.
                                      if (demande && (h - t) / 2 < _DemandeEnreg.haut) {
                                        y = _DemandeEnreg.haut;
                                        t = min(t, (h - y) * .96);
                                      }
                                      return Padding(
                                        padding: EdgeInsets.only(top: y),
                                        child: Center(
                                          child: Nappes(
                                            taille: t,
                                            sonne: a.etat != EtatDirect.enCours,
                                            arret: fini,
                                            force: () => s.voix(a.gens.first.id),
                                            child: d?.groupe ?? false
                                                ? AvatarGroupe(a.gens, taille: t, rond: true)
                                                : Avatar(a.gens.first, taille: t, rond: true),
                                          ),
                                        ),
                                      );
                                    },
                                  ),
                          ),
                          if (demande)
                            Positioned(top: 14, left: 0, right: 0, child: _DemandeEnreg(s.personne(a.qui!)?.nom ?? '')),
                        ],
                      ),
                    ),
                    _Panneau(
                      sombre: a.camera,
                      plie: _plie && a.etat != EtatDirect.entrant && !fini,
                      onPlie: entrant || fini ? null : () => setState(() => _plie = !_plie),
                      fin: entrant || fini ? null : s.raccroche,
                      enfants: [
                        if (entrant) ...[
                          _Commande('phone!', 'Accepter', s.decroche, fond: _vert, taille: 74),
                          _Commande('phone-x!', 'Refuser', s.raccroche, fond: _rouge, taille: 74),
                        ] else if (a.repondeur != null) ...[
                          _Commande(
                            'paper-plane-right!',
                            'Envoyer',
                            () => s.finitRepondeur(envoie: true),
                            fond: _vert,
                            taille: 74,
                          ),
                          _Commande(
                            'trash',
                            'Annuler',
                            () => s.finitRepondeur(envoie: false),
                            sombre: a.camera,
                            taille: 74,
                          ),
                        ] else if (fini) ...[
                          _Commande(
                            'phone!',
                            'Rappeler',
                            () {
                              s.raccroche();
                              s.appelle(a.avec, video: a.video);
                            },
                            fond: _vert,
                            taille: 66,
                          ),
                          if (s.sait(Fonction.repondeur))
                            _Commande(
                              'voicemail',
                              'Répondeur',
                              s.parleAuRepondeur,
                              fond: const Color(0xFF1F6FD6),
                              taille: 66,
                            ),
                          _Commande('x', 'Fermer', s.raccroche, fond: _rouge, taille: 66),
                        ] else ...[
                          _Commande(
                            'speaker-high!',
                            'Son',
                            () => s.hautParleur(!a.hautParleur),
                            allume: a.hautParleur,
                            sombre: a.camera,
                          ),
                          _Commande(
                            'microphone!',
                            'Micro',
                            () => s.coupeMicro(!a.coupe),
                            allume: a.coupe,
                            dit: a.coupe ? 'Rouvrir le micro' : 'Couper le micro',
                            sombre: a.camera,
                          ),
                          _Commande(
                            'video-camera!',
                            'Caméra',
                            () => s.camera(!a.camera),
                            allume: a.camera,
                            sombre: a.camera,
                          ),
                          if (s.sait(Fonction.voix))
                            _Commande(
                              'user-sound',
                              a.voix?.nom ?? 'Voix',
                              () => maVoix(context, pourAppel: true),
                              allume: a.voix != null,
                              dit: a.voix == null ? 'Ma voix' : 'Ma voix : ${a.voix!.nom}',
                              sombre: a.camera,
                            ),
                          _Commande('plus', 'Ajouter', _ajoute, sombre: a.camera),
                        ],
                      ],
                    ),
                    SizedBox(height: max(18, MediaQuery.paddingOf(context).bottom - 4)),
                  ],
                ),
              ),
              if (a.camera)
                Positioned(
                  right: 16,
                  top: max(16, MediaQuery.paddingOf(context).top + 4) + 94,
                  child: Container(
                    width: 98,
                    height: 138,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(color: const Color(0xFF26324A), borderRadius: BorderRadius.circular(26)),
                    child: Avatar(s.moi, taille: 58, rond: true, bouclier: false),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Entre le temps de l'appel et la photo ; la quitter n'accepte ni ne refuse.
class _DemandeEnreg extends StatefulWidget {
  const _DemandeEnreg(this.nom);
  final String nom;

  /// Sa place, marge comprise.
  static const haut = 88.0;

  @override
  State<_DemandeEnreg> createState() => _DemandeEnregState();
}

class _DemandeEnregState extends State<_DemandeEnreg> {
  @override
  void initState() {
    super.initState();
    sonneDemande();
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.lis(context), c = Th.of(context), calme = MediaQuery.disableAnimationsOf(context);
    return TweenAnimationBuilder(
      tween: Tween(begin: 0.0, end: 1.0),
      duration: t3,
      curve: vite,
      builder: (_, k, bandeau) => Opacity(
        opacity: k,
        child: Transform.translate(
          offset: Offset(0, calme ? 0 : -10 * (1 - k)),
          child: Transform.scale(scale: calme ? 1 : .94 + .06 * k, child: bandeau),
        ),
      ),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 330),
          child: Semantics(
            explicitChildNodes: true,
            liveRegion: true,
            child: Verre(
              rayon: 31,
              glace: Glace.vitre,
              child: Container(
                height: 62,
                padding: const EdgeInsets.only(left: 10, right: 9),
                child: Row(
                  spacing: 8,
                  children: [
                    Container(
                      width: 42,
                      height: 42,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(color: c.danger.withValues(alpha: .14), shape: BoxShape.circle),
                      child: Ic('record', taille: 23, couleur: c.danger),
                    ),
                    Expanded(
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        alignment: Alignment.centerLeft,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('Enregistrer\u202F?', style: style(16, 640, c.encre).copyWith(height: 1.25)),
                            Text('${widget.nom} le demande', style: style(14, 400, c.gris).copyWith(height: 1.25)),
                          ],
                        ),
                      ),
                    ),
                    Rond(
                      'x',
                      nom: 'Refuser',
                      verre: false,
                      fond: c.encre.withValues(alpha: .09),
                      couleur: c.encre,
                      onTap: s.refuseEnregistrement,
                    ),
                    Rond(
                      'check',
                      nom: 'Accepter',
                      verre: false,
                      fond: c.action,
                      couleur: c.sur,
                      onTap: s.accepteEnregistrement,
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Une lueur au centre, plus sombre vers les bords.
class _Fond extends CustomPainter {
  _Fond(this.tons, this.fin);
  final (Color, Color) tons;
  final double fin;

  @override
  void paint(Canvas z, Size t) {
    final k = t.width * 1.1 / (t.height * .6), r = t.height * .6;
    z
      ..save()
      ..clipRect(Offset.zero & t)
      ..translate(t.width / 2, t.height * .44)
      ..scale(k, 1)
      ..drawPaint(
        Paint()
          ..shader = RadialGradient(
            colors: [tons.$1, tons.$2],
            stops: [0, fin],
          ).createShader(Rect.fromCircle(center: Offset.zero, radius: r)),
      )
      ..restore();
  }

  @override
  bool shouldRepaint(_Fond o) => o.tons != tons;
}

/// Ceux qui sont dans l'appel, une case chacun ; celle qui parle s'entoure de sa voix.
class _Salle extends StatelessWidget {
  const _Salle(this.a, {required this.encre, required this.gris});
  final AppelDirect a;
  final Color encre, gris;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.lis(context), n = a.gens.length > 4 ? 3 : 2, t = n == 3 ? 78.0 : 92.0;
    final cases = [
      for (final p in a.gens)
        SizedBox(
          width: 340 / n,
          height: n == 3 ? 170 : 200,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              AnimatedOpacity(
                duration: t3,
                opacity: a.attendus.contains(p.id) ? .45 : 1,
                child: Nappes(
                  taille: t,
                  arret: a.attendus.contains(p.id),
                  force: () => s.voix(p.id),
                  child: Avatar(p, taille: t, rond: true, bouclier: false),
                ),
              ),
              const SizedBox(height: 12),
              Text(p.nom, maxLines: 1, overflow: TextOverflow.ellipsis, style: style(16, 600, encre)),
              if (a.attendus.contains(p.id))
                Text(
                  a.injoignables.contains(p.id) ? 'Ne sonne pas' : 'Sonne…',
                  maxLines: 1,
                  style: style(14, 400, gris, .11),
                ),
            ],
          ),
        ),
    ];
    return Center(
      child: FittedBox(
        fit: BoxFit.scaleDown,
        child: SizedBox(
          width: 364,
          child: Wrap(alignment: WrapAlignment.center, spacing: 4, children: cases),
        ),
      ),
    );
  }
}

/// Les commandes de l'appel. La poignée les replie, raccrocher compris : on ne raccroche pas sans le vouloir.
class _Panneau extends StatelessWidget {
  const _Panneau({required this.enfants, required this.sombre, this.plie = false, this.onPlie, this.fin});
  final List<Widget> enfants;
  final bool sombre, plie;
  final VoidCallback? onPlie, fin;

  @override
  Widget build(BuildContext context) {
    final gris = sombre ? const Color(0x99FFFFFF) : Th.of(context).gris;
    Widget pose(Widget e) => sombre ? e : Verre(rayon: 36, glace: Glace.vitre, child: e);
    return AnimatedSize(
      duration: t3,
      curve: vite,
      alignment: Alignment.bottomCenter,
      child: pose(
        Container(
          width: plie ? 98 : double.infinity,
          constraints: const BoxConstraints(maxWidth: 440),
          padding: EdgeInsets.fromLTRB(12, onPlie == null ? 20 : 0, 12, plie ? 0 : 16),
          decoration: BoxDecoration(
            color: sombre ? const Color(0x1FFFFFFF) : null,
            borderRadius: BorderRadius.circular(36),
            border: sombre ? Border.all(color: const Color(0x24FFFFFF)) : null,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (onPlie != null)
                Touche(
                  nom: plie ? 'Montrer les boutons' : 'Réduire les boutons',
                  onTap: onPlie,
                  child: SizedBox(
                    height: plie ? 44 : 42,
                    child: Align(
                      alignment: Alignment(0, plie ? 0 : -.25),
                      child: Container(
                        width: plie ? 46 : 38,
                        height: 4,
                        decoration: BoxDecoration(color: gris, borderRadius: BorderRadius.circular(2)),
                      ),
                    ),
                  ),
                ),
              if (!plie) ...[
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [for (final e in enfants) Expanded(child: e)],
                ),
                if (fin != null)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(4, 14, 4, 0),
                    child: Touche(
                      nom: 'Raccrocher',
                      onTap: fin,
                      child: Container(
                        constraints: const BoxConstraints(minHeight: 58),
                        decoration: BoxDecoration(color: _rouge, borderRadius: BorderRadius.circular(29)),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          spacing: 10,
                          children: [
                            const Ic('phone-x!', taille: 27, couleur: _blanc),
                            Text('Raccrocher', style: style(17, 600, _blanc)),
                          ],
                        ),
                      ),
                    ),
                  ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _Commande extends StatelessWidget {
  const _Commande(
    this.icone,
    this.nom,
    this.onTap, {
    this.fond,
    this.taille = 60,
    this.allume = false,
    this.sombre = false,
    this.dit,
  });
  final String icone, nom;
  final String? dit;
  final VoidCallback onTap;
  final Color? fond;
  final double taille;
  final bool allume, sombre;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    final (rond, encre) = fond != null
        ? (fond!, _blanc)
        : allume
        ? (sombre || c.nuit ? _blanc : c.action, sombre || c.nuit ? const Color(0xFF0A1128) : _blanc)
        : sombre
        ? (const Color(0x1AFFFFFF), _blanc)
        : (c.creuxGlace, c.encre);
    return Touche(
      nom: dit ?? nom,
      choisi: fond == null ? allume : null,
      retrait: .94,
      onTap: onTap,
      child: Column(
        children: [
          AnimatedContainer(
            duration: t2,
            width: taille,
            height: taille,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: rond,
              shape: BoxShape.circle,
              border: fond == null && !allume && sombre ? Border.all(color: const Color(0x59FFFFFF), width: 1.5) : null,
            ),
            child: Ic(icone, taille: 27, couleur: encre),
          ),
          const SizedBox(height: 7),
          // Cinq de front : au-delà, les noms se toucheraient.
          MediaQuery.withClampedTextScaling(
            maxScaleFactor: 1.15,
            child: Entier(nom, style: style(13, 600, sombre || c.nuit ? _blanc : c.encre).copyWith(height: 1.4)),
          ),
        ],
      ),
    );
  }
}

/// Ce qui entoure une photo pendant un appel : deux halos quand ça sonne, trois nappes qui suivent la voix ensuite.
class Nappes extends StatefulWidget {
  const Nappes({
    super.key,
    required this.taille,
    required this.force,
    required this.child,
    this.sonne = false,
    this.arret = false,
  });
  final double taille;
  final double Function() force;
  final bool sonne, arret;
  final Widget child;

  @override
  State<Nappes> createState() => _NappesState();
}

class _NappesState extends State<Nappes> with SingleTickerProviderStateMixin {
  late final Ticker _tic = createTicker(_bat);
  final _temps = ValueNotifier(0.0), _n = [0.0, 0.0, 0.0];
  var _p = 0.0;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _regle();
  }

  @override
  void didUpdateWidget(Nappes o) {
    super.didUpdateWidget(o);
    if (o.sonne != widget.sonne) _p = 0;
    _regle();
  }

  void _regle() {
    final bouge = !widget.arret && !MediaQuery.disableAnimationsOf(context);
    if (!bouge) {
      _p = widget.arret ? 0 : .3;
      _n.fillRange(0, 3, _p);
    }
    if (bouge != _tic.isActive) bouge ? _tic.start() : _tic.stop();
  }

  void _bat(Duration d) {
    final t = d.inMicroseconds / 1e6;
    if (widget.sonne) {
      final z = (t % 1.5) / 1.5;
      _p = exp(-z * 5) * min(1, z * 14);
    } else {
      _p += (widget.force() - _p) * .11;
      for (var k = 0; k < 3; k++) {
        _n[k] += (_p - _n[k]) * const [.5, .22, .11][k];
      }
    }
    _temps.value = t;
  }

  @override
  void dispose() {
    _tic.dispose();
    _temps.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => CustomPaint(
    painter: widget.arret ? null : _Voile(_temps, _n, widget.sonne, _tic.isActive),
    child: AnimatedBuilder(
      animation: _temps,
      builder: (_, e) => Transform.scale(scale: 1 + _p * (widget.sonne ? .05 : .025), child: e),
      child: SizedBox.square(dimension: widget.taille, child: widget.child),
    ),
  );
}

class _Voile extends CustomPainter {
  _Voile(this.temps, this.n, this.sonne, this.bouge) : super(repaint: temps);
  final ValueNotifier<double> temps;
  final List<double> n;
  final bool sonne, bouge;

  static const _tons = [Color(0x6B84B0FF), Color(0x426898FA), Color(0x295280EC)];

  @override
  void paint(Canvas z, Size t) {
    final petit = t.width < 120, r = petit ? 150.0 : 170.0, s = temps.value;
    z
      ..translate(t.width / 2, t.height / 2)
      ..scale(t.width / 2 / r);
    if (sonne) {
      for (var i = 0; i < 2; i++) {
        final v = bouge ? s / 1.5 - i : i.toDouble(), f = bouge ? (v % 2) / 2 : (i + 1) / 3;
        if (v < 0) continue;
        final e = 1 - (1 - f) * (1 - f);
        z.drawCircle(
          Offset.zero,
          r + (300 - r) * e,
          Paint()..color = Color.fromRGBO(120, 165, 255, .2 * pow(1 - f, 1.6).toDouble()),
        );
      }
      return;
    }
    if (petit && n[2] < .02) return;
    for (var k = 2; k >= 0; k--) {
      final v = n[k], base = r + 6 + (k + 1) * 5 + v * (18 + k * 24), creux = v * (9 + k * 8), p = Path();
      for (var i = 0; i < 120; i++) {
        final o = i / 60 * pi;
        final double x = min(
          min(r + 164, 314),
          base +
              creux *
                  (.55 * sin(o * 3 + s * (1.9 + k * .5) + k * 2.1) +
                      .45 * sin(o * 5 - s * (2.7 - k * .4) + k) +
                      .3 * sin(o * 2 - s * 1.3 + k * 4)),
        );
        i == 0 ? p.moveTo(x, 0) : p.lineTo(cos(o) * x, sin(o) * x);
      }
      z.drawPath(p..close(), Paint()..color = _tons[k]);
    }
  }

  @override
  bool shouldRepaint(_Voile o) => o.sonne != sonne || o.bouge != bouge;
}
