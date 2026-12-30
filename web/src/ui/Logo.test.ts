// @vitest-environment happy-dom
import { flushSync, mount, unmount } from "svelte";
import { expect, it } from "vitest";
import Logo from "./Logo.svelte";

it("Logo : une seule image nommée « Shhgone », sans attribut style (CSP)", () => {
  const c = mount(Logo as never, { target: document.body });
  flushSync();
  const images = document.querySelectorAll('[role="img"]');
  expect(images).toHaveLength(1);
  expect(images[0]!.getAttribute("aria-label")).toBe("Shhgone");
  expect(document.body.innerHTML).not.toContain("style=");
  void unmount(c);
});
