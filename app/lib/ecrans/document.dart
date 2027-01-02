import 'dart:math';

import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/composants.dart';
import '../commun/decompte.dart';
import '../commun/demande.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import '../theme/trace.dart';
import 'relecture.dart';
import 'vision.dart';

const _blanc = Color(0xFFFFFFFF);

/// Choisit un document, le montre, puis l'envoie, à garder ou à voir une seule fois.
Future<void> envoieDocument(BuildContext context, Discussion d) async {
  final s = Donnees.lis(context), x = await s.choisisDocument();
  if (x == null || !context.mounted || _tropGros(context, x)) return;
  final parti = await _relis(context, x);
  if (parti != null) s.ecris(d.id, parti);
}

/// Le document tel qu'il part, une fois montré ; une photo ou une vidéo qui dit où elle a été prise demande d'abord
/// si son lieu part avec elle. Rien : abandon.
Future<Document?> _relis(BuildContext context, Document x) {
  final s = Donnees.lis(context), pages = s.pages(x);
  return feuille<Document>(
    context,
    titre: switch (x.situe) {
      null => 'Envoyer un document',
      Situe.photo => 'Cette photo dit où elle a été prise',
      Situe.film => 'Cette vidéo dit où elle a été prise',
    },
    info: x.situe != null
        ? null
        : const [
            ('file', '2 Go au plus,', 'à deux ou dans un groupe de 10'),
            ('users', 'Groupe plus grand\u202F:', '50 Mo au plus'),
            ('hourglass-medium', 'Un gros fichier', 'attend 6 heures, un seul à la fois'),
          ],
    contenu: (f) {
      final c = Th.of(f);
      void part(Document x) => Navigator.of(f).pop(x);
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 16,
        children: [
          AOuvrir(
            nom: x.nom,
            onOuvre: () => voisDocument(f, pages, x.nom, avant: true),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 22, 16, 16),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  FutureBuilder(
                    future: pages,
                    builder: (_, r) => r.data?.firstOrNull == null
                        ? SizedBox(
                            height: 90,
                            child: Center(
                              child: Duo(
                                switch (x.situe) {
                                  null => 'file-pdf',
                                  Situe.photo => 'image',
                                  Situe.film => 'video-camera',
                                },
                                taille: 58,
                                couleur: c.action,
                              ),
                            ),
                          )
                        : DecoratedBox(
                            decoration: const BoxDecoration(
                              boxShadow: [BoxShadow(color: Color(0x240B1A33), blurRadius: 26, offset: Offset(0, 10))],
                            ),
                            child: ClipRRect(
                              borderRadius: BorderRadius.circular(7),
                              child: Image.memory(r.data!.first, width: 128, excludeFromSemantics: true),
                            ),
                          ),
                  ),
                  const SizedBox(height: 14),
                  Text(
                    x.nom,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    textAlign: TextAlign.center,
                    style: style(17, 600, c.encre).copyWith(height: 1.3),
                  ),
                  Text(enOctets(x.octets), style: style(14, 400, c.gris).copyWith(height: 1.3)),
                ],
              ),
            ),
          ),
          if (x.situe == null)
            Envois(
              onUneFois: s.sait(Fonction.vueUnique) ? () => part(x.avec(vueUnique: true)) : null,
              onEnvoie: () => part(x),
            )
          else ...[
            Gros('Envoyer sans le lieu', onTap: () => part(x.avec(sansLieu: true))),
            Gros('Envoyer tel quel', genre: Genre.doux, onTap: () => part(x)),
          ],
        ],
      );
    },
  );
}

