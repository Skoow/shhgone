// Construit le serveur, le programme du panneau et le site (web/dist, vérifié par check-dist) une fois avant tous les tests.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const webDir = fileURLToPath(new URL("..", import.meta.url));
const serverDir = fileURLToPath(new URL("../../server", import.meta.url));

export default function globalSetup(): void {
  execFileSync("go", ["build", "-o", ".", "./cmd/shhdrop", "./cmd/shhlire"], { cwd: serverDir, stdio: "inherit" });
  execFileSync("npm", ["run", "build"], { cwd: webDir, stdio: "inherit" });
}
