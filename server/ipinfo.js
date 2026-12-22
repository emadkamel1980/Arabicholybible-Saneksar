// What an address says about a connection: the provider's name, an approximate place, and whether it is a VPN.
// Source: proxycheck.io (free; a free key in PROXYCHECK_KEY raises its limit from 100 to 1,000 checks a day), and
// ipwho.is for the provider's name when that limit is reached. Answers are kept for a week, so one address is asked once.

const DAYS = 7;
const PRIVATE = /^(?:10\.|127\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|::1$|f[cd]|fe80)/i;

async function getJson(fetcher, url) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(3500), headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function ask(fetcher, ip, key) {
  try {
    const answer = await getJson(fetcher, `https://proxycheck.io/v3/${encodeURIComponent(ip)}${key ? `?key=${encodeURIComponent(key)}` : ""}`);
    const found = answer[ip];
    if (found?.network && found?.detections) {
      const { detections: d, network: n, location: l = {} } = found;
      return {
        isp: n.provider || n.organisation || "", vpn: Boolean(d.vpn || d.proxy || d.tor), hosting: Boolean(d.hosting || d.anonymous),
        country: l.country_code || "", region: l.region_name || "", city: l.city_name || "", tz: l.timezone || "",
      };
    }
    throw new Error(answer.message || answer.status || "no answer");
  } catch (error) {
    console.warn("proxycheck.io:", error.message);
  }
  try {
    const a = await getJson(fetcher, `https://ipwho.is/${encodeURIComponent(ip)}`);
    if (a.success) return {
      isp: a.connection?.isp || a.connection?.org || "", vpn: null, hosting: a.connection?.type === "hosting",
      country: a.country_code || "", region: a.region || "", city: a.city || "", tz: a.timezone?.id || "",
    };
  } catch (error) {
    console.warn("ipwho.is:", error.message);
  }
  return null;
}

export async function lookup(db, ip, { key, fetcher = fetch } = {}) {
  if (!ip || PRIVATE.test(ip)) return null;
  const kept = await db.query(`SELECT data FROM ip_info WHERE ip = $1 AND checked_at > now() - make_interval(days => ${DAYS})`, [ip]);
  if (kept.rows[0]) return kept.rows[0].data;
  const data = await ask(fetcher, ip, key);
  // An answer without the VPN part is used now but asked again next time.
  if (data && data.vpn !== null)
    await db.query(`INSERT INTO ip_info(ip, data) VALUES ($1, $2) ON CONFLICT (ip) DO UPDATE SET data = EXCLUDED.data, checked_at = now()`, [ip, JSON.stringify(data)]);
  return data;
}

/** Minutes a time zone is ahead of UTC now, or null for an unknown zone. */
export function zoneOffset(zone, now = new Date()) {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" })
      .formatToParts(now).map(p => [p.type, Number(p.value)]));
    return Math.round((Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) - now.getTime()) / 60_000);
  } catch {
    return null;
  }
}

/** yes: a known VPN, proxy or Tor address · maybe: a server's address, or the device's clock is in another time zone · no · unknown. */
export function vpnState(info, deviceZone) {
  if (info?.vpn) return "yes";
  const here = deviceZone ? zoneOffset(deviceZone) : null, there = info?.tz ? zoneOffset(info.tz) : null;
  const away = here !== null && there !== null && Math.abs(here - there) > 60;
  if (info?.hosting || away) return "maybe";
  return info && info.vpn === false ? "no" : "unknown";
}
