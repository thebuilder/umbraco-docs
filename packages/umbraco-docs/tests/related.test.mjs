import assert from "node:assert/strict";
import test from "node:test";
import { defineUmbracoPackage, relatedPackages } from "../dist/index.js";

const make = (id, extra = {}) => defineUmbracoPackage({
  id,
  name: id,
  summary: "An example Umbraco package.",
  links: { docs: "https://example.com/docs", github: "https://github.com/thebuilder/example" },
  logo: "/logo.svg",
  compatibility: { umbraco: ">=17 <20" },
  status: "stable",
  ...extra,
});
const ids = (list) => list.map((item) => item.id);

test("relatedPackages puts named packages first, then the same category, then the rest", () => {
  const packages = [
    make("other"),
    make("media", { categories: ["Media"] }),
    make("current", { categories: ["Media"], related: ["named-b", "gone", "named-a"] }),
    make("named-a"),
    make("named-b"),
  ];
  assert.deepEqual(ids(relatedPackages(packages, "current")), ["named-b", "named-a", "media"]);
  assert.deepEqual(ids(relatedPackages(packages, "current", 9)), ["named-b", "named-a", "media", "other"]);
});

test("relatedPackages still fills the list for a package the registry doesn't have yet", () => {
  assert.deepEqual(ids(relatedPackages([make("a"), make("b"), make("c"), make("d")], "new")), ["a", "b", "c"]);
});

test("defineUmbracoPackage rejects related entries that aren't package ids", () => {
  assert.throws(() => make("a", { related: ["Not Valid"] }), /related must contain only package ids/);
});
