import 'package:flutter/widgets.dart';

import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'composants.dart';
import 'donnees.dart';
import 'feuille.dart';
import 'systeme.dart';

/// Vrai : la personne a donné cet accès, tout de suite ou par la feuille, et le geste peut continuer.
Future<bool> autorise(BuildContext context, Acces a) async {
  final r = await Donnees.lis(context).accorde(a);
  if (r == Accord.oui || !context.mounted) return r == Accord.oui;
  return await feuille<bool>(context, contenu: (_) => _Autorise(a, r)) ?? false;
}

class _Autorise extends StatefulWidget {
  const _Autorise(this.acces, this.accord);
  final Acces acces;
  final Accord accord;

  @override
  State<_Autorise> createState() => _AutoriseState();
}

class _AutoriseState extends State<_Autorise> {
  late var _r = widget.accord;
  // Au retour des réglages, l'accès a pu être donné.
  late final _vie = AppLifecycleListener(onResume: () => _suite(demande: false));

  @override
  void initState() {
    super.initState();
    _vie;
  }

  @override
  void dispose() {
    _vie.dispose();
    super.dispose();
  }

  Future<void> _suite({required bool demande}) async {
    final r = await Donnees.lis(context).accorde(widget.acces, demande: demande);
    if (!mounted || ModalRoute.of(context)?.isCurrent != true) return;
    if (r == Accord.oui) return Navigator.of(context).pop(true);
    if (demande) setState(() => _r = r);
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), encore = _r == Accord.encore;
    final (icone, nom, pour) = switch (widget.acces) {
      Acces.camera => ('camera', 'Appareil photo', 'Pour prendre une photo ou une vidéo.'),
      Acces.micro => ('microphone', 'Micro', 'Pour enregistrer un vocal.'),
    };
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Center(child: Duo(icone, taille: 54, couleur: c.action)),
        const SizedBox(height: 14),
        Text('$nom non autorisé', textAlign: TextAlign.center, style: style(21, 600, c.encre, -.3)),
        const SizedBox(height: 6),
        Text(
          encore ? pour : "$pour À activer dans les réglages du téléphone.",
          textAlign: TextAlign.center,
          style: style(16, 400, c.gris).copyWith(height: 1.4),
        ),
        const SizedBox(height: 20),
        Gros(
          encore ? 'Autoriser' : 'Ouvrir les réglages',
          onTap: encore ? () => _suite(demande: true) : reglagesTelephone,
        ),
      ],
    );
  }
}
