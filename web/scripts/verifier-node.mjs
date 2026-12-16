import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const verifierNode = (version, attendue) =>
  version === `v${attendue}` ? null : `Node ${version} : le projet est testé sous ${attendue} (web/.node-version)`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const attendue = readFileSync(new URL("../.node-version", import.meta.url), "utf8").trim();
  const erreur = verifierNode(process.version, attendue);
  if (erreur) {
    console.error(erreur);
    process.exit(1);
  }
}
