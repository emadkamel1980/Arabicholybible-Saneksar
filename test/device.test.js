import assert from "node:assert/strict";
import { test } from "node:test";
import { describe, isBot } from "../server/device.js";

const W = "AppleWebKit/537.36 (KHTML, like Gecko)";
const CASES = [
  ["Chrome on Android with hints", `Mozilla/5.0 (Linux; Android 10; K) ${W} Chrome/143.0.0.0 Mobile Safari/537.36`, { hints: { platformVersion: "16.0.0", model: "Pixel 9" } }, "mobile", "Pixel 9", "Android", "16", "Chrome"],
  ["Chrome on Android without hints: the version is unknown", `Mozilla/5.0 (Linux; Android 10; K) ${W} Chrome/143.0.0.0 Mobile Safari/537.36`, {}, "mobile", "", "Android", "", "Chrome"],
  ["Facebook on Android", `Mozilla/5.0 (Linux; Android 14; SM-A146P Build/UP1A.231005.007; wv) ${W} Version/4.0 Chrome/142.0.7444.102 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/541.0.0.52.80;]`, {}, "mobile", "SM-A146P", "Android", "14", "Facebook"],
  ["Instagram on iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22F76 Instagram 380.0.0.28.85 (iPhone15,4; iOS 18_5)", {}, "mobile", "iPhone", "iOS", "18.5", "Instagram"],
  ["Safari 26, which still writes iOS 18.6", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1", {}, "mobile", "iPhone", "iOS", "26.1", "Safari"],
  ["an iPad that says it is a Mac", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Safari/605.1.15", { touch: 5 }, "tablet", "iPad", "iPadOS", "", "Safari"],
  ["Mac", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Safari/605.1.15", { touch: 0 }, "desktop", "", "macOS", "", "Safari"],
  ["Windows 11 by hints", `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${W} Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0`, { hints: { platformVersion: "19.0.0" } }, "desktop", "", "Windows", "11", "Edge"],
  ["Windows 10 by hints", `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${W} Chrome/143.0.0.0 Safari/537.36`, { hints: { platformVersion: "10.0.0" } }, "desktop", "", "Windows", "10", "Chrome"],
  ["Firefox on Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0", {}, "desktop", "", "Windows", "10 / 11", "Firefox"],
  ["Firefox on Android", "Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0", {}, "mobile", "", "Android", "15", "Firefox"],
  ["Samsung tablet", `Mozilla/5.0 (Linux; Android 10; K) ${W} SamsungBrowser/29.0 Chrome/136.0.0.0 Safari/537.36`, {}, "tablet", "", "Android", "", "Samsung Internet"],
];
for (const [name, ua, info, device, model, os, version, browser] of CASES)
  test(name, () => { const d = describe(ua, info); assert.deepEqual([d.device, d.model, d.os, d.os_version, d.browser], [device, model, os, version, browser]); });

test("robots and bad hints", () => {
  assert.ok(isBot("WhatsApp/2.24") && isBot("") && isBot("Googlebot/2.1") && !isBot(CASES[0][1]) && !isBot(CASES[2][1]));
  assert.doesNotThrow(() => describe(CASES[0][1], { hints: { platformVersion: 5, model: {}, fullVersionList: [null, 4] }, touch: "x" }));
});
