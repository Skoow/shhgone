import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../commun/composants.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';

const _blanc = Color(0xFFFFFFFF);

/// Demande un code à quatre chiffres, autant de fois qu'il faut ; « Annuler » rend faux.
DemandeCode demandeCode(BuildContext context, String titre) =>
    (bon) async => await va<bool>(context, (_) => _Pave(titre, bon)) ?? false;

class _Pave extends StatefulWidget {
  const _Pave(this.titre, this.bon);
  final String titre;
  final Future<bool> Function(String) bon;
  @override
  State<_Pave> createState() => _PaveState();
}

class _PaveState extends State<_Pave> {
  static const _long = 4;
  var _tape = '', _rate = false, _regarde = false;

  Future<void> _touche(String t) async {
    if (_regarde) return;
    setState(() {
      _rate = false;
      _tape = t.isNotEmpty ? _tape + t : _tape.substring(0, _tape.isEmpty ? 0 : _tape.length - 1);
    });
    if (_tape.length < _long) return;
    _regarde = true;
    final oui = await widget.bon(_tape);
    if (!mounted) return;
    if (oui) return Navigator.of(context).pop(true);
    HapticFeedback.heavyImpact();
    setState(() {
      _tape = '';
      _rate = true;
      _regarde = false;
    });
  }

  @override
  Widget build(BuildContext context) => DecoratedBox(
    decoration: const BoxDecoration(
      gradient: RadialGradient(center: Alignment(0, -.2), radius: 1.1, colors: [Color(0xFF13284F), Color(0xFF060E1F)]),
    ),
    child: Padding(
      padding: EdgeInsets.fromLTRB(20, margeHaut(context) + 20, 20, margeBas(context)),
      child: LayoutBuilder(
        builder: (_, b) => SingleChildScrollView(
          child: ConstrainedBox(
            constraints: BoxConstraints(minHeight: b.maxHeight),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
              children: [
                Column(
                  spacing: 22,
                  children: [
                    Text(widget.titre, textAlign: TextAlign.center, style: style(25, 640, _blanc, -.35)),
                    Semantics(
                      label: _rate ? 'Code faux' : '${_tape.length} chiffres sur $_long',
                      liveRegion: true,
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        spacing: 18,
                        children: [
                          for (var i = 0; i < _long; i++)
                            Container(
                              width: 14,
                              height: 14,
                              decoration: BoxDecoration(
                                color: i < _tape.length ? _blanc : null,
                                shape: BoxShape.circle,
                                border: Border.all(color: _rate ? const Color(0xFFFF8396) : _blanc, width: 1.5),
                              ),
                            ),
                        ],
                      ),
                    ),
                    SizedBox(
                      height: 22,
                      child: _rate
                          ? ExcludeSemantics(child: Text('Code faux', style: style(15, 600, const Color(0xFFFF8396))))
                          : null,
                    ),
                  ],
                ),
                Column(
                  spacing: 14,
                  children: [
                    for (final l in const [
                      ['1', '2', '3'],
                      ['4', '5', '6'],
                      ['7', '8', '9'],
                      [null, '0', ''],
                    ])
                      Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        spacing: 24,
                        children: [
                          for (final n in l)
                            if (n == null)
                              const SizedBox.square(dimension: 74)
                            else
                              Touche(
                                nom: n.isEmpty ? 'Effacer' : n,
                                retrait: .9,
                                onTap: () => _touche(n),
                                child: Container(
                                  width: 74,
                                  height: 74,
                                  alignment: Alignment.center,
                                  decoration: BoxDecoration(
                                    color: const Color(0x1FFFFFFF),
                                    shape: BoxShape.circle,
                                    border: Border.all(color: const Color(0x66FFFFFF)),
                                  ),
                                  child: n.isEmpty
                                      ? const Ic('backspace', taille: 26, couleur: _blanc)
                                      : Text(n, textScaler: TextScaler.noScaling, style: style(28, 500, _blanc)),
                                ),
                              ),
                        ],
                      ),
                  ],
                ),
                Touche(
                  onTap: () => Navigator.of(context).pop(false),
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Text('Annuler', style: style(16, 600, _blanc)),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    ),
  );
}
