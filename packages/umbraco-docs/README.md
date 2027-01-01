<p align="center">
  <img src="public/logo.png" width="96" height="96" alt="@thebuilder/umbraco-docs" />
</p>

# @thebuilder/umbraco-docs

Shared, composable presentation and metadata contracts for TheBuilder's Umbraco package documentation. Product facts and product-specific content stay in each consumer repository.

Works with Blume 1.4.3 and later, including Blume 2. Blume is an optional peer dependency, since only `PageShell` needs it. The fixtures in `fixtures/` build against Blume 1.4.3, 1.6.4, and 2.3.2.

## Consumer manifest

```ts
import { defineUmbracoPackage } from "@thebuilder/umbraco-docs";

export const packageManifest = defineUmbracoPackage({
  id: "thebuilder.example",
  name: "Example",
  summary: "A focused Umbraco package.",
  links: {
    docs: "https://example.com",
    nuget: "https://www.nuget.org/packages/TheBuilder.Example",
    marketplace: "https://marketplace.umbraco.com/package/thebuilder.example",
    github: "https://github.com/thebuilder/example",
  },
  logo: "/logo.svg",
  compatibility: { umbraco: ">=17 <19" },
  status: "stable",
  categories: ["Developer Tools"],
});
```

`links.nuget` and `links.marketplace` are optional, so a package can be listed before it is published. Frontend packages can set `links.npm` instead.

Astro consumers can import individual components from `@thebuilder/umbraco-docs/components/*`. Wrap composed landing content in `LandingRoot`; it owns the scoped cascade-layer stylesheet plus clipboard and reduced-motion-safe reveal behavior. Sites that don't use Blume must use these per-component imports, because the `./astro` entry also exports `PageShell`, which needs Blume.

```astro
---
import { InstallCommand, LandingHero, LandingRoot } from "@thebuilder/umbraco-docs/astro";
---

<LandingRoot>
  <LandingHero title="Example" description="A focused Umbraco package." logo="/logo.svg" compatibility={packageManifest.compatibility}>
    <InstallCommand slot="install" command="dotnet add package TheBuilder.Example" />
  </LandingHero>
</LandingRoot>
```

`logo`, `description` and `compatibility` are optional. Pass `compatibility` from the package's manifest rather than writing the line by hand: the hero words it the same way on every site, so `{ umbraco: ">=17.1 <19" }` reads "Umbraco CMS 17.1 through 18.x" under the install command. It leaves out .NET, since each Umbraco major already requires its own. `formatUmbracoVersions` returns the same line for use elsewhere, such as the hub's package cards. Phones leave the line out, to keep the hero short. There is no eyebrow: the family doesn't put small text labels above headings, so start with the title. A hero can also draw its own background, such as a canvas, through the `background` slot, which renders behind the glow and the content.

`layout="split"` puts the text on the left, left-aligned, and the logo large on the right, as on the social cards. Below 56rem the logo sits above the text, smaller, with the text centered under it. Below 36rem, in either layout, two or more action buttons share the full width of the text in equal parts, a single one keeps its own size, and the install command spans the same width, so every site's hero lines up the same way on a phone. The default, `centered`, stacks a small logo and the text in the middle. Give a split hero a `logo` or a `HeroParticles` background to fill that column. Content in the default slot, such as a `ScreenshotFrame`, goes below either layout at full width.

Elements that come into view together reveal one after another, 60ms apart. The hero's own text does so in CSS with the first paint, without waiting for scripts. To hold reveals back, for example until a background intro gets going, set `--udocs-reveal-offset` on a container, such as `.udocs-hero__inner { --udocs-reveal-offset: 300ms; }`.

## Shared theme

Every package docs site uses the same Blume theme, so they look like one family: the plum accent from the middle of the family gradient, and Inter Tight headings. Spread `docsTheme` into `theme` in `blume.config.ts`, before any site-specific settings, instead of setting an accent of your own:

```ts
import { docsTheme } from "@thebuilder/umbraco-docs";
import { defineConfig } from "blume";

export default defineConfig({
  theme: { ...docsTheme },
});
```

The accent has a shade per color mode, `#9a3fb8` in light and `#d794ee` in dark, and each meets WCAG AA as link text and with its button label, which Blume picks: white in light, dark in dark. It needs Blume 2. `DOCS_ACCENT` exports the two shades for other uses, such as the hub's own CSS.

## Search engines and AI agents

`packageSoftware()` turns the manifest into Blume's `seo.software`, which puts schema.org `SoftwareApplication` data on the homepage: what the package is, the Umbraco versions it needs, that it's free, and its NuGet, Marketplace and GitHub pages. It needs Blume 2.3:

```ts
import { packageSoftware } from "@thebuilder/umbraco-docs";
import { defineConfig } from "blume";
import { packageManifest } from "./umbraco-package";

export default defineConfig({
  seo: { software: packageSoftware(packageManifest) },
});
```

## The header

