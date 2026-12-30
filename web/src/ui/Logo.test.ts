// @vitest-environment happy-dom
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import Logo from "./Logo.svelte";

const mounted: Record<string, unknown>[] = [];
function show() {
  const c = mount(Logo as never, { target: document.body }) as Record<string, unknown>;
  mounted.push(c);
  flushSync();
}
afterEach(() => {
  while (mounted.length) void unmount(mounted.pop()!);
  document.body.innerHTML = "";
});

describe("Logo", () => {
  it("mot-symbole : image nommée « Shhgone », S en points puis trame en 6 tranches, aucun attribut style", () => {
    show();
    const svg = document.querySelector("svg")!;
    expect(svg.getAttribute("role")).toBe("img");
    expect(svg.getAttribute("aria-label")).toBe("Shhgone");
    expect(svg.querySelectorAll(".dots")).toHaveLength(7);
    expect(svg.querySelectorAll("*").length).toBeLessThanOrEqual(15); // S + ses 6 points, « hh », trame en 6 tranches
    expect(document.body.innerHTML).not.toContain("style=");
  });
});
