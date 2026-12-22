// Reads the device, system and browser from the User-Agent and from the browser's own hints (newer Chromium browsers
// no longer put the real system version in the User-Agent, so the hints win when they are there).

const clean = (value, max = 80) => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";
const short = version => version.replace(/_/g, ".").replace(/(\.0)+$/, "");

// The first match wins: browsers built on Chrome or Safari name themselves beside "Chrome" and "Safari".
const BROWSERS = [
  ["Facebook Messenger", /FBAN\/Messenger|FB_IAB\/MESSENGER/, /FBAV\/([\d.]+)/],
  ["Facebook", /FBAN\/|FBAV\/|FB_IAB\//, /FBAV\/([\d.]+)/],
  ["Instagram", /Instagram /, /Instagram ([\d.]+)/],
  ["Threads", /Barcelona /, /Barcelona ([\d.]+)/],
  ["LinkedIn", /LinkedInApp/, /LinkedInApp\]?\/([\d.]+)/],
  ["X", /Twitter for|TwitterAndroid/, /TwitterAndroid\/([\d.]+)/],
  ["TikTok", /musical_ly|BytedanceWebview|TikTok/, null],
  ["Google app", /GSA\//, /GSA\/([\d.]+)/],
  ["Samsung Internet", /SamsungBrowser\//, /SamsungBrowser\/([\d.]+)/],
  ["Edge", /Edg(?:A|iOS)?\//, /Edg(?:A|iOS)?\/([\d.]+)/],
  ["Opera", /OPR\/|OPT\/|OPiOS\//, /(?:OPR|OPT|OPiOS)\/([\d.]+)/],
  ["Yandex", /YaBrowser\//, /YaBrowser\/([\d.]+)/],
  ["Huawei Browser", /HuaweiBrowser\//, /HuaweiBrowser\/([\d.]+)/],
  ["Mi Browser", /MiuiBrowser\//, /MiuiBrowser\/([\d.]+)/],
  ["UC Browser", /UCBrowser\//, /UCBrowser\/([\d.]+)/],
  ["DuckDuckGo", /DuckDuckGo\/|Ddg\//, /(?:DuckDuckGo|Ddg)\/([\d.]+)/],
  ["Vivaldi", /Vivaldi\//, /Vivaldi\/([\d.]+)/],
  ["Firefox", /Firefox\/|FxiOS\//, /(?:Firefox|FxiOS)\/([\d.]+)/],
  ["Android WebView", /; wv\)/, /Chrome\/([\d.]+)/],
  ["Chrome", /Chrome\/|CriOS\//, /(?:Chrome|CriOS)\/([\d.]+)/],
  ["Safari", /Safari\//, /Version\/([\d.]+)/],
];
const BOT = /bot\b|crawl|spider|slurp|facebookexternalhit|preview|WhatsApp\/|TelegramBot|Lighthouse|HeadlessChrome|python-|curl\/|wget/i;

export const isBot = ua => !ua || BOT.test(ua);

export function describe(ua, info = {}) {
  ua = clean(ua, 500);
  const hints = info.hints && typeof info.hints === "object" ? info.hints : {};
  const hintVersion = clean(hints.platformVersion, 30);
  const touch = Number(info.touch) || 0;
  let os = "", os_version = "", device = "desktop", model = clean(hints.model, 60);

  const ios = ua.match(/(?:iPhone|CPU) OS (\d+(?:_\d+)*)/);
  const android = ua.match(/Android (\d+(?:\.\d+)*)/);
  if (/iPhone|iPod/.test(ua)) { os = "iOS"; device = "mobile"; model = "iPhone"; }
  else if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) { os = "iPadOS"; device = "tablet"; model = "iPad"; }
  else if (/HarmonyOS/.test(ua)) { os = "HarmonyOS"; device = /Mobile/.test(ua) ? "mobile" : "tablet"; }
  else if (/Android/.test(ua)) { os = "Android"; device = /Mobile/.test(ua) || hints.mobile === true ? "mobile" : "tablet"; }
  else if (/CrOS/.test(ua)) os = "ChromeOS";
  else if (/Windows/.test(ua)) os = "Windows";
  else if (/Macintosh/.test(ua)) os = "macOS";
  else if (/Linux/.test(ua)) os = "Linux";
  if (/SMART-TV|SmartTV|Android TV|BRAVIA|AFT[A-Z]/.test(ua)) device = "tv";

  if (os === "iOS" || os === "iPadOS") {
    os_version = ios ? short(ios[1]) : "";
    // From version 26 on, Safari keeps writing iOS 18 here and the real number in "Version/".
    const safari = ua.match(/Version\/(\d+(?:\.\d+)*)/);
    if (safari && Number.parseInt(safari[1]) >= 26 && (!os_version || Number.parseInt(os_version) < 26)) os_version = short(safari[1]);
  } else if (os === "Android") {
    const named = ua.match(/Android [\d.]+; (?:[a-z]{2}[-_][a-z]{2}; )?([^;)]+?)(?: Build\/[^;)]*)?(?:; wv)?\)/i);
    const known = named && !/^(?:K|Mobile|Tablet|wv)$/.test(named[1].trim());
    if (!model && known) model = named[1].trim().slice(0, 60);
    // "Android 10; K" is what Chrome writes for every phone, so without a hint the version is really unknown.
    os_version = hintVersion ? short(hintVersion) : android && (known || /Firefox\//.test(ua)) ? short(android[1]) : "";
  } else if (os === "Windows") {
    const major = Number.parseInt(hintVersion);
    const nt = ua.match(/Windows NT (\d+\.\d+)/)?.[1];
    if (hintVersion && nt === "10.0") os_version = major >= 13 ? "11" : "10";
    else os_version = { "10.0": "10 / 11", "6.3": "8.1", "6.2": "8", "6.1": "7", "6.0": "Vista", "5.1": "XP" }[nt] ?? "";
  } else if (os === "macOS") {
    const written = ua.match(/Mac OS X (\d+(?:[_.]\d+)*)/)?.[1] ?? "";
    os_version = hintVersion ? short(hintVersion) : /^10[_.]15[_.]7$/.test(written) ? "" : short(written);
  } else if (os === "ChromeOS") os_version = hintVersion ? short(hintVersion) : "";

  let browser = "", browser_version = "";
  for (const [name, test, version] of BROWSERS)
    if (test.test(ua)) { browser = name; browser_version = version ? ua.match(version)?.[1] ?? "" : ""; break; }
  const brands = Array.isArray(hints.fullVersionList) ? hints.fullVersionList : [];
  const brand = name => clean(brands.find(b => b?.brand === name)?.version, 30);
  if (browser === "Chrome" && brand("Brave")) { browser = "Brave"; browser_version = brand("Brave"); }
  else if (browser === "Chrome") browser_version = brand("Google Chrome") || browser_version;
  else if (browser === "Edge") browser_version = brand("Microsoft Edge") || browser_version;

  return { device, model, os, os_version, browser, browser_version: browser_version.split(".").slice(0, 2).join("."), ua };
}
