import 'dart:math';

const _jours = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const _mois = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];
const _moisCourts = [
  'janv.',
  'févr.',
  'mars',
  'avril',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
];

String _deux(int n) => n.toString().padLeft(2, '0');
String hm(DateTime d) => '${_deux(d.hour)}:${_deux(d.minute)}';

int _ecart(DateTime d, DateTime auj) =>
    DateTime.utc(auj.year, auj.month, auj.day).difference(DateTime.utc(d.year, d.month, d.day)).inDays;

/// Titre d'une journée : « Aujourd'hui », « Hier », « Dimanche », « 12 décembre ».
String jour(DateTime d, DateTime auj) => switch (_ecart(d, auj)) {
  0 => "Aujourd'hui",
  1 => 'Hier',
  < 7 && > 1 => _jours[d.weekday - 1],
  _ => '${d.day} ${_mois[d.month - 1]}',
};

/// Au bout d'une ligne : l'heure aujourd'hui, sinon le jour en court.
String quand(DateTime d, DateTime auj) => switch (_ecart(d, auj)) {
  0 => hm(d),
  < 7 && > 1 => '${_jours[d.weekday - 1].substring(0, 3)}.',
  1 => 'Hier',
  _ => '${d.day} ${_moisCourts[d.month - 1]}',
};

/// Quand un vote finit : « demain à 12:00 », « à 21:30 », « 12 janv. à 9:00 ».
String finLe(DateTime d, DateTime auj) => switch (-_ecart(d, auj)) {
  0 => 'à ${hm(d)}',
  1 => 'demain à ${hm(d)}',
  < 7 && > 1 => '${_jours[d.weekday - 1].toLowerCase()} à ${hm(d)}',
  _ => '${d.day} ${_moisCourts[d.month - 1]} à ${hm(d)}',
};

/// « 3 min », « 1 h 05 », « 40 s ».
String dureeAppel(Duration d) => d.inHours > 0
    ? '${d.inHours} h ${_deux(d.inMinutes % 60)}'
    : d.inMinutes > 0
    ? '${d.inMinutes} min'
    : '${d.inSeconds} s';

/// Temps restant, arrondi vers le haut : « 5 j », « 17 h », « 4 min ».
/// Ce qui reste, à la minute : « 11 h 42 ».
String resteMinutes(Duration d) {
  final m = max(0, d.inMinutes);
  return m < 60 ? '$m min' : '${m ~/ 60} h ${'${m % 60}'.padLeft(2, '0')}';
}

String reste(Duration d) {
  int haut(int unite) => (d.inSeconds + unite - 1) ~/ unite;
  return d.inSeconds > 47 * 3600
      ? '${haut(86400)} j'
      : d.inSeconds > 59 * 60
      ? '${haut(3600)} h'
      : '${haut(60)} min';
}

/// Une durée choisie : « 1 h », « 1 jour », « 7 jours », « dès la lecture ».
String dureeEnMots(Duration d) => d.inDays > 0
    ? '${d.inDays} jour${d.inDays > 1 ? 's' : ''}'
    : d.inHours > 0
    ? '${d.inHours} h'
    : d.inMinutes > 0
    ? '${d.inMinutes} min'
    : '${d.inSeconds} s';

/// « À l'instant », « il y a 5 min », « il y a 2 h », « il y a 3 j ».
String ilYa(DateTime d, DateTime n) {
  final e = n.difference(d);
  return e.inMinutes < 1
      ? "À l'instant"
      : e.inHours < 1
      ? 'il y a ${e.inMinutes} min'
      : e.inDays < 1
      ? 'il y a ${e.inHours} h'
      : 'il y a ${e.inDays} j';
}

/// Position dans un vocal : « 5:01 ».
String chrono(Duration d) => '${d.inMinutes}:${_deux(d.inSeconds % 60)}';

/// « 1,2 Go ».
String enGo(num octets) => '${(octets / 1e9).toStringAsFixed(1).replaceFirst('.', ',')} Go';

/// Le poids d'un fichier : « 820 Ko », « 2,4 Mo ».
String enOctets(int n) {
  if (n >= 1000000000) return enGo(n);
  final (v, u) = n >= 1000000 ? (n / 1e6, 'Mo') : (n / 1e3, 'Ko');
  return '${(u == 'Mo' && v < 10 ? v.toStringAsFixed(1) : '${v.round()}').replaceFirst('.', ',')} $u';
}

/// Ce qui reste, à la seconde : « 1:59:55 », « 4:07 ».
String rebours(Duration d) {
  final s = d.isNegative ? 0 : d.inSeconds, h = s ~/ 3600;
  return '${h > 0 ? '$h:${_deux(s ~/ 60 % 60)}' : s ~/ 60}:${_deux(s % 60)}';
}

String moisCourt(DateTime d) => _moisCourts[d.month - 1];
String mois(DateTime d) => _mois[d.month - 1];

/// « Jeu. ».
String jourCourt(DateTime d) => '${jourSemaine(d).substring(0, 3)}.';
String jourSemaine(DateTime d) => _jours[d.weekday - 1];

/// « 21 au 24 décembre ».
String dates(DateTime a, DateTime b) =>
    a.month == b.month ? '${a.day} au ${b.day} ${mois(b)}' : '${a.day} ${mois(a)} au ${b.day} ${mois(b)}';

/// Un moment à venir : « ce soir à 20:00 », « demain à 9:00 », « le 31 décembre à minuit ».
String moment(DateTime d, DateTime n) {
  final minuit = d.hour == 0 && d.minute == 0, j = minuit ? d.subtract(const Duration(hours: 1)) : d;
  final h = minuit ? 'minuit' : '${d.hour}:${_deux(d.minute)}';
  return switch (-_ecart(j, n)) {
    0 => "${j.hour < 18 ? "aujourd'hui" : 'ce soir'} à $h",
    1 => 'demain à $h',
    _ => 'le ${j.day} ${_mois[j.month - 1]} à $h',
  };
}
