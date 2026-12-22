// Invented people and visitors, for looking at the reports. No real person is in here.
import { TECH } from "../server/db.js";

const NAMES = ["مينا جرجس", "مريم فايز", "Peter Samir", "إيريني عادل", "كيرلس نبيل", "Marina Hany", "أبانوب رأفت", "يوستينا ماهر", "Mark (Test) Adel", "تريزا أشرف"];
const NETS = [["Vodafone Egypt", "EG", "Cairo", "Cairo"], ["Etisalat Misr", "EG", "Alexandria", "Alexandria"], ["TE Data", "EG", "Minya", "Minya"], ["Orange Egypt", "EG", "Giza", "Giza"], ["Proton AG", "NL", "North Holland", "Amsterdam"]];
const DEVICES = [
  { device: "mobile", model: "SM-A546E", os: "Android", os_version: "15", browser: "Chrome", browser_version: "143.0" },
  { device: "mobile", model: "Redmi Note 13", os: "Android", os_version: "14", browser: "Facebook", browser_version: "541.0" },
  { device: "mobile", model: "iPhone", os: "iOS", os_version: "26.1", browser: "Safari", browser_version: "26.1" },
  { device: "desktop", model: "", os: "Windows", os_version: "11", browser: "Edge", browser_version: "143.0" },
  { device: "tablet", model: "SM-X210", os: "Android", os_version: "", browser: "Samsung Internet", browser_version: "29.0" },
];
const STATUS = ["pending", "pending", "approved", "added", "joined", "rejected"];

export async function fill(db, people = 64, visitors = 40) {
  for (let i = 0; i < people + visitors; i++) {
    const net = NETS[i % 11 === 10 ? 4 : i % 4], device = DEVICES[(i * 3) % 5];
    const tech = { ...device, ip: i % 9 === 8 ? `2c0f:fc89:8012:${(4096 + i * 77).toString(16)}::1` : `203.0.113.${i + 1}`, vpn: net[0] === "Proton AG" ? "yes" : i % 13 === 7 ? "maybe" : "no", isp: net[0], country: net[1], region: net[2], city: net[3], tz: "Africa/Cairo", referrer: i % 3 ? "" : "l.facebook.com", ua: "demo" };
    const values = TECH.map(c => tech[c] ?? ""), at = new Date(Date.now() - (people + visitors - i) * 47 * 60_000);
    const { rows } = await db.query(`INSERT INTO visitors(vid, created_at, seen_at, visits, seconds, lang, ${TECH.join(", ")}) VALUES ($1, $2, $2, $3, $4, 'ar', ${TECH.map((_, n) => `$${n + 5}`).join(", ")}) RETURNING id`, [`demo-${i}`, at, 1 + i % 4, 20 + (i * 37) % 900, ...values]);
    if (i % 13 < 8 && i < people * 1.7)
      await db.query(`INSERT INTO registrations(visitor_id, name, email, email_key, phone, status, created_at, lang, ${TECH.join(", ")}) VALUES ($1, $2, $3, $3, $4, $5, $6, 'ar', ${TECH.map((_, n) => `$${n + 7}`).join(", ")})`,
        [rows[0].id, NAMES[i % NAMES.length], `tester.${i + 1}@example.com`, i % 3 ? `+2010000${String(10000 + i)}` : null, STATUS[i % STATUS.length], at, ...values]);
  }
}
