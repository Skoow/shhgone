import 'package:flutter/semantics.dart';
import 'package:flutter/widgets.dart';

import '../commun/anneau.dart';
import '../commun/annonce.dart';
import '../commun/avatar.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/demande.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

const _blanc = Color(0xFFFFFFFF);

/// Le jaune n'y est pas : il est réservé aux informations de l'app.
const _palette = [
  ('Bleu', 0xFF2563D9),
  ('Vert', 0xFF0B8457),
  ('Orange', 0xFFDB4A12),
  ('Violet', 0xFF6C4FE0),
  ('Framboise', 0xFFB83A80),
  ('Turquoise', 0xFF0B7A75),
  ('Rouge', 0xFFC62F45),
  ('Gris', 0xFF5B6475),
];

Future<void> mesIdentites(BuildContext context) => feuille(
  context,
  titre: 'Mes identités',
  info: const [
    ('users', 'Séparées :', 'noms, contacts et discussions'),
    ('eye-slash', 'Les autres', "ne voient pas qu'elles sont à la même personne"),
    ('timer', 'Jetable :', 'une à la fois, pour une soirée ou une vente'),
  ],
  contenu: (_) => _Identites(context),
);

class _Identites extends StatefulWidget {
  const _Identites(this.dessous);

  /// L'écran sous la feuille, pour ce qui s'ouvre une fois celle-ci fermée.
  final BuildContext dessous;
  @override
  State<_Identites> createState() => _IdentitesState();
}

class _IdentitesState extends State<_Identites> {
  /// Celle dont les actions sont découvertes, celle dont on choisit la couleur.
  String? _ouverte, _colore;

  Future<void> _supprime(Identite i) async {
    final s = Donnees.lis(context);
    final oui = await sur(
      context,
      'Supprimer cette identité\u202F?',
      'Ses discussions et son nom de compte sont effacés, sur ce téléphone et sur le serveur.',
      'Supprimer',
    );
    if (oui) s.supprimeIdentite(i.personne.compte);
  }

  void _cree({required bool jetable}) {
    Navigator.of(context).pop();
    feuille<void>(
      widget.dessous,
      titre: jetable ? 'Identité jetable' : 'Nouvelle identité',
      contenu: (_) => _Nouvelle(jetable: jetable),
    );
  }

  List<ActeDevoile> _actes(Identite i, {required bool premiere}) {
    final s = Donnees.lis(context), compte = i.personne.compte;
    const gris = Color(0xFF5D6675);
    return [
      if (premiere)
        i.silence == null
            ? ('moon', 'Ne pas déranger', gris, () => _calme(context))
            : ('bell', 'Arrêter', gris, () => s.silence(null))
      else
        i.horsLigne
            ? ('broadcast', 'En ligne', gris, () => s.metsHorsLigne(compte, false))
            : (
                'wifi-slash',
                'Hors ligne',
                gris,
                () async {
                  if (!await s.metsHorsLigne(compte, true) || !mounted) return;
                  dit(context, 'Messages conservés 7 jours, puis supprimés', icone: 'wifi-slash');
                },
              ),
      if (!premiere) ('trash', 'Supprimer', const Color(0xFFD42C47), () => _supprime(i)),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), l = s.identites;
    final jetable = s.peutCreer(jetable: true), fixe = s.peutCreer(jetable: false);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final (n, i) in l.indexed) ...[
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Devoile(
              ouvert: _ouverte == i.personne.compte,
              onOuvre: (oui) => setState(() => _ouverte = oui ? i.personne.compte : null),
              actes: _actes(i, premiere: n == 0),
              child: _Carte(
                i,
                ici: i.personne.id == s.moi.id,
                maintenant: s.maintenant,
                onTap: () {
                  Navigator.of(context).pop();
                  s.choisisIdentite(i.personne.compte);
                },
                onCouleur: () => setState(() => _colore = _colore == i.personne.compte ? null : i.personne.compte),
                onProlonge: i.prolongee < Identite.prolongations && (i.fin?.isAfter(s.maintenant) ?? false)
                    ? () => s.prolongeIdentite(i.personne.compte)
                    : null,
              ),
            ),
          ),
          if (_colore == i.personne.compte)
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 4, 4, 14),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  for (final (nom, c) in _palette)
                    Flexible(
                      child: FittedBox(
                        child: Touche(
                          nom: nom,
                          choisi: c == i.couleur,
                          retrait: .9,
                          onTap: () {
                            final autre = l.where((x) => x != i && x.couleur == c).firstOrNull;
                            if (autre != null) s.couleurIdentite(autre.personne.compte, i.couleur);
                            s.couleurIdentite(i.personne.compte, c);
                            setState(() => _colore = null);
                          },
                          child: Container(
                            padding: const EdgeInsets.all(3),
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              border: Border.all(color: c == i.couleur ? Color(c) : const Color(0x00000000), width: 2),
                            ),
                            child: _Pastille(c, 26),
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
        ],
        if (jetable || fixe)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Row(
              spacing: 10,
              children: [
                if (fixe) Expanded(child: Gros('Nouvelle fixe', onTap: () => _cree(jetable: false))),
                if (jetable)
                  Expanded(
                    child: Gros('Nouvelle jetable', genre: Genre.doux, onTap: () => _cree(jetable: true)),
                  ),
              ],
            ),
          ),
      ],
    );
  }
}

