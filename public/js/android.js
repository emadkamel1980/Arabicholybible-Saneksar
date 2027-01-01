// The Android page: registering, then giving the three links and the ways to keep them.
import { $, info, lang, onLanguage, ready, send, t } from "./common.js";
import { picturePdf } from "./pdf.js";

// The apps in the order they are shown: the name of each one's link, of its wording, and of its icon.
const APPS = [["bible", "bibleName"], ["synaxarium", "synaxName"], ["katameros", "katName"]];
let links = null, picture = null;
onLanguage(() => {
  for (const id of ["name-error", "email-error", "phone-error", "form-error", "said"]) $(id).textContent = "";
  $("maybe").hidden = true;
  if (links) preparePicture();
});

/* ---------- The form ---------- */

const NEAR = ["gmial.com", "gmai.com", "gmal.com", "gamil.com", "gnail.com", "gmail.co", "gmail.con", "gmail.cm", "gmail.comm", "gmaill.com", "gmil.com", "gmail.om"];
$("email").addEventListener("change", () => {
  const [name, host = ""] = $("email").value.trim().split("@"), near = NEAR.includes(host.toLowerCase());
  $("maybe").hidden = !near;
  if (near) $("maybe").textContent = t("maybe", { x: `\u2068${name}@gmail.com\u2069` });
});
$("maybe").addEventListener("click", () => {
  $("email").value = `${$("email").value.trim().split("@")[0]}@gmail.com`;
  $("maybe").hidden = true;
  $("email").focus();
});

const FIELDS = { name: "errName", email: "errEmail", phone: "errPhone" };
function mark(wrong) {
  for (const [id, message] of Object.entries(FIELDS)) {
    const bad = wrong.includes(id);
    $(id).setAttribute("aria-invalid", bad);
    $(`${id}-error`).textContent = bad ? t(message) : "";
  }
  if (wrong.length) $(wrong[0]).focus();
}
function check() {
  const digits = $("phone").value.replace(/[^\d٠-٩۰-۹]/g, "").length;
  return [
    $("name").value.trim().length < 2 && "name",
    !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test($("email").value.trim()) && "email",
    $("phone").value.trim() && (digits < 7 || digits > 15) && "phone",
  ].filter(Boolean);
}
$("form").addEventListener("submit", async event => {
  event.preventDefault();
  $("form-error").textContent = "";
  const wrong = check();
  mark(wrong);
  if (wrong.length) return;
  const button = $("send");
  button.disabled = true;
  button.textContent = t("sending");
  let message = "errNet", values;
  try {
    await ready;
    const answer = await send("/api/register", { ...info, lang, ...Object.fromEntries(new FormData($("form"))) });
    const data = await answer.json();
    if (answer.ok) { message = ""; showLinks(data.links); }
    else if (data.error === "check_fields") { message = ""; mark(data.fields); }
    else { message = data.error === "too_many" ? "errMany" : "errServer"; values = { n: data.minutes }; }
  } catch { /* the network message stays */ }
  if (message) $("form-error").textContent = t(message, values);
  button.disabled = false;
  button.textContent = t("send");
});

/* ---------- The links, and keeping them ---------- */

function showLinks(given) {
  links = given;
  for (const [name] of APPS) {
    $(`link-${name}`).href = links[name];
    // The long address may break after its slashes and dots, not in the middle of a word.
    $(`link-${name}`).replaceChildren(...links[name].split(/(?<=[/.])(?=\w)/).flatMap(part => [part, document.createElement("wbr")]));
  }
  $("register").hidden = true;
  $("done").hidden = false;
  $("done").focus({ preventScroll: true });
  $("done").scrollIntoView({ block: "start" });
  preparePicture();
}
const asText = () => [t("shareText"), ...APPS.map(([name, words]) => `${t(words)}\n${links[name]}`)].join("\n\n") + "\n";

const load = src => new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = src; });

