import type { UmbracoPackage } from "./package.js";

/**
 * The packages to show next to one package: the ones it names in `related`, in that order, then
 * the ones that share a category with it, then the rest of the list.
 */
export function relatedPackages(packages: readonly UmbracoPackage[], currentId: string | undefined, limit = 3): UmbracoPackage[] {
  const current = packages.find((item) => item.id === currentId);
  const others = packages.filter((item) => item.id !== currentId);
  const named = (current?.related ?? []).flatMap((id) => others.find((item) => item.id === id) ?? []);
  const sameCategory = others.filter((item) => item.categories?.some((category) => current?.categories?.includes(category)));
  return [...new Set([...named, ...sameCategory, ...others])].slice(0, limit);
}
