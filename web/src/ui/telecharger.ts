/** Enregistre un texte fait sur l'appareil (clé de récupération, export du compte) ; rien n'est envoyé. */
export function telechargerTexte(texte: string, nom: string, type: "text/plain" | "application/json"): void {
  const url = URL.createObjectURL(new Blob([texte], { type: `${type};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nom;
  a.rel = "noopener";
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
