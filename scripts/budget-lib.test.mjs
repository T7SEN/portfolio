// @vitest-environment node
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ANALYTICS_LIBRARIES,
  DEFERRED_LIBRARIES,
  ENGINE_ENTRY,
  ENGINE_MARKER,
  FIRST_LOAD_LIMIT_BYTES,
  FORM_LIBRARIES,
  FORM_ROUTES,
  MOTION_LIBRARIES,
  OVERLAY_LIBRARIES,
  POSTHOG,
  SECRET_NAMES,
  SKY_CATALOGUE,
  SOUND,
  SOUND_FILE_LIMIT_BYTES,
  SOUND_LIMIT_BYTES,
  chunkFiles,
  engineChunkBytes,
  findDeferredLibraries,
  findSecretNames,
  firstLoadBreaches,
  firstLoadScripts,
  gzipBytes,
  htmlPathFor,
  missingDeferred,
  pageRoutes,
  payloadFailures,
  secretNameFailures,
  soundCheck,
  soundFileCheck,
  SOUND_FILES_DIR,
  soundFilesNamed,
  prerenderedFiles,
  staticFilePath,
  staticFiles,
  TURNSTILE_LOADER,
  TURNSTILE_SIGNATURE,
  unprerenderedPages,
} from "./budget-lib.mjs";
import { exampleNames } from "./env-lib.mjs";

const read = (path) => readFileSync(`node_modules/${path}`, "utf8");

describe("first-load scripts", () => {
  it("REQ-PERF-04 lists module scripts once, in order, and skips nomodule polyfills", () => {
    const html = [
      '<script src="/_next/static/chunks/a.js" async=""></script>',
      "<script>self.__next_f=[]</script>",
      '<script src="/_next/static/chunks/polyfill.js" noModule=""></script>',
      '<script src="/_next/static/chunks/b.js" async=""></script>',
      '<script src="/_next/static/chunks/a.js" async=""></script>',
    ].join("");
    expect(firstLoadScripts(html)).toEqual([
      "/_next/static/chunks/a.js",
      "/_next/static/chunks/b.js",
    ]);
  });

  it("REQ-PERF-04 maps script URLs to build files without query strings", () => {
    expect(staticFilePath("/_next/static/chunks/a.js")).toBe("chunks/a.js");
    expect(staticFilePath("/_next/static/chunks/a.js?dpl=dpl_123")).toBe(
      "chunks/a.js",
    );
    expect(staticFilePath("/_next/static/chunks/%5Bslug%5D-a.js")).toBe(
      "chunks/[slug]-a.js",
    );
    expect(
      staticFilePath("https://challenges.cloudflare.com/turnstile/v0/api.js"),
    ).toBeNull();
  });

  it("REQ-PERF-04 measures gzip size, not raw size", () => {
    const repeated = "a".repeat(10_000);
    expect(gzipBytes(repeated)).toBeLessThan(200);
    expect(FIRST_LOAD_LIMIT_BYTES).toBe(204_800);
  });
});

describe("deferred library signatures", () => {
  it.each([
    ["three/build/three.core.js", "three.js"],
    ["three/build/three.webgpu.js", "three.js"],
    ["gsap/dist/gsap.min.js", "GSAP"],
    ["gsap/gsap-core.js", "GSAP"],
    ["gsap/dist/ScrollTrigger.min.js", "ScrollTrigger"],
    ["gsap/dist/SplitText.min.js", "SplitText"],
    ["gsap/SplitText.js", "SplitText"],
    ["lenis/dist/lenis.mjs", "Lenis"],
    ["posthog-js/dist/module.js", "PostHog"],
    ["posthog-js/dist/module.no-external.js", "PostHog"],
    ["posthog-js/dist/posthog-recorder.js", "PostHog"],
    ["@radix-ui/react-dialog/dist/index.mjs", "Radix Dialog"],
    ["cmdk/dist/index.mjs", "cmdk"],
  ])("REQ-PERF-04 finds %s as %s", (path, name) => {
    expect(findDeferredLibraries(read(path))).toContain(name);
  });

  it("REQ-PERF-04 finds ScrollTrigger in the module build the bundler takes", () => {
    expect(findDeferredLibraries(read("gsap/ScrollTrigger.js"))).toContain(
      "ScrollTrigger",
    );
  });

  it("REQ-PERF-04 does not take app code that names a loaded plugin for the plugin", () => {
    // Minified app code that destructures the plugins from a dynamic import.
    expect(
      findDeferredLibraries(
        "let{gsap:t,ScrollTrigger:r,SplitText:n}=await e;r.update()",
      ),
    ).toEqual([]);
  });

  it("REQ-PERF-04 does not take app code that registers ScrollTrigger for the plugin", () => {
    expect(
      findDeferredLibraries("gsap.registerPlugin(ScrollTrigger);"),
    ).toEqual([]);
    expect(
      findDeferredLibraries(readFileSync("src/lib/load-motion.ts", "utf8")),
    ).toEqual([]);
  });

  it("REQ-PERF-04 finds nothing in React DOM, which may load first", () => {
    expect(
      findDeferredLibraries(
        read("react-dom/cjs/react-dom-client.production.js"),
      ),
    ).toEqual([]);
  });
});

