import { AR, EN } from "./admin-text.js";

const $ = id => document.getElementById(id);

/* ---------- Language ---------- */

const marked = [...document.querySelectorAll("[data-t]")], labelled = [...document.querySelectorAll("[data-label]")];
for (const el of marked) AR[el.dataset.t] ??= el.textContent;          // the Arabic already in the page is the Arabic wording
for (const el of labelled) AR[el.dataset.label] ??= el.getAttribute("aria-label");
AR.qr = $("qr").alt;
let lang = "ar";
const t = (key, values = {}) => (lang === "en" ? EN : AR)[key].replace(/\{(\w+)\}/g, (_, name) => values[name]);

function setLanguage(next) {
  lang = next;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "en" ? "ltr" : "rtl";
  document.title = ["title1", "title2", "title3"].map(key => t(key)).join(" ");
  for (const el of marked) el.textContent = t(el.dataset.t);
  for (const el of labelled) el.setAttribute("aria-label", t(el.dataset.label));
  $("qr").alt = t("qr");
  for (const line of document.querySelectorAll(".error")) line.textContent = "";
  for (const button of document.querySelectorAll(".lang")) { button.textContent = lang === "en" ? "العربية" : "English"; button.lang = lang === "en" ? "ar" : "en"; }
}
for (const button of document.querySelectorAll(".lang")) button.addEventListener("click", async () => {
  setLanguage(lang === "en" ? "ar" : "en");
  try { localStorage.setItem("admin-lang", lang); } catch { /* private window */ }
  if (!$("panel").hidden) await load(true);
});

let csrf = "", statuses = {};

class Failure extends Error { constructor(code, data) { super(code); this.code = code; this.data = data; } }
const words = error => error.code === "too_many" ? t("many", { n: error.data.minutes }) : t(`e_${error.code}` in EN ? `e_${error.code}` : "e_server");

async function api(path, data) {
  let response;
  try {
    response = await fetch(`/api/admin/${path}`, data ? { method: "POST", headers: { "content-type": "application/json", "x-csrf": csrf }, body: JSON.stringify(data) } : {});
  } catch { throw new Failure("network"); }
  if (response.ok && response.headers.has("content-disposition")) return response;
  const answer = await response.json().catch(() => ({ error: "server" }));
  if (response.ok) return answer;
  if (answer.error === "signed_out") show("login");
  throw new Failure(answer.error, answer);
}

function show(name) {
  for (const id of ["wait", "login", "setup", "panel"]) $(id).hidden = id !== name;
  for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
  if (name === "login") { csrf = ""; $("table").tBodies[0].replaceChildren(); $("l-user").focus({ preventScroll: true }); }
}

/** Runs a form's work with its button held and its error line kept. */
function onSubmit(form, work) {
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const line = form.querySelector(".error"), button = form.querySelector("[type=submit]");
    line.textContent = "";
    button.disabled = true;
    try { await work(); } catch (error) { line.textContent = error.code ? words(error) : error.message; }
    button.disabled = false;
  });
}

/* ---------- Signing in, and the first account ---------- */

onSubmit($("login-form"), async () => {
  const answer = await api("login", { username: $("l-user").value, password: $("l-pass").value, code: $("l-code").value });
  $("login-form").reset();
  await enter(answer);
});

let sealed = "", setupKey = "", signedIn = null;
onSubmit($("setup-form"), async () => {
  if ($("s-pass").value !== $("s-again").value) throw new Error(t("mismatch"));
  setupKey = $("s-key").value.trim();
  const answer = await api("setup", { setupKey, username: $("s-user").value, password: $("s-pass").value });
  sealed = answer.sealed;
  $("qr").src = answer.qr;
  $("totp").textContent = answer.totp.match(/.{1,4}/g).join(" ");
  $("setup-form").reset();
  $("setup-form").hidden = true;
  $("totp-form").hidden = false;
  $("s-code").focus();
});
onSubmit($("totp-form"), async () => {
  signedIn = await api("setup", { setupKey, sealed, code: $("s-code").value });
  sealed = setupKey = "";
  $("qr").removeAttribute("src");
  $("totp").textContent = "";
  $("code-list").replaceChildren(...signedIn.recovery.map(code => Object.assign(document.createElement("li"), { textContent: code })));
  $("totp-form").hidden = true;
  $("codes").hidden = false;
});
$("codes-save").addEventListener("click", () => download(new Blob([signedIn.recovery.join("\r\n") + "\r\n"], { type: "text/plain" }), "admin-recovery-codes.txt"));
$("codes-done").addEventListener("click", () => { $("code-list").replaceChildren(); enter(signedIn); signedIn = null; });

async function enter(answer) {
  csrf = answer.csrf;
  $("who").textContent = answer.username;
  show("panel");
  await load();
}
$("logout").addEventListener("click", async () => { await api("logout", {}).catch(() => {}); show("login"); });

/* ---------- The report ---------- */

