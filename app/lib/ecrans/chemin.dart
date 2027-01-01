import 'dart:math';
import 'dart:ui';

import '../modele/carte.dart';

/// Une pause montrée sur la carte, avec la place de sa bulle.
typedef Halte = ({
  int i,
  int gravite,
  bool connue,
  String mot,
  Offset ou,
  List<Offset> tour,
  Offset bulle,
  double demi,
  Offset cote,
});

/// Ce qui se lit d'un trajet. Un moment y est un nombre : 3,5 est à mi-chemin entre le point 3 et le point 4.
class Chemin {
  Chemin(this.t, this.fond) : p = t.pas, fin = t.pas.length - 1 {
    // Un peu à droite du sens de marche : un aller et un retour dans la même rue font deux traits.
    points = [
      for (final (i, q) in p.indexed)
        if (q.allure == Allure.arret || i == fin || i > 0 && p[i - 1].allure == Allure.arret)
          q.ou
        else
          () {
            final v = p[i + 1].ou - p[max(0, i - 1)].ou, l = v.distance;
            return l == 0 ? q.ou : q.ou + Offset(-v.dy, v.dx) / l * 2.4;
          }(),
    ];
    longs = [0];
    for (var i = 0; i < fin; i++) {
      longs.add(longs[i] + (points[i + 1] - points[i]).distance);
    }
    trace = (Path()..addPolygon(points, false)).computeMetrics().single;
  }

  final Trajet t;
  final Fond fond;
  final List<Pas> p;
  final int fin;
  late final List<Offset> points;
  late final List<double> longs;
  late final PathMetric trace;

  bool get arrive => p[fin - 1].allure == Allure.arret;
  int troncon(double u) => min(fin - 1, u.floor());

  double moment(DateTime h) {
    if (!h.isAfter(p.first.heure)) return 0;
    final i = p.lastIndexWhere((q) => !q.heure.isAfter(h));
    if (i >= fin) return fin.toDouble();
    final d = p[i + 1].heure.difference(p[i].heure).inSeconds;
    return i + h.difference(p[i].heure).inSeconds / d;
  }

  DateTime heure(double u) {
    final i = troncon(u);
    return p[i].heure.add(p[i + 1].heure.difference(p[i].heure) * (u - i));
  }

  Offset lieu(double u) => Offset.lerp(points[troncon(u)], points[troncon(u) + 1], u - troncon(u))!;
  double long(double u) => lerpDouble(longs[troncon(u)], longs[troncon(u) + 1], u - troncon(u))!;
  bool sansReseau(DateTime h) => t.coupures.any((c) => !h.isBefore(c.$1) && h.isBefore(c.$2));

  String adresse(int i) => p[i].adresse.isNotEmpty ? p[i].adresse : fond.adresse(p[i].ou) ?? '';

  /// Durée d'une pause ; garé puis reparti à pied, elle finit au premier pas.
  Duration duree(int i) => p[i + 1].heure.difference(p[i].heure);

  /// 0 à 3. En véhicule, un feu rouge ou une station ne compte pas.
  int gravite(int i, Duration d) {
    final a = i == 0 ? null : p[i - 1].allure;
    final s = a == Allure.voiture || a == Allure.train ? const [5, 15, 45] : const [2, 10, 30];
    return s.where((m) => d.inSeconds >= m * 60).length;
  }

  /// Le déplacement entier autour d'un point : début, fin, mètres.
  (int, int, double) deplacement(int i) {
    var a = i, z = i + 1;
    while (a > 0 && p[a - 1].allure == p[i].allure) {
      a--;
    }
    while (z < fin && p[z].allure == p[i].allure) {
      z++;
    }
    var m = 0.0;
    for (var k = a; k < z; k++) {
      m += fond.metres(p[k].ou, p[k + 1].ou, rail: p[k].allure == Allure.train);
    }
    return (a, z, m);
  }

  /// Vitesse moyenne du déplacement, en km/h, sans à-coups.
  int vitesse(int i) {
    final (a, z, m) = deplacement(i);
    final s = p[z].heure.difference(p[a].heure).inSeconds;
    return s == 0 ? 0 : (m * 3.6 / s).round();
  }

  /// Entre deux relevés ; en charge quand elle monte.
  (int, bool)? batterie(DateTime h) {
    final l = t.batterie, i = l.lastIndexWhere((q) => !q.$1.isAfter(h));
    if (i < 0) return null;
    if (i + 1 >= l.length) return (l[i].$2, false);
    final ((d, a), (f, z)) = (l[i], l[i + 1]);
    return ((a + (z - a) * h.difference(d).inSeconds / f.difference(d).inSeconds).round(), z > a);
  }

  (String, int?)? reseau(DateTime h) => switch (t.reseaux.where((q) => !q.$1.isAfter(h)).lastOrNull) {
    (_, final r, final b) => (r, b),
    null => null,
  };

  /// Chaque lieu une fois, avec sa plus longue pause. La bulle va du côté où elle cache le moins le chemin et les autres.
  List<Halte> haltes(double debut) {
    final parLieu = <Offset, int>{};
    for (var i = debut.floor() + 1; i < fin; i++) {
      if (p[i].allure != Allure.arret || arrive && p[i].ou == p[fin].ou) continue;
      final a = parLieu[p[i].ou];
      if (a == null || duree(i) > duree(a)) parLieu[p[i].ou] = i;
    }
    final semis = [for (var s = 0.0; s < trace.length; s += 5) trace.getTangentForOffset(s)!.position];
    final bouts = [lieu(debut), points[fin]], l = <Halte>[];
    for (final i in parLieu.values) {
      final d = duree(i), g = gravite(i, d), o = points[i];
      if (g == 0) continue;
      final mot = [?p[i].connu, _longue(d)].join(' '), w = mot.length * 2.35 + 7;
      var mieux = double.infinity;
      late Offset bulle, cote;
      for (final c in const [Offset(0, -1), Offset(0, 1), Offset(1, 0), Offset(-1, 0)]) {
        final b = o + Offset(c.dx * (w + 11), c.dy * 19);
        bool touche(Offset q, double x, double y) => (q.dx - b.dx).abs() < x && (q.dy - b.dy).abs() < y;
        final s =
            semis.where((q) => touche(q, w + 2, 10)).length * 3 +
            l.where((h) => touche(h.bulle, w + h.demi + 4, 20)).length * 60 +
            bouts.where((q) => touche(q, w + 14, 24)).length * 12 +
            (c.dy > 0
                ? 1
                : c.dx != 0
                ? 2
                : 0);
        if (s < mieux) {
          mieux = s.toDouble();
          bulle = b;
          cote = c;
        }
      }
      l.add((
        i: i,
        gravite: g,
        connue: p[i].connu != null,
        mot: mot,
        ou: o,
        tour: p[i].tour,
        bulle: bulle,
        demi: w,
        cote: cote,
      ));
    }
    return l;
  }

  static String _longue(Duration d) => d.inHours < 1
      ? '${(d.inSeconds / 60).round()} min'
      : d.inDays < 1
      ? '${(d.inMinutes / 60).round()} h'
      : '${(d.inHours / 24).round()} j';
}
