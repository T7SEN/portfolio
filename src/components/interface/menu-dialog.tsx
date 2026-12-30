"use client";

import * as Dialog from "@radix-ui/react-dialog";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  type CSSProperties,
  type MouseEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { useFinePointer } from "@/components/home/use-fine-pointer";
import { SoundToggle } from "@/components/sound/sound-toggle";
import { ArrowIcon } from "@/components/site/arrow-icon";
import { Badge } from "@/components/site/badge";
import { CalmToggle } from "@/components/site/calm-toggle";
import { BAR_STUCK } from "@/components/site/bar-marks";
import { cx, LINK_HOVER, RULE } from "@/components/site/class-names";
import { Container } from "@/components/site/container";
import { Label } from "@/components/site/label";
import {
  NavTypesOverride,
  SiteAnchor,
  useNavTypes,
} from "@/components/site/site-anchor";
import { isOnSite, isPagePath } from "@/components/site/site-href";
import { HomeLink } from "@/components/site/site-header";
import { LinkWords, TextLink } from "@/components/site/text-link";
import { LINK_PRESS } from "@/components/site/hover";
import { DotJoined } from "@/components/study/dot-joined";
import { menuCopy } from "@/content/menu";
import { site } from "@/content/site";
import type { StudySlug } from "@/content/types";
import { calmStore } from "@/lib/calm-store";
import { MENU_MOVE, pathOf } from "@/lib/nav-direction";
import { overlayStore } from "@/lib/overlay-store";
import { pageLeave } from "@/lib/page-leave";

import { MENU_CONTROL } from "./menu-button";
import { MenuCloseIcon } from "./menu-icons";
import { MENU_ROWS, type MenuRow, rowForPath } from "./menu-rows";
import { useShortcutKeys } from "./menu-shortcut";
import {
  canSweep,
  closeSweep,
  HOVER_HELD_ATTRIBUTE,
  isBarInPlace,
  MENU_COVER_ATTRIBUTE,
  MENU_STILL_ATTRIBUTE,
  MENU_STILL_MS,
  openSweep,
  type SweepHandle,
} from "./menu-sweep";
import {
  cssEase,
  EASE_OUT_EXPO,
  LEAVE_LIMIT_MS,
  MENU_CLOSE_HOLD_MS,
  PREVIEW,
} from "./menu-sweep-math";
import { PaletteButton } from "./palette-button";

// The faint dot lattice of the preview, in the edge token, strongest towards
// the inline end where the preview sits.
const LATTICE =
  "bg-[radial-gradient(circle,var(--color-edge)_1px,transparent_1.5px)] bg-size-[18px_18px]";

const STANDARD = "cubic-bezier(0.4, 0, 0.2, 1)";

// How the menu opens and closes (REQ-MOT-07, D-227). Radix keeps a closing
// menu mounted while a CSS animation runs, so a close holds for the length of
// the halftone's way back (menu-sweep.ts) and calm fades. data-sweep turns
// the menu's black off while the dots draw it; data-fade-in marks a menu
// that opened in calm, so calm turned on inside an open menu starts no fade;
// data-instant, set when the palette takes an open menu's place, closes it at
// once.
const MENU_MOTION = cx(
  "data-[sweep]:bg-transparent",
  "data-[state=closed]:[animation:menu-hold_var(--menu-hold)_linear_both]",
  "data-[fade-in=true]:data-[state=open]:[animation:menu-fade-in_200ms_ease-out]!",
  "calm:data-[state=closed]:[animation:menu-fade-out_150ms_ease-out_both]!",
  "data-[instant=true]:animate-none!",
);

/** The page's own bar, which the menu's stands over. */
const pageBar = (node: Element) =>
  node.ownerDocument.querySelector<HTMLElement>('header[data-part="site-bar"]');

const HOLD_NAME = "--menu-hold";
const HOLD = { [HOLD_NAME]: `${MENU_CLOSE_HOLD_MS}ms` } as CSSProperties;

const SETTLED = "data-settled";