/// Le fichier repart de ce téléphone, du début ; s'il n'y est plus, on le choisit de nouveau.
Future<void> renvoieGros(BuildContext context, String discussion, String message, String nom) async {
  final s = Donnees.lis(context);
  if (await s.renvoieFichier(discussion, message) || !context.mounted) return;
  await feuille<void>(
    context,
    titre: 'Fichier introuvable',
    contenu: (f) {
      final c = Th.of(f);
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 16,
        children: [
          Center(child: Duo('file', taille: 54, couleur: c.action)),
          Text(
            "$nom n'est plus sur ce téléphone.",
            textAlign: TextAlign.center,
            style: style(16, 450, c.encre).copyWith(height: 1.4),
          ),
          if (s.sait(Fonction.documents))
            Gros(
              'Choisir le fichier',
              onTap: () {
                Navigator.of(f).pop();
                choisisGros(context, discussion, message);
              },
            ),
        ],
      );
    },
  );
}

Future<void> choisisGros(BuildContext context, String discussion, String message) async {
  final s = Donnees.lis(context);
  var x = await s.choisisDocument();
  if (x == null || !context.mounted || _tropGros(context, x)) return;
  if (x.situe != null) x = await _relis(context, x);
  if (x == null) return;
  final parti = await s.renvoieFichier(discussion, message, choisi: x);
  if (!parti && context.mounted) dit(context, 'Pas envoyé', icone: 'x');
}

/// Dit tout de suite ; le moteur refuse de toute façon.
bool _tropGros(BuildContext context, Document x) {
  final trop = x.octets > 2000000000;
  if (trop) dit(context, 'Fichier trop lourd, 2 Go au plus', icone: 'x');
  return trop;
}

/// Fichiers qui lancent ou installent quelque chose, ou ouvrent une page qui peut se faire passer pour une autre.
final _programme = RegExp(
  r'\.(apk|apks|apkm|xapk|htm|html|xhtml|mht|svg|js|exe|msi|bat|cmd|com|scr|vbs|ps1|sh|jar|lnk|iso|dmg|pkg|app|command|'
  r'mobileconfig|docm|xlsm|pptm)$',
  caseSensitive: false,
);

Future<void> telecharge(BuildContext context, String discussion, String message, String nom) async {
  final s = Donnees.lis(context);
  final oui =
      !_programme.hasMatch(nom) ||
      await sur(
        context,
        'Télécharger $nom\u202F?',
        'Ce genre de fichier peut lancer un programme ou ouvrir une fausse page. À ouvrir seulement s\'il était attendu.',
        'Télécharger',
      );
  if (oui) s.telecharge(discussion, message);
}

/// Un document dans le fil : il se télécharge, puis s'ouvre. À vue unique, il ne fait que s'ouvrir.
class CarteDocument extends StatefulWidget {
  const CarteDocument(
    this.x, {
    super.key,
    required this.fond,
    required this.onTelecharge,
    required this.onArrete,
    required this.onOuvre,
    this.onRenvoie,
    this.onChoisit,
  });
  final Document x;
  final Color fond;
  final VoidCallback? onTelecharge, onArrete, onOuvre, onRenvoie;

  /// Rien : la source ne sait pas choisir un fichier.
  final VoidCallback? onChoisit;

  @override
  State<CarteDocument> createState() => _CarteDocumentState();
}

class _CarteDocumentState extends State<CarteDocument> {
  @override
  void didUpdateWidget(CarteDocument o) {
    super.didUpdateWidget(o);
    if (!widget.x.vueUnique || o.x.etat != EtatFichier.arrive || widget.x.etat != EtatFichier.ici) return;
    WidgetsBinding.instance.addPostFrameCallback((_) => mounted ? widget.onOuvre?.call() : null);
  }

