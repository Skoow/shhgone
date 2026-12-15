// Routes HTTP des boîtes (server/internal/api/handlers_boites.go).
import { describe, expect, it } from "vitest";
import { CompteError, type Net } from "../account/api";
import { creerBoite, lirePoint, poserPoint } from "./api";

type Appel = { url: string; init: RequestInit };
function net(reponse: () => Response): { n: Net; appels: Appel[] } {
  const appels: Appel[] = [];
  return {
    appels,
    n: {
      origin: "https://shhgone.test",
      fetch: async (url, init) => {
        appels.push({ url: String(url), init: init! });
        return reponse();
      },
    },
  };
}
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
const octets = (n: number, x: number) => new Uint8Array(n).fill(x);
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64url");

describe("messagerie/api", () => {
  it("creerBoite : ecriture, empreintes des lecteurs et jeton en base64url, sans session ; rend la boîte", async () => {
    const { n, appels } = net(() => json({ boite: b64(octets(16, 0xb1)) }));
    const b = await creerBoite(n, octets(32, 1), [octets(32, 2), octets(32, 3)], octets(5, 9));
    expect(b).toEqual(octets(16, 0xb1));
    expect(appels[0]!.url).toBe("https://shhgone.test/api/boxes");
    expect(appels[0]!.init.method).toBe("POST");
    expect(appels[0]!.init.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(appels[0]!.init.body as string)).toEqual({ ecriture: b64(octets(32, 1)), lecteurs: [b64(octets(32, 2)), b64(octets(32, 3))], jeton: b64(octets(5, 9)) });
  });

  it("creerBoite sans jeton (lecteurs remplacés) ; boîte de mauvaise taille refusée", async () => {
    const { n, appels } = net(() => json({ boite: b64(octets(15, 0xb1)) }));
    await expect(creerBoite(n, octets(32, 1), [octets(32, 2)])).rejects.toThrow("reponse_invalide");
    expect(JSON.parse(appels[0]!.init.body as string)).toEqual({ ecriture: b64(octets(32, 1)), lecteurs: [b64(octets(32, 2))] });
  });

  it("poserPoint : ecriture ‖ époque u64 ‖ point, octets ; 409 perime remonté", async () => {
    const { n, appels } = net(() => json({}));
    await poserPoint(n, octets(32, 1), 258, octets(65536, 7));
    const corps = appels[0]!.init.body as Uint8Array;
    expect(appels[0]!.url).toBe("https://shhgone.test/api/boxes/point");
    expect(appels[0]!.init.method).toBe("PUT");
    expect(appels[0]!.init.headers).toEqual({ "Content-Type": "application/octet-stream" });
    expect(corps).toEqual(Uint8Array.from([...octets(32, 1), 0, 0, 0, 0, 0, 0, 1, 2, ...octets(65536, 7)]));
    const p = net(() => json({ error: "perime" }, 409));
    await expect(poserPoint(p.n, octets(32, 1), 1, octets(65536, 7))).rejects.toMatchObject({ code: "perime" });
  });

  it("lirePoint : époque et point ; aucun (404) : null ; taille fausse refusée", async () => {
    const corps = Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 9, ...octets(65536, 7)]);
    const { n, appels } = net(() => new Response(corps));
    expect(await lirePoint(n, octets(32, 1))).toEqual({ epoque: 9, point: octets(65536, 7) });
    expect(appels[0]!.url).toBe("https://shhgone.test/api/boxes/point/read");
    expect(JSON.parse(appels[0]!.init.body as string)).toEqual({ ecriture: b64(octets(32, 1)) });
    expect(await lirePoint(net(() => json({ error: "not_found" }, 404)).n, octets(32, 1))).toBeNull();
    await expect(lirePoint(net(() => new Response(corps.subarray(1))).n, octets(32, 1))).rejects.toThrow("reponse_invalide");
    await expect(lirePoint(net(() => json({ error: "busy" }, 503)).n, octets(32, 1))).rejects.toBeInstanceOf(CompteError);
  });

  it("coupure : reseau", async () => {
    const n: Net = { origin: "https://shhgone.test", fetch: () => Promise.reject(new TypeError("x")) };
    await expect(creerBoite(n, octets(32, 1), [octets(32, 2)])).rejects.toThrow("reseau");
  });
});
