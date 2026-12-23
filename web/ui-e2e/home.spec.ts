// Page d'envoi (« /send ») : Photo ou vidéo, voile de dépôt pleine page. Accueil (« / », « /en ») :
// fond sombre sous le plafond K5, aucun décalage à l'arrivée de la police. Le reste de l'accueil :
// accueil.spec.ts.
import type { Page } from "@playwright/test";
import { capture, expect, test } from "./fixtures";
import { maxRelLuminance } from "./png";
import { MIMES } from "../src/media/capture";
import { horsEcran } from "./mise-en-page";


/** Glisser de fichiers simulé : DataTransfer construit dans la page (Chromium et WebKit). */
async function drag(page: Page, type: "dragenter" | "dragover" | "dragleave" | "drop", names: string[]) {
  await page.evaluate(
    ({ type, names }) => {
      const dt = new DataTransfer();
      for (const n of names) dt.items.add(new File(["x"], n, { type: "text/plain" }));
      const e = new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true });
      document.querySelector("main")!.dispatchEvent(e);
    },
    { type, names },
  );
}

test.describe("fr-FR", () => {
  test.use({ locale: "fr-FR" });

  test("Photo ou vidéo : caméra dans la page ; sans caméra, repli sur le sélecteur filtré (capture) ; les fichiers choisis ouvrent le composeur", async ({ page, shh, isMobile, browserName }) => {
    test.skip(isMobile, "téléphone : feuille « Ajouter » (capture.spec.ts)");
    // Aucune caméra ici : la page le dit et propose le sélecteur (fausse caméra : capture.spec.ts).
    // Sur le prototype : WebKit ignore l'affectation sur l'objet navigator.mediaDevices, et sa
    // vraie caméra répondait alors « accès refusé ».
    await page.addInitScript(() => {
      if (typeof MediaDevices !== "undefined")
        Object.defineProperty(MediaDevices.prototype, "getUserMedia", { configurable: true, value: () => Promise.reject(new DOMException("aucune", "NotFoundError")) });
    });
    await page.goto(shh.origin + "/send"); // « Créer sur place » : sur la page d'envoi
    await page.waitForTimeout(900);
    // Compte les événements « close » des boîtes de dialogue (écouteur en phase de capture : il passe avant le
    // site) : on attend l'événement lui-même, qui remet `open` à faux, au lieu d'un délai fixe.
    await page.evaluate(() => {
      const w = window as unknown as { __closes: number };
      w.__closes = 0;
      document.addEventListener("close", () => w.__closes++, true);
    });
    let closes = 0;
    // Bascule « Vidéo » seulement si le navigateur sait enregistrer une vidéo (captureSupport,
    // media/capture.ts). Le WebKit Linux des tests n'en enregistre aucune (comme pour le vocal,
    // compose.spec.ts) : le site masque alors la bascule, et le tour Vidéo attendait en vain
    // (CI du 11, webkit-desktop ; ce test ne tourne pas sur téléphone).
    const canVideo = await page.evaluate(
      (list) => typeof MediaRecorder !== "undefined" && list.some((m) => MediaRecorder.isTypeSupported(m)),
      MIMES.video.map(([m]) => m),
    );
    if (browserName === "chromium") expect(canVideo, "Chromium enregistre la vidéo : le tour Vidéo y reste vérifié").toBe(true);
    for (const [mode, accept, fallback] of [["Photo", "image/*", "Choisir une photo"], ["Vidéo", "video/*", "Choisir une vidéo"]] as const) {
      await page.getByRole("group", { name: "Créer sur place" }).getByRole("button", { name: "Photo ou vidéo", exact: true }).click();
      const cam = page.locator("dialog[data-capture]");
      if (mode === "Vidéo" && !canVideo) {
        await expect(cam.getByRole("alert")).toContainText("Aucune caméra ni aucun micro utilisable");
        await expect(cam.getByRole("button", { name: "Vidéo", exact: true })).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(cam).toBeHidden();
        break;
      }
      if (mode === "Vidéo") await cam.getByRole("button", { name: "Vidéo", exact: true }).click();
      await expect(cam.getByRole("alert")).toContainText("Aucune caméra ni aucun micro utilisable");
      // Le WebKit des tests n'émet pas « filechooser » pour un champ <input capture> : le repli
      // vers le sélecteur n'y est vérifié que sous Chromium.
      if (browserName !== "chromium") {
        await expect(cam.getByRole("button", { name: fallback })).toBeVisible();
        await page.keyboard.press("Escape");
        // L'événement « close » (qui remet `open` à faux) arrive après la fermeture visible : sans
        // attente, WebKit rouvrait puis refermait la boîte et le tour suivant ne trouvait rien.
        await expect(cam).toBeHidden();
        closes++;
        await expect.poll(() => page.evaluate(() => (window as unknown as { __closes: number }).__closes), { message: "événement close de la boîte caméra non reçu après Échap" }).toBe(closes);
        await page.waitForTimeout(100);
        continue;
      }
      const chooser = page.waitForEvent("filechooser");
      await cam.getByRole("button", { name: fallback }).click();
      const fc = await chooser;
      expect(fc.isMultiple()).toBe(false);
      expect(await fc.element().getAttribute("accept")).toBe(accept);
      expect(await fc.element().getAttribute("capture")).toBe("environment");
      await expect(cam).toBeHidden();
      await page.waitForTimeout(100);
    }
    const chooser = page.waitForEvent("filechooser"); // déjà sur la page d'envoi
    await page.locator(".dropzone.empty").click();
    await (await chooser).setFiles([
      { name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("a") },
      { name: "b.txt", mimeType: "text/plain", buffer: Buffer.from("b") },
    ]);
    await expect(page.locator("[data-row]")).toHaveCount(2); // le composeur s'ouvre (compose.spec.ts)
  });

  test("glisser-déposer : voile pleine page, Échap le ferme, un dépôt ajoute ; capture", async ({ page, shh }) => {
    await page.goto(shh.origin + "/send");
    await page.waitForTimeout(900);
    const overlay = page.locator(".overlay");
    await expect(overlay).toBeHidden();
    await drag(page, "dragenter", ["a.txt"]);
    await expect(overlay).toBeVisible();
    await page.waitForTimeout(600);
    await capture(page, "send-drop");
    await page.keyboard.press("Escape");
    await expect(overlay).toBeHidden();
    // Entrées et sorties sur des éléments enfants : le voile reste tant que le compteur n'est pas à zéro.
    await drag(page, "dragenter", ["a.txt"]);
    await drag(page, "dragenter", ["a.txt"]);
    await drag(page, "dragleave", ["a.txt"]);
    await expect(overlay).toBeVisible();
    await drag(page, "drop", ["a.txt", "b.txt", "c.txt"]);
    await expect(overlay).toBeHidden();
    await expect(page.locator("[data-row]")).toHaveCount(3);
    expect(page.url()).toBe(shh.origin + "/send");
  });

  test("fond : nuit et pictogrammes, plus de trame de croix, sans défilement horizontal, sous le plafond de luminance K5", async ({ page, shh, browserName }) => {
    // K5 : règle du thème sombre (référence, UI §28) ; le thème suit l'appareil depuis le 5 décembre.
    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(shh.origin + "/");
    // Un seul motif : les pictogrammes ; plus de trame de croix.
    await expect(page.locator("[data-trame]")).toHaveCount(0);
    expect(await horsEcran(page)).toEqual([]);
    test.skip(browserName !== "chromium", "luminance mesurée sur la capture Chromium");
    // K5 : contenu caché (CSSOM), fonds seuls (nuit, trame, aurore), en haut et plus bas dans la page.
    const max: number[] = [];
    for (const y of [0, 1600]) {
      await page.evaluate((y) => scrollTo(0, y), y);
      await page.waitForTimeout(300);
      const hide = "main, header, footer, .skip, .banner-slot";
      await page.evaluate(async (sel) => {
        for (const el of document.querySelectorAll<HTMLElement>(sel)) el.style.visibility = "hidden";
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      }, hide);
      max.push(maxRelLuminance(await page.screenshot()));
      await page.evaluate((sel) => {
        for (const el of document.querySelectorAll<HTMLElement>(sel)) el.style.visibility = "";
      }, hide);
    }
    for (const m of max) expect(m).toBeLessThanOrEqual(0.05);
  });
});

