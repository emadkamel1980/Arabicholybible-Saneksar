import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { picturePdf } from "../public/js/pdf.js";
import { LINKS } from "../server/app.js";

const urls = text => [...text.matchAll(/\/URI \(([^)]*)\)/g)].map(m => m[1]).sort();

test("the ready text PDFs carry the links that the page gives", async () => {
  for (const lang of ["ar", "en"]) {
    const text = await readFile(new URL(`../public/files/links-${lang}.pdf`, import.meta.url), "latin1");
    assert.deepEqual(urls(text), Object.values(LINKS).sort(), `${lang}: run npm run links-pdf`);
  }
});

test("the picture PDF has a link over each app and a right table of contents", async () => {
  const jpeg = new Uint8Array(await readFile(new URL("../public/img/share.jpg", import.meta.url)));
  const areas = Object.values(LINKS).map((url, i) => ({ x: 40, y: 412 + i * 178, width: 1000, height: 158, url }));
  const blob = picturePdf({ jpeg, pixels: { width: 1200, height: 630 }, width: 1080, height: 780, areas, title: "روابط (1)", lang: "ar" });
  const text = Buffer.from(await blob.arrayBuffer()).toString("latin1");
  assert.deepEqual(urls(text), Object.values(LINKS).sort());
  assert.match(text, /\/Rect \[20 105 520 184\]/);
  const table = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.equal(text.slice(table, table + 4), "xref");
  const starts = [...text.slice(table).matchAll(/^(\d{10}) 00000 n $/gm)].map(m => Number(m[1]));
  assert.equal(starts.length, 8);
  starts.forEach((at, i) => assert.ok(text.startsWith(`${i + 1} 0 obj\n`, at)));
});
