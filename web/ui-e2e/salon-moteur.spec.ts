// Module WebAssembly du salon, dans Chromium, servi par le vrai serveur Go (CSP de
// production) depuis la page d'essai ui-e2e/salon-page/ (construite par global-setup.ts avec les
// greffons du site, passée à check-dist, jamais livrée) :
// - chargement à part : assets/salon-EMPREINTE.wasm lu une fois, en brotli, avec `integrity` ;
//   un octet modifié en route est refusé (erreur « reseau »), sans module partiel gardé ;
// - scénario de 10 membres de la (9 arrivées, 100 messages, chacun dans sa trame), en
//   moins de 2 s ;
// - test croisé natif ↔ WebAssembly (groupes v4) : description, external commit, Commit et
//   messages produits par le moteur natif
//   (test Rust `croise_natif`, engine/salon/tests/croise.rs, lancé ici) lus par le module, et
//   l'inverse ; MLS tire son aléa en interne, donc rien n'est écrit à l'avance.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const SALON_PAGE = fileURLToPath(new URL("./salon-page/dist", import.meta.url));
const ENGINE = fileURLToPath(new URL("../../engine", import.meta.url));
const CROISE = ["test", "-p", "shhdrop-salon", "--test", "croise", "--locked"];

// La page n'envoie rien au serveur : petit plafond de stockage (64 Mio), le test ne dépend pas de
// l'espace libre du disque (le serveur refuse de démarrer si le plafond dépasse l'espace utilisable).
test.use({ shhServer: { env: { SHH_STATIC_DIR: SALON_PAGE, SHH_STORAGE_MAX: String(64 << 20) } } });
test.beforeEach(({ browserName }) => test.skip(browserName !== "chromium", "module du salon vérifié sous Chromium"));

/** Outils de la page (hex, contrôle) et module chargé ; message d'erreur du chargement sinon. */
async function charger(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const w = window as unknown as Record<string, any>;
    w.hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
    w.unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));
    // Trames d'un Commit ou d'un Welcome découpé (suite post-quantique, D42-48) : tableaux de
    // trames en hex dans les fichiers échangés ; `rt` remet chaque morceau au rang `seq × 16 + n`
    // (comme engine/salon/tests/support/morceaux.rs), chacun avant le dernier rendant « ignore ».
    w.hexs = (t: Uint8Array | Uint8Array[]) => (Array.isArray(t) ? t : [t]).map((x) => w.hex(x));
    w.unhexs = (l: string[]) => l.map((x) => w.unhex(x));
    w.rt = (x: any, c: any, t: Uint8Array | Uint8Array[], seq: number, de: number) => {
      const l = Array.isArray(t) ? t : [t];
      let ev: any = { type: "ignore" };
      l.forEach((f, k) => {
        ev = x.recevoirTrame(c, f, seq * 16 + k, de);
        if (k < l.length - 1 && ev.type !== "ignore") throw new Error(`morceau ${k} : ${ev.type}`);
      });
      return ev;
    };
    w.ok = (c: unknown, m: string) => {
      if (!c) throw new Error(m);
    };
    try {
      w.S = await w.shhSalon();
      return "ok";
    } catch (e) {
      return (e as Error).message;
    }
  });
}

test("chargé à part : assets/salon-EMPREINTE.wasm lu une fois, en brotli, avec son empreinte ; un octet modifié est refusé", async ({ page, shh }) => {
  const wasm: string[] = [];
  page.on("request", (r) => void (new URL(r.url()).pathname.endsWith(".wasm") && wasm.push(new URL(r.url()).pathname)));
  const trap = async (route: import("@playwright/test").Route) => {
    const res = await route.fetch();
    const body = await res.body();
    body[body.length >> 1] ^= 1;
    await route.fulfill({ response: res, body });
  };
  await page.route("**/assets/salon-*.wasm", trap);
  await page.goto(shh.origin + "/");
  await expect(page.locator("#out")).toHaveText("prêt");
  expect(wasm).toEqual([]); // rien n'est lu avant le premier besoin
  expect(await charger(page)).toBe("reseau");
  await page.unroute("**/assets/salon-*.wasm", trap);
  const res = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith(".wasm"));
  expect(await charger(page)).toBe("ok");
  const r = await res;
  const h = await r.allHeaders();
  expect({ encoding: h["content-encoding"], type: h["content-type"], cache: h["cache-control"] }).toEqual({
    encoding: "br",
    type: "application/wasm",
    cache: "public, max-age=31536000, immutable",
  });
  const sizes = await r.request().sizes();
  console.info(`salon .wasm : ${sizes.responseBodySize} octets transférés (br), ${(await r.body()).length} octets décodés`);
  // Un second chargement réutilise le module : aucune autre lecture.
  expect(await charger(page)).toBe("ok");
  expect(wasm).toHaveLength(2);
  for (const p of wasm) expect(p).toMatch(/^\/assets\/salon-[A-Za-z0-9_-]{8}\.wasm$/);
});

