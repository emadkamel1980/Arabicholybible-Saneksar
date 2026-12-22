// Postgres access. The tables are made by themselves on the first request, so there is nothing to run by hand.
import pg from "pg";

/** The facts kept about a visit; a registration keeps its own copy of them from the moment it was made. */
export const TECH = ["ip", "device", "model", "os", "os_version", "browser", "browser_version", "vpn", "isp", "country", "region", "city", "tz", "referrer", "ua"];
const techColumns = TECH.map(c => `${c} text`).join(", ");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS visitors (
  id serial PRIMARY KEY, vid text UNIQUE NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), seen_at timestamptz NOT NULL DEFAULT now(),
  visits int NOT NULL DEFAULT 1, seconds int NOT NULL DEFAULT 0, lang text, ${techColumns});
CREATE TABLE IF NOT EXISTS registrations (
  id serial PRIMARY KEY, visitor_id int REFERENCES visitors(id) ON DELETE SET NULL,
  name text NOT NULL, email text NOT NULL, email_key text UNIQUE NOT NULL, phone text,
  status text NOT NULL DEFAULT 'pending', status_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), lang text, ${techColumns});
CREATE INDEX IF NOT EXISTS registrations_visitor ON registrations(visitor_id);
CREATE TABLE IF NOT EXISTS ip_info (ip text PRIMARY KEY, data jsonb NOT NULL, checked_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS limits (key text PRIMARY KEY, count int NOT NULL, reset_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS admins (
  id serial PRIMARY KEY, only_one boolean UNIQUE NOT NULL DEFAULT true CHECK (only_one),
  username text UNIQUE NOT NULL, pass_hash text NOT NULL, totp text NOT NULL, totp_step int NOT NULL DEFAULT 0,
  recovery jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS sessions (
  token text PRIMARY KEY, admin_id int NOT NULL REFERENCES admins(id) ON DELETE CASCADE, csrf text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), seen_at timestamptz NOT NULL DEFAULT now(), ip text, agent text);
CREATE TABLE IF NOT EXISTS audit (id serial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), event text NOT NULL, ip text, agent text, detail text);
`;

/** Wraps a driver (pg here, PGlite in the tests) in the two calls the app uses, and makes the tables first. */
export function wrap({ query, script, transaction }) {
  let ready;
  // Two functions starting together must not make the tables at the same time: the lock lets one wait for the other.
  const prepare = () => (ready ??= script(`BEGIN; SELECT pg_advisory_xact_lock(74120253); ${SCHEMA} COMMIT;`)
    .catch(error => { ready = undefined; throw error; }));
  return {
    query: async (text, params) => { await prepare(); return query(text, params); },
    transaction: async work => { await prepare(); return transaction(work); },
  };
}

export function connect(env) {
  const url = env.DATABASE_URL || env.POSTGRES_URL;
  if (!url) return null;
  const pool = new pg.Pool({ connectionString: url, max: 4, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000 });
  pool.on("error", error => console.error("database connection dropped:", error.message));
  return wrap({
    query: (text, params) => pool.query(text, params),
    script: text => pool.query(text),
    transaction: async work => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work((text, params) => client.query(text, params));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
  });
}
