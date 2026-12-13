// Plus de Note ni de Vocal dans les partages (13 décembre) : l'enregistreur vocal du composeur
// (minuteur, pause, réécoute, « Valider », ligne avec onde, micro refusé, mouvement réduit, geste
// « Vocal » de l'accueil) n'a plus de geste qui l'ouvre ; ses tests sont retirés. Les vocaux des
// discussions (salon, Micro.svelte) ont leurs propres tests (salon-micro…).
// Reste la réception : un lien déjà envoyé qui contient un vocal ou une note s'ouvre toujours.
// Le partage est fait par le client de transfert (legacyShare), l'interface ne sachant plus en créer.
import { expect, test } from "./fixtures";
import { legacyNoteRow, legacyShare, unlock } from "./open-helpers";

test.use({ locale: "fr-FR" });

// Un vocal et une note ne se téléchargent jamais,
// même avec « Autoriser le téléchargement » ; le vocal s'écoute, la note se lit (et se copie).
// Ni l'un ni l'autre dans « Tout télécharger » : ici, rien d'autre à télécharger, donc pas de barre.
test("destinataire (ancien partage) : un vocal s'écoute, jamais téléchargé ; la note se lit et se copie, jamais téléchargée", async ({ page, shh, browserName }) => {
  test.setTimeout(120_000);
  const sent = await legacyShare(shh.origin, { note: "Le code de la porte est 4471.", voice: true });
  await page.goto(sent.link);
  await unlock(page, sent.password);
  const note = legacyNoteRow(page);
  await expect(note).toBeVisible();
  await expect(note).not.toContainText("4471"); // la ligne ne montre que le titre (D41-37)
  await expect(note.getByRole("button", { name: /^Copier/ })).toBeVisible();
  await expect(note.getByRole("button", { name: /Télécharger/ })).toHaveCount(0);
  const row = page.locator("li.row").filter({ hasText: "Mémo vocal 1" });
  await expect(row.getByRole("button", { name: /^Écouter Mémo vocal 1/ })).toBeVisible();
  await expect(row.getByRole("button", { name: /Télécharger/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Tout télécharger/ })).toHaveCount(0);
  // La note se lit dans la visionneuse.
  await note.getByRole("button", { name: /^Voir/ }).click();
  const viewer = page.getByRole("dialog");
  await expect(viewer).toContainText("Le code de la porte est 4471.");
  await expect(viewer.getByRole("button", { name: /Télécharger/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
  // La visionneuse du vocal : pas de bouton « Télécharger » non plus.
  await row.getByRole("button", { name: /^Écouter Mémo vocal 1/ }).click();
  await expect(viewer.locator("audio")).toBeAttached({ timeout: 20_000 });
  await expect(viewer.getByRole("button", { name: /Télécharger/ })).toHaveCount(0);
  expect(await viewer.locator("audio").getAttribute("controlslist")).toBe("nodownload noremoteplayback"); // D42-58 : ni lecture sur un autre appareil
  // Ogg Vorbis : WebKit ne le lit pas ; ailleurs, le lecteur trouve sa durée.
  if (browserName !== "webkit") await expect.poll(() => viewer.locator("audio").evaluate((a: HTMLAudioElement) => a.duration), { timeout: 10_000 }).toBeGreaterThan(0);
});
