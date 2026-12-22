// The two reports (registered people, and visitors who did not register): their columns, search, sorting and wording.
// The admin page and the three export formats all show exactly what is defined here.

export const STATUSES = {
  pending: "بانتظار المراجعة",
  approved: "معتمد للتصدير",
  added: "أضيف إلى Play",
  joined: "انضم للاختبار",
  rejected: "غير معتمد",
};
const DEVICES = { mobile: "هاتف", tablet: "جهاز لوحي", desktop: "حاسوب", tv: "تلفاز" };
const VPN = { yes: "نعم", maybe: "محتمل", no: "لا", unknown: "غير معروف" };

const cairo = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
export const when = date => date ? cairo.format(new Date(date)).replace(",", "") : "";

const countries = new Intl.DisplayNames(["ar"], { type: "region", fallback: "code" });
function place(row) {
  let country = "";
  try { country = row.country ? countries.of(row.country) : ""; } catch { country = row.country; }
  const parts = [row.city, row.region, country].filter(Boolean);
  return parts.filter((part, i) => parts.indexOf(part) === i).join("، ");
}
function duration(seconds) {
  if (seconds === null || seconds === undefined) return "";
  const two = n => String(n).padStart(2, "0");
  return `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
}
const join = (...parts) => parts.filter(Boolean).join(" ");

/* key, title, width in the exports, the SQL it is sorted by, the text shown */
const code = letter => ["code", "كود مسلسل", 9, "r.id", r => `${letter}-${String(r.id).padStart(4, "0")}`];
const TECH_COLUMNS = [
  ["ip", "رقم الـ IP", 17, "r.ip", r => r.ip],
  ["device", "نوع الجهاز", 16, "r.device", r => [DEVICES[r.device] ?? r.device, r.model].filter(Boolean).join(" · ")],
  ["os", "نظام التشغيل", 12, "lower(r.os)", r => r.os],
  ["os_version", "إصدار نظام التشغيل", 11, "r.os_version", r => r.os_version || (r.os ? "غير معروف" : "")],
  ["browser", "المتصفح", 17, "lower(r.browser)", r => join(r.browser, r.browser_version)],
  ["vpn", "استخدام VPN", 10, "r.vpn", r => VPN[r.vpn] ?? VPN.unknown],
  ["isp", "شركة الاتصال", 20, "lower(r.isp)", r => r.isp],
  ["place", "الموقع التقريبي", 23, "r.country, r.region, r.city", r => place(r)],
];

const REPORTS = {
  registrations: {
    title: "المسجلون لاختبار البرنامجين",
    from: "registrations r LEFT JOIN visitors v ON v.id = r.visitor_id",
    select: "r.*, v.seconds",
    where: [],
    date: "r.created_at",
    search: ["r.name", "r.email", "r.phone"],
    columns: [
      code("T"),
      ["name", "الاسم", 23, "r.name", r => r.name],
      ["email", "الـ E-mail", 29, "r.email_key", r => r.email],
      ["phone", "رقم الهاتف", 16, "r.phone", r => r.phone],
      ["status", "حالة التسجيل", 16, "array_position(ARRAY['pending','approved','added','joined','rejected'], r.status)", r => STATUSES[r.status] ?? r.status],
      ["created_at", "تاريخ وتوقيت التسجيل", 19, "r.created_at", r => when(r.created_at)],
      ...TECH_COLUMNS,
      ["seconds", "مدة البقاء في الموقع", 11, "v.seconds", r => duration(r.seconds)],
    ],
  },
  visitors: {
    title: "الزائرون الذين لم يسجلوا بياناتهم",
    from: "visitors r",
    select: "r.*",
    where: ["NOT EXISTS (SELECT 1 FROM registrations g WHERE g.visitor_id = r.id)"],
    date: "r.created_at",
    search: [],
    columns: [
      code("V"),
      ["created_at", "تاريخ وتوقيت أول زيارة", 19, "r.created_at", r => when(r.created_at)],
      ["seen_at", "آخر ظهور", 19, "r.seen_at", r => when(r.seen_at)],
      ["visits", "عدد الزيارات", 9, "r.visits", r => String(r.visits)],
      ...TECH_COLUMNS,
      ["seconds", "مدة البقاء في الموقع", 11, "r.seconds", r => duration(r.seconds)],
    ],
  },
};
export const isReport = kind => Object.hasOwn(REPORTS, kind);
export const reportTitle = kind => REPORTS[kind].title;
export const columnsOf = kind => REPORTS[kind].columns.map(([key, title, width]) => ({ key, title, width }));

// One spelling for the letters people type differently, on both sides of the comparison.
const FROM = "أإآٱىةؤئ٠١٢٣٤٥٦٧٨٩", TO = "اااايهوي0123456789";
const folded = sql => `translate(lower(coalesce(${sql}, '')), '${FROM}', '${TO}')`;
const fold = text => [...text.toLowerCase()].map(c => TO[FROM.indexOf(c)] ?? c).join("");
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Reads one report. filter: q, status, vpn, from, to, sort, dir, page, size (no size: every row). */
export async function readReport(db, kind, filter = {}) {
  const report = REPORTS[kind];
  const where = [...report.where], params = [];
  const add = value => `$${params.push(value)}`;

  // Every word must be found somewhere in the row.
  const fields = [...report.search, "r.ip", "r.model", "r.os", "r.os_version", "r.browser", "r.isp", "r.city", "r.region", "r.country"];
  for (const word of fold(String(filter.q ?? "").trim()).split(/\s+/).filter(Boolean).slice(0, 8)) {
    const serial = word.match(/^[tv]-?0*(\d{1,9})$/);
    const like = add(`%${word.replace(/[\\%_]/g, "\\$&")}%`);
    where.push(`(${fields.map(f => `${folded(f)} LIKE ${like}`).join(" OR ")}${serial ? ` OR r.id = ${add(Number(serial[1]))}` : ""})`);
  }
  if (kind === "registrations" && Object.hasOwn(STATUSES, filter.status ?? "")) where.push(`r.status = ${add(filter.status)}`);
  if (Object.hasOwn(VPN, filter.vpn ?? "")) where.push(`coalesce(r.vpn, 'unknown') = ${add(filter.vpn)}`);
  if (DAY.test(filter.from ?? "")) where.push(`${report.date} >= ${add(filter.from)}::text::timestamp AT TIME ZONE 'Africa/Cairo'`);
  if (DAY.test(filter.to ?? "")) where.push(`${report.date} < (${add(filter.to)}::text::timestamp + interval '1 day') AT TIME ZONE 'Africa/Cairo'`);

  const condition = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = (await db.query(`SELECT count(*)::int AS n FROM ${report.from} ${condition}`, params)).rows[0].n;
  const direction = filter.dir === "asc" ? "ASC" : "DESC";
  const column = report.columns.find(c => c[0] === filter.sort) ?? report.columns[0];
  const order = column[3].startsWith("array_position") ? [column[3]] : column[3].split(", ");
  const size = Number(filter.size) > 0 ? Math.min(Number(filter.size), 200) : 0;
  const page = Math.max(1, Math.floor(Number(filter.page)) || 1);
  const { rows } = await db.query(
    `SELECT ${report.select} FROM ${report.from} ${condition}
     ORDER BY ${order.map(sql => `${sql} ${direction} NULLS LAST`).join(", ")}, r.id ${direction}
     ${size ? `LIMIT ${size} OFFSET ${(page - 1) * size}` : ""}`, params);
  return {
    total,
    rows: rows.map(row => ({ id: row.id, status: row.status, cells: report.columns.map(c => String(c[4](row) ?? "")) })),
  };
}
