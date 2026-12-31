// Le strict nécessaire de la maquette lagon : ici l'app est montrée par ses vraies captures, elle n'est pas chargée.
const $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)], racine = document.documentElement, nuitOn = () => racine.classList.contains("nuit");
const TRACE = "M77 22H37.500a14 14 0 0 0 0 28h25a14 14 0 0 1 0 28H47", LOGO = `<svg class="logo" viewBox="0 0 100 100" aria-hidden="true"><path d="${TRACE}"/><circle cx="23.500" cy="78" r="7.500"/></svg>`;
