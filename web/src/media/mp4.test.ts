// Nettoyage en place des MP4, MOV et M4A (spec §35.2) sur les fichiers d'essai de
// scripts/gen-media-fixtures.sh (ffmpeg, repères fictifs « Reper… »).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ascii, u32be } from "./bytes";
import { children, fullBox, type Box } from "./isobmff";
import { cleanMp4 } from "./mp4";
import { patchedBlob } from "./patch";
import { found } from "./test-markers";

const fx = (n: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${n}`, import.meta.url)));
const MARKERS = ["ReperTitre", "ReperArtiste", "ReperComment", "ReperMake", "ReperModel", "ReperSoftware", "ReperAlbum", "ReperLogiciel", "+12.5822", "2001-02-03", "Lavf"];

async function clean(bytes: Uint8Array): Promise<Uint8Array> {
  const src = new Blob([bytes as Uint8Array<ArrayBuffer>]);
  return new Uint8Array(await patchedBlob(src, await cleanMp4(src)).arrayBuffer());
}
/** Chemin de boîtes, ex. ["moov", "trak"] : toutes les boîtes qui y correspondent. */
function find(b: Uint8Array, path: string[], from = 0, to = b.length): Box[] {
  const [head, ...rest] = path;
  const hits = children(b, from, to).filter((x) => x.type === head);
  return rest.length === 0 ? hits : hits.flatMap((x) => find(b, rest, x.start + x.head, x.end));
}
const tracks = (b: Uint8Array) => find(b, ["moov", "trak"]);
const mdatOf = (b: Uint8Array) => find(b, ["mdat"]).map((x) => b.subarray(x.start, x.end));

describe("MP4, MOV, M4A : nettoyage en place", () => {
  for (const name of ["phone.mov", "faststart.mp4", "frag.mp4", "tags.m4a"]) {
    it(`${name} : aucun repère, même longueur, rien à refaire au 2e passage`, async () => {
      const src = fx(name);
      expect(found(src, MARKERS).length).toBeGreaterThan(0);
      const out = await clean(src);
      expect(found(out, MARKERS)).toEqual([]);
      expect(out.length).toBe(src.length);
      expect(await cleanMp4(new Blob([out as Uint8Array<ArrayBuffer>]))).toEqual([]);
    });
  }

  it("phone.mov : dates à 0, matrice de rotation gardée, piste tmcd devenue free et ses échantillons à zéro, audio et vidéo intacts", async () => {
    const src = fx("phone.mov");
    const out = await clean(src);
    const { version, body } = fullBox(out, find(out, ["moov", "mvhd"])[0]!);
    expect([...out.subarray(body, body + (version ? 16 : 8))].every((v) => v === 0)).toBe(true);
    // Pistes gardées : vidéo et audio (tmcd retirée).
    const kinds = (b: Uint8Array) => tracks(b).map((t) => ascii(b, fullBox(b, find(b, ["hdlr"], t.start + t.head, t.end)[0] ?? find(b, ["mdia", "hdlr"], t.start + t.head, t.end)[0]!).body + 4, 4));
    expect(kinds(src)).toEqual(["vide", "soun", "tmcd"]);
    expect(kinds(out)).toEqual(["vide", "soun"]);
    // Matrice (36 octets après les champs de tkhd v0 : dates 8, id 4, réservé 4, durée 4, réservé 8, couche 2, groupe 2, volume 2, réservé 2).
    const matrix = (b: Uint8Array) => {
      const tk = find(b, ["tkhd"], tracks(b)[0]!.start + 8, tracks(b)[0]!.end)[0]!;
      const { version, body } = fullBox(b, tk);
      const m = body + (version ? 32 : 20) + 16;
      return [...b.subarray(m, m + 36)];
    };
    expect(matrix(out)).toEqual(matrix(src));
    const be = (...v: number[]) => v.flatMap((n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
    expect(matrix(src)).not.toEqual(be(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000)); // tournée de 90°, pas l'identité
    for (const t of tracks(out)) {
      const tk = find(out, ["tkhd"], t.start + 8, t.end)[0]!;
      const { body } = fullBox(out, tk);
      expect(u32be(out, body) + u32be(out, body + 4)).toBe(0);
    }
    // mdat : seuls les octets de l'échantillon tmcd (4 octets) changent, et deviennent nuls.
    const [a, b] = [mdatOf(src)[0]!, mdatOf(out)[0]!];
    const diff = [...a.keys()].filter((i) => a[i] !== b[i]);
    expect(diff.length).toBeGreaterThan(0);
    expect(diff.length).toBeLessThanOrEqual(4);
    expect(diff.every((i) => b[i] === 0)).toBe(true);
  });

  it("frag.mp4 : prft neutralisée, moof intacts", async () => {
    const src = fx("frag.mp4");
    const out = await clean(src);
    expect(find(out, ["prft"])).toEqual([]);
    const moofs = (b: Uint8Array) => find(b, ["moof"]).map((x) => [...b.subarray(x.start, x.end)]);
    expect(moofs(out)).toEqual(moofs(src));
    expect(moofs(src).length).toBeGreaterThan(0);
  });

  it("tags.m4a : ilst et pochette retirés, audio identique", async () => {
    const src = fx("tags.m4a");
    const out = await clean(src);
    expect(found(out, ["covr", "ilst"])).toEqual([]);
    expect(mdatOf(out)).toEqual(mdatOf(src));
  });

  it("boîtes uuid (XMP) et free remplie : à zéro", async () => {
    const src = fx("faststart.mp4");
    // uuid XMP de 40 octets et free contenant un repère, ajoutées en fin de fichier.
    const uuid = new Uint8Array(8 + 16 + 16);
    uuid.set([0, 0, 0, 40, 0x75, 0x75, 0x69, 0x64]);
    uuid.set(new TextEncoder().encode("ReperXMPReperXMP"), 24);
    const free = new Uint8Array(24);
    free.set([0, 0, 0, 24, 0x66, 0x72, 0x65, 0x65]);
    free.set(new TextEncoder().encode("ReperFreeReperFr"), 8);
    const all = new Uint8Array([...src, ...uuid, ...free]);
    const out = await clean(all);
    expect(found(out, ["ReperXMP", "ReperFree"])).toEqual([]);
    expect(out.length).toBe(all.length);
  });

  // phone.mov, sa piste tmcd déguisée en piste de position ou de capteurs (iPhone, GoPro, Android, Sony).
  const meta = (type: string, codec: string, src = fx("phone.mov")) => {
    const t = tracks(src)[2]!;
    const [h] = find(src, ["mdia", "hdlr"], t.start + t.head, t.end);
    const [d] = find(src, ["mdia", "minf", "stbl", "stsd"], t.start + t.head, t.end);
    src.set(new TextEncoder().encode(type), fullBox(src, h!).body + 4);
    src.set(new TextEncoder().encode(codec), fullBox(src, d!).body + 8);
    return src;
  };
  it("pistes de position et de capteurs (meta, mebx, gpmd, camm, rtmd) : retirées, échantillons à zéro", async () => {
    const attendu = mdatOf(await clean(fx("phone.mov")));
    expect(attendu).not.toEqual(mdatOf(fx("phone.mov")));
    for (const [type, codec] of [["meta", "xxxx"], ["xxxx", "mebx"], ["xxxx", "gpmd"], ["xxxx", "camm"], ["xxxx", "rtmd"]] as const) {
      const out = await clean(meta(type, codec));
      expect(tracks(out), `${type} ${codec}`).toHaveLength(2);
      expect(mdatOf(out), `${type} ${codec}`).toEqual(attendu);
    }
  });

  it("adresses sur 64 bits (co64) : les mêmes échantillons sont mis à zéro", async () => {
    const src = fx("phone.mov");
    expect(find(src, ["moov"])[0]!.start).toBeGreaterThan(find(src, ["mdat"])[0]!.start); // moov après mdat : rien ne bouge avant lui
    const t = tracks(src)[2]!;
    const dans = (p: string[]) => find(src, p, t.start + t.head, t.end)[0]!;
    const stco = dans(["mdia", "minf", "stbl", "stco"]);
    const n = u32be(src, stco.start + 12);
    const co64 = new Uint8Array(16 + 8 * n);
    co64.set(src.subarray(stco.start, stco.start + 16));
    co64.set(new TextEncoder().encode("co64"), 4);
    for (let i = 0; i < n; i++) co64.set(src.subarray(stco.start + 16 + 4 * i, stco.start + 20 + 4 * i), 20 + 8 * i);
    const large = new Uint8Array([...src.subarray(0, stco.start), ...co64, ...src.subarray(stco.end)]);
    for (const b of [find(src, ["moov"])[0]!, t, dans(["mdia"]), dans(["mdia", "minf"]), dans(["mdia", "minf", "stbl"]), stco])
      new DataView(large.buffer).setUint32(b.start, u32be(src, b.start) + 4 * n);
    expect(mdatOf(await clean(large))).toEqual(mdatOf(await clean(src)));
  });

  it("piste de métadonnées dans une vidéo fragmentée : refusée, jamais annoncée nettoyée", async () => {
    const src = fx("frag.mp4");
    const h = find(src, ["moov", "trak", "mdia", "hdlr"]).at(-1)!;
    src.set(new TextEncoder().encode("meta"), fullBox(src, h).body + 4);
    await expect(cleanMp4(new Blob([src]))).rejects.toThrow("piste_meta_fragmentee");
  });

  it("pièges : tronqué, sans moov, taille de boîte qui déborde → Malformed, jamais d'exception autre", async () => {
    const src = fx("faststart.mp4");
    for (const n of [7, 20, 100, 700, src.length - 1]) await expect(cleanMp4(new Blob([src.subarray(0, n)]))).rejects.toThrow(/malformed/);
    const noMoov = new Uint8Array(src);
    const m = find(noMoov, ["moov"])[0]!;
    noMoov.set([0x6a, 0x75, 0x6e, 0x6b], m.start + 4); // « junk »
    await expect(cleanMp4(new Blob([noMoov]))).rejects.toThrow(/malformed/);
    const big = new Uint8Array(src);
    big.set([0x7f, 0, 0, 0], m.start);
    await expect(cleanMp4(new Blob([big]))).rejects.toThrow(/malformed/);
  });
});

describe("MP4 : nom du gestionnaire de piste", () => {
  // hdlr porte un nom libre écrit par l'appareil ou le logiciel (« GoPro AVC », « Core Media
  // Video », « VideoHandler ») : l'écran dit « appareil retiré », il doit donc partir.
  const names = (b: Uint8Array) =>
    find(b, ["moov", "trak", "mdia", "hdlr"]).map((h) => {
      const { body } = fullBox(b, h);
      return b.subarray(body + 20, h.end);
    });
  for (const name of ["phone.mov", "faststart.mp4", "frag.mp4", "tags.m4a", "chromium.mp4"]) {
    it(`${name} : nom à zéro, type du gestionnaire gardé, rien à refaire au 2e passage`, async () => {
      const src = fx(name);
      const kinds = (b: Uint8Array) => find(b, ["moov", "trak", "mdia", "hdlr"]).map((h) => ascii(b, fullBox(b, h).body + 4, 4));
      const out = await clean(src);
      expect(names(out).length).toBeGreaterThan(0);
      for (const n of names(out)) expect([...n].every((v) => v === 0)).toBe(true);
      expect(kinds(out)).toEqual(kinds(src).filter((k) => k !== "tmcd" && k !== "meta"));
      expect(out.length).toBe(src.length);
      expect(await cleanMp4(new Blob([out as Uint8Array<ArrayBuffer>]))).toEqual([]);
    });
  }
  it("les fichiers d'essai portent bien un nom avant nettoyage", () => {
    expect(names(fx("faststart.mp4")).some((n) => n.some((v) => v !== 0))).toBe(true);
  });
});

describe("MP4 : nom de l'encodeur vidéo", () => {
  /** Les 32 octets « compressorname » de chaque entrée vidéo de stsd. */
  const compressors = (b: Uint8Array) =>
    find(b, ["moov", "trak", "mdia"]).flatMap((mdia) => {
      const [h] = find(b, ["hdlr"], mdia.start + mdia.head, mdia.end);
      if (!h || ascii(b, fullBox(b, h).body + 4, 4) !== "vide") return [];
      return find(b, ["minf", "stbl", "stsd"], mdia.start + mdia.head, mdia.end).flatMap((stsd) => {
        const { body } = fullBox(b, stsd);
        return children(b, body + 4, stsd.end).map((e) => b.subarray(e.start + 50, e.start + 82));
      });
    });
  for (const name of ["phone.mov", "faststart.mp4", "frag.mp4", "chromium.mp4"]) {
    it(`${name} : 32 octets à zéro, même longueur, rien à refaire au 2e passage`, async () => {
      const out = await clean(fx(name));
      expect(compressors(out).length).toBeGreaterThan(0);
      for (const c of compressors(out)) expect([...c].every((v) => v === 0)).toBe(true);
      expect(await cleanMp4(new Blob([out as Uint8Array<ArrayBuffer>]))).toEqual([]);
    });
  }
  it("les fichiers d'essai portent bien un nom d'encodeur avant nettoyage", () => {
    expect(["phone.mov", "faststart.mp4", "frag.mp4", "chromium.mp4"].some((n) => compressors(fx(n)).some((c) => c.some((v) => v !== 0)))).toBe(true);
  });
});

// Vidéos comme celles d'un iPhone (29 novembre) : position en ©xyz (udta) et en clés Apple
// (moov/meta, mdta : com.apple.quicktime.location.ISO6709, make, model, creationdate). Après le
// nettoyage, ni la position, ni la marque, ni le modèle, ni la date ne restent dans le fichier.
describe("vidéos de téléphone (iPhone) : position et appareil retirés", () => {
  for (const name of ["iphone-keys.mov", "iphone-xyz.mov"]) {
    it(name, async () => {
      const avant = new TextDecoder("latin1").decode(fx(name));
      expect(avant).toContain("+48.8566+002.3522"); // témoin : la position est bien là avant
      const apres = new TextDecoder("latin1").decode(await clean(fx(name)));
      for (const m of ["48.8566", "002.3522", "ISO6709", "iPhone 16", "2026-11-29", "com.apple.quicktime"]) expect(apres, m).not.toContain(m);
    });
  }
});
