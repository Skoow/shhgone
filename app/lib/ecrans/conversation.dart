import 'package:flutter/widgets.dart';

import '../commun/donnees.dart';
import '../commun/page.dart';
import '../modele/modele.dart';
import '../theme/couleurs.dart';

class EcranConversation extends StatefulWidget {
  const EcranConversation(this.id, {super.key});
  final String id;
  @override
  State<EcranConversation> createState() => _EcranConversationState();
}

class _EcranConversationState extends State<EcranConversation> {
  @override
  Widget build(BuildContext context) {
    final s = Donnees.of(context);
    return PageTitre(
      titre: s.discussion(widget.id)?.nom ?? '',
      retour: true,
      onglets: false,
      enfants: [
        for (final m in s.messages(widget.id))
          if (m.contenu case Texte(:final texte))
            Padding(
              padding: const EdgeInsets.all(20),
              child: Text(texte, style: style(16.5, 400)),
            ),
      ],
    );
  }
}
