// Appel audio et vidéo À TROIS, de bout en bout par l'interface (conception des appels) : vrai binaire Go (SHH_SALONS=1, SHH_COMPTES=1, relais configuré), vrai relais
// TURN de notre image (`shhcheck turn`, deploy/shhcheck/turn.go, construit ici depuis l'arbre :
// exactement celui que compose.yaml lance en production), trois navigateurs Chromium avec micro
// et caméra factices. Prouve : l'appel se lance, les deux autres le voient et le rejoignent,
// chacun reçoit vraiment l'image et le son des autres, TOUT le média passe par le relais (aucune
// connexion directe : paires de candidats « relay » des deux côtés), micro et caméra se coupent,
// raccrocher retire la tuile chez les autres. Rien à installer : Go suffit (déjà exigé par les tests).
// Droits d'appel (D42-66) : avec un accès offert Pro (pass-helpers.ts), un siège prend le droit
// payant avec un jeton anonyme (une seule requête en porte un par siège) ; sans pass, l'appel est
// gratuit : 2 min, compté par le serveur, puis coupé (message, décompte de 30 min, boutons
// inactifs) pendant que le siège payant reste dans l'appel.
import { randomBytes } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, BrowserContext, Locator, Page } from "@playwright/test";
import { espionner, test as banc } from "./appel-banc";
import { axe, capture, expect } from "./fixtures";
import { inscrire, quitterCompteCree } from "./inscription-helpers";
import { passOffert } from "./pass-helpers";

const test = banc.extend<{ paiementServeur: boolean }>({
  // false : comme la production sans paiement (SHH_PAIEMENT à 0).
  paiementServeur: [true, { option: true }],
  // Paiement activé (sans prestataire, D42-52 ; aucun appel sortant) : appels payants avec un pass
  // Plus ou Pro. Sans paiement (paiementServeur: false, la production d'aujourd'hui) : appels
  // gratuits seulement, toujours proposés (D42-66).
  shhServer: async ({ site, relais, paiementServeur }, use) =>
    use({
      comptes: { cle: new Uint8Array(randomBytes(32)) },
      ...(paiementServeur ? { paiement: true as const } : {}),
      env: { SHH_STATIC_DIR: site, SHH_TURN_URLS: relais.url, SHH_TURN_SECRET_FILE: relais.secretFile },
    }),
});

test.use({
  locale: "fr-FR",
  timezoneId: "Europe/Paris",
  permissions: ["camera", "microphone"],
  // Les options de lancement du projet sont remplacées en bloc : le chemin local du navigateur (playwright.config.ts) est redit.
  launchOptions: { ...(process.env.PW_LOCAL_CHROMIUM === "1" ? { executablePath: "/opt/pw-browsers/chromium" } : {}), args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
});
test.skip(({ browserName }) => browserName !== "chromium", "appel.spec.ts : Chromium (micro et caméra factices)");
test.setTimeout(420_000);

const champ = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator("input"));
const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
/** « Appel vidéo » : bouton de l'en-tête ; sur téléphone (moins de 600 px), dans le ⋮ (13 décembre), ouvert ici. */
async function boutonVideo(page: Page): Promise<Locator> {
  const b = bouton(page, "Appel vidéo");
  if (await b.isVisible()) return b;
  await page.locator("[data-salon-options]").click();
  return page.locator("#salon-options").getByRole("button", { name: "Appel vidéo", exact: true });
}
const appelVideo = async (page: Page) => (await boutonVideo(page)).click();
const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const fil = (page: Page) => page.getByRole("log");
const appel = (page: Page) => page.locator("section[data-appel='dans']");
const tuiles = (page: Page) => appel(page).locator("li.tuile");

/** Pour chaque connexion ouverte : types des candidats choisis, octets reçus en audio et en vidéo, politique ICE. */
async function etatDesConnexions(page: Page) {
  return page.evaluate(async () => {
    const w = window as unknown as { __pcs: RTCPeerConnection[] };
    const out: { politique: string | undefined; local: string; distant: string; audio: number; video: number }[] = [];
    for (const pc of w.__pcs) {
      if (pc.connectionState !== "connected") continue;
      const stats = await pc.getStats();
      let local = "";
      let distant = "";
      let audio = 0;
      let video = 0;
      // Paire choisie par le transport (selectedCandidatePairId) ; « nominated » seul peut encore
      // manquer d'un côté juste après la connexion (statistiques en retard sous charge).
      let choisie = "";
      stats.forEach((s) => {
        if (s.type === "transport" && s.selectedCandidatePairId) choisie = s.selectedCandidatePairId;
      });
      stats.forEach((s) => {
        if (s.type === "candidate-pair" && (choisie ? s.id === choisie : s.nominated && s.state === "succeeded")) {
          local = stats.get(s.localCandidateId)?.candidateType ?? "";
          distant = stats.get(s.remoteCandidateId)?.candidateType ?? "";
        }
        if (s.type === "inbound-rtp" && s.kind === "audio") audio += s.bytesReceived ?? 0;
        if (s.type === "inbound-rtp" && s.kind === "video") video += s.bytesReceived ?? 0;
      });
      out.push({ politique: pc.getConfiguration().iceTransportPolicy, local, distant, audio, video });
    }
    return out;
  });
}

/**
 * Son et image d'une tuile (bogue du 9 décembre : aucun son entre deux iPhone) : son <audio> et,
 * s'il existe, son <video>, avec les pistes de leur flux et l'état de lecture.
 */
async function etatDuSon(tuile: Locator) {
  return tuile.evaluate((li) => {
    const lecteur = (el: HTMLMediaElement | null) => {
      if (!el) return null;
      const f = el.srcObject as MediaStream | null;
      return { muet: el.muted, enPause: el.paused, pret: el.readyState >= 2, pistesSon: f?.getAudioTracks().length ?? 0, pistesImage: f?.getVideoTracks().length ?? 0 };
    };
    return { audio: li.querySelectorAll("audio").length, son: lecteur(li.querySelector("audio")), image: lecteur(li.querySelector("video")) };
  });
}

