// Runs the whole site on this computer:  npm run dev
// The data stays in .local/db. With "npm run demo" it is kept in memory only, with invented people and visitors to look at.
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../server/app.js";
import { localDb } from "./local-db.js";

const root = fileURLToPath(new URL("..", import.meta.url)), site = join(root, "public");
const demo = process.argv.includes("--demo"), port = Number(process.env.PORT) || 8790;
const env = { APP_SECRET: "only-for-this-computer-only-for-this-computer", SETUP_KEY: "local-setup-key-0000", ...process.env };
if (!demo && existsSync(join(root, ".env.local")))
  for (const [, key, value] of readFileSync(join(root, ".env.local"), "utf8").matchAll(/^([A-Z_]+)=(\S+)/gm)) env[key] = value;
if (!demo) mkdirSync(join(root, ".local"), { recursive: true });
const db = localDb(demo ? undefined : join(root, ".local", "db"));
if (demo) await (await import("../test/demo-data.js")).fill(db);
const app = createApp({ db, env });

const config = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
const extra = config.headers.map(h => [new RegExp(`^${h.source}$`), h.headers]);
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png", ".ico": "image/x-icon", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".pdf": "application/pdf" };

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  for (const [path, headers] of extra)
    if (path.test(url.pathname)) for (const h of headers) if (h.key !== "Strict-Transport-Security") res.setHeader(h.key, h.value);
  if (url.pathname.startsWith("/api/")) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const headers = new Headers(Object.entries(req.headers).filter(([, v]) => typeof v === "string"));
    headers.set("x-real-ip", (demo && req.headers["x-real-ip"]) || req.socket.remoteAddress);
    const answer = await app(new Request(url, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    return res.end(Buffer.from(await answer.arrayBuffer()));
  }
  let path = normalize(join(site, decodeURIComponent(url.pathname)));
  if (!path.startsWith(site)) { res.writeHead(400); return res.end(); }
  if (!extname(path)) path = join(path, "index.html");
  try {
    const data = await readFile(path);
    res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" });
    res.end(data);
  } catch {
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("404");
  }
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}${demo ? "  (demo data)" : ""}`));
