import assert from "node:assert/strict";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { site } from "./helper.js";
import { fill } from "./demo-data.js";

test("the three files hold every row and column, for each report on its own", async () => {
  const { db, admin } = await site();
  await fill(db);
  await db.query(`UPDATE registrations SET name = '=HYPERLINK("http://x")' WHERE id = 3`);
  const owner = await admin();
  for (const kind of ["registrations", "visitors"]) {
    const { data: { total, columns } } = await owner.get(`/api/admin/report?kind=${kind}`);
    const csv = (await owner.get(`/api/admin/export?kind=${kind}&format=csv`)).data.toString("utf8");
    assert.equal(csv.charCodeAt(0), 0xfeff);
    const lines = csv.slice(1).trimEnd().split("\r\n");
    assert.equal(lines.length, total + 1);
    assert.equal(lines[0], columns.map(c => c.title).join(","));
    const book = await owner.get(`/api/admin/export?kind=${kind}&format=xlsx`);
    const sheet = strFromU8(unzipSync(book.data)["xl/worksheets/sheet1.xml"]);
    assert.equal(sheet.match(/<row /g).length, total + 1);
    assert.equal(sheet.match(/<c /g).length, (total + 1) * columns.length);
    const pdf = await owner.get(`/api/admin/export?kind=${kind}&format=pdf`);
    assert.equal(pdf.data.subarray(0, 5).toString(), "%PDF-");
    assert.match(pdf.headers.get("content-disposition"), new RegExp(`^attachment; filename="${kind}-[\\d-]+\\.pdf"$`));
    if (kind === "registrations") assert.ok(csv.includes(`"'=HYPERLINK(""http://x"")"`), "a formula stays text");
  }
  const part = (await owner.get("/api/admin/export?kind=registrations&format=csv&status=joined")).data.toString("utf8").trimEnd().split("\r\n");
  assert.ok(part.length > 1 && part.slice(1).every(l => l.includes("انضم للاختبار")), "the file follows the filter on the screen");
  const play = (await owner.get("/api/admin/export?format=play")).data.toString("utf8").trimEnd().split("\r\n");
  const kept = (await db.query("SELECT email FROM registrations WHERE status NOT IN ('pending', 'rejected') ORDER BY id")).rows.map(r => r.email);
  assert.ok(play.every(l => /^[\w.]+@example\.com$/.test(l)));
  assert.deepEqual(play, kept, "Play replaces its list on upload, so the file keeps the earlier testers and leaves out the rest");
  assert.equal((await owner.get("/api/admin/export?kind=visitors&format=exe")).status, 400);
});