test("10 membres : 9 arrivées et 100 messages en trames, en moins de 2 s", async ({ page, shh }) => {
  await page.goto(shh.origin + "/");
  expect(await charger(page)).toBe("ok");
  const r = await page.evaluate(() => {
    const w = window as unknown as Record<string, any>;
    const { S, ok, hex, rt } = w;
    const t0 = performance.now();
    const cles = S.clesSalon(new Uint8Array(32).fill(1), new Uint8Array(32).fill(2));
    const nonce = (s: number) => Uint8Array.from({ length: 16 }, (_, i) => (i === 0 ? s : 0xa0));
    const m = [S.Salon.creer(0, nonce(0), cles, true, new Uint8Array(32).fill(0x5a))]; // secret de gestion : créateur seul
    const liste = [{ siege: 0, nonce: nonce(0) }];
    m[0].remplacerAnnonces(0, liste);
    let seq = 0;
    // Le serveur range la trame au rang suivant et la remet à tous, expéditeur compris ; chacun
    // l'ouvre lui-même (recevoirTrame : en-tête vérifié contre le contenu).
    const diffuser = (de: number, trame: Uint8Array | Uint8Array[]) => {
      seq++;
      return m.map((x) => rt(x, cles, trame, seq, de));
    };
    for (let s = 1; s < 10; s++) {
      liste.push({ siege: s, nonce: nonce(s) });
      for (const x of m) x.annoncer(s, nonce(s));
      const n = S.Salon.creer(s, nonce(s), cles, false);
      n.remplacerAnnonces(0, liste);
      const kp = diffuser(s, n.keyPackage(cles));
      ok(kp.every((e: any) => e.type === "keyPackage"), `KeyPackage ${s}`);
      const ev = diffuser(0, m[0].ajouter(cles, kp[0].octets));
      ok(ev[0].type === "commitAccepte" && Array.isArray(ev[0].welcome) && ev[0].welcome.length >= 2, `écho du Commit ${s} (Welcome en morceaux)`);
      ok(ev.slice(1).every((e: any) => e.type === "membres" && e.ajoutes.join() === String(s) && e.retires.length === 0), `Commit ${s}`);
      ok(diffuser(0, ev[0].welcome).every((e: any) => e.type === "ignore"), `Welcome ${s} chez les membres`);
      ok(rt(n, cles, ev[0].welcome, seq, 0).type === "entree", `entrée ${s}`);
      m.push(n);
    }
    const arrivees = performance.now() - t0;
    for (let k = 0; k < 100; k++) {
      const de = k % 10;
      const x = `message ${k}`;
      const ev = diffuser(de, m[de].envoyer(cles, { id: new Uint8Array(16).fill(k), heureMs: 1_700_000_000_000 + k, regle: 0, message: { k: "texte", x } }).trame);
      ev.forEach((e: any, i: number) => ok(i === de ? e.type === "ignore" : e.type === "message" && e.deSiege === de && e.enveloppe.message.x === x, `message ${k}, membre ${i}`));
    }
    const ms = performance.now() - t0;
    const sframe = new Set(m.map((x) => hex(x.exporterSframe())));
    const out = { ms, arrivees, epoques: m.map((x) => x.epoque()), membres: m.map((x) => x.membres().join()), sframe: sframe.size };
    for (const x of m) x.free();
    cles.free();
    return out;
  });
  console.info(`salon, 10 membres dans Chromium : ${r.ms.toFixed(0)} ms (dont 9 arrivées : ${r.arrivees.toFixed(0)} ms)`);
  expect(r.epoques).toEqual(Array(10).fill(9));
  expect(r.membres).toEqual(Array(10).fill("0,1,2,3,4,5,6,7,8,9"));
  expect(r.sframe).toBe(1);
  expect(r.ms).toBeLessThan(2000);
});

