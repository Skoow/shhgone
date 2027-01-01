import 'dart:async';
import 'dart:math';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../commun/anneau.dart';
import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/composants.dart';
import '../commun/copie.dart';
import '../commun/donnees.dart';
import '../commun/emoji.dart';
import '../commun/feuille.dart';
import '../commun/route.dart';
import '../commun/semis.dart';
import '../commun/temps.dart';
import '../commun/textes.dart';
import '../modele/modele.dart';
import '../modele/reglages.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/theme_cree.dart';
import 'appel.dart';
import 'appui_long.dart';
import 'effacer.dart';
import 'barre_choix.dart';
import 'bulle.dart';
import 'camera.dart';
import 'demande_mot.dart';
import 'document.dart';
import 'emojis.dart';
import 'fiche.dart';
import 'lieu.dart';
import 'pave.dart';
import 'nouveau.dart';
import 'nouveau_sondage.dart';
import 'relecture.dart';
import 'rendez_vous.dart';
import 'saisie.dart';
import 'theme_deux.dart';

/// Ouvre une discussion, après le visage ou le code si elle est verrouillée.
Future<void> ouvreDiscussion(BuildContext context, String id, {bool remplace = false}) async {
  final nav = Navigator.of(context), s = Donnees.lis(context), d = s.discussion(id);
  if ((d?.verrouillee ?? false) && !await s.ouvreVerrou(id, demandeCode(context, d!.nom))) return;
  final p = PageGlisse<void>((_) => EcranConversation(id));
  unawaited(remplace ? nav.pushReplacement(p) : nav.push(p));
}

/// À deux, avec quelqu'un que je n'ai pas en contact.
bool horsContacts(Source s, Discussion d) => !d.groupe && !d.notes && !s.contacts.any((p) => p.id == d.id);

class EcranConversation extends StatefulWidget {
  const EcranConversation(this.id, {super.key});
  final String id;
  @override
  State<EcranConversation> createState() => _EcranConversationState();
}

class _EcranConversationState extends State<EcranConversation> {
  /// Un thème proposé, essayé pour soi seul ; quitter la discussion l'oublie.
  Object? _essai;

  @override
  Widget build(BuildContext context) {
    final th = context.dependOnInheritedWidgetOfExactType<Th>()!;
    final d = Donnees.of(context).discussion(widget.id), t = _essai ?? d?.theme ?? d?.teinte;
    final c = t == null ? th.c : Couleurs.du(t, nuit: th.c.nuit);
    final police = (t is ThemeCree ? t.police : null) ?? th.police;
    return Th(
      c: c.enConversation,
      police: police,
      child: DefaultTextStyle.merge(
        style: TextStyle(fontFamily: police),
        child: _Conversation(widget.id, essai: _essai, onEssai: (t) => setState(() => _essai = t)),
      ),
    );
  }
}

/// Dans un canal, à la place de la saisie.
class _Lecture extends StatelessWidget {
  const _Lecture();

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 10),
      child: Verre(
        rayon: 26,
        child: Container(
          constraints: const BoxConstraints(minHeight: 52),
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 10),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            spacing: 9,
            children: [
              Ic('megaphone-simple', taille: 20, couleur: c.gris),
              Flexible(child: Text('Seuls les administrateurs écrivent', style: style(15.5, 500, c.gris))),
            ],
          ),
        ),
      ),
    );
  }
}

class _Conversation extends StatefulWidget {
  const _Conversation(this.id, {required this.essai, required this.onEssai});
  final String id;
  final Object? essai;
  final ValueChanged<Object?> onEssai;
  @override
  State<_Conversation> createState() => _ConversationState();
}

class _ConversationState extends State<_Conversation> {
  late final Source _s = Donnees.lis(context);
  final _defile = ScrollController(), _foyer = FocusNode(), _bas = GlobalKey();
  final _cles = <String, GlobalKey>{};
  late final Timer _temps;

  /// Les messages à l'écran : ceux de la source, et ceux qui finissent de s'effacer.
  var _vus = <Message>[];
  final _partis = <String>{}, _arrives = <String>{};
  Message? _repond, _edite;
  String? _premierNonLu;
  String? _choisi;

  /// Les messages cochés ; rien : on ne choisit pas.
  Set<String>? _coches;
  var _nonLus = 0, _loin = false, _remonte = false, _lu = false, _hautBas = 70.0;

  @override
  void initState() {
    super.initState();
    _nonLus = _s.discussion(widget.id)?.nonLus ?? 0;
    _lit(_s.messages(widget.id));
    _lu = _vus.isNotEmpty;
    _defile.addListener(_regarde);
    // Le temps passe : les contours se vident, ce qui est fini s'efface.
    _temps = Timer.periodic(const Duration(seconds: 1), (_) => setState(_relit));
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _s.marqueLue(widget.id);
      _regarde();
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    Donnees.of(context);
    _relit();
  }

