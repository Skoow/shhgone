import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shhgone/commun/avatar.dart';
import 'package:shhgone/ecrans/bulle.dart';
import 'package:shhgone/modele/modele.dart';

void main() {
  final octets = File('android/app/src/main/res/mipmap-hdpi/ic_launcher.png').readAsBytesSync();

  testWidgets("une image ne se déplie qu'à la taille où elle se voit", (t) async {
    t.view.devicePixelRatio = 3;
    addTearDown(t.view.reset);
    Future<int?> large(Widget w) async {
      await t.pumpWidget(
        Directionality(
          textDirection: TextDirection.ltr,
          child: Center(child: w),
        ),
      );
      final i = t.widget<Image>(find.byType(Image)).image;
      return i is ResizeImage ? i.width : null;
    }

    expect(await large(Avatar(Personne(id: 'a', nom: 'A', compte: 'a', photo: octets), taille: 48)), 144);
    expect(await large(ImagePhoto(Photo(octets, largeur: 100, hauteur: 80))), 600);
  });
}
