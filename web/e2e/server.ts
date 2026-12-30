// Lance le vrai binaire `server/shhdrop serve` pour les tests d'intégration :
// dossier de données temporaire, port libre (SHH_LISTEN=127.0.0.1:0, lu sur stdout ; compte
// activé : port choisi avant, voir StartOpts.comptes),
// stdout et stderr capturés en octets bruts (fouillés par le test « le serveur ne voit rien »).
// SHH_STORAGE_MAX = 4 Gio : le serveur refuse de démarrer si le plafond dépasse l'espace
// disque libre moins 1 Gio, et le défaut de 200 Gio dépasse souvent un poste de test.
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const BINARY = fileURLToPath(new URL("../../server/shhdrop", import.meta.url));

export type TestServer = {
  origin: string;
  /** Tableau de bord d'administration (StartOpts.comptes.admin) : origine de son écouteur. */
  adminOrigin?: string;
  pid: number;
  dataDir: string;
  stdout(): Buffer;
  stderr(): Buffer;
  /** Arrête le processus (SIGTERM, puis SIGKILL après 5 s) ; garde le dossier de données. */
  stop(): Promise<void>;
  /** Plantage simulé : SIGKILL immédiat (aucun arrêt propre) ; garde le dossier de données. */
  tuer(): Promise<void>;
  /** stop() puis suppression du dossier de données. */
  dispose(): Promise<void>;
};

/** Échec de démarrage : le processus a été tué et son dossier supprimé. */
export class ServerStartError extends Error {
  constructor(
    msg: string,
    readonly dataDir: string,
    readonly stdout: Buffer,
    readonly stderr: Buffer,
  ) {
    super(msg);
  }
}

export type StartOpts = {
  /** Variables ajoutées ou remplacées (une valeur undefined retire la variable). */
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
  /** Binaire à lancer (BINARY par défaut). */
  binary?: string;
  /**
   * Redémarrage simulé : dossier de données d'un serveur arrêté (stop(), dossier gardé) et port
   * de son origine, repris tels quels (le dossier n'est ni créé ni vidé ; dispose() le supprime).
   */
  reprendre?: { dataDir: string; port: number };
  /**
   * Compte activé (SHH_COMPTES=1 ; compte par passkey, sans e-mail) : K_serveur est écrite dans
   * un dossier à part (hors du dossier de données, 0400), supprimé par dispose(). SHH_ORIGIN est
   * alors http://localhost:<port>, port choisi avant le lancement : c'est le rp.id des passkeys,
   * et les navigateurs refusent une adresse IP comme rp.id (conception du compte par passkey §17).
   * `admin` : jeton du tableau de bord (SHH_ADMIN_TOKEN, développement local), écouteur sur un
   * second port libre.
   */
  comptes?: { cle: Uint8Array; admin?: string };
};

/** Port TCP libre sur 127.0.0.1 (ouvert puis refermé : une course est possible, sans conséquence en test). */
async function portLibre(): Promise<number> {
  const s = createServer();
  await new Promise<void>((ok, ko) => s.listen(0, "127.0.0.1", ok).once("error", ko));
  const { port } = s.address() as { port: number };
  await new Promise<void>((ok) => s.close(() => ok()));
  return port;
}

