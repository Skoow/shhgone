// Banc des tests d'appel (appels-deux.spec.ts) : vrai relais TURN de notre image (`shhcheck turn`,
// construit depuis l'arbre).
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test as base } from "./fixtures";

const SHHCHECK = fileURLToPath(new URL("../../deploy/shhcheck", import.meta.url));

/** Adresse IPv4 de la machine hors boucle locale : Chromium ne propose pas de candidat sur 127.0.0.1. */
function adresse(): string {
  for (const l of Object.values(networkInterfaces())) for (const a of l ?? []) if (a.family === "IPv4" && !a.internal) return a.address;
  throw new Error("tests d'appel : aucune adresse IPv4 hors boucle locale sur cette machine");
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

type Relais = {
  url: string;
  secretFile: string;
  /** Relais arrêté net : l'appel perd son média, sans rien recevoir. */
  arreter(): Promise<void>;
  /** Relais relancé à la même adresse, prêt à répondre. */
  lancer(): Promise<void>;
};

export const test = base.extend<{ relais: Relais; transport: "udp" | "tcp" }, { shhcheck: string }>({
  transport: ["udp", { option: true }],
  // Binaire du relais, construit une fois par processus de test depuis deploy/shhcheck.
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
  relais: async ({ shhcheck, transport }, use) => {
    const ip = adresse();
    const port = await portLibre();
    const dir = mkdtempSync(join(tmpdir(), "shh-turn-"));
    const secretFile = join(dir, "turn.secret");
    writeFileSync(secretFile, randomBytes(24).toString("hex") + "\n");
    chmodSync(secretFile, 0o600);
    let proc: ChildProcess | null = null;
    const arreter = async () => {
      const p = proc;
      proc = null;
      if (!p || p.exitCode !== null) return;
      const fini = new Promise((ok) => p.once("exit", ok));
      p.kill("SIGKILL");
      await fini;
    };
    const lancer = async () => {
      // Adresse de la machine donnée explicitement (elle est privée sur un banc d'essai).
      proc = spawn(shhcheck, ["turn"], {
        stdio: "ignore",
        env: { PATH: process.env.PATH ?? "", SHH_TURN_SECRET_FILE: secretFile, SHH_TURN_IP: ip, SHH_TURN_PORT: String(port), SHH_TURN_PORTS: "49160-49400" },
      });
      // Prêt quand il répond en STUN (le contrôle que deploy.sh fait en production).
      await expect.poll(() => {
        try {
          execFileSync(shhcheck, ["stun", `${ip}:${port}`], { stdio: "ignore" });
          return true;
        } catch {
          return false;
        }
      }, { timeout: 15_000 }).toBe(true);
    };
    try {
      await lancer();
      await use({ url: `turn:${ip}:${port}?transport=${transport}`, secretFile, arreter, lancer });
    } finally {
      await arreter();
      rmSync(dir, { recursive: true, force: true });
    }
  },
});