  @override
  void dispose() {
    _temps.cancel();
    _defile.dispose();
    _foyer.dispose();
    // Le micro ne reste pas ouvert derrière un autre écran.
    if (_s.prise.value?.discussion == widget.id) _s.jetteVocal();
    _s.refermeVerrou(widget.id);
    super.dispose();
  }

  /// Les premiers messages ne sont pas des arrivées.
  void _lit(List<Message> l) {
    _vus = l;
    if (_nonLus > 0) _premierNonLu = l.reversed.where((m) => m.de != _s.moi.id).take(_nonLus).lastOrNull?.id;
  }

  void _relit() {
    final l = _s.messages(widget.id);
    if (_vus.isEmpty && !_lu && l.isNotEmpty) {
      _lu = true;
      _lit(l);
      scheduleMicrotask(() => _s.marqueLue(widget.id));
      return;
    }
    final ici = {for (final m in l) m.id}, avant = {for (final m in _vus) m.id};
    final suite = [...l];
    for (final (i, m) in _vus.indexed) {
      if (ici.contains(m.id)) continue;
      _partis.add(m.id);
      final apres = _vus.skip(i + 1).map((x) => x.id).firstWhere(ici.contains, orElse: () => '');
      final k = suite.indexWhere((x) => x.id == apres);
      suite.insert(k < 0 ? _place(suite, avant) : k, m);
    }
    _arrives.addAll(l.skipWhile((m) => !avant.contains(m.id)).map((m) => m.id).where((id) => !avant.contains(id)));
    if (l.length > avant.length && (_s.discussion(widget.id)?.nonLus ?? 0) > 0) {
      scheduleMicrotask(() => _s.marqueLue(widget.id));
    }
    if (_edite != null && !ici.contains(_edite!.id)) _edite = null;
    if (_repond != null && !ici.contains(_repond!.id)) _repond = null;
    _coches = _coches?.intersection(ici);
    _vus = suite;
  }

  // Un message parti du bout reste avant ceux qui viennent d'arriver.
  int _place(List<Message> l, Set<String> avant) => l.lastIndexWhere((x) => avant.contains(x.id)) + 1;

  void _regarde() {
    if (!mounted || !_defile.hasClients) return;
    final loin = _defile.offset > 240;
    if (_defile.position.extentAfter < 1500 && !_remonte) {
      _remonte = true;
      _s.remonte(widget.id).whenComplete(() => _remonte = false).ignore();
    }
    var non = _premierNonLu;
    if (non != null) {
      final b = _cles[non]?.currentContext?.findRenderObject() as RenderBox?;
      if (_defile.position.maxScrollExtent == 0 || (b != null && b.localToGlobal(Offset.zero).dy > 110)) non = null;
    }
    if (loin != _loin || non != _premierNonLu) {
      setState(() {
        _loin = loin;
        _premierNonLu = non;
      });
    }
  }

  /// Amène un message à l'écran, même s'il n'est pas encore construit.
  Future<void> _montre(String id) async {
    for (var i = 0; i < 60 && mounted; i++) {
      final x = _cles[id]?.currentContext;
      if (x != null && x.mounted) {
        return Scrollable.ensureVisible(x, alignment: .5, duration: t3, curve: vite);
      }
      final p = _defile.position;
      if (p.pixels >= p.maxScrollExtent && !await _s.remonte(widget.id)) return;
      if (!mounted) return;
      _defile.jumpTo(min(p.pixels + p.viewportDimension * .8, p.maxScrollExtent));
      await WidgetsBinding.instance.endOfFrame;
    }
  }

  void _enBas() => WidgetsBinding.instance.addPostFrameCallback((_) {
    if (mounted && _defile.hasClients) _defile.animateTo(0, duration: t3, curve: vite);
  });

  void _envoie(Contenu c, {DateTime? quand, String? question}) {
    final e = _edite, repond = _repond?.id;
    if (e != null && c is Texte) {
      if (!_s.modifie(widget.id, e.id, c.texte)) {
        dit(context, 'Message déjà lu : il ne peut plus être modifié', icone: 'pencil-simple');
      }
      return setState(() => _edite = null);
    }
    if (quand != null) {
      _s.programme(widget.id, c, quand, repond: repond);
    } else if (question != null) {
      _s.protege(widget.id, c, question: question, repond: repond);
    } else {
      _s.ecris(widget.id, c, repond: repond);
    }
    setState(() => _repond = null);
    _enBas();
  }

  void _repondre(Message m) {
    setState(() => _repond = m);
    _foyer.requestFocus();
  }