describe("libraries loaded after first content", () => {
  it("REQ-PERF-04 names every library the motion loader imports", () => {
    const loader = readFileSync("src/lib/load-motion.ts", "utf8");
    for (const specifier of [
      "gsap",
      "gsap/ScrollTrigger",
      "gsap/SplitText",
      "lenis",
    ]) {
      expect(loader).toContain(`import("${specifier}")`);
    }
    expect(MOTION_LIBRARIES).toEqual([
      "GSAP",
      "ScrollTrigger",
      "SplitText",
      "Lenis",
    ]);
    const known = DEFERRED_LIBRARIES.map(({ name }) => name);
    for (const name of MOTION_LIBRARIES) expect(known).toContain(name);
  });

  it("REQ-PERF-04 names the expected libraries no chunk was detected as", () => {
    const chunks = [
      { libraries: ["GSAP", "ScrollTrigger"] },
      { libraries: [] },
      { libraries: ["Lenis"] },
    ];
    expect(missingDeferred(chunks, MOTION_LIBRARIES)).toEqual(["SplitText"]);
    expect(missingDeferred([], MOTION_LIBRARIES)).toEqual(MOTION_LIBRARIES);
    expect(
      missingDeferred(
        [...chunks, { libraries: ["SplitText"] }],
        MOTION_LIBRARIES,
      ),
    ).toEqual([]);
  });

  it("REQ-PERF-04 detects each motion library in the module build the bundler takes", () => {
    const builds = {
      GSAP: "gsap/gsap-core.js",
      ScrollTrigger: "gsap/ScrollTrigger.js",
      SplitText: "gsap/SplitText.js",
      Lenis: "lenis/dist/lenis.mjs",
    };
    const chunksWithout = (left) =>
      Object.entries(builds)
        .filter(([name]) => name !== left)
        .map(([, path]) => ({ libraries: findDeferredLibraries(read(path)) }));
    expect(missingDeferred(chunksWithout(null), MOTION_LIBRARIES)).toEqual([]);
    expect(
      missingDeferred(chunksWithout("ScrollTrigger"), MOTION_LIBRARIES),
    ).toEqual(["ScrollTrigger"]);
  });
});

describe("libraries loaded on a dialog's first open", () => {
  it("REQ-PERF-04 names the menu's and the palette's libraries, each found in its package and missed when its chunk is gone", () => {
    const overlays = readFileSync(
      "src/components/interface/overlays.tsx",
      "utf8",
    );
    expect(overlays).toContain('import("./menu-dialog")');
    expect(overlays).toContain('import("./palette-dialog")');
    expect(OVERLAY_LIBRARIES).toEqual(["Radix Dialog", "cmdk"]);
    const known = DEFERRED_LIBRARIES.map(({ name }) => name);
    for (const name of OVERLAY_LIBRARIES) expect(known).toContain(name);
    const builds = {
      "Radix Dialog": "@radix-ui/react-dialog/dist/index.mjs",
      cmdk: "cmdk/dist/index.mjs",
    };
    const chunksWithout = (left) =>
      Object.entries(builds)
        .filter(([name]) => name !== left)
        .map(([, path]) => ({ libraries: findDeferredLibraries(read(path)) }));
    expect(missingDeferred(chunksWithout(null), OVERLAY_LIBRARIES)).toEqual([]);
    expect(missingDeferred(chunksWithout("cmdk"), OVERLAY_LIBRARIES)).toEqual([
      "cmdk",
    ]);
  });
});

