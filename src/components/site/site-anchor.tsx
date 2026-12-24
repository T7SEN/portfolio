"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  type AnchorHTMLAttributes,
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useSyncExternalStore,
} from "react";

import { calmStore } from "@/lib/calm-store";
import { drawnTier, navTypes } from "@/lib/nav-direction";
import { pageLeave } from "@/lib/page-leave";
import { tierStore } from "@/lib/tier-store";

import { isPagePath } from "./site-href";

export type SiteAnchorProps = Omit<
  AnchorHTMLAttributes<HTMLAnchorElement>,
  "href"
> & {
  href: string;
};

const NavTypesContext = createContext<readonly string[] | null>(null);

/**
 * Every link inside sends these types in place of its own: the menu's,
 * whose moves the pages do not animate (MENU_MOVE, D-227).
 */
export function NavTypesOverride({
  types,
  children,
}: {
  types: readonly string[];
  children: ReactNode;
}) {
  return (
    <NavTypesContext.Provider value={types}>
      {children}
    </NavTypesContext.Provider>
  );
}

/**
 * The transition types for a move from the page on screen to href
 * (REQ-MOT-01, REQ-MOT-02): its direction, and for a study how it opens or
 * closes. They follow the tier and calm, so a link drawn before the field
 * reports still opens its study the right way. Inside NavTypesOverride, the
 * override's.
 */
export function useNavTypes(href: string): string[] {
  const forced = useContext(NavTypesContext);
  const pathname = usePathname();
  const tierState = useSyncExternalStore(
    tierStore.subscribe,
    tierStore.getSnapshot,
    tierStore.getServerSnapshot,
  );
  const tier = drawnTier(tierState);
  const { calm } = useSyncExternalStore(
    calmStore.subscribe,
    calmStore.getSnapshot,
    calmStore.getServerSnapshot,
  );
  return useMemo(
    () => (forced ? [...forced] : navTypes(pathname, href, { tier, calm })),
    [forced, pathname, href, tier, calm],
  );
}

function PageLink({ href, ...rest }: SiteAnchorProps) {
  const types = useNavTypes(href);
  return (
    <Link
      href={href}
      transitionTypes={types}
      onNavigate={() => pageLeave.begin(href)}
      {...rest}
    />
  );
}

// Pages of this site go through next/link, so moving between them keeps the
// one canvas alive (REQ-ENG-01) and carries the move's transition types.
// Fragments and other sites are plain anchors in the same tab.
export function SiteAnchor({ href, ...rest }: SiteAnchorProps) {
  if (isPagePath(href)) return <PageLink href={href} {...rest} />;
  return <a href={href} {...rest} />;
}