const view = { kind: "registrations", sort: "code", dir: "desc", page: 1 };
const chosen = new Set();
let latest = 0;
const query = extra => new URLSearchParams({ ...Object.fromEntries(new FormData($("filters"))), ...view, lang, ...extra });

/** Reads the report again. A change of language keeps what was selected. */
async function load(same = false) {
  const turn = ++latest, kept = same === true ? new Set(chosen) : new Set();
  $("report-error").textContent = "";
  try {
    const data = await api(`report?${query()}`);
    if (turn !== latest) return;          // a slower, older answer must not replace a newer one
    paint(data);
    for (const box of $("table").tBodies[0].querySelectorAll("input")) if (kept.has(Number(box.value))) { box.checked = true; pick(box); }
  } catch (error) { if (turn === latest) $("report-error").textContent = words(error); }
}

const make = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children); return node; };

/** The strip of statuses that filters the report, and the list for changing several people: made once, worded in the language of the answer. */
function nameStatuses(names) {
  statuses = names;
  const strip = $("by-status"), list = $("bulk-status");
  if (!list.options.length) {
    for (const key of ["", ...Object.keys(names)]) {
      const label = make("label", {}, make("input", { type: "radio", name: "status", value: key, defaultChecked: !key }), make("b"), make("span"));
      label.dataset.status = key || "all";
      strip.append(label);
      if (key) list.append(new Option("", key));
    }
    list.value = "approved";
  }
  for (const label of strip.querySelectorAll("label")) label.querySelector("span").textContent = names[label.dataset.status] ?? t("all");
  for (const option of list.options) option.text = names[option.value];
}

/* What a phone shows of each record before its button for all details is pressed. A wide screen shows every column. */
const BRIEF = { registrations: ["code", "name", "email", "phone", "status", "created_at"], visitors: ["code", "created_at", "device", "place"] };

function paint(data) {
  nameStatuses(data.statuses);
  const people = view.kind === "registrations", everyone = Object.values(data.counts).reduce((a, b) => a + b, 0);
  for (const tab of document.querySelectorAll("[role=tab]")) {
    const on = tab.dataset.kind === view.kind;
    tab.setAttribute("aria-selected", on);
    tab.tabIndex = on ? 0 : -1;
    tab.querySelector("b").textContent = tab.dataset.kind === "registrations" ? everyone : data.visitors;
  }
  $("report").setAttribute("aria-labelledby", `tab-${view.kind}`);
  $("by-status").hidden = $("bulk").hidden = $("bulk-apply").hidden = $("play").hidden = !people;
  for (const label of $("by-status").querySelectorAll("label")) label.querySelector("b").textContent = label.dataset.status === "all" ? everyone : data.counts[label.dataset.status] ?? 0;
  $("table").dataset.kind = view.kind;
  $("total").textContent = t("total", { n: data.total });
  chosen.clear();

  const head = make("tr", { role: "row" }), all = document.createElement("input");
  all.type = "checkbox"; all.id = "all"; all.setAttribute("aria-label", t("pickAll"));
  all.addEventListener("change", () => { for (const box of $("table").tBodies[0].querySelectorAll("input")) { box.checked = all.checked; pick(box); } });
  head.append(make("th", { role: "columnheader" }, all));
  for (const column of data.columns) {
    const th = document.createElement("th"), button = document.createElement("button");
    th.scope = "col"; th.role = "columnheader";
    button.type = "button"; button.textContent = column.title;
    if (view.sort === column.key) th.setAttribute("aria-sort", view.dir === "asc" ? "ascending" : "descending");
    button.addEventListener("click", () => {
      Object.assign(view, { dir: view.sort === column.key && view.dir === "asc" ? "desc" : "asc", sort: column.key, page: 1 });
      load();
    });
    th.append(button);
    head.append(th);
  }
  $("table").tHead.replaceChildren(head);
  $("table").tBodies[0].replaceChildren(...data.rows.map(row => {
    const tr = make("tr", { role: "row" }), box = document.createElement("input");
    box.type = "checkbox"; box.value = row.id; box.setAttribute("aria-label", t("pick", { x: row.cells[0] }));
    box.addEventListener("change", () => pick(box));
    tr.append(make("td", { role: "cell", className: "pick" }, box));
    row.cells.forEach((text, i) => {
      const { key, title } = data.columns[i], td = make("td", { role: "cell" });
      Object.assign(td.dataset, { key, title });
      if (!BRIEF[view.kind].includes(key)) td.classList.add("extra");
      tr.append(td);
      if (key !== "status") { td.append(make("bdi", { textContent: text })); return; }
      const select = document.createElement("select");
      select.append(...Object.entries(statuses).map(([key, name]) => new Option(name, key)));
      select.value = select.dataset.status = row.status;
      select.setAttribute("aria-label", t("statusOf", { x: row.cells[1] }));
      select.addEventListener("change", () => setStatus([row.id], select.value));
      td.append(select);
    });
    const more = make("button", { type: "button", className: "plain", textContent: t("more") });
    more.setAttribute("aria-expanded", "false");
    more.addEventListener("click", () => {
      const open = tr.classList.toggle("open");
      more.setAttribute("aria-expanded", open);
      more.textContent = t(open ? "less" : "more");
    });
    tr.append(make("td", { role: "cell", className: "more" }, more));
    return tr;
  }));
  document.querySelector("#report .scroll").hidden = !data.rows.length;
  $("empty").hidden = data.rows.length > 0;
  const filtered = [...new FormData($("filters")).values()].some(Boolean);
  $("empty").querySelector("p").textContent = t(filtered ? "noMatch" : people ? "noPeople" : "noVisitors");
  const pages = Math.max(1, Math.ceil(data.total / data.size));
  if (view.page > pages) { view.page = pages; load(); return; }
  $("pages").hidden = pages < 2;
  $("page").textContent = t("page", { n: view.page, of: pages });
  $("prev").disabled = view.page <= 1;
  $("next").disabled = view.page >= pages;
  countChosen();
}

