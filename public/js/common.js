// What every page of the invitation shares: the two languages, counting the visit, and the social pages.
import { SOCIAL } from "./config.js";
import { AR, EN } from "./text.js";

export const $ = id => document.getElementById(id);
export const send = (path, data) => fetch(path, { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify(data) });

/* ---------- Language ---------- */

const root = document.documentElement, titleKey = root.dataset.title;
const marked = [...document.querySelectorAll("[data-t]")];
for (const el of marked) AR[el.dataset.t] ??= el.textContent;     // the Arabic already in the page is the Arabic wording
AR[titleKey] ??= document.title;
AR.social = $("social").getAttribute("aria-label");
export let lang = "ar";
export const t = (key, values = {}) => (lang === "en" ? EN : AR)[key].replace(/\{(\w+)\}/g, (_, name) => values[name]);

const listeners = [];
/** Runs `work` after each change of language. */
export const onLanguage = work => listeners.push(work);
function setLanguage(next) {
  lang = next;
  root.lang = lang;
  root.dir = lang === "en" ? "ltr" : "rtl";
  document.title = t(titleKey);
  for (const el of marked) el.textContent = t(el.dataset.t);
  document.querySelector("[data-alt]").alt = t("heroAlt");
  $("social").setAttribute("aria-label", t("social"));
  $("lang").lang = lang === "en" ? "ar" : "en";
  for (const work of listeners) work();
}
$("lang").addEventListener("click", () => {
  setLanguage(lang === "en" ? "ar" : "en");
  try { localStorage.setItem("lang", lang); } catch { /* private window */ }
});

/* ---------- The visit ---------- */

export const info = { tz: Intl.DateTimeFormat().resolvedOptions().timeZone, touch: navigator.maxTouchPoints, referrer: document.referrer };
let counted = false;
export const ready = (async () => {
  try { info.hints = { mobile: navigator.userAgentData?.mobile, ...(await navigator.userAgentData?.getHighEntropyValues(["platformVersion", "model", "fullVersionList"])) }; } catch { /* not offered by this browser */ }
  await send("/api/visit", { ...info, lang }).catch(() => {});
  counted = true;
})();

// Seconds with the page really on the screen.
let since = document.hidden ? 0 : performance.now(), spent = 0;
function count() {
  if (since) spent += (performance.now() - since) / 1000;
  since = document.hidden ? 0 : performance.now();
}
function report() {
  count();
  const seconds = Math.min(120, Math.floor(spent));
  if (seconds < 1) return;
  spent -= seconds;
  navigator.sendBeacon?.("/api/beat", JSON.stringify({ seconds }));
}
ready.then(() => {
  setInterval(() => { if (!document.hidden) report(); }, 20_000);
  document.addEventListener("visibilitychange", () => document.hidden ? report() : count());
  addEventListener("pagehide", report);
});

// A very quick press waits a moment for the visit to be counted, or the next page would count the same person again.
for (const link of document.querySelectorAll("a[data-page]"))
  link.addEventListener("click", event => {
    if (counted || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    Promise.race([ready, new Promise(done => setTimeout(done, 700))]).then(() => { location.href = link.href; });
  });

/* ---------- Social pages ---------- */

const NAMES = { facebook: "Facebook", instagram: "Instagram", threads: "Threads", x: "X", linkedin: "LinkedIn" };
for (const [key, name] of Object.entries(NAMES)) {
  if (!/^https:\/\//.test(SOCIAL[key] ?? "")) continue;
  const a = document.createElement("a");
  a.className = key; a.href = SOCIAL[key]; a.target = "_blank"; a.rel = "noopener"; a.title = name; a.setAttribute("aria-label", name);
  a.innerHTML = `<svg aria-hidden="true"><use href="/img/icons.svg?2#${key}"/></svg>`;
  $("social").append(a);
  $("social").hidden = false;
}

let saved = new URLSearchParams(location.search).get("lang");
try { saved ??= localStorage.getItem("lang"); } catch { /* private window */ }
if (saved === "en") setLanguage("en");
