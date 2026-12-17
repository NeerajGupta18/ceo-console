// Tests the built-in engine (no n8n): fake Groq and fake Cloudflare, no network.
import http from "node:http";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const SP = 4321, GP = 4322, CP = 4323, S = `http://localhost:${SP}`;
const prompts = [];
let inFlight = 0, maxInFlight = 0, failOnce = true;

const groq = http.createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c)); req.on("end", async () => {
    assert.equal(req.headers.authorization, "Bearer test-key");
    const { messages } = JSON.parse(b);
    const p = messages[0].content;
    prompts.push(p);
    inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 120));
    inFlight--;
    if (p.includes("Market Researcher") && failOnce) { failOnce = false; res.statusCode = 503; return res.end("{}"); }
    const who = p.match(/You are the (.+?) \(/)[1];
    const content = who === "Content Creator" ? "Caption: Meet it.\nHashtags: #a #b #c #d #e #f #g #h\nALT: A bottle.\nImage: A glowing bottle on a desk."
      : who === "Web Developer" ? "<!DOCTYPE html><html><body><h1>Hi</h1></body></html>" : `answer from ${who}`;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
}).listen(GP);

const PIXEL = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";
const cf = http.createServer((req, res) => {
  assert.match(req.url, /\/accounts\/acc\/ai\/run\/@cf\/black-forest-labs\/flux-1-schnell$/);
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ success: true, result: { image: PIXEL } }));
}).listen(CP);

const env = { ...process.env, PORT: SP, N8N_WEBHOOK_URL: "", N8N_IMAGE_WEBHOOK_URL: "", GROQ_API_KEY: "test-key", GROQ_BASE_URL: `http://localhost:${GP}`,
  CF_ACCOUNT_ID: "acc", CF_API_TOKEN: "cf", CF_API_BASE: `http://localhost:${CP}`, GITHUB_TOKEN: "x", PUBLISH_KEY: "owner-secret", LAUNCHES_PER_HOUR: "2" };
const srv = spawn("node", ["server.js"], { env, stdio: "inherit" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const j = async (path, body, headers = {}) => {
  const r = await fetch(S + path, body ? { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) } : { headers });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const product = { name: "PaniPure", description: "A smart water bottle", customer: "Office workers" };

try {
  for (let i = 0; i < 30; i++) { try { if ((await fetch(S + "/health")).ok) break; } catch {} await sleep(200); }
  const health = (await j("/health")).body;
  assert.equal(health.engine, "built-in"); assert.equal(health.image, "built-in");

  const launch = await j("/api/launch", product);
  assert.equal(launch.status, 201);
  const id = launch.body.data.id;
  let run;
  for (let i = 0; i < 150; i++) { run = (await j(`/api/runs/${id}`)).body.data; if (run.finishedAt) break; await sleep(200); }
  assert.ok(run.finishedAt, "run should finish");
  for (const e of Object.values(run.employees)) assert.equal(e.status, "done", `${e.id} should be done: ${e.output}`);
  assert.ok(maxInFlight <= 2, `at most 2 at once, saw ${maxInFlight}`);
  assert.ok(prompts.at(-1).includes("QA Reviewer") && prompts.at(-1).includes("answer from Market Researcher"), "QA runs last and sees the team's work");
  console.log("built-in run: all 9 employees done, retry worked, max parallel", maxInFlight);

  // reject with feedback re-runs only that employee
  const before = prompts.length;
  assert.equal((await j(`/api/runs/${id}/review`, { employee: "brand", action: "reject", note: "Warmer colours" })).status, 200);
  for (let i = 0; i < 50 && prompts.length === before; i++) await sleep(100);
  assert.equal(prompts.length, before + 1);
  assert.ok(prompts.at(-1).includes("Warmer colours"));

  // image through Cloudflare directly
  const img = await j(`/api/runs/${id}/image`, {});
  assert.equal(img.status, 200, JSON.stringify(img.body));
  assert.equal((await fetch(`${S}/api/runs/${id}/image`)).headers.get("content-type"), "image/jpeg");

  // publishing needs the owner key (wrong key refused, before any GitHub call)
  assert.equal((await j(`/api/runs/${id}/publish`, {})).status, 403);
  assert.equal((await j(`/api/runs/${id}/publish`, { key: "wrong" })).status, 403);

  // callbacks need the run's secret
  assert.equal((await j(`/api/callback/${id}`, { employee: "pm", output: "hacked" }, { "x-secret": "nope" })).status, 401);

  // launch limit per visitor (2 in this test)
  assert.equal((await j("/api/launch", product)).status, 201);
  assert.equal((await j("/api/launch", product)).status, 429);
  console.log("BUILT-IN ENGINE TESTS PASSED");
} finally {
  srv.kill(); groq.close(); cf.close();
}
