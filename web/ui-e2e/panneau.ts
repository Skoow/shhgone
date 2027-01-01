// Le panneau d'administration comme chez le propriétaire : son programme (server/cmd/shhlire) devant le vrai serveur. Seul ssh est
// remplacé, par un relais vers l'écouteur d'administration.
import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { TestServer } from "../e2e/server";

const PROGRAMME = fileURLToPath(new URL("../../server/shhlire", import.meta.url));

export type Panneau = { origine: string; fermer(): Promise<void> };

export async function lancerPanneau(srv: TestServer): Promise<Panneau> {
  const dir = mkdtempSync(join(tmpdir(), "shh-panneau-"));
  const programme = (nom: string, corps: string) => {
    writeFileSync(join(dir, nom), "#!/bin/bash\n" + corps);
    chmodSync(join(dir, nom), 0o700);
  };
  programme("ssh", `[ "$*" = "-W 172.30.53.2:9191 shhgone-admin" ] || exit 1
exec 3<>/dev/tcp/127.0.0.1/${new URL(srv.adminOrigin!).port}
exec 4<&0
cat <&4 >&3 &
exec cat <&3
`);
  programme("xdg-open", "exit 0\n");
  const libre = createServer();
  const port = await new Promise<number>((ok) => libre.listen(0, "127.0.0.1", () => ok((libre.address() as { port: number }).port)));
  await new Promise((ok) => libre.close(ok));
  const p = spawn(PROGRAMME, ["-port", String(port)], { env: { PATH: `${dir}:${process.env.PATH}` }, stdio: ["ignore", "pipe", "inherit"] });
  const fini = new Promise((ok) => p.once("exit", ok));
  await Promise.race([
    new Promise((ok) => p.stdout.once("data", ok)),
    fini.then(() => { throw new Error("le programme du panneau s'est arrêté"); }),
  ]);
  return {
    origine: `http://127.0.0.1:${port}`,
    async fermer() {
      p.kill();
      await fini;
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
