import { fileURLToPath } from "node:url";

const BLUME_ANALYTICS = /[\\/]blume[\\/]src[\\/]components[\\/]layout[\\/]Analytics\.astro(?:\?|$)/;

/** The Blume components to replace, by the layout that imports them. */
const REPLACEMENTS = [
  { layout: /[\\/]blume[\\/]src[\\/]components[\\/]layout[\\/]Header\.astro(?:\?|$)/, source: "./Search.astro", component: "HeaderSearch.astro" },
  { layout: /[\\/]blume[\\/]src[\\/]components[\\/]layout[\\/]PageLayout\.astro(?:\?|$)/, source: "./DrawerSwitchers.astro", component: "LandingDrawer.astro" },
  { layout: BLUME_ANALYTICS, source: "@vercel/analytics/astro", component: "HeadAnalytics.astro" },
];

interface ResolveContext {
  resolve: (source: string, importer?: string, options?: { skipSelf?: boolean }) => Promise<{ id: string } | null>;
}

interface SetupOptions {
  updateConfig: (config: { vite: { plugins: object[] } }) => unknown;
}

/**
 * Makes the header the same on every page of a docs site. Add it to `integrations` in `blume.config.ts`:
 *
 * ```ts
 * import { docsHeader } from "@thebuilder/umbraco-docs/header";
 *
 * export default defineConfig({ integrations: [docsHeader()] });
 * ```
 *
 * It puts a GitHub icon next to search, linking to the repository set as `github`, and lists the docs
 * pages in a landing page's menu, as the docs pages' own menu does.
 *
 * Blume 2 has neither, and its slot overrides don't reach a landing page, since `PageLayout` takes
 * none. So this swaps the components where Blume's own layouts import them.
 *
 * It also keeps the stylesheets in the page's `<head>` when `vercel()` is among the site's analytics.
 * Vercel's own component puts an element there that ends the head early, and Safari then shows the
 * page unstyled on a first visit.
 */
export const docsHeader = () => ({
  name: "udocs-header",
  hooks: {
    "astro:config:setup": ({ updateConfig }: SetupOptions): void => {
      let blumeAnalytics: string | undefined;
      updateConfig({
        vite: {
          plugins: [
            {
              name: "udocs-header",
              enforce: "pre",
              async resolveId(this: ResolveContext, source: string, importer?: string): Promise<string | { id: string } | null | undefined> {
                // Blume brings @vercel/analytics, so look it up from the Blume file that imports it.
                if (source === "@vercel/analytics/astro" && importer && BLUME_ANALYTICS.test(importer)) blumeAnalytics = importer;
                if (source === "@vercel/analytics" && importer?.includes("HeadAnalytics.astro")) {
                  return this.resolve(source, blumeAnalytics, { skipSelf: true });
                }
                const match = importer && REPLACEMENTS.find((replacement) => replacement.source === source && replacement.layout.test(importer));
                return match ? fileURLToPath(new URL(`../components/${match.component}`, import.meta.url)) : undefined;
              },
            },
          ],
        },
      });
    },
  },
});
