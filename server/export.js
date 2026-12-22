// The report as a file: CSV, XLSX or PDF. Each gets { lang, title, columns: [{title, width}], rows: [[text]], note }.
// The first column is at the right in Arabic and at the left in English.
import { fileURLToPath } from "node:url";
import bidiFactory from "bidi-js";
import { strToU8, zipSync } from "fflate";
import PDFDocument from "pdfkit";

/* ---------- CSV ---------- */

// A cell that starts like a formula would be run by the spreadsheet program, so it is made plain text.
// A phone number such as +2010… is left as it is.
const plain = text => /^[=@\t\r]|^[+-](?!\d+$)/.test(text) ? `'${text}` : text;
const csvCell = text => { text = plain(text); return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text; };

export function toCsv({ columns, rows }) {
  const lines = [columns.map(c => c.title), ...rows].map(cells => cells.map(csvCell).join(","));
  return Buffer.from("\uFEFF" + lines.join("\r\n") + "\r\n", "utf8");   // the mark lets Excel read the Arabic
}

/* ---------- XLSX ---------- */

const xml = text => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const letters = n => n < 26 ? String.fromCharCode(65 + n) : letters(Math.floor(n / 26) - 1) + letters(n % 26);

export function toXlsx({ lang, title, columns, rows }) {
  const rtl = lang !== "en";
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const cell = (text, r, c, style) => `<c r="${letters(c)}${r}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(text)}</t></is></c>`;
  const lines = [columns.map(c => c.title), ...rows].map((cells, i) =>
    `<row r="${i + 1}"${i ? "" : ' ht="24" customHeight="1"'}>${cells.map((text, c) => cell(text, i + 1, c, i ? 2 : 1)).join("")}</row>`);
  const area = `A1:${letters(columns.length - 1)}${rows.length + 1}`;
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const border = side => `<${side} style="thin"><color rgb="FFD9D2C5"/></${side}>`;
  const files = {
    "[Content_Types].xml": `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    "_rels/.rels": `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${HEAD}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="${xml(title.slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${xml(title.slice(0, 31))}'!$A$1:$${letters(columns.length - 1)}$${rows.length + 1}</definedName></definedNames></workbook>`,
    "xl/_rels/workbook.xml.rels": `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `${HEAD}<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF5A1420"/></patternFill></fill></fills><borders count="2"><border/><border>${["left", "right", "top", "bottom"].map(border).join("")}</border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="${rtl ? 2 : 1}"/></xf><xf numFmtId="49" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${rtl ? "right" : "left"}" vertical="center"/></xf></cellXfs></styleSheet>`,
    "xl/worksheets/sheet1.xml": `${HEAD}<worksheet xmlns="${main}"><dimension ref="${area}"/><sheetViews><sheetView${rtl ? ' rightToLeft="1"' : ""} workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width + 3}" customWidth="1"/>`).join("")}</cols><sheetData>${lines.join("")}</sheetData><autoFilter ref="${area}"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup orientation="landscape" fitToHeight="0"/></worksheet>`,
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)]))));
}

/* ---------- PDF ---------- */

const bidi = bidiFactory();
const fontFile = name => fileURLToPath(new URL(`./fonts/${name}`, import.meta.url));
// Noto Naskh is the clearer one for small Arabic text but has no Latin letters; Scheherazade New has both.
const ARABIC = /[\u0600-\u06ff\u0750-\u077f]/;

/** The pieces of one line from left to right, each written in a single direction. */
function visualRuns(text) {
  const levels = bidi.getEmbeddingLevels(text, ARABIC.test(text) ? "rtl" : "ltr");
  const order = bidi.getReorderedIndices(text, levels);
  const runs = [];
  for (const index of order) {
    const level = levels.levels[index], last = runs.at(-1);
    if (last && last.level === level) last.at.push(index);
    else runs.push({ level, at: [index] });
  }
  return runs.map(run => {
    const from = Math.min(...run.at), to = Math.max(...run.at) + 1;
    let piece = text.slice(from, to);
    if (run.level % 2) piece = [...piece].map(c => bidi.getMirroredCharacter(c) ?? c).join("");
    return { text: piece, rtl: run.level % 2 === 1 };
  });
}

