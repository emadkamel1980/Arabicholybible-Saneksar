// The two reports (registered people, and visitors who did not register): their columns, search, sorting and wording.
// The admin page and the three export formats all show exactly what is defined here.

const WORDS = {
  ar: {
    status: { pending: "بانتظار المراجعة", approved: "معتمد للتصدير", added: "أضيف إلى Play", joined: "انضم للاختبار", rejected: "غير معتمد" },
    device: { mobile: "هاتف", tablet: "جهاز لوحي", desktop: "حاسوب", tv: "تلفاز" },
    vpn: { yes: "نعم", maybe: "محتمل", no: "لا", unknown: "غير معروف" },
    comma: "، ", countries: new Intl.DisplayNames(["ar"], { type: "region", fallback: "code" }),
    note: (total, at) => `عدد السجلات: ${total} · تاريخ التقرير: ${at} بتوقيت القاهرة`,
  },
  en: {
    status: { pending: "Pending review", approved: "Approved for export", added: "Added to Play", joined: "Joined the test", rejected: "Not approved" },
    device: { mobile: "Phone", tablet: "Tablet", desktop: "Computer", tv: "TV" },
    vpn: { yes: "Yes", maybe: "Possibly", no: "No", unknown: "Unknown" },
    comma: ", ", countries: new Intl.DisplayNames(["en"], { type: "region", fallback: "code" }),
    note: (total, at) => `Records: ${total} · Report date: ${at}, Cairo time`,
  },
};
export const isStatus = key => Object.hasOwn(WORDS.ar.status, key ?? "");
export const statusesIn = lang => WORDS[lang].status;
export const reportNote = (lang, total, at) => WORDS[lang].note(total, at);

const cairo = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
export const when = date => date ? cairo.format(new Date(date)).replace(",", "") : "";

function place(row, words) {
  let country = "";
  try { country = row.country ? words.countries.of(row.country) : ""; } catch { country = row.country; }
  const parts = [row.city, row.region, country].filter(Boolean);
  return parts.filter((part, i) => parts.indexOf(part) === i).join(words.comma);
}
function duration(seconds) {
  if (seconds === null || seconds === undefined) return "";
  const two = n => String(n).padStart(2, "0");
  return `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
}
const join = (...parts) => parts.filter(Boolean).join(" ");

/* key, titles, width in the exports, the SQL it is sorted by, the text shown (from the row and the wording of the language) */
const code = letter => ["code", { ar: "كود مسلسل", en: "Serial" }, 9, "r.id", r => `${letter}-${String(r.id).padStart(4, "0")}`];
const TECH_COLUMNS = [
  ["ip", { ar: "رقم الـ IP", en: "IP address" }, 17, "r.ip", r => r.ip],
  ["device", { ar: "نوع الجهاز", en: "Device" }, 16, "r.device", (r, words) => [words.device[r.device] ?? r.device, r.model].filter(Boolean).join(" · ")],
  ["os", { ar: "نظام التشغيل", en: "Operating system" }, 12, "lower(r.os)", r => r.os],
  ["os_version", { ar: "إصدار نظام التشغيل", en: "OS version" }, 11, "r.os_version", (r, words) => r.os_version || (r.os ? words.vpn.unknown : "")],
  ["browser", { ar: "المتصفح", en: "Browser" }, 17, "lower(r.browser)", r => join(r.browser, r.browser_version)],
  ["vpn", { ar: "استخدام VPN", en: "VPN" }, 10, "r.vpn", (r, words) => words.vpn[r.vpn] ?? words.vpn.unknown],
  ["isp", { ar: "شركة الاتصال", en: "Internet provider" }, 20, "lower(r.isp)", r => r.isp],
  ["place", { ar: "الموقع التقريبي", en: "Approximate location" }, 23, "r.country, r.region, r.city", place],
];

const REPORTS = {
  registrations: {
    title: { ar: "المسجلون لاختبار البرنامجين", en: "People registered for the test" },
    from: "registrations r LEFT JOIN visitors v ON v.id = r.visitor_id",
    select: "r.*, v.seconds",
    where: [],
    date: "r.created_at",
    search: ["r.name", "r.email", "r.phone"],
    columns: [
      code("T"),
      ["name", { ar: "الاسم", en: "Name" }, 23, "r.name", r => r.name],
      ["email", { ar: "الـ E-mail", en: "E-mail" }, 29, "r.email_key", r => r.email],
      ["phone", { ar: "رقم الهاتف", en: "Phone" }, 16, "r.phone", r => r.phone],
      ["status", { ar: "حالة التسجيل", en: "Status" }, 16, "array_position(ARRAY['pending','approved','added','joined','rejected'], r.status)", (r, words) => words.status[r.status] ?? r.status],
      ["created_at", { ar: "تاريخ وتوقيت التسجيل", en: "Registered at" }, 19, "r.created_at", r => when(r.created_at)],
      ...TECH_COLUMNS,
      ["seconds", { ar: "مدة البقاء في الموقع", en: "Time on site" }, 11, "v.seconds", r => duration(r.seconds)],
    ],
  },
  visitors: {
    title: { ar: "الزائرون الذين لم يسجلوا بياناتهم", en: "Visitors who did not register" },
    from: "visitors r",
    select: "r.*",
    where: ["NOT EXISTS (SELECT 1 FROM registrations g WHERE g.visitor_id = r.id)"],
    date: "r.created_at",
    search: [],
    columns: [
      code("V"),
      ["created_at", { ar: "تاريخ وتوقيت أول زيارة", en: "First visit" }, 19, "r.created_at", r => when(r.created_at)],
      ["seen_at", { ar: "آخر ظهور", en: "Last seen" }, 19, "r.seen_at", r => when(r.seen_at)],
      ["visits", { ar: "عدد الزيارات", en: "Visits" }, 9, "r.visits", r => String(r.visits)],
      ...TECH_COLUMNS,
      ["seconds", { ar: "مدة البقاء في الموقع", en: "Time on site" }, 11, "r.seconds", r => duration(r.seconds)],
    ],
  },
};
export const isReport = kind => Object.hasOwn(REPORTS, kind);
export const reportTitle = (kind, lang) => REPORTS[kind].title[lang];
export const columnsOf = (kind, lang) => REPORTS[kind].columns.map(([key, title, width]) => ({ key, title: title[lang], width }));

// One spelling for the letters people type differently, on both sides of the comparison.
const FROM = "أإآٱىةؤئ٠١٢٣٤٥٦٧٨٩", TO = "اااايهوي0123456789";
const folded = sql => `translate(lower(coalesce(${sql}, '')), '${FROM}', '${TO}')`;
const fold = text => [...text.toLowerCase()].map(c => TO[FROM.indexOf(c)] ?? c).join("");
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Reads one report, worded in Arabic or English. filter: q, status, vpn, from, to, sort, dir, page, size (no size: every row). */
export async function readReport(db, kind, lang, filter = {}) {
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
  if (kind === "registrations" && isStatus(filter.status)) where.push(`r.status = ${add(filter.status)}`);
  if (Object.hasOwn(WORDS.ar.vpn, filter.vpn ?? "")) where.push(`coalesce(r.vpn, 'unknown') = ${add(filter.vpn)}`);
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
    rows: rows.map(row => ({ id: row.id, status: row.status, cells: report.columns.map(c => String(c[4](row, WORDS[lang]) ?? "")) })),
  };
}
