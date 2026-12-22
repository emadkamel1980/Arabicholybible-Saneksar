import { PGlite } from "@electric-sql/pglite";
import { createApp } from "../server/app.js";
import { totp } from "../server/security.js";
import { localDb } from "../tools/local-db.js";

export const ENV = { APP_SECRET: "test-secret-test-secret-test-secret-test", SETUP_KEY: "test-setup-key-12345" };
export const PHONE = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
export const ADMIN = { username: "Admin.Test", password: "Correct-Horse-77" };

// Starting a database takes seconds, emptying it does not: each test file has one, emptied for every site.
const engine = new PGlite();

/** A site with an empty database, a clock that can be moved, and clients that keep their cookies like a browser. */
export async function site({ net = {}, env = ENV } = {}) {
  await engine.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  const db = localDb(undefined, engine);
  const calls = [];
  const clock = { at: Date.now() };
  const fetcher = async url => {
    calls.push(url);
    const ip = decodeURIComponent(new URL(url).pathname.split("/").at(-1));
    if (net[ip] === "limit") return url.includes("proxycheck") ? Response.json({ status: "denied", message: "limit" }) : Response.json({ success: true, country_code: "EG", city: "Cairo", connection: { isp: "Fallback ISP" }, timezone: { id: "Africa/Cairo" } });
    if (!net[ip]) throw new Error("no such address");
    return Response.json({ status: "ok", [ip]: net[ip] });
  };
  const app = createApp({ db, env, fetcher, now: () => clock.at });
  const client = ({ ip = "203.0.113.5", ua = PHONE, origin = "https://invite.test" } = {}) => {
    const jar = new Map();
    const me = {
      csrf: "", jar,
      async send(method, path, data, headers = {}) {
        const response = await app(new Request(`https://invite.test${path}`, {
          method, body: data === undefined ? undefined : typeof data === "string" ? data : JSON.stringify(data),
          headers: { host: "invite.test", "x-real-ip": ip, "user-agent": ua, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), ...(method === "POST" && origin ? { origin } : {}), ...(me.csrf ? { "x-csrf": me.csrf } : {}), ...headers },
        }));
        for (const set of response.headers.getSetCookie()) { const [, k, v] = set.match(/^([^=]+)=([^;]*)/); v ? jar.set(k, v) : jar.delete(k); }
        const type = response.headers.get("content-type") ?? "";
        return { status: response.status, headers: response.headers, data: type.includes("json") ? await response.json() : Buffer.from(await response.arrayBuffer()) };
      },
      get: path => me.send("GET", path),
      post: (path, data, headers) => me.send("POST", path, data ?? {}, headers),
    };
    return me;
  };
  const code = (secret, steps = 0) => totp(secret, Math.floor(clock.at / 30_000) + steps);
  /** Creates the admin account and returns the signed-in client. */
  async function admin() {
    const me = client({ ip: "198.51.100.1" });
    const first = (await me.post("/api/admin/setup", { setupKey: env.SETUP_KEY, ...ADMIN })).data;
    const done = (await me.post("/api/admin/setup", { setupKey: env.SETUP_KEY, sealed: first.sealed, code: code(first.totp) })).data;
    me.csrf = done.csrf;
    return Object.assign(me, { totp: first.totp, recovery: done.recovery });
  }
  return { db, client, admin, code, calls, clock };
}

export const NET = (extra = {}) => ({ network: { provider: "Vodafone Egypt" }, location: { country_code: "EG", region_name: "Cairo", city_name: "Cairo", timezone: "Africa/Cairo" }, detections: { vpn: false, proxy: false, tor: false, hosting: false, anonymous: false, ...extra } });
