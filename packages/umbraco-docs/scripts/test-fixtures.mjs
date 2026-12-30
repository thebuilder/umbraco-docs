import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn("corepack", ["pnpm", ...args], { stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`pnpm ${args.join(" ")} exited with ${code ?? "no status"}`)));
  });
}

const directories = ["fixtures/blume-1.4.3", "fixtures/blume-1.6.4", "fixtures/blume-2.3.2"];

for (const directory of directories) {
  await run(["--dir", directory, "install", "--ignore-workspace", "--frozen-lockfile"]);
  await run(["--dir", directory, "build"]);

  const html = await readFile(`${directory}/.blume-verify/dist/index.html`, "utf8");
  assert.match(html, /property="og:image"/);
  assert.match(html, /data-udocs-root/);
  assert.match(html, /data-udocs-copy="dotnet add package TheBuilder\.Fixture"/);
  assert.match(html, /Related package/);
  // The hero words the manifest's compatibility the same way on every site.
  assert.match(html, /class="udocs-hero__compatibility"[^>]*>Umbraco CMS 17 through 18\.x</);
  assert.match(html, /astro:page-load/);
  // The family puts no eyebrow text above headings: a section starts with its gradient line and heading.
  assert.match(html, /class="udocs-section-heading__rule"/);
  assert.doesNotMatch(html, /eyebrow/);
  // Only this fixture opts into the particle hero; the others prove a site without vgpu still builds.
  if (directory.endsWith("2.3.2")) {
    assert.match(html, /data-udocs-particles/);
    // docsHeader() links the repository in the header of the landing page and the docs pages, and
    // the hero has no link of its own.
    const docsHtml = await readFile(`${directory}/.blume-verify/dist/overview/index.html`, "utf8");
    for (const page of [html, docsHtml]) {
      const header = page.slice(page.indexOf("data-blume-header"), page.indexOf("</header>"));
      assert.equal(header.match(/href="https:\/\/github\.com\/thebuilder\/fixture"/g)?.length, 1);
      assert.match(header, /data-blume-search-open/);
    }
    // The landing page's menu lists the docs pages too, not only the tabs.
    const drawer = html.slice(html.indexOf('id="blume-nav-drawer"'), html.indexOf("</aside>"));
    assert.match(drawer, /href="\/guide"/);
    const hero = html.slice(html.indexOf('class="udocs-hero"'), html.indexOf("</section>"));
    assert.doesNotMatch(hero, /github\.com/);
    // Both the related packages and the footer lead to the hub.
    assert.equal(html.match(/href="https:\/\/umbraco\.thebuilder\.dk\/"/g)?.length, 2);
    const footer = html.slice(html.indexOf('class="udocs-footer"'));
    assert.match(footer, />NuGet<[\s\S]*>Marketplace</);
    assert.doesNotMatch(footer, />npm</);
    // pageflock() puts Pageflock's script, with the site's ID, in the page head.
    const head = html.slice(0, html.indexOf("</head>"));
    assert.match(head, /<script[^>]*src="https:\/\/e\.pageflock\.com\/s\.auto\.js"[^>]*>/);
    assert.match(head, /<script[^>]*data-site="fixture-thebuilder-dk"[^>]*>/);
    // An element the head doesn't allow ends it early, which moves the stylesheets after it to the
    // body, and Safari then paints the page unstyled. vercel() brings one unless docsHeader() swaps it.
    for (const page of [html, docsHtml]) {
      const tags = page
        .slice(page.indexOf("<head>") + 6, page.indexOf("</head>"))
        .replace(/<!--.*?-->/gs, "")
        .replace(/<(script|style|title)\b([^>]*)>.*?<\/\1>/gs, "<$1$2>")
        .matchAll(/<([a-z][\w-]*)/g);
      const names = new Set([...tags].map((match) => match[1]));
      assert.deepEqual([...names].filter((name) => !["base", "link", "meta", "script", "style", "title"].includes(name)), []);
      assert.match(page, /<meta name="udocs-vercel-analytics"/);
    }
    // packageSoftware() describes the package on the homepage, for search engines and AI agents.
    const jsonLd = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(head)[1]);
    const software = jsonLd["@graph"].find((node) => node["@type"] === "SoftwareApplication");
    assert.equal(software.name, "Fixture");
    assert.equal(software.softwareRequirements, "Umbraco CMS 17 through 18.x");
    assert.equal(software.downloadUrl, "https://www.nuget.org/packages/TheBuilder.Fixture");
    // The shared diagram style reaches the site's stylesheet through its theme.css import.
    const assets = `${directory}/.blume-verify/dist/_astro`;
    const sheets = (await readdir(assets)).filter((file) => file.endsWith(".css"));
    const css = (await Promise.all(sheets.map((file) => readFile(`${assets}/${file}`, "utf8")))).join("");
    assert.match(css, /--udocs-diagram-quiet/);
  }
  else assert.doesNotMatch(html, /data-udocs-particles/);
  // 1.4.3 keeps the centered hero with its small logo; the others split it, and 1.6.4 draws its
  // logo large beside the text, where 2.3.2's particles form instead.
  if (directory.endsWith("1.4.3")) {
    assert.match(html, /data-layout="centered"/);
    assert.match(html, /class="udocs-hero__logo"/);
    assert.doesNotMatch(html, /data-udocs-hero-art/);
  } else {
    assert.match(html, /data-layout="split"/);
    assert.match(html, /data-udocs-hero-art/);
    assert.doesNotMatch(html, /class="udocs-hero__logo"/);
    if (directory.endsWith("1.6.4")) assert.match(html, /class="udocs-hero__art-logo"/);
  }
}