export async function startServer(opts: StartOpts = {}): Promise<TestServer> {
  const bin = opts.binary ?? BINARY;
  if (!existsSync(bin)) throw new Error(`binaire absent : ${bin} (lancer make test-e2e)`);
  const comptes: Record<string, string> = {};
  let secrets: string | undefined;
  let adminOrigin: string | undefined;
  if (opts.comptes) {
    const c = opts.comptes;
    const port = opts.reprendre?.port ?? (await portLibre());
    secrets = mkdtempSync(join(tmpdir(), "shh-e2e-secrets-"));
    const cle = join(secrets, "cle");
    writeFileSync(cle, c.cle);
    chmodSync(cle, 0o400);
    Object.assign(comptes, { SHH_LISTEN: `127.0.0.1:${port}`, SHH_ORIGIN: `http://localhost:${port}`, SHH_COMPTES: "1", SHH_COMPTES_CLE_FILE: cle });
    if (c.admin !== undefined) {
      const p = await portLibre();
      adminOrigin = `http://127.0.0.1:${p}`;
      Object.assign(comptes, { SHH_ADMIN_LISTEN: `127.0.0.1:${p}`, SHH_ADMIN_TOKEN: c.admin });
    }
  }
  const retirerSecrets = () => {
    if (secrets) rmSync(secrets, { recursive: true, force: true });
  };
  const dataDir = opts.reprendre?.dataDir ?? mkdtempSync(join(tmpdir(), "shh-e2e-"));
  const env: Record<string, string> = {};
  // SHH_DISABLE_DUMPABLE_HARDENING : le test « le serveur ne voit rien » lit /proc/<pid>/mem du
  // serveur ; PR_SET_DUMPABLE(0) (Z2) l'en empêcherait. Éteint pour les tests
  // seulement ; la production garde le durcissement (compose.yaml ne pose pas cette variable).
  for (const [k, v] of Object.entries({ PATH: process.env.PATH ?? "", SHH_DATA_DIR: dataDir, SHH_LISTEN: "127.0.0.1:0", SHH_STORAGE_MAX: "4294967296", SHH_DISABLE_DUMPABLE_HARDENING: "1", ...comptes, ...opts.env })) {
    if (v !== undefined) env[k] = v;
  }
  const proc = spawn(bin, ["serve"], { env, stdio: ["ignore", "pipe", "pipe"] });
  const out: Buffer[] = [];
  const err: Buffer[] = [];
  proc.stdout.on("data", (b: Buffer) => out.push(b));
  proc.stderr.on("data", (b: Buffer) => err.push(b));
  // « close » : processus terminé ET flux stdout/stderr entièrement lus.
  const closed = new Promise<void>((res) => proc.once("close", () => res()));
  const alive = () => proc.exitCode === null && proc.signalCode === null;

  let addr: string;
  try {
    addr = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("pas de SHH_LISTENING à temps")), opts.timeoutMs ?? 10_000);
      proc.stdout.on("data", () => {
        const m = /^SHH_LISTENING (\S+)\n/.exec(Buffer.concat(out).toString("utf8"));
        if (m) {
          clearTimeout(timer);
          resolve(m[1]!);
        }
      });
      proc.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`serveur arrêté avant l'écoute (code ${code})`));
      });
    });
  } catch (e) {
    if (alive()) proc.kill("SIGKILL");
    await closed;
    rmSync(dataDir, { recursive: true, force: true });
    retirerSecrets();
    const stderr = Buffer.concat(err);
    throw new ServerStartError(`${(e as Error).message} : ${stderr.toString("utf8")}`, dataDir, Buffer.concat(out), stderr);
  }

  /** Arrêt demandé ; après `ms`, arrêt forcé. Rend vrai s'il a fallu forcer. */
  const arreter = async (ms: number) => {
    let force = false;
    const t = setTimeout(() => (force = proc.kill("SIGKILL")), ms);
    if (alive()) proc.kill("SIGTERM");
    await closed;
    clearTimeout(t);
    return force;
  };
  const stop = async () => {
    if (await arreter(10_000)) throw new Error("le serveur ne s'est pas arrêté en 10 s");
  };
  return {
    origin: `http://${addr}`,
    adminOrigin,
    pid: proc.pid!,
    dataDir,
    stdout: () => Buffer.concat(out),
    stderr: () => Buffer.concat(err),
    stop,
    async tuer() {
      if (alive()) proc.kill("SIGKILL");
      await closed;
    },
    async dispose() {
      await arreter(5_000); // une page encore ouverte peut retenir un téléchargement : forcé sans erreur
      rmSync(dataDir, { recursive: true, force: true });
      retirerSecrets();
    },
  };
}
