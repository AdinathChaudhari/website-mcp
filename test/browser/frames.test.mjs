// Same-origin iframes and open shadow roots: snapshot, capture, wm.docs and the challenge guard, in a real Chromium.
// The page is served offline from a route (no network); the code under test is exactly what the extension would inject.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { handleMessage } from "../../extension/lib.js";
import { installFixtureTool, tempHome, rm } from "../helpers/index.mjs";

const home = tempHome("wm-frames-");
process.env.WEBSITE_MCP_HOME = home;
const { runTool } = await import("../../dist/runtime/run.js");
const helpers = readFileSync(new URL("../../extension/page-helpers.js", import.meta.url), "utf8");
const O = "https://fixture.invalid";
const U = `${O}/app`;
const attr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const DEEP = `<p class="deep">Deep &amp; "quoted" text</p>`;
const INNER = `<html><head><title>Inner</title></head><body><ul><li class="card">Card A</li><li class="card">Card B</li></ul><img src="/in.png"><iframe srcdoc="${attr(DEEP)}"></iframe></body></html>`;
const frame = (html, style = "") => `<iframe id="blk" style="${style}" srcdoc="${attr(html)}"></iframe>`;
/** A same-origin frame (with a nested one), a sandboxed frame and a data: frame (both unreadable), and an open shadow root. */
const PAGE = (extra = "") => `<!doctype html><html><head><title>Top</title></head><body><main><h1>Top</h1><img src="/a.png">` +
  `<iframe id="same" src="/frame" srcdoc="${attr(INNER)}"></iframe><iframe id="sand" sandbox srcdoc="<p>sandboxed</p>"></iframe><iframe id="data" src="data:text/html,<p>opaque</p>"></iframe>` +
  `<div id="host"><template shadowrootmode="open"><button aria-label="Shadow button">In shadow</button></template></div>${extra}</main></body></html>`;

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); rm(home); });

/** Open `html` at U with every other request aborted and recorded. */
async function open(html, headers = {}) {
  const context = await browser.newContext();
  const requests = [];
  let served = false;
  await context.route("**/*", (route) => {
    const req = route.request();
    requests.push(req.url());
    if (!served && req.isNavigationRequest() && req.url() === U) { served = true; return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html, headers }); }
    return route.abort("blockedbyclient");
  });
  const page = await context.newPage();
  await page.goto(U, { waitUntil: "load" });
  return { page, requests, close: () => context.close() };
}
/** The exact code the extension injects for a snapshot / explore / capture request. */
async function injected(type, code = "") {
  let got;
  const chrome = {
    storage: { local: { get: async () => ({ explore: { [O]: Date.now() + 60000 } }) } },
    permissions: { contains: async () => true },
    tabs: { get: async () => ({ id: 1, url: U }) },
    userScripts: { getScripts: async () => [], execute: async (o) => { got = o.js[0].code; return [{ result: { ok: true, value: "null" } }]; } },
  };
  await handleMessage(chrome, { type, id: "1", tabId: 1, code, timeoutMs: 500 }, helpers, "0");
  return got;
}
const value = (r) => { assert.equal(r.ok, true, JSON.stringify(r)); return JSON.parse(r.value); };
/** Save `html` as a capture of a draft page tool whose code is `source`, and run it offline through page-eval. */
function replay(as, html, source) {
  const dir = join(home, "drafts", as, "captures");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "1.html"), html);
  writeFileSync(join(dir, "1.json"), JSON.stringify({ url: U }));
  installFixtureTool(home, "quotes_page", O, "drafts", { as, sourceTransform: () => source });
  return runTool(as, {}, { draft: true, capture: join(dir, "1.html") });
}
const DOCS_TOOL = `export default async ({ wm }) => ({ quotes: wm.docs().flatMap((d) => [...d.querySelectorAll(".card,.deep")]).map((e) => ({ text: e.textContent.trim(), author: String(wm.docs().length) })) });`;