/** Fichier JSON écrit par le test Rust ; échoue s'il s'arrête avant. */
async function attendre(dir: string, nom: string, fini: { code: number | null }): Promise<Record<string, string>> {
  const p = join(dir, nom);
  await expect.poll(() => existsSync(p) || fini.code !== null, { timeout: 120_000 }).toBe(true);
  expect(existsSync(p), `${nom} : croise_natif s'est arrêté (code ${fini.code})`).toBe(true);
  return JSON.parse(readFileSync(p, "utf8"));
}

function ecrire(dir: string, nom: string, v: unknown) {
  writeFileSync(join(dir, nom + ".tmp"), JSON.stringify(v));
  renameSync(join(dir, nom + ".tmp"), join(dir, nom));
}

test("croisé natif ↔ WebAssembly : description, external commit, Commit et messages du moteur natif lus par le module, et l'inverse", async ({ page, shh }) => {
  test.setTimeout(20 * 60_000);
  // Compilation du test Rust d'abord (debug, OpenMLS optimisé : engine/Cargo.toml), hors du délai d'échange.
  execFileSync("cargo", [...CROISE, "--no-run"], { cwd: ENGINE, stdio: "inherit" });
  const dir = mkdtempSync(join(tmpdir(), "shh-croise-"));
  const fini = { code: null as number | null };
  const rust = spawn("cargo", [...CROISE, "--", "croise_natif", "--exact", "--nocapture"], {
    cwd: ENGINE,
    env: { ...process.env, SHH_CROISE_DIR: dir },
    stdio: ["ignore", "inherit", "inherit"],
    // Groupe de processus à part : en cas d'échec, cargo ET le binaire de test sont arrêtés.
    detached: true,
  });
  const exit = new Promise<number>((res) => rust.on("exit", (c) => res((fini.code = c ?? 1))));
  try {
    await page.goto(shh.origin + "/");
    expect(await charger(page)).toBe("ok");
    // 1. Le module tire les clés des deux salons et les nonces d'arrivée (groupes v4 : plus de KeyPackage).
    ecrire(
      dir,
      "wasm-1.json",
      await page.evaluate(() => {
        const w = window as unknown as Record<string, any>;
        const { S, hex } = w;
        const rnd = (n: number) => crypto.getRandomValues(new Uint8Array(n));
        const k: Record<string, Uint8Array> = { k_lien_1: rnd(32), k_mdp_1: rnd(32), k_lien_2: rnd(32), k_mdp_2: rnd(32), n_a: rnd(16), n_b: rnd(16), n_c: rnd(16), n_d: rnd(16) };
        w.croise = { k, k1: S.clesSalon(k.k_lien_1, k.k_mdp_1), k2: S.clesSalon(k.k_lien_2, k.k_mdp_2) };
        return Object.fromEntries(Object.entries(k).map(([n, v]) => [n, hex(v)]));
      }),
    );
    // 2. B entre dans le salon 1 par la description native (external commit) ; C crée le salon 2
    //    et dépose sa description.
    const n1 = await attendre(dir, "natif-1.json", fini);
    ecrire(
      dir,
      "wasm-2.json",
      await page.evaluate((n1) => {
        const w = window as unknown as Record<string, any>;
        const { S, hex, unhex, hexs, ok, croise, rt } = w;
        const { k, k1, k2 } = croise;
        const B = S.Salon.creer(1, k.n_b, k1, false);
        B.remplacerAnnonces(0, [
          { siege: 0, nonce: k.n_a },
          { siege: 1, nonce: k.n_b },
        ]);
        const ext = B.entrerParDescription(k1, n1.rd_1, unhex(n1.desc_1));
        const ev = rt(B, k1, ext, 2, 1);
        ok(ev.type === "entree", "entrée de B par la description native");
        ok(B.epoque() === 1 && B.membres().join() === "0,1", "B dans le salon 1");
        const C = S.Salon.creer(0, k.n_c, k2, true, crypto.getRandomValues(new Uint8Array(32))); // secret de gestion du créateur
        ok(C.estV4(), "groupe v4");
        C.remplacerAnnonces(0, [{ siege: 0, nonce: k.n_c }]);
        C.annoncer(1, k.n_d);
        const d2 = C.description(k2, []);
        Object.assign(croise, { B, C });
        return { t_ext_b: hexs(ext), rd_2: d2.rD, desc_2: hex(d2.blob) };
      }, n1),
    );
    // 3. B lit le message natif, écrit, renouvelle, écrit encore ; C voit D entrer et écrit.
    const n2 = await attendre(dir, "natif-2.json", fini);
    ecrire(
      dir,
      "wasm-3.json",
      await page.evaluate((n2) => {
        const w = window as unknown as Record<string, any>;
        const { S, hex, unhexs, hexs, ok, croise, rt } = w;
        const { k1, k2, B, C } = croise;
        ok(hex(B.exporterSframe()) === n2.sframe_1, "clé SFrame du salon 1");
        ok(JSON.stringify([B.empreinte(0), B.empreinte(1)]) === JSON.stringify(n2.empreintes_1), "codes de vérification du salon 1");
        ok(JSON.stringify(S.lireEnTete(unhexs(n2.t_m1)[0])) === JSON.stringify({ volatile: false, regle: 2 }), "en-tête du message natif");
        let ev = rt(B, k1, unhexs(n2.t_m1), 3, 0);
        ok(ev.type === "message" && ev.deSiege === 0 && hex(S.encoder(ev.enveloppe)) === n2.env1, "message natif lu par le module");
        ok(ev.enveloppe.message.x === "Bonjour du natif, é 😀\nligne 2" && ev.enveloppe.regle === 2, "texte du message natif");
        const env2 = { id: new Uint8Array(16).fill(2), heureMs: 1_700_000_000_002, regle: 1, message: { k: "texte", x: "Réponse du module 🎉" } };
        const m2 = B.envoyer(k1, env2).trame;
        ok(rt(B, k1, m2, 4, 1).type === "ignore", "écho de m2");
        const c = B.renouveler(k1);
        ev = rt(B, k1, c, 5, 1);
        ok(ev.type === "commitAccepte" && ev.welcome === null && B.epoque() === 2, "renouvellement de B");
        const env3 = { id: new Uint8Array(16).fill(3), heureMs: 1_700_000_000_003, regle: 0, message: { k: "reaction", cible: new Uint8Array(16).fill(1), emoji: "👍" } };
        const m3 = B.envoyer(k1, env3).trame;
        ok(rt(B, k1, m3, 6, 1).type === "ignore", "écho de m3");
        ev = rt(C, k2, unhexs(n2.t_ext_d), 2, 1);
        ok(ev.type === "membres" && ev.ajoutes.join() === "1", "entrée de D vue par C");
        ok(C.epoque() === 1 && C.membres().join() === "0,1", "D dans le salon 2");
        ok(hex(C.exporterSframe()) === n2.sframe_d, "clé SFrame du salon 2");
        const empreintes2 = [C.empreinte(0), C.empreinte(1)];
        ok(JSON.stringify(empreintes2) === JSON.stringify(n2.empreintes_d), "codes de vérification du salon 2");
        const env4 = {
          id: new Uint8Array(16).fill(4),
          heureMs: 1_700_000_000_004,
          regle: 3,
          message: { k: "piece", r: new Uint8Array(32).fill(0x44), piece: new Uint8Array(16).fill(0x45), palier: 16, nom: "photo.png", mime: "image/png", taille: 12_345, sorte: "image", dureeMs: null },
        };
        const m4 = C.envoyer(k2, env4).trame;
        ok(rt(C, k2, m4, 3, 0).type === "ignore", "écho de m4");
        return {
          t_m2: hexs(m2),
          env2: hex(S.encoder(env2)),
          t_c: hexs(c),
          t_m3: hexs(m3),
          env3: hex(S.encoder(env3)),
          sframe_b: hex(B.exporterSframe()),
          t_m4: hexs(m4),
          env4: hex(S.encoder(env4)),
          empreintes_2: empreintes2,
        };
      }, n2),
    );
    // 4. C lit la réponse de D (natif), entré par la description du module.
    const n3 = await attendre(dir, "natif-3.json", fini);
    expect(
      await page.evaluate((n3) => {
        const w = window as unknown as Record<string, any>;
        const { S, hex, unhexs, croise, rt } = w;
        const ev = rt(croise.C, croise.k2, unhexs(n3.t_m5), 4, 1);
        const lu = ev.type === "message" && ev.deSiege === 1 && hex(S.encoder(ev.enveloppe)) === n3.env5 ? ev.enveloppe.message.pseudo : "?";
        for (const x of [croise.B, croise.C, croise.k1, croise.k2]) x.free();
        return lu;
      }, n3),
    ).toBe("Dede");
    // Le test Rust a tout vérifié de son côté (messages du module, Commit, clés SFrame, codes).
    expect(await exit).toBe(0);
  } finally {
    if (fini.code === null && rust.pid !== undefined) {
      try {
        process.kill(-rust.pid, "SIGKILL");
      } catch {
        // déjà arrêté
      }
    }
    rmSync(dir, { recursive: true, force: true });
  }
});
