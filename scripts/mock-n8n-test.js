// Tests the server end to end with a fake n8n (no network, no LLM).
import http from "node:http";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";

const SP = 4311, MP = 4312, IP = 4313, S = `http://localhost:${SP}`;
const received = [];

const mock = http.createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c)); req.on("end", async () => {
    const p = JSON.parse(b); received.push(p); res.end("ok");
    for (const e of p.employees) {
      const output = e.id === "content" ? "Caption: Meet PaniPure.\nHashtags: #a #b #c #d #e #f #g #h\nALT: A smart bottle on a desk.\nImage: A sleek bottle glowing on a sunlit desk." : e.id === "web" ? "```html\n<!DOCTYPE html><html><body><h1>Hi</h1></body></html>\n```" : `output of ${e.id}`;
      await fetch(p.callbackUrl, { method: "POST", headers: { "content-type": "application/json", "x-secret": p.secret }, body: JSON.stringify({ employee: e.id, output }) });
    }
  });
}).listen(MP);

// fake n8n image workflow (stands in for Cloudflare FLUX.1 schnell)
const PIXEL = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";
const imageCalls = [];
let imageMode = "ok";
const imageMock = http.createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
    imageCalls.push(JSON.parse(b));
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(imageMode === "ok" ? { image: PIXEL, mime: "image/jpeg" } : { error: "Cloudflare said no" }));
  });
}).listen(IP);

const srv = spawn("node", ["server.js"], { env: { ...process.env, PORT: SP, N8N_WEBHOOK_URL: `http://localhost:${MP}`, GITHUB_TOKEN: "", N8N_IMAGE_WEBHOOK_URL: `http://localhost:${IP}`, CF_ACCOUNT_ID: "test-account" }, stdio: "inherit" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const j = async (path, body) => { const r = await fetch(S + path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}); return { status: r.status, body: await r.json().catch(() => ({})) }; };

try {
  for (let i = 0; i < 30; i++) { try { if ((await fetch(S + "/health")).ok) break; } catch {} await sleep(200); }

  // bad input
  assert.equal((await j("/api/launch", { name: "x" })).status, 400);

  // launch
  const l = await j("/api/launch", { name: "PaniPure", description: "smart bottle", customer: "office workers" });
  assert.equal(l.status, 201);
  const id = l.body.data.id;
  assert.equal(l.body.data.secret, undefined, "secret must not leak");
  assert.equal(received[0].employees.length, 8);
  assert.match(received[0].employees[0].prompt, /PaniPure/);

  // content creator: small model, prompt asks for the four labels
  const cc = received[0].employees.find((e) => e.id === "content");
  assert.ok(cc, "content creator sent");
  assert.equal(cc.model, "openai/gpt-oss-20b", "content creator uses the small model");
  for (const label of ["Caption:", "Hashtags:", "ALT:", "Image:"]) assert.ok(cc.prompt.includes(`'${label}'`), "prompt asks for " + label);

  await sleep(1500);
  const r = (await j("/api/runs/" + id)).body.data;
  for (const e of Object.values(r.employees)) assert.equal(e.status, "done", e.id + " should be done");
  assert.ok(r.finishedAt, "finishedAt set");
  const lines = r.employees.content.output.split("\n");
  assert.equal(lines.length, 4, "exactly four lines");
  ["Caption:", "Hashtags:", "ALT:", "Image:"].forEach((l, i) => assert.ok(lines[i].startsWith(l), "line " + (i + 1) + " is " + l));
  assert.equal(lines[1].match(/#\w+/g).length, 8, "8 hashtags");
  assert.equal(received.length, 2, "second call is the QA reviewer");
  assert.match(received[1].employees[0].prompt, /TEAM WORK TO REVIEW/);

  // landing page
  const lp = await fetch(`${S}/api/runs/${id}/landing`);
  assert.match(await lp.text(), /^<!DOCTYPE html>/);

  // wrong secret
  const bad = await fetch(`${S}/api/callback/${id}`, { method: "POST", headers: { "content-type": "application/json", "x-secret": "nope" }, body: "{}" });
  assert.equal(bad.status, 401);

  // review: reject needs a note, then re-runs just that employee
  assert.equal((await j(`/api/runs/${id}/review`, { employee: "marketer", action: "reject" })).status, 400);
  assert.equal((await j(`/api/runs/${id}/review`, { employee: "marketer", action: "reject", note: "shorter" })).status, 200);
  await sleep(600);
  assert.equal(received.at(-1).employees[0].id, "marketer");
  assert.match(received.at(-1).employees[0].prompt, /CEO REJECTED/);
  assert.equal((await j(`/api/runs/${id}/review`, { employee: "pm", action: "approve" })).body.data.employees.pm.review, "approved");

  // image step
  assert.match(fs.readFileSync(".gitignore", "utf8"), /^\.env\.local$/m, ".env.local must be git-ignored");
  const g = await j(`/api/runs/${id}/image`, {});
  assert.equal(g.status, 200);
  assert.equal(g.body.data.image.status, "done");
  assert.equal(imageCalls.length, 1);
  assert.equal(imageCalls[0].prompt, "A sleek bottle glowing on a sunlit desk.", "only the Image line is sent");
  assert.equal(imageCalls[0].accountId, "test-account");
  const pic = await fetch(`${S}/api/runs/${id}/image`);
  assert.equal(pic.status, 200);
  assert.match(pic.headers.get("content-type"), /^image\//);
  assert.ok((await pic.arrayBuffer()).byteLength > 20, "picture bytes served");
  const polled = JSON.stringify((await j("/api/runs/" + id)).body);
  assert.ok(!polled.includes(PIXEL) && !polled.includes("test-account"), "view must not leak picture or account id");
  assert.ok(!JSON.stringify((await j("/health")).body).includes("test-account"), "health must not leak account id");
  imageMode = "fail";
  const f = await j(`/api/runs/${id}/image`, {});
  assert.equal(f.status, 502);
  assert.match(f.body.message, /Cloudflare said no/);
  assert.equal((await j("/api/runs/" + id + "/image", undefined)).status, 404, "failed run has no picture");

  // publish without token
  assert.equal((await j(`/api/runs/${id}/publish`, {})).status, 400);

  console.log("ALL TESTS PASSED");
} catch (e) { console.error("TEST FAILED:", e.message); process.exitCode = 1; }
finally { srv.kill(); mock.close(); imageMock.close(); }
