import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

/// Ce qui ne doit ni se capturer ni passer par un autre clavier : la clé, les codes, ce qui ne se voit qu'une fois.
/// Android y refuse les captures ; sur iPhone elles ne montrent que notre logo, et les claviers venus d'ailleurs se ferment.
class Abri extends StatefulWidget {
  const Abri({super.key, required this.child});
  final Widget child;

  @override
  State<Abri> createState() => _AbriState();
}

class _AbriState extends State<Abri> {
  static const _canal = MethodChannel('shhgone/abri');
  static var _ouverts = 0;

  void _compte(int n) {
    final avant = _ouverts > 0;
    _ouverts += n;
    if (avant != _ouverts > 0) _canal.invokeMethod<void>('abri', _ouverts > 0).catchError((_) {});
  }

  @override
  void initState() {
    super.initState();
    _compte(1);
  }

  @override
  void dispose() {
    _compte(-1);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