  @override
  Widget build(BuildContext context) {
    final k = encreDe(context);
    final CarteDocument(:x, :fond, :onTelecharge, :onArrete, :onOuvre, :onRenvoie, :onChoisit) = widget;
    final bouton = switch (x.etat) {
      EtatFichier.rate => ('arrow-clockwise', 'Réessayer', onTelecharge),
      EtatFichier.aTelecharger when !x.vueUnique => ('download-simple', 'Télécharger', onTelecharge),
      EtatFichier.aTelecharger => (null, 'Ouvrir', onTelecharge),
      EtatFichier.perime || EtatFichier.plein => ('arrow-clockwise', 'Renvoyer', onRenvoie),
      EtatFichier.introuvable when onChoisit != null => ('file', 'Choisir le fichier', onChoisit),
      _ => null,
    };
    final tete = Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: _Tete(x, k, fond, onArrete: onArrete),
    );
    return ConstrainedBox(
      constraints: const BoxConstraints(minWidth: 216),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (x.etat == EtatFichier.ici && x.dossier.isEmpty)
            Touche(nom: 'Ouvrir ${x.nom}', retrait: .985, onTap: onOuvre, child: tete)
          else
            tete,
          if (x.etat == EtatFichier.envoi)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Touche(
                nom: "Annuler l'envoi de ${x.nom}",
                onTap: onArrete,
                child: Container(
                  constraints: const BoxConstraints(minHeight: 44),
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: k.withValues(alpha: .15), borderRadius: BorderRadius.circular(22)),
                  child: Text("Annuler l'envoi", style: style(15, 600, k)),
                ),
              ),
            )
          else if (x.fin case final f? when x.etat == EtatFichier.aTelecharger || x.etat == EtatFichier.attente)
            Padding(
              padding: const EdgeInsets.only(top: 7),
              child: Decompte(
                x.etat == EtatFichier.attente ? "Annuler l'envoi" : 'Télécharger',
                nom: '${x.etat == EtatFichier.attente ? "Annuler l'envoi de" : 'Télécharger'} ${x.nom}',
                icone: x.etat == EtatFichier.attente ? null : 'download-simple',
                fin: f,
                duree: grosFichierGarde,
                onTap: x.etat == EtatFichier.attente ? onArrete : onTelecharge,
                couleur: k,
              ),
            )
          else if (bouton case (final icone, final t, final onTap))
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Touche(
                nom: t == 'Choisir le fichier' ? t : '$t ${x.nom}',
                onTap: onTap,
                child: Container(
                  constraints: const BoxConstraints(minHeight: 44),
                  decoration: BoxDecoration(color: k, borderRadius: BorderRadius.circular(22)),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    spacing: 8,
                    children: [
                      if (icone != null) Ic(icone, taille: 18, couleur: fond),
                      Flexible(
                        child: Text(t, textAlign: TextAlign.center, style: style(15, 600, fond)),
                      ),
                    ],
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Le fichier dans son rond, son nom, son poids, et où il en est.
class _Tete extends StatelessWidget {
  const _Tete(this.x, this.encre, this.fond, {this.onArrete});
  final Document x;
  final Color encre, fond;
  final VoidCallback? onArrete;

  TextSpan get _sous {
    final dit = switch (x.etat) {
      EtatFichier.rate => 'Pas téléchargé',
      EtatFichier.perime => 'Pas téléchargé à temps',
      EtatFichier.introuvable => 'Plus sur ce téléphone',
      EtatFichier.plein => 'En attente de la réception du fichier précédent',
      _ => null,
    };
    if (dit != null) return TextSpan(text: dit);
    final poids = enOctets(x.octets);
    if (x.etat == EtatFichier.arrive || x.etat == EtatFichier.envoi) {
      final [deja, unite] = enOctets((x.octets * x.part).round()).split(' ');
      return TextSpan(
        children: [
          TextSpan(text: deja, style: style(19, 680, encre, -.2)),
          TextSpan(text: '${poids.endsWith(unite) ? '' : ' $unite'} sur ${poids.replaceFirst(' ', '\u00A0')}'),
        ],
      );
    }
    return TextSpan(
      text: x.etat == EtatFichier.attente
          ? 'Pas encore téléchargé'
          : x.dossier.isNotEmpty
          ? '$poids · ${x.dossier}'
          : poids,
    );
  }

  @override
  Widget build(BuildContext context) => Row(
    spacing: 13,
    children: [
      _Rond(x, encre, fond),
      Flexible(
        fit: FlexFit.tight,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              x.nom,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: style(16.5, 700, encre).copyWith(height: 1.3),
            ),
            Text.rich(
              _sous,
              style: style(
                14,
                400,
                encre.withValues(alpha: .8),
              ).copyWith(height: 1.35, fontFeatures: const [FontFeature.tabularFigures()]),
            ),
          ],
        ),
      ),
      if (x.etat == EtatFichier.arrive)
        Touche(
          nom: 'Annuler',
          onTap: onArrete,
          child: SizedBox.square(
            dimension: 40,
            child: Center(child: Ic('x', taille: 18, couleur: encre)),
          ),
        ),
    ],
  );
}

