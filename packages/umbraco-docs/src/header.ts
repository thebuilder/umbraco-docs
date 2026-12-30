import { fileURLToPath } from "node:url";

/** The Blume components to replace, by the layout that imports them. */
const REPLACEMENTS = [
  { layout: /[\\/]blume[\\/]src[\\/]components[\\/]layout[\\/]Header\.astro(?:\?|$)/, source: "./Search.astro", component: "HeaderSearch.astro" },
  { layout: /[\\/]blume[\\/]src[\\/]components[\\/]layout[\\/]PageLayout\.astro(?:\?|$)/, source: "./DrawerSwitchers.astro", component: "LandingDrawer.astro" },
];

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
 */
export const docsHeader = () => ({
  name: "udocs-header",
  hooks: {
    "astro:config:setup": ({ updateConfig }: SetupOptions): void => {
      updateConfig({
        vite: {
          plugins: [
            {
              name: "udocs-header",
              enforce: "pre",
              resolveId(source: string, importer?: string): string | undefined {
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
