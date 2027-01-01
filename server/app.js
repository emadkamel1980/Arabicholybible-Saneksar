// Every /api/... address. Takes a web Request and gives a web Response, so the same code runs on Vercel, on this
// computer (tools/dev.js) and in the tests.
import QRCode from "qrcode";
import { TECH } from "./db.js";
import { describe, isBot } from "./device.js";
import { toCsv, toPdf, toXlsx } from "./export.js";
import { lookup, vpnState } from "./ipinfo.js";
import { columnsOf, isReport, isStatus, readReport, reportNote, reportTitle, statusesIn, when } from "./report.js";
import * as sec from "./security.js";

export const LINKS = {
  bible: "https://play.google.com/apps/testing/com.emadkamel.arabicholybible",
  synaxarium: "https://play.google.com/apps/testing/com.emadkamel.arabicsynaxarium",
  katameros: "https://play.google.com/apps/testing/com.emadkamel.arabickatameros",
};
const VISITOR = "__Host-visit", SESSION = "__Host-admin";
const IDLE_MINUTES = 60, MAX_HOURS = 12;
const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;

class Refusal extends Error {
  constructor(status, code, extra) { super(code); Object.assign(this, { status, code, extra }); }
}

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const cookie = (name, value, { seconds, strict }) =>
  `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=${strict ? "Strict" : "Lax"}`;
const readCookie = (request, name) =>
  (request.headers.get("cookie") ?? "").split(/;\s*/).find(c => c.startsWith(`${name}=`))?.slice(name.length + 1) ?? "";
const line = (value, max) => typeof value === "string" ? value.normalize("NFC").replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

