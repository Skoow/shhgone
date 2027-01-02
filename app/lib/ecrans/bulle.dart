import 'dart:async';
import 'dart:math';

import 'package:flutter/widgets.dart';

import '../commun/anneau.dart';
import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/coches.dart';
import '../commun/composants.dart';
import '../commun/decompte.dart';
import '../commun/donnees.dart';
import '../commun/emoji.dart';
import '../commun/tant_que.dart';
import '../commun/temps.dart';
import '../commun/textes.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/oklch.dart';
import '../theme/trace.dart';
import 'demande_mot.dart';
import 'document.dart';
import 'lecteur.dart';
import 'lieu.dart';
import 'liste_note.dart';
import 'mots.dart';
import 'protege.dart';
import 'reactions.dart';
import 'rejoint.dart';
import 'rendez_vous.dart';
import 'sondage.dart';
import 'vision.dart';

const _blanc = Color(0xFFFFFFFF);

/// Un message : son contenu, son pied (heure, coches, temps restant), ses réactions, son épingle.
class Bulle extends StatelessWidget {
  const Bulle(this.m, {super.key, required this.d, this.actif = true, this.onTap, this.onLongPress});

  /// Les gestes de la bulle, redits au lecteur d'écran avec son auteur.
  final VoidCallback? onTap, onLongPress;
  final Message m;
  final Discussion d;