/** Contraste WCAG entre deux couleurs CSS calculées « rgb(r, g, b) ». */
function contraste(a: string, b: string): number {
  const l = (c: string) => {
    const [r, g, bl] = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map((x) => {
      const v = Number(x) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [l(a), l(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

/**
 * Bouton à deux états de l'écran d'appel (demande du 9 décembre) : enfoncé, il est plein avec un
 * anneau autour ; rend aria-pressed, l'anneau (ombre), et les contrastes de l'anneau sur le fond de
 * l'écran et de l'icône sur le bouton.
 */
async function etatBouton(b: Locator) {
  const s = await b.evaluate((el) => {
    const c = getComputedStyle(el);
    return { presse: el.getAttribute("aria-pressed"), ombre: c.boxShadow, fondBouton: c.backgroundColor, icone: c.color, fondEcran: getComputedStyle(el.closest("section")!).backgroundColor };
  });
  const anneau = s.ombre === "none" ? null : (s.ombre.match(/rgba?\([^)]*\)/g) ?? []).at(-1) ?? null;
  return { presse: s.presse, anneau: anneau !== null, contrasteAnneau: anneau ? contraste(anneau, s.fondEcran) : 0, contrasteIcone: contraste(s.icone, s.fondBouton) };
}

/** Reprise possible sur l'appareil : preuve de membre et état écrits (salon/preuve.ts). */
const repriseEcrite = (page: Page) =>
  page.evaluate(
    (magasins) =>
      new Promise<boolean>((ok, ko) => {
        const r = indexedDB.open("shhdrop-salon");
        r.onerror = () => ko(r.error);
        r.onsuccess = () => {
          const t = r.result.transaction(magasins);
          const n = magasins.map((m) => t.objectStore(m).getAllKeys());
          t.oncomplete = () => (r.result.close(), ok(n.every((q) => q.result.some((k) => k !== "onglet"))));
        };
      }),
    ["preuves", "etats"],
  );

async function inviter(browser: Browser, use: object, lien: string, mdp: string, pseudo: string, pass?: Parameters<typeof passOffert>[1], avant?: (p: Page) => Promise<void>): Promise<{ ctx: BrowserContext; page: Page; erreurs: string[] }> {
  const ctx = await browser.newContext({ ...use, locale: "fr-FR", timezoneId: "Europe/Paris", permissions: ["camera", "microphone"] });
  await espionner(ctx);
  const page = await ctx.newPage();
  if (pass) await passOffert(page, pass);
  await avant?.(page);
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => /Refused to|Content Security Policy/.test(m.text()) && erreurs.push(m.text()));
  await page.goto(lien);
  await champ(page, "Mot de passe de la discussion").fill(mdp);
  await bouton(page, "Continuer").or(bouton(page, "Plus tard")).click();
  await expect(titre(page, "Une discussion qui s'efface")).toBeVisible({ timeout: 30_000 });
  await champ(page, "Pseudonyme pour cette discussion").fill(pseudo);
  await bouton(page, "Entrer dans la discussion").click();
  await expect(fil(page)).toBeVisible();
  return { ctx, page, erreurs };
}

/** A : accès offert Pro (sauf avecPass false), compte, salon créé, entré ; rend le lien et le mot de passe du salon. */
async function salonDeA(page: Page, shh: Parameters<typeof passOffert>[1] & { origin: string }, r: string, avecPass = true): Promise<{ lien: string; mdp: string }> {
  if (avecPass) await passOffert(page, shh);
  await inscrire(page, shh.origin, `Lea${r.slice(0, 4)}`);
  await quitterCompteCree(page);
  await bouton(page, "Créer la discussion").click();
  // Conception du 9 décembre (§1) : plus de page « Salon prêt » ; le salon s'ouvre aussitôt, avec « Invitez » en tête du fil.
  await expect(page.locator("[data-invitez=carte]")).toBeVisible({ timeout: 60_000 });
  const lien = (await page.locator(".cf").filter({ hasText: "Lien d'invitation" }).locator(".val").textContent())!.trim();
  const mdp = (await page.locator(".cf").filter({ hasText: "Mot de passe" }).locator(".val").textContent())!.trim();
  await expect(fil(page)).toBeVisible();
  return { lien, mdp };
}

/** Demandes d'identifiants du relais de la page : jeton d'appel présenté ? demande gratuite ? sonde (n'ouvre rien) ? */
function suivreDemandes(pages: [string, Page][]): { qui: string; jeton: boolean; gratuit: boolean; sonde: boolean }[] {
  const demandes: { qui: string; jeton: boolean; gratuit: boolean; sonde: boolean }[] = [];
  for (const [qui, p] of pages)
    p.on("request", (q) => {
      if (new URL(q.url()).pathname === "/api/rooms/call")
        demandes.push({
          qui,
          jeton: /^PrivateToken token=[A-Za-z0-9_-]{472}$/.test(q.headers()["authorization"] ?? ""),
          gratuit: q.postData() === '{"gratuit":true}',
          sonde: q.postData() === '{"gratuit":true,"sonde":true}',
        });
    });
  return demandes;
}

test("appel vidéo à trois : tout passe par le relais, qui parle, micro, caméra, raccrocher, onglet fermé", async ({ page, context, shh, browser }, info) => {
  const r = randomBytes(4).toString("hex");
  await espionner(context);

  // --- A range un accès offert Pro sur son appareil, crée son compte, puis le salon, et y entre -----
  // (Le pass est d'abord : il appartient à l'appareil, pas au compte, et la session du compte ne
  // survit pas aux pages chargées par passOffert. D42-52 : aucune vente, seul l'accès offert existe.)
  const { lien, mdp } = await salonDeA(page, shh, r);

  // Les trois ont un pass : ce test-ci porte sur le média, sans la coupure des 2 min (test suivant).
  const b = await inviter(browser as Browser, info.project.use, lien, mdp, `Hugo${r.slice(4, 8)}`, shh);
  const c = await inviter(browser as Browser, info.project.use, lien, mdp, `Nora${r.slice(2, 6)}`, shh);
  try {
    // Les trois sont dans le groupe chiffré : un message de A arrive chez B et C.
    await page.getByLabel("Message", { exact: true }).fill(`Avant l'appel ${r}`);
    await page.getByRole("region", { name: "Conversation", exact: true }).getByRole("button", { name: "Envoyer", exact: true }).click();
    for (const p of [b.page, c.page]) await expect(fil(p).getByText(`Avant l'appel ${r}`, { exact: true })).toBeVisible({ timeout: 60_000 });

    // --- Demandes d'identifiants du relais, sur les trois pages : qui porte un jeton anonyme ? -------
    const demandes = suivreDemandes([["A", page], ["B", b.page], ["C", c.page]]);
    // Plus de badge sur les boutons d'appel (D42-66) : tout le monde peut appeler.
    for (const p of [page, b.page, c.page]) await expect(p.locator("[data-appels] .badge")).toHaveCount(0);

    // --- A choisit qui appeler (D42-67) : B seulement ; ça sonne chez B, pas chez C ---------------
    const nomB = `Hugo${r.slice(4, 8)}`;
    const nomC = `Nora${r.slice(2, 6)}`;
    await appelVideo(page);
    const choix = page.getByRole("dialog", { name: "Qui appeler\u202f?" });
    await expect(choix).toBeVisible();
    await expect(choix.getByRole("checkbox", { name: "Tout le monde", exact: true })).toBeChecked();
    await expect(choix.getByRole("button", { name: "Appeler", exact: true })).toBeInViewport({ ratio: 1 });
    await page.waitForFunction(() => (document.querySelector("dialog[open]")?.getAnimations({ subtree: true }) ?? []).every((x) => x.playState !== "running"), undefined, { timeout: 5_000 }).catch(() => undefined);
    await capture(page, "appel-choix");
    await choix.getByRole("checkbox", { name: nomC, exact: true }).uncheck();
    await expect(choix.getByRole("checkbox", { name: "Tout le monde", exact: true })).not.toBeChecked();
    await choix.getByRole("button", { name: "Appeler", exact: true }).click();
    await expect(appel(page)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("En attente des autres participants…")).toBeVisible();
    await expect(appel(page).locator("[data-appeles]")).toContainText(`Ça sonne chez ${nomB}…`);
    const sonnerie = b.page.locator("[data-sonnerie]");
    await expect(sonnerie).toBeVisible({ timeout: 30_000 });
    await expect(sonnerie).toContainText("vous appelle");
    await expect(sonnerie).toContainText("Appel vidéo entrant");
    await expect(c.page.getByText("Appel en cours (1)")).toBeVisible({ timeout: 30_000 });
    await expect(c.page.locator("[data-sonnerie]")).toHaveCount(0);
    // A : une demande sans rien (aucun droit payant encore, 402), puis la même avec UN jeton d'appel
    // (campagne d'essais n° 30).
    expect(demandes).toEqual([{ qui: "A", jeton: false, gratuit: false, sonde: false }, { qui: "A", jeton: true, gratuit: false, sonde: false }]);
    expect(await axe(b.page)).toEqual([]);
    await capture(b.page, "appel-sonnerie");
    await capture(c.page, "appel-bandeau");
    // B décroche : appel vidéo, donc avec la caméra.
    await sonnerie.getByRole("button", { name: "Décrocher", exact: true }).click();
    await expect(appel(b.page)).toBeVisible({ timeout: 30_000 });
    await expect(sonnerie).toHaveCount(0);
    await expect(appel(page).locator("[data-appeles]")).toHaveCount(0, { timeout: 30_000 });

    // --- A ajoute C pendant l'appel ; C refuse (A le voit), puis rejoint de lui-même sans caméra ---
    await bouton(page, "Ajouter un participant").click();
    const ajout = page.getByRole("dialog", { name: "Ajouter à l'appel" });
    await expect(ajout.getByRole("checkbox")).toHaveCount(1);
    await ajout.getByRole("button", { name: "Appeler", exact: true }).click();
    const sonnerieC = c.page.locator("[data-sonnerie]");
    await expect(sonnerieC).toBeVisible({ timeout: 30_000 });
    await sonnerieC.getByRole("button", { name: "Refuser", exact: true }).click();
    await expect(sonnerieC).toHaveCount(0);
    await expect(appel(page).locator("[data-appeles]")).toContainText(`${nomC} a refusé l'appel`, { timeout: 30_000 });
    await expect(c.page.getByText("Appel en cours (2)")).toBeVisible({ timeout: 30_000 });
    await bouton(c.page, "Rejoindre").click(); // sans caméra
    await expect(appel(c.page)).toBeVisible({ timeout: 30_000 });

    // Trois tuiles partout, les deux autres « liées ».
    for (const p of [page, b.page, c.page]) {
      await expect(tuiles(p)).toHaveCount(3, { timeout: 60_000 });
      await expect(tuiles(p).and(p.locator("[data-lien='lie']"))).toHaveCount(2, { timeout: 90_000 });
    }
    // Chacun prend son propre droit payant (un jeton par siège), jamais de demande gratuite.
    for (const qui of ["B", "C"]) expect(demandes.filter((d) => d.qui === qui)).toEqual([{ qui, jeton: false, gratuit: false, sonde: false }, { qui, jeton: true, gratuit: false, sonde: false }]);
    // Écran d'appel plein écran : nombre de participants, durée, pas de temps restant (payant).
    await expect(appel(page)).toBeInViewport();
    await expect(appel(page).locator("[data-appel-nb]")).toHaveText("3\u202fdans l'appel");
    await expect(appel(page).locator("[data-appel-duree]")).toBeVisible();
    await expect(appel(page).locator("[data-appel-reste]")).toHaveCount(0);
    await capture(page, "appel-a-trois");
    expect(await axe(page)).toEqual([]);

    // --- Le média arrive vraiment, et seulement par le relais ----------------------------------------
    await expect
      .poll(
        async () => {
          const e = await etatDesConnexions(page);
          return e.length === 2 && e.every((x) => x.audio > 0) && e.some((x) => x.video > 0);
        },
        { timeout: 60_000 },
      )
      .toBe(true);
    // Chez chacun : deux connexions, chacune par le relais des deux côtés. Attendu jusqu'à ce que la
    // paire choisie soit connue partout (seul A est attendu plus haut ; B et C peuvent finir de se
    // connecter un peu après, sous charge) ; une paire directe ferait toujours échouer.
    const relais = ["relay", "relay", "relay"];
    for (const p of [page, b.page, c.page])
      await expect
        .poll(async () => (await etatDesConnexions(p)).map((x) => [x.politique, x.local, x.distant]), { timeout: 60_000 })
        .toEqual([relais, relais]);
    // A voit l'image de B (caméra allumée) : la vidéo distante avance.
    const videoDeB = tuiles(page).filter({ hasText: `Hugo${r.slice(4, 8)}` }).locator("video");
    await expect.poll(() => videoDeB.evaluate((v: HTMLVideoElement) => v.videoWidth > 0 && v.currentTime > 0), { timeout: 30_000 }).toBe(true);
    // Qui parle : le son factice de Chromium (bips) allume la tuile de qui l'envoie.
    await expect.poll(() => tuiles(page).and(page.locator("[data-parle]")).count(), { timeout: 30_000 }).toBeGreaterThan(0);
    // Un seul appareil photo factice : pas de bouton pour changer de caméra.
    await expect(bouton(b.page, "Changer de caméra (face ou dos)")).toHaveCount(0);
    // C est entré sans caméra : pas d'image, son initiale à la place.
    await expect(tuiles(page).filter({ hasText: `Nora${r.slice(2, 6)}` }).locator(".avatar")).toBeVisible();
    // Son (bogue du 9 décembre, deux iPhone sans son) : chaque autre a son <audio>, jamais muet,
    // qui joue un flux de son SEUL (WebKit laisse muet un flux qui porte aussi une piste vidéo
    // sans image) ; l'image passe par un <video> muet, seulement caméra allumée (B), sans son.
    for (const qui of [nomB, nomC])
      await expect
        .poll(async () => {
          const e = await etatDuSon(tuiles(page).filter({ hasText: qui }));
          return { audio: e.audio, son: e.son };
        }, { timeout: 30_000 })
        .toEqual({ audio: 1, son: { muet: false, enPause: false, pret: true, pistesSon: 1, pistesImage: 0 } });
    expect((await etatDuSon(tuiles(page).filter({ hasText: nomB }))).image).toMatchObject({ muet: true, pistesSon: 0, pistesImage: 1 });
    expect((await etatDuSon(tuiles(page).filter({ hasText: nomC }))).image).toBeNull();
    // Le son ne se lance pas : pas de bouton « Activer le son ».
    await expect(page.locator("[data-appel-son-bloque]")).toHaveCount(0);

    // --- Micro et caméra ---------------------------------------------------------------------------
    // Boutons à deux états (demande du 9 décembre) : enfoncés, pleins avec un anneau autour,
    // contrastés dans les deux thèmes ; relâchés, sans anneau.
    expect(await etatBouton(bouton(b.page, "Couper le micro"))).toMatchObject({ presse: "false", anneau: false });
    await bouton(b.page, "Couper le micro").click();
    await expect(bouton(b.page, "Réactiver le micro")).toBeVisible();
    await b.page.mouse.move(0, 0);
    for (const theme of ["dark", "light"]) {
      await b.page.evaluate((x) => (document.documentElement.dataset.theme = x), theme);
      for (const nom of ["Réactiver le micro", "Éteindre la caméra"]) {
        // Relu jusqu'à la fin des transitions de couleur du changement de thème.
        await expect
          .poll(async () => {
            const e = await etatBouton(bouton(b.page, nom));
            return { presse: e.presse, anneau: e.anneau, anneauAA: e.contrasteAnneau >= 3, iconeAA: e.contrasteIcone >= 4.5 };
          }, { message: `${nom} (${theme})`, timeout: 5_000 })
          .toEqual({ presse: "true", anneau: true, anneauAA: true, iconeAA: true });
      }
      await b.page.waitForFunction(() => document.getAnimations().every((x) => !(x instanceof CSSTransition) || x.playState !== "running"), undefined, { timeout: 5_000 }).catch(() => undefined);
      await capture(b.page, `appel-boutons-${theme}`);
    }
    await b.page.evaluate(() => delete document.documentElement.dataset.theme);
    await bouton(b.page, "Éteindre la caméra").click();
    await expect(tuiles(page).filter({ hasText: `Hugo${r.slice(4, 8)}` }).locator(".avatar")).toBeVisible({ timeout: 30_000 });
    await bouton(c.page, "Allumer la caméra").click();
    await expect(tuiles(page).filter({ hasText: `Nora${r.slice(2, 6)}` }).locator(".avatar")).toHaveCount(0, { timeout: 30_000 });

    // --- Raccrocher -----------------------------------------------------------------------------------
    await bouton(page, "Raccrocher").click();
    await expect(appel(page)).toHaveCount(0);
    await expect(page.getByText("Appel en cours (2)")).toBeVisible({ timeout: 30_000 });
    for (const p of [b.page, c.page]) await expect(tuiles(p)).toHaveCount(2, { timeout: 30_000 });
    // Onglet de C fermé sans raccrocher : B le voit partir tout de suite, sans
    // attendre les 40 s d'absence.
    await c.page.close();
    await expect(appel(b.page)).toHaveCount(0, { timeout: 10_000 });
    // Plus personne : le bandeau disparaît, les boutons d'appel reviennent.
    await expect(bouton(page, "Appel audio")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/Appel en cours/)).toHaveCount(0);

    expect(b.erreurs).toEqual([]);
    expect(c.erreurs).toEqual([]);
  } finally {
    await b.ctx.close();
    await c.ctx.close();
  }
});

// À deux : l'attente se lit en entier au-dessus des boutons, le raccroché termine l'appel des deux
// côtés tout de suite, et la durée dite est la même (la sonnerie ne compte pas).
test("à deux : attente lisible, raccrocher termine l'appel des deux côtés, même durée ; refusé, sans réponse", async ({ page, context, shh, browser }, info) => {
  const r = randomBytes(4).toString("hex");
  await espionner(context);
  const { lien, mdp } = await salonDeA(page, shh, r);
  const b = await inviter(browser as Browser, info.project.use, lien, mdp, `Hugo${r.slice(4, 8)}`, shh); // avec un pass : sans lui, le 2e appel serait refusé (attente)
  try {
    await appelVideo(page);
    await expect(appel(page).getByText("En attente des autres participants…")).toBeVisible({ timeout: 30_000 });
    await expect(tuiles(page).locator("video")).toBeVisible();
    await capture(page, "appel-seul-video");
    expect(await appel(page).locator(".centre").evaluate((c) => c.scrollHeight - c.clientHeight)).toBeLessThanOrEqual(1);
    // La sonnerie dure : la durée ne doit partir qu'au décroché.
    await page.waitForTimeout(8_000);
    await expect(appel(page).locator("[data-appel-duree]")).toHaveCount(0);
    await b.page.locator("[data-sonnerie]").getByRole("button", { name: "Décrocher", exact: true }).click();
    await expect(tuiles(page).and(page.locator("[data-lien='lie']"))).toHaveCount(1, { timeout: 90_000 });
    await expect(tuiles(b.page).and(b.page.locator("[data-lien='lie']"))).toHaveCount(1, { timeout: 90_000 });
    await page.waitForTimeout(3_000);
    await bouton(b.page, "Raccrocher").click();
    for (const p of [page, b.page]) await expect(appel(p)).toHaveCount(0, { timeout: 10_000 });
    const durees: number[] = [];
    for (const p of [page, b.page]) {
      const x = (await fil(p).getByText(/Appel terminé/).textContent())!;
      const [, m, s] = /·\s*(?:(\d+)\s*min)?\s*(?:(\d+)\s*s)?/u.exec(x)!;
      durees.push(Number(m ?? 0) * 60 + Number(s ?? 0));
    }
    expect(durees[0]).toBeGreaterThan(0);
    expect(Math.abs(durees[0]! - durees[1]!)).toBeLessThanOrEqual(2);

    // Refusé : raccroché tout de suite, l'issue reste un moment à l'écran, puis dans le fil.
    const issue = page.locator("[data-appel-issue]");
    await appelVideo(page);
    await b.page.locator("[data-sonnerie]").getByRole("button", { name: "Refuser", exact: true }).click();
    await expect(issue).toContainText("a refusé l'appel");
    await expect(appel(page)).toHaveCount(0);
    await expect(fil(page).getByText(/^Appel refusé/)).toBeVisible();
    await capture(page, "appel-refuse");
    await expect(issue).toHaveCount(0, { timeout: 15_000 });
    // Sans réponse : 30 s de sonnerie des deux côtés, puis raccroché.
    await appelVideo(page);
    await expect(b.page.locator("[data-sonnerie]")).toBeVisible();
    await page.waitForTimeout(20_000);
    await expect(appel(page)).toBeVisible();
    await expect(issue).toContainText("ne répond pas", { timeout: 20_000 });
    for (const x of [appel(page), b.page.locator("[data-sonnerie]")]) await expect(x).toHaveCount(0);
    await expect(fil(page).getByText(/^Appel sans réponse/)).toBeVisible();
  } finally {
    await b.ctx.close();
  }
});

// Deux invités prennent le même pseudonyme pendant leur appel (réception de C retenue : il ne voit
// pas que B l'a pris avant lui). L'appel continue, C choisit un autre pseudonyme par-dessus ; puis
// chaque façon de finir relâche vraiment micro et caméra.
test("pseudonyme pris par un autre pendant un appel : l'appel continue, un autre est demandé ; ensuite micro et caméra relâchés", async ({ page, context, shh, browser }, info) => {
  const r = randomBytes(4).toString("hex");
  await espionner(context);
  const { lien, mdp } = await salonDeA(page, shh, r);
  const b = await inviter(browser as Browser, info.project.use, lien, mdp, "Hugo", shh);
  let retenir = false;
  const retenus: (() => void)[] = [];
  const c = await inviter(browser as Browser, info.project.use, lien, mdp, "Lina", shh, (p) =>
    p.routeWebSocket(/.*/, (ws) => {
      ws.connectToServer().onMessage((m) => {
        if (retenir) retenus.push(() => ws.send(m));
        else ws.send(m);
      });
    }),
  );
  const pistes = (p: Page) => p.evaluate(() => (window as unknown as { __pistes: MediaStreamTrack[] }).__pistes.map((t) => t.readyState));
  const moi = (p: Page) => p.locator("[data-salon-moi]");
  const champPseudo = (p: Page) => moi(p).getByLabel("Pseudonyme pour cette discussion", { exact: true });
  const enregistrer = (p: Page) => moi(p).getByRole("button", { name: "Enregistrer", exact: true });
  const renommer = async (p: Page, pseudo: string) => {
    await bouton(p, "Réduire l'appel").click();
    await p.locator("[data-salon-options]").click();
    await p.locator("[data-opt-params]").click();
    await bouton(p, "Changer de pseudonyme").click();
    await champPseudo(p).fill(pseudo);
  };
  try {
    await appelVideo(b.page);
    await b.page.getByRole("dialog").getByRole("button", { name: /^Appeler/ }).click();
    await c.page.locator("[data-sonnerie]").getByRole("button", { name: "Décrocher", exact: true }).click();
    for (const p of [b.page, c.page]) await expect(tuiles(p).and(p.locator("[data-lien='lie']"))).toHaveCount(1, { timeout: 90_000 });
    await renommer(b.page, "Zedbis");
    await renommer(c.page, "Zedbis");
    retenir = true;
    await enregistrer(b.page).click();
    await expect(champPseudo(b.page)).toHaveCount(0);
    await expect(page.getByRole("log").getByText(/Zedbis/).first()).toBeVisible();
    await enregistrer(c.page).click();
    await expect(champPseudo(c.page)).toHaveCount(0);
    retenir = false;
    for (const f of retenus) f();

    // Dit aussitôt, sans attendre un message ; l'appel n'a pas bougé.
    await expect(moi(c.page).getByText("Ce pseudonyme vient d'être pris par quelqu'un d'autre. Choisissez-en un autre.")).toBeVisible();
    await expect(appel(c.page)).toBeVisible();
    expect(await pistes(c.page)).toEqual(["live", "live"]);
    await capture(c.page, "appel-pseudo-refuse");
    await champPseudo(c.page).fill("Zedter");
    await enregistrer(c.page).click();
    await expect(champPseudo(c.page)).toHaveCount(0);
    await expect(fil(page).getByText(/Zedter/).first()).toBeVisible();
    await expect(tuiles(b.page).and(b.page.locator("[data-lien='lie']"))).toHaveCount(1);

    // C quitte la discussion en plein appel, B raccroche.
    await c.page.keyboard.press("Escape");
    await c.page.locator("[data-salon-options]").click();
    await c.page.locator("[data-opt-quitter]").click();
    await c.page.locator("dialog[open]").getByRole("button", { name: /^Quitter/ }).click();
    await expect(appel(c.page)).toHaveCount(0);
    expect(await pistes(c.page)).toEqual(["ended", "ended"]);
    await b.page.keyboard.press("Escape");
    await bouton(b.page, "Raccrocher").click();
    await expect(appel(b.page)).toHaveCount(0);
    expect(await pistes(b.page)).toEqual(["ended", "ended"]);
    expect([...b.erreurs, ...c.erreurs]).toEqual([]);
  } finally {
    await b.ctx.close();
    await c.ctx.close();
  }
});

// D42-66 : appel gratuit. A (pass Pro) appelle ; B, sans pass, rejoint en gratuit : temps restant
// affiché, coupé à 2 min (compté par le serveur), message et décompte de 30 min, boutons
// inactifs ; A reste dans l'appel et lit pourquoi B est parti (APPELS-10). B ne présente jamais
// de jeton : {} (402), la sonde (n'ouvre rien), puis {"gratuit":true} (la fenêtre part au
// décroché, n° 8).
test("appel gratuit : 2 minutes, coupé pour le gratuit seulement, décompte de l'attente", async ({ page, context, shh, browser }, info) => {
  const r = randomBytes(4).toString("hex");
  await espionner(context);
  const { lien, mdp } = await salonDeA(page, shh, r);
  const b = await inviter(browser as Browser, info.project.use, lien, mdp, `Hugo${r.slice(4, 8)}`);
  try {
    const demandes = suivreDemandes([["A", page], ["B", b.page]]);
    // B est en train d'écrire (clavier ouvert sur un téléphone) quand l'appel arrive.
    const saisieB = b.page.getByLabel("Message", { exact: true });
    await saisieB.click();
    await saisieB.pressSequentially("Je tape");
    await expect(saisieB).toBeFocused();
    // Une seule autre personne en ligne : pas de choix, ça sonne chez elle.
    await bouton(page, "Appel audio").click();
    await expect(appel(page)).toBeVisible({ timeout: 30_000 });
    const sonnerie = b.page.locator("[data-sonnerie]");
    await expect(sonnerie).toBeVisible({ timeout: 30_000 });
    await expect(sonnerie).toContainText("Appel audio entrant");
    // Clavier fermé tout seul (demande du 9 décembre) : le champ perd le focus, sans que rien
    // d'autre ne le prenne ; le texte tapé reste ; l'appel est toujours dit au lecteur d'écran.
    await expect(saisieB).not.toBeFocused();
    expect(await b.page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await expect(saisieB).toHaveValue("Je tape");
    await expect(b.page.locator(".live[aria-live='polite']")).toContainText("vous appelle");
    // Lecture du son refusée par le navigateur chez B (simulée, voir espionner) : bouton visible.
    await b.page.evaluate(() => ((window as unknown as { __bloquerSon: boolean }).__bloquerSon = true));
    // Décrocher (vert) à gauche, Refuser (rouge) à droite.
    const xDec = (await sonnerie.getByRole("button", { name: "Décrocher", exact: true }).boundingBox())!.x;
    const xRef = (await sonnerie.getByRole("button", { name: "Refuser", exact: true }).boundingBox())!.x;
    expect(xDec).toBeLessThan(xRef);
    await sonnerie.getByRole("button", { name: "Décrocher", exact: true }).click();
    await expect(appel(b.page)).toBeVisible({ timeout: 30_000 });
    expect(demandes.filter((d) => d.qui === "B")).toEqual([
      { qui: "B", jeton: false, gratuit: false, sonde: false },
      { qui: "B", jeton: false, gratuit: false, sonde: true },
      { qui: "B", jeton: false, gratuit: true, sonde: false },
    ]);
    await expect(appel(b.page).locator("[data-appel-reste]")).toContainText(/Appel gratuit\s*: encore 1:[0-5]\d/u);
    await expect(appel(page).locator("[data-appel-reste]")).toHaveCount(0);
    for (const p of [page, b.page]) await expect(tuiles(p).and(p.locator("[data-lien='lie']"))).toHaveCount(1, { timeout: 90_000 });
    // « Activer le son » : visible tant que la lecture est refusée ; un geste la relance.
    const bloque = appel(b.page).locator("[data-appel-son-bloque]");
    await expect(bloque).toBeVisible({ timeout: 30_000 });
    await expect(bloque).toContainText("Le navigateur n'a pas lancé le son de l'appel.");
    expect(await axe(b.page)).toEqual([]);
    await capture(b.page, "appel-son-bloque");
    // Le geste (clic) relance la lecture ; le refus reste en place pour les lectures sans geste.
    await bloque.getByRole("button", { name: "Activer le son", exact: true }).click();
    await expect(bloque).toHaveCount(0);
    await expect.poll(async () => (await etatDuSon(appel(b.page).locator("li.tuile[data-siege]"))).son, { timeout: 30_000 }).toEqual({ muet: false, enPause: false, pret: true, pistesSon: 1, pistesImage: 0 });
    // Appel audio : aucun <video> pour l'autre, son seul.
    expect((await etatDuSon(appel(b.page).locator("li.tuile[data-siege]"))).image).toBeNull();
    expect(await axe(b.page)).toEqual([]);
    await capture(b.page, "appel-gratuit");

    // Écran réduit puis agrandi : la conversation revient, l'appel continue.
    await bouton(b.page, "Réduire l'appel").click();
    await expect(fil(b.page)).toBeInViewport();
    // Réduit : les participants restent visibles en petit au-dessus de la conversation.
    await expect(appel(b.page).locator("li.tuile")).toHaveCount(2);
    for (const x of await appel(b.page).locator("li.tuile").all()) await expect(x).toBeInViewport();
    // Barre réduite : téléphone à gauche, boutons de même taille, chacun avec son libellé dessous.
    await expect(appel(b.page).locator(".tel")).toBeVisible();
    const cmds = appel(b.page).locator("[data-commandes] .cmd");
    await expect(cmds.locator(".lib")).toHaveText(["Micro", "Agrandir", "Raccrocher"]);
    const tailles = await cmds.locator("button").evaluateAll((els) => els.map((e) => `${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));
    expect(new Set(tailles).size).toBe(1);
    await capture(b.page, "appel-reduit");
    // Menu « ⋮ » au-dessus de l'appel réduit : chaque entrée se touche.
    const options = bouton(b.page, "Options de la discussion");
    await options.click();
    for (const o of await b.page.locator("#salon-options li button").all()) await o.click({ trial: true });
    await options.click();
    await bouton(b.page, "Agrandir").click();

    // À 2 min : B est coupé, A reste (seul).
    await expect(appel(b.page)).toHaveCount(0, { timeout: 150_000 });
    const attente = b.page.locator("[data-appel-attente]");
    await expect(attente).toContainText("Appel gratuit terminé");
    await expect(attente).toContainText(/Prochain appel gratuit dans cette discussion dans (29|30):\d\d/u);
    await expect(attente.getByRole("link", { name: "Voir les offres", exact: true })).toHaveAttribute("href", "/pricing");
    await expect(appel(page)).toBeVisible();
    await expect(appel(page).locator("[data-appel-depart]")).toContainText("fin de son appel gratuit", { timeout: 30_000 });
    await expect(tuiles(page)).toHaveCount(1, { timeout: 30_000 });
    // Seul : le raccroché dans une minute est annoncé (n° 29).
    await expect(appel(page).locator("[data-appel-seul]")).toContainText("il se terminera dans");
    // Pendant l'attente : rejoindre est inactif pour B.
    await expect(b.page.getByText("Appel en cours (1)")).toBeVisible({ timeout: 30_000 });
    await expect(bouton(b.page, "Rejoindre")).toBeDisabled();
    expect(await axe(b.page)).toEqual([]);
    await capture(b.page, "appel-attente");
    await bouton(page, "Raccrocher").click();
    // Inactif par aria-disabled : touché, il dit pourquoi (APPELS-5, MOBILE-19).
    await expect(bouton(b.page, "Appel audio")).toHaveAttribute("aria-disabled", "true", { timeout: 30_000 });
    // force : Playwright tient un bouton aria-disabled pour inactif et attendrait sans fin ; la
    // personne, elle, peut le toucher (c'est ce qu'on vérifie).
    await bouton(b.page, "Appel audio").click({ force: true });
    await expect(b.page.locator("[data-appels-avis]")).toContainText("Prochain appel gratuit dans cette discussion");
    // Téléphone : « Appel vidéo » du ⋮, inactif de même, renvoie au même décompte.
    if (info.project.use.isMobile) {
      await b.page.locator("[data-salon-options]").click();
      const video = b.page.locator("[data-opt-video]");
      await expect(video).toHaveAttribute("aria-disabled", "true");
      await expect(video).toHaveAttribute("aria-describedby", "appel-attente");
      await expect(b.page.locator("#appel-attente")).toHaveCount(1);
      await b.page.keyboard.press("Escape");
    }
    await expect(appel(b.page)).toHaveCount(0);
    expect(b.erreurs).toEqual([]);
  } finally {
    await b.ctx.close();
  }
});

// Production d'aujourd'hui (bug du 10 décembre 2026) : relais configuré, paiement fermé. Les appels
// gratuits doivent rester ouverts partout : à l'entrée, et après un rechargement, où le site les
// lit dans GET /api/status (reprise d'un salon). « ferme » y grisait les boutons d'appel.
test.describe("production : paiement fermé", () => {
  test.use({ paiementServeur: false });

  test("appels ouverts sans paiement, aussi après un rechargement : l'appel sonne chez l'autre", async ({ page, context, shh, browser }, info) => {
    const r = randomBytes(4).toString("hex");
    await espionner(context);
    const { lien, mdp } = await salonDeA(page, shh, r, false);
    const b = await inviter(browser as Browser, info.project.use, lien, mdp, `Hugo${r.slice(4, 8)}`);
    try {
      const st = (await (await page.request.get(shh.origin + "/api/status")).json()) as { services: { appels: string; paiement: string } };
      expect(st.services).toMatchObject({ appels: "ok", paiement: "ferme" });
      // Reprise du salon par le rechargement : boutons d'appel actifs.
      // La preuve se calcule pendant que la personne tape son pseudonyme ; le test, lui, va plus vite.
      await expect.poll(() => repriseEcrite(b.page)).toBe(true);
      await b.page.reload();
      await champ(b.page, "Mot de passe de la discussion").fill(mdp);
      await bouton(b.page, "Continuer").or(bouton(b.page, "Plus tard")).click();
      await expect(fil(b.page)).toBeVisible({ timeout: 60_000 });
      await expect(bouton(b.page, "Appel audio")).not.toHaveAttribute("aria-disabled", "true", { timeout: 30_000 });
      await expect(await boutonVideo(b.page)).not.toHaveAttribute("aria-disabled", "true", { timeout: 30_000 });
      if (await b.page.locator("#salon-options").isVisible()) await b.page.keyboard.press("Escape");
      // Et l'appel part vraiment : il sonne chez A, qui décroche ; l'appel est gratuit.
      await bouton(b.page, "Appel audio").click();
      await expect(appel(b.page)).toBeVisible({ timeout: 30_000 });
      const sonnerie = page.locator("[data-sonnerie]");
      await expect(sonnerie).toBeVisible({ timeout: 30_000 });
      await sonnerie.getByRole("button", { name: "Décrocher", exact: true }).click();
      await expect(appel(page)).toBeVisible({ timeout: 30_000 });
      for (const p of [page, b.page]) await expect(tuiles(p).and(p.locator("[data-lien='lie']"))).toHaveCount(1, { timeout: 90_000 });
      await expect(appel(b.page).locator("[data-appel-reste]")).toContainText(/Appel gratuit/u);
      expect(b.erreurs).toEqual([]);
    } finally {
      await b.ctx.close();
    }
  });
});

/** A appelle, B décroche : chacun voit l'autre relié. */
async function appelerADeux(a: Page, b: Page): Promise<void> {
  await appelVideo(a);
  const choix = a.getByRole("dialog", { name: "Qui appeler\u202f?" });
  await expect(choix.or(appel(a))).toBeVisible({ timeout: 30_000 });
  if (await choix.isVisible()) await choix.getByRole("button", { name: "Appeler", exact: true }).click();
  await b.locator("[data-sonnerie]").getByRole("button", { name: "Décrocher", exact: true }).click({ timeout: 30_000 });
  await relies(a, b);
}
async function relies(...pages: Page[]): Promise<void> {
  for (const p of pages) await expect(tuiles(p).and(p.locator("[data-lien='lie']"))).toHaveCount(1, { timeout: 90_000 });
}
/** Le son de l'autre arrive (octets reçus qui augmentent), par le relais des deux côtés. */
async function sonParLeRelais(p: Page): Promise<void> {
  const recu = async () => {
    const [c] = await etatDesConnexions(p);
    return c && c.local === "relay" && c.distant === "relay" ? c.audio : 0;
  };
  const avant = await recu();
  await expect.poll(recu, { timeout: 60_000 }).toBeGreaterThan(avant + 1_000);
}

test("relais coupé pendant un appel à deux, puis revenu : la coupure se voit, l'appel se relie seul et le son revient", async ({ page, context, shh, browser, relais }, info) => {
  const r = randomBytes(4).toString("hex");
  await espionner(context);
  const { lien, mdp } = await salonDeA(page, shh, r);
  const b = await inviter(browser as Browser, info.project.use, lien, mdp, `Hugo${r.slice(4, 8)}`, shh);
  await appelerADeux(page, b.page);
  for (const p of [page, b.page]) await sonParLeRelais(p);
  await relais.arreter();
  for (const p of [page, b.page]) await expect(tuiles(p).and(p.locator("[data-lien='lie']"))).toHaveCount(0, { timeout: 60_000 });
  await relais.lancer();
  await relies(page, b.page);
  for (const p of [page, b.page]) await sonParLeRelais(p);
  expect(b.erreurs).toEqual([]);
  await b.ctx.close();
});

test.describe("relais joint en TCP seulement (UDP bloqué)", () => {
  test.use({ transport: "tcp" });
  test("appel à deux : relié, le son passe", async ({ page, context, shh, browser }, info) => {
    expect(process.env.HTTPS_PROXY ?? process.env.https_proxy, "Chromium ferait passer le relais en TCP par ce proxy : relancer sans lui (env -u HTTPS_PROXY -u https_proxy)").toBeUndefined();
    const r = randomBytes(4).toString("hex");
    await espionner(context);
    const { lien, mdp } = await salonDeA(page, shh, r);
    const b = await inviter(browser as Browser, info.project.use, lien, mdp, `Hugo${r.slice(4, 8)}`, shh);
    await appelerADeux(page, b.page);
    for (const p of [page, b.page]) await sonParLeRelais(p);
    expect(b.erreurs).toEqual([]);
    await b.ctx.close();
  });
});

/**
 * Image de téléphone tenu droit (bogue du 11 décembre : « la vidéo ne voit pas bien ma tête, le
 * carré est trop petit, il faut pencher le téléphone ») : caméra factice EN HAUTEUR (360 × 640,
 * bandes blanches en haut et en bas). L'image de l'autre doit être montrée entière (tuile à la forme
 * de l'image, rien de coupé) et en grand, la nôtre en vignette dans un coin.
 */
function cameraEnHauteur(): string {
  const [l, h] = [360, 640];
  const y = Buffer.alloc(l * h, 128);
  y.fill(235, 0, l * 64);
  y.fill(235, l * (h - 64));
  const uv = Buffer.alloc((l / 2) * (h / 2) * 2, 128);
  const image = Buffer.concat([Buffer.from("FRAME\n"), y, uv]);
  const chemin = join(mkdtempSync(join(tmpdir(), "shh-camera-")), "hauteur.y4m");
  writeFileSync(chemin, Buffer.concat([Buffer.from(`YUV4MPEG2 W${l} H${h} F10:1 Ip A1:1 C420jpeg\n`), image, image]));
  return chemin;
}

test("image en hauteur (téléphone tenu droit), à deux : l'image de l'autre entière et en grand, la nôtre en vignette", async ({ browser, shh }, info) => {
  // Un navigateur à part, dont la caméra factice filme en hauteur.
  const nav = await (browser as Browser).browserType().launch({
    ...(process.env.PW_LOCAL_CHROMIUM === "1" ? { executablePath: "/opt/pw-browsers/chromium" } : {}),
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${cameraEnHauteur()}`],
  });
  try {
    const r = randomBytes(4).toString("hex");
    const contexte = nav.newContext.bind(nav);
    nav.newContext = async (o) => {
      const c = await contexte(o);
      await shh.garder(c);
      return c;
    };
    const ctx = await nav.newContext({ ...info.project.use, locale: "fr-FR", timezoneId: "Europe/Paris", permissions: ["camera", "microphone"] });
    await espionner(ctx);
    const page = await ctx.newPage();
    const { lien, mdp } = await salonDeA(page, shh, r);
    const b = await inviter(nav, info.project.use, lien, mdp, `Hugo${r.slice(4, 8)}`, shh);
    await appelVideo(page);
    const choix = page.getByRole("dialog", { name: "Qui appeler\u202f?" });
    await expect(choix.or(appel(page))).toBeVisible({ timeout: 30_000 });
    if (await choix.isVisible()) await choix.getByRole("button", { name: "Appeler", exact: true }).click();
    const sonnerie = b.page.locator("[data-sonnerie]");
    await expect(sonnerie).toBeVisible({ timeout: 30_000 });
    await sonnerie.getByRole("button", { name: "Décrocher", exact: true }).click();
    for (const p of [page, b.page]) {
      const autre = tuiles(p).and(p.locator(":not(.moi)"));
      const video = autre.locator("video");
      await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth > 0 && v.currentTime > 0).catch(() => false), { timeout: 60_000 }).toBe(true);
      await expect(appel(p).locator("ul.tuiles.duo")).toHaveCount(1);
      // Image reçue en hauteur, tuile de la même forme : rien n'est coupé.
      await expect
        .poll(() =>
          video.evaluate((v: HTMLVideoElement) => {
            const t = v.parentElement!.getBoundingClientRect();
            return Math.abs(t.width / t.height - v.videoWidth / v.videoHeight) / (v.videoWidth / v.videoHeight) < 0.02;
          }),
        )
        .toBe(true);
      const m = await video.evaluate((v: HTMLVideoElement) => ({ image: v.videoWidth / v.videoHeight, part: v.parentElement!.getBoundingClientRect().height / innerHeight }));
      // Téléphone tenu droit : l'image part en hauteur, entière (360 × 640), jamais recoupée en
      // carré ; ordinateur (écran en largeur) : l'image demandée en largeur.
      if (info.project.use.isMobile) expect(m.image).toBeCloseTo(360 / 640, 2);
      // En grand : plus de la moitié de la hauteur de l'écran.
      expect(m.part).toBeGreaterThan(0.5);
      await expect(autre).toBeInViewport({ ratio: 1 });
      // La nôtre : vignette dans le coin, entière, plus petite.
      const moi = tuiles(p).and(p.locator(".moi"));
      await expect(moi).toBeInViewport({ ratio: 1 });
      const [bm, ba] = [(await moi.boundingBox())!, (await autre.boundingBox())!];
      expect(bm.height).toBeLessThan(ba.height / 2);
      // Dans le coin haut droit de l'image de l'autre, par-dessus.
      expect(bm.x + bm.width).toBeLessThanOrEqual(ba.x + ba.width);
      expect(bm.x).toBeGreaterThan(ba.x + ba.width / 2);
      expect(bm.y).toBeGreaterThanOrEqual(ba.y);
      // Les boutons restent visibles sous l'image.
      await expect(appel(p).locator("[data-commandes]")).toBeInViewport({ ratio: 1 });
    }
    await capture(page, "appel-duo-hauteur-a");
    await capture(b.page, "appel-duo-hauteur-b");
    expect(b.erreurs).toEqual([]);
  } finally {
    await nav.close();
  }
});
