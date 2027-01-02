import 'package:flutter/widgets.dart';

import '../commun/champ.dart';
import '../commun/annonce.dart';
import '../commun/autorisation.dart';
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/emoji.dart';
import '../commun/textes.dart';
import '../modele/modele.dart';
import '../modele/reglages.dart';
import '../modele/source.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'emojis.dart';
import 'envoi.dart';
import 'vocal_en_cours.dart';

/// En bas d'une conversation : joindre, écrire, photographier, parler. Une réponse ou une modification s'y prépare.
class Saisie extends StatefulWidget {
  const Saisie({
    super.key,
    required this.d,
    required this.foyer,
    required this.repond,
    required this.edite,
    required this.onLaisse,
    required this.onEnvoie,
    required this.onCamera,
    required this.onJoint,
  });
  final Discussion d;
  final FocusNode foyer;
  final Message? repond, edite;

  /// Abandonne la réponse ou la modification.
  final VoidCallback onLaisse;

  /// Rien : on ne peut rien joindre.
  final VoidCallback? onJoint;
  final Envoie onEnvoie;
  final VoidCallback onCamera;

  @override
  State<Saisie> createState() => _SaisieState();
}

class _SaisieState extends State<Saisie> {
  late final Source _s = Donnees.lis(context);
  late final _texte = TextEditingController(text: _s.brouillon(widget.d.id));
  var _emojis = false;

  @override
  void initState() {
    super.initState();
    widget.foyer.addListener(_clavier);
  }

  @override
  void didUpdateWidget(Saisie o) {
    super.didUpdateWidget(o);
    if (widget.edite case final e?) {
      if (e.id == o.edite?.id) return;
      if (e.contenu case Texte(:final texte)) _texte.text = texte;
      return;
    }
    // Aussi quand la source rend un texte refusé, ou reprend celui qui est parti quand même.
    final garde = _s.brouillon(widget.d.id);
    if (garde != _texte.text) _texte.text = garde;
  }

  @override
  void dispose() {
    widget.foyer.removeListener(_clavier);
    _texte.dispose();
    super.dispose();
  }

  void _clavier() {
    if (widget.foyer.hasFocus && _emojis) setState(() => _emojis = false);
  }

  void _garde() {
    if (widget.edite == null) _s.gardeBrouillon(widget.d.id, _texte.text);
  }

  Texte _prends({Voix? voix}) {
    final t = _texte.text.trim();
    _texte.clear();
    _garde();
    return Texte(t);
  }

  void _envoie() {
    if (_texte.text.trim().isNotEmpty) widget.onEnvoie(_prends());
  }

  Future<void> _parle() async {
    widget.foyer.unfocus();
    setState(() => _emojis = false);
    if (!await autorise(context, Acces.micro) || !mounted) return;
    if (await _s.prendsVocal(widget.d.id) || !mounted) return;
    dit(context, 'Micro indisponible', icone: 'microphone');
  }

