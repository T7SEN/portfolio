import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TextLink } from "./text-link";

describe("TextLink's arrow", () => {
  it("REQ-MOT-04 never wraps alone: a no-wrap box with a word joiner, hidden from assistive technology, ties it to the last word", () => {
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(
      <TextLink href="/about">About</TextLink>,
    );
    const arrow = host.querySelector('[data-part="link-arrow"]');
    const box = arrow?.parentElement;
    expect(arrow?.textContent).toBe("→");
    expect([...(box?.classList ?? [])]).toEqual(
      expect.arrayContaining([
        "whitespace-nowrap",
        "before:content-['\\2060']",
      ]),
    );
    expect(box?.getAttribute("aria-hidden")).toBe("true");
    expect(box?.previousElementSibling?.getAttribute("data-part")).toBe(
      "link-words",
    );
  });
});