class _Rond extends StatelessWidget {
  const _Rond(this.x, this.encre, this.fond);
  final Document x;
  final Color encre, fond;

  @override
  Widget build(BuildContext context) {
    final point = x.nom.lastIndexOf('.'), ext = point < 0 ? '' : x.nom.substring(point + 1).toUpperCase();
    final recu = x.etat == EtatFichier.ici && x.part == 1;
    return SizedBox.square(
      dimension: 56,
      child: Stack(
        alignment: Alignment.center,
        children: [
          CustomPaint(
            size: const Size.square(56),
            painter: _Anneau(
              encre,
              part: x.etat == EtatFichier.arrive || x.etat == EtatFichier.envoi ? x.part : null,
              perce: recu || x.vueUnique || x.etat == EtatFichier.rate,
            ),
          ),
          CustomPaint(
            size: const Size(29, 36),
            painter: _Feuille(encre),
            child: SizedBox(
              width: 29,
              height: 36,
              child: Align(
                alignment: const Alignment(0, .45),
                child: Text(
                  ext.substring(0, min(4, ext.length)),
                  textScaler: TextScaler.noScaling,
                  style: style(ext.length > 3 ? 7.5 : 9.5, 800, encre, .2),
                ),
              ),
            ),
          ),
          if (x.vueUnique)
            Positioned(right: -1, bottom: -1, child: UneVue(taille: 21, couleur: encre))
          else if (recu || x.etat == EtatFichier.rate)
            Positioned(
              right: -1,
              bottom: -1,
              child: Semantics(
                label: recu ? 'Sur ce téléphone' : 'Échec',
                child: Container(
                  width: 20,
                  height: 20,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: Color(recu ? 0xFF1E9E5A : 0xFFE0404F), shape: BoxShape.circle),
                  child: Ic(recu ? 'check' : 'x', taille: 12, couleur: _blanc),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Le rond, échancré autour de sa pastille, et l'avancée du téléchargement.
class _Anneau extends CustomPainter {
  _Anneau(this.encre, {required this.part, required this.perce});
  final Color encre;
  final double? part;
  final bool perce;

  @override
  void paint(Canvas z, Size t) {
    var p = Path()..addOval(Offset.zero & t);
    if (perce) {
      p = Path.combine(
        PathOperation.difference,
        p,
        Path()..addOval(Rect.fromCircle(center: const Offset(47, 47), radius: 12.5)),
      );
    }
    z.drawPath(p, Paint()..color = encre.withValues(alpha: .15));
    if (part case final a?) {
      final r = (Offset.zero & t).deflate(1.6);
      final trait = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 3.2
        ..color = encre.withValues(alpha: .22);
      z
        ..drawOval(r, trait)
        ..drawArc(r, -pi / 2, 2 * pi * a, false, trait..color = encre);
    }
  }

  @override
  bool shouldRepaint(_Anneau o) => o.part != part || o.encre != encre || o.perce != perce;
}

class _Feuille extends CustomPainter {
  _Feuille(this.encre);
  final Color encre;
  static final _trace = lisTrace(
    'M20 1.5H6A4.5 4.5 0 0 0 1.5 6v28A4.5 4.5 0 0 0 6 38.5h20a4.5 4.5 0 0 0 4.5-4.5V12ZM20 1.5V8a4 4 0 0 0 4 4h6.5',
  );

  @override
  void paint(Canvas z, Size t) => z
    ..scale(t.width / 32)
    ..drawPath(
      _trace,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.9
        ..strokeJoin = StrokeJoin.round
        ..color = encre,
    );

  @override
  bool shouldRepaint(_Feuille o) => o.encre != encre;
}
