import 'package:flutter/widgets.dart';

import '../modele/reglages.dart';
import '../theme/couleurs.dart';
import 'annonce.dart';
import 'champ.dart';
import 'composants.dart';
import 'donnees.dart';
import 'feuille.dart';
import 'page.dart';

void _tenue(BuildContext context) => dit(context, 'Verrouillé par le mode strict', icone: 'eye-slash');

/// Un réglage oui ou non. En mode strict, ce qu'il tient se grise et dit pourquoi.
class LigneCle extends StatelessWidget {
  const LigneCle(this.cle, {super.key});
  final Cle cle;

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), r = s.reglages;
    return Ligne(
      cle.icone,
      cle.titre,
      info: cle.info,
      coche: r.actif(cle),
      tenue: r.tenu(cle),
      onTap: () => r.tenu(cle) ? _tenue(context) : s.regle(r.bascule(cle)),
    );
  }
}

/// Un réglage à plusieurs valeurs, choisies dans une feuille.
class LigneChoix extends StatelessWidget {
  const LigneChoix(this.choix, {super.key, this.info = false});
  final Choix choix;

  /// L'explication se lit aussi sur la ligne.
  final bool info;

  @override
  Widget build(BuildContext context) {
    final r = Donnees.of(context).reglages;
    return Ligne(
      choix.icone,
      choix.titre,
      info: info ? choix.info : null,
      valeur: choix == Choix.horaires && r.rang(choix) == choix.valeurs.length - 1
          ? '${_heure(r.calme.$1)} à ${_heure(r.calme.$2)}'
          : r.valeur(choix),
      tenue: r.tenuChoix(choix),
      onTap: () => r.tenuChoix(choix)
          ? _tenue(context)
          : feuille<void>(
              context,
              titre: choix.titre,
              info: choix.info,
              contenu: (f) {
                final s = Donnees.of(f);
                return choix == Choix.horaires
                    ? const _Horaires()
                    : ListeChoix(
                        valeurs: choix.valeurs,
                        choisi: s.reglages.rang(choix),
                        onChoix: (i) => s.regle(s.reglages.choisit(choix, i)),
                      );
              },
            ),
    );
  }
}

String _heure(int m) => '${'${m ~/ 60}'.padLeft(2, '0')}:${'${m % 60}'.padLeft(2, '0')}';

/// « 9:00 » ou « 9h00 », en minutes depuis minuit ; rien si ce n'est pas une heure.
int? lisHeure(String t) {
  final m = RegExp(r'^([01]?\d|2[0-3])\s*[:h]\s*([0-5]\d)$').firstMatch(t.trim());
  return m == null ? null : int.parse(m[1]!) * 60 + int.parse(m[2]!);
}

/// « Ne pas déranger » : une plage toute faite, ou la sienne.
class _Horaires extends StatefulWidget {
  const _Horaires();
  @override
  State<_Horaires> createState() => _HorairesState();
}

class _HorairesState extends State<_Horaires> {
  late final _s = Donnees.lis(context);
  late final _de = TextEditingController(text: _heure(_s.reglages.calme.$1));
  late final _a = TextEditingController(text: _heure(_s.reglages.calme.$2));
  late var _perso = _s.reglages.rang(Choix.horaires) == Choix.horaires.valeurs.length - 1;

  @override
  void dispose() {
    _de.dispose();
    _a.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context),
        dernier = Choix.horaires.valeurs.length - 1,
        de = lisHeure(_de.text),
        a = lisHeure(_a.text);
    Widget heure(String nom, TextEditingController t) => Expanded(
      child: Case(
        child: Row(
          spacing: 10,
          children: [
            Text(nom, style: style(16, 400, c.gris)),
            Expanded(
              child: Champ(
                texte: t,
                indice: '00:00',
                nom: nom == 'De' ? 'Début' : 'Fin',
                clavier: TextInputType.datetime,
                max: 5,
                onChanged: (_) => setState(() {}),
              ),
            ),
          ],
        ),
      ),
    );
    return Column(
      children: [
        for (final (i, v) in Choix.horaires.valeurs.indexed)
          Touche(
            choisi: _perso ? i == dernier : i == _s.reglages.rang(Choix.horaires),
            onTap: () {
              setState(() => _perso = i == dernier);
              if (_perso) return;
              _s.regle(_s.reglages.choisit(Choix.horaires, i));
              Navigator.of(context).pop();
            },
            child: Container(
              constraints: const BoxConstraints(minHeight: 52),
              child: Row(
                children: [
                  Expanded(child: Text(v, style: style(16, 500, c.encre))),
                  Rad(_perso ? i == dernier : i == _s.reglages.rang(Choix.horaires)),
                ],
              ),
            ),
          ),
        Deplie(
          ouvert: _perso,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: 8),
              Row(spacing: 10, children: [heure('De', _de), heure('À', _a)]),
              const SizedBox(height: 14),
              Gros(
                'Enregistrer',
                onTap: de == null || a == null || de == a
                    ? null
                    : () {
                        _s.regle(_s.reglages.choisit(Choix.horaires, dernier).avec(calme: (de, a)));
                        Navigator.of(context).pop();
                      },
              ),
            ],
          ),
        ),
      ],
    );
  }
}
