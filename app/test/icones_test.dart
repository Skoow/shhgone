import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/theme/trace.dart';
import 'package:shhgone/theme/traces.dart';

void main() {
  test('chaque icône se lit et tient dans son carré', () {
    for (final MapEntry(:key, :value) in traces.entries) {
      // Des points du contour : getBounds compte les points de contrôle.
      final points = [
        for (final d in [value, for (final (_, x) in traits[key] ?? const <(double, String)>[]) x])
          for (final m in lisTrace(d).computeMetrics())
            for (var l = 0.0; l < m.length; l += 4) m.getTangentForOffset(l)!.position,
      ];
      expect(points, isNotEmpty, reason: key);
      expect(points.every((o) => o.dx >= -4 && o.dy >= -4 && o.dx <= 260 && o.dy <= 260), isTrue, reason: key);
    }
  });

  test('lit les drapeaux collés, les nombres sans espace et les courbes S', () {
    expect(lisTrace('M0 0a5 5 0 0110 0z').getBounds().width, closeTo(10, .01));
    expect(lisTrace('m.5.5h4v3').getBounds().left, .5);
    expect(lisTrace('M0 0C0 10 10 10 10 0S20-10 20 0').getBounds().right, closeTo(20, .01));
    expect(() => lisTrace('M0 0T5 5'), throwsFormatException);
  });
}
