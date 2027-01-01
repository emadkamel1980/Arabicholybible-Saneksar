import assert from "node:assert/strict";
import { test } from "node:test";
import { NET, PHONE, site } from "./helper.js";

const PERSON = { name: "  مينا   جرجس ", email: "Mina.Test@Gmail.com", phone: "٠١٠ ٠٠٠٠ ٠٠٠٠", lang: "ar", tz: "Africa/Cairo", hints: { platformVersion: "15.0.0", model: "SM-A546E", mobile: true } };

test("a visit, time on the page, then a registration", async () => {
  const { db, client, calls } = await site({ net: { "203.0.113.5": NET() } });
  const me = client();
  const first = await me.post("/api/visit", { lang: "ar", tz: "Africa/Cairo", referrer: "https://l.facebook.com/x?y=1" });
  assert.equal(first.status, 200);
  assert.match(first.headers.get("set-cookie"), /^__Host-visit=[\w-]+; Path=\/; .*HttpOnly; Secure; SameSite=Lax$/);
  await me.post("/api/visit", {});
  await db.query("UPDATE visitors SET seen_at = now() - interval '20 seconds'");
  await me.post("/api/beat", { seconds: 15 });
  await me.post("/api/beat", { seconds: 100 });                       // more than the time that passed
  await me.post("/api/beat", { seconds: -5 });
  const saved = await me.post("/api/register", PERSON);
  assert.deepEqual(Object.keys(saved.data.links), ["bible", "synaxarium", "katameros"]);
  const { rows: [r] } = await db.query("SELECT r.*, v.seconds, v.visits, v.referrer AS came FROM registrations r JOIN visitors v ON v.id = r.visitor_id");
  assert.equal(r.name, "مينا جرجس");
  assert.equal(r.email, "Mina.Test@Gmail.com");
  assert.equal(r.phone, "01000000000");
  assert.equal(r.status, "pending");
  assert.deepEqual([r.device, r.model, r.os, r.os_version, r.browser, r.vpn, r.isp, r.city, r.country], ["mobile", "SM-A546E", "Android", "15", "Chrome", "no", "Vodafone Egypt", "Cairo", "EG"]);
  assert.ok(r.seconds >= 15 && r.seconds <= 18, `seconds: ${r.seconds}`);
  assert.equal(r.visits, 1);
  assert.equal((await db.query("SELECT count(*)::int n FROM visitors")).rows[0].n, 1);
  assert.equal(calls.length, 1, "one address is looked up once");
});

test("moving between the pages keeps one visitor and the site they came from", async () => {
  const { db, client } = await site();
  const me = client();
  await me.post("/api/visit", { referrer: "https://l.facebook.com/x" });              // the first page
  await me.post("/api/visit", { referrer: "https://invite.test/" });                  // then the Android page
  await me.post("/api/register", { ...PERSON, referrer: "https://invite.test/" });
  const { rows } = await db.query("SELECT v.visits, v.referrer AS came, r.referrer FROM visitors v LEFT JOIN registrations r ON r.visitor_id = v.id");
  assert.deepEqual(rows, [{ visits: 1, came: "l.facebook.com", referrer: "l.facebook.com" }]);
});

test("the same address registers once, and nobody is told", async () => {
  const { db, client } = await site();
  const a = await client().post("/api/register", PERSON);
  const b = await client({ ip: "203.0.113.9" }).post("/api/register", { ...PERSON, name: "Someone Else", email: "MINA.test@gmail.com" });
  assert.deepEqual(a.data, b.data);
  const { rows } = await db.query("SELECT name FROM registrations");
  assert.deepEqual(rows.map(r => r.name), ["مينا جرجس"]);
});

test("wrong fields are named and nothing is saved", async () => {
  const { db, client } = await site();
  const me = client();
  assert.deepEqual((await me.post("/api/register", { name: "1", email: "a@b", phone: "12" })).data, { error: "check_fields", fields: ["name", "email", "phone"] });
  for (const email of ["a b@gmail", "x@y.z", "<b>@gmail.com", "a@@gmail.com", "", null, 5, "a@-x.com"])
    assert.equal((await me.post("/api/register", { ...PERSON, email })).status, 422, String(email));
  assert.equal((await me.post("/api/register", "not json")).status, 400);
  assert.equal((await me.post("/api/register", "x".repeat(20_000))).status, 413);
  assert.equal((await me.post("/api/register", { ...PERSON, website: "spam" })).status, 200);
  assert.equal((await db.query("SELECT count(*)::int n FROM registrations")).rows[0].n, 0);
  assert.equal((await me.post("/api/register", { ...PERSON, phone: "" })).status, 200, "the phone may be left empty");
});

test("other sites cannot send, and one address cannot flood", async () => {
  const { client } = await site();
  assert.equal((await client({ origin: "https://evil.example" }).post("/api/register", PERSON)).status, 403);
  assert.equal((await client({ origin: "" }).post("/api/register", PERSON)).status, 403);
  const me = client();
  let last;
  for (let i = 0; i < 41; i++) last = await me.post("/api/register", { ...PERSON, email: `a${i}@gmail.com` });
  assert.equal(last.status, 429);
  assert.ok(last.data.minutes > 0);
  assert.equal((await client({ ip: "203.0.113.77" }).post("/api/register", PERSON)).status, 200);
  assert.equal((await me.get("/api/nothing")).status, 404);
});

test("VPN states, the second source, and robots", async () => {
  const { db, client } = await site({ net: { "1.1.1.1": NET({ vpn: true }), "1.1.1.2": NET({ hosting: true }), "1.1.1.3": NET(), "1.1.1.4": "limit" } });
  for (const [ip, tz] of [["1.1.1.1", "Africa/Cairo"], ["1.1.1.2", "Africa/Cairo"], ["1.1.1.3", "America/New_York"], ["1.1.1.4", "Africa/Cairo"], ["1.1.1.5", "Africa/Cairo"]])
    await client({ ip }).post("/api/visit", { tz });
  await client({ ip: "1.1.1.6", ua: "facebookexternalhit/1.1" }).post("/api/visit", {});
  const { rows } = await db.query("SELECT ip, vpn, isp FROM visitors ORDER BY id");
  assert.deepEqual(rows.map(r => r.vpn), ["yes", "maybe", "maybe", "unknown", "unknown"]);
  assert.equal(rows[3].isp, "Fallback ISP");
  assert.equal(PHONE.includes("Android 10; K"), true);
});

test("without a database or a secret the site says so instead of failing", async () => {
  const { client } = await site({ env: { APP_SECRET: "short" } });
  assert.deepEqual((await client().post("/api/visit", {})).data, { error: "not_configured" });
});
