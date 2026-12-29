import { defineUmbracoPackage, type UmbracoPackage } from "@thebuilder/umbraco-docs";

interface PackageGroup {
  id: string;
  title: string;
  packages: readonly UmbracoPackage[];
}

// The single list of TheBuilder Umbraco packages. The hub renders it in these groups and
// publishes it as /packages.json for package docs sites to read. `related` names the packages a
// docs site shows next to its own, so check those lists when you add a package.
export const packageGroups: readonly PackageGroup[] = [
  {
    id: "headless",
    title: "For headless frontends",
    packages: [
      defineUmbracoPackage({
        id: "thebuilder.cachetags",
        name: "Cache Tags",
        summary: "Tags Delivery API responses with cache keys, and purges exactly the right ones once every server has applied a change.",
        links: {
          docs: "https://cache-tags.thebuilder.dk/",
          nuget: "https://www.nuget.org/packages/TheBuilder.CacheTags",
          marketplace: "https://marketplace.umbraco.com/package/thebuilder.cachetags",
          github: "https://github.com/thebuilder/umbraco-cache-tags",
        },
        logo: "/logos/cache-tags.svg",
        compatibility: { umbraco: ">=17.4 <20", dotnet: ">=10" },
        status: "stable",
        categories: ["Headless", "Developer Tools"],
        related: ["thebuilder.deliveryapiinspector", "thebuilder.apioidc", "thebuilder.blurplaceholder"],
      }),
      defineUmbracoPackage({
        id: "thebuilder.apioidc",
        name: "API OIDC",
        summary: "Lets frontends call the Delivery API and your own endpoints with an OIDC token from their hosting platform, instead of a shared API key.",
        links: {
          docs: "https://api-oidc.thebuilder.dk/",
          nuget: "https://www.nuget.org/packages/TheBuilder.ApiOidc",
          marketplace: "https://marketplace.umbraco.com/package/thebuilder.apioidc",
          github: "https://github.com/thebuilder/umbraco-api-oidc",
        },
        logo: "/logos/api-oidc.svg",
        compatibility: { umbraco: ">=17.1 <20" },
        status: "preview",
        categories: ["Headless", "Developer Tools"],
        related: ["thebuilder.cachetags", "thebuilder.deliveryapiinspector", "thebuilder.apptranslations"],
      }),
      defineUmbracoPackage({
        id: "thebuilder.blurplaceholder",
        name: "Blur Placeholder",
        summary: "Generates a WebP, BlurHash or ThumbHash placeholder when an image is saved, ready for your frontend to show while the image loads.",
        links: {
          docs: "https://blur.thebuilder.dk/",
          nuget: "https://www.nuget.org/packages/TheBuilder.BlurPlaceholder",
          marketplace: "https://marketplace.umbraco.com/package/thebuilder.blurplaceholder",
          github: "https://github.com/thebuilder/blur-placeholder",
        },
        logo: "/logos/blur-placeholder.svg",
        compatibility: { umbraco: ">=17.1 <20", dotnet: ">=10" },
        status: "stable",
        categories: ["Developer Tools", "Media"],
        related: ["thebuilder.aiimagedisclosure", "thebuilder.cachetags", "charlietango.umbracorichtext"],
      }),
      defineUmbracoPackage({
        id: "charlietango.umbracorichtext",
        name: "Umbraco Rich Text",
        summary: "Renders the rich text JSON from the Umbraco Content Delivery API with React. You decide how each block and node is rendered.",
        links: {
          docs: "https://github.com/charlie-tango/umbraco-rich-text#readme",
          npm: "https://www.npmjs.com/package/@charlietango/umbraco-rich-text",
          github: "https://github.com/charlie-tango/umbraco-rich-text",
        },
        logo: "/logos/umbraco-rich-text.svg",
        compatibility: { umbraco: ">=12" },
        status: "stable",
        categories: ["Headless"],
        related: ["thebuilder.blurplaceholder", "thebuilder.cachetags", "thebuilder.deliveryapiinspector"],
      }),
    ],
  },
  {
    id: "editors",
    title: "For editors",
    packages: [
      defineUmbracoPackage({
        id: "thebuilder.webanalytics",
        name: "Web Analytics",
        summary: "Shows the traffic from Vercel Web Analytics or Plausible in the Umbraco backoffice, for the whole site and for each page.",
        links: {
          docs: "https://web-analytics.thebuilder.dk/",
          nuget: "https://www.nuget.org/packages/TheBuilder.WebAnalytics",
          marketplace: "https://marketplace.umbraco.com/package/thebuilder.webanalytics",
          github: "https://github.com/thebuilder/web-analytics",
        },
        logo: "/logos/web-analytics.svg",
        compatibility: { umbraco: ">=17.1 <20", dotnet: ">=10" },
        status: "stable",
        categories: ["Analytics", "Editor Tools"],
        related: ["thebuilder.apptranslations", "thebuilder.aiimagedisclosure", "thebuilder.schemacity"],
      }),
      defineUmbracoPackage({
        id: "thebuilder.apptranslations",
        name: "App Translations",
        summary: "Lets editors change the next-intl or i18next messages in your app from Umbraco. Your app fetches the changes when it runs.",
        links: {
          docs: "https://app-translations.thebuilder.dk/",
          nuget: "https://www.nuget.org/packages/TheBuilder.AppTranslations",
          marketplace: "https://marketplace.umbraco.com/package/thebuilder.apptranslations",
          github: "https://github.com/thebuilder/umbraco-app-translations",
        },
        logo: "/logos/app-translations.svg",
        compatibility: { umbraco: ">=17.1 <20", dotnet: ">=10" },
        status: "preview",
        categories: ["Editor Tools", "Headless"],
        related: ["thebuilder.apioidc", "thebuilder.webanalytics", "thebuilder.cachetags"],
      }),
      defineUmbracoPackage({
        id: "thebuilder.aiimagedisclosure",
        name: "AI Image Disclosure",
        summary: "Reads the C2PA Content Credentials on uploaded images and flags the ones that say they were made or edited with AI.",
        links: {
          docs: "https://ai-image-disclosure.thebuilder.dk/",
          nuget: "https://www.nuget.org/packages/TheBuilder.AIImageDisclosure",
          marketplace: "https://marketplace.umbraco.com/package/thebuilder.aiimagedisclosure",
          github: "https://github.com/thebuilder/umbraco-ai-image-disclosure",
        },
        logo: "/logos/ai-image-disclosure.svg",
        compatibility: { umbraco: ">=17.3 <20", dotnet: ">=10" },
        status: "preview",
        categories: ["Artificial Intelligence", "Editor Tools"],
        related: ["thebuilder.blurplaceholder", "thebuilder.webanalytics", "thebuilder.apptranslations"],
      }),
    ],
  },
  {
    id: "developers",
    title: "For developers",
    packages: [
      defineUmbracoPackage({
        id: "thebuilder.deliveryapiinspector",
        name: "Delivery API Inspector",
        summary: "Adds an API tab to every document and media item in the backoffice, with the JSON the Delivery API returns for it.",
        links: {
          docs: "https://delivery-api-inspector.thebuilder.dk/",
          nuget: "https://www.nuget.org/packages/TheBuilder.DeliveryApiInspector",
          marketplace: "https://marketplace.umbraco.com/package/thebuilder.deliveryapiinspector",
          github: "https://github.com/thebuilder/umbraco-delivery-api-inspector",
        },
        logo: "/logos/delivery-api-inspector.svg",
        compatibility: { umbraco: ">=17.4 <20", dotnet: ">=10" },
        status: "stable",
        categories: ["Headless", "Developer Tools"],
        related: ["thebuilder.cachetags", "thebuilder.schemacity", "thebuilder.umbraco-cli"],
      }),
      defineUmbracoPackage({
        id: "thebuilder.schemacity",
        name: "Schema City",
        summary: "Shows your Document Types as a city in the backoffice, with the links between them, and flags schema problems before they ship.",
        links: {
          docs: "https://schema-city.thebuilder.dk/",
          nuget: "https://www.nuget.org/packages/TheBuilder.SchemaCity",
          marketplace: "https://marketplace.umbraco.com/package/thebuilder.schemacity",
          github: "https://github.com/thebuilder/umbraco-schema-city",
        },
        logo: "/logos/schema-city.svg",
        compatibility: { umbraco: ">=17 <20", dotnet: ">=10" },
        status: "preview",
        categories: ["Developer Tools", "Editor Tools"],
        related: ["thebuilder.deliveryapiinspector", "thebuilder.umbraco-cli", "thebuilder.webanalytics"],
      }),
      defineUmbracoPackage({
        id: "thebuilder.umbraco-cli",
        name: "Umbraco CLI",
        summary: "Read and change an Umbraco site from the command line, for coding agents and for people.",
        links: {
          docs: "https://umbraco-cli.thebuilder.dk/",
          npm: "https://www.npmjs.com/package/@thebuilder/umbraco-cli",
          github: "https://github.com/thebuilder/umbraco-cli",
        },
        logo: "/logos/umbraco-cli.svg",
        compatibility: { umbraco: ">=17 <20" },
        status: "preview",
        categories: ["Developer Tools", "Artificial Intelligence"],
        related: ["thebuilder.schemacity", "thebuilder.deliveryapiinspector", "thebuilder.cachetags"],
      }),
    ],
  },
];

export const packages = packageGroups.flatMap((group) => group.packages);
