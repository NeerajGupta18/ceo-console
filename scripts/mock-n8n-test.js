// Tests the server end to end with a fake n8n (no network, no LLM).
import http from "node:http";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const SP = 4311, MP = 4312, S = `http://localhost:${SP}`;
const received = [];

const mock = http.createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c)); req.on("end", async () => {
    const p = JSON.parse(b); received.push(p); res.end("ok");
    for (const e of p.employees) {
      const output = e.id === "web" ? "```html\n<!DOCTYPE html><html><body><h1>Hi</h1></body></html>\n```" : `output of ${e.id}`;
      await fetch(p.callbackUrl, { method: "POST", headers: { "content-type": "application/json", "x-secret": p.secret }, body: JSON.stringify({ employee: e.id, output }) });
    }
  });
}).listen(MP);

const srv = spawn("node", ["server.js"], { env: { ...process.env, PORT: SP, N8N_WEBHOOK_URL: `http://localhost:${MP}`, GITHUB_TOKEN: "" }, stdio: "inherit" });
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
  assert.equal(received[0].employees.length, 7);
  assert.match(received[0].employees[0].prompt, /PaniPure/);

  await sleep(1500);
  const r = (await j("/api/runs/" + id)).body.data;
  for (const e of Object.values(r.employees)) assert.equal(e.status, "done", e.id + " should be done");
  assert.ok(r.finishedAt, "finishedAt set");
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

  // publish without token
  assert.equal((await j(`/api/runs/${id}/publish`, {})).status, 400);

  console.log("ALL TESTS PASSED");
} catch (e) { console.error("TEST FAILED:", e.message); process.exitCode = 1; }
finally { srv.kill(); mock.close(); }
