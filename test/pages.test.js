import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { test } from "node:test";
import { AR, EN } from "../public/js/text.js";

const site = new URL("../public/", import.meta.url);
const PAGES = { "": "introTitle", "android/": "title", "ios/": "iosTitle", "windows/": "winTitle" };
const read = path => readFile(new URL(`${path}index.html`, site), "utf8");

test("every wording of the four pages has its English, and its Arabic is the same wherever it is repeated", async () => {
  const seen = { ...AR };
  for (const [path, title] of Object.entries(PAGES)) {
    const html = await read(path);
    assert.ok(html.includes(`data-title="${title}"`), path);
    assert.ok(EN[title], title);
    for (const [, key, arabic] of html.matchAll(/data-t="(\w+)"[^>]*>([^<]*)</g)) {
      assert.ok(EN[key], `${path}: ${key}`);
      assert.equal(arabic, seen[key] ??= arabic, `${path}: ${key}`);
    }
  }
});

test("each page has its own address, and every file and page it names is there", async () => {
  for (const path of Object.keys(PAGES)) {
    const html = await read(path);
    for (const name of ['rel="canonical" href', 'property="og:url" content']) assert.ok(html.includes(`${name}="https://arabicholybible-saneksar.vercel.app/${path}"`), `${path}: ${name}`);
    for (const [, file] of html.matchAll(/(?:href|src)="\/([^"#?]*)/g)) await access(new URL(/\/$|^$/.test(file) ? `${file}index.html` : file, site));
  }
});

test("the first page leads to the three pages, the iPhone and Windows pages to two apps in their stores, and to the Katameros in TestFlight and on its site", async () => {
  const links = html => [...html.slice(html.indexOf("<main>"), html.indexOf("</main>")).matchAll(/<a [^>]*href="([^"]*)"/g)].map(m => m[1]);
  assert.deepEqual(links(await read("")), ["/android/", "/ios/", "/windows/"]);
  assert.deepEqual(links(await read("ios/")), ["https://apps.apple.com/app/id6850920197", "https://apps.apple.com/app/id6850948262", "https://testflight.apple.com/join/Sp1zBMGG",
    "https://apps.apple.com/app/testflight/id899247664", "https://testflight.apple.com/join/Sp1zBMGG", "https://katamaras.vercel.app/"]);
  assert.deepEqual(links(await read("windows/")), ["https://apps.microsoft.com/detail/9NB8LTBVNLBN", "https://apps.microsoft.com/detail/9PHDJ463BB50", "https://katamaras.vercel.app/"]);
});

test("every page leads to the two apps' Facebook Pages, and the sitemap names the four pages and nothing else", async () => {
  for (const path of Object.keys(PAGES)) {
    const html = await read(path);
    for (const page of ["ArabicBible73", "ArabicSynaxarium"]) assert.ok(html.includes(`href="https://www.facebook.com/${page}"`), `${path}: ${page}`);
  }
  const text = name => readFile(new URL(name, site), "utf8");
  assert.ok((await text("robots.txt")).includes("Sitemap: https://arabicholybible-saneksar.vercel.app/sitemap.xml"));
  assert.deepEqual([...(await text("sitemap.xml")).matchAll(/<loc>https:\/\/arabicholybible-saneksar\.vercel\.app\/([^<]*)<\/loc>/g)].map(m => m[1]), Object.keys(PAGES));
  assert.equal(JSON.parse((await read("")).match(/<script type="application\/ld\+json">([^]*?)<\/script>/)[1])["@type"], "WebSite");
});

test("the words shown with the shared picture name the store of each page, and the first page names all three", async () => {
  const STORES = { "": ["Google Play", "App Store", "Microsoft Store"], "ios/": ["App Store"], "windows/": ["Microsoft Store"] };
  for (const [path, names] of Object.entries(STORES)) {
    const words = (await read(path)).match(/property="og:description" content="([^"]*)"/)[1];
    for (const name of names) assert.ok(words.includes(name), `${path}: ${name}`);
  }
});

test("search engines get a title and a description of their own for each page, short enough to be shown, and the page's place in the site", async () => {
  const titles = new Set(), site = "https://arabicholybible-saneksar.vercel.app/";
  for (const [path, key] of Object.entries(PAGES)) {
    const html = await read(path), title = html.match(/<title>([^<]*)</)[1], words = html.match(/name="description" content="([^"]*)"/)[1];
    titles.add(title);
    assert.ok(title.length <= 70, `${path}: title ${title.length}`);
    assert.ok(words.length >= 110 && words.length <= 165, `${path}: description ${words.length}`);
    if (AR[key]) assert.equal(AR[key], title, path);     // text.js puts this one back when the page returns to Arabic
    if (!path) continue;
    const place = JSON.parse(html.match(/<script type="application\/ld\+json">([^]*?)<\/script>/)[1]);
    assert.equal(place["@type"], "BreadcrumbList");
    assert.deepEqual(place.itemListElement.map(step => step.item), [site, site + path]);
  }
  assert.equal(titles.size, Object.keys(PAGES).length);
});
