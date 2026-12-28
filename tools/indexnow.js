// Tells Bing, Yandex and the other IndexNow search engines that the pages in public/sitemap.xml are new or changed.
// Google does not take part: it reads the sitemap itself. Run it after the update is live:  node tools/indexnow.js
import { readFile } from "node:fs/promises";

const site = "https://arabicholybible-saneksar.vercel.app/", key = "30839cb040c6afc5315c94f441a76422";   // any fixed key, published as public/<key>.txt
const sitemap = await readFile(new URL("../public/sitemap.xml", import.meta.url), "utf8");
const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
const answer = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST", headers: { "content-type": "application/json; charset=utf-8" },
  body: JSON.stringify({ host: new URL(site).host, key, keyLocation: site + key + ".txt", urlList }),
});
console.log("IndexNow: " + urlList.length + " addresses sent, answer " + answer.status + " (200 or 202 = received) " + (answer.ok ? "" : await answer.text()));
