// Avant le premier affichage : clair ou sombre, comme l'appareil.
document.documentElement.classList.toggle("nuit", matchMedia("(prefers-color-scheme:dark)").matches);
// Attendu par la maquette de l'app, qui s'en sert pour le clavier du téléphone ; sans objet ici.
var apps = [];
