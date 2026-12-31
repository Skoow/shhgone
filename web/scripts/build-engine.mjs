// Construit le moteur WebAssembly du site et sa colle JavaScript (engine/wasm, crate shhdrop-wasm)
// dans web/src/engine/pkg/ (ignoré par git, refait à chaque build) :
//   1. cargo build --release --target wasm32-unknown-unknown -p shhdrop-wasm --locked
//      (chaîne d'outils épinglée par engine/rust-toolchain.toml, dépendances par Cargo.lock) ;
//   2. wasm-bindgen --target web (sans les sections « name » et « producers » : 70 Ko de noms
//      de fonctions inutiles au site), version exacte 0.2.131 (celle de la crate wasm-bindgen,
//      installée par `cargo install wasm-bindgen-cli --version 0.2.131 --locked`).
//      `--experimental-reset-state-function` : __wbg_reset_state() refait une instance neuve du
//      même module après une panique (spec moteur §7 ; web/src/engine/index.ts).
// Les chemins de ~/.cargo (sources des crates, cités par les messages de panique) sont réécrits
// en /cargo : .wasm ne porte ni le dossier personnel de qui le construit, ni rien qui change
// d'une machine à l'autre (build reproductible, web/scripts/repro.sh). L'option passe par
// CARGO_ENCODED_RUSTFLAGS (options séparées par 0x1f) : un CARGO_HOME qui contient une espace
// reste une seule option, alors que RUSTFLAGS couperait le chemin en deux.
// Refusés s'ils sont hérités de l'environnement : RUSTFLAGS et CARGO_ENCODED_RUSTFLAGS, qui
// changeraient .wasm sans laisser de trace ; CARGO_TARGET_DIR et CARGO_BUILD_TARGET_DIR, qui
// feraient passer à wasm-bindgen un ancien .wasm resté dans engine/target.
//
// SHH_ENGINE_PREBUILT=1 : pkg/ a déjà été construit par la même commande dans une autre étape
// (image Docker : étape Rust, deploy/Dockerfile) ; le script vérifie seulement sa présence.
//
// Usage : node scripts/build-engine.mjs (npm run build:engine).
import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const WASM_BINDGEN = "0.2.131";
const web = dirname(dirname(fileURLToPath(import.meta.url)));
const engine = join(web, "..", "engine");
const pkg = join(web, "src", "engine", "pkg");
const NOM = "shhdrop_wasm";

function run(cmd, args, cwd, env = process.env) {
  execFileSync(cmd, args, { cwd, env, stdio: ["ignore", "inherit", "inherit"] });
}

if (process.env.SHH_ENGINE_PREBUILT === "1") {
  const missing = [".js", ".d.ts", "_bg.wasm", "_bg.wasm.d.ts"].map((x) => join(pkg, NOM + x)).filter((f) => !existsSync(f));
  if (missing.length) throw new Error(`SHH_ENGINE_PREBUILT=1 mais pkg/ incomplet : ${missing.join(", ")}`);
  console.log("build-engine : moteur déjà construit (SHH_ENGINE_PREBUILT=1)");
  process.exit(0);
}

const version = execFileSync("wasm-bindgen", ["--version"], { encoding: "utf8" }).trim();
if (version !== `wasm-bindgen ${WASM_BINDGEN}`) {
  throw new Error(`wasm-bindgen ${WASM_BINDGEN} attendu, trouvé « ${version} » : cargo install wasm-bindgen-cli --version ${WASM_BINDGEN} --locked`);
}
for (const name of ["RUSTFLAGS", "CARGO_ENCODED_RUSTFLAGS", "CARGO_TARGET_DIR", "CARGO_BUILD_TARGET_DIR"]) {
  if (process.env[name] !== undefined) {
    throw new Error(`${name} est défini (« ${process.env[name]} ») : le build du moteur n'accepte ni option de rustc ni dossier de sortie hérités (build reproductible)`);
  }
}
const cargoHome = process.env.CARGO_HOME || join(homedir(), ".cargo");
rmSync(pkg, { recursive: true, force: true });
run("cargo", ["build", "--release", "--target", "wasm32-unknown-unknown", "-p", "shhdrop-wasm", "--locked"], engine, {
  ...process.env,
  CARGO_ENCODED_RUSTFLAGS: `--remap-path-prefix=${cargoHome}=/cargo`,
});
run(
  "wasm-bindgen",
  ["--target", "web", "--remove-name-section", "--remove-producers-section", "--experimental-reset-state-function", "--out-dir", pkg, "--out-name", NOM, join(engine, "target", "wasm32-unknown-unknown", "release", `${NOM}.wasm`)],
  engine,
);
