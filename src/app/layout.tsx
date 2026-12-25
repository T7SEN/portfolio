import type { Metadata, Viewport } from "next";

import { AnalyticsIsland } from "@/components/consent/analytics-island";
import { ConsentCard } from "@/components/consent/consent-card";
import { CarryIsland } from "@/components/engine/carry-island";
import { EngineHost } from "@/components/engine/engine-host";
import { InterfaceKeys } from "@/components/interface/interface-keys";
import { Overlays } from "@/components/interface/overlays";
import { LoaderCover } from "@/components/loader/loader-cover";
import {
  LOADER_NOSCRIPT,
  LOADER_SCRIPT,
} from "@/components/loader/loader-script";
import { PageReveals } from "@/components/motion/page-reveals";
import { ScrollRail } from "@/components/motion/scroll-rail";
import { SmoothScroll } from "@/components/motion/smooth-scroll";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { SkipLink } from "@/components/site/skip-link";
import { InterfaceTicks } from "@/components/sound/interface-ticks";
import { headlines } from "@/content/hero";
import { site } from "@/content/site";
import { pageTitle, SITE_URL } from "@/lib/page-metadata";
import { JsonLd, personData } from "@/lib/structured-data";
import { colors } from "@/tokens/colors";

import { fontVariables } from "./fonts";
import "./globals.css";

// Arabic in R2 changes these two values, not the markup (REQ-I18N-02).
const LOCALE = { lang: "en", dir: "ltr" } as const satisfies {
  lang: string;
  dir: "ltr" | "rtl";
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // Every page sets its whole title (pageMetadata). The template names the
  // ones with no address of their own, such as Page not found.
  title: { default: site.name, template: pageTitle("%s") },
  // The tier 3 line: true for every visitor, whatever their device draws.
  description: headlines.still,
};

export const viewport: Viewport = {
  colorScheme: "dark",
  themeColor: colors.void,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The loader's inline script marks the html element before React
    // hydrates, so React keeps those attributes as they are.
    <html
      lang={LOCALE.lang}
      dir={LOCALE.dir}
      className={fontVariables}
      suppressHydrationWarning
    >
      <head>
        {/* Runs while the page is parsed, before the first paint: it
            decides whether the home page's loader shows on this load. */}
        <script dangerouslySetInnerHTML={{ __html: LOADER_SCRIPT }} />
        <noscript dangerouslySetInnerHTML={{ __html: LOADER_NOSCRIPT }} />
        {/* Who the site belongs to, for search engines (REQ-SEO-04). */}
        <JsonLd data={personData()} />
      </head>
      <body className="flex min-h-dvh flex-col bg-void font-sans text-body text-text antialiased">
        {/* First in body, so the browser never paints the hero before it,
            and every element after it can be made inert while it is up. It
            holds no Tab stop. */}
        <LoaderCover />
        <SkipLink />
        {/* The analytics notice: nothing in the static HTML but an empty
            status region, and a card fixed to the screen's foot once the
            browser's state is read. After the skip link, so that stays the
            first focus stop and the card's buttons come before the bar. */}
        <ConsentCard />
        <SiteHeader />
        {/* Focusable so the skip link moves focus here, not only the scroll
            position; it is not a control, so it shows no ring. */}
        <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
          {children}
        </main>
        <SiteFooter />
        {/* After everything that takes focus, so the skip link stays the
            first focus stop. It is mounted once here and never recreated on
            navigation. */}
        <EngineHost />
        {/* Renders nothing. On a study page opened from home, it measures
            the title and picture the field re-forms into. */}
        <CarryIsland />
        {/* Renders nothing. Mounted once, so Lenis lives across routes. */}
        <SmoothScroll />
        {/* Renders nothing. Reads the route: every page but the home page
            reveals its titles and blocks below the first screen. */}
        <PageReveals />
        {/* Renders nothing. On a fine pointer, the site's own scrollbar,
            started after first content and kept across routes. */}
        <ScrollRail />
        {/* Ctrl K and the typed eggs; renders only the polite status that
            says why an egg did not play. Then the menu and the
            palette, each loaded on its first open and portalled into body,
            so neither is ever a Tab stop before it opens. */}
        <InterfaceKeys />
        <Overlays />
        {/* The interface sounds on every press, dialog and hover; renders
            nothing, and plays nothing until the visitor turns them on. */}
        <InterfaceTicks />
        {/* Analytics, asked for only after first content and only while
            the visitor has not turned them off; renders nothing. */}
        <AnalyticsIsland />
      </body>
    </html>
  );
}
