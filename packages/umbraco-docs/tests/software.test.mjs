import assert from "node:assert/strict";
import test from "node:test";
import { packageSoftware } from "../dist/index.js";

const manifest = {
  id: "thebuilder.example",
  name: "Example",
  summary: "An example Umbraco package.",
  links: {
    docs: "https://example.com/",
    nuget: "https://www.nuget.org/packages/Example",
    marketplace: "https://marketplace.umbraco.com/package/example",
    github: "https://github.com/thebuilder/example",
  },
  logo: "/logo.svg",
  compatibility: { umbraco: ">=17.1 <20", dotnet: ">=10" },
  status: "stable",
};

test("packageSoftware describes a NuGet package", () => {
  assert.deepEqual(packageSoftware(manifest), {
    name: "Example",
    description: "An example Umbraco package.",
    softwareRequirements: "Umbraco CMS 17.1 through 19.x",
    downloadUrl: "https://www.nuget.org/packages/Example",
    license: "MIT",
    price: 0,
    sameAs: [
      "https://www.nuget.org/packages/Example",
      "https://marketplace.umbraco.com/package/example",
      "https://github.com/thebuilder/example",
    ],
  });
});

test("packageSoftware sends npm packages to npm, and leaves out links a package doesn't have", () => {
  const { nuget, marketplace, ...links } = manifest.links;
  const npm = packageSoftware({ ...manifest, links: { ...links, npm: "https://www.npmjs.com/package/example" } });
  assert.equal(npm.downloadUrl, "https://www.npmjs.com/package/example");
  assert.deepEqual(npm.sameAs, ["https://www.npmjs.com/package/example", "https://github.com/thebuilder/example"]);

  const unreleased = packageSoftware({ ...manifest, links });
  assert.equal("downloadUrl" in unreleased, false);
  assert.deepEqual(unreleased.sameAs, ["https://github.com/thebuilder/example"]);
});
