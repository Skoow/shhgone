import { describe, expect, test } from "vitest";
import { verifierNode } from "./verifier-node.mjs";

describe("verifierNode", () => {
  test("refuse_une_autre_version", () => {
    expect(verifierNode("v22.23.5", "26.13.1")).toBe("Node v22.23.5 : le projet est testé sous 26.13.1 (web/.node-version)");
  });
  test("accepte_la_meme", () => {
    expect(verifierNode("v26.13.1", "26.13.1")).toBeNull();
  });
});
