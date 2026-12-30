import { defineUmbracoPackage, docsTheme, packageSoftware } from "@thebuilder/umbraco-docs";
import { pageflock } from "@thebuilder/umbraco-docs/analytics";
import { docsHeader } from "@thebuilder/umbraco-docs/header";
import { defineConfig } from "blume";
import { vercel } from "blume/analytics";

const fixture = defineUmbracoPackage({
  id: "thebuilder.fixture",
  name: "Fixture",
  summary: "Compatibility fixture for the shared documentation package.",
  links: {
    docs: "https://example.com/fixture",
    nuget: "https://www.nuget.org/packages/TheBuilder.Fixture",
    github: "https://github.com/thebuilder/fixture",
  },
  logo: "/logo.png",
  compatibility: { umbraco: ">=17 <19" },
  status: "stable",
});

export default defineConfig({
  title: "Fixture 2.3.2",
  description: "Compatibility fixture.",
  github: { owner: "thebuilder", repo: "fixture" },
  integrations: [docsHeader()],
  content: { root: "content" },
  navigation: { tabs: [{ label: "Docs", path: "/", href: "/overview" }] },
  deployment: { site: "https://example.com" },
  seo: { og: { enabled: false }, software: packageSoftware(fixture), metatags: { "color-scheme": "light dark" } },
  analytics: [vercel(), pageflock("fixture-thebuilder-dk")],
  theme: { ...docsTheme, mode: "system" },
});
