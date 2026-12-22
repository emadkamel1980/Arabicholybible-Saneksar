import assert from "node:assert/strict";
import { test } from "node:test";
import { ADMIN, ENV, site } from "./helper.js";
import { base32, totp } from "../server/security.js";
import { fill } from "./demo-data.js";

test("authenticator codes match the published examples (RFC 6238)", () => {
  const secret = base32(Buffer.from("12345678901234567890"));
  for (const [seconds, code] of [[59, "287082"], [1111111109, "081804"], [1234567890, "005924"], [20000000000, "353130"]])
    assert.equal(totp(secret, Math.floor(seconds / 30)), code);
});

test("the account is created once, only with the setup key", async () => {
  const { db, client, code } = await site();
  const me = client();
  assert.deepEqual((await me.get("/api/admin/state")).data, { signedIn: false, needsSetup: true });
  assert.equal((await me.post("/api/admin/setup", { setupKey: "guess", ...ADMIN })).data.error, "wrong_setup_key");
  const key = { setupKey: ENV.SETUP_KEY };
  for (const [password, error] of [["Short-1", "password_short"], ["111122223333", "password_simple"], ["admin.test-2026", "password_has_username"]])
    assert.equal((await me.post("/api/admin/setup", { ...key, username: ADMIN.username, password })).data.error, error);
  const first = (await me.post("/api/admin/setup", { ...key, ...ADMIN })).data;
  assert.match(first.qr, /^data:image\/png;base64,/);
  assert.equal((await me.post("/api/admin/setup", { ...key, sealed: first.sealed, code: "000000" })).data.error, "wrong_code");
  assert.equal((await me.post("/api/admin/setup", { ...key, sealed: `${first.sealed.slice(0, -4)}AAAA`, code: code(first.totp) })).data.error, "setup_expired");
  const done = await me.post("/api/admin/setup", { ...key, sealed: first.sealed, code: code(first.totp) });
  assert.equal(done.data.recovery.length, 8);
  assert.match(done.headers.get("set-cookie"), /^__Host-admin=.*HttpOnly; Secure; SameSite=Strict$/);
  assert.equal((await client().post("/api/admin/setup", { ...key, ...ADMIN })).data.error, "already_set_up");
  const { rows: [a] } = await db.query("SELECT * FROM admins");
  const kept = JSON.stringify(a);
  for (const secret of [ADMIN.password, first.totp, done.data.recovery[0]]) assert.ok(!kept.includes(secret), "no secret is kept readable");
});

test("signing in needs all three, a code works once, and guessing is stopped", async () => {
  const { client, admin, code, clock } = await site();
  const owner = await admin();
  const good = () => ({ ...ADMIN, code: code(owner.totp) });
  assert.equal((await client().post("/api/admin/login", good())).status, 401, "the code used at setup is spent");
  clock.at += 60_000;
  const wrong = [{ ...good(), password: "Correct-Horse-78" }, { ...good(), username: "other" }, { ...good(), code: "123" }, { ...good(), code: "" }, {}];
  for (const data of wrong) assert.deepEqual((await client({ ip: "198.51.100.9" }).post("/api/admin/login", data)).data, { error: "wrong_login" });
  const me = client();
  assert.equal((await me.post("/api/admin/login", { ...good(), username: "admin.test" })).status, 200);
  assert.equal((await client().post("/api/admin/login", good())).status, 401, "the same code again");
  const spare = { ...ADMIN, code: owner.recovery[0].toLowerCase() };
  assert.equal((await client({ ip: "198.51.100.2" }).post("/api/admin/login", spare)).status, 200);
  assert.equal((await client({ ip: "198.51.100.2" }).post("/api/admin/login", spare)).status, 401, "a spare code works once");
  clock.at += 60_000;
  const guesser = client({ ip: "198.51.100.3" });
  for (let i = 0; i < 8; i++) await guesser.post("/api/admin/login", { ...ADMIN, password: `guess-${i}`, code: "111111" });
  assert.equal((await guesser.post("/api/admin/login", good())).status, 429, "even the right answer waits now");
});

test("everything of the admin's is closed without a session, its token and its origin", async () => {
  const { db, client, admin } = await site();
  const owner = await admin();
  const outside = client();
  for (const path of ["report?kind=registrations", "export?kind=registrations&format=csv", "export?format=play", "audit"])
    assert.equal((await outside.get(`/api/admin/${path}`)).status, 401, path);
  for (const path of ["status", "delete", "password", "logout"]) assert.equal((await outside.post(`/api/admin/${path}`, { ids: [1] })).status, 401, path);
  assert.equal((await owner.post("/api/admin/status", { ids: [1], status: "approved" }, { "x-csrf": "wrong" })).status, 403);
  assert.equal((await owner.post("/api/admin/status", { ids: [1], status: "approved" }, { origin: "https://evil.example" })).status, 403);
  outside.jar.set("__Host-admin", "a".repeat(43));
  assert.equal((await outside.get("/api/admin/report?kind=visitors")).status, 401);
  await db.query("UPDATE sessions SET seen_at = now() - interval '61 minutes'");
  assert.equal((await owner.get("/api/admin/report?kind=visitors")).status, 401, "an idle session ends");
});