`docsHeader()` makes the header the same on the landing page and the docs pages, which Blume 2 doesn't do by itself:

- A GitHub icon next to search, linking to the repository set as `github` in `blume.config.ts`, so the hero doesn't need a link of its own.
- The docs pages in the landing page's menu on small screens, where Blume only lists the tabs.

```ts
import { docsHeader } from "@thebuilder/umbraco-docs/header";
import { defineConfig } from "blume";

export default defineConfig({
  github: { owner: "thebuilder", repo: "example" },
  integrations: [docsHeader()],
});
```

It needs Blume 2, and the GitHub icon needs search to be on. On phones it also leaves the logo out of the header, so the site's name has room.

## Dark mode on a slow first visit

Until its styles have loaded, a page is white, also for visitors in dark mode. Tell the browser up front that the site has both, and it waits on a dark page instead:

```ts
export default defineConfig({
  seo: { metatags: { "color-scheme": "light dark" } },
});
```

## Analytics

Every docs site counts visits with [Pageflock](https://pageflock.com), in the thebuilder workspace, where each site has a Pageflock site of its own. Its ID is the site's domain with dots as dashes, such as `blur-thebuilder-dk`. Add `pageflock()` to `analytics` in `blume.config.ts`:

```ts
import { pageflock } from "@thebuilder/umbraco-docs/analytics";
import { defineConfig } from "blume";

export default defineConfig({
  analytics: [pageflock("blur-thebuilder-dk")],
});
```

Don't add Blume's `vercel()` adapter. It puts a `<vercel-analytics>` element in the page's head, where HTML doesn't allow one, so the browser moves the stylesheets after it to the body, and Safari shows the page without styles for a moment on a first visit.

`pageflock()` loads Pageflock's script with automatic events on, so outbound links, file downloads and 404s count too. It needs Blume 2. `PAGEFLOCK_SCRIPT_SRC` exports the script's URL for a site that isn't built with Blume, such as the hub.

## Diagrams

Blume turns a ` ```mermaid ` fence in an `.mdx` page into a diagram. It draws [Mermaid](https://mermaid.js.org)'s syntax with [Pele](https://pele.run), and only loads Pele on pages that have a diagram. Out of the box the boxes are gray. `styles/diagrams.css` sets Pele's `--pele-*` variables from the site's Blume tokens instead, so boxes take the family accent, and notes, lifelines and frames stay quiet, in both color modes. It needs Blume 2.3, the first version with Pele. Import it at the top of the site's `theme.css`:

```css
@import "@thebuilder/umbraco-docs/styles/diagrams.css";
```

Use a diagram where a page explains a flow or a choice that's hard to follow in prose, such as a request passing through several parts, and keep it next to the text it illustrates, not instead of it. Sequence diagrams and flowcharts fit the 48rem column best; keep labels short so they stay readable without scrolling sideways.

## Particle hero

`HeroParticles` builds the site's logo out of WebGPU particles, as on [umbraco.thebuilder.dk](https://umbraco.thebuilder.dk). The particles swirl in from a scattered sky and settle into a solid, rounded logo in its own colors. Far behind it is a sky of faint and bright stars, which slides past in parallax as the pointer moves. The sky stays clear around the logo. The logo turns toward the pointer, which also moves the light across it. In the split layout, dragging spins it, by touch too. A tap or click sends out a shock wave that scatters the particles before they settle again, and scrolling the page gives the logo a slight turn. Put it in the hero's `background` slot. Package docs sites use the split layout, so the logo forms beside the text instead of behind it:

```astro
---
import HeroParticles from "@thebuilder/umbraco-docs/components/HeroParticles";
import { LandingHero } from "@thebuilder/umbraco-docs/astro";
---

<LandingHero layout="split" title="Example" description="A focused Umbraco package.">
  <HeroParticles slot="background" logo="/logo.svg" />
</LandingHero>
```

It needs the `vgpu` package, an optional peer dependency, so install it in the site:

```sh
pnpm add vgpu@^0.6.0
```

pnpm then asks about build scripts for `webgpu` and `@vgpu/adapter-node`, vgpu's Node backend. The hero runs in the browser, so leave them off, for example with `allowBuilds: { webgpu: false, "@vgpu/adapter-node": false }` in `pnpm-workspace.yaml`.

The shaders ship prepared, so the site's build needs no extra setup. Import the component directly as shown; the `./astro` entry doesn't export it, so sites that don't use it never need `vgpu`.

How it behaves:

- **Shape.** The logo is drawn into a 384 pixel square and particles are spread evenly over its solid pixels, taking their colors, on a surface that's rounded toward the edges. Soft glow layers, below 60% coverage, are left out. A logo that's small on screen, such as above the text on a phone, draws only some of its particles, so the surface keeps its grain. An SVG logo's `viewBox` decides its shape. A cross-origin logo needs CORS; without it, the fallback below shows instead.
- **Readability.** Over the particles, the hero's description and compatibility line are brighter than usual, and the action buttons get a frosted backdrop. The particles also dim behind the text.
- **Layout.** The particles fill the hero down to the first content after the text, such as a `ScreenshotFrame`. In the split layout the logo forms in the column beside the text, or above it on narrow screens; in the centered layout it fills the middle and steps back behind the text, so leave out the hero's own `logo` there. In the split layout a `logo` is replaced by the particles. When the hero sits under a sticky header, such as Blume's, the particles run on up behind it, and the header starts clear and turns to its usual frosted bar as the page scrolls. Browsers without scroll-driven animations, such as Firefox, get the same from a scroll listener. Don't clip vertical overflow on an element around the hero, such as `overflow: clip` on the `LandingRoot` class; use `overflow-x: clip`, or the particles can't reach the header.
- **Themes.** It follows `data-theme` on `<html>`, which Blume sets, and the system theme without one: glowing on dark, shaded in the logo's own colors on light.
- **Loading.** The hero waits for the page to finish its first paint and go idle, loads its code on its own, and splits its setup into short steps, so it never holds up the page. The layout, including the clear header, is in place before the first paint, so nothing shifts when the particles start.
- **Fallbacks.** With reduced motion it draws one still frame. Without WebGPU, or if the logo can't be read, the logo itself shows where the particles would form, faded behind the text in the centered layout. It pauses while scrolled out of view.

For a still of the same scene, such as a social card backdrop, `@thebuilder/umbraco-docs/hero` exports `createParticleField` and `createHeroScene`, which also run in Node with `vgpu/node`. The hub renders its card backdrop this way in `apps/hub/scripts/render-og-backdrop.ts`.

## Related packages

`loadUmbracoPackages()` reads the package list published at [umbraco.thebuilder.dk/packages.json](https://umbraco.thebuilder.dk/packages.json) during the build, so every docs site shows the current set of packages without keeping its own copy. Pass the result to `EcosystemSection`, which shows three packages related to the current one and links to the hub for the rest.

```astro
---
import { loadUmbracoPackages } from "@thebuilder/umbraco-docs";
import { EcosystemSection } from "@thebuilder/umbraco-docs/astro";

const packages = await loadUmbracoPackages();
---

<EcosystemSection packages={packages} currentPackageId="thebuilder.example" />
```

A build never fails because the hub can't be reached. The loader logs a warning and returns `fallback` (an empty list by default, which hides the section), and it skips any entry that fails validation. Options: `url`, `fallback`, and `timeoutMs` (10 seconds by default).

Which packages it shows comes from `related` on the current package's entry in the hub's list, in that order. If that names fewer than three, packages that share a category fill the gap, then the rest of the list. Set `limit` to show more or fewer.

`LandingFooter` is the footer every docs site's landing page uses. It takes the package's manifest and links to whatever the manifest has, plus the hub:

```astro
<LandingFooter slot="footer" package={packageManifest} />
```

Package logos can be a public-root path like `/logo.svg` or an absolute https URL, as the hub uses.

## Site icons

`umbraco-docs-icons` draws the icons a docs site needs besides its favicon. Put a `favicon.svg` in the public directory, drawn for 16px: no glow, bold lines and almost no margin. Then run the command, which finds that directory in the site's `umbraco-docs.config.mjs`:

```sh
pnpm exec umbraco-docs-icons
pnpm exec umbraco-docs-icons --check
```

It puts the mark on the family's dark tile and writes two files next to it:

- `apple-touch-icon.png`, for the iOS home screen: 180px, square and opaque.
- `favicon.ico`, for browsers without SVG icons: 16, 32 and 48px.

Blume finds both by name. A custom page that uses `PageLayout` itself must pass `appleIcon={config.appleIcon}` next to `favicon`. `PageShell` does it already.

## Open Graph images

Create `umbraco-docs.config.mjs` with content/public directories, a `/social` or `/og` prefix, root card copy, and the product logo to render into each card. Pages opt in with Blume-native `title`, `description`, and `seo.image` frontmatter.

```js
export default defineOgConfig({
  contentDir: new URL("./content", import.meta.url).pathname,
  publicDir: new URL("./public", import.meta.url).pathname,
  prefix: "/og",
  logo: "/logo.svg",
  root: { title: "Example", description: "A focused Umbraco package." },
});
```

Then run:

```sh
pnpm exec umbraco-docs-og
pnpm exec umbraco-docs-og --check
```

Generation is deterministic. Check mode fails when an expected image is missing or stale.

Social sites cache a share image by its address. After a redesign, give the images new addresses, or the old ones can stay in use: set `prefix` to a new folder, such as `/og/v2`, and change the same part of `seo.image` on each page and `ogImage` on the landing page.

To replace the default gradient, set `background` to a public image, such as `background: "/og/backdrop.png"`. It is scaled to cover the 1200×630 card and the text goes on top, so keep its left side calm. The hub renders its backdrop from its hero shaders with `apps/hub/scripts/render-og-backdrop.ts`.
