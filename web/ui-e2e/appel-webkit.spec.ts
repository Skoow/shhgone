// Son d'un appel dans WebKit (bogue du 9 décembre : deux iPhone, l'appel se connecte, le halo
// « qui parle » s'allume, mais aucun son). Banc à une page, sans serveur : deux RTCPeerConnection
// reliées dans la page, micro factice, caméra coupée en face (transceiver vidéo sans piste, comme
// appel.ts quand la caméra est éteinte), réception montée comme dans Appel.svelte.
//
// Cause racine (mesurée ici le 9 décembre, WebKit de Playwright) : un élément dont le flux porte la
// piste audio ET une piste vidéo qui ne reçoit aucune image reste à readyState 0, et play() ne se
// termine jamais : aucun son. Le halo, lui, ne dépend pas de l'élément. Correction : le son dans un
// <audio> à lui, avec un flux neuf qui ne porte que la piste audio (salon/appel.ts, Participant).
// Ce banc prouve que ce montage joue dans WebKit (et Chromium), et note l'ancien montage.
import { expect, test } from "@playwright/test";

const local = process.env.PW_LOCAL_CHROMIUM === "1" ? { executablePath: "/opt/pw-browsers/chromium" } : {};
test.use({
  permissions: ["camera", "microphone"],
  // Chromium : périphériques factices par ses options ; WebKit de Playwright en a d'office.
  launchOptions: [async ({ browserName }, use) => use(browserName === "chromium" ? { ...local, args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } : {}), { scope: "worker" }],
});
test.skip(({ isMobile }) => isMobile, "un seul passage par moteur (bureau)");

const ORIGINE = "https://banc-appel.test";

test("son d'un participant sans caméra : un <audio> avec la piste audio seule joue ; l'ancien montage est noté", async ({ page, browserName }) => {
  // Contexte sécurisé (getUserMedia) sans serveur : la page est servie par Playwright.
  await page.route(`${ORIGINE}/`, (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>banc</title><body></body>" }));
  await page.goto(`${ORIGINE}/`);
  const r = await page.evaluate(async () => {
    const micro = await navigator.mediaDevices.getUserMedia({ audio: true });
    const a = new RTCPeerConnection();
    const b = new RTCPeerConnection();
    a.onicecandidate = (e) => void (e.candidate && b.addIceCandidate(e.candidate));
    b.onicecandidate = (e) => void (e.candidate && a.addIceCandidate(e.candidate));
    // Comme appel.ts : une ligne audio avec le micro, une ligne vidéo sans caméra.
    a.addTransceiver(micro.getAudioTracks()[0]!, { direction: "sendrecv" });
    a.addTransceiver("video", { direction: "sendrecv" });
    const lecture = (el: HTMLMediaElement) => {
      const etat = { fini: "en attente" };
      el.play().then(
        () => (etat.fini = "ok"),
        (e: Error) => (etat.fini = e.name),
      );
      return etat;
    };
    // Nouveau montage : un flux neuf par piste, rempli avant d'être posé ; le son dans un <audio>.
    const audio = document.createElement("audio");
    document.body.append(audio);
    let son: { fini: string } | null = null;
    // Ancien montage : un flux créé vide, posé sur un <video> caché, puis rempli par ontrack.
    const video = document.createElement("video");
    video.playsInline = true;
    video.autoplay = true;
    video.style.cssText = "position:absolute;width:1px;height:1px;opacity:0";
    document.body.append(video);
    const ancien = new MediaStream();
    video.srcObject = ancien;
    let ancienne: { fini: string } | null = lecture(video);
    b.ontrack = (e) => {
      ancien.addTrack(e.track);
      ancienne = lecture(video);
      if (e.track.kind === "audio") {
        const f = new MediaStream();
        f.addTrack(e.track);
        audio.srcObject = f;
        son = lecture(audio);
      }
    };
    await a.setLocalDescription(await a.createOffer());
    await b.setRemoteDescription(a.localDescription!);
    await b.setLocalDescription(await b.createAnswer());
    await a.setRemoteDescription(b.localDescription!);
    await new Promise((ok) => setTimeout(ok, 3000));
    const res = {
      nouveau: { fini: (son as { fini: string } | null)?.fini ?? "jamais demandé", enPause: audio.paused, muet: audio.muted, pret: audio.readyState >= 2, pistesImage: (audio.srcObject as MediaStream).getVideoTracks().length },
      ancien: { fini: (ancienne as { fini: string } | null)?.fini, readyState: video.readyState },
    };
    for (const pc of [a, b]) pc.close();
    for (const t of micro.getTracks()) t.stop();
    return res;
  });
  test.info().annotations.push({ type: `ancien montage (${browserName})`, description: JSON.stringify(r.ancien) });
  expect(r.nouveau).toEqual({ fini: "ok", enPause: false, muet: false, pret: true, pistesImage: 0 });
});