function pick(box) {
  box.checked ? chosen.add(Number(box.value)) : chosen.delete(Number(box.value));
  box.closest("tr").classList.toggle("on", box.checked);
  countChosen();
}
function countChosen() {
  $("chosen").hidden = !chosen.size;
  $("tools").hidden = chosen.size > 0;
  $("chosen-count").textContent = t("chosen", { n: chosen.size });
}

async function setStatus(ids, status) {
  let failed = "";
  try { await api("status", { ids, status }); } catch (error) { failed = words(error); }
  await load();
  if (failed) $("report-error").textContent = failed;
}
$("bulk-apply").addEventListener("click", () => setStatus([...chosen], $("bulk-status").value));
$("bulk-delete").addEventListener("click", () => {
  const ids = [...chosen];
  $("confirm-text").textContent = t("confirm", { n: ids.length });
  $("confirm").returnValue = "";
  $("confirm").showModal();
  $("confirm").addEventListener("close", async () => {
    if ($("confirm").returnValue !== "yes") return;
    let failed = "";
    try { await api("delete", { kind: view.kind, ids }); } catch (error) { failed = words(error); }
    await load();
    if (failed) $("report-error").textContent = failed;
  }, { once: true });
});

for (const tab of document.querySelectorAll("[role=tab]")) {
  tab.addEventListener("click", () => { Object.assign(view, { kind: tab.dataset.kind, sort: "code", dir: "desc", page: 1 }); $("by-status").querySelector("input").checked = true; $("table").parentElement.scrollTo(0, 0); load(); });
  tab.addEventListener("keydown", event => {
    if (!/^Arrow(Left|Right)$/.test(event.key)) return;
    const other = document.querySelector(`[role=tab]:not(#${tab.id})`);
    other.focus(); other.click();
  });
}
let typing;
$("filters").addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(() => { view.page = 1; load(); }, 250); });
$("filters").addEventListener("submit", event => event.preventDefault());
$("filters").addEventListener("reset", () => setTimeout(() => { view.page = 1; load(); }));
$("refresh").addEventListener("click", () => load());
$("prev").addEventListener("click", () => { view.page--; load(); });
$("next").addEventListener("click", () => { view.page++; load(); });

/* ---------- Files ---------- */

function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
async function exportFile(button, params) {
  button.disabled = true;
  $("report-error").textContent = "";
  try {
    const response = await api(`export?${params}`);
    download(await response.blob(), response.headers.get("content-disposition").match(/filename="([^"]+)"/)[1]);
  } catch (error) { $("report-error").textContent = words(error); }
  button.disabled = false;
}
for (const button of document.querySelectorAll("[data-format]")) button.addEventListener("click", () => exportFile(button, query({ format: button.dataset.format })));
$("play").addEventListener("click", () => exportFile($("play"), "format=play"));

/* ---------- Dialogs ---------- */

$("open-audit").addEventListener("click", async () => {
  try {
    const { rows } = await api("audit");
    $("audit").querySelector("tbody").replaceChildren(...rows.map(row => {
      const tr = document.createElement("tr");
      for (const text of [row.at, `log_${row.event}` in EN ? t(`log_${row.event}`) : row.event, row.ip, row.device, row.detail]) { const b = document.createElement("bdi"); b.textContent = text; tr.insertCell().append(b); }
      return tr;
    }));
    $("audit").showModal();
  } catch (error) { $("report-error").textContent = words(error); }
});
$("open-password").addEventListener("click", () => { $("password-form").reset(); $("password-form").querySelector(".error").textContent = ""; $("password").showModal(); });
$("password-close").addEventListener("click", () => $("password").close());
onSubmit($("password-form"), async () => {
  if ($("p-new").value !== $("p-again").value) throw new Error(t("mismatch"));
  await api("password", { current: $("p-now").value, password: $("p-new").value });
  $("password").close();
});

/* ---------- Start ---------- */

try { if (localStorage.getItem("admin-lang") === "en") setLanguage("en"); } catch { /* private window */ }

try {
  const state = await api("state");
  if (state.signedIn) await enter(state);
  else show(state.needsSetup ? "setup" : "login");
} catch (error) { $("wait").textContent = words(error); }
