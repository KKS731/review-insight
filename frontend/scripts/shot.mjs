// 用本机 Chrome 打开页面截图，检查界面效果。
// 用法：node scripts/shot.mjs [地址] [宽度]
// 截图保存到 scripts/shots/（不提交）
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const BASE = process.argv[2] ?? "http://127.0.0.1:8000/";
const WIDTH = Number(process.argv[3] ?? 1440);
const OUT = path.join(import.meta.dirname, "shots");
fs.mkdirSync(OUT, { recursive: true });

const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find((p) => fs.existsSync(p));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-proxy-server"] });
const page = await browser.newPage();
await page.setViewport({ width: WIDTH, height: 900, deviceScaleFactor: 1 });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

const tag = WIDTH < 700 ? "m-" : "";
const shot = async (name, full = false) => {
  await page.screenshot({ path: path.join(OUT, `${tag}${name}.png`), fullPage: full });
  console.log("saved", `${tag}${name}.png`);
};
const scrollTo = async (id) => {
  await page.evaluate((id) => document.getElementById(id)?.scrollIntoView({ block: "start" }), id);
  await sleep(1400);
};

await page.goto(BASE, { waitUntil: "networkidle0" });
await sleep(1500);
await shot("01-top");

for (const id of ["products", "map", "quotes", "words", "trend", "advice"]) {
  await scrollTo(id);
  await shot(`02-${id}`);
}

// 点问题地图里 GE 的「耐用性」格子，打开原话面板
await scrollTo("map");
await page.evaluate(() => {
  const rows = [...document.querySelectorAll(".matrix .m-row:not(.m-head)")];
  rows[0]?.querySelectorAll(".m-cell")[2]?.click();
});
await sleep(1200);
await shot("03-drawer");
await page.keyboard.press("Escape");
await sleep(600);

// 选中一款商品
await page.evaluate(() => [...document.querySelectorAll(".product-bar .tab")][3]?.click());
await sleep(1500);
await page.evaluate(() => window.scrollTo(0, 0));
await sleep(800);
await shot("04-product");
await scrollTo("map");
await shot("05-product-map");

await page.goto(BASE + "#ice-makers/methods", { waitUntil: "networkidle0" });
await sleep(1000);
await shot("06-methods", true);

await page.goto(BASE, { waitUntil: "networkidle0" });
await sleep(800);
await page.evaluate(() => document.querySelector(".topbar .btn-primary")?.click());
await sleep(700);
await shot("07-upload");

console.log(errors.length ? "ERRORS:\n" + errors.join("\n") : "no console errors");
await browser.close();
