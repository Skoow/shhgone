import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/hote/appels.dart';

void main() {
  test('un appel quitte le téléphone après 30 jours, sans attendre le suivant (D42-237)', () {
    final debut = DateTime(2027), c = Carnet()..manque('a', debut, debut, video: false);
    expect(c.oublie((_) => false, debut.add(const Duration(days: 30))), isFalse);
    expect(c.lignes, hasLength(1));
    expect(c.oublie((_) => false, debut.add(const Duration(days: 30, minutes: 1))), isTrue);
    expect(c.lignes, isEmpty);
  });
}
