import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { encode } from "./vendor/uqr.mjs";
import { QUIET, budgetParBloc, octetsTouches, qrCode, qrPath, zoneLogo } from "./qr";

describe("qrPath (UI §9.5, point F)", () => {
  it("lien de 80 caractères : correction H, taille attendue, chemin M h v z, modules sombres hors zone du logo", () => {
    const link = "https://shhdrop.example/#" + "A".repeat(43) + "x".repeat(80 - 25 - 43);
    expect(link).toHaveLength(80);
    const r = encode(link, { ecc: "H", border: 0 });
    const { size, d, logo } = qrPath(link);
    expect(r.version).toBe(8); // 80 octets en correction H
    expect(size).toBe(r.size + 2 * QUIET);
    expect(d).toMatch(/^[Mhvz0-9 -]+$/);
    const z = qrCode(link).zone!;
    expect(z).toEqual({ x: 19, y: 19, side: 11 }); // vecteur pour les apps : 49 modules, zone 11 × 11 au centre
    expect(logo).toEqual({ x: z.x + QUIET + 1, y: z.y + QUIET + 1, side: z.side - 2 });
    let dark = 0;
    r.data.forEach((row, y) => row.forEach((v, x) => (dark += v && !(x >= z.x && x < z.x + z.side && y >= z.y && y < z.y + z.side) ? 1 : 0)));
    expect((d.match(/M/g) ?? []).length).toBe(dark);
  });

  it("tables de correction H identiques à celles de uqr recopié", () => {
    const src = readFileSync(new URL("./vendor/uqr.mjs", import.meta.url), "utf8");
    const ligneH = (nom: string) => {
      const bloc = src.slice(src.indexOf(`const ${nom} = [`));
      const lignes = bloc.slice(0, bloc.indexOf("];")).match(/\[-1,[^\]]+\]/g)!;
      return lignes[3]!.slice(1, -1).split(",").map(Number);
    };
    const q = readFileSync(new URL("./qr.ts", import.meta.url), "utf8");
    const nos = (nom: string) => q.match(new RegExp(`const ${nom} = \\[([^\\]]+)\\]`))![1]!.split(",").map(Number);
    expect(nos("ECC_H")).toEqual(ligneH("ECC_CODEWORDS_PER_BLOCK"));
    expect(nos("BLOCS_H")).toEqual(ligneH("NUM_ERROR_CORRECTION_BLOCKS"));
  });

  // Pas de décodeur de QR dans les dépendances : on prouve que la zone cachée reste réparable.
  // Pour chaque longueur de lien plausible (toutes les versions de 2 à 15), chaque bloc
  // Reed-Solomon a au plus le quart de ses octets de correction touchés par la zone, soit la
  // moitié de ce que la correction H répare ; la zone ne cache aucun repère de position ni de
  // synchronisation.
  it.each([30, 40, 60, 80, 100, 120, 140, 160, 200, 240, 280, 320, 360, 400])("lien de %i caractères : zone du logo sous la capacité de correction", (len) => {
    const link = "https://shhdrop.example/s#" + "B".repeat(len - 25);
    const r = encode(link, { ecc: "H", border: 0 });
    const types = r.types as number[][];
    const z = zoneLogo(types, r.version);
    expect(z).not.toBeNull();
    expect(z!.side).toBeGreaterThanOrEqual(7);
    expect(z!.side / r.size).toBeGreaterThan(0.14);
    const parBloc = octetsTouches(types, r.version, z!);
    // La zone cache side² modules : au moins side²/8 octets, sinon le compte lui-même est faux.
    expect(parBloc.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(z!.side ** 2 / 8);
    expect(Math.max(...parBloc)).toBeLessThanOrEqual(budgetParBloc(r.version));
    const dedans = new Set<number>();
    for (let y = 0; y < r.size; y++)
      for (let x = 0; x < r.size; x++) {
        const inZ = x >= z!.x && x < z!.x + z!.side && y >= z!.y && y < z!.y + z!.side;
        if (inZ) dedans.add(types[y]![x]!);
      }
    expect(dedans.has(2)).toBe(false); // repères de position
    expect(dedans.has(3)).toBe(false); // synchronisation
  });
});

describe("uqr recopié", () => {
  // Fichiers de uqr 0.1.3 recopiés tels quels depuis l'archive npm (intégrité sha512 du verrou :
  // 0rjE8iEJe4YmT9TOhwsZtqCMRLc5DXZUI2UEYUUg63ikBkqqE5EYWaI0etFe/5KUcmcYwLih2RND1kq+hrUJXA==).
  // Toute modification doit être relue puis changer ces empreintes.
  it.each([
    ["uqr.mjs", "7f0e61c2f13bb3724edee7bfb876e13c54ac9ee4fcfa283c9fa93cfb1241c325"],
    ["uqr.d.mts", "81f61380f15a2e782ae423f6df08796a3562da20354d735ae79c88117b83e65b"],
    ["LICENSE", "b39d50e24727f341a0ebdb2ab040c57efaf4076a8ad5b1d0c8c45beb975b4571"],
  ])("%s : empreinte SHA-256 épinglée", (name, sha) => {
    const buf = readFileSync(new URL(`./vendor/${name}`, import.meta.url));
    expect(createHash("sha256").update(buf).digest("hex")).toBe(sha);
  });
  it("plus de dépendance npm uqr", () => {
    const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { dependencies: Record<string, string> };
    expect(pkg.dependencies).not.toHaveProperty("uqr");
  });
});