/**
 * The overlay menu (REQ-NAV-03): a full-screen Radix dialog named Menu,
 * loaded on its first open (overlays.tsx) and opened and closed by the
 * overlay store. It repeats the bar with Close in Menu's place, lists every
 * study in study order with a preview of the one in hover or focus, then the
 * site's other pages. Focus moves in on open (to the current study's row, or
 * the first), stays inside while open (Radix's focus scope, trapped and
 * looping), and goes back on close to where it was when the menu opened.
 * It opens as a halftone out of Menu and closes back into it (D-227),
 * fading in calm mode and under reduced motion (REQ-MOT-07).
 */
export default function MenuDialog() {
  const overlay = useSyncExternalStore(
    overlayStore.subscribe,
    overlayStore.getSnapshot,
    overlayStore.getServerSnapshot,
  );
  const pathname = usePathname();
  const shownPath = useRef(pathname);
  const isOpen = overlay === "menu";

  // What this change of overlay means for the menu, settled in the render
  // that makes it, before Radix reads the menu's animations: opened in calm,
  // it fades in; with the palette taking the place of an open menu, it goes
  // at once. A menu already on its way out when the palette opens keeps
  // its close, or Radix would wait for an animation that never ends.
  const [change, setChange] = useState(() => ({
    overlay,
    fadesIn: isOpen && calmStore.getSnapshot().calm,
    isInstant: false,
  }));
  if (change.overlay !== overlay) {
    setChange({
      overlay,
      fadesIn: isOpen ? calmStore.getSnapshot().calm : change.fadesIn,
      isInstant: change.overlay === "menu" && overlay === "palette",
    });
  }

  const backdrop = useRef<HTMLDivElement | null>(null);
  const content = useRef<HTMLDivElement | null>(null);
  const sweep = useRef<SweepHandle | null>(null);
  const isClosing = useRef(false);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Ends the still after a close (MENU_STILL_MS); run at once when the menu
  // opens again or the dialog unmounts first, so it never strips the next
  // close's marks.
  const stillEnd = useRef<{
    timer: ReturnType<typeof setTimeout>;
    end: () => void;
  } | null>(null);
  const endStill = useCallback(() => {
    const pending = stillEnd.current;
    if (pending === null) return;
    stillEnd.current = null;
    clearTimeout(pending.timer);
    pending.end();
  }, []);

  // A move to another page (a link here, or back and forward) ends the menu.
  useEffect(() => {
    if (shownPath.current === pathname) return;
    shownPath.current = pathname;
    if (overlayStore.getSnapshot() === "menu") overlayStore.close();
  }, [pathname]);

  // Each mount is an open: the halftone grows out of Menu before the first
  // paint, or in calm the CSS fade runs and the menu is at rest at once.
  // While the halftone's menu is mounted its bar holds the page bar's place,
  // so the page's own bar hides under it (MENU_COVER_ATTRIBUTE).
  const onContent = useCallback(
    (node: HTMLDivElement | null) => {
      content.current = node;
      if (node === null) return;
      endStill();
      sweep.current?.cancel();
      sweep.current = null;
      isClosing.current = false;
      const root = node.ownerDocument.documentElement;
      // Menu raised as it opened the menu, by hover or by keyboard focus:
      // Close, in its place, looks so from its first frame
      // (HOVER_HELD_ATTRIBUTE).
      const close = node.querySelector<HTMLElement>('[data-part="menu-close"]');
      const opener = root.querySelector(
        'header [data-part="menu-button"]:is(:hover, :focus-visible)',
      );
      if (close && opener) {
        close.setAttribute(HOVER_HELD_ATTRIBUTE, "");
        close.addEventListener(
          "pointerleave",
          () => close.removeAttribute(HOVER_HELD_ATTRIBUTE),
          { once: true },
        );
      }
      if (calmStore.getSnapshot().calm || !canSweep(node)) {
        node.setAttribute(SETTLED, "true");
        return;
      }
      const bar = pageBar(node);
      bar?.setAttribute(MENU_COVER_ATTRIBUTE, "");
      sweep.current = openSweep(node, backdrop.current, () => {
        node.setAttribute(SETTLED, "true");
        sweep.current = null;
      });
      return () => {
        sweep.current?.cancel();
        sweep.current = null;
        content.current = null;
        bar?.removeAttribute(MENU_COVER_ATTRIBUTE);
        bar?.setAttribute(MENU_STILL_ATTRIBUTE, "");
        // A raised Close hands its look to Menu, which focus or the pointer
        // reach only a frame later (Radix gives focus back after the unmount;
        // a touch holds no hover), so Menu stands where Close stood.
        const menu = root.querySelector<HTMLElement>(
          'header [data-part="menu-button"]',
        );
        const raised = close?.matches(
          `[${HOVER_HELD_ATTRIBUTE}], :hover, :focus-visible`,
        );
        if (raised) menu?.setAttribute(HOVER_HELD_ATTRIBUTE, "");
        endStill();
        const end = () => {
          bar?.removeAttribute(MENU_STILL_ATTRIBUTE);
          menu?.removeAttribute(HOVER_HELD_ATTRIBUTE);
        };
        stillEnd.current = {
          end,
          timer: setTimeout(() => {
            stillEnd.current = null;
            end();
          }, MENU_STILL_MS),
        };
      };
    },
    [endStill],
  );

  useLayoutEffect(() => {
    const node = content.current;
    if (isOpen) {
      // Opened again while still closing: back at rest at once.
      if (node !== null && isClosing.current) {
        sweep.current?.cancel();
        sweep.current = null;
        isClosing.current = false;
        for (const element of [node, backdrop.current]) {
          element?.style.setProperty(HOLD_NAME, `${MENU_CLOSE_HOLD_MS}ms`);
        }
        node.setAttribute(SETTLED, "true");
      }
      return;
    }
    if (leaveTimer.current !== null) {
      clearTimeout(leaveTimer.current);
      leaveTimer.current = null;
    }
    if (node === null) return;
    node.removeAttribute(SETTLED);
    node.removeAttribute("data-leaving");
    const bar = pageBar(node);
    if (
      overlayStore.getSnapshot() === "palette" ||
      calmStore.getSnapshot().calm ||
      !canSweep(node)
    ) {
      sweep.current?.cancel();
      sweep.current = null;
      // The page's bar is there under the menu as it fades.
      bar?.removeAttribute(MENU_COVER_ATTRIBUTE);
      return;
    }
    // Closed while still opening, the halftone goes back from where it is.
    const from = sweep.current?.interrupt?.() ?? null;
    if (!isBarInPlace(node)) bar?.removeAttribute(MENU_COVER_ATTRIBUTE);
    isClosing.current = true;
    const close = closeSweep(node, backdrop.current, from);
    sweep.current = close;
    for (const element of [node, backdrop.current]) {
      element?.style.setProperty(HOLD_NAME, `${close.holdMs}ms`);
    }
  }, [isOpen]);

  useEffect(
    () => () => {
      if (leaveTimer.current !== null) clearTimeout(leaveTimer.current);
      endStill();
    },
    [endStill],
  );

  // A link to another page of the site leaves the menu over the move: the new
  // page draws under it and the menu closes off it once the path has changed
  // (above), or after LEAVE_LIMIT_MS. A link to the page on screen, or out of
  // the site, ends the menu at once. A click that opens a new tab or window
  // leaves the menu open.
  function onMenuClick(event: MouseEvent<HTMLElement>) {
    if (event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    const link = (event.target as Element).closest("a[href]");
    if (link === null || overlayStore.getSnapshot() !== "menu") return;
    const href = link.getAttribute("href") ?? "";
    const to = pathOf(href);
    if (isPagePath(href) && to !== null && to !== pathOf(pathname)) {
      event.currentTarget.setAttribute("data-leaving", "true");
      if (leaveTimer.current !== null) clearTimeout(leaveTimer.current);
      leaveTimer.current = setTimeout(() => {
        leaveTimer.current = null;
        if (overlayStore.getSnapshot() === "menu") overlayStore.close();
      }, LEAVE_LIMIT_MS);
      return;
    }
    overlayStore.close();
  }

  const isInstant = change.isInstant ? "true" : undefined;
  const fadesIn = change.fadesIn ? "true" : undefined;

  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && overlayStore.getSnapshot() === "menu") {
          overlayStore.close();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          ref={backdrop}
          data-lenis-prevent
          data-instant={isInstant}
          data-fade-in={fadesIn}
          style={HOLD}
          className={cx("fixed inset-0 z-60 bg-void", MENU_MOTION)}
        />
        <Dialog.Content
          ref={onContent}
          data-lenis-prevent
          data-part="menu"
          data-instant={isInstant}
          data-fade-in={fadesIn}
          style={HOLD}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            const node = event.currentTarget as HTMLElement | null;
            node
              ?.querySelector<HTMLElement>(
                '[data-part="menu-row"][data-active="true"]',
              )
              ?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            // The palette took over from the menu: it owns focus now, and
            // the place to return to stays with it.
            if (overlayStore.getSnapshot() !== null) return;
            const opener = overlayStore.takeReturnFocus();
            // Without a scroll: after a browser back with the menu open,
            // Menu can be far above the place the page went back to.
            if (opener?.isConnected) opener.focus({ preventScroll: true });
          }}
          onClick={onMenuClick}
          className={cx(
            "group/menu fixed inset-0 z-60 flex flex-col overflow-y-auto overscroll-contain bg-void text-text data-[leaving=true]:cursor-progress",
            // Laid out as wide as the page under it, whatever the menu's own
            // height: no scrollbar of its own, which came and went with its
            // parts' motion and moved its bar against the page's, and the
            // width the scroll lock took from the page's scrollbar kept at
            // its end (react-remove-scroll-bar's variable on the body).
            "pe-[var(--removed-body-scroll-bar-size,0px)] [scrollbar-width:none]",
            MENU_MOTION,
          )}
        >
          {/* The halftone's canvas, under every part (menu-sweep.ts). */}
          <canvas
            data-part="menu-sweep"
            aria-hidden="true"
            hidden
            className="pointer-events-none fixed inset-0 -z-20 size-full"
          />
          <div
            aria-hidden="true"
            data-part="menu-lattice"
            className={cx(
              "pointer-events-none fixed inset-0 -z-10 opacity-50 transition-opacity duration-400 group-data-[sweep]/menu:opacity-0",
              LATTICE,
              "[mask-image:radial-gradient(ellipse_60%_70%_at_82%_72%,var(--color-void),transparent_75%)]",
              "rtl:[mask-image:radial-gradient(ellipse_60%_70%_at_18%_72%,var(--color-void),transparent_75%)]",
            )}
          />
          <Dialog.Title className="sr-only">{menuCopy.name}</Dialog.Title>
          <NavTypesOverride types={MENU_MOVE}>
            <MenuBody pathname={pathname} />
          </NavTypesOverride>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function MenuBody({ pathname }: { pathname: string | null }) {
  const current = rowForPath(pathname);
  const [active, setActive] = useState<StudySlug>(
    current?.slug ?? MENU_ROWS[0]?.slug ?? "making-of",
  );
  const finePointer = useFinePointer();
  const keys = useShortcutKeys();
  const shown = MENU_ROWS.find((row) => row.slug === active);
  const list = useRef<HTMLElement>(null);
  const band = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);

  // The page's bar holds on screen with some of its padding past the edge,
  // so the menu's starts as far up, before anything measures it: Close lands
  // on Menu wherever the page is. A page bar that is out of the way comes
  // back to that same place.
  useLayoutEffect(() => {
    if (bar.current === null) return;
    const page = pageBar(bar.current);
    if (page === null) return;
    bar.current.style.marginBlockStart = page.hasAttribute(BAR_STUCK)
      ? "calc(-1 * var(--bar-cut))"
      : `${Math.min(0, page.getBoundingClientRect().top)}px`;
  }, []);

  // The light behind the row in hover or focus, moved to it; it glides
  // there unless calm (REQ-MOT-07). One box as tall as the tallest row,
  // moved by its transform and cut to the row by its clip: a box that moved
  // by its top, or changed height, would count as a layout shift
  // (REQ-PERF-03).
  useLayoutEffect(() => {
    const nav = list.current;
    const light = band.current;
    if (nav === null || light === null) return;
    const place = () => {
      const rows = [...nav.querySelectorAll<HTMLElement>("li[data-slug]")];
      const row = rows.find((each) => each.dataset.slug === active);
      if (row === undefined) return;
      const tallest = Math.max(...rows.map((each) => each.offsetHeight));
      light.style.height = `${tallest}px`;
      light.style.transform = `translateY(${row.offsetTop}px)`;
      light.style.clipPath = `inset(0 0 ${tallest - row.offsetHeight}px round 10px)`;
    };
    place();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(place);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [active]);

  return (
    <>
      {/* The bar again, laid out as the page's, so nothing jumps: Close
          sits where Menu was. Through the halftone's open and close the
          whole bar stays on top in the page bar's place, black inside its
          controls, and the page's own bar hides under it (globals.css). */}
      <div ref={bar}>
        <Container
          width="full"
          className="flex flex-wrap items-center justify-between gap-x-1 gap-y-2 py-3 sm:gap-x-4 lg:py-7"
        >
          <div data-sweep-part="bar" className="flex shrink-0">
            <HomeLink egg={false} />
          </div>
          <nav aria-label={site.names.siteControls}>
            <ul className="flex flex-wrap items-center justify-end gap-1 sm:gap-2.5">
              <li data-sweep-part="bar" className="relative flex">
                <SoundToggle variant="menu" />
              </li>
              <li data-sweep-part="bar" className="flex">
                <PaletteButton />
              </li>
              <li data-sweep-part="bar" className="flex">
                {/* The dots grow from its rim and shrink back to it
                  (menu-sweep.ts). With Menu's hover held over (data-hover-
                  held), it has the quiet pill's hover look from its first
                  frame: the lift, the paper text, the edge and the glow. */}
                <Dialog.Close
                  data-part="menu-close"
                  aria-label={site.controls.close}
                  className={MENU_CONTROL}
                >
                  <MenuCloseIcon className="size-5" />
                </Dialog.Close>
              </li>
            </ul>
          </nav>
        </Container>
      </div>

      <Container
        width="full"
        className="grid flex-1 content-start gap-x-12 gap-y-10 pt-6 pb-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] lg:pt-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] xl:gap-x-16"
      >
        <div>
          <div data-sweep-part="part">
            <Label parts={menuCopy.workLabel(MENU_ROWS.length)} />
          </div>
          <nav
            ref={list}
            aria-label={menuCopy.listName}
            className="relative isolate mt-5 sm:mt-6"
          >
            <div
              ref={band}
              aria-hidden="true"
              data-part="menu-band"
              className="pointer-events-none absolute -start-3 -end-3 top-0 -z-10 h-0 bg-raised/80 opacity-0 [transition:transform_380ms_cubic-bezier(0.16,1,0.3,1),clip-path_380ms_cubic-bezier(0.16,1,0.3,1),opacity_200ms_cubic-bezier(0.4,0,0.2,1)] group-data-[settled=true]/menu:opacity-100 motion-reduce:[transition:opacity_200ms_ease-out]! calm:[transition:opacity_200ms_ease-out]!"
            />
            {/* The rules are lines of their own, not borders, so each can
                draw in from the inline start as the menu opens. */}
            <div
              aria-hidden="true"
              data-part="menu-rule-top"
              className="h-px origin-[0_50%] bg-raised rtl:origin-[100%_50%]"
            />
            <ol>
              {MENU_ROWS.map((row) => (
                <li
                  key={row.slug}
                  data-sweep-part="row"
                  data-slug={row.slug}
                  className="relative"
                >
                  <ProjectRow
                    row={row}
                    active={row.slug === active}
                    current={row.slug === current?.slug}
                    onActive={() => setActive(row.slug)}
                  />
                  <span
                    aria-hidden="true"
                    data-part="menu-rule"
                    className="pointer-events-none absolute start-0 end-0 bottom-0 h-px origin-[0_50%] bg-raised rtl:origin-[100%_50%]"
                  />
                </li>
              ))}
            </ol>
          </nav>
          <nav
            data-sweep-part="part"
            aria-label={menuCopy.pagesName}
            className="mt-6 sm:mt-8"
          >
            <ul className="flex flex-wrap gap-x-8 gap-y-1">
              {menuCopy.pages.map(({ href, label }) => (
                <li key={href}>
                  <SiteAnchor
                    href={href}
                    aria-current={href === pathname ? "page" : undefined}
                    className={cx(
                      "inline-flex min-h-11 items-center text-base text-text aria-[current=page]:text-glow",
                      LINK_HOVER,
                      LINK_PRESS,
                    )}
                  >
                    <LinkWords>{label}</LinkWords>
                    {!isOnSite(href) && (
                      <ArrowIcon
                        direction="out"
                        className="ms-1 size-3.5 text-glow"
                      />
                    )}
                  </SiteAnchor>
                </li>
              ))}
            </ul>
          </nav>
          {/* Calm in the menu too, the hero's corner switch, so it is one
              press away from every page's bar. Beside it, small, the
              privacy page: in mono, as the footer's copyright row has it,
              not among the main pages. */}
          <div
            data-sweep-part="part"
            className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 sm:mt-8"
          >
            <CalmToggle variant="pill" />
            <SiteAnchor
              href={site.privacy.href}
              data-part="menu-privacy"
              aria-current={site.privacy.href === pathname ? "page" : undefined}
              className={cx(
                "inline-flex min-h-11 items-center font-mono text-xs tracking-[0.04em] text-muted aria-[current=page]:text-glow",
                LINK_HOVER,
                LINK_PRESS,
              )}
            >
              <LinkWords underlined>{site.privacy.label}</LinkWords>
            </SiteAnchor>
          </div>
        </div>
        {shown !== undefined && <ProjectPreview row={shown} />}
      </Container>

      {/* Hints for a keyboard; on touch neither key exists. */}
      {finePointer && (
        <div data-sweep-part="part">
          <Container
            width="full"
            className="flex flex-wrap justify-between gap-x-6 gap-y-1 pb-6 font-mono text-xs tracking-[0.08em] text-muted lg:pb-8"
          >
            <p>{menuCopy.closeHint}</p>
            <p>{menuCopy.commandsHint(keys)}</p>
          </Container>
        </div>
      )}
    </>
  );
}