describe("analytics loaded after first content", () => {
  const LOADER = "src/lib/analytics/load-analytics.ts";

  it("REQ-PRIV-02 names the library the analytics loader imports, found in each entry it takes and missed when its chunk is gone", () => {
    const loader = readFileSync(LOADER, "utf8");
    const entries = [
      "posthog-js/dist/module.no-external",
      "posthog-js/dist/posthog-recorder",
    ];
    for (const entry of entries) {
      expect(loader).toContain(`import("${entry}")`);
      // Each entry alone is detected, so a build that splits them still
      // counts both.
      expect(findDeferredLibraries(read(`${entry}.js`))).toEqual([POSTHOG]);
    }
    expect(ANALYTICS_LIBRARIES).toEqual([POSTHOG]);
    expect(DEFERRED_LIBRARIES.map(({ name }) => name)).toContain(POSTHOG);
    expect(
      missingDeferred([{ libraries: [POSTHOG] }], ANALYTICS_LIBRARIES),
    ).toEqual([]);
    expect(
      missingDeferred([{ libraries: ["GSAP"] }], ANALYTICS_LIBRARIES),
    ).toEqual([POSTHOG]);
  });

  it("REQ-PRIV-02 finds PostHog by the names it writes, which survive minification", () => {
    expect(
      findDeferredLibraries('t.getElementById("__POSTHOG_TOOLBAR__")'),
    ).toEqual([POSTHOG]);
    expect(
      findDeferredLibraries(
        "e.__PosthogExtensions__=e.__PosthogExtensions__||{}",
      ),
    ).toEqual([POSTHOG]);
  });

  it("REQ-PRIV-02 does not take the analytics code every page loads for the library", () => {
    // The loader holds the package's name in its import specifiers, which a
    // build replaces with chunk numbers, so the name is not a signature.
    for (const path of [
      LOADER,
      "src/lib/analytics/consent-store.ts",
      "src/lib/analytics/engine-events.ts",
      "src/lib/analytics/public-env.ts",
      "src/lib/analytics/browser-family.ts",
      "src/content/consent.ts",
      "src/content/privacy.ts",
      "src/lib/security-headers.ts",
    ]) {
      expect(findDeferredLibraries(readFileSync(path, "utf8")), path).toEqual(
        [],
      );
    }
  });
});

describe("Turnstile's script", () => {
  it("REQ-FORM-02 REQ-PERF-04 finds the code that adds Turnstile's script, however it writes the host", () => {
    expect(TURNSTILE_SIGNATURE).toBe("/turnstile/v0/api.js");
    expect(
      findDeferredLibraries(
        'n.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",n.async=!0',
      ),
    ).toEqual([TURNSTILE_LOADER]);
    expect(
      findDeferredLibraries("n.src=`${o}/turnstile/v0/api.js?render=explicit`"),
    ).toEqual([TURNSTILE_LOADER]);
    expect(FORM_LIBRARIES).toEqual([TURNSTILE_LOADER]);
    expect(DEFERRED_LIBRARIES.map(({ name }) => name)).toContain(
      TURNSTILE_LOADER,
    );
    expect(missingDeferred([{ libraries: [POSTHOG] }], FORM_LIBRARIES)).toEqual(
      [TURNSTILE_LOADER],
    );
  });

  it("REQ-FORM-02 REQ-PERF-04 does not take the policy's host, the server's check or the form's words for the loader", () => {
    expect(
      findDeferredLibraries(
        "\"script-src 'self' https://challenges.cloudflare.com\"",
      ),
    ).toEqual([]);
    for (const path of [
      "src/lib/security-headers.ts",
      "src/lib/contact/turnstile.ts",
      "src/lib/contact/contact-shape.ts",
      "src/content/contact-form.ts",
      "src/content/privacy.ts",
    ]) {
      expect(findDeferredLibraries(readFileSync(path, "utf8")), path).toEqual(
        [],
      );
    }
  });

  it("REQ-FORM-02 REQ-PERF-04 allows the form's loader in the first load of the form's two routes and of no other", () => {
    expect(FORM_ROUTES).toEqual(["/", "/contact"]);
    for (const route of FORM_ROUTES) {
      expect(firstLoadBreaches(route, [TURNSTILE_LOADER])).toEqual([]);
      // Every other library still fails there.
      expect(
        firstLoadBreaches(route, [POSTHOG, TURNSTILE_LOADER, "three.js"]),
      ).toEqual([POSTHOG, "three.js"]);
    }
    for (const route of ["/about", "/privacy", "/work", "/work/making-of"]) {
      expect(firstLoadBreaches(route, [TURNSTILE_LOADER])).toEqual([
        TURNSTILE_LOADER,
      ]);
    }
    expect(firstLoadBreaches("/", [])).toEqual([]);
    // The two pages that render the form are those two routes.
    for (const page of [
      "src/components/home/contact-section.tsx",
      "src/app/contact/page.tsx",
    ]) {
      expect(readFileSync(page, "utf8"), page).toContain("<ContactForm");
    }
  });

  // The form's loader is written in the same phase; from then on its source
  // must hold the signature, or the route check would find nothing.
  const LOADER = "src/components/contact/load-turnstile.ts";
  it.skipIf(!existsSync(LOADER))(
    "REQ-FORM-02 REQ-PERF-04 finds the loader in the form's own source",
    () => {
      expect(findDeferredLibraries(readFileSync(LOADER, "utf8"))).toEqual([
        TURNSTILE_LOADER,
      ]);
    },
  );
});

