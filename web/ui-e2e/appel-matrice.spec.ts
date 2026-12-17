// Matrice des appels ENTRE MOTEURS (demande du propriétaire du 9 décembre) : pour chaque paire de
// moteurs (Chromium, WebKit, Firefox), deux invités X et Y, chacun dans son moteur, s'appellent par
// l'interface, avec le vrai binaire Go, le vrai relais TURN de notre image (`shhcheck turn`) et le
// vrai code d'appel (salon/appel.ts, Appel.svelte). Rien n'est simulé hormis le micro et la caméra
// (périphériques factices de chaque moteur, qui émettent un son et une image).
//
// Pourquoi des invités : seul Chromium a un authentificateur virtuel (passkey du compte). A, le
// créateur, a donc un compte dans Chromium ; il crée le salon puis reste à l'écart, sans appeler.
// X et Y entrent comme invités (sans compte, comme tout invité réel), chacun avec un accès offert
// Pro (appel payant : pas de coupure des 2 min pendant l'essai). X entre avant Y : son siège est
// plus petit, c'est donc toujours X qui fait l'offre WebRTC (appel.ts) ; la paire inverse
// (moteur de Y, moteur de X) échange les rôles d'offre et de réponse.
//
// Chaque case couvre, dans les deux sens (X→Y et Y→X), avec des mesures RÉELLES lues dans la page
// qui reçoit :
//  a) appel audio (X appelle, Y décroche) : son reçu sur l'élément <audio> de la tuile (lecture en
//     cours, readyState ≥ 2, non muet ; totalAudioEnergy de l'inbound-rtp qui croît ; audioLevel du
//     récepteur > 0) ; aucun <video> pour l'autre ;
//  b) appel vidéo (Y appelle, X décroche) : son comme en a, et image (framesDecoded qui croît,
//     videoWidth > 0) ;
//  c) caméra de X coupée, puis celle de Y : l'appel reste, le son passe dans les deux sens, l'image
//     disparaît ; X la rallume, puis Y : l'image revient (framesDecoded repart) ;
//  d) micro de X coupé : Y ne reçoit plus d'énergie de X, X entend toujours Y ; réactivé : le son
//     revient ; puis pareil pour Y ;
//  et, partout : paires de candidats choisies « relay » des deux côtés (aucun média direct).
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, devices, firefox, webkit, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { siteComptes } from "./comptes-site";
import { expect, test as base } from "./fixtures";
import { creerSalonInvitez, quitterCompteCree } from "./inscription-helpers";
import { passOffert } from "./pass-helpers";

const SHHCHECK = fileURLToPath(new URL("../../deploy/shhcheck", import.meta.url));

type Moteur = "chromium" | "webkit" | "firefox";
/** Moteurs essayés : SHH_APPEL_MOTEURS=chromium,webkit,firefox (défaut : Chromium et WebKit, ceux de la CI). */
const MOTEURS = (process.env.SHH_APPEL_MOTEURS ?? "chromium,webkit").split(",").filter((m): m is Moteur => m === "chromium" || m === "webkit" || m === "firefox");
const PAIRES: [Moteur, Moteur][] = MOTEURS.flatMap((x) => MOTEURS.map((y) => [x, y] as [Moteur, Moteur]));

function adresse(): string | null {
  for (const l of Object.values(networkInterfaces())) for (const a of l ?? []) if (a.family === "IPv4" && !a.internal) return a.address;
  return null;
}
function portLibre(): Promise<number> {
  return new Promise((ok, ko) => {
    const s = createServer();
    s.once("error", ko);
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => ok(p));
    });
  });
}

// SONDE TEMPORAIRE (diagnostic WebKit, à retirer) : journal GStreamer de WebKit.
const SONDE_GST = mkdtempSync(join(tmpdir(), "shh-gst-"));

const LOCAL_CHROMIUM = process.env.PW_LOCAL_CHROMIUM === "1" ? { executablePath: "/opt/pw-browsers/chromium" } : {};