  void _ajoute(String e) {
    final v = _texte.value, i = v.selection.isValid ? v.selection : TextSelection.collapsed(offset: v.text.length);
    _texte.value = TextEditingValue(
      text: v.text.replaceRange(i.start, i.end, e),
      selection: TextSelection.collapsed(offset: i.start + e.length),
    );
    _garde();
  }

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), w = widget, edite = w.edite != null, debut = w.d.debut != null;
    final m = MediaQuery.of(context), libre = m.size.height - m.viewInsets.bottom;
    final lignes = ((libre * .3 - 28) / m.textScaler.scale(22)).floor().clamp(2, 9);
    Widget rond(String icone, String nom, VoidCallback? onTap, {bool fort = false}) => Rond(
      icone,
      nom: nom,
      onTap: onTap,
      taille: 50,
      glace: fort ? Glace.teintee : Glace.claire,
      couleur: fort ? c.sur : c.encre,
    );
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (w.repond case final r?)
          Padding(
            padding: const EdgeInsets.fromLTRB(10, 0, 10, 6),
            child: Verre(
              rayon: 20,
              glace: Glace.menu,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 7, 6, 7),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            r.de == _s.moi.id ? 'Vous' : _s.personne(r.de)?.nom ?? '',
                            style: style(14.5, 700, c.action).copyWith(height: 1.3),
                          ),
                          Text.rich(
                            avecEmojis(fine(enMots(r.contenu)), taille: 14.5),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: style(14.5, 400, c.encre).copyWith(height: 1.3),
                          ),
                        ],
                      ),
                    ),
                    Rond(
                      'x',
                      nom: 'Annuler la réponse',
                      onTap: w.onLaisse,
                      verre: false,
                      fond: c.creuxGlace,
                      couleur: c.encre,
                    ),
                  ],
                ),
              ),
            ),
          ),
        ValueListenableBuilder(
          valueListenable: _s.prise,
          builder: (_, p, saisie) => p?.discussion == w.d.id ? VocalEnCours(p!, d: w.d, envoie: w.onEnvoie) : saisie!,
          child: ValueListenableBuilder(
            valueListenable: _texte,
            builder: (_, v, champ) {
              final plein = v.text.trim().isNotEmpty;
              return Padding(
                padding: const EdgeInsets.symmetric(horizontal: 10),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  spacing: 7,
                  children: [
                    if (!edite && w.onJoint != null)
                      w.d.notes
                          ? rond('list-checks', 'Nouvelle liste à cocher', w.onJoint!)
                          : rond('plus', 'Joindre', w.onJoint!),
                    Expanded(child: champ!),
                    if (!edite && !plein && !debut && !w.d.notes && _s.sait(Fonction.camera))
                      rond('camera', 'Appareil photo', w.onCamera),
                    if (plein && !edite && !debut)
                      AppuiEnvoi(
                        attente: Attente(w.d, texte: v.text.trim(), prends: _prends, envoie: w.onEnvoie),
                        child: rond('paper-plane-right!', 'Envoyer', _envoie, fort: true),
                      )
                    else if (edite || debut || !_s.sait(Fonction.vocaux))
                      rond('paper-plane-right!', 'Envoyer', plein ? _envoie : null, fort: true)
                    else
                      rond('microphone!', 'Message vocal', _parle, fort: true),
                  ],
                ),
              );
            },
            child: Verre(
              rayon: 25,
              child: Container(
                constraints: const BoxConstraints(minHeight: 50),
                padding: const EdgeInsets.only(left: 16),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(25),
                  border: edite ? Border.all(color: c.action, width: 2) : null,
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (edite)
                      Row(
                        children: [
                          Expanded(child: Text('Modifier le message', style: style(13.5, 600, c.action))),
                          Touche(
                            onTap: w.onLaisse,
                            child: Padding(
                              padding: const EdgeInsets.fromLTRB(10, 10, 16, 6),
                              child: Text('Annuler', style: style(13.5, 600, c.gris)),
                            ),
                          ),
                        ],
                      ),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Expanded(
                          child: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 13),
                            child: Champ(
                              texte: _texte,
                              indice: 'Message',
                              foyer: w.foyer,
                              lignes: lignes,
                              max: w.d.debut == Debut.neuve ? Message.premierMax : null,
                              onChanged: (_) => _garde(),
                            ),
                          ),
                        ),
                        Touche(
                          nom: 'Émojis',
                          choisi: _emojis,
                          onTap: () {
                            setState(() => _emojis = !_emojis);
                            _emojis ? w.foyer.unfocus() : w.foyer.requestFocus();
                          },
                          child: Container(
                            width: 44,
                            height: 50,
                            alignment: const Alignment(-.3, 0),
                            child: Ic('smiley', taille: 25, couleur: _emojis ? c.action : c.gris),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
        AnimatedSize(
          duration: t2,
          curve: vite,
          child: SizedBox(
            height: _emojis ? 290 : 0,
            width: double.infinity,
            child: _emojis
                ? Padding(
                    padding: const EdgeInsets.fromLTRB(10, 8, 10, 0),
                    child: Verre(
                      rayon: 25,
                      glace: Glace.feuille,
                      child: GrilleEmojis(onChoix: _ajoute, marge: const EdgeInsets.all(10)),
                    ),
                  )
                : null,
          ),
        ),
      ],
    );
  }
}
