// Writes public/files/links-ar.pdf and links-en.pdf: the text that the page shares, as real text with working links.
// Run it again (npm run links-pdf) after changing the links or their wording.
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import { AR, EN } from "../public/js/text.js";
import { LINKS } from "../server/app.js";

const at = path => fileURLToPath(new URL(`../${path}`, import.meta.url));
const WHOLE = { lineBreak: false, features: [] };          // shapes a line as one piece, which Arabic needs

async function make(lang, words) {
  const rtl = lang === "ar", margin = 44;
  const doc = new PDFDocument({ size: [595, 512], margin: 0, font: null, lang, displayTitle: true, info: { Title: words.title, CreationDate: new Date("2027-01-01T00:00:00Z") } });
  const chunks = [];
  doc.on("data", chunk => chunks.push(chunk));
  const finished = new Promise((resolve, reject) => { doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject); });
  for (const weight of ["Regular", "Bold"]) doc.registerFont(weight, at(`server/fonts/ScheherazadeNew-${weight}.ttf`));
  const line = (text, y, size, weight, color) => {
    doc.font(weight).fontSize(size).fillColor(color);
    const width = doc.widthOfString(text, WHOLE), x = rtl ? doc.page.width - margin - width : margin;
    if (width > doc.page.width - 2 * margin) throw new Error(`too wide: ${text}`);
    doc.text(text, x, y, { ...WHOLE, baseline: "alphabetic" });
    return { x, width };
  };
  line(words.shareText, 74, 21, "Bold", "#5A1420");
  doc.rect(margin, 94, doc.page.width - 2 * margin, 1.2).fill("#C99A3F");
  [[words.bibleName, LINKS.bible], [words.synaxName, LINKS.synaxarium], [words.katName, LINKS.katameros]].forEach(([name, url], i) => {
    const y = 158 + i * 112;
    line(name, y, 22, "Bold", "#222222");
    const { x, width } = line(url, y + 34, 15.5, "Regular", "#0B57A4");
    doc.rect(x, y + 37.5, width, .7).fill("#0B57A4");
    doc.link(x, y + 16, width, 28, url);
  });
  doc.end();
  return finished;
}

mkdirSync(at("public/files"), { recursive: true });
for (const [lang, words] of [["ar", AR], ["en", EN]]) writeFileSync(at(`public/files/links-${lang}.pdf`), await make(lang, words));
