import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { AR, EN } from "../public/js/admin-text.js";
import { fill } from "./demo-data.js";
import { site } from "./helper.js";

const ARABIC = /[\u0600-\u06ff]/;

test("every text of the admin page has both languages", async () => {
  const [html, script] = await Promise.all(["admin/index.html", "js/admin.js"].map(name => readFile(new URL(`../public/${name}`, import.meta.url), "utf8")));
  const inPage = new Set([...html.matchAll(/data-(?:t|label)="(\w+)"/g)].map(m => m[1]).concat("qr"));
  for (const key of [...inPage, ...Object.keys(AR)]) assert.ok(EN[key] && !ARABIC.test(EN[key]), `English: ${key}`);
  for (const key of Object.keys(EN)) assert.ok(AR[key] || inPage.has(key), `Arabic: ${key}`);
  for (const [, key] of script.matchAll(/\bt\("(\w+)"/g)) assert.ok(EN[key], `used in the script: ${key}`);
  const bare = html.replace(/<title>.*?<\/title>/, "").replace(/<[^>]*data-t="[^>]*>[^<]*/g, "").match(/>[^<]*[\u0600-\u06ff][^<]*</g);
  assert.equal(bare, null, "an Arabic text without its key");
});

test("the reports and their files are worded in the language asked for", async () => {
  const { db, admin } = await site();
  await fill(db);
  const owner = await admin();
  for (const kind of ["registrations", "visitors"]) {
    const [ar, en] = await Promise.all(["ar", "en"].map(async lang => (await owner.get(`/api/admin/report?kind=${kind}&lang=${lang}&sort=code&dir=asc`)).data));
    assert.deepEqual(en.rows.map(r => r.id), ar.rows.map(r => r.id));
    assert.ok(ar.columns.every(c => ARABIC.test(c.title)) && en.columns.every(c => !ARABIC.test(c.title)));
    assert.ok(Object.values(en.statuses).every(s => !ARABIC.test(s)));
    const own = en.columns.findIndex(c => c.key === "name");          // people's names stay as they wrote them
    for (const row of en.rows) assert.ok(row.cells.every((cell, i) => i === own || !ARABIC.test(cell)), row.cells.join(" | "));

    const csv = (await owner.get(`/api/admin/export?kind=${kind}&format=csv&lang=en`)).data.toString("utf8");
    assert.equal(csv.slice(1).split("\r\n")[0], en.columns.map(c => c.title).join(","));
    for (const [lang, right] of [["ar", true], ["en", false]]) {
      const sheet = strFromU8(unzipSync((await owner.get(`/api/admin/export?kind=${kind}&format=xlsx&lang=${lang}`)).data)["xl/worksheets/sheet1.xml"]);
      assert.equal(sheet.includes('rightToLeft="1"'), right);
    }
    assert.equal((await owner.get(`/api/admin/export?kind=${kind}&format=pdf&lang=en`)).data.subarray(0, 5).toString(), "%PDF-");
  }
  assert.ok((await owner.get("/api/admin/report?kind=visitors&lang=xx")).data.columns.every(c => ARABIC.test(c.title)), "Arabic is the default");
});