  void _menu(Message m, Discussion d) {
    final b = _cles[m.id]?.currentContext?.findRenderObject() as RenderBox?;
    if (b == null) return;
    final moi = m.de == _s.moi.id, x = m.contenu, ecrit = d.ecrit(_s.moi.id), epingle = m.epingle?.$1 == _s.moi.id;
    // Un message protégé ne se copie, ne s'épingle ni ne se transfère : on peut seulement le supprimer.
    final protege = x is Protege;
    HapticFeedback.mediumImpact();
    _foyer.unfocus();
    setState(() => _choisi = m.id);
    appuiLong(
      context,
      place: b.localToGlobal(Offset.zero) & b.size,
      droite: moi,
      objet: Bulle(m, d: d, actif: false),
      miennes: m.reactions[_s.moi.id] ?? const {},
      onReagit: (e) => _s.reagis(d.id, m.id, e),
      onAutres: () => feuille(
        context,
        contenu: (f) => SizedBox(
          height: MediaQuery.sizeOf(f).height * .5,
          child: GrilleEmojis(
            onChoix: (e) {
              Navigator.of(f).pop();
              _s.reagis(d.id, m.id, e);
            },
          ),
        ),
      ),
      haut: [
        if (!protege) ...[
          if (ecrit) Entree('arrow-bend-up-left', 'Répondre', () => _repondre(m)),
          if (ecrit)
            Entree(
              epingle ? 'push-pin-slash' : 'push-pin',
              epingle ? 'Retirer' : 'Épingler',
              () => _s.epingle(d.id, m.id, !epingle),
            ),
          Entree('check-circle', 'Choisir', () => setState(() => _coches = {m.id})),
          if (x is Texte) Entree('copy', 'Copier', () => copie(x.texte)),
          if (x is Document && x.etat == EtatFichier.aTelecharger && !x.vueUnique)
            Entree('download-simple', 'Télécharger', () => telecharge(context, d.id, m.id, x.nom)),
          if (x is Photo && !moi && !x.vueUnique && !x.gardee && x.image != null && _s.sait(Fonction.telechargePhoto))
            Entree('download-simple', 'Télécharger', () => _s.telechargePhoto(d.id, m.id)),
        ],
      ],
      bas: [
        if (m.etat == EtatEnvoi.echec) Entree('arrow-clockwise', 'Renvoyer', () => _s.renvoie(d.id, m.id)),
        if (moi && x is Texte && m.etat != EtatEnvoi.vu && m.etat != EtatEnvoi.echec)
          Entree('pencil-simple', 'Modifier', () {
            setState(() {
              _repond = null;
              _edite = m;
            });
            _foyer.requestFocus();
          }),
        if (moi && !protege && !d.notes) Entree('info', 'Infos', () => _infos(m)),
        Entree('trash', 'Supprimer', () => _supprime([m], d), danger: true),
      ],
    ).whenComplete(() {
      if (mounted) setState(() => _choisi = null);
    });
  }

  void _transfere(Discussion d, List<Contenu> l) => choisisContact(context, 'Transférer à', (p) {
    for (final x in l) {
      // Le nom d'un vocal n'est que pour moi.
      _s.ecris(p.id, x is Vocal ? x.nomme('') : x);
    }
    ouvreDiscussion(context, p.id, remplace: true);
  }, sauf: d.id);

  Widget _barreChoix(Discussion d) {
    final l = [
      for (final m in _vus)
        if (_coches!.contains(m.id)) m,
    ];
    return BarreChoix(
      l.isEmpty ? 'Choisir des messages' : '${l.length} choisi${l.length > 1 ? 's' : ''}',
      onFini: () => setState(() => _coches = null),
      gestes: [
        GesteChoix(
          'share-fat',
          'Transférer',
          l.isEmpty || !l.every((m) => seTransfere(m.contenu))
              ? null
              : () => _transfere(d, [for (final m in l) m.contenu]),
        ),
        GesteChoix('trash', 'Supprimer', l.isEmpty ? null : () => _supprime(l, d), danger: true),
      ],
    );
  }