/** Lance un moteur avec micro et caméra factices (chacun émet un son et une image). */
function lancer(m: Moteur): Promise<Browser> {
  if (m === "chromium") return chromium.launch({ ...LOCAL_CHROMIUM, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
  // Le banc fusionne les options de lancement du projet (chemin local de Chromium) avec celles
  // données ici : le chemin est donc remis à vide pour les autres moteurs.
  // WebKit de Playwright : périphériques factices d'office (MockRealtimeMediaSource).
  if (m === "webkit") return webkit.launch({ executablePath: undefined, env: { ...process.env, GST_DEBUG: "2,webkit*:4", GST_DEBUG_NO_COLOR: "1", GST_DEBUG_FILE: join(SONDE_GST, "gst-%p.log") } });
  return firefox.launch({ executablePath: undefined, firefoxUserPrefs: { "media.navigator.streams.fake": true, "media.navigator.permission.disabled": true } });
}

const test = base.extend<{ relais: { url: string; secretFile: string } }, { site: string; shhcheck: string; moteurs: (m: Moteur) => Promise<Browser> }>({
  site: [async ({}, use) => use(await siteComptes()), { scope: "worker", timeout: 360_000 }],
  shhcheck: [
    async ({}, use) => {
      const dir = mkdtempSync(join(tmpdir(), "shh-shhcheck-"));
      const bin = join(dir, "shhcheck");
      execFileSync("go", ["build", "-o", bin, "."], { cwd: SHHCHECK, stdio: "inherit", env: { ...process.env, CGO_ENABLED: "0" } });
      try {
        await use(bin);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    { scope: "worker", timeout: 300_000 },
  ],
  // Un navigateur par moteur et par worker, lancé à la première demande.
  moteurs: [
    async ({}, use) => {
      const ouverts = new Map<Moteur, Promise<Browser>>();
      await use((m) => {
        let b = ouverts.get(m);
        if (!b) ouverts.set(m, (b = lancer(m)));
        return b;
      });
      for (const b of ouverts.values()) await (await b).close();
    },
    { scope: "worker", timeout: 120_000 },
  ],
  relais: async ({ shhcheck }, use) => {
    const ip = adresse()!;
    const port = await portLibre();
    const dir = mkdtempSync(join(tmpdir(), "shh-turn-"));
    const secretFile = join(dir, "turn.secret");
    writeFileSync(secretFile, randomBytes(24).toString("hex") + "\n");
    chmodSync(secretFile, 0o600);
    const proc: ChildProcess = spawn(shhcheck, ["turn"], {
      stdio: "ignore",
      env: { PATH: process.env.PATH ?? "", SHH_TURN_SECRET_FILE: secretFile, SHH_TURN_IP: ip, SHH_TURN_PORT: String(port), SHH_TURN_PORTS: "49160-49400" },
    });
    try {
      await expect.poll(() => {
        try {
          execFileSync(shhcheck, ["stun", `${ip}:${port}`], { stdio: "ignore" });
          return true;
        } catch {
          return false;
        }
      }, { timeout: 15_000 }).toBe(true);
      await use({ url: `turn:${ip}:${port}?transport=udp`, secretFile });
    } finally {
      proc.kill("SIGTERM");
      rmSync(dir, { recursive: true, force: true });
    }
  },
  shhServer: async ({ site, relais }, use) =>
    use({
      comptes: { cle: new Uint8Array(randomBytes(32)) },
      paiement: true,
      env: { SHH_STATIC_DIR: site, SHH_TURN_URLS: relais.url, SHH_TURN_SECRET_FILE: relais.secretFile },
    }),
});

// Un bouton masqué ou absent échoue en 30 s en disant pourquoi (aussi chez X et Y, voir invite).
test.use({ locale: "fr-FR", timezoneId: "Europe/Paris", actionTimeout: 30_000 });
// A (Chromium, authentificateur virtuel) : un seul passage, par le projet Chromium de bureau ; les
// moteurs de X et Y sont lancés ici, quel que soit le projet.
test.skip(({ browserName, isMobile }) => browserName !== "chromium" || isMobile, "matrice : un passage (projet chromium-desktop), moteurs lancés par le test");
test.setTimeout(600_000);

const champ = (page: Page, label: string) => page.getByLabel(label, { exact: true }).and(page.locator("input"));
const bouton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const titre = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const fil = (page: Page) => page.getByRole("log");
const appel = (page: Page) => page.locator("section[data-appel='dans']");
const tuile = (page: Page, nom: string) => appel(page).locator("li.tuile[data-siege]").filter({ hasText: nom });

/** Garde chaque RTCPeerConnection de la page, pour lire ensuite ce qu'elle reçoit. */
async function espionner(ctx: BrowserContext): Promise<void> {
  await ctx.addInitScript(() => {
    const w = window as unknown as { __pcs: RTCPeerConnection[]; RTCPeerConnection: typeof RTCPeerConnection };
    w.__pcs = [];
    const Vrai = w.RTCPeerConnection;
    w.RTCPeerConnection = class extends Vrai {
      constructor(c?: RTCConfiguration) {
        super(c);
        w.__pcs.push(this);
      }
    };
    // SONDE TEMPORAIRE (diagnostic WebKit, à retirer).
    const sonde = (o: object, nom: string, quoi: (x: unknown, a: unknown[]) => string) => {
      try {
        const d = Object.getOwnPropertyDescriptor(o, nom);
        if (!d) return console.log(`[sonde] pas de ${nom}`);
        const f = d.value as (...a: unknown[]) => unknown;
        d.value = function (this: unknown, ...a: unknown[]) {
          const q = `${nom} ${quoi(this, a)}`;
          console.log(`[sonde] → ${q} ${performance.now().toFixed(0)}`);
          const r = f.apply(this, a);
          console.log(`[sonde] ← ${q} ${performance.now().toFixed(0)}`);
          if (r instanceof Promise) void r.then(() => console.log(`[sonde] ⇐ ${q} ${performance.now().toFixed(0)}`), (e) => console.log(`[sonde] ✗ ${q} ${e}`));
          return r;
        };
        Object.defineProperty(o, nom, d);
      } catch (e) {
        console.log(`[sonde] erreur ${nom} ${e}`);
      }
    };
    console.log(`[sonde] prête ${location.href.slice(0, 40)}`);
    sonde(MediaStreamTrack.prototype, "stop", (t) => `${(t as MediaStreamTrack).kind} ${(t as MediaStreamTrack).readyState}`);
    sonde(Vrai.prototype, "close", (p) => (p as RTCPeerConnection).connectionState);
    sonde(RTCRtpSender.prototype, "replaceTrack", (_s, a) => String((a[0] as MediaStreamTrack | null)?.kind ?? null));
    for (const e of ["pointerdown", "pointerup", "click"]) document.addEventListener(e, (ev) => console.log(`[sonde] ${e} ${(ev.target as Element)?.closest?.("button")?.getAttribute("aria-label")} ${performance.now().toFixed(0)}`), true);
    for (const e of ["loadstart", "loadedmetadata", "loadeddata", "canplay", "playing", "waiting", "stalled", "suspend", "emptied", "pause", "error", "abort"])
      document.addEventListener(e, (ev) => {
        const m = ev.target as HTMLMediaElement;
        if (m instanceof HTMLMediaElement) console.log(`[sonde] media ${e} ${m.tagName} ${(m.closest("[data-siege]") as HTMLElement | null)?.dataset.siege ?? "moi"} rs=${m.readyState} ns=${m.networkState} pistes=${(m.srcObject as MediaStream | null)?.getTracks().map((t) => `${t.kind}:${t.readyState}${t.muted ? ",muette" : ""}`).join("+") ?? "-"} err=${m.error?.code ?? "-"} ${performance.now().toFixed(0)}`);
      }, true);
    setInterval(() => console.log(`[sonde] tic ${performance.now().toFixed(0)}`), 2000);
  });
}

async function inscrire(page: Page, origin: string, pseudo: string): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "usb", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
  });
  await page.goto(origin + "/account/sign-up?next=room");
  await champ(page, "Pseudo").fill(pseudo);
  await expect(page.locator("[data-dispo]")).toHaveText("Disponible", { timeout: 30_000 });
  await bouton(page, "Créer avec une passkey").or(bouton(page, "Créer avec mon téléphone")).click();
  await expect(titre(page, "Votre clé de récupération")).toBeVisible({ timeout: 30_000 });
  const cle = (await page.locator("[data-cle] .g").allTextContents()).join("-");
  await bouton(page, "Copier").click();
  await bouton(page, "Je l'ai notée").click();
  const label = (await page.locator("label").filter({ hasText: "Tapez le groupe" }).textContent())!;
  await page.getByLabel(label.trim(), { exact: true }).fill(cle.split("-")[Number(/n°\s*(\d)/u.exec(label)![1]) - 1]!);
  await bouton(page, "Terminer").click();
  await expect(titre(page, "Compte créé.")).toBeVisible({ timeout: 30_000 });
}

const APPAREIL: Record<Moteur, object> = { chromium: devices["Desktop Chrome"], webkit: devices["Desktop Safari"], firefox: devices["Desktop Firefox"] };

/** Invité dans le moteur `m`, avec un accès offert Pro, entré dans le salon. */
async function invite(b: Browser, m: Moteur, shh: Parameters<typeof passOffert>[1] & { origin: string }, lien: string, mdp: string, pseudo: string) {
  // Firefox ne connaît pas les permissions « camera » et « microphone » de Playwright : ses
  // préférences (lancer) accordent micro et caméra factices.
  const ctx = await b.newContext({ ...APPAREIL[m], viewport: { width: 1280, height: 800 }, locale: "fr-FR", timezoneId: "Europe/Paris", ...(m === "firefox" ? {} : { permissions: ["camera", "microphone"] }) });
  // Contexte fait à la main : le actionTimeout du banc ne s'y applique pas, on le redit.
  ctx.setDefaultTimeout(30_000);
  await espionner(ctx);
  const page = await ctx.newPage();
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  const journal: string[] = [];
  page.on("console", (c) => journal.push(`${new Date().toISOString()} ${c.type()} ${c.text()}`));
  await passOffert(page, shh);
  await page.goto(lien);
  await champ(page, "Mot de passe de la discussion").fill(mdp);
  await bouton(page, "Continuer").or(bouton(page, "Plus tard")).click();
  await expect(titre(page, "Une discussion qui s'efface")).toBeVisible({ timeout: 30_000 });
  await champ(page, "Pseudonyme pour cette discussion").fill(pseudo);
  await bouton(page, "Entrer dans la discussion").click();
  await expect(fil(page)).toBeVisible({ timeout: 30_000 });
  return { ctx, page, erreurs, journal };
}

type Mesure = {
  /** Élément <audio> de la tuile : présent, lecture en cours, prêt, non muet, une piste de son seule. */
  audio: { enPause: boolean; pret: boolean; muet: boolean; pistesSon: number; pistesImage: number } | null;
  /** Diagnostic, jamais comparé : readyState, currentTime, piste muette ou finie. */
  etat: string | null;
  /** Statistiques du récepteur de la piste jouée par ce <audio>. */
  energie: number | null;
  niveau: number | null;
  codecSon: string | null;
  /** Élément <video> de la tuile (null : pas d'image montrée). */
  video: { largeur: number; enPause: boolean } | null;
  images: number | null;
  codecImage: string | null;
  /** Types des candidats de la paire choisie (local, distant). */
  paire: [string, string] | null;
  politique: string | null;
  srtp: { srtpCipher?: string; dtlsCipher?: string; tlsVersion?: string; dtlsRole?: string } | null;
};

/**
 * Ce que la page reçoit de l'autre, lu À PARTIR DES ÉLÉMENTS de sa tuile : la piste jouée par le
 * <audio> (et le <video>) est retrouvée parmi les récepteurs des connexions de la page, et ses
 * statistiques lues sur ce récepteur-là.
 */
function mesurer(t: Locator): Promise<Mesure> {
  return t.evaluate(async (li) => {
    const w = window as unknown as { __pcs: RTCPeerConnection[] };
    const a = li.querySelector("audio");
    const v = li.querySelector("video");
    const fa = (a?.srcObject as MediaStream | null) ?? null;
    const fv = (v?.srcObject as MediaStream | null) ?? null;
    const ta = fa?.getAudioTracks()[0] ?? null;
    const tv = fv?.getVideoTracks()[0] ?? null;
    const m: Mesure = {
      audio: a ? { enPause: a.paused, pret: a.readyState >= 2, muet: a.muted, pistesSon: fa?.getAudioTracks().length ?? 0, pistesImage: fa?.getVideoTracks().length ?? 0 } : null,
      etat: a ? `readyState=${a.readyState} t=${a.currentTime.toFixed(2)} piste=${ta?.readyState}${ta?.muted ? ",muette" : ""} networkState=${a.networkState}` : null,
      energie: null,
      niveau: null,
      codecSon: null,
      video: v ? { largeur: v.videoWidth, enPause: v.paused } : null,
      images: null,
      codecImage: null,
      paire: null,
      politique: null,
      srtp: null,
    };
    const pc = w.__pcs.find((p) => p.connectionState !== "closed" && p.getReceivers().some((r) => r.track === ta));
    if (!pc) return m;
    m.politique = pc.getConfiguration().iceTransportPolicy ?? null;
    type S = Record<string, unknown> & { type: string; id: string };
    const lire = async (r: RTCRtpReceiver) => {
      const l: S[] = [];
      (await r.getStats()).forEach((s: S) => l.push(s));
      return l;
    };
    for (const r of pc.getReceivers()) {
      if (r.track === ta) {
        const l = await lire(r);
        const s = l.find((x) => x.type === "inbound-rtp");
        if (s) {
          m.energie = typeof s.totalAudioEnergy === "number" ? s.totalAudioEnergy : null;
          m.niveau = typeof s.audioLevel === "number" ? s.audioLevel : null;
          m.codecSon = (l.find((x) => x.type === "codec" && x.id === s.codecId)?.mimeType as string | undefined) ?? null;
        }
      }
      if (tv && r.track === tv) {
        const l = await lire(r);
        const s = l.find((x) => x.type === "inbound-rtp");
        if (s) {
          m.images = typeof s.framesDecoded === "number" ? s.framesDecoded : null;
          m.codecImage = (l.find((x) => x.type === "codec" && x.id === s.codecId)?.mimeType as string | undefined) ?? null;
        }
      }
    }
    const tout: S[] = [];
    (await pc.getStats()).forEach((s: S) => tout.push(s));
    const tr = tout.find((x) => x.type === "transport");
    const choisie = (tr?.selectedCandidatePairId as string | undefined) ?? tout.find((x) => x.type === "candidate-pair" && x.nominated && x.state === "succeeded")?.id ?? tout.find((x) => x.type === "candidate-pair" && x.selected)?.id;
    const cp = tout.find((x) => x.id === choisie);
    if (cp) {
      const type = (id: unknown) => (tout.find((x) => x.id === id)?.candidateType as string | undefined) ?? "";
      m.paire = [type(cp.localCandidateId), type(cp.remoteCandidateId)];
    }
    if (tr) m.srtp = { srtpCipher: tr.srtpCipher as string, dtlsCipher: tr.dtlsCipher as string, tlsVersion: tr.tlsVersion as string, dtlsRole: tr.dtlsRole as string };
    return m;
  });
}

const attendre = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Le son de l'autre arrive et se joue : <audio> en lecture, prêt, non muet, flux de son seul ;
 * énergie reçue qui croît ; niveau > 0 vu au moins une fois ; paire « relay » des deux côtés.
 */
async function entend(page: Page, nom: string, quoi: string): Promise<Mesure> {
  const t = tuile(page, nom);
  let derniere: Mesure | null = null;
  const enCasDEchec = (e: unknown) => {
    test.info().annotations.push({ type: `élément <audio> à l'échec (${quoi})`, description: (derniere as Mesure | null)?.etat ?? "absent" });
    console.log(`--- élément <audio> à l'échec (${quoi}) : ${(derniere as Mesure | null)?.etat ?? "absent"}`);
    throw e;
  };
  await expect
    .poll(
      async () => {
        const m1 = await mesurer(t);
        let niveau = m1.niveau ?? 0;
        for (let i = 0; i < 6 && niveau <= 0; i++) {
          await attendre(250);
          niveau = Math.max(niveau, (await mesurer(t)).niveau ?? 0);
        }
        await attendre(500);
        const m2 = await mesurer(t);
        derniere = m2;
        return {
          audio: m2.audio,
          energieCroit: m1.energie !== null && m2.energie !== null && m2.energie > m1.energie,
          niveau: niveau > 0,
          paire: m2.paire,
          politique: m2.politique,
        };
      },
      { message: quoi, timeout: 45_000, intervals: [500] },
    )
    .toEqual({ audio: { enPause: false, pret: true, muet: false, pistesSon: 1, pistesImage: 0 }, energieCroit: true, niveau: true, paire: ["relay", "relay"], politique: "relay" })
    .catch(enCasDEchec);
  return derniere!;
}

/** Le son de l'autre ne porte plus d'énergie (micro coupé chez lui) ; l'élément joue toujours. */
async function silence(page: Page, nom: string, quoi: string): Promise<void> {
  const t = tuile(page, nom);
  await expect
    .poll(
      async () => {
        const m1 = await mesurer(t);
        await attendre(1500);
        const m2 = await mesurer(t);
        // Seuil : un son factice apporte plus de 1e-3 en 1,5 s (mesuré) ; un silence numérique, 0.
        return { joue: m2.audio?.enPause === false, delta: (m2.energie ?? 0) - (m1.energie ?? 0) < 1e-5 };
      },
      { message: quoi, timeout: 30_000, intervals: [500] },
    )
    .toEqual({ joue: true, delta: true });
}

/** L'image de l'autre arrive : <video> montré, largeur > 0, images décodées qui avancent. */
async function voit(page: Page, nom: string, quoi: string, timeout = 45_000): Promise<Mesure> {
  const t = tuile(page, nom);
  let derniere: Mesure | null = null;
  await expect
    .poll(
      async () => {
        const m1 = await mesurer(t);
        await attendre(1000);
        const m2 = await mesurer(t);
        derniere = m2;
        return { video: (m2.video?.largeur ?? 0) > 0 && m2.video?.enPause === false, avance: m1.images !== null && m2.images !== null && m2.images > m1.images };
      },
      { message: quoi, timeout, intervals: [500] },
    )
    .toEqual({ video: true, avance: true });
  return derniere!;
}

/**
 * Défaut connu, hors de notre code (9 décembre) : l'image envoyée par WebKit (Playwright, Linux)
 * à Firefox se fige après quelques secondes. Banc sans serveur, deux pages reliées directement :
 * l'encodeur vidéo de WebKit se réinitialise à presque chaque image (keyFramesEncoded ≈
 * framesEncoded), passe parfois de VP8 à VP9, puis n'encode plus rien ; même avec VP8 seul, même
 * sans changer de caméra ; Firefox → WebKit et tous les autres sens marchent. Rien dans appel.ts
 * ne le change (codecs, ordre offre/réponse). À vérifier sur un vrai Safari face à Firefox
 * (docs/suivi/essais-appels.md). Ce sens-là est donc MESURÉ et noté, pas exigé ; le son l'est.
 */
const IMAGE_FIGEE = (de: Moteur, vers: Moteur) => de === "webkit" && vers === "firefox";

async function voitOuNote(page: Page, nom: string, quoi: string, de: Moteur, vers: Moteur): Promise<Mesure | null> {
  if (!IMAGE_FIGEE(de, vers)) return voit(page, nom, quoi);
  try {
    const m = await voit(page, nom, quoi, 15_000);
    test.info().annotations.push({ type: "défaut connu, absent cette fois", description: quoi });
    return m;
  } catch {
    test.info().annotations.push({ type: "défaut connu (image WebKit → Firefox figée)", description: quoi });
    return null;
  }
}

/** Plus d'image de l'autre : avatar à la place, aucun <video>. */
async function nevoitPas(page: Page, nom: string, quoi: string): Promise<void> {
  const t = tuile(page, nom);
  await expect(t.locator(".avatar"), quoi).toBeVisible({ timeout: 30_000 });
  await expect(t.locator("video"), quoi).toHaveCount(0);
}

/** `p` appelle `q` (audio ou vidéo) ; `q` décroche. `exclus` : le créateur, décoché s'il faut choisir. */
async function appeler(p: Page, q: Page, video: boolean, exclus: string): Promise<void> {
  await bouton(p, video ? "Appel vidéo" : "Appel audio").click();
  const choix = p.getByRole("dialog", { name: "Qui appeler ?" });
  await expect(choix.or(appel(p))).toBeVisible({ timeout: 30_000 });
  if (await choix.isVisible()) {
    // La liste se redessine à chaque présence : la case décochée doit le rester.
    const cb = choix.getByRole("checkbox", { name: exclus, exact: true });
    await cb.uncheck();
    await expect(cb).not.toBeChecked();
    await choix.getByRole("button", { name: "Appeler", exact: true }).click();
  }
  await expect(appel(p)).toBeVisible({ timeout: 30_000 });
  const s = q.locator("[data-sonnerie]");
  await expect(s).toBeVisible({ timeout: 30_000 });
  await expect(s).toContainText(video ? "Appel vidéo entrant" : "Appel audio entrant");
  await s.getByRole("button", { name: "Décrocher", exact: true }).click();
  await expect(appel(q)).toBeVisible({ timeout: 30_000 });
  for (const x of [p, q]) await expect(appel(x).locator("li.tuile[data-siege][data-lien='lie']")).toHaveCount(1, { timeout: 90_000 });
}

for (const [mx, my] of PAIRES) {
  test(`appel ${mx} ↔ ${my} : audio, vidéo, caméras coupées puis rallumées, micros, par le relais`, async ({ page, shh, moteurs }) => {
    const r = randomBytes(4).toString("hex");
    const nomA = `Lea${r.slice(0, 4)}`;
    const nomX = `X${mx.slice(0, 3)}${r.slice(4, 8)}`;
    const nomY = `Y${my.slice(0, 3)}${r.slice(2, 6)}`;
    // --- A (Chromium) : pass, compte, salon ; il y entre puis n'appelle pas ---------------------
    await passOffert(page, shh);
    await inscrire(page, shh.origin, nomA);
    await quitterCompteCree(page);
    // Création (messagerie du 9 décembre) : A est aussitôt dans le salon, « Invitez » en tête.
    const { lien, mdp } = await creerSalonInvitez(page);
    await expect(fil(page)).toBeVisible();

    // X entre avant Y : siège plus petit, X fait l'offre WebRTC.
    const x = await invite(await moteurs(mx), mx, shh, lien, mdp, nomX);
    const y = await invite(await moteurs(my), my, shh, lien, mdp, nomY);
    const notes: Record<string, unknown> = {};
    try {
      // Groupe chiffré complet : un message de Y arrive chez X.
      await y.page.getByLabel("Message", { exact: true }).fill(`Prêt ${r}`);
      await y.page.getByRole("region", { name: "Conversation", exact: true }).getByRole("button", { name: "Envoyer", exact: true }).click();
      await expect(fil(x.page).getByText(`Prêt ${r}`, { exact: true })).toBeVisible({ timeout: 60_000 });

      // --- a) Appel audio, X appelle Y ----------------------------------------------------------
      await appeler(x.page, y.page, false, nomA);
      const aXY = await entend(y.page, nomX, `a) audio : Y (${my}) entend X (${mx})`);
      const aYX = await entend(x.page, nomY, `a) audio : X (${mx}) entend Y (${my})`);
      await expect(tuile(y.page, nomX).locator("video")).toHaveCount(0);
      await expect(tuile(x.page, nomY).locator("video")).toHaveCount(0);
      notes.audio = { codecXversY: aXY.codecSon, codecYversX: aYX.codecSon, srtpChezX: aYX.srtp, srtpChezY: aXY.srtp };
      await bouton(x.page, "Raccrocher").click();
      await expect(appel(x.page)).toHaveCount(0);
      await expect(appel(y.page).locator("li.tuile[data-siege]")).toHaveCount(0, { timeout: 30_000 });
      await bouton(y.page, "Raccrocher").click();
      for (const p of [x.page, y.page]) await expect(p.getByText(/Appel en cours/)).toHaveCount(0, { timeout: 30_000 });

      // --- b) Appel vidéo, Y appelle X ----------------------------------------------------------
      await appeler(y.page, x.page, true, nomA);
      await entend(y.page, nomX, `b) vidéo : Y (${my}) entend X (${mx})`);
      await entend(x.page, nomY, `b) vidéo : X (${mx}) entend Y (${my})`);
      const vXY = await voitOuNote(y.page, nomX, `b) vidéo : Y (${my}) voit X (${mx})`, mx, my);
      const vYX = await voitOuNote(x.page, nomY, `b) vidéo : X (${mx}) voit Y (${my})`, my, mx);
      notes.video = { codecXversY: vXY?.codecImage ?? "image figée", codecYversX: vYX?.codecImage ?? "image figée", srtpChezX: vYX?.srtp, srtpChezY: vXY?.srtp };

      // --- c) Caméras coupées, l'appel reste audio ; rallumées, l'image revient ------------------
      await bouton(x.page, "Éteindre la caméra").click();
      await nevoitPas(y.page, nomX, `c) Y ne voit plus X`);
      await entend(y.page, nomX, `c) caméra de X coupée : Y entend X`);
      await entend(x.page, nomY, `c) caméra de X coupée : X entend Y`);
      await voitOuNote(x.page, nomY, `c) caméra de X coupée : X voit toujours Y`, my, mx);
      await bouton(y.page, "Éteindre la caméra").click();
      await nevoitPas(x.page, nomY, `c) X ne voit plus Y`);
      await entend(y.page, nomX, `c) deux caméras coupées : Y entend X`);
      await entend(x.page, nomY, `c) deux caméras coupées : X entend Y`);
      await bouton(x.page, "Allumer la caméra").click();
      await voitOuNote(y.page, nomX, `c) caméra de X rallumée : Y revoit X`, mx, my);
      await bouton(y.page, "Allumer la caméra").click();
      await voitOuNote(x.page, nomY, `c) caméra de Y rallumée : X revoit Y`, my, mx);
      await entend(y.page, nomX, `c) caméras rallumées : Y entend X`);
      await entend(x.page, nomY, `c) caméras rallumées : X entend Y`);

      // --- d) Micros coupés puis réactivés -------------------------------------------------------
      await bouton(x.page, "Couper le micro").click();
      await silence(y.page, nomX, `d) micro de X coupé : Y n'entend plus X`);
      await entend(x.page, nomY, `d) micro de X coupé : X entend toujours Y`);
      await bouton(x.page, "Réactiver le micro").click();
      await entend(y.page, nomX, `d) micro de X réactivé : Y entend X`);
      await bouton(y.page, "Couper le micro").click();
      await silence(x.page, nomY, `d) micro de Y coupé : X n'entend plus Y`);
      await entend(y.page, nomX, `d) micro de Y coupé : Y entend toujours X`);
      await bouton(y.page, "Réactiver le micro").click();
      await entend(x.page, nomY, `d) micro de Y réactivé : X entend Y`);

      await bouton(x.page, "Raccrocher").click();
      await bouton(y.page, "Raccrocher").click();
      for (const p of [x.page, y.page]) await expect(appel(p)).toHaveCount(0);
      test.info().annotations.push({ type: `négocié (${mx} ↔ ${my})`, description: JSON.stringify(notes) });
      console.log(`négocié (${mx} ↔ ${my}) : ${JSON.stringify(notes)}`);
      expect(x.erreurs, `erreurs de page chez X (${mx})`).toEqual([]);
      expect(y.erreurs, `erreurs de page chez Y (${my})`).toEqual([]);
    } catch (e) {
      // Ce que voyaient X et Y à l'échec (la trace ne garde que la page de A).
      const delai = <T>(p: Promise<T>, ms: number) => Promise.race([p, attendre(ms).then(() => null)]);
      for (const [qui, v] of [["X", x], ["Y", y]] as const) {
        const repond = await delai(v.page.evaluate(() => true).catch(() => false), 5_000);
        console.log(`--- page de ${qui} à l'échec : ${repond ? "répond" : "ne répond plus"}`);
        // SONDE TEMPORAIRE : piles des processus WebKit quand une page ne répond plus (CI).
        if (!repond && process.env.CI)
          try {
            console.log(execFileSync("bash", ["-c", "for p in $(pgrep -f ms-playwright/webkit); do echo \"=== $p $(tr '\\0' ' ' < /proc/$p/cmdline | cut -c1-120)\"; sudo gdb -p $p -batch -ex 'thread apply 1 bt 60' -ex 'thread apply all bt 10' 2>/dev/null | grep -E '^(Thread|#)'; done"], { encoding: "utf8", timeout: 240_000, maxBuffer: 1 << 26 }));
          } catch (e) {
            console.log(`gdb : ${e}`);
          }
        const png = await v.page.screenshot({ timeout: 10_000 }).catch(() => null);
        if (png) await test.info().attach(`écran de ${qui} à l'échec`, { body: png, contentType: "image/png" });
        const l = v.journal.filter((x) => !x.includes("[sonde] tic"));
        console.log(`--- console de ${qui} (${v.journal.length} lignes) ---\n${l.slice(-200).join("\n")}\n--- derniers tics : ${v.journal.filter((x) => x.includes("[sonde] tic")).slice(-3).join(" | ")}`);
      }
      try {
        console.log(execFileSync("bash", ["-c", `for f in ${SONDE_GST}/gst-*.log; do echo "=== $f $(wc -l < $f)"; grep -v -i "pulse\\|v4l2" $f | tail -n 120 | cut -c1-260; done`], { encoding: "utf8", maxBuffer: 1 << 26 }));
      } catch (e) {
        console.log(`gst : ${e}`);
      }
      throw e;
    } finally {
      await x.ctx.close();
      await y.ctx.close();
    }
  });
}