type ProjectRowProps = {
  row: MenuRow;
  /** In hover or focus, or last so: in glow with an arrow, and in the preview. */
  active: boolean;
  /** The study on screen now. */
  current: boolean;
  onActive: () => void;
};

function ProjectRow({ row, active, current, onActive }: ProjectRowProps) {
  // Inside the menu, the menu's one type (MENU_MOVE, D-227).
  const types = useNavTypes(row.href);
  return (
    <Link
      href={row.href}
      transitionTypes={types}
      onNavigate={() => pageLeave.begin(row.href)}
      data-part="menu-row"
      data-active={active}
      aria-current={current ? "page" : undefined}
      onPointerEnter={onActive}
      onFocus={onActive}
      className={cx(
        // The tags sit at the row's end where the list has the room, and under
        // the title on phones and beside the preview below 1280 px.
        "group grid grid-cols-[2.25rem_minmax(0,1fr)] items-center gap-x-3 transition-colors sm:grid-cols-[3.5rem_minmax(0,1fr)_auto] sm:gap-x-4 lg:grid-cols-[3.5rem_minmax(0,1fr)] xl:grid-cols-[3.5rem_minmax(0,1fr)_auto]",
        row.full ? "min-h-18 py-3 sm:min-h-20" : "min-h-14 py-2.5 sm:min-h-16",
      )}
    >
      {/* The list's own order says the number to assistive technology. */}
      <span
        aria-hidden="true"
        className="font-mono text-xs tracking-[0.08em] text-muted group-data-[active=true]:text-glow"
      >
        {row.number}
      </span>
      {/* In hover or focus the title nudges on and its arrow slides in
          (REQ-MOT-07); calm keeps the colour alone. */}
      <span
        className={cx(
          "flex min-w-0 items-center gap-3 font-display leading-tight font-semibold tracking-[-0.01em] [transition:color_150ms_cubic-bezier(0.4,0,0.2,1),translate_420ms_cubic-bezier(0.16,1,0.3,1)] group-data-[active=true]:translate-x-2 group-data-[active=true]:text-glow motion-reduce:translate-none! rtl:group-data-[active=true]:-translate-x-2 calm:translate-none!",
          row.full
            ? "text-[clamp(1.75rem,1rem_+_2vw,2.75rem)] text-text"
            : "text-[1.25rem] text-muted sm:text-heading",
        )}
      >
        <span
          className={cx(
            "min-w-0 break-words",
            // Forced colours take the glow away (REQ-A11Y-01).
            current &&
              "forced-colors:underline forced-colors:decoration-2 forced-colors:underline-offset-4",
          )}
        >
          {row.title}
        </span>
        <ArrowIcon
          direction="forward"
          className="size-[0.6em] -translate-x-1.5 opacity-0 [transition:opacity_200ms_cubic-bezier(0.4,0,0.2,1),translate_420ms_cubic-bezier(0.16,1,0.3,1)] group-data-[active=true]:translate-x-0 group-data-[active=true]:opacity-100 motion-reduce:translate-none! rtl:translate-x-1.5 rtl:group-data-[active=true]:translate-x-0 calm:translate-none!"
        />
      </span>
      {/* Keeps the title and the tags apart in the link's name. */}
      <span className="sr-only">, </span>
      <Label
        as="span"
        parts={row.tags}
        tone={row.inProgress ? "violet" : "muted"}
        className={cx(
          "col-start-2 sm:col-start-auto sm:text-end lg:col-start-2 lg:text-start xl:col-start-auto xl:text-end",
          // On the row's raised fill violet falls under 4.5 to 1.
          row.inProgress
            ? "group-data-[active=true]:text-glow"
            : "group-data-[active=true]:text-text",
        )}
      />
    </Link>
  );
}

