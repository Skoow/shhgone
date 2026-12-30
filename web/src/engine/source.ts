// Source du .wasm : essais et développement. Les builds remplacent ce module (greffon shh-engine,
// vite.config.ts) par source.verified.ts (fichier lu avec son empreinte SHA-384). Ici : fichier lu
// sans empreinte (serveur de développement), ou depuis le disque sous Node.
const WASM = new URL("./pkg/shhdrop_wasm_bg.wasm", import.meta.url);

export async function wasmBytes(): Promise<ArrayBuffer> {
  try {
    if (WASM.protocol === "file:") {
      // Node seulement (jamais dans un build : ce module y est remplacé, check-dist refuse import()).
      const fs = "node:fs/promises";
      const { readFile } = (await import(/* @vite-ignore */ fs)) as typeof import("node:fs/promises");
      const b = await readFile(WASM);
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    }
    const res = await fetch(WASM, { credentials: "same-origin", redirect: "error" });
    if (!res.ok) throw new Error("reseau");
    return await res.arrayBuffer();
  } catch {
    throw new Error("reseau");
  }
}
