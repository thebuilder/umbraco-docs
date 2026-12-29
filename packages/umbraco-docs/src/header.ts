import { fileURLToPath } from "node:url";

const HEADER = /[\\/]blume[\\/]src[\\/]components[\\/]layout[\\/]Header\.astro(?:\?|$)/;
const SEARCH = "./Search.astro";

interface SetupOptions {
  updateConfig: (config: { vite: { plugins: object[] } }) => unknown;
}

/**
 * Puts a GitHub icon in the header of every page, next to search, linking to the repository set as
 * `github` in `blume.config.ts`. Add it to `integrations` there:
 *
 * ```ts
 * import { headerGithub } from "@thebuilder/umbraco-docs/header";
 *
 * export default defineConfig({ integrations: [headerGithub()] });
 * ```
 *
 * Blume 2 only links the repository in its footer. Its `Search` slot override would do for the docs
 * pages, but not for a landing page, since `PageLayout` takes no overrides. So this swaps the search
 * component where Blume's header imports it, which covers both.
 */
export const headerGithub = () => ({
  name: "udocs-header-github",
  hooks: {
    "astro:config:setup": ({ updateConfig }: SetupOptions): void => {
      updateConfig({
        vite: {
          plugins: [
            {
              name: "udocs-header-github",
              enforce: "pre",
              resolveId(source: string, importer?: string): string | undefined {
                if (source !== SEARCH || !importer || !HEADER.test(importer)) return undefined;
                return fileURLToPath(new URL("../components/HeaderSearch.astro", import.meta.url));
              },
            },
          ],
        },
      });
    },
  },
});
