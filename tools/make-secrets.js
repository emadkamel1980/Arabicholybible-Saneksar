// Makes the two secret values the site needs and keeps them in .env.local, a file git ignores.
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";

const file = new URL("../.env.local", import.meta.url);
if (existsSync(file)) {
  console.log(".env.local is already there; it was left as it is.");
} else {
  writeFileSync(file, `APP_SECRET=${randomBytes(48).toString("base64url")}\nSETUP_KEY=${randomBytes(18).toString("base64url")}\n`);
  console.log("Written to .env.local. Copy both lines to the hosting's environment variables.");
}
