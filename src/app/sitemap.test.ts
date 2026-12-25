import { readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { studies } from "@/content";

import robots from "./robots";
import sitemap from "./sitemap";

const APP = join(process.cwd(), "src", "app");

/** Each folder of src/app with a page.tsx: the pages a production build serves. */
function pageFolders(): string[] {
  return readdirSync(APP, { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => /(?:^|\/)page\.tsx$/.test(file))
    .map((file) => file.replace(/\/?page\.tsx$/, ""));
}

describe("the sitemap and robots.txt", () => {
  it("REQ-SEO-03 the sitemap lists every page the build serves, once each, by its full address", () => {
    const expected = pageFolders().flatMap((folder) => {
      if (folder === "") return ["https://t7sen.com"];
      if (folder === "work/[slug]") {
        return studies.map(({ slug }) => `https://t7sen.com/work/${slug}`);
      }
      return [`https://t7sen.com/${folder}`];
    });

    // Six pages beside the studies, so a folder missed here shows.
    expect(expected).toHaveLength(6 + studies.length);
    expect(
      sitemap()
        .map(({ url }) => url)
        .sort(),
    ).toEqual(expected.sort());
  });

  it("REQ-SEO-03 the sitemap states no date, frequency or priority", () => {
    for (const entry of sitemap()) expect(Object.keys(entry)).toEqual(["url"]);
  });

  it("REQ-SEO-03 robots.txt allows every page and names the sitemap", () => {
    expect(robots()).toEqual({
      rules: { userAgent: "*", allow: "/" },
      sitemap: "https://t7sen.com/sitemap.xml",
    });
  });
});