test("snapshot lists what is inside a same-origin iframe (nested too) and an open shadow root; unreadable frames are skipped without an error", async () => {
  const p = await open(PAGE());
  try {
    const out = value(await p.page.evaluate(await injected("snapshot")));
    assert.match(out, /^ +iframe "srcdoc"\n +list\n +listitem: Card A\n +listitem: Card B\n +iframe "srcdoc"\n +p: Deep & "quoted" text$/m);
    assert.match(out, /^ +#shadow\n +button "Shadow button": In shadow$/m);
    assert.doesNotMatch(out, /sandboxed|opaque/);
    assert.equal(out.match(/iframe "/g).length, 2, "only the two readable frames are entered");
  } finally { await p.close(); }
});

test("capture inlines each same-origin frame as srcdoc (nested too) without touching the live page or the network", async () => {
  const p = await open(PAGE());
  try {
    const before = await p.page.evaluate(() => document.documentElement.outerHTML);
    const sent = p.requests.length;
    const cap = value(await p.page.evaluate(await injected("capture")));
    assert.equal(cap.url, U); assert.equal(cap.title, "Top");
    assert.equal(await p.page.evaluate(() => document.documentElement.outerHTML), before, "live DOM unchanged");
    await p.page.waitForTimeout(200);
    assert.deepEqual(p.requests.slice(sent), [], "building the capture fetched nothing");
    assert.doesNotMatch(cap.html, /data-wm-srcdoc/, "no placeholder left behind");
    assert.match(cap.html, /<iframe id="same" src="\/frame" srcdoc="<html><head><title>Inner<\/title>/, "src and id kept, srcdoc holds the frame's document");
    // The saved file replays offline (JavaScript off, network blocked): a tool reads both frame levels through wm.docs().
    const out = await replay("frames_docs", cap.html, DOCS_TOOL);
    assert.deepEqual(out.quotes.map((q) => q.text), ["Card A", "Card B", 'Deep & "quoted" text']);
    assert.equal(out.quotes[0].author, "3", "top + frame + nested frame; the sandboxed and data: frames are not readable");
  } finally { await p.close(); }
});

test("capture of a page with no readable frame is the plain outerHTML, and it works on a Trusted Types page", async () => {
  const plain = await open(`<!doctype html><html><head><title>Plain</title></head><body><p>one</p><template><i>t</i></template><iframe sandbox srcdoc="<p>x</p>"></iframe></body></html>`);
  try {
    assert.equal(value(await plain.page.evaluate(await injected("capture"))).html, await plain.page.evaluate(() => document.documentElement.outerHTML));
  } finally { await plain.close(); }
  const tt = await open(PAGE(), { "content-security-policy": "require-trusted-types-for 'script'" });
  try {
    assert.match(value(await tt.page.evaluate(await injected("capture"))).html, /srcdoc="<html><head><title>Inner/);
  } finally { await tt.close(); }
});

test("wm.docs() is the top document plus readable frame documents, usable from explore code", async () => {
  const p = await open(PAGE());
  try {
    const out = value(await p.page.evaluate(await injected("explore", "return wm.docs().map((d) => d.title + ':' + d.querySelectorAll('.card,.deep').length)")));
    assert.deepEqual(out, ["Top:0", "Inner:2", ":1"]);
  } finally { await p.close(); }
});

test("a block page drawn inside a rendered same-origin frame is a CHALLENGE (model code never runs); a hidden frame is not", async () => {
  const BLOCK = "<h1>Let's verify you are human</h1>";
  const cases = [
    ["heading in a visible frame", frame(BLOCK), /page says: Let's verify you are human \(in a frame\)/],
    ["title in a frame below the fold", `<div style="height:5000px"></div>` + frame("<title>Security check</title><p>x</p>"), /page says: Security check \(in a frame\)/],
    ["captcha widget in a frame", frame('<div class="g-recaptcha" style="width:300px;height:80px"></div>'), /captcha on the page \(in a frame\)/],
    ["heading in a display:none frame", frame(BLOCK, "display:none"), null],
    ["ordinary frame", "", null],
  ];
  for (const [name, extra, want] of cases) {
    const p = await open(PAGE(extra));
    try {
      for (const type of ["snapshot", "explore", "capture"]) {
        const r = await p.page.evaluate(await injected(type, "document.body.setAttribute('data-ran', '1'); return 1"));
        if (want) { assert.equal(r.ok, false, `${name} ${type}`); assert.match(r.challenge, want, `${name} ${type}`); }
        else assert.equal(r.ok, true, `${name} ${type}: ${JSON.stringify(r)}`);
      }
      assert.equal(await p.page.evaluate(() => document.body.getAttribute("data-ran")), want ? null : "1", name);
    } finally { await p.close(); }
  }
});

test("replay: a capture whose inlined frame holds a block page is CHALLENGE, not a result", async () => {
  const html = `<html><head><title>Top</title></head><body><iframe src="/frame" srcdoc="${attr("<html><head><title>Inner</title></head><body><h1>Let's verify you are human</h1></body></html>")}"></iframe></body></html>`;
  await assert.rejects(replay("frames_block", html, DOCS_TOOL), (e) => e.code === "CHALLENGE" && /in a frame/.test(e.message));
});
