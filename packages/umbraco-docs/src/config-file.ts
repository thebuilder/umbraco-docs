import { pathToFileURL } from "node:url";
import path from "node:path";
import type { UmbracoDocsOgConfig } from "./og/types.js";

/** Reads a command's arguments: an optional path to the site's config, and --check. */
export async function loadConfigFile(args: string[]): Promise<{ check: boolean; config: UmbracoDocsOgConfig }> {
  const configPath = path.resolve(args.find((argument) => !argument.startsWith("--")) ?? "umbraco-docs.config.mjs");
  const imported = await import(pathToFileURL(configPath).href) as { default?: UmbracoDocsOgConfig };
  if (!imported.default) throw new TypeError(`${configPath} must default-export an OG config`);
  return { check: args.includes("--check"), config: imported.default };
}