export function toPdf({ lang, title, columns, rows, note }) {
  const rtl = lang !== "en";
  const doc = new PDFDocument({ size: "A3", layout: "landscape", margin: 24, bufferPages: true, font: null, info: { Title: title, Creator: "Testers invitation" } });
  const chunks = [];
  doc.on("data", chunk => chunks.push(chunk));
  const finished = new Promise((resolve, reject) => { doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject); });
  for (const weight of ["Regular", "Bold"])
    doc.registerFont(`arabic${weight}`, fontFile(`NotoNaskhArabic-${weight}.ttf`)).registerFont(`latin${weight}`, fontFile(`ScheherazadeNew-${weight}.ttf`));

  const left = 24, right = doc.page.width - 24, bottom = doc.page.height - 34;
  const start = rtl ? right : left, onward = rtl ? -1 : 1;          // where a line begins, and which way it goes on
  const scale = (right - left) / columns.reduce((sum, c) => sum + c.width, 0);
  const SIZE = 8.2, LINE = 12.5, PAD = 3.5;

  // `features`, even empty, makes PDFKit shape a whole piece at once; word by word, Arabic words come out in the wrong order.
  const WHOLE = { lineBreak: false, features: [] };
  let weight = "Regular", size = SIZE;
  const style = (w, s, color) => { weight = w; size = s; doc.fillColor(color); };
  function useFont(piece) {
    doc.font(`${ARABIC.test(piece) ? "arabic" : "latin"}${weight}`).fontSize(size);
    // The same words come back in most rows. Shaping each of them once makes a long report many times faster.
    const font = doc._font;
    if (font.shaped) return;
    font.shaped = new Map();
    const shape = font.layoutRun.bind(font);
    font.layoutRun = (text, features) => font.shaped.get(text) ?? font.shaped.set(text, shape(text, features)).get(text);
  }
  function runsOf(line) {
    // Each piece needs one font, so a run is cut where Arabic letters meet other ones (a comma or a middle dot, for example).
    const runs = visualRuns(line).flatMap(run => {
      if (!ARABIC.test(run.text)) return [run.text];
      const pieces = run.text.match(/[\u0600-\u06ff\u0750-\u077f\s]+|[^\u0600-\u06ff\u0750-\u077f\s]+/g);
      return run.rtl ? pieces.reverse() : pieces;
    });
    return runs.map(text => { useFont(text); return { text, width: doc.widthOfString(text, WHOLE) }; });
  }
  const known = new Map();
  const widthOf = text => {
    const key = `${weight}|${size}|${text}`;
    if (!known.has(key)) known.set(key, runsOf(text).reduce((sum, run) => sum + run.width, 0));
    return known.get(key);
  };
  function draw(line, x, y) {        // x is the edge that the line begins at, y the line the letters stand on
    const runs = runsOf(line);
    let at = rtl ? x - runs.reduce((sum, run) => sum + run.width, 0) : x;
    for (const run of runs) { useFont(run.text); doc.text(run.text, at, y, { ...WHOLE, baseline: "alphabetic" }); at += run.width; }
  }
  function wrapText(text, width) {
    const lines = [];
    let line = "";
    for (let word of text.split(/\s+/).filter(Boolean)) {
      if (line && widthOf(`${line} ${word}`) <= width) { line += ` ${word}`; continue; }
      if (line) lines.push(line);
      while (widthOf(word) > width && word.length > 1) {      // a long address: cut where the cell ends
        let cut = word.length - 1;
        while (cut > 1 && widthOf(word.slice(0, cut)) > width) cut--;
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      line = word;
    }
    if (line) lines.push(line);
    return lines;
  }
  function row(cells, y, { head = false, shade = false } = {}) {
    style(head ? "Bold" : "Regular", SIZE, "#222222");
    const wrapped = cells.map((text, i) => wrapText(text, columns[i].width * scale - 2 * PAD));
    const height = Math.max(1, ...wrapped.map(lines => lines.length)) * LINE + 2 * PAD;
    if (y + height > bottom) return 0;
    if (head || shade) doc.rect(left, y, right - left, height).fill(head ? "#5A1420" : "#F8F4EC");
    let x = start;
    wrapped.forEach((lines, i) => {
      const width = columns[i].width * scale;
      doc.fillColor(head ? "#FFFFFF" : "#222222");
      lines.forEach((line, n) => draw(line, x + onward * PAD, y + PAD + n * LINE + 8.6));
      doc.rect(rtl ? x - width : x, y, width, height).lineWidth(.4).stroke("#D3CABB");
      x += onward * width;
    });
    return height;
  }

  style("Bold", 15, "#5A1420");
  draw(title, start, 38);
  style("Regular", 9, "#555555");
  draw(note, start, 56);
  const heads = columns.map(c => c.title);
  let y = 66;
  y += row(heads, y, { head: true });
  rows.forEach((cells, i) => {
    let height = row(cells, y, { shade: i % 2 === 1 });
    if (!height) {
      doc.addPage();
      y = 24;
      y += row(heads, y, { head: true });
      height = row(cells, y, { shade: i % 2 === 1 });
    }
    y += height;
  });
  const pages = doc.bufferedPageRange().count;
  for (let i = 0; i < pages; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;     // the page number sits below the text area
    style("Regular", 8, "#777777");
    draw(rtl ? `صفحة ${i + 1} من ${pages}` : `Page ${i + 1} of ${pages}`, start, doc.page.height - 18);
  }
  doc.end();
  return finished;
}
