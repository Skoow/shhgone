import 'package:flutter/widgets.dart';

import '../modele/source.dart';

/// Donne la source aux écrans, qui se redessinent quand elle prévient.
class Donnees extends InheritedNotifier<Source> {
  const Donnees({super.key, required Source source, required super.child}) : super(notifier: source);

  static Source of(BuildContext x) => x.dependOnInheritedWidgetOfExactType<Donnees>()!.notifier!;

  /// Pour agir, sans se redessiner ensuite.
  static Source lis(BuildContext x) => x.getInheritedWidgetOfExactType<Donnees>()!.notifier!;
}
