import { formatUmbracoVersions } from "./compatibility.js";
import type { UmbracoPackage } from "./package.js";

/** The fields of Blume's `seo.software` that a package manifest fills in. */
export interface PackageSoftware {
  name: string;
  description: string;
  softwareRequirements: string;
  downloadUrl?: string;
  license: string;
  price: number;
  sameAs: string[];
}

/**
 * Describes a package to search engines and AI agents, as Blume's `seo.software`. Blume puts it on
 * the homepage as schema.org `SoftwareApplication` data. It leaves out the version, which would go
 * out of date with the next release. `softwareRequirements` and `downloadUrl` need Blume 2.3.
 *
 * ```ts
 * export default defineConfig({ seo: { software: packageSoftware(examplePackage) } });
 * ```
 */
export function packageSoftware(manifest: UmbracoPackage): PackageSoftware {
  const { nuget, marketplace, npm, github } = manifest.links;
  const downloadUrl = nuget ?? npm;
  return {
    name: manifest.name,
    description: manifest.summary,
    softwareRequirements: formatUmbracoVersions(manifest.compatibility.umbraco),
    ...(downloadUrl === undefined ? {} : { downloadUrl }),
    // Every package in the family is free and MIT licensed.
    license: "MIT",
    price: 0,
    sameAs: [nuget, marketplace, npm, github].filter((link) => link !== undefined),
  };
}
