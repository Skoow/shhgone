import 'dart:io';
import 'dart:ui' show FramePhase, FrameTiming;

import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:shhgone/app.dart';
import 'package:shhgone/commun/barre_systeme.dart';
import 'package:shhgone/essai/source_essai.dart';
import 'package:shhgone/hote/plateforme.dart';
import 'package:shhgone/modele/reglages.dart';

/// Le verre du système sur un simulateur d'iPhone, gens inventés : captures demandées à `outils/verre_iphone.sh`, puis la
/// durée des images quand une liste défile sous la barre, celle du système puis la nôtre.
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final t = await const PlateformeNative().telephone();
  final journal = File('${Directory(t.dossier).parent.path}/verre')..writeAsStringSync('');
  void dit(String x) => journal.writeAsStringSync('$x\n', mode: FileMode.append);
  Future<void> dors(int ms) => Future<void>.delayed(Duration(milliseconds: ms));
  try {
    final s = SourceEssai();
    runApp(App(source: s));
    await dors(4000);
    dit('VERRE : ${t.systeme}, barre du système ${BarreSysteme.la.value}');
    Future<void> capture(String nom) async {
      await dors(1500);
      dit('CAPTURE $nom');
      await dors(3500);
    }

    for (final jour in [Jour.jour, Jour.nuit]) {
      s.regle(s.reglages.avec(jour: jour));
      await capture('systeme-${jour.name}');
      final p = _liste();
      p.jumpTo(p.maxScrollExtent / 2);
      await capture('systeme-${jour.name}-defile');
      p.jumpTo(0);
    }
    s.regle(s.reglages.avec(jour: Jour.jour));
    for (final systeme in [true, false, true, false]) {
      BarreSysteme.la.value = systeme;
      await dors(1500);
      dit('MESURE ${systeme ? 'système' : 'la nôtre'} : ${await _mesure()}');
    }
    await capture('notre-jour');
    BarreSysteme.la.value = true;
    for (final ferme in [true, false]) {
      await const MethodChannel('shhgone/abri').invokeMethod<void>('abri', ferme);
      await capture('abri-${ferme ? 'ferme' : 'rouvert'}');
    }
    dit('FINI');
  } catch (e, pile) {
    dit('RATÉ $e\n$pile');
  }
}

/// La plus longue liste à l'écran.
ScrollPosition _liste() {
  ScrollPosition? p;
  void visite(Element e) {
    if (e is StatefulElement && e.state is ScrollableState) {
      final q = (e.state as ScrollableState).position;
      if (q.axis == Axis.vertical && q.hasContentDimensions && q.maxScrollExtent > (p?.maxScrollExtent ?? 0)) p = q;
    }
    e.visitChildren(visite);
  }

  WidgetsBinding.instance.rootElement!.visitChildren(visite);
  return p ?? (throw StateError('aucune liste ne défile'));
}

Future<String> _mesure() async {
  final l = <FrameTiming>[], p = _liste();
  void note(List<FrameTiming> x) => l.addAll(x);
  SchedulerBinding.instance.addTimingsCallback(note);
  for (var i = 0; i < 6; i++) {
    await p.animateTo(
      i.isEven ? p.maxScrollExtent : 0,
      duration: const Duration(milliseconds: 1200),
      curve: Curves.easeInOut,
    );
  }
  await Future<void>.delayed(const Duration(seconds: 2));
  SchedulerBinding.instance.removeTimingsCallback(note);
  String rang(Duration Function(FrameTiming) de) {
    final d = [for (final x in l) de(x).inMicroseconds / 1000]..sort();
    String a(double part) => d[((d.length - 1) * part).round()].toStringAsFixed(1);
    return '${a(.5)} / ${a(.9)} / ${a(.99)}';
  }

  final ecarts = [
    for (var i = 1; i < l.length; i++)
      (l[i].timestampInMicroseconds(FramePhase.vsyncStart) - l[i - 1].timestampInMicroseconds(FramePhase.vsyncStart)) /
          1000,
  ];
  return '${l.length} images en 7,2 s, ${ecarts.where((e) => e > 25).length} sautées, '
      'calcul ${rang((x) => x.buildDuration)} ms, dessin ${rang((x) => x.rasterDuration)} ms '
      '(moitié / 90 % / 99 %), course ${p.maxScrollExtent.round()} points';
}
