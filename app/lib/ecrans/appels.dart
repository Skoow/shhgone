import 'package:flutter/widgets.dart';

import '../commun/avatar.dart';
import '../commun/barre.dart';
import '../commun/champ.dart' show nu;
import '../commun/composants.dart';
import '../commun/donnees.dart';
import '../commun/feuille.dart';
import '../commun/page.dart';
import '../commun/route.dart';
import '../commun/temps.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';
import '../theme/icones.dart';
import 'appel.dart';
import 'barre_choix.dart';
import 'effacer.dart';
import 'historique.dart';
import 'lecteur.dart';
import 'mon_compte.dart';
import 'nouveau.dart';

class EcranAppels extends StatefulWidget {
  const EcranAppels({super.key, this.choisit = false, required this.onChoisit, required this.onFini});

  /// Plusieurs appels se choisissent, pour les supprimer ensemble.
  final bool choisit;
  final VoidCallback onChoisit, onFini;

  @override
  State<EcranAppels> createState() => _EcranAppelsState();
}

enum _Tri { tous, manques, enregistres }

class _EcranAppelsState extends State<EcranAppels> {
  var _tri = _Tri.tous;
  final _cherche = TextEditingController();
  String? _lu;
  final _choisis = <String>{};

  @override
  void didUpdateWidget(EcranAppels o) {
    super.didUpdateWidget(o);
    if (widget.choisit != o.choisit) _choisis.clear();
  }

  @override
  void dispose() {
    _cherche.dispose();
    super.dispose();
  }

  Widget _barre(List<Appel> liste) {
    final l = [
      for (final a in liste)
        if (_choisis.contains(a.id)) a,
    ];
    return BarreChoix(
      l.isEmpty ? 'Choisir' : '${l.length} choisi${l.length > 1 ? 's' : ''}',
      onFini: widget.onFini,
      gestes: [
        GesteChoix(
          'trash',
          'Supprimer',
          danger: true,
          l.isEmpty
              ? null
              : () async {
                  if (await supprimeAppels(context, l)) widget.onFini();
                },
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context), c = Th.of(context), n = s.maintenant;
    final appels = s.appels.where((a) => !s.cachee(a.avec)), mot = nu(_cherche.text.trim());
    final l = [
      for (final a in appels)
        if (switch (_tri) {
              _Tri.tous => true,
              _Tri.manques => a.sens == SensAppel.manque,
              _Tri.enregistres => a.enregistrement != null,
            } &&
            nu(s.discussion(a.avec)!.nom).contains(mot))
          a,
    ];
    void trie(_Tri t) => setState(() => _tri = t);
    final choisit = widget.choisit;
    final page = PageOnglet(
      titre: 'Appels',
      endormi: choisit,
      onCompte: () =>
          monCompte(context, choisir: appels.isNotEmpty ? ('Sélectionner des appels', widget.onChoisit) : null),
      cherche: appels.isEmpty ? null : (texte: _cherche, onChanged: (_) => setState(() {}), onValide: null),
      filtres: FiltresBarre([
        Filtre('Tous', choisi: _tri == _Tri.tous, onTap: () => trie(_Tri.tous)),
        Filtre(
          'Manqués',
          choisi: _tri == _Tri.manques,
          nombre: appels.where((a) => a.neuf && a.sens == SensAppel.manque).length,
          fondNombre: const Color(0xFFCF2F4B),
          onTap: () => trie(_Tri.manques),
        ),
        Filtre('Enregistrés', choisi: _tri == _Tri.enregistres, onTap: () => trie(_Tri.enregistres)),
      ]),
      plus: choisit ? null : Plus('phone-plus', nom: 'Nouvel appel', onTap: () => nouvelAppel(context)),
      enfants: [
        if (l.isEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(32, 48, 32, 0),
            child: Text(
              mot.isEmpty ? 'Aucun appel' : 'Aucun résultat',
              textAlign: TextAlign.center,
              style: style(16, 400, c.gris),
            ),
          ),
        for (final (i, a) in l.indexed) ...[
          if (i == 0 || jour(a.heure, n) != jour(l[i - 1].heure, n))
            Titre(jour(a.heure, n), marge: EdgeInsets.fromLTRB(24, i == 0 ? 10 : 7, 24, 8)),
          if (choisit)
            _ACocher(
              nom: '${s.discussion(a.avec)!.nom}, ${motAppel(a)}, ${hm(a.heure)}',
              coche: _choisis.contains(a.id),
              onTap: () => setState(() => _choisis.remove(a.id) || _choisis.add(a.id)),
              child: _LigneAppel(a, d: s.discussion(a.avec)!, coche: _choisis.contains(a.id)),
            )
          else
            _tri == _Tri.enregistres
                ? CarteLigne(
                    child: PisteEnregistrement(
                      a,
                      key: ValueKey(a.id),
                      de: s.discussion(a.avec)!,
                      ouvert: _lu == a.id,
                      onOuvre: (o) => setState(() => _lu = o ? a.id : null),
                    ),
                  )
                : _LigneAppel(a, d: s.discussion(a.avec)!),
        ],
      ],
    );
    return PopScope(
      canPop: !choisit,
      onPopInvokedWithResult: (sorti, _) => sorti ? null : widget.onFini(),
      child: Stack(
        children: [
          page,
          if (choisit) Positioned(left: 4, right: 4, bottom: margeBas(context), child: _barre(l)),
        ],
      ),
    );
  }
}

/// Un appel à cocher : toute la ligne se touche, et rien dedans ne répond, pour ne rappeler personne.
class _ACocher extends StatelessWidget {
  const _ACocher({required this.nom, required this.coche, required this.onTap, required this.child});
  final String nom;
  final bool coche;
  final VoidCallback onTap;
  final Widget child;

  @override
  Widget build(BuildContext context) => Touche(
    nom: nom,
    coche: coche,
    retrait: 1,
    onTap: onTap,
    child: IgnorePointer(child: child),
  );
}

class _LigneAppel extends StatelessWidget {
  const _LigneAppel(this.a, {required this.d, this.coche});
  final Appel a;
  final Discussion d;
  final bool? coche;

  @override
  Widget build(BuildContext context) {
    final c = Th.of(context), manque = a.sens == SensAppel.manque, ton = manque ? c.danger : c.action;
    return Touche(
      retrait: .985,
      onTap: () => va(context, (_) => EcranHistorique(d.id)),
      child: CarteLigne(
        choisie: coche ?? false,
        child: Row(
          children: [
            if (coche case final oui?) Padding(padding: const EdgeInsets.only(right: 12), child: Rad(oui)),
            AvatarDiscussion(d, moi: Donnees.lis(context).moi.id),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 1.5,
                children: [
                  Text(
                    d.nom,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: style(17, 600, manque ? c.danger : c.encre).copyWith(height: 1.3),
                  ),
                  SensDuree(a, groupe: d.groupe),
                ],
              ),
            ),
            const SizedBox(width: 8),
            Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              spacing: 5,
              children: [
                Touche(
                  nom: '${motAppel(a)}. Rappeler ${d.nom}',
                  onTap: () => appelle(context, d.id, video: a.video),
                  retrait: .92,
                  child: Container(
                    width: 32,
                    height: 32,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(color: ton.withValues(alpha: .13), shape: BoxShape.circle),
                    child: Ic(iconeAppel(a), taille: 18, couleur: ton),
                  ),
                ),
                Heure(hm(a.heure)),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
