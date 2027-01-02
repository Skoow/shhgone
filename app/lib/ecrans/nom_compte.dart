import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../commun/annonce.dart';
import '../commun/champ.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

class ChangeCompte extends StatefulWidget {
  const ChangeCompte({super.key});
  @override
  State<ChangeCompte> createState() => _ChangeCompteState();
}

class _ChangeCompteState extends State<ChangeCompte> {
  late final _s = Donnees.lis(context);
  late final _texte = TextEditingController(text: _s.moi.compte);
  var _refuse = false, _attend = false;

  @override
  void dispose() {
    _texte.dispose();
    super.dispose();
  }

  Future<void> _change() async {
    setState(() => _attend = true);
    final oui = await _s.changeCompte(_texte.text);
    if (!mounted) return;
    if (oui) return Navigator.of(context).pop();
    final libre = await _s.compteLibre(_texte.text);
    if (!mounted) return;
    setState(() {
      _refuse = libre == false;
      _attend = false;
    });
    if (!_refuse) dit(context, libre == null ? 'Pas de réseau' : 'Nom non changé, à refaire', icone: 'x');
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      CaseCompte(_texte, ici: _s.moi.compte, refuse: _refuse, onChanged: () => setState(() => _refuse = false)),
      const SizedBox(height: 18),
      Gros(
        'Changer',
        onTap: _attend || _refuse || _texte.text == _s.moi.compte || !compteValable(_texte.text) ? null : _change,
      ),
    ],
  );
}

/// La forme d'un nom de compte ; le serveur reste seul juge.
bool compteValable(String t) => RegExp(r'^[a-zA-Z0-9][a-zA-Z0-9_]{2,23}$').hasMatch(t);

/// Le champ d'un nom de compte : ce qui est permis, et si le nom convient.
class CaseCompte extends StatelessWidget {
  const CaseCompte(this.texte, {super.key, required this.onChanged, this.refuse = false, this.ici, this.fond});
  final TextEditingController texte;
  final VoidCallback onChanged;
  final bool refuse;

  /// Le nom actuel, ni bon ni mauvais.
  final String? ici;
  final Color? fond;

  static final _touches = [
    ('a\u2009–\u2009z', RegExp('[a-z]')),
    ('A\u2009–\u2009Z', RegExp('[A-Z]')),
    ('0\u2009–\u20099', RegExp('[0-9]')),
    ('_', RegExp('_')),
  ];

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), t = texte.text, souligne = t.startsWith('_');
    final faux = refuse || souligne, bon = !faux && t != ici && compteValable(t);
    final rouge = Color(c.nuit ? 0xFFFF8A80 : 0xFFB3261E), vert = Color(c.nuit ? 0xFF5FD3A2 : 0xFF0B7A53);
    final ton = faux ? rouge : vert;
    return Column(
      children: [
        Container(
          constraints: const BoxConstraints(minHeight: 68),
          foregroundDecoration: BoxDecoration(
            borderRadius: BorderRadius.circular(22),
            border: Border.all(color: c.action, width: 2),
          ),
          decoration: BoxDecoration(color: fond ?? c.creux, borderRadius: BorderRadius.circular(22)),
          clipBehavior: Clip.antiAlias,
          child: IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Container(
                  width: 54,
                  alignment: Alignment.center,
                  color: c.action.withValues(alpha: .09),
                  child: Text('@', style: style(21, 600, c.action)),
                ),
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(14, 9, 8, 9),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Semantics(
                          liveRegion: true,
                          child: Text(
                            refuse
                                ? 'Déjà pris'
                                : souligne
                                ? 'Pas de _ au début'
                                : '3 à 24 caractères',
                            style: style(13, 560, faux ? rouge : c.gris).copyWith(height: 1.23),
                          ),
                        ),
                        Champ(
                          texte: texte,
                          indice: 'nom',
                          nom: 'Nom de compte',
                          taille: 21,
                          graisse: 620,
                          suggestions: false,
                          filtres: [
                            FilteringTextInputFormatter.allow(RegExp('[a-zA-Z0-9_]')),
                            LengthLimitingTextInputFormatter(24),
                          ],
                          onChanged: (_) => onChanged(),
                        ),
                      ],
                    ),
                  ),
                ),
                AnimatedContainer(
                  duration: t3,
                  curve: vite,
                  width: bon || faux ? 58 : 0,
                  color: ton.withValues(alpha: .14),
                  child: bon || faux ? Center(child: Ic(bon ? 'check' : 'x', couleur: ton)) : null,
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 13),
        ExcludeSemantics(
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            spacing: 7,
            children: [
              for (final (nom, m) in _touches)
                _Signe(nom, sert: t.contains(m) ? (nom == '_' && souligne ? rouge : c.action) : null),
            ],
          ),
        ),
        const SizedBox(height: 4),
      ],
    );
  }
}

/// Une touche de clavier, enfoncée quand le nom s'en sert.
class _Signe extends StatelessWidget {
  const _Signe(this.nom, {this.sert});
  final String nom;
  final Color? sert;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), fond = Color(c.nuit ? 0xFF3A3C44 : 0xFFFFFFFF), s = sert;
    return AnimatedContainer(
      duration: t2,
      height: 34,
      constraints: const BoxConstraints(minWidth: 36),
      padding: const EdgeInsets.symmetric(horizontal: 10),
      transform: Matrix4.translationValues(0, s == null ? 0 : 1.5, 0),
      decoration: BoxDecoration(
        color: s == null ? fond : Color.lerp(fond, s, .13),
        borderRadius: BorderRadius.circular(9),
        border: Border.all(color: s?.withValues(alpha: .4) ?? const Color(0x1F14182B), width: s == null ? .5 : 1),
        boxShadow: s == null ? const [BoxShadow(color: Color(0x3814182B), offset: Offset(0, 1.5))] : null,
      ),
      child: Center(
        widthFactor: 1,
        child: Text(nom, textScaler: TextScaler.noScaling, style: style(15.5, 560, s ?? c.gris).copyWith(height: 1)),
      ),
    );
  }
}