// Décalage à l'arrivée de la police (28 novembre) : Mona Sans retardée de 1,2 s, l'accueil ne doit
// pas bouger (CLS < 0,02 ; 0,18 à 0,35 avant, titre et accroche qui changeaient de nombre de lignes :
// largeurs maximales en « ch » et titre anglais trop large pour 360 à 405 px). Chromium seul
// (API layout-shift) ; toute la largeur, téléphone, tablette et ordinateur.
test.describe("police tardive", () => {
  for (const path of ["/", "/en"])
    test(`aucun décalage à l'arrivée de Mona Sans : ${path}`, async ({ page, shh, browserName }) => {
      test.skip(browserName !== "chromium", "API layout-shift : Chromium seul");
      await page.route(/\.woff2$/, async (r) => {
        await new Promise((ok) => setTimeout(ok, 1200));
        await r.continue();
      });
      let verifiees = 0;
      for (const width of [320, 360, 390, 412, 430, 560, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 860 });
        await page.goto(shh.origin + path);
        await page.evaluate(() => {
          const w = window as unknown as { cls: number; clsQui: string[]; lignes: () => string };
          w.cls = 0;
          w.clsQui = [];
          // Lignes de l'accroche (diagnostic) : le texte de chaque ligne, telle qu'elle est coupée.
          w.lignes = () => {
            const p = document.querySelector("[data-lede]");
            if (!p) return "";
            const out: string[] = [];
            let top = NaN;
            const it = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
            for (let n = it.nextNode(); n; n = it.nextNode()) {
              const s = n.textContent ?? "";
              for (let i = 0; i < s.length; i++) {
                const r = document.createRange();
                r.setStart(n, i);
                r.setEnd(n, i + 1);
                const y = Math.round(r.getBoundingClientRect().top);
                if (s[i].trim() && y !== top) (out.push(""), (top = y));
                out[out.length - 1] = (out[out.length - 1] ?? "") + s[i];
              }
            }
            return out.map((l) => l.trim()).join(" / ");
          };
          type Shift = { value: number; hadRecentInput: boolean; sources?: { node?: Node | null; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }[] };
          new PerformanceObserver((l) => {
            for (const e of l.getEntries() as unknown as Shift[]) {
              if (e.hadRecentInput) continue;
              w.cls += e.value;
              // Qui a bougé (diagnostic : le décalage dépend de la version de Chromium).
              for (const src of e.sources ?? []) {
                const n = src.node instanceof Element ? src.node : src.node?.parentElement;
                w.clsQui.push(`${e.value.toFixed(3)} ${n ? `${n.tagName.toLowerCase()}.${n.className} « ${(n.textContent ?? "").trim().slice(0, 40)} »` : "?"} y ${Math.round(src.previousRect.y)}→${Math.round(src.currentRect.y)} h ${Math.round(src.previousRect.height)}→${Math.round(src.currentRect.height)}`);
              }
            }
          }).observe({ type: "layout-shift", buffered: true });
        });
        await page.waitForFunction(() => document.fonts.check('700 40px "Mona Sans"') && document.fonts.status === "loaded", undefined, { timeout: 10_000 });
        await page.waitForTimeout(300);
        const { cls, qui, mona, repli, blocsMona, blocsRepli } = await page.evaluate(() => {
          const w = window as unknown as { cls: number; clsQui: string[]; lignes: () => string };
          // Place de chaque bloc du héros (haut et hauteur) : titre, accroche, puis les blocs sous eux.
          const blocs = () =>
            [...document.querySelectorAll(".hero h1, [data-lede], .hero > *")].map((e) => {
              const r = e.getBoundingClientRect();
              return `${e.tagName.toLowerCase()}.${e.classList[0] ?? ""} ${Math.round(r.top)}+${Math.round(r.height)}`;
            }).join(" ; ");
          const mona = w.lignes();
          const blocsMona = blocs();
          // Les mêmes mesures dans les polices de repli seules (toute la page ; titres : repli large).
          const racine = document.documentElement;
          racine.style.setProperty("--font-sans", '"Mona Sans repli", system-ui, sans-serif');
          racine.style.setProperty("--font-display", '"Mona Sans repli large", system-ui, sans-serif');
          const repli = w.lignes();
          const blocsRepli = blocs();
          racine.style.removeProperty("--font-sans");
          racine.style.removeProperty("--font-display");
          return { cls: w.cls, qui: w.clsQui.slice(0, 12), mona, repli, blocsMona, blocsRepli };
        });
        // Ce qui compte d'abord : le titre garde sa place et sa hauteur (le défaut d'origine : un
        // titre qui changeait de nombre de lignes déplaçait tout l'accueil).
        // Sa hauteur seulement : sur ordinateur le bloc est calé en bas, une ligne d'accroche en
        // plus remonte le titre (CI, 1024 px : 15 px), ce que borne l'écart de 30 px plus bas.
        const titre = (b: string) => b.split(" ; ").find((x) => x.startsWith("h1."))?.split("+")[1];
        expect(titre(blocsRepli), `${path} à ${width} px : hauteur du titre, repli contre Mona Sans`).toBe(titre(blocsMona));
        // L'accroche : une ligne d'écart au plus (30 px). Le repli n'a la largeur de Mona Sans qu'en
        // moyenne ; à certaines largeurs la dernière ligne tient ou non (CI Chromium 1254, 1024 px :
        // 5 lignes contre 4). Plus d'une ligne = le repli ajusté ne joue plus son rôle.
        const nombres = (b: string) => [...b.matchAll(/ (-?\d+)\+(\d+)/g)].flatMap((m) => [Number(m[1]), Number(m[2])]);
        const [a, r] = [nombres(blocsMona), nombres(blocsRepli)];
        expect(r.length, `${blocsRepli} / ${blocsMona}`).toBe(a.length);
        const ecart = Math.max(...a.map((v, k) => Math.abs(v - r[k])));
        expect(ecart, `${path} à ${width} px : blocs du héros, repli « ${blocsRepli} » contre Mona Sans « ${blocsMona} »`).toBeLessThanOrEqual(30);
        // Les mots de l'accroche peuvent se recouper autrement à hauteur égale : le repli n'a la
        // largeur de Mona Sans qu'en moyenne (≈ 30 largeurs sur 700 entre 320 et 1023 px, quel que
        // soit text-wrap ; CI Chromium 1254 : 390 px, CLS 0,088 pour ce seul recoupage). Le CLS
        // n'est donc exigé que là où les lignes sont les mêmes dans les deux polices.
        if (repli !== mona) continue;
        verifiees++;
        expect(cls, `${path} à ${width} px ; éléments déplacés : ${qui.join(" | ") || "aucun"}`).toBeLessThan(0.02);
      }
      expect(verifiees, "largeurs où le CLS est exigé").toBeGreaterThan(0);
    });
});
