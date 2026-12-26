# portfolio

The source of t7sen.com, version 2: a WebGPU portfolio by T7SEN. Its live particle field re-forms into each full case study, and every project is one click away.

Status: built, in its final checks. Until launch, t7sen.com serves a holding page from another branch.

## Stack

| Part                           | Version        |
| ------------------------------ | -------------- |
| Next.js, React                 | 16.4.5, 19.3.1 |
| TypeScript                     | 6.0.3          |
| three.js (WebGPURenderer, TSL) | 0.187.0        |
| GSAP, Lenis                    | 3.15.1, 1.3.27 |
| Tailwind CSS                   | 4.3.5          |
| Radix Dialog, cmdk             | 1.3.1, 1.1.1   |
| Resend (the contact form)      | 6.37.0         |
| posthog-js (analytics)         | 1.447.3        |
| Vitest, Playwright             | 5.1.0, 1.65.0  |
| Node, pnpm                     | 26.x, 12.18.0  |

Every dependency is pinned to an exact version.

## Running it

```bash
pnpm install
pnpm dev
```

A production build:

```bash
pnpm build
pnpm start
```

The build's first step checks where keys are placed and prints names only: it stops when a Turnstile key that is not one of Cloudflare's published test keys, or a PostHog key other than the tests' placeholder, is set outside Production, and when one of those test keys is set in Production. A name with no value never stops it.

## Environment

`.env.example` lists the seven names; values go in `.env.local` and are never committed. The site builds and runs with none of them set. The contact form needs the four server names and the Turnstile site key: without the site key it shows the email address where its fields would be, and without the server names its route answers that it is not set up and sends nothing. Analytics load only where a PostHog key is set, which is Production alone. `pnpm env:check` prints which names are set and whether each key is in the right place, never a value.

## Checks

In the order they run before a change is accepted:

```bash
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build:e2e
pnpm e2e
pnpm budget
```

`pnpm build:e2e` is `pnpm build` with three public test values set for that one build (Cloudflare's always-pass Turnstile site key, a placeholder PostHog key and the PostHog host), so the browser tests can reach the contact form and the analytics code. `pnpm e2e` refuses to start on any other build. Its server runs with the contact route's settings emptied and the build holds only a placeholder analytics key, so the tests send no mail and reach no analytics project.

`pnpm e2e` installs nothing; run `pnpm exec playwright install --no-shell chromium` once first.

Two more runs open a visible browser on the machine's own GPU and are not part of the checks above: `pnpm e2e:engine` measures the particle field on the development page, and `pnpm e2e:gpu` measures the home page on the same test build (run `pnpm build:e2e` first; it refuses any other, and its server too has the contact route's settings emptied).

## Layout

```
src/app/         routes, the root layout, fonts and the global styles; api/contact is the contact form's route handler, the site's one function
src/app/(dev)/   pages that exist only on the development server
src/components/  the bar, footer and links with their hover, the menu and the command palette, the sound, the home sections and their scroll story, the other pages' reveals and the study figures' count up, the site's own scrollbar, the home page's loader, the study pages, the contact form, the analytics notice and the field's place behind the page
src/content/     every word on the site as typed objects, with the study outline
src/engine/      the particle field: tier choice, one simulation for WebGPU and WebGL2, the field carried between pages, the contact chapter's sky, loaded after first content
src/lib/         every page's metadata, structured data and share card; the stores and bridges between the page and the field: tier, calm mode, the loader's steps, the scroll story, a move's direction and the field's carry, the open overlay, the sound settings and the easter eggs; contact/ holds the rules the form and its route share and the route's server side, analytics/ the visitor's analytics choice and the code that loads analytics after first content; env.ts and security-headers.ts hold the server's environment and the headers every route sends
src/tokens/      the colour tokens shared by the CSS and the engine
public/brand/    the T7SEN marks
public/sound/    the background sound's recordings, fetched only when it is turned on
public/still/    the still frames shown where the field cannot run
public/work/     the study pages' screenshots
public/v1/       the pictures of the first version of the site
assets/          the share cards' font, with its licence, and their pictures, read when the site is built
scripts/         budget, environment, format, class and colour token checks, the build the browser tests run against, and the script that writes the star catalogue
e2e/             browser tests at 1280 and 375 px, with an accessibility scan; gpu/ and headed/ hold the runs on a real GPU
docs/            decisions, the test log and dated results
CHANGELOG.md     what is new on the site, newest version first
```

`pnpm tokens` rewrites `src/app/tokens.css` from `src/tokens/colors.ts` after a colour change; `pnpm test` fails while the two differ.

## Licence

There is no licence. The code is public to read; all rights are reserved, except in two files. `assets/fonts/Unbounded-Bold.ttf` is the Unbounded typeface under the SIL Open Font License 1.1, in `assets/fonts/Unbounded-OFL.txt`. `src/engine/sky/catalogue.ts` is an extract of the HYG database v4.4, shared under CC BY-SA 4.0 as its licence asks, with constellation lines from ConstellationLines.dat by Marc van der Sluys under CC BY 4.0, as the file's header says.
