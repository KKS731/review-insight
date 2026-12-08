// 用本机 Chrome 走一遍主要流程并截图，检查界面效果。
// 用法：node scripts/shot.mjs [地址] [宽度] [像素比]
// 截图保存到 scripts/shots/（不提交）。上传测试的数据集会在结束时删除。
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const BASE = process.argv[2] ?? "http://127.0.0.1:8000/";
const WIDTH = Number(process.argv[3] ?? 1440);
const DPR = Number(process.argv[4] ?? 1);
const XLSX = path.join(import.meta.dirname, "..", "..", "data", "sample", "upload_example.xlsx");
const OUT = path.join(import.meta.dirname, "shots");
fs.mkdirSync(OUT, { recursive: true });

const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find((p) => fs.existsSync(p));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-proxy-server"] });
const page = await browser.newPage();
await page.setViewport({ width: WIDTH, height: 900, deviceScaleFactor: DPR });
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
  await sleep(900);
};
const waitDone = () => page.waitForFunction(() => !document.querySelector(".progress"), { timeout: 120000 });
const click = (sel) => page.evaluate((sel) => document.querySelector(sel)?.click(), sel);

// 1. 首页
await page.goto(BASE, { waitUntil: "networkidle0" });
await sleep(800);
await shot("01-home");

// 2. 示例数据：生成过程中和完成后
await page.evaluate(() => [...document.querySelectorAll(".intro-sample .btn-text")][0]?.click());
await sleep(900);
await shot("02-stream-early");
await sleep(1200);
await page.evaluate(() => window.scrollTo(0, 900));
await sleep(300);
await shot("03-stream-mid");
await page.waitForSelector("#advice", { timeout: 60000 });
await scrollTo("advice");
await sleep(500);
await shot("04-advice-streaming");
await waitDone();
await sleep(400);
await shot("05-advice-done");
await page.evaluate(() => window.scrollTo(0, 0));
await sleep(500);
await shot("06-done-top");
for (const id of ["products", "map", "quotes", "words", "trend"]) {
  await scrollTo(id);
  await shot(`07-${id}`);
}

// 3. 原话面板
await scrollTo("map");
await page.evaluate(() => {
  const rows = [...document.querySelectorAll(".matrix .m-row:not(.m-head)")];
  rows[0]?.querySelectorAll(".m-cell")[2]?.click();
});
await sleep(1000);
await shot("08-drawer");
await page.keyboard.press("Escape");
await sleep(500);

// 4. 上传 Excel
await page.goto(BASE, { waitUntil: "networkidle0" });
await sleep(500);
await click(".intro-actions .btn-primary");
await sleep(500);
const input = await page.$('.modal input[type="file"]');
await input.uploadFile(XLSX);
await page.waitForSelector(".field-grid", { timeout: 30000 });
await sleep(500);
await shot("09-upload-preview");
await click(".modal-actions .btn-primary");
await sleep(250);
await shot("10-upload-processing");
await page.waitForFunction(() => location.hash.length > 3, { timeout: 60000 });
await sleep(1500);
await shot("11-upload-stream");
await waitDone();
const upId = await page.evaluate(() => location.hash.slice(1).split("/")[0]);
await page.evaluate(() => window.scrollTo(0, 0));
await sleep(400);
await shot("12-upload-done-top");
await scrollTo("advice");
await shot("13-upload-advice");
await page.evaluate((id) => fetch(`/api/datasets/${id}`, { method: "DELETE" }), upId);
console.log("deleted test upload", upId);

console.log(errors.length ? "ERRORS:\n" + errors.join("\n") : "no console errors");
await browser.close();