  /// Faux dans le menu, où la bulle n'est qu'une image.
  final bool actif;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), s = Donnees.of(context), moi = m.aDroite(s.moi.id), x = m.contenu;
    final refuse = x is Protege && x.etat == EtatProtege.refuse;
    final k = refuse ? _blanc : (moi ? c.surEnvoyee : c.surRecue), fin = moi ? c.envoyeeFin : c.recueFin;
    final photo = x is Photo && !x.vueUnique;
    final fond = refuse ? const Color(0xFFA8343F) : (moi ? c.envoyee : c.recue), epingle = m.epingle != null;
    final rayon = BorderRadius.only(
      topLeft: const Radius.circular(21),
      topRight: const Radius.circular(21),
      bottomLeft: Radius.circular(moi ? 21 : 6),
      bottomRight: Radius.circular(moi ? 6 : 21),
    );
    final aDeux = !d.groupe && m.reactions.isNotEmpty, enGroupe = d.groupe && m.reactions.isNotEmpty;
    final poses = [for (final l in m.reactions.values) ...l], miennes = m.reactions[s.moi.id] ?? const <String>{};
    final deux = m.reactions.length > 1, place = deux ? 61.0 : 40.0;
    final auteur = d.groupe && !moi ? s.personne(m.de) : null;

    void memeReaction(String e) => s.reagis(d.id, m.id, e);
    void qui() => quiReagit(context, d, m);
    final pied = Pied(m, moi: moi, surPhoto: photo && x.mot.isEmpty, notes: d.notes);

    final n = s.maintenant;
    final reste = switch (x) {
      Document(:final fin?, etat: EtatFichier.aTelecharger || EtatFichier.attente) => _encore(fin, k),
      Lieu(:final fin?) when fin.isAfter(n) => _encore(fin, k),
      Rejoint(:final quand?, etat: EtatRejoint.active) => _encore(quand, k),
      // Passé l'heure, ce qui reste avant que la position parte.
      RendezVous(:final fin, etat: EtatVeille.demandee || EtatVeille.active) => _encore(
        fin.isAfter(n) ? fin : fin.add(sursis),
        k,
        presse: !n.isBefore(fin.subtract(const Duration(minutes: 5))),
      ),
      Sondage(:final fin, :final cache) when fin.isAfter(n) => _encore(
        fin,
        k,
        mot: cache ? 'Résultats dans' : 'Encore',
      ),
      _ => null,
    };

    Widget corps;
    if (photo) {
      final bas = Row(
        mainAxisAlignment: MainAxisAlignment.end,
        children: [
          if (enGroupe)
            Expanded(
              child: Align(
                alignment: Alignment.centerLeft,
                child: _Reactions(m, fond: fond, onTap: memeReaction, onTous: qui),
              ),
            ),
          pied,
        ],
      );
      corps = Stack(
        children: [
          Padding(
            padding: const EdgeInsets.all(3),
            child: ClipRRect(
              borderRadius: BorderRadius.only(
                topLeft: const Radius.circular(18),
                topRight: const Radius.circular(18),
                bottomLeft: Radius.circular(moi ? 18 : 4),
                bottomRight: Radius.circular(moi ? 4 : 18),
              ),
              child: x.image == null && x.film == null || !actif
                  ? ImagePhoto(x)
                  : Touche(
                      nom: 'Ouvrir la ${x.film == null ? 'photo' : 'vidéo'}',
                      retrait: .99,
                      onTap: () => voisPhoto(
                        context,
                        x,
                        tant: messageLa(d.id, m.id),
                        onTelecharge: !moi && !x.gardee && s.sait(Fonction.telechargePhoto)
                            ? () => s.telechargePhoto(d.id, m.id)
                            : null,
                      ),
                      child: ImagePhoto(x),
                    ),
            ),
          ),
          if (x.gardee)
            Positioned(
              left: 11,
              top: epingle ? 30 : 11,
              child: Container(
                padding: const EdgeInsets.fromLTRB(7, 4, 10, 4),
                decoration: BoxDecoration(color: const Color(0xB80B1D2A), borderRadius: BorderRadius.circular(13)),
                child: Row(
                  spacing: 5,
                  children: [
                    const Ic('download-simple', taille: 15, couleur: _blanc),
                    Text('Téléchargée', style: style(12.5, 600, _blanc)),
                  ],
                ),
              ),
            ),
          if (x.mot.isEmpty) Positioned(right: 9, bottom: 10, left: 8, child: bas),
        ],
      );
      if (x.mot.isNotEmpty) {
        corps = SizedBox(
          width: x.largeur + 6,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              corps,
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 5, 14, 4),
                child: Text.rich(avecEmojis(fine(x.mot), taille: 16.5)),
              ),
              Padding(padding: const EdgeInsets.fromLTRB(8, 0, 7, 5), child: bas),
            ],
          ),
        );
      }
    } else {
      final grand = x is Texte && queDesEmojis(x.texte);
      corps = Padding(
        padding: EdgeInsets.fromLTRB(
          aDeux && moi ? place : 14,
          epingle ? 25 : 9,
          aDeux && !moi ? place : 14,
          enGroupe ? 0 : 5,
        ),
        child: IntrinsicWidth(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (auteur != null)
                Text(
                  auteur.id == s.moi.id ? 'Moi' : auteur.nom,
                  style: style(
                    13.5,
                    700,
                    k == _blanc
                        ? melange(oklch(.86, .1, auteur.teinte ?? 260), _blanc, .75)
                        : oklch(.36, .1, auteur.teinte ?? 260),
                  ).copyWith(height: 1.35),
                ),
              if (m.repond case final r?) Citation(r, couleur: k, action: moi ? c.clair : k),
              if (m.prevu case final q?)
                Padding(
                  padding: const EdgeInsets.only(top: 1, bottom: 5),
                  child: Row(
                    spacing: 6,
                    children: [
                      const Ic('clock-countdown', taille: 16),
                      Flexible(child: Text('Partira ${moment(q, s.maintenant)}', style: style(13, 600))),
                    ],
                  ),
                ),
              _contenu(context, x, moi, fond, grand, enGroupe ? null : pied),
              if (enGroupe && reste != null) Align(alignment: Alignment.centerLeft, child: reste),
              if (enGroupe)
                Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Expanded(
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        alignment: Alignment.bottomLeft,
                        child: Transform.translate(
                          offset: const Offset(-14, 0),
                          child: Padding(
                            padding: const EdgeInsets.only(top: 9),
                            child: _Reactions(m, fond: fond, onTap: memeReaction, onTous: qui),
                          ),
                        ),
                      ),
                    ),
                    Transform.translate(
                      offset: const Offset(7, 0),
                      child: Padding(padding: const EdgeInsets.only(bottom: 5), child: pied),
                    ),
                  ],
                )
              else if (!refuse && (x is! Vocal || x.ecouteUnique))
                Padding(
                  padding: const EdgeInsets.only(top: 5),
                  child: Row(
                    children: [
                      Expanded(
                        child: FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: reste),
                      ),
                      Transform.translate(offset: const Offset(7, 0), child: pied),
                    ],
                  ),
                ),
            ],
          ),
        ),
      );
    }
    return Semantics(
      container: true,
      onTap: onTap,
      onLongPress: onLongPress,
      label: '${moi ? 'Vous' : (s.personne(m.de)?.nom ?? '')}${epingle ? ', épinglé' : ''}',
      child: ConstrainedBox(
        constraints: BoxConstraints(minWidth: epingle ? 112 : 0),
        child: ClipRRect(
          borderRadius: rayon,
          child: DecoratedBox(
            decoration: BoxDecoration(
              color: fond,
              gradient: fin == null || refuse
                  ? null
                  : LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [fond, fin]),
            ),
            child: DefaultTextStyle.merge(
              style: style(16.5, 400, k).copyWith(height: 1.35),
              child: Stack(
                children: [
                  corps,
                  if (aDeux)
                    Positioned.fill(
                      child: _Vague(
                        poses.toSet(),
                        double_: deux && poses.toSet().length == 1,
                        moi: moi,
                        fond: !photo
                            ? melange(k, fond, .19)
                            : moi
                            ? fond.withValues(alpha: .6)
                            : c.carte,
                        photo: photo,
                        onTap: miennes.isEmpty ? null : () => s.reagis(d.id, m.id, miennes.single),
                      ),
                    ),
                  if (x is Protege && !refuse)
                    Positioned.fill(
                      child: IgnorePointer(
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            borderRadius: rayon,
                            border: Border.all(color: k.withValues(alpha: .38), width: 1.5),
                          ),
                        ),
                      ),
                    ),
                  if (epingle) const Positioned(top: 0, left: 0, right: 0, child: Center(child: _Epingle())),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _encore(DateTime fin, Color k, {String mot = 'Encore', bool presse = false}) => Padding(
    padding: const EdgeInsets.only(left: 2, right: 12),
    child: Encore(
      fin,
      mot: mot,
      couleur: presse ? const Color(0xFFFFC247) : k.withValues(alpha: .85),
      graisse: presse ? 650 : 500,
    ),
  );

  Widget _contenu(BuildContext context, Contenu x, bool moi, Color fond, bool grand, Widget? pied) => switch (x) {
    Texte() when m.liste != null => ListeACocher(
      m,
      fond: fond,
      encre: moi ? Th.of(context).surEnvoyee : Th.of(context).surRecue,
      actif: actif,
    ),
    Texte(:final texte) =>
      // Une note s'ouvre d'un toucher : ses mots ne se choisissent pas.
      actif && !d.notes
          ? MotsAChoisir(texte, fond: fond, grand: grand)
          : Text.rich(avecEmojis(fine(texte), taille: 16.5, grand: grand)),
    Vocal(ecouteUnique: true) => const _Unique('microphone', 'Vocal', 'À écouter une seule fois'),
    Vocal() => _Vocal(x, moi: moi, fond: fond, vif: actif, pied: pied),
    FicheContact(:final personne) => _Contact(personne, moi: moi, fond: fond),
    Sondage() => CarteSondage(x, fond: fond, onVote: actif ? (i) => Donnees.lis(context).vote(d.id, m.id, i) : null),
    Photo(:final film) => _Unique(
      film == null ? 'camera' : 'video-camera',
      film == null ? 'Photo' : 'Vidéo',
      'À voir une seule fois',
    ),
    Protege() => CarteProtege(
      x,
      discussion: d.id,
      message: m.id,
      nom: d.nom,
      fond: fond,
      actif: actif,
      contenu: (y) => _contenu(context, y, moi, fond, grand, null),
    ),
    Document() => CarteDocument(
      x,
      fond: fond,
      onTelecharge: actif ? () => telecharge(context, d.id, m.id, x.nom) : null,
      onArrete: !actif
          ? null
          : x.etat == EtatFichier.envoi || x.etat == EtatFichier.attente
          ? () {
              Donnees.lis(context).arreteEnvoi(d.id, m.id);
              dit(context, 'Envoi annulé', icone: 'x');
            }
          : () => Donnees.lis(context).arreteTelechargement(d.id, m.id),
      onOuvre: !actif
          ? null
          : () => voisDocument(
              // La bulle d'un document à vue unique s'en va dès qu'il s'ouvre.
              Navigator.of(context).context,
              Donnees.lis(context).ouvreDocument(d.id, m.id),
              x.nom,
              mot: x.vueUnique ? 'Effacé en fermant' : null,
              tant: x.vueUnique ? null : messageLa(d.id, m.id),
            ),
      onRenvoie: actif ? () => renvoieGros(context, d.id, m.id, x.nom) : null,
      onChoisit: actif && Donnees.lis(context).sait(Fonction.documents) ? () => choisisGros(context, d.id, m.id) : null,
    ),
    Lieu() => CarteLieu(x, discussion: d.id, message: m, fond: fond, actif: actif),
    Rejoint() => CarteRejoint(x, discussion: d.id, message: m, fond: fond, actif: actif),
    RendezVous() => CarteRendezVous(x, discussion: d.id, message: m, fond: fond, actif: actif),
    Avis() || ThemePropose() => const SizedBox(),
  };
}

/// L'heure, les coches, et tout autour le temps qui reste.
class Pied extends StatelessWidget {
  const Pied(this.m, {super.key, required this.moi, this.surPhoto = false, this.notes = false});
  final Message m;

  /// Dans mes notes, rien n'est envoyé : pas de coche.
  final bool moi, surPhoto, notes;

  @override
  Widget build(BuildContext context) {
    final fin = m.fin, n = Donnees.lis(context).maintenant, k = surPhoto ? _blanc : encreDe(context);
    final ecrit = style(12, 450, k, .12).copyWith(height: 1.5, fontFeatures: const [FontFeature.tabularFigures()]);
    return Semantics(
      label: fin == null ? null : 'Effacé dans ${rebours(fin.difference(n))}',
      child: CustomPaint(
        foregroundPainter: fin == null
            ? null
            : ContourTemps(fin.difference(n).inMilliseconds / m.tenue!.inMilliseconds, k),
        child: Container(
          padding: EdgeInsets.fromLTRB(8, 1, moi && !surPhoto && m.prevu == null && !notes ? 3 : 8, 1),
          decoration: surPhoto
              ? BoxDecoration(
                  color: const Color(0x7A0B1D2A),
                  borderRadius: BorderRadius.circular(11),
                  border: Border.all(color: const Color(0x70FFFFFF)),
                )
              : null,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            spacing: 5,
            children: [
              if (m.modifie) Text('modifié', style: ecrit),
              Text(hm(m.heure), style: ecrit),
              if (moi && m.prevu == null && !notes)
                Container(
                  padding: surPhoto ? null : const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
                  decoration: surPhoto
                      ? null
                      : BoxDecoration(color: const Color(0x40000000), borderRadius: BorderRadius.circular(9)),
                  child: Coches(m.etat, taille: .85, couleur: k.withValues(alpha: .62), vu: Th.of(context).vuBulle),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class Citation extends StatelessWidget {
  const Citation(this.r, {super.key, required this.couleur, required this.action});
  final (String, String) r;
  final Color couleur, action;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.lis(context), t = style(14.5, 400, couleur).copyWith(height: 1.3);
    return Container(
      constraints: const BoxConstraints(maxWidth: 240),
      margin: const EdgeInsets.only(bottom: 5),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
      decoration: BoxDecoration(color: couleur.withValues(alpha: .14), borderRadius: BorderRadius.circular(12)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(r.$1 == s.moi.id ? 'Vous' : s.personne(r.$1)?.nom ?? '', style: t.merge(style(14.5, 700, action))),
          Text.rich(avecEmojis(fine(r.$2), taille: 14.5), maxLines: 1, overflow: TextOverflow.ellipsis, style: t),
        ],
      ),
    );
  }
}

class ImagePhoto extends StatelessWidget {
  const ImagePhoto(this.p, {super.key});
  final Photo p;

  @override
  Widget build(BuildContext context) {
    final i = p.image;
    return Semantics(
      image: true,
      label: p.film == null ? 'Photo' : 'Vidéo',
      child: SizedBox(
        width: p.largeur,
        height: p.hauteur,
        child: Stack(
          fit: StackFit.expand,
          children: [
            if (i == null)
              const ColoredBox(color: Color(0x33000000))
            else
              Image.memory(
                i,
                fit: BoxFit.cover,
                // Le double : une photo plus allongée que la bulle y est rognée.
                cacheWidth: (p.largeur * 2 * MediaQuery.devicePixelRatioOf(context)).ceil(),
                gaplessPlayback: true,
                excludeFromSemantics: true,
              ),
            if (p.film case final d?) Film(d, muet: p.muet),
          ],
        ),
      ),
    );
  }
}

/// Par-dessus la première image d'une vidéo : lire, et sa durée.
class Film extends StatelessWidget {
  const Film(this.duree, {super.key, this.muet = false});
  final Duration duree;
  final bool muet;

  @override
  Widget build(BuildContext context) => Stack(
    children: [
      Center(
        child: Container(
          width: 54,
          height: 54,
          alignment: Alignment.center,
          decoration: const BoxDecoration(color: Color(0x8C0B1D2A), shape: BoxShape.circle),
          child: const Ic('play!', taille: 24, couleur: _blanc),
        ),
      ),
      Positioned(
        left: 9,
        bottom: 9,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
          decoration: BoxDecoration(color: const Color(0x8C0B1D2A), borderRadius: BorderRadius.circular(11)),
          child: Text('${chrono(duree)}${muet ? ', sans son' : ''}', style: style(12.5, 600, _blanc)),
        ),
      ),
    ],
  );
}

class _Epingle extends StatelessWidget {
  const _Epingle();

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return CustomPaint(
      size: const Size(74, 23),
      painter: _Forme('M0 0C3 0 .8 10 5 10S7 0 10 0Z', c.epingle),
      child: SizedBox(
        width: 74,
        height: 23,
        child: Align(
          alignment: const Alignment(0, -.6),
          child: Ic('push-pin!', taille: 13, couleur: c.nuit ? const Color(0xFF06282A) : _blanc),
        ),
      ),
    );
  }
}

/// Un tracé dessiné dans une case de 10 sur 10, étiré à la place donnée.
class _Forme extends CustomPainter {
  _Forme(this.trace, this.couleur, {this.miroir = false});
  final String trace;
  final Color couleur;
  final bool miroir;

  @override
  void paint(Canvas z, Size t) {
    if (miroir) {
      z
        ..translate(t.width, 0)
        ..scale(-1, 1);
    }
    z
      ..scale(t.width / 10, t.height / 10)
      ..drawPath(lisTrace(trace), Paint()..color = couleur);
  }

  @override
  bool shouldRepaint(_Forme o) => o.couleur != couleur;
}

/// À deux : la réaction sort du bord de la bulle, comme une vague.
class _Vague extends StatelessWidget {
  const _Vague(
    this.l, {
    required this.double_,
    required this.moi,
    required this.fond,
    required this.photo,
    required this.onTap,
  });
  final Set<String> l;
  final bool double_, moi, photo;
  final Color fond;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (_, k) {
      final large = (photo ? 15.0 : 9.0), t = photo ? 21.0 : 20.0;
      final images = [
        for (final e in l) Emoji(e, taille: t),
        if (double_) Text('2', textScaler: TextScaler.noScaling, style: style(12, 700, encreDe(context))),
      ];
      return Align(
        alignment: moi ? Alignment.centerLeft : Alignment.centerRight,
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: onTap,
          child: CustomPaint(
            painter: _Forme('M0 0C0 3 10 .8 10 5S0 7 0 10Z', fond, miroir: !moi),
            child: Container(
              height: (30 + k.maxHeight * .26).clamp(44, 78),
              padding: EdgeInsets.only(left: moi ? (photo ? 7 : 5) : large, right: moi ? large : (photo ? 7 : 5)),
              child: Row(mainAxisSize: MainAxisSize.min, spacing: 3, children: images),
            ),
          ),
        ),
      );
    },
  );
}

/// En groupe : les réactions comptées, dans une languette au bas de la bulle.
class _Reactions extends StatelessWidget {
  const _Reactions(this.m, {required this.fond, required this.onTap, required this.onTous});
  final Message m;
  final Color fond;
  final ValueChanged<String> onTap;

  /// Montre qui a réagi.
  final VoidCallback onTous;
  static const _max = 4;

  @override
  Widget build(BuildContext context) {
    final k = encreDe(context);
    final c = Th.of(context), moi = Donnees.lis(context).moi.id, nb = <String, int>{};
    final miennes = m.reactions[moi] ?? const <String>{};
    for (final e in [for (final l in m.reactions.values) ...l]) {
      nb[e] = (nb[e] ?? 0) + 1;
    }
    final (oui, sur) = c.nuit ? (const Color(0xFF1553BD), _blanc) : (const Color(0xFFDCE8FF), const Color(0xFF1553BD));
    return CustomPaint(
      painter: _Languette(melange(k, fond, .19)),
      child: Container(
        height: 38,
        constraints: const BoxConstraints(minWidth: 92),
        padding: const EdgeInsets.fromLTRB(22, 4, 22, 0),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          mainAxisAlignment: MainAxisAlignment.center,
          spacing: 3,
          children: [
            for (final MapEntry(key: e, value: n) in nb.entries.take(_max))
              Touche(
                nom: '${tousEmojis[e]?.$1 ?? e}, $n',
                choisi: miennes.contains(e),
                onTap: () => onTap(e),
                onLongPress: onTous,
                child: Container(
                  height: 28,
                  padding: const EdgeInsets.symmetric(horizontal: 5),
                  decoration: BoxDecoration(
                    color: miennes.contains(e) ? oui : null,
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: Row(
                    spacing: 4,
                    children: [
                      Emoji(e),
                      Text(
                        '$n',
                        textScaler: TextScaler.noScaling,
                        style: style(13.5, 600, miennes.contains(e) ? sur : k),
                      ),
                    ],
                  ),
                ),
              ),
            if (nb.length > _max)
              Touche(
                nom: 'Voir toutes les réactions',
                onTap: onTous,
                child: SizedBox(
                  height: 28,
                  child: Center(
                    widthFactor: 1.4,
                    child: Text('+${nb.length - _max}', textScaler: TextScaler.noScaling, style: style(13.5, 600, k)),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _Languette extends CustomPainter {
  _Languette(this.couleur);
  final Color couleur;

  @override
  void paint(Canvas z, Size t) {
    final h = t.height, w = t.width;
    z.drawPath(
      Path()
        ..moveTo(0, h)
        ..cubicTo(20, h, 13, 0, 40, 0)
        ..lineTo(w - 40, 0)
        ..cubicTo(w - 13, 0, w - 20, h, w, h)
        ..close(),
      Paint()..color = couleur,
    );
  }

  @override
  bool shouldRepaint(_Languette o) => o.couleur != couleur;
}

/// Ce qui ne se voit ou ne s'écoute qu'une fois.
class _Unique extends StatelessWidget {
  const _Unique(this.icone, this.nom, this.detail);
  final String icone, nom, detail;

  @override
  Widget build(BuildContext context) {
    final k = encreDe(context);
    return ConstrainedBox(
      constraints: const BoxConstraints(minWidth: 190),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        spacing: 13,
        children: [
          SizedBox.square(
            dimension: 56,
            child: Stack(
              children: [
                ClipPath(
                  clipper: const _Mordu(),
                  child: Container(
                    alignment: Alignment.center,
                    decoration: BoxDecoration(color: k.withValues(alpha: .15), shape: BoxShape.circle),
                    child: Ic(icone, taille: 27),
                  ),
                ),
                Positioned(right: -2, bottom: -2, child: Oeil1(taille: 22, couleur: k)),
              ],
            ),
          ),
          Flexible(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(nom, style: style(16.5, 700).copyWith(height: 1.3)),
                Text(detail, style: style(14.5, 400, k.withValues(alpha: .82)).copyWith(height: 1.3)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// La place de l'œil, prise sur le rond.
class _Mordu extends CustomClipper<Path> {
  const _Mordu();
  @override
  Path getClip(Size t) => Path.combine(
    PathOperation.difference,
    Path()..addRect(Offset.zero & t),
    Path()..addOval(Rect.fromCircle(center: const Offset(47, 47), radius: 12.8)),
  );
  @override
  bool shouldReclip(_Mordu o) => false;
}

class _Contact extends StatelessWidget {
  const _Contact(this.p, {required this.moi, required this.fond});
  final Personne p;
  final bool moi;
  final Color fond;

  @override
  Widget build(BuildContext context) {
    final k = encreDe(context);
    final s = Donnees.of(context), connu = s.contacts.any((x) => x.id == p.id);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ConstrainedBox(
          constraints: const BoxConstraints(minWidth: 170),
          child: Row(
            spacing: 11,
            children: [
              Avatar(p, taille: 44, bouclier: false),
              Flexible(
                child: Text.rich(
                  TextSpan(
                    text: '${p.nom}\n',
                    style: style(16.5, 700),
                    children: [TextSpan(text: '@${p.compte}', style: style(14.5, 400))],
                  ),
                  style: const TextStyle(height: 1.3),
                ),
              ),
            ],
          ),
        ),
        if (!moi && !connu)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Touche(
              nom: 'Ajouter ${p.nom}',
              onTap: () => demandeA(context, p),
              child: Container(
                constraints: const BoxConstraints(minHeight: 42),
                alignment: Alignment.center,
                decoration: BoxDecoration(color: k, borderRadius: BorderRadius.circular(16)),
                child: Text(s.demandee(p.id) ? 'Demande envoyée' : 'Ajouter', style: style(15, 600, fond)),
              ),
            ),
          ),
      ],
    );
  }
}

class _Vocal extends StatefulWidget {
  const _Vocal(this.v, {required this.moi, required this.fond, required this.vif, required this.pied});
  final Vocal v;
  final Widget? pied;
  final bool moi, vif;
  final Color fond;

  @override
  State<_Vocal> createState() => _VocalState();
}

class _VocalState extends State<_Vocal> {
  static const _pas = Duration(milliseconds: 60);

  /// Un seul vocal se lit à la fois.
  static final _enCours = ValueNotifier<Object?>(null);
  var _place = Duration.zero, _ecrit = false, _vitesse = 1.0;
  Timer? _temps;
  late final _s = Donnees.lis(context);

  /// L'app quittée, plus rien ne se lit.
  late final _vie = AppLifecycleListener(onHide: () => _temps == null ? null : _bascule());

  @override
  void initState() {
    super.initState();
    _vie;
    _enCours.addListener(_cede);
  }

  @override
  void dispose() {
    if (_temps != null) _s.arreteVocal();
    _vie.dispose();
    _temps?.cancel();
    _enCours.removeListener(_cede);
    super.dispose();
  }

  void _cede() {
    if (_temps == null || _enCours.value == this) return;
    _arrete();
    setState(() {});
  }

  void _arrete() {
    _temps?.cancel();
    _temps = null;
  }

  void _bascule() {
    if (_temps == null) return unawaited(_joue());
    _s.arreteVocal();
    setState(_arrete);
  }

  Future<void> _joue() async {
    _enCours.value = this;
    final lu = await _s.joueVocal(widget.v, _place, _vitesse);
    if (!mounted || _enCours.value != this) return;
    if (!lu) return dit(context, 'Vocal non lu, à refaire', icone: 'x-circle');
    _arrete();
    _temps = Timer.periodic(_pas, (_) => _va(_place + _pas * _vitesse));
    setState(() {});
  }

  /// D'un autre endroit, ou à une autre vitesse.
  void _reprends() => _temps == null ? null : _joue();

  void _va(Duration d) => setState(() {
    _place = Duration(milliseconds: d.inMilliseconds.clamp(0, widget.v.duree.inMilliseconds));
    if (_place < widget.v.duree) return;
    _arrete();
    _place = Duration.zero;
  });

  @override
  Widget build(BuildContext context) {
    final k = encreDe(context);
    final w = widget, joue = _temps != null, ouvert = joue || _place > Duration.zero;
    return SizedBox(
      width: 236,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (w.v.repondeur)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                spacing: 7,
                children: [
                  Ic('voicemail', taille: 20, couleur: k),
                  Expanded(child: Text(w.v.nom.isEmpty ? 'Répondeur' : w.v.nom, style: style(15.5, 650))),
                  Text(
                    '${w.v.duree.inMinutes}:${'${w.v.duree.inSeconds % 60}'.padLeft(2, '0')}',
                    style: style(14, 450),
                  ),
                ],
              ),
            )
          else if (w.v.nom.isNotEmpty)
            Text(w.v.nom, style: style(15, 600)),
          Row(
            children: [
              Touche(
                nom: joue ? 'Pause' : 'Écouter',
                onTap: w.vif ? _bascule : null,
                retrait: .92,
                child: Container(
                  width: 42,
                  height: 42,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: w.moi ? k.withValues(alpha: 0.18) : k,
                    border: w.moi ? Border.all(color: k.withValues(alpha: 0.82), width: 1.5) : null,
                    shape: BoxShape.circle,
                  ),
                  child: Ic(joue ? 'pause!' : 'play!', taille: 21, couleur: w.moi ? k : w.fond),
                ),
              ),
              const SizedBox(width: 11),
              Expanded(
                child: Onde(
                  w.v.onde,
                  part: _place.inMilliseconds / max(1, w.v.duree.inMilliseconds),
                  plein: k,
                  vide: k.withValues(alpha: 0.28),
                  onVa: w.vif
                      ? (p) {
                          _va(w.v.duree * p);
                          _reprends();
                        }
                      : null,
                ),
              ),
              if (ouvert) ...[
                const SizedBox(width: 11),
                Touche(
                  nom: 'Vitesse',
                  onTap: () {
                    setState(() => _vitesse = _vitesse == 2 ? 1 : _vitesse + .5);
                    _reprends();
                  },
                  child: Container(
                    width: 42,
                    height: 26,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: k.withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(
                      '${_vitesse == 1.5 ? '1,5' : _vitesse.round()}×',
                      textScaler: TextScaler.noScaling,
                      style: style(13, 700),
                    ),
                  ),
                ),
              ],
            ],
          ),
          if (_ecrit)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(fine(w.v.texte), style: style(15.5, 400)),
            ),
          if (w.v.change)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Row(
                spacing: 6,
                children: [
                  Ic('user-sound', taille: 16, couleur: k),
                  Flexible(child: Text('Voix modifiée', style: style(13.5, 500))),
                ],
              ),
            ),
          Padding(
            padding: const EdgeInsets.only(top: 1),
            child: Row(
              children: [
                if (w.v.texte.isNotEmpty && !w.moi)
                  Transform.translate(
                    offset: const Offset(-2, -1),
                    child: Touche(
                      nom: _ecrit ? 'Cacher le texte' : 'Lire le vocal en texte',
                      onTap: () => setState(() => _ecrit = !_ecrit),
                      child: Container(
                        height: 22,
                        padding: const EdgeInsets.all(2),
                        decoration: BoxDecoration(
                          color: k.withValues(alpha: 0.16),
                          borderRadius: BorderRadius.circular(11),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            for (final (t, oui) in [('Voix', !_ecrit), ('Texte', _ecrit)])
                              Container(
                                height: 18,
                                padding: const EdgeInsets.symmetric(horizontal: 8),
                                alignment: Alignment.center,
                                decoration: BoxDecoration(
                                  color: oui ? k : null,
                                  borderRadius: BorderRadius.circular(9),
                                ),
                                child: Text(
                                  t,
                                  textScaler: TextScaler.noScaling,
                                  style: style(
                                    11.5,
                                    oui ? 700 : 600,
                                    oui ? w.fond : k.withValues(alpha: 0.80),
                                    .115,
                                  ).copyWith(height: 1),
                                ),
                              ),
                          ],
                        ),
                      ),
                    ),
                  ),
                const Spacer(),
                if (w.pied case final p?) Transform.translate(offset: const Offset(7, 1), child: p),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Une nouvelle de l'app, au milieu du fil.
class BulleAvis extends StatelessWidget {
  const BulleAvis(this.a, {super.key, required this.heure, required this.onGeste, required this.onEfface});
  final Avis a;
  final DateTime heure;
  final VoidCallback onGeste, onEfface;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context);
    return Container(
      margin: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
      padding: const EdgeInsets.fromLTRB(8, 7, 6, 7),
      constraints: const BoxConstraints(minHeight: 46),
      decoration: BoxDecoration(color: melange(c.gris, c.carte, .09), borderRadius: BorderRadius.circular(19)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 32,
            height: 32,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: c.gris.withValues(alpha: .17), shape: BoxShape.circle),
            child: Ic(a.icone, taille: 18, couleur: c.gris),
          ),
          const SizedBox(width: 11),
          Flexible(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(a.texte, style: style(15, 650, c.encre).copyWith(height: 1.3)),
                if (a.detail.isNotEmpty) Text(a.detail, style: style(13, 500, c.gris, .1).copyWith(height: 1.3)),
              ],
            ),
          ),
          // En bas à droite, comme partout ; un détail prend sa place.
          if (a.geste.isEmpty && a.detail.isEmpty)
            Padding(padding: const EdgeInsets.only(left: 8, top: 12), child: Heure(hm(heure))),
          if (a.geste.isNotEmpty)
            Touche(
              onTap: onGeste,
              child: Container(
                height: 44,
                alignment: Alignment.center,
                padding: const EdgeInsets.only(left: 12),
                child: Text(a.geste, style: style(15, 650, c.action)),
              ),
            ),
          Touche(
            nom: 'Effacer cette information',
            onTap: onEfface,
            child: SizedBox(
              width: 38,
              height: 36,
              child: Center(child: Ic('x', taille: 15, couleur: c.gris)),
            ),
          ),
        ],
      ),
    );
  }
}
