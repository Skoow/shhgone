import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../theme/couleurs.dart';
import '../theme/icones.dart';

/// Un onglet, pour la barre du système.
typedef OngletSysteme = ({String nom, String dit, String icone, String plein, int nombre, bool alerte});

/// La barre d'onglets d'Apple, en verre du système : iOS 26 et plus (`BarreSysteme.swift`).
class BarreSysteme extends StatefulWidget {
  const BarreSysteme(
    this.onglets, {
    super.key,
    required this.ici,
    required this.onVa,
    required this.onTient,
    this.onHisse,
  });
  final List<OngletSysteme> onglets;
  final int ici;
  final ValueChanged<int> onVa, onTient;

  /// La barre tirée vers le haut ; rien : elle ne se tire pas.
  final VoidCallback? onHisse;

  /// Vrai sur un iPhone qui a ce verre.
  static final ValueNotifier<bool> la = ValueNotifier(false);

  static Future<void> cherche() async {
    if (defaultTargetPlatform != TargetPlatform.iOS) return;
    la.value = await const OptionalMethodChannel('shhgone/systeme').invokeMethod<bool>('verre') ?? false;
  }

  @override
  State<BarreSysteme> createState() => _BarreSystemeState();
}

class _BarreSystemeState extends State<BarreSysteme> {
  static final _images = <String, Uint8List>{};
  MethodChannel? _canal;
  Map<String, Object?>? _dit;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _montre();
  }

  @override
  void didUpdateWidget(BarreSysteme avant) {
    super.didUpdateWidget(avant);
    _montre();
  }

  Future<void> _montre() async {
    final c = Th.of(context), w = widget;
    for (final x in {
      for (final o in w.onglets) ...[o.icone, o.plein],
    }) {
      _images[x] ??= await imageIc(x);
    }
    if (!mounted || w != widget) return;
    final dit = {
      'onglets': [
        for (final o in w.onglets)
          {
            'nom': o.nom,
            'dit': o.dit,
            'image': _images[o.icone],
            'plein': _images[o.plein],
            'nombre': o.nombre > 0 ? '${o.nombre.clamp(0, 99)}' : null,
            'pastille': (o.alerte ? c.manque : c.action).toARGB32(),
            'encre': (o.alerte ? const Color(0xFFFFFFFF) : c.sur).toARGB32(),
          },
      ],
      'ici': w.ici,
      'teinte': c.action.toARGB32(),
      'nuit': c.nuit,
      'hisse': w.onHisse != null,
    };
    if (_dit == null) return setState(() => _dit = dit);
    _dit = dit;
    _canal?.invokeMethod<void>('montre', dit).ignore();
  }

  Future<void> _recois(MethodCall a) async {
    if (!mounted) return;
    switch (a.method) {
      case 'va':
        widget.onVa(a.arguments as int);
      case 'tient':
        widget.onTient(a.arguments as int);
      case 'hisse':
        widget.onHisse?.call();
    }
  }

  @override
  void dispose() {
    _canal?.setMethodCallHandler(null);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => _dit == null
      ? const SizedBox()
      : UiKitView(
          viewType: 'shhgone/barre',
          creationParams: _dit,
          creationParamsCodec: const StandardMessageCodec(),
          // Le doigt va droit au système : son verre le suit d'un onglet à l'autre.
          gestureRecognizers: {Factory<OneSequenceGestureRecognizer>(EagerGestureRecognizer.new)},
          onPlatformViewCreated: (n) {
            _canal = MethodChannel('shhgone/barre/$n')
              ..setMethodCallHandler(_recois)
              ..invokeMethod<void>('montre', _dit).ignore();
          },
        );
}