const canAnimate = <T extends Element>(element: T | null): element is T =>
  element !== null && typeof element.animate === "function";

// The project in hover or focus, framed as the preview draws it. A full
// study shows its shape as the field forms it (its tier 3 still); a short
// study has no shape, so its frame holds only what its card already shows,
// its badge and its stack. Below 1024 px it is a compact card after the
// links.
function ProjectPreview({ row }: { row: MenuRow }) {
  // The words and a short study's badge follow the row a beat late: they
  // go, then the new ones come in (REQ-MOT-07, PREVIEW). The stills swap
  // at once, crossfading, the new shape settling from a little larger.
  const [shown, setShown] = useState(row);
  const target = useRef(row);
  const shownRef = useRef(shown);
  const isLeaving = useRef(false);
  const isMounted = useRef(false);
  const settledSlug = useRef(row.slug);
  const frame = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const badge = useRef<HTMLDivElement>(null);

  useEffect(() => {
    target.current = row;
    shownRef.current = shown;
  });

  const comeIn = useCallback(() => {
    const calm = calmStore.getSnapshot().calm;
    for (const element of [words.current, badge.current]) {
      if (!canAnimate(element)) continue;
      for (const animation of element.getAnimations()) animation.cancel();
      element.animate(
        calm
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              {
                opacity: 0,
                transform:
                  element === badge.current
                    ? "scale(0.96)"
                    : `translateY(${PREVIEW.inRise}px)`,
              },
              { opacity: 1, transform: "none" },
            ],
        {
          duration: calm ? PREVIEW.calmInMs : PREVIEW.inMs,
          easing: calm ? "ease-out" : cssEase(EASE_OUT_EXPO),
        },
      );
    }
  }, []);

  // The new shape settles; the one the menu opens on stays still.
  useEffect(() => {
    if (settledSlug.current === row.slug) return;
    settledSlug.current = row.slug;
    if (calmStore.getSnapshot().calm) return;
    const still = frame.current?.querySelector(`img[data-slug="${row.slug}"]`);
    if (!canAnimate(still ?? null)) return;
    still?.animate(
      [{ transform: `scale(${PREVIEW.settleScale})` }, { transform: "none" }],
      { duration: PREVIEW.settleMs, easing: cssEase(EASE_OUT_EXPO) },
    );
  }, [row.slug]);

  // The words go, then the newest row's take their place.
  useEffect(() => {
    if (row.slug === shown.slug || isLeaving.current) return;
    const going = [words.current, badge.current].filter(canAnimate);
    if (going.length === 0) {
      setShown(row);
      return;
    }
    const calm = calmStore.getSnapshot().calm;
    isLeaving.current = true;
    const animations = going.map((element) =>
      element.animate(
        calm
          ? [{ opacity: 1 }, { opacity: 0 }]
          : [
              { opacity: 1, transform: "none" },
              { opacity: 0, transform: `translateY(-${PREVIEW.outRise}px)` },
            ],
        {
          duration: calm ? PREVIEW.calmOutMs : PREVIEW.outMs,
          easing: STANDARD,
          fill: "forwards",
        },
      ),
    );
    Promise.all(animations.map((animation) => animation.finished)).then(
      () => {
        isLeaving.current = false;
        const next = target.current;
        // Back on the row already shown: its words simply come back.
        if (next.slug === shownRef.current.slug) comeIn();
        else setShown(next);
      },
      () => {
        isLeaving.current = false;
      },
    );
  }, [row, shown.slug, comeIn]);

  useLayoutEffect(() => {
    if (!isMounted.current) {
      isMounted.current = true;
      return;
    }
    comeIn();
  }, [shown.slug, comeIn]);

  return (
    <aside
      aria-label={menuCopy.previewName(row.title)}
      data-part="menu-preview"
      data-sweep-part="part"
      // Below 1024 px it follows the list, the links and Calm, filling the room
      // a phone's menu would leave empty: a compact card, the frame small
      // beside the line, so it fits that room rather than a screen of its own.
      // With large text the words go under the frame, where they keep their
      // room.
      className="max-lg:flex max-lg:max-w-xl max-lg:flex-wrap max-lg:items-center max-lg:gap-x-4 max-lg:gap-y-3 lg:pt-10"
    >
      <div
        ref={frame}
        className={cx(
          "relative aspect-[59/40] overflow-hidden rounded-2xl border bg-void max-lg:w-34 max-lg:flex-none",
          RULE,
        )}
      >
        {/* Every still is in place, so a move between rows only fades. Plain
            img elements: the site uses no image optimisation service. */}
        {MENU_ROWS.map(
          (each) =>
            each.still !== null && (
              <picture key={each.slug}>
                <img
                  src={each.still}
                  alt=""
                  data-slug={each.slug}
                  decoding="async"
                  loading="lazy"
                  className={cx(
                    "absolute inset-0 size-full object-cover transition-opacity duration-300",
                    each.slug === row.slug ? "opacity-100" : "opacity-0",
                  )}
                />
              </picture>
            ),
        )}
        {shown.still === null && (
          <div
            ref={badge}
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-2 text-center lg:gap-4 lg:p-6"
          >
            <Badge tone={shown.inProgress ? "progress" : "plain"}>
              {shown.badge}
            </Badge>
            <p className="font-mono text-xs text-muted max-lg:hidden">
              <DotJoined parts={shown.stack} />
            </p>
          </div>
        )}
        <div
          aria-hidden="true"
          className={cx(
            "absolute inset-0 [mask-image:radial-gradient(ellipse_60%_60%_at_50%_50%,var(--color-void),transparent_75%)] opacity-20",
            LATTICE,
          )}
        />
      </div>
      <div ref={words} className="min-w-0 max-lg:flex-[1_1_8rem]">
        <p className="text-sm leading-snug text-muted max-lg:line-clamp-3 lg:mt-6 lg:text-[1.0625rem] lg:leading-[1.6]">
          {shown.line}
        </p>
        <TextLink
          href={shown.href}
          aria-label={`${menuCopy.readStudy}, ${shown.title}`}
          className="inline-flex min-h-11 items-center font-medium lg:mt-3"
        >
          {menuCopy.readStudy}
        </TextLink>
      </div>
    </aside>
  );
}