/** The box with the icons, names and links, drawn on a canvas; and where each app's part of it lies. */
const W = 1080, H = 958, areaOf = i => ({ x: 40, y: 412 + i * 178, width: W - 80, height: 158 });
async function draw(scale = 1) {
  const rtl = lang === "ar";
  const [scene, ...icons] = await Promise.all([load("/img/scene-960.webp?3"), ...APPS.map(([name]) => load(`/img/${name}-256.png`)),
    document.fonts.load("700 44px Amiri", t("bibleName"))]);
  const canvas = document.createElement("canvas");
  canvas.width = W * scale; canvas.height = H * scale;
  const c = canvas.getContext("2d");
  c.scale(scale, scale);
  c.fillStyle = "#120B08"; c.fillRect(0, 0, W, H);
  c.drawImage(scene, 0, 30, 960, 370, 0, 0, W, 416);
  const shade = c.createLinearGradient(0, 120, 0, 416);
  shade.addColorStop(0, "rgba(18,11,8,0)"); shade.addColorStop(.75, "rgba(18,11,8,.9)"); shade.addColorStop(1, "#120B08");
  c.fillStyle = shade; c.fillRect(0, 120, W, 300);
  c.direction = rtl ? "rtl" : "ltr"; c.textBaseline = "alphabetic";
  c.textAlign = "center"; c.fillStyle = "#EDBE63"; c.font = "700 46px Amiri, serif";
  c.fillText(t("pictureTitle"), W / 2, 372);
  APPS.map(([name, words], i) => [icons[i], t(words), links[name]]).forEach(([icon, name, link], i) => {
    const { x: left, y, width, height } = areaOf(i);
    c.fillStyle = "#1E1410"; c.strokeStyle = "#4A362A"; c.lineWidth = 2;
    c.beginPath(); c.roundRect(left, y, width, height, 24); c.fill(); c.stroke();
    c.drawImage(icon, rtl ? W - 40 - 24 - 112 : 64, y + 23, 112, 112);
    const x = rtl ? W - 200 : 200;
    c.textAlign = rtl ? "right" : "left";
    c.direction = rtl ? "rtl" : "ltr";
    c.fillStyle = "#F1E6D6"; c.font = "700 42px Amiri, serif"; c.fillText(name, x, y + 68, W - 260);
    c.direction = "ltr";
    c.fillStyle = "#EDBE63"; c.font = "27px 'Segoe UI', Roboto, sans-serif"; c.fillText(link.replace("https://", ""), x, y + 120, W - 260);
  });
  return canvas;
}
const blobOf = (canvas, type, quality) => new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("no picture")), type, quality));
/** The same picture on a PDF page, twice as fine for zooming and printing. Pressing an app's box opens its link. */
async function drawPdf() {
  const canvas = await draw(2), jpeg = new Uint8Array(await (await blobOf(canvas, "image/jpeg", .93)).arrayBuffer());
  return picturePdf({ jpeg, pixels: canvas, width: W, height: H, title: t("pictureTitle"), lang, areas: APPS.map(([name], i) => ({ ...areaOf(i), url: links[name] })) });
}
// Made as soon as the links show: phones let a page share or copy only straight after a touch.
function preparePicture() {
  const made = picture = draw().then(canvas => blobOf(canvas, "image/png"));
  made.catch(() => { if (picture === made) picture = null; });
  return made;
}
const image = () => picture ?? preparePicture();

const NAME = "Bible-Synaxarium-Katameros-links";
function save(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
const textFile = () => new Blob(["\uFEFF", asText().replaceAll("\n", "\r\n")], { type: "text/plain;charset=utf-8" });

async function copyText() {
  try { await navigator.clipboard.writeText(asText()); return true; } catch { /* older browsers, below */ }
  const box = document.createElement("textarea");
  box.value = asText(); box.readOnly = true; box.className = "trap";
  document.body.append(box); box.select();
  const done = document.execCommand("copy");
  box.remove();
  return done;
}

const actions = {
  "whatsapp": () => { open(`https://wa.me/?text=${encodeURIComponent(asText())}`, "_blank", "noopener"); return ""; },
  "save-text": () => { save(textFile(), `${NAME}.txt`); return "saved"; },
  "save-text-pdf": async () => {          // made beforehand by tools/make-links-pdf.js: real Arabic text needs its fonts
    const file = await fetch(`/files/links-${lang}.pdf`);
    if (!file.ok) return "fail";
    save(await file.blob(), `${NAME}-text.pdf`);
    return "saved";
  },
  "copy-text": async () => await copyText() ? "copied" : "noCopy",
  "share-text": async () => {
    if (!navigator.share) { save(textFile(), `${NAME}.txt`); return "noShare"; }
    await navigator.share({ title: t("title"), text: asText() });
    return "";
  },
  "save-image": async () => { save(await image(), `${NAME}.png`); return "saved"; },
  "save-image-pdf": async () => { save(await drawPdf(), `${NAME}-picture.pdf`); return "saved"; },
  "share-image": async () => {
    const blob = await image(), file = new File([blob], `${NAME}.png`, { type: "image/png" });
    if (!navigator.canShare?.({ files: [file] })) { save(blob, file.name); return "noShare"; }
    await navigator.share({ files: [file] });
    return "";
  },
  "copy-image": async () => {
    if (!navigator.clipboard?.write || !window.ClipboardItem) return "noCopy";
    await navigator.clipboard.write([new ClipboardItem({ "image/png": image() })]);      // the promise itself: Safari needs it so
    return "copied";
  },
};
for (const button of document.querySelectorAll("[data-do]"))
  button.addEventListener("click", async () => {
    $("said").textContent = "";
    button.disabled = true;
    let said = "fail";
    try { said = await actions[button.dataset.do](); } catch (error) { if (error?.name === "AbortError") said = ""; }   // the person closed the share list
    button.disabled = false;
    $("said").textContent = said && t(said);
  });
