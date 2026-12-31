/// Une espace fine, qui ne se coupe pas, devant les signes doubles.
String fine(String t) => t.replaceAllMapped(RegExp(' ([?!:;])'), (m) => '\u202f${m[1]}');