test("a new password closes the other sessions; signing out closes this one", async () => {
  const { client, admin, code, clock } = await site();
  const owner = await admin();
  clock.at += 60_000;
  const other = client();
  await other.post("/api/admin/login", { ...ADMIN, code: code(owner.totp) });
  assert.equal((await owner.post("/api/admin/password", { current: "no", password: "Another-Pass-99" })).data.error, "wrong_password");
  assert.equal((await owner.post("/api/admin/password", { current: ADMIN.password, password: "Another-Pass-99" })).status, 200);
  assert.equal((await other.get("/api/admin/audit")).status, 401);
  assert.equal((await owner.get("/api/admin/audit")).data.rows[0].event, "password_changed");
  await owner.post("/api/admin/logout");
  assert.equal((await owner.get("/api/admin/audit")).status, 401);
});

test("reports: search, filters, sorting, pages, statuses and deleting", async () => {
  const { db, admin } = await site();
  await fill(db);
  const owner = await admin();
  const get = async query => (await owner.get(`/api/admin/report?${query}`)).data;
  const all = await get("kind=registrations"), guests = await get("kind=visitors");
  assert.equal(all.total + guests.total, 104);
  assert.equal(all.rows.length, 50);
  assert.equal(guests.visitors, guests.total);
  assert.equal(new Set([...all.rows, ...(await get("kind=registrations&page=2")).rows].map(r => r.id)).size, all.total);
  const at = title => all.columns.findIndex(c => c.key === title);
  assert.deepEqual(all.columns.map(c => c.key), ["code", "name", "email", "phone", "status", "created_at", "ip", "device", "os", "os_version", "browser", "vpn", "isp", "place", "seconds"]);
  for (const c of all.columns) {
    const up = await get(`kind=registrations&sort=${c.key}&dir=asc`), down = await get(`kind=registrations&sort=${c.key}&dir=desc`);
    assert.equal(up.total, all.total); assert.equal(down.total, all.total);
  }
  const times = (await get("kind=registrations&sort=seconds&dir=asc")).rows.map(r => r.cells[at("seconds")]);
  assert.deepEqual(times, [...times].sort());
  for (const [q, column, part] of [["ايريني", "name", "إيريني"], ["vodafone", "isp", "Vodafone"], ["TESTER.5@", "email", "tester.5@"], ["(test)", "name", "(Test)"]]) {
    const found = await get(`kind=registrations&q=${encodeURIComponent(q)}`);
    assert.ok(found.total > 0, q);
    assert.ok(found.rows.every(r => r.cells[at(column)].includes(part)), q);
  }
  assert.equal((await get("kind=registrations&q=t-0003")).rows[0].id, 3);
  assert.equal((await get("kind=registrations&q=%25")).total, 0, "a percent sign is only a character");
  assert.equal((await get(`kind=registrations&q=${encodeURIComponent("' OR 1=1 --")}`)).total, 0);
  assert.equal((await get("kind=registrations&sort=id;drop table admins&dir=x")).total, all.total);
  const joined = await get("kind=registrations&status=joined");
  assert.equal(joined.total, all.counts.joined);
  assert.ok((await get("kind=visitors&vpn=yes")).rows.every(r => r.cells.includes("نعم")));
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date(Date.now() - 86400_000));
  const one = await get(`kind=registrations&from=${day}&to=${day}`);
  assert.ok(one.total > 0 && one.rows.every(r => r.cells[at("created_at")].startsWith(day)));

  assert.equal((await owner.post("/api/admin/status", { ids: [1, 2], status: "added" })).data.changed, 2);
  assert.equal((await get("kind=registrations&q=T-0001")).rows[0].status, "added");
  assert.equal((await owner.post("/api/admin/status", { ids: [1], status: "boss" })).status, 400);
  assert.equal((await owner.post("/api/admin/delete", { kind: "registrations", ids: [1, 2] })).data.deleted, 2);
  assert.equal((await get("kind=registrations")).total, all.total - 2);
  assert.equal((await get("kind=visitors")).total, guests.total, "a deleted person does not come back as a visitor");
  assert.equal((await owner.post("/api/admin/delete", { kind: "visitors", ids: [guests.rows[0].id] })).data.deleted, 1);
});