export function createApp({ db, env, fetcher = fetch, now = () => Date.now() }) {
  const secret = env.APP_SECRET ?? "";

  /* ---------- Helpers ---------- */

  const ipOf = request => (request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim().replace(/^::ffff:/, "").slice(0, 45);
  const agentOf = request => line(request.headers.get("user-agent") ?? "", 300);

  async function body(request) {
    const text = await request.text();
    if (text.length > 12_000) throw new Refusal(413, "too_large");
    try {
      const data = JSON.parse(text || "{}");
      if (data && typeof data === "object" && !Array.isArray(data)) return data;
    } catch { /* answered below */ }
    throw new Refusal(400, "bad_request");
  }

  /** Counts one try under a key; refuses when there were more than `max` within `minutes`. */
  async function limit(name, who, max, minutes) {
    const { rows } = await db.query(
      `INSERT INTO limits(key, count, reset_at) VALUES ($1, 1, now() + make_interval(mins => $2))
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN limits.reset_at <= now() THEN 1 ELSE limits.count + 1 END,
         reset_at = CASE WHEN limits.reset_at <= now() THEN EXCLUDED.reset_at ELSE limits.reset_at END
       RETURNING count, ceil(extract(epoch FROM reset_at - now()) / 60)::int AS minutes`,
      [`${name}:${sec.keyed(secret, "limit", who)}`, minutes]);
    if (rows[0].count > max) throw new Refusal(429, "too_many", { minutes: Math.max(1, rows[0].minutes) });
  }
  const forget = (name, who) => db.query("DELETE FROM limits WHERE key = $1", [`${name}:${sec.keyed(secret, "limit", who)}`]);

  const audit = (request, event, detail = "") =>
    db.query("INSERT INTO audit(event, ip, agent, detail) VALUES ($1, $2, $3, $4)", [event, ipOf(request), agentOf(request), detail]);

  /* ---------- The invitation pages ---------- */

  async function technical(request, info) {
    const ip = ipOf(request);
    const device = describe(request.headers.get("user-agent") ?? "", info);
    const net = await lookup(db, ip, { key: env.PROXYCHECK_KEY, fetcher });
    const geo = name => { try { return decodeURIComponent(request.headers.get(`x-vercel-ip-${name}`) ?? ""); } catch { return ""; } };
    const zone = line(info.tz, 60);
    let referrer = "";
    try { referrer = info.referrer ? new URL(info.referrer).host : ""; } catch { /* not an address */ }
    return {
      ...device, ip, vpn: vpnState(net ?? (geo("timezone") ? { tz: geo("timezone") } : null), zone), isp: net?.isp ?? "",
      country: net?.country || geo("country"), region: net?.region || "", city: net?.city || geo("city"),
      tz: zone, referrer: referrer === request.headers.get("host") ? "" : referrer.slice(0, 100),
    };
  }

  /** Keeps the site a person came from: moving between the pages here has none, and must not wipe it. */
  async function saveVisitor(request, data, tech) {
    const lang = data.lang === "en" ? "en" : "ar", values = TECH.map(c => tech[c] ?? "");
    const vid = readCookie(request, VISITOR);
    if (/^[\w-]{20,60}$/.test(vid)) {
      const { rows } = await db.query(
        `UPDATE visitors SET visits = visits + CASE WHEN seen_at < now() - interval '30 minutes' THEN 1 ELSE 0 END,
           seen_at = now(), lang = $2, ${TECH.map((c, i) => `${c} = ${c === "referrer" ? `COALESCE(NULLIF($${i + 3}, ''), referrer)` : `$${i + 3}`}`).join(", ")} WHERE vid = $1 RETURNING id, referrer`,
        [sec.sha256(vid), lang, ...values]);
      if (rows[0]) return rows[0];
    }
    const fresh = sec.randomToken(24);
    const { rows } = await db.query(
      `INSERT INTO visitors(vid, lang, ${TECH.join(", ")}) VALUES ($1, $2, ${TECH.map((_, i) => `$${i + 3}`).join(", ")}) RETURNING id`,
      [sec.sha256(fresh), lang, ...values]);
    return { id: rows[0].id, referrer: tech.referrer, headers: { "set-cookie": cookie(VISITOR, fresh, { seconds: 180 * 86400 }) } };
  }

  async function visit(request) {
    const data = await body(request);
    if (isBot(agentOf(request))) return json({ ok: true });
    await limit("visit", ipOf(request), 400, 60);          // two pages for most people
    const { headers } = await saveVisitor(request, data, await technical(request, data));
    return json({ ok: true }, 200, headers);
  }

  /** Adds the seconds the page was really on the screen, never more than the time that has passed. */
  async function beat(request) {
    const { seconds } = await body(request);
    const vid = readCookie(request, VISITOR);
    if (vid && Number.isInteger(seconds) && seconds > 0 && seconds <= 120)
      await db.query(
        `UPDATE visitors SET seconds = seconds + LEAST($2::int, ceil(extract(epoch FROM now() - seen_at))::int + 1), seen_at = now() WHERE vid = $1`,
        [sec.sha256(vid), seconds]);
    return json({ ok: true });
  }

  async function register(request) {
    const data = await body(request);
    const name = line(data.name, 100), email = line(data.email, 254).replaceAll(" ", "");
    const phone = sec.latinDigits(line(data.phone, 40)).replace(/[\s().-]/g, "").replace(/^00/, "+");
    const wrong = [];
    if (name.length < 2 || !/\p{L}/u.test(name)) wrong.push("name");
    if (!EMAIL.test(email)) wrong.push("email");
    if (phone && !/^\+?\d{7,15}$/.test(phone)) wrong.push("phone");
    if (wrong.length) throw new Refusal(422, "check_fields", { fields: wrong });
    // A field people cannot see: only programs that fill every field write in it. They get the same answer.
    if (data.website) return json({ ok: true, links: LINKS });
    await limit("register", ipOf(request), 40, 60);      // phone companies put many people behind one address

    const tech = await technical(request, data);
    const visitor = await saveVisitor(request, data, tech);
    const key = email.toLowerCase();
    const known = await db.query("SELECT id FROM registrations WHERE email_key = $1", [key]);
    // An address already registered keeps its first record, and the answer does not say so to whoever typed it.
    if (!known.rows[0])
      await db.query(
        `INSERT INTO registrations(visitor_id, name, email, email_key, phone, lang, ${TECH.join(", ")})
         VALUES ($1, $2, $3, $4, $5, $6, ${TECH.map((_, i) => `$${i + 7}`).join(", ")}) ON CONFLICT (email_key) DO NOTHING`,
        [visitor.id, name, email, key, phone || null, data.lang === "en" ? "en" : "ar", ...TECH.map(c => (c === "referrer" ? visitor.referrer : tech[c]) ?? "")]);
    return json({ ok: true, links: LINKS }, 200, visitor.headers);
  }

  /* ---------- The admin's sign-in ---------- */

  const adminExists = async () => (await db.query("SELECT 1 FROM admins LIMIT 1")).rows.length > 0;

  async function session(request) {
    const token = readCookie(request, SESSION);
    if (!token) return null;
    const { rows } = await db.query(
      `UPDATE sessions s SET seen_at = now() FROM admins a
       WHERE s.token = $1 AND a.id = s.admin_id AND s.seen_at > now() - make_interval(mins => ${IDLE_MINUTES})
         AND s.created_at > now() - make_interval(hours => ${MAX_HOURS})
       RETURNING s.token, s.csrf, a.id AS admin_id, a.username, a.pass_hash, a.totp, a.totp_step`, [sec.sha256(token)]);
    return rows[0] ?? null;
  }

  async function openSession(request, adminId) {
    const token = sec.randomToken(), csrf = sec.randomToken(24);
    await db.query("DELETE FROM sessions WHERE seen_at < now() - interval '1 day'");
    await db.query("INSERT INTO sessions(token, admin_id, csrf, ip, agent) VALUES ($1, $2, $3, $4, $5)", [sec.sha256(token), adminId, csrf, ipOf(request), agentOf(request)]);
    return { csrf, headers: { "set-cookie": cookie(SESSION, token, { seconds: MAX_HOURS * 3600, strict: true }) } };
  }

  async function state(request) {
    const who = await session(request);
    return json(who ? { signedIn: true, username: who.username, csrf: who.csrf } : { signedIn: false, needsSetup: !(await adminExists()) });
  }

  async function setup(request) {
    const data = await body(request);
    await limit("setup", ipOf(request), 10, 30);
    if (await adminExists()) throw new Refusal(403, "already_set_up");
    if (!env.SETUP_KEY || env.SETUP_KEY.length < 16 || !sec.same(data.setupKey ?? "", env.SETUP_KEY)) {
      await audit(request, "setup_refused");
      throw new Refusal(403, "wrong_setup_key");
    }
    if (!data.sealed) {
      const username = line(data.username, 40);
      if (!/^[\p{L}\p{N}._@-]{3,40}$/u.test(username)) throw new Refusal(422, "bad_username");
      const weak = sec.weakPassword(data.password, username);
      if (weak) throw new Refusal(422, `password_${weak}`);
      const totp = sec.newTotpSecret();
      const url = `otpauth://totp/${encodeURIComponent(`Testers invite:${username}`)}?secret=${totp}&issuer=${encodeURIComponent("Testers invite")}`;
      const sealed = sec.seal(secret, "setup", { username, hash: await sec.hashPassword(secret, data.password), totp, until: now() + 15 * 60_000 });
      return json({ totp, qr: await QRCode.toDataURL(url, { margin: 2, width: 240 }), sealed });
    }
    const kept = sec.unseal(secret, "setup", data.sealed);
    if (!kept || kept.until < now()) throw new Refusal(400, "setup_expired");
    const step = sec.checkTotp(kept.totp, sec.latinDigits(data.code).trim(), 0, now());
    if (!step) throw new Refusal(422, "wrong_code");
    const codes = sec.recoveryCodes();
    const { rows } = await db.query(
      `INSERT INTO admins(username, pass_hash, totp, totp_step, recovery) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING id`,
      [kept.username, kept.hash, sec.seal(secret, "totp", kept.totp), step, JSON.stringify(codes.map(c => sec.keyed(secret, "recovery", sec.cleanRecovery(c))))]);
    if (!rows[0]) throw new Refusal(403, "already_set_up");
    await audit(request, "admin_created", kept.username);
    const { csrf, headers } = await openSession(request, rows[0].id);
    return json({ recovery: codes, csrf, username: kept.username }, 200, headers);
  }

  let decoy;
  async function login(request) {
    const data = await body(request), ip = ipOf(request);
    await limit("login", ip, 8, 15);
    await limit("login-all", "everyone", 100, 60);
    const { rows: [admin] } = await db.query("SELECT * FROM admins LIMIT 1");
    const password = typeof data.password === "string" ? data.password.slice(0, 200) : "";
    // The same work is done for a wrong name, so the time taken does not say which part was wrong.
    const rightPassword = await sec.checkPassword(secret, password, admin?.pass_hash ?? (decoy ??= await sec.hashPassword(secret, sec.randomToken())));
    const rightName = Boolean(admin) && sec.same(line(data.username, 40).toLowerCase(), admin.username.toLowerCase());
    let passed = false;
    if (rightName && rightPassword) {
      const code = sec.latinDigits(data.code).trim();
      if (/^\d{6}$/.test(code)) {
        const step = sec.checkTotp(sec.unseal(secret, "totp", admin.totp), code, admin.totp_step, now());
        // The step is taken inside the update, so one code cannot open two sessions.
        passed = step > 0 && (await db.query("UPDATE admins SET totp_step = $1 WHERE id = $2 AND totp_step < $1 RETURNING id", [step, admin.id])).rows.length > 0;
      } else if (code) {
        const used = sec.keyed(secret, "recovery", sec.cleanRecovery(code));
        passed = (await db.query("UPDATE admins SET recovery = recovery - $1::text WHERE id = $2 AND recovery ? $1::text RETURNING id", [used, admin.id])).rows.length > 0;
      }
    }
    if (!passed) {
      await audit(request, "login_failed");
      throw new Refusal(401, "wrong_login");
    }
    await forget("login", ip);
    await audit(request, "login");
    const { csrf, headers } = await openSession(request, admin.id);
    return json({ csrf, username: admin.username }, 200, headers);
  }

  async function logout(request, who) {
    await db.query("DELETE FROM sessions WHERE token = $1", [who.token]);
    await audit(request, "logout");
    return json({ ok: true }, 200, { "set-cookie": cookie(SESSION, "", { seconds: 0, strict: true }) });
  }

  async function changePassword(request, who) {
    const data = await body(request);
    await limit("password", String(who.admin_id), 8, 15);
    if (!(await sec.checkPassword(secret, String(data.current ?? "").slice(0, 200), who.pass_hash))) throw new Refusal(403, "wrong_password");
    const weak = sec.weakPassword(data.password, who.username);
    if (weak) throw new Refusal(422, `password_${weak}`);
    await db.query("UPDATE admins SET pass_hash = $1 WHERE id = $2", [await sec.hashPassword(secret, data.password), who.admin_id]);
    await db.query("DELETE FROM sessions WHERE admin_id = $1 AND token <> $2", [who.admin_id, who.token]);
    await audit(request, "password_changed");
    return json({ ok: true });
  }

  /* ---------- The reports ---------- */

  const filterOf = url => Object.fromEntries(["q", "status", "vpn", "from", "to", "sort", "dir", "page"].map(k => [k, url.searchParams.get(k) ?? ""]));
  const kindOf = value => { if (!isReport(value)) throw new Refusal(400, "bad_request"); return value; };
  const langOf = url => url.searchParams.get("lang") === "en" ? "en" : "ar";
  const idsOf = value => {
    const ids = Array.isArray(value) ? value.filter(id => Number.isInteger(id) && id > 0) : [];
    if (!ids.length || ids.length > 500) throw new Refusal(400, "bad_request");
    return ids;
  };

  async function report(request, who, url) {
    const kind = kindOf(url.searchParams.get("kind")), lang = langOf(url);
    const [page, counts, visitors] = await Promise.all([
      readReport(db, kind, lang, { ...filterOf(url), size: 50 }),
      db.query("SELECT status, count(*)::int AS n FROM registrations GROUP BY status"),
      db.query("SELECT count(*)::int AS n FROM visitors r WHERE NOT EXISTS (SELECT 1 FROM registrations g WHERE g.visitor_id = r.id)"),
    ]);
    return json({ ...page, size: 50, columns: columnsOf(kind, lang), statuses: statusesIn(lang), counts: Object.fromEntries(counts.rows.map(r => [r.status, r.n])), visitors: visitors.rows[0].n });
  }

  async function setStatus(request) {
    const data = await body(request), ids = idsOf(data.ids);
    if (!isStatus(data.status)) throw new Refusal(400, "bad_request");
    const { rows } = await db.query("UPDATE registrations SET status = $1, status_at = now() WHERE id = ANY($2::int[]) RETURNING id", [data.status, ids]);
    return json({ changed: rows.length });
  }

  async function remove(request) {
    const data = await body(request), kind = kindOf(data.kind), ids = idsOf(data.ids);
    const deleted = await db.transaction(async query => {
      if (kind === "visitors") return (await query("DELETE FROM visitors v WHERE id = ANY($1::int[]) AND NOT EXISTS (SELECT 1 FROM registrations g WHERE g.visitor_id = v.id) RETURNING id", [ids])).rows.length;
      // Deleting a person deletes the record of their visit too, or they would come back in the visitors' list.
      const { rows } = await query("DELETE FROM registrations WHERE id = ANY($1::int[]) RETURNING visitor_id", [ids]);
      await query("DELETE FROM visitors v WHERE id = ANY($1::int[]) AND NOT EXISTS (SELECT 1 FROM registrations g WHERE g.visitor_id = v.id)", [rows.map(r => r.visitor_id).filter(Boolean)]);
      return rows.length;
    });
    await audit(request, "deleted", `${kind}: ${deleted}`);
    return json({ deleted });
  }

  const file = (data, type, name) => new Response(data, { headers: { "content-type": type, "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });

  async function exportFile(request, who, url) {
    const format = url.searchParams.get("format"), stamp = when(now()).slice(0, 16).replace(/[ :]/g, "-");
    if (format === "play") {          // one address on each line, no BOM. Play replaces its whole list on upload, so earlier testers must be in the file too
      const { rows } = await db.query("SELECT email FROM registrations WHERE status IN ('approved', 'added', 'joined') ORDER BY id");
      await audit(request, "exported", `play: ${rows.length}`);
      return file(rows.map(r => r.email).join("\r\n") + (rows.length ? "\r\n" : ""), "text/csv; charset=utf-8", `play-testers-${stamp}.csv`);
    }
    const kind = kindOf(url.searchParams.get("kind")), lang = langOf(url);
    const make = { csv: [toCsv, "text/csv; charset=utf-8"], xlsx: [toXlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"], pdf: [toPdf, "application/pdf"] }[format];
    if (!make) throw new Refusal(400, "bad_request");
    const { rows, total } = await readReport(db, kind, lang, filterOf(url));
    const data = await make[0]({ lang, title: reportTitle(kind, lang), columns: columnsOf(kind, lang), rows: rows.map(r => r.cells), note: reportNote(lang, total, when(now()).slice(0, 16)) });
    await audit(request, "exported", `${kind} ${format}: ${total}`);
    return file(data, make[1], `${kind}-${stamp}.${format}`);
  }

  async function auditLog() {
    const { rows } = await db.query("SELECT at, event, ip, agent, detail FROM audit ORDER BY id DESC LIMIT 100");
    return json({ rows: rows.map(r => { const d = describe(r.agent); return { at: when(r.at), event: r.event, ip: r.ip, device: [d.browser, d.os].filter(Boolean).join(" · "), detail: r.detail }; }) });
  }

  /* ---------- Routing ---------- */

  const open = { "POST /api/visit": visit, "POST /api/beat": beat, "POST /api/register": register, "GET /api/admin/state": state, "POST /api/admin/setup": setup, "POST /api/admin/login": login };
  const closed = {
    "GET /api/admin/report": report, "GET /api/admin/export": exportFile, "GET /api/admin/audit": auditLog,
    "POST /api/admin/status": setStatus, "POST /api/admin/delete": remove, "POST /api/admin/password": changePassword, "POST /api/admin/logout": logout,
  };

  return async function handle(request) {
    try {
      const url = new URL(request.url), route = `${request.method} ${url.pathname.replace(/\/$/, "")}`;
      const inner = Object.hasOwn(closed, route) ? closed[route] : null;
      if (!inner && !Object.hasOwn(open, route)) throw new Refusal(404, "not_found");
      if (!db || secret.length < 32) throw new Refusal(503, "not_configured");
      if (request.method === "POST") {       // only this site's own pages may send anything
        const origin = request.headers.get("origin");
        let host = "";
        try { host = new URL(origin).host; } catch { /* refused below */ }
        if (!host || host !== (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host)) throw new Refusal(403, "wrong_origin");
      }
      if (!inner) return await open[route](request);
      const who = await session(request);
      if (!who) throw new Refusal(401, "signed_out");
      if (request.method === "POST" && !sec.same(request.headers.get("x-csrf") ?? "", who.csrf)) throw new Refusal(403, "wrong_origin");
      return await inner(request, who, url);
    } catch (error) {
      if (error instanceof Refusal) return json({ error: error.code, ...error.extra }, error.status);
      console.error(`${request.method} ${new URL(request.url).pathname}:`, error);
      return json({ error: "server" }, 500);
    }
  };
}
