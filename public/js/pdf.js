/** A one-page PDF holding a JPEG as it is, with link areas over it. Sizes and areas ({ x, y, width, height, url }) are in the picture's own units, from its top left. */
export function picturePdf({ jpeg, pixels, width, height, areas, title, lang }) {
  const scale = .5, n = value => String(+(value * scale).toFixed(2)), encode = text => new TextEncoder().encode(text);
  const uri = url => new URL(url).href.replace(/[\\()]/g, "\\$&");
  const utf16 = text => `<FEFF${[...Array(text.length).keys()].map(i => text.charCodeAt(i).toString(16).padStart(4, "0")).join("")}>`;
  const draw = `q ${n(width)} 0 0 ${n(height)} 0 0 cm /Picture Do Q`;
  const objects = [
    [`<< /Type /Catalog /Pages 2 0 R /Lang (${lang}) /ViewerPreferences << /DisplayDocTitle true >> >>`],
    ["<< /Type /Pages /Kids [3 0 R] /Count 1 >>"],
    [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(width)} ${n(height)}] /Resources << /XObject << /Picture 4 0 R >> >> /Contents 5 0 R /Annots [${areas.map((_, i) => `${7 + i} 0 R`).join(" ")}] >>`],
    [`<< /Type /XObject /Subtype /Image /Width ${pixels.width} /Height ${pixels.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, "\nendstream"],
    [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`],
    [`<< /Title ${utf16(title)} >>`],
    ...areas.map(a => [`<< /Type /Annot /Subtype /Link /Rect [${n(a.x)} ${n(height - a.y - a.height)} ${n(a.x + a.width)} ${n(height - a.y)}] /Border [0 0 0] /A << /S /URI /URI (${uri(a.url)}) >> >>`]),
  ];
  const parts = [], starts = [];
  let length = 0;
  const add = part => { const bytes = typeof part === "string" ? encode(part) : part; parts.push(bytes); length += bytes.length; };
  add("%PDF-1.5\n");
  add(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));          // says that the file holds binary data
  objects.forEach((body, i) => { starts.push(length); add(`${i + 1} 0 obj\n`); body.forEach(add); add("\nendobj\n"); });
  const table = length;
  add(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts.map(at => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}`);
  add(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${table}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}
