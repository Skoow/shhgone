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

/// [quand], avec l'heure aussi les autres jours : « 14:03 », « Hier 14:03 ».
String quandHeure(DateTime d, DateTime auj) => _ecart(d, auj) == 0 ? hm(d) : '${quand(d, auj)} ${hm(d)}';

/// Quand un vote finit : « demain à 12:00 », « à 21:30 », « 12 janv. à 9:00 ».
String finLe(DateTime d, DateTime auj) => switch (-_ecart(d, auj)) {
  0 => 'à ${hm(d)}',
  1 => 'demain à ${hm(d)}',
  < 7 && > 1 => '${_jours[d.weekday - 1].toLowerCase()} à ${hm(d)}',
  _ => '${d.day} ${_moisCourts[d.month - 1]} à ${hm(d)}',
};

/// « À l'instant », « il y a 5 min », « il y a 2 h », « il y a 3 jours ».
String ilYa(DateTime d, DateTime n) {
  final e = n.difference(d);
  final entier = e.inDays > 0
      ? Duration(days: e.inDays)
      : e.inHours > 0
      ? Duration(hours: e.inHours)
      : e;
  return e.inMinutes < 1 ? "À l'instant" : 'il y a ${rebours(entier)}';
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

/// Toutes les durées de l'app, et elles seules : « 42 s », « 12 min », « 5 h 42 », « 2 h », « 2 jours » dès un jour.
String rebours(Duration d) {
  final s = max(0, (d.inMilliseconds / 1000).round()), m = s ~/ 60 % 60, j = (s / 86400).ceil();
  return s < 60
      ? '$s s'
      : s < 3600
      ? '$m min'
      : s < 86400
      ? '${s ~/ 3600} h${m > 0 ? ' ${_deux(m)}' : ''}'
      : '$j jour${j > 1 ? 's' : ''}';
}

/// [rebours] à une seule unité, où la place manque : « 2 j », « 15 h », « 42 min ».
String reboursCourt(Duration d) =>
    d.inHours > 0 && d.inDays == 0 ? '${d.inHours} h' : rebours(d).replaceFirst(RegExp(r'\sjours?'), '\u00A0j');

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