describe("secret names in client files", () => {
  it("REQ-FORM-01 REQ-SEC-01 lists every server-only name of .env.example and no public one", () => {
    const names = exampleNames(readFileSync(".env.example", "utf8"));
    expect(SECRET_NAMES).toEqual(
      names.filter((name) => !name.startsWith("NEXT_PUBLIC_")),
    );
    expect(SECRET_NAMES).toEqual([
      "RESEND_API_KEY",
      "TURNSTILE_SECRET_KEY",
      "CONTACT_TO_EMAIL",
      "CONTACT_FROM_EMAIL",
    ]);
  });

  it("REQ-FORM-01 finds each name in minified code, as a string or a property, in text or bytes", () => {
    expect(findSecretNames('let t=process.env.RESEND_API_KEY??""')).toEqual([
      "RESEND_API_KEY",
    ]);
    expect(
      findSecretNames(
        'e.s(["CONTACT_ENV_NAMES",0,["RESEND_API_KEY","TURNSTILE_SECRET_KEY","CONTACT_TO_EMAIL","CONTACT_FROM_EMAIL","NEXT_PUBLIC_TURNSTILE_SITE_KEY"]])',
      ),
    ).toEqual(SECRET_NAMES);
    expect(
      findSecretNames(
        Buffer.from("a.TURNSTILE_SECRET_KEY,a.CONTACT_FROM_EMAIL"),
      ),
    ).toEqual(["TURNSTILE_SECRET_KEY", "CONTACT_FROM_EMAIL"]);
  });

  it("REQ-FORM-01 finds none in the public names or in the code the form shares with the handler", () => {
    expect(
      findSecretNames(
        "process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,process.env.NEXT_PUBLIC_POSTHOG_KEY,process.env.NEXT_PUBLIC_POSTHOG_HOST",
      ),
    ).toEqual([]);
    for (const path of [
      "src/lib/contact/contact-shape.ts",
      "src/content/contact-form.ts",
      "src/content/privacy.ts",
      "src/lib/analytics/public-env.ts",
    ]) {
      expect(findSecretNames(readFileSync(path, "utf8")), path).toEqual([]);
    }
  });

  it("REQ-FORM-01 finds them in the server's env module, which must never be bundled for the browser", () => {
    expect(findSecretNames(readFileSync("src/lib/env.ts", "utf8"))).toEqual(
      SECRET_NAMES,
    );
  });

  it("REQ-FORM-01 fails once for each client file that holds a name, and when there was nothing to scan", () => {
    expect(
      secretNameFailures([
        { path: "chunks/a.js", names: [] },
        { path: "chunks/b.js", names: ["RESEND_API_KEY"] },
        {
          path: "chunks/c.js",
          names: ["CONTACT_TO_EMAIL", "CONTACT_FROM_EMAIL"],
        },
      ]),
    ).toEqual([
      "client file chunks/b.js holds the secret name RESEND_API_KEY",
      "client file chunks/c.js holds the secret names CONTACT_TO_EMAIL, CONTACT_FROM_EMAIL",
    ]);
    expect(secretNameFailures([{ path: "chunks/a.js", names: [] }])).toEqual(
      [],
    );
    expect(secretNameFailures([])).toEqual([
      "no client file was found to scan for secret names",
    ]);
  });

  it("REQ-FORM-01 scans every file a browser can download, whatever its type or depth", () => {
    const dir = mkdtempSync(join(tmpdir(), "static-"));
    try {
      mkdirSync(join(dir, "chunks", "deeper"), { recursive: true });
      mkdirSync(join(dir, "media"));
      writeFileSync(join(dir, "chunks", "a.js"), "");
      writeFileSync(join(dir, "chunks", "a.js.map"), "");
      writeFileSync(join(dir, "chunks", "deeper", "b.css"), "");
      writeFileSync(join(dir, "media", "font.woff2"), "");
      writeFileSync(join(dir, "manifest.json"), "");
      const found = staticFiles(dir)
        .map((path) => relative(dir, path).split(sep).join("/"))
        .sort();
      expect(found).toEqual([
        "chunks/a.js",
        "chunks/a.js.map",
        "chunks/deeper/b.css",
        "manifest.json",
        "media/font.woff2",
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("REQ-FORM-01 also scans the prerendered pages and payloads the server sends, and not its code", () => {
    const dir = mkdtempSync(join(tmpdir(), "server-app-"));
    try {
      mkdirSync(join(dir, "index.segments"));
      mkdirSync(join(dir, "work"));
      writeFileSync(join(dir, "index.html"), "");
      writeFileSync(join(dir, "index.rsc"), "");
      writeFileSync(join(dir, "index.meta"), "");
      writeFileSync(join(dir, "index.segments", "__PAGE__.segment.rsc"), "");
      writeFileSync(join(dir, "icon.svg.body"), "");
      writeFileSync(join(dir, "page.js"), "");
      writeFileSync(join(dir, "work", "coup-online.html"), "");
      const found = prerenderedFiles(dir)
        .map((path) => relative(dir, path).split(sep).join("/"))
        .sort();
      expect(found).toEqual([
        "icon.svg.body",
        "index.html",
        "index.rsc",
        "index.segments/__PAGE__.segment.rsc",
        "work/coup-online.html",
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("engine entry", () => {
  it("REQ-PERF-04 REQ-PERF-05 finds the engine entry by the string the controller writes on its canvas", () => {
    expect(readFileSync("src/engine/controller.ts", "utf8")).toContain(
      `const CANVAS_MARK = "${ENGINE_MARKER}";`,
    );
    expect(
      findDeferredLibraries(`n.dataset.engine="${ENGINE_MARKER}"`),
    ).toEqual([ENGINE_ENTRY]);
  });

  it("REQ-PERF-05 counts three.js chunks and entry chunks apart and flags a chunk that holds both", () => {
    expect(
      engineChunkBytes([
        { bytes: 300, libraries: ["three.js"] },
        { bytes: 200, libraries: ["three.js"] },
        { bytes: 7, libraries: [ENGINE_ENTRY] },
        { bytes: 90, libraries: ["GSAP"] },
        { bytes: 50, libraries: [] },
      ]),
    ).toEqual({
      three: { count: 2, bytes: 500 },
      entry: { count: 1, bytes: 7 },
      sky: { count: 0, bytes: 0 },
      shared: 0,
      skyShared: 0,
    });
    expect(
      engineChunkBytes([{ bytes: 300, libraries: ["three.js", ENGINE_ENTRY] }]),
    ).toEqual({
      three: { count: 1, bytes: 300 },
      entry: { count: 0, bytes: 0 },
      sky: { count: 0, bytes: 0 },
      shared: 1,
      skyShared: 0,
    });
  });

  it("REQ-PERF-05 D-146 finds the sky catalogue by its data alone, counts its chunk for every tier and flags one that holds three.js", () => {
    expect(
      findDeferredLibraries(
        'e.s(["SKY_CONSTELLATIONS",0,["And","Ant","Aps","Aql","Aqr"]])',
      ),
    ).toEqual([SKY_CATALOGUE]);
    // App code that reads the list by name is not the data.
    expect(findDeferredLibraries("t.SKY_CONSTELLATIONS[e]")).toEqual([]);
    expect(
      engineChunkBytes([
        { bytes: 20, libraries: [SKY_CATALOGUE] },
        { bytes: 7, libraries: [ENGINE_ENTRY] },
      ]),
    ).toEqual({
      three: { count: 0, bytes: 0 },
      entry: { count: 1, bytes: 7 },
      sky: { count: 1, bytes: 20 },
      shared: 0,
      skyShared: 0,
    });
    expect(
      engineChunkBytes([{ bytes: 300, libraries: ["three.js", SKY_CATALOGUE] }])
        .skyShared,
    ).toBe(1);
  });
});

describe("routes", () => {
  it("REQ-PERF-04 takes pages from the app path manifest and skips route handlers", () => {
    expect(
      pageRoutes({
        "/page": "/",
        "/work/[slug]/page": "/work/[slug]",
        "/api/contact/route": "/api/contact",
      }),
    ).toEqual(["/", "/work/[slug]"]);
  });

  it("REQ-PERF-04 reports a page with no prerendered output", () => {
    expect(
      unprerenderedPages(["/", "/work/[slug]", "/contact"], {
        "/": { srcRoute: "/" },
        "/work/coup-online": { srcRoute: "/work/[slug]" },
      }),
    ).toEqual(["/contact"]);
  });

  it("REQ-PERF-04 maps routes to prerendered HTML files", () => {
    expect(htmlPathFor("/")).toBe("server/app/index.html");
    expect(htmlPathFor("/work/coup-online")).toBe(
      "server/app/work/coup-online.html",
    );
  });
});

describe("built chunks", () => {
  it("REQ-PERF-05 lists chunks in subfolders as well as at the top level", () => {
    const dir = mkdtempSync(join(tmpdir(), "chunks-"));
    try {
      mkdirSync(join(dir, "nested", "deeper"), { recursive: true });
      writeFileSync(join(dir, "a.js"), "");
      writeFileSync(join(dir, "nested", "b.js"), "");
      writeFileSync(join(dir, "nested", "deeper", "c.js"), "");
      writeFileSync(join(dir, "style.css"), "");
      mkdirSync(join(dir, "folder.js"));
      const found = chunkFiles(dir)
        .map((path) => relative(dir, path).split(sep).join("/"))
        .sort();
      expect(found).toEqual(["a.js", "nested/b.js", "nested/deeper/c.js"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("3D payload", () => {
  const sizes = {
    "public/a.bin": 2 * 1024 * 1024,
    "public/b.bin": 2 * 1024 * 1024,
  };
  const sizeOf = (file) => sizes[file] ?? null;

  it("REQ-PERF-05 passes payloads inside their device limit", () => {
    const result = payloadFailures(
      {
        payloads: [
          {
            tier: 1,
            device: "desktop",
            files: ["public/a.bin", "public/b.bin"],
          },
        ],
      },
      sizeOf,
    );
    expect(result.failures).toEqual([]);
    expect(result.totals[0]?.bytes).toBe(4 * 1024 * 1024);
  });

  it("REQ-PERF-05 fails a phone payload over 3 MB, a missing file and an unknown device", () => {
    const result = payloadFailures(
      {
        payloads: [
          { tier: 2, device: "phone", files: ["public/a.bin", "public/b.bin"] },
          { tier: 2, device: "tablet", files: [] },
          { tier: 1, device: "desktop", files: ["public/missing.bin"] },
        ],
      },
      sizeOf,
    );
    expect(result.failures).toHaveLength(3);
  });

  it("REQ-PERF-05 fails an empty manifest", () => {
    expect(payloadFailures({}, sizeOf).failures).toHaveLength(1);
  });

  it("REQ-PERF-05 adds the built three.js chunks to tiers 1 and 2 only", () => {
    const engineJs = 500 * 1024;
    const result = payloadFailures(
      {
        payloads: [
          { tier: 1, device: "desktop", files: ["public/a.bin"] },
          { tier: 2, device: "phone", files: ["public/a.bin"] },
          { tier: 3, device: "phone", files: ["public/a.bin"] },
        ],
      },
      sizeOf,
      engineJs,
    );
    expect(result.totals.map((total) => total.bytes)).toEqual([
      2 * 1024 * 1024 + engineJs,
      2 * 1024 * 1024 + engineJs,
      2 * 1024 * 1024,
    ]);
  });

  it("REQ-PERF-05 adds the engine entry chunks to every tier", () => {
    const engineJs = 500 * 1024;
    const entryJs = 3 * 1024;
    const result = payloadFailures(
      {
        payloads: [
          { tier: 1, device: "desktop", files: [] },
          { tier: 2, device: "phone", files: [] },
          { tier: 3, device: "phone", files: ["public/a.bin"] },
        ],
      },
      sizeOf,
      engineJs,
      entryJs,
    );
    expect(result.failures).toEqual([]);
    expect(result.totals.map((total) => total.bytes)).toEqual([
      engineJs + entryJs,
      engineJs + entryJs,
      2 * 1024 * 1024 + entryJs,
    ]);
  });

  it("REQ-PERF-05 D-146 adds the sky catalogue's chunks to every tier", () => {
    const engineJs = 500 * 1024;
    const entryJs = 3 * 1024;
    const skyJs = 20 * 1024;
    const result = payloadFailures(
      {
        payloads: [
          { tier: 1, device: "desktop", files: [] },
          { tier: 3, device: "phone", files: [] },
        ],
      },
      sizeOf,
      engineJs,
      entryJs,
      skyJs,
    );
    expect(result.totals.map((total) => total.bytes)).toEqual([
      engineJs + entryJs + skyJs,
      entryJs + skyJs,
    ]);
  });
});

describe("sound", () => {
  const source = (path) => readFileSync(path, "utf8");

  it("REQ-SND-01 REQ-PERF-04 finds the sound by the output chain in voices.ts", () => {
    expect(
      findDeferredLibraries(source("src/components/sound/voices.ts")),
    ).toEqual([SOUND]);
    // Minified, the calls keep their method names.
    expect(
      findDeferredLibraries(
        "const l=e.createDynamicsCompressor(),a=e.createAnalyser()",
      ),
    ).toEqual([SOUND]);
  });

  it("REQ-SND-01 REQ-PERF-04 does not take the code every page loads for the sound", () => {
    for (const path of [
      "src/lib/sound-store.ts",
      "src/lib/sound-choice.ts",
      "src/lib/sound-panel-store.ts",
      "src/components/sound/sound-session.ts",
      "src/components/sound/sound-toggle.tsx",
      "src/components/sound/sound-panel.tsx",
      "src/components/sound/interface-ticks.tsx",
      "src/components/sound/sound-hint.tsx",
      "src/components/sound/hint-moment.ts",
      "src/components/sound/levels.ts",
      "src/components/sound/spectrum-bars.ts",
      "src/components/sound/waveform-cluster.tsx",
      "src/content/sound.ts",
    ]) {
      expect(findDeferredLibraries(source(path))).toEqual([]);
    }
  });

  it("REQ-SND-01 REQ-PERF-04 finds no sound in three.js, React DOM or the other deferred libraries", () => {
    for (const path of [
      "three/build/three.core.js",
      "three/build/three.webgpu.js",
      "react-dom/cjs/react-dom-client.production.js",
      "gsap/dist/gsap.min.js",
      "lenis/dist/lenis.mjs",
      "posthog-js/dist/module.js",
      "cmdk/dist/index.mjs",
      "@radix-ui/react-dialog/dist/index.mjs",
    ]) {
      expect(findDeferredLibraries(read(path))).not.toContain(SOUND);
    }
  });

  it("REQ-SND-01 the sound's own limit is 15 KB gzip [T7SEN, 9 Nov 2026]", () => {
    expect(SOUND_LIMIT_BYTES).toBe(15 * 1024);
  });

  it("REQ-SND-01 each of the bed's recordings has a limit of 600 KB [T7SEN, 16 Nov 2026], and the largest is what a visitor downloads (D-179)", () => {
    expect(SOUND_FILE_LIMIT_BYTES).toBe(600 * 1024);
    const result = soundFileCheck([
      { name: "bed.webm", bytes: 392_767 },
      { name: "bed.m4a", bytes: 552_595 },
    ]);
    expect(result).toEqual({
      count: 2,
      largest: 552_595,
      limit: SOUND_FILE_LIMIT_BYTES,
      failures: [],
    });
    expect(
      soundFileCheck([{ name: "bed.m4a", bytes: SOUND_FILE_LIMIT_BYTES }])
        .failures,
    ).toEqual([]);
    expect(
      soundFileCheck([{ name: "bed.m4a", bytes: SOUND_FILE_LIMIT_BYTES + 1 }])
        .failures,
    ).toEqual([
      "sound file bed.m4a 600.0 KB is over its own limit of 600.0 KB",
    ]);
    // Nothing named and nothing there: no recording to measure.
    expect(soundFileCheck([])).toEqual({
      count: 0,
      largest: 0,
      limit: SOUND_FILE_LIMIT_BYTES,
      failures: [],
    });
  });

  it("REQ-SND-01 a recording the sound's code fetches that is missing fails, a folder gone or a file renamed alike; one there passes (D-180)", () => {
    const named = ["bed.webm", "bed.m4a"];
    expect(soundFileCheck([], named).failures).toEqual([
      `sound file bed.webm is fetched by the sound's code but missing from ${SOUND_FILES_DIR}`,
      `sound file bed.m4a is fetched by the sound's code but missing from ${SOUND_FILES_DIR}`,
    ]);
    expect(
      soundFileCheck(
        [
          { name: "bed.webm", bytes: 1 },
          { name: "old.m4a", bytes: 1 },
        ],
        named,
      ).failures,
    ).toEqual([
      `sound file bed.m4a is fetched by the sound's code but missing from ${SOUND_FILES_DIR}`,
    ]);
    expect(
      soundFileCheck(
        [
          { name: "bed.webm", bytes: 1 },
          { name: "bed.m4a", bytes: 1 },
        ],
        named,
      ).failures,
    ).toEqual([]);
  });

  it("REQ-SND-01 reads the recordings' file names from the sound's source, each once", () => {
    expect(
      soundFilesNamed(
        [
          'files: [{ url: "/sound/rain-at-sea.webm" },',
          "{ url: '/sound/rain-at-sea.m4a' }, { url: `/sound/rain-at-sea.webm` }]",
          'const other = "/still/field.webp";',
        ].join("\n"),
      ),
    ).toEqual(["rain-at-sea.webm", "rain-at-sea.m4a"]);
    expect(soundFilesNamed("")).toEqual([]);
  });

  it("REQ-SND-01 sums the sound chunks and passes them under the limit", () => {
    const result = soundCheck(
      [
        { bytes: 6000, libraries: [SOUND] },
        { bytes: 3000, libraries: [SOUND] },
        { bytes: 90_000, libraries: ["three.js"] },
        { bytes: 50, libraries: [] },
      ],
      true,
    );
    expect(result).toEqual({
      count: 2,
      bytes: 9000,
      limit: SOUND_LIMIT_BYTES,
      failures: [],
    });
  });

  it("REQ-SND-01 fails sound code over its own limit", () => {
    const result = soundCheck(
      [{ bytes: SOUND_LIMIT_BYTES + 1, libraries: [SOUND] }],
      true,
    );
    expect(result.failures).toEqual([
      "sound code 15.0 KB is over its own limit of 15.0 KB",
    ]);
    expect(
      soundCheck([{ bytes: SOUND_LIMIT_BYTES, libraries: [SOUND] }], true)
        .failures,
    ).toEqual([]);
  });

  it("REQ-SND-01 fails when the sound has code and no chunk is detected as sound, so a stale signature cannot pass", () => {
    expect(soundCheck([{ bytes: 10, libraries: [] }], true).failures).toEqual([
      "the sound has code but no built chunk is detected as sound, so its size is unmeasured",
    ]);
    expect(soundCheck([], false).failures).toEqual([]);
  });

  it("REQ-SND-01 REQ-PERF-04 a sound chunk in a first load is a deferred library found there", () => {
    expect(DEFERRED_LIBRARIES.map(({ name }) => name)).toContain(SOUND);
  });
});