  /// Ce qui va partir se revoit en petit, puis deux choix : chez soi, ou partout si la règle le permet.
  void _supprime(List<Message> l, Discussion d) {
    final moi = _s.moi.id, partout = !d.groupe || l.every((m) => m.de == moi);
    void efface(BuildContext f, {required bool partout}) {
      Navigator.of(f).pop();
      setState(() => _coches = null);
      for (final m in l) {
        _s.efface(d.id, m.id, partout: partout);
      }
    }

    feuille(
      context,
      titre: 'Supprimer ${l.length > 1 ? '${l.length} messages' : 'ce message'}\u202F?',
      contenu: (f) => Column(
        children: [
          EnPetit([for (final m in l) (m.contenu, m.de == moi)]),
          const SizedBox(height: 14),
          OuEffacer(
            groupe: d.groupe,
            seul: d.notes,
            ici: d.notes
                ? ''
                : d.groupe
                ? 'Toujours visible par les autres'
                : 'Toujours visible par ${d.nom}',
            ailleurs: !partout
                ? 'Seulement pour vos propres messages'
                : d.groupe
                ? 'Effacé chez tous les membres'
                : 'Effacé aussi chez ${d.nom}',
            onIci: () => efface(f, partout: false),
            onPartout: partout ? () => efface(f, partout: true) : null,
          ),
        ],
      ),
    );
  }