class _Pastille extends StatelessWidget {
  const _Pastille(this.couleur, this.taille, {this.nombre = 0});
  final int couleur, nombre;
  final double taille;

  @override
  Widget build(BuildContext context) => Container(
    width: taille,
    height: taille,
    alignment: Alignment.center,
    decoration: BoxDecoration(color: Color(couleur), shape: BoxShape.circle),
    child: nombre == 0
        ? null
        : Text(
            nombre > 99 ? '99+' : '$nombre',
            textScaler: TextScaler.noScaling,
            style: style(nombre > 99 ? 11 : 14, 700, _blanc),
          ),
  );
}

class _Carte extends StatelessWidget {
  const _Carte(
    this.i, {
    required this.ici,
    required this.maintenant,
    required this.onTap,
    required this.onCouleur,
    required this.onProlonge,
  });
  final Identite i;
  final bool ici;
  final DateTime maintenant;
  final VoidCallback onTap, onCouleur;
  final VoidCallback? onProlonge;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), p = i.personne, fin = i.fin?.difference(maintenant);
    final (mode, icone, ton) = i.silence != null
        ? ('Ne pas déranger', 'moon', const Color(0xFF5B4BD6))
        : i.horsLigne
        ? ('Hors ligne', 'wifi-slash', const Color(0xFF5D6675))
        : ('En ligne', null, null);
    final gris = style(14, 400, c.gris).copyWith(height: 1.3);
    return Container(
      decoration: BoxDecoration(
        color: c.carte,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: ici ? c.action : const Color(0x00000000), width: 2),
      ),
      padding: const EdgeInsets.fromLTRB(8, 7, 2, 7),
      child: _avecVie(
        c,
        fin,
        Row(
          children: [
            Expanded(
              child: Touche(
                nom: '${p.nom}, $mode',
                choisi: ici,
                retrait: .985,
                onTap: onTap,
                child: Row(
                  spacing: 12,
                  children: [
                    Opacity(opacity: i.horsLigne ? .45 : 1, child: _Photo(i, fin)),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            spacing: 8,
                            children: [
                              Flexible(
                                child: Text(
                                  p.nom,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: style(16.5, 600, c.encre).copyWith(height: 1.3),
                                ),
                              ),
                              Container(
                                width: 22,
                                height: 22,
                                alignment: Alignment.center,
                                decoration: BoxDecoration(
                                  color: ton ?? const Color(0x2E1D9A63),
                                  shape: BoxShape.circle,
                                ),
                                child: icone == null
                                    ? const _Pastille(0xFF1D9A63, 8)
                                    : Ic(icone, taille: 14, couleur: _blanc),
                              ),
                            ],
                          ),
                          Text('@${p.compte}', style: gris),
                          Text(switch (i.silence) {
                            null => i.horsLigne ? mode : i.etiquette,
                            final t when t == Identite.toujours => mode,
                            final t => "Silence jusqu'à ${hm(t)}",
                          }, style: gris),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
            Touche(
              nom:
                  '${i.nonLus > 0 ? '${i.nonLus} non lu${i.nonLus > 1 ? 's' : ''}. ' : ''}'
                  'Changer la couleur de ${p.nom}',
              onTap: onCouleur,
              child: Padding(
                padding: const EdgeInsets.all(10),
                child: _Pastille(i.couleur, 30, nombre: i.horsLigne ? 0 : i.nonLus),
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Jetable : ses semaines, le temps qui reste, et de quoi la prolonger.
  Widget _avecVie(Couleurs c, Duration? fin, Widget ligne) {
    if (fin == null) return ligne;
    final semaine = Identite.semaine.inMinutes, passe = (i.prolongee + 1) * semaine - fin.inMinutes;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ligne,
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 18, 0),
          child: Semantics(
            label: i.prolongee == 0 ? 'Pas encore prolongée' : 'Prolongée',
            child: Row(
              spacing: 4,
              children: [
                for (var n = 0; n <= Identite.prolongations; n++)
                  Expanded(
                    child: Container(
                      height: 6,
                      alignment: Alignment.centerLeft,
                      decoration: BoxDecoration(
                        color: n > i.prolongee ? null : c.action.withValues(alpha: .2),
                        border: n > i.prolongee ? Border.all(color: c.encre.withValues(alpha: .22), width: 1.5) : null,
                        borderRadius: BorderRadius.circular(3),
                      ),
                      child: n > i.prolongee
                          ? null
                          : FractionallySizedBox(
                              widthFactor: (((n + 1) * semaine - passe) / semaine).clamp(0.0, 1.0),
                              child: DecoratedBox(
                                decoration: BoxDecoration(color: c.action, borderRadius: BorderRadius.circular(3)),
                                child: const SizedBox.expand(),
                              ),
                            ),
                    ),
                  ),
              ],
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 4, 12, 4),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  fin <= Duration.zero
                      ? 'Terminée, bientôt supprimée'
                      : 'Encore ${rebours(fin)}${onProlonge == null ? ', puis supprimée' : ''}',
                  style: style(14, 500, c.gris),
                ),
              ),
              if (onProlonge != null)
                Touche(
                  nom: 'Prolonger de 7 jours',
                  onTap: onProlonge,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Container(
                      height: 36,
                      padding: const EdgeInsets.only(left: 10, right: 14),
                      decoration: BoxDecoration(
                        color: c.action.withValues(alpha: .13),
                        borderRadius: BorderRadius.circular(18),
                      ),
                      child: Row(
                        spacing: 5,
                        children: [
                          Ic('plus', taille: 15, couleur: c.action),
                          Text('7 jours', style: style(14, 600, c.action)),
                        ],
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

/// Ma photo, cerclée de la couleur de l'identité ; jetable, le cercle se vide et dit le temps qui reste.
class _Photo extends StatelessWidget {
  const _Photo(this.i, this.fin);
  final Identite i;
  final Duration? fin;

  @override
  Widget build(BuildContext context) {
    final fin = this.fin;
    return SizedBox.square(
      dimension: 62,
      child: Stack(
        alignment: Alignment.center,
        clipBehavior: Clip.none,
        children: [
          Positioned.fill(
            child: CustomPaint(
              painter: ContourTemps(
                fin == null || i.vie == null ? 1 : fin.inMinutes / i.vie!.inMinutes,
                Color(i.couleur),
                trait: 2.4,
                rayon: 22,
                change: false,
              ),
            ),
          ),
          Avatar(i.personne, taille: 54, bouclier: false, jeton: false),
        ],
      ),
    );
  }
}

typedef ActeDevoile = (String icone, String nom, Color fond, VoidCallback fait);

/// Une ligne qu'on glisse vers la gauche, ou qu'on tient, pour découvrir ses actions ; on touche ensuite.
class Devoile extends StatefulWidget {
  const Devoile({
    super.key,
    required this.ouvert,
    required this.onOuvre,
    required this.actes,
    this.appuiLong = true,
    this.marge = EdgeInsets.zero,
    required this.child,
  });
  final bool ouvert;
  final ValueChanged<bool> onOuvre;
  final List<ActeDevoile> actes;

  /// Tenir la ligne la découvre aussi ; faux si la ligne a déjà son propre appui long.
  final bool appuiLong;

  /// Celle de la ligne dans sa place, que les boutons suivent.
  final EdgeInsets marge;
  final Widget child;

  @override
  State<Devoile> createState() => _DevoileState();
}

class _DevoileState extends State<Devoile> with SingleTickerProviderStateMixin {
  static const _large = 82.0;
  late final _x = AnimationController(vsync: this, duration: t3);
  double get _tout => _large * widget.actes.length;

  @override
  void didUpdateWidget(Devoile o) {
    super.didUpdateWidget(o);
    if (o.ouvert != widget.ouvert) _va();
  }

  @override
  void dispose() {
    _x.dispose();
    super.dispose();
  }

  void _va() => _x.animateTo(widget.ouvert ? 1 : 0, curve: vite);

  void _lache(DragEndDetails d) {
    final v = d.primaryVelocity ?? 0, oui = v.abs() > 300 ? v < 0 : _x.value > .5;
    if (oui == widget.ouvert) return _va();
    widget.onOuvre(oui);
  }

  @override
  Widget build(BuildContext context) => widget.actes.isEmpty
      ? widget.child
      : Semantics(
          container: true,
          customSemanticsActions: {for (final (_, nom, _, f) in widget.actes) CustomSemanticsAction(label: nom): f},
          child: GestureDetector(
            excludeFromSemantics: true,
            onHorizontalDragUpdate: (d) => _x.value -= d.primaryDelta! / _tout,
            onHorizontalDragEnd: _lache,
            onLongPress: widget.appuiLong ? () => widget.onOuvre(true) : null,
            child: ClipRRect(
              borderRadius: BorderRadius.circular(20),
              child: Stack(
                children: [
                  Positioned(
                    top: widget.marge.top,
                    right: widget.marge.right,
                    bottom: widget.marge.bottom,
                    child: AnimatedBuilder(
                      animation: _x,
                      // Fermée, la ligne n'a pas de boutons : ni à construire, ni à trouver.
                      builder: (_, _) => _x.value == 0
                          ? const SizedBox()
                          : Transform.translate(
                              offset: Offset((_tout + widget.marge.right) * (1 - _x.value), 0),
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  for (final (icone, nom, fond, f) in widget.actes)
                                    Padding(
                                      padding: const EdgeInsets.only(left: 6),
                                      child: Touche(
                                        nom: nom,
                                        onTap: () {
                                          widget.onOuvre(false);
                                          f();
                                        },
                                        child: Container(
                                          width: _large - 6,
                                          padding: const EdgeInsets.symmetric(horizontal: 3),
                                          decoration: BoxDecoration(
                                            color: fond,
                                            borderRadius: BorderRadius.circular(18),
                                          ),
                                          child: Column(
                                            mainAxisAlignment: MainAxisAlignment.center,
                                            spacing: 5,
                                            children: [
                                              Ic(icone, taille: 20, couleur: _blanc),
                                              Text(
                                                nom,
                                                maxLines: 2,
                                                textAlign: TextAlign.center,
                                                textScaler: MediaQuery.textScalerOf(context).clamp(maxScaleFactor: 1.1),
                                                style: style(12.5, 600, _blanc).copyWith(height: 1.15),
                                              ),
                                            ],
                                          ),
                                        ),
                                      ),
                                    ),
                                ],
                              ),
                            ),
                    ),
                  ),
                  AnimatedBuilder(
                    animation: _x,
                    builder: (_, l) => Transform.translate(offset: Offset(-_tout * _x.value, 0), child: l),
                    child: widget.child,
                  ),
                ],
              ),
            ),
          ),
        );
}

Future<void> _calme(BuildContext context) => feuille(
  context,
  titre: 'Ne pas déranger',
  contenu: (f) {
    final s = Donnees.lis(f);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          "Les messages arrivent sans son ni notification. Les alertes importantes restent actives\u202F: appel à l'aide, "
          'Famille, sécurité du compte.',
          style: style(15.5, 400, Th.of(f).gris).copyWith(height: 1.45),
        ),
        const SizedBox(height: 6),
        for (final (t, h) in const [('1 h', 1), ('8 h', 8), ("Jusqu'à désactivation", 0)])
          Geste(
            t,
            onTap: () {
              Navigator.of(f).pop();
              s.silence(h == 0 ? Identite.toujours : s.maintenant.add(Duration(hours: h)));
            },
          ),
      ],
    );
  },
);

class _Nouvelle extends StatefulWidget {
  const _Nouvelle({required this.jetable});
  final bool jetable;
  @override
  State<_Nouvelle> createState() => _NouvelleState();
}

class _NouvelleState extends State<_Nouvelle> {
  final _nom = TextEditingController();
  var _attend = false;

  @override
  void dispose() {
    _nom.dispose();
    super.dispose();
  }

  Future<void> _cree(String nom) async {
    setState(() => _attend = true);
    final faite = await Donnees.lis(context).creeIdentite(nom, vie: widget.jetable ? Identite.semaine : null);
    if (!mounted) return;
    faite ? Navigator.of(context).pop() : setState(() => _attend = false);
  }

  @override
  Widget build(BuildContext context) {
    final libre = Donnees.of(context).peutCreer(jetable: widget.jetable);
    final nom = _nom.text.trim();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Case(
          child: Champ(
            texte: _nom,
            indice: widget.jetable ? 'À quoi sert-elle\u202F?' : 'Nom affiché',
            max: 40,
            onChanged: (_) => setState(() {}),
          ),
        ),
        if (widget.jetable)
          const Padding(
            padding: EdgeInsets.only(top: 14),
            child: Idees([
              ('timer', '7 jours,', 'puis tout est supprimé'),
              ('plus', 'Prolongeable', 'une fois, 14 jours au plus'),
            ]),
          ),
        const SizedBox(height: 18),
        Gros('Créer', onTap: nom.isEmpty || _attend || !libre ? null : () => _cree(nom)),
      ],
    );
  }
}