  void _infos(Message m) => feuille(
    context,
    titre: 'Infos',
    contenu: (f) {
      final c = Th.of(f);
      Widget ligne(String t, String v) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(
          children: [
            Text(t, style: style(16, 400, c.gris)),
            const SizedBox(width: 20),
            Expanded(
              child: Text(v, textAlign: TextAlign.end, style: style(16, 400, c.encre)),
            ),
          ],
        ),
      );
      return Column(
        children: [
          if (m.prevu case final q?) ligne('Partira', moment(q, _s.maintenant)) else ligne('Envoyé', hm(m.heure)),
          ligne('État', const ["Pas encore envoyé", 'Envoyé', 'Reçu', 'Vu', 'Pas parti'][m.etat.index]),
          if (m.duree case final d?) ligne('Effacement', '${dureeEnMots(d)} après lecture'),
          if (m.epingle case (final q, _)?)
            ligne('Épinglé', q == _s.moi.id ? 'Par vous, 24 h' : 'Par ${_s.personne(q)?.nom ?? ''}, 24 h'),
        ],
      );
    },
  );

  Future<void> _galerie(Discussion d) async {
    if (!_s.sait(Fonction.relecture)) return _s.joins(d.id, Piece.galerie);
    final p = await _s.choisisPhoto();
    if (p != null && mounted) await relisPhoto(context, d, p);
  }

  Future<void> _camera(Discussion d) async {
    final r = await ouvreCamera(
      context,
      max: Photo.filmMax,
      galerie: _s.sait(Fonction.photos) ? () => _galerie(d) : null,
    );
    if (r?.photo case final p? when mounted) await relisPhoto(context, d, p, instant: true);
  }

  /// Ce qu'on peut joindre ici ; rien : pas de bouton.
  List<(String, String, VoidCallback)> _jointes(Discussion d) => [
    if (_s.sait(Fonction.photos)) ('image', _s.sait(Fonction.videos) ? 'Photo, vidéo' : 'Photo', () => _galerie(d)),
    if (_s.sait(Fonction.documents)) ('file-pdf', 'Document', () => envoieDocument(context, d)),
    if (_s.sait(Fonction.lieux)) ('map-pin', 'Position', () => envoieLieu(context, d)),
    if (_s.sait(Fonction.fiches)) ('user-circle-plus', 'Contact', () => _contact(d)),
    if (d.groupe && _s.sait(Fonction.sondages)) ('chart-bar', 'Sondage', () => nouveauSondage(context, d)),
    if (!d.notes && _s.sait(Fonction.rendezVous))
      ('shield-check', 'Rendez-vous sûr', () => nouveauRendezVous(context, d)),
  ];

  void _joindre(Discussion d) => feuille(
    context,
    contenu: (f) {
      final c = Th.of(f);
      void puis(VoidCallback x) {
        Navigator.of(f).pop();
        x();
      }

      final l = _jointes(d);
      return LayoutBuilder(
        builder: (_, b) => Wrap(
          runSpacing: 6,
          children: [
            for (final (i, t, x) in l)
              SizedBox(
                width: b.maxWidth / 3,
                child: Touche(
                  nom: t,
                  onTap: () => puis(x),
                  child: Column(
                    children: [
                      Container(
                        width: 64,
                        height: 64,
                        margin: const EdgeInsets.only(top: 14, bottom: 8),
                        alignment: Alignment.center,
                        decoration: BoxDecoration(color: c.carte, borderRadius: BorderRadius.circular(20)),
                        child: Ic(i, taille: 27, couleur: c.action),
                      ),
                      Text(t, textAlign: TextAlign.center, style: style(14, 600, c.encre)),
                    ],
                  ),
                ),
              ),
          ],
        ),
      );
    },
  );

  void _contact(Discussion d) => feuille(
    context,
    titre: 'Envoyer un contact',
    contenu: (f) => Column(
      children: [
        for (final p in _s.contacts)
          if (d.groupe || p.id != d.id)
            Touche(
              onTap: () {
                Navigator.of(f).pop();
                _s.ecris(d.id, FicheContact(p));
                _enBas();
              },
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 7),
                child: Row(
                  children: [
                    Avatar(p, taille: 44),
                    const SizedBox(width: 12),
                    Expanded(child: Text(p.nom, style: style(16.5, 600, Th.of(f).encre))),
                  ],
                ),
              ),
            ),
      ],
    ),
  );

  void _mesure() => WidgetsBinding.instance.addPostFrameCallback((_) {
    final h = _bas.currentContext?.size?.height;
    if (mounted && h != null && h != _hautBas) setState(() => _hautBas = h);
  });

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), d = s.discussion(widget.id), c = Th.of(context), m = MediaQuery.of(context);
    if (d == null) return ColoredBox(color: c.fond);
    final haut = max(10.0, m.padding.top), n = _vus.length;
    final bas = m.viewInsets.bottom > 0 ? m.viewInsets.bottom + 8 : max(10.0, m.padding.bottom);
    final epingles = _vus.where((x) => x.epingle != null && !_partis.contains(x.id));
    final pin = epingles.isEmpty ? null : epingles.last;
    final hors = horsContacts(s, d), sousTete = hors ? 48.0 : 0.0;
    _mesure();
    return ColoredBox(
      color: c.fondConversation,
      child: Stack(
        children: [
          if (c.theme != null || _s.reglages.actif(Cle.dessins)) const Positioned.fill(child: Semis()),
          Positioned.fill(
            child: ShaderMask(
              blendMode: BlendMode.dstIn,
              shaderCallback: (r) => LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: const [Color(0xFF000000), Color(0xFF000000), Color(0x00000000)],
                stops: [0, 1 - (bas + _hautBas + 10) / r.height, 1 - (bas + _hautBas - 26) / r.height],
              ).createShader(r),
              child: ListView.builder(
                controller: _defile,
                reverse: true,
                keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
                padding: EdgeInsets.fromLTRB(12, haut + sousTete + (pin == null ? 68 : 108), 12, bas + _hautBas + 28),
                itemCount: n,
                findChildIndexCallback: (k) {
                  final i = _vus.indexWhere((x) => ValueKey(x.id) == k);
                  return i < 0 ? null : n - 1 - i;
                },
                itemBuilder: (_, k) {
                  final i = n - 1 - k, x = _vus[i], avant = i == 0 ? null : _vus[i - 1];
                  final j = jour(x.heure, s.maintenant), neuf = avant == null || jour(avant.heure, s.maintenant) != j;
                  final parti = _partis.contains(x.id), moi = x.de == s.moi.id;
                  return AnimatedOpacity(
                    key: ValueKey(x.id),
                    duration: _choisi == x.id ? Duration.zero : t2,
                    opacity: _choisi == null ? 1 : 0,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (neuf)
                          Padding(
                            padding: const EdgeInsets.fromLTRB(0, 9, 0, 14),
                            child: Semantics(
                              header: true,
                              child: Text(j, textAlign: TextAlign.center, style: style(13, 600, c.gris)),
                            ),
                          ),
                        _Part(
                          parti: parti,
                          moi: moi,
                          neuf: _arrives.contains(x.id),
                          fini: () => setState(() {
                            _vus = [..._vus.where((y) => y.id != x.id)];
                            _partis.remove(x.id);
                            _cles.remove(x.id);
                          }),
                          child: Padding(
                            padding: EdgeInsets.only(bottom: k == 0 ? 0 : 6),
                            child: switch (x.contenu) {
                              final Avis a => Center(
                                child: BulleAvis(
                                  a,
                                  heure: x.heure,
                                  onGeste: () =>
                                      a.fichier ? renvoieGros(context, d.id, x.id, a.texte) : s.renvoie(d.id),
                                  onEfface: () => s.efface(d.id, x.id, partout: false),
                                ),
                              ),
                              ThemePropose(:final theme) => Center(
                                child: CarteTheme(
                                  theme,
                                  nom: d.nom,
                                  essaie: widget.essai == theme,
                                  onEssai: () => widget.onEssai(theme),
                                  onRepond: (oui) {
                                    widget.onEssai(null);
                                    s.repondsTheme(d.id, x.id, accepte: oui);
                                  },
                                ),
                              ),
                              _ when _coches != null && !parti => LigneACocher(
                                nom: enMots(x.contenu),
                                moi: moi,
                                coche: _coches!.contains(x.id),
                                onTap: () => setState(() => _coches!.remove(x.id) || _coches!.add(x.id)),
                                child: ConstrainedBox(
                                  constraints: BoxConstraints(maxWidth: (m.size.width - 24) * .78),
                                  child: Bulle(x, d: d),
                                ),
                              ),
                              _ => _Tire(
                                onRepond: parti || !d.ecrit(s.moi.id) ? null : () => _repondre(x),
                                child: Align(
                                  alignment: moi ? Alignment.centerRight : Alignment.centerLeft,
                                  child: Opacity(
                                    opacity: _edite == null || _edite!.id == x.id ? 1 : .22,
                                    child: ConstrainedBox(
                                      constraints: BoxConstraints(maxWidth: (m.size.width - 24) * .78),
                                      child: Semantics(
                                        onLongPress: parti ? null : () => _menu(x, d),
                                        child: GestureDetector(
                                          excludeFromSemantics: true,
                                          onLongPress: parti ? null : () => _menu(x, d),
                                          child: KeyedSubtree(
                                            key: _cles[x.id] ??= GlobalKey(),
                                            child: RepaintBoundary(child: Bulle(x, d: d)),
                                          ),
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            },
                          ),
                        ),
                      ],
                    ),
                  );
                },
              ),
            ),
          ),
          Positioned(left: 10, right: 10, top: haut, child: _Tete(d)),
          if (hors) Positioned(left: 10, right: 10, top: haut + 54, child: _BarreHors(d.membres.first)),
          if (pin != null)
            Positioned(
              left: 10,
              right: 10,
              top: haut + sousTete + 58,
              child: _BarreEpingle(pin, onTap: () => _montre(pin.id)),
            ),
          if (_premierNonLu != null)
            Positioned(
              top: haut + sousTete + (pin == null ? 64 : 108),
              left: 0,
              right: 0,
              child: Center(
                child: _MonteNonLus(
                  _nonLus,
                  onTap: () {
                    _montre(_premierNonLu!);
                    setState(() => _premierNonLu = null);
                  },
                ),
              ),
            ),
          Positioned(
            right: 12,
            bottom: bas + _hautBas + 10,
            child: IgnorePointer(
              ignoring: !_loin,
              child: AnimatedOpacity(
                opacity: _loin ? 1 : 0,
                duration: t2,
                child: ExcludeSemantics(
                  excluding: !_loin,
                  child: RotatedBox(
                    quarterTurns: 3,
                    child: Rond('caret-left', nom: 'Aller en bas', couleur: c.action, onTap: _enBas),
                  ),
                ),
              ),
            ),
          ),
          Positioned(
            left: 0,
            right: 0,
            bottom: bas,
            child: KeyedSubtree(
              key: _bas,
              child: _coches != null
                  ? _barreChoix(d)
                  : !d.ecrit(s.moi.id)
                  ? const _Lecture()
                  : Saisie(
                      d: d,
                      foyer: _foyer,
                      repond: _repond,
                      edite: _edite,
                      onLaisse: () => setState(() => _repond = _edite = null),
                      onEnvoie: _envoie,
                      onCamera: () => _camera(d),
                      onJoint: _jointes(d).isEmpty ? null : () => _joindre(d),
                    ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Un message arrive en montant ; effacé, il s'en va de côté puis laisse sa place.
class _Part extends StatefulWidget {
  const _Part({required this.parti, required this.neuf, required this.moi, required this.fini, required this.child});
  final bool parti, neuf, moi;
  final VoidCallback fini;
  final Widget child;

  @override
  State<_Part> createState() => _PartState();
}

class _PartState extends State<_Part> with SingleTickerProviderStateMixin {
  late final _a = AnimationController(vsync: this, duration: t3, value: widget.neuf ? 0 : 1);

  @override
  void initState() {
    super.initState();
    if (widget.neuf) _a.forward();
  }

  @override
  void didUpdateWidget(_Part o) {
    super.didUpdateWidget(o);
    if (!widget.parti || o.parti) return;
    _a.value = 1;
    _a
        .animateTo(0, duration: Duration(milliseconds: MediaQuery.disableAnimationsOf(context) ? 1 : 820))
        .whenComplete(widget.fini);
  }

  @override
  void dispose() {
    _a.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final sens = widget.moi ? 1.0 : -1.0, calme = MediaQuery.disableAnimationsOf(context);
    return AnimatedBuilder(
      animation: _a,
      child: widget.child,
      builder: (_, e) {
        if (_a.value == 1 || (calme && !widget.parti)) return e!;
        if (!widget.parti) {
          final v = vite.transform(_a.value);
          return Opacity(
            opacity: v,
            child: Transform.translate(offset: Offset(-56 * sens * (1 - v), 14 * (1 - v)), child: e),
          );
        }
        // Balayé de gauche à droite (520 ms), puis replié (300 ms).
        final p = ((1 - _a.value) / .634).clamp(0.0, 1.0), q = vite.transform(((_a.value) / .366).clamp(0.0, 1.0));
        return ClipRect(
          child: Align(
            alignment: Alignment.topCenter,
            heightFactor: p < 1 ? 1 : q,
            child: Transform.translate(
              offset: Offset(34 * sens * p, 0),
              child: ShaderMask(
                blendMode: BlendMode.dstIn,
                shaderCallback: (r) => LinearGradient(
                  colors: const [Color(0x00000000), Color(0xFF000000)],
                  stops: [(p * 1.4 - .4).clamp(0, 1), (p * 1.4 + .001).clamp(0, 1)],
                ).createShader(r),
                child: e,
              ),
            ),
          ),
        );
      },
    );
  }
}

/// Tirer un message, d'un côté ou de l'autre, pour y répondre.
class _Tire extends StatefulWidget {
  const _Tire({required this.onRepond, required this.child});
  final VoidCallback? onRepond;
  final Widget child;

  @override
  State<_Tire> createState() => _TireState();
}

class _TireState extends State<_Tire> with SingleTickerProviderStateMixin {
  late final _x = AnimationController(vsync: this, lowerBound: -400, upperBound: 400, value: 0, duration: t3);
  var _dit = false;

  @override
  void dispose() {
    _x.dispose();
    super.dispose();
  }

  void _fin() {
    if (_x.value.abs() > 56) widget.onRepond?.call();
    _dit = false;
    _x.animateTo(0, curve: vite);
  }

  @override
  Widget build(BuildContext context) => GestureDetector(
    excludeFromSemantics: true,
    onHorizontalDragUpdate: widget.onRepond == null
        ? null
        : (g) {
            _x.value = (_x.value + g.delta.dx).clamp(-400, 400);
            if (_x.value.abs() > 56 && !_dit) {
              _dit = true;
              HapticFeedback.lightImpact();
            }
          },
    onHorizontalDragEnd: (_) => _fin(),
    onHorizontalDragCancel: _fin,
    child: AnimatedBuilder(
      animation: _x,
      child: widget.child,
      builder: (_, e) {
        final x = _x.value, l = x.abs();
        return Stack(
          alignment: x < 0 ? Alignment.centerRight : Alignment.centerLeft,
          children: [
            // De plus en plus dur à tirer.
            Transform.translate(offset: Offset(130 * x / (130 + l), 0), child: e),
            if (x != 0)
              Opacity(
                opacity: min(1, l / 56),
                child: Container(
                  width: 34,
                  height: 34,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: Th.of(context).carte, shape: BoxShape.circle),
                  child: Ic('arrow-bend-up-left', taille: 18, couleur: Th.of(context).action),
                ),
              ),
          ],
        );
      },
    ),
  );
}

class _Tete extends StatelessWidget {
  const _Tete(this.d);
  final Discussion d;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), s = Donnees.of(context), p = d.groupe || d.notes ? null : d.membres.first;
    final sous = d.part != null && d.finDans != null
        ? 'Encore ${reste(d.finDans!)}'
        : d.groupe
        ? '${d.membres.length} membres'
        : p == null
        ? null
        : p.aRevoir
        ? 'À revérifier'
        : p.enLigne
        ? 'En ligne'
        : null;
    Widget appel(String i, String nom) => Touche(
      nom: nom,
      onTap: () => appelle(context, d.id, video: i.startsWith('video')),
      child: SizedBox(
        width: 46,
        height: 50,
        child: Center(child: Ic(i, couleur: c.encre)),
      ),
    );
    return Row(
      spacing: 8,
      children: [
        Rond('caret-left', nom: 'Retour', taille: 50, couleur: c.encre, onTap: () => Navigator.of(context).maybePop()),
        Expanded(
          child: Touche(
            nom: '${d.nom}${sous == null ? '' : ', $sous'}, voir la fiche',
            onTap: () => ouvreFiche(context, d),
            child: Verre(
              rayon: 25,
              child: Container(
                height: 50,
                padding: const EdgeInsets.only(left: 5, right: 14),
                child: Row(
                  spacing: 11,
                  children: [
                    AvatarDiscussion(d, moi: s.moi.id, taille: 40, rond: true),
                    Expanded(
                      child: MediaQuery.withClampedTextScaling(
                        maxScaleFactor: 1.2,
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              d.nom,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: style(17, 600, c.encre).copyWith(height: 1.2),
                            ),
                            if (sous != null)
                              Row(
                                spacing: 5,
                                children: [
                                  if (p?.enLigne ?? false)
                                    Container(
                                      width: 7,
                                      height: 7,
                                      decoration: BoxDecoration(color: c.enLigne, shape: BoxShape.circle),
                                    ),
                                  Flexible(
                                    child: Text(
                                      sous,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: style(
                                        12.5,
                                        p == null ? 400 : 600,
                                        p == null
                                            ? c.gris
                                            : p.aRevoir
                                            ? c.danger
                                            : c.enLigne,
                                        .1,
                                      ).copyWith(height: 1.25),
                                    ),
                                  ),
                                ],
                              ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
        // Hors contacts, on s'écrit sans s'appeler.
        if (!d.notes && d.ecrit(s.moi.id) && !horsContacts(s, d) && s.sait(Fonction.appels))
          Verre(
            rayon: 25,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 3),
              child: Row(
                children: [
                  appel('phone!', 'Appeler'),
                  Container(width: 1.5, height: 22, color: c.encre.withValues(alpha: .2)),
                  appel('video-camera!', 'Appel vidéo'),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

/// Quelqu'un que je n'ai pas en contact : d'où je le connais, et quoi en faire.
class _BarreHors extends StatelessWidget {
  const _BarreHors(this.p);
  final Personne p;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), demandee = s.demandee(p.id);
    final g = s.discussions.where((g) => g.groupe && g.membres.any((m) => m.id == p.id)).firstOrNull;
    Widget bouton(String nom, VoidCallback? f, {bool fort = false}) => Touche(
      onTap: f,
      child: Container(
        height: 32,
        padding: const EdgeInsets.symmetric(horizontal: 11),
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: fort && f != null ? c.action : c.creux,
          borderRadius: BorderRadius.circular(16),
        ),
        child: Text(nom, maxLines: 1, style: style(14, 600, f == null ? c.gris : (fort ? c.sur : c.encre))),
      ),
    );
    Text ligne(String t, TextStyle x) => Text(t, maxLines: 1, overflow: TextOverflow.ellipsis, style: x);
    return Verre(
      rayon: 16,
      fond: c.carte.withValues(alpha: .94),
      child: Container(
        height: 44,
        padding: const EdgeInsets.only(left: 14, right: 6),
        child: MediaQuery.withClampedTextScaling(
          maxScaleFactor: 1.15,
          child: Row(
            spacing: 6,
            children: [
              Expanded(
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    ligne('Hors contacts', style(13.5, 600, c.encre).copyWith(height: 1.2)),
                    if (g != null) ligne('Groupe ${g.nom}', style(12.5, 400, c.gris).copyWith(height: 1.2)),
                  ],
                ),
              ),
              bouton('Bloquer', () => bloque(context, p)),
              bouton(
                demandee ? 'Demande envoyée' : 'Ajouter',
                demandee ? null : () => ecrisDemande(context, p),
                fort: true,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _BarreEpingle extends StatelessWidget {
  const _BarreEpingle(this.m, {required this.onTap});
  final Message m;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), fin = m.epingle!.$2, n = Donnees.of(context).maintenant, mots = fine(enMots(m.contenu));
    return Touche(
      nom: 'Message épinglé : $mots',
      onTap: onTap,
      child: Verre(
        rayon: 14,
        fond: c.carte.withValues(alpha: .94),
        child: Container(
          constraints: const BoxConstraints(minHeight: 42),
          padding: const EdgeInsets.symmetric(horizontal: 10),
          child: Row(
            children: [
              SizedBox(
                width: 52,
                child: Align(
                  alignment: const Alignment(-.6, 0),
                  child: Ic('push-pin!', taille: 18, couleur: c.epingle),
                ),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text.rich(
                  avecEmojis(mots, taille: 15),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  textAlign: TextAlign.center,
                  style: style(15, 500, c.encre),
                ),
              ),
              const SizedBox(width: 6),
              SizedBox(
                width: 52,
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerRight,
                  child: CustomPaint(
                    foregroundPainter: ContourTemps(fin.difference(n).inMinutes / (24 * 60), c.gris),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 1),
                      child: Text(reste(fin.difference(n)), style: style(12, 500, c.gris, .1).copyWith(height: 1.5)),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _MonteNonLus extends StatelessWidget {
  const _MonteNonLus(this.n, {required this.onTap});
  final int n;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Touche(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: Container(
          constraints: const BoxConstraints(minHeight: 38),
          padding: const EdgeInsets.fromLTRB(12, 6, 16, 6),
          decoration: BoxDecoration(
            color: c.nuit ? const Color(0xFF2C2C31) : c.carte,
            borderRadius: BorderRadius.circular(19),
            boxShadow: const [BoxShadow(color: Color(0x24000000), blurRadius: 14, offset: Offset(0, 3))],
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            spacing: 7,
            children: [
              Ic('arrow-up', taille: 17, couleur: c.action),
              Text('$n message${n > 1 ? 's' : ''} non lu${n > 1 ? 's' : ''}', style: style(14.5, 600, c.action)),
            ],
          ),
        ),
      ),
    );
  }
}
