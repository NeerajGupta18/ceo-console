import express from "express";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EMPLOYEES, QA, ALL, buildPrompt } from "./employees.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Local secrets (git-ignored). On Render there is no file; real env vars are used.
try { process.loadEnvFile(path.join(__dirname, ".env.local")); } catch {}
const app = express();
app.set("trust proxy", 1); // Render sits in front: use the real visitor address for limits
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

const PORT = process.env.PORT || 3000;
const N8N_WEBHOOK_URL = process.env.N8N_WEBHOOK_URL || "";
const N8N_IMAGE_WEBHOOK_URL = process.env.N8N_IMAGE_WEBHOOK_URL || "";
const CF_ACCOUNT_ID = process.env.CF_ACCOUNT_ID || "";
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || "";
const GITHUB_REPO = process.env.GITHUB_REPO || "NeerajGupta18/ceo-console";
// Built-in engine: used when n8n is not configured, so the live site needs no laptop.
const GROQ_API_KEY = process.env.GROQ_API_KEY || "";
const GROQ_BASE_URL = process.env.GROQ_BASE_URL || "https://api.groq.com/openai/v1";
const CF_API_TOKEN = process.env.CF_API_TOKEN || "";
const CF_API_BASE = process.env.CF_API_BASE || "https://api.cloudflare.com/client/v4";
const PUBLISH_KEY = process.env.PUBLISH_KEY || "";
const ENGINE = N8N_WEBHOOK_URL ? "n8n" : GROQ_API_KEY ? "built-in" : "none";
const IMAGE_ENGINE = N8N_IMAGE_WEBHOOK_URL && CF_ACCOUNT_ID ? "n8n" : CF_API_TOKEN && CF_ACCOUNT_ID ? "built-in" : "none";

// Simple per-visitor limits so a public demo cannot drain the free AI quotas.
const hits = new Map();
function allow(req, kind, max, windowMs = 3600_000) {
  const key = `${kind}:${req.ip}`;
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= max) { hits.set(key, list); return false; }
  list.push(now);
  hits.set(key, list);
  return true;
}
const LIMITS = { launch: Number(process.env.LAUNCHES_PER_HOUR || 3), revise: 10, image: 5 };
const tooMany = (res, what) => res.status(429).json({ error: "rate_limited", message: `You've reached the demo limit for ${what}. Please try again in an hour.` });

// In-memory store (resets when Render restarts the service; the browser keeps a copy too).
const runs = new Map();

const publicUrl = (req) =>
  process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_URL || `${req.protocol}://${req.get("host")}`;

const clean = (s) => String(s ?? "").trim().slice(0, 600);

function view(run) {
  const { secret, image, ...rest } = run;
  // never send the picture bytes in the polled view; the browser fetches them from /api/runs/:id/image
  if (image) rest.image = { status: image.status, error: image.error || "", at: image.at };
  return rest;
}

async function sendToN8n(run, baseUrl, employees, promptFor) {
  if (!N8N_WEBHOOK_URL) throw new Error("N8N_WEBHOOK_URL is not set on the server");
  const payload = {
    runId: run.id,
    callbackUrl: `${baseUrl}/api/callback/${run.id}`,
    secret: run.secret,
    employees: employees.map((e) => ({ id: e.id, name: e.name, model: e.model, prompt: promptFor(e) }))
  };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch(N8N_WEBHOOK_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: ctrl.signal
    });
    if (!r.ok) throw new Error(`n8n answered ${r.status}`);
  } finally {
    clearTimeout(t);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One employee's call to Groq, with retries for rate limits and server errors.
async function askGroq(model, prompt) {
  for (let attempt = 1; ; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 120000);
    try {
      const r = await fetch(`${GROQ_BASE_URL}/chat/completions`, {
        method: "POST",
        headers: { authorization: `Bearer ${GROQ_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], temperature: 0.6, reasoning_effort: "low", max_completion_tokens: 4500 }),
        signal: ctrl.signal
      });
      if ((r.status === 429 || r.status >= 500) && attempt < 3) { await sleep(5000 * attempt); continue; }
      if (!r.ok) throw new Error(`Groq answered ${r.status}`);
      const text = (await r.json())?.choices?.[0]?.message?.content || "";
      if (!text.trim()) throw new Error("Groq returned no text");
      return text;
    } catch (err) {
      if (attempt >= 3 || err.message.startsWith("Groq answered 4")) throw err.name === "AbortError" ? new Error("Groq timed out") : err;
      await sleep(5000 * attempt);
    } finally {
      clearTimeout(t);
    }
  }
}

// Runs the employees two at a time, like the n8n workflow's batching, and records each answer.
function runBuiltIn(run, baseUrl, employees, promptFor) {
  const queue = employees.map((e) => ({ e, prompt: promptFor(e) }));
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      try { await record(run, baseUrl, job.e.id, await askGroq(job.e.model, job.prompt), null); }
      catch (err) { await record(run, baseUrl, job.e.id, "", err.message); }
    }
  };
  for (let i = 0; i < 2; i++) worker();
}

// Sends employees to whichever engine is configured. Results arrive through record().
async function dispatch(run, baseUrl, employees, promptFor) {
  if (ENGINE === "n8n") return sendToN8n(run, baseUrl, employees, promptFor);
  if (ENGINE === "built-in") return runBuiltIn(run, baseUrl, employees, promptFor);
  throw new Error("No AI engine: set GROQ_API_KEY (built-in) or N8N_WEBHOOK_URL (n8n) on the server");
}

// Saves one employee's result; starts the QA Reviewer once everyone else is finished.
async function record(run, baseUrl, employee, output, error) {
  const emp = run.employees[employee];
  if (!emp) return false;
  if (error || !String(output || "").trim()) {
    emp.status = "error";
    emp.output = `Could not finish: ${error || "empty answer"}`;
  } else {
    emp.status = "done";
    emp.output = String(output);
  }
  emp.doneAt = new Date().toISOString();

  const allWorkers = EMPLOYEES.every((e) => ["done", "error"].includes(run.employees[e.id].status));
  if (allWorkers && run.employees.qa.status === "waiting") {
    run.employees.qa.status = "working";
    const teamWork = EMPLOYEES.map((e) => `--- ${e.name} ---\n${run.employees[e.id].output.slice(0, 1400)}`).join("\n\n");
    try {
      await dispatch(run, baseUrl, [QA], (e) => buildPrompt(e, run.product, `TEAM WORK TO REVIEW:\n${teamWork}`));
    } catch (err) {
      run.employees.qa.status = "error";
      run.employees.qa.output = `Could not start QA: ${err.message}`;
    }
  }
  if (ALL.every((e) => ["done", "error"].includes(run.employees[e.id].status))) {
    run.finishedAt = run.finishedAt || new Date().toISOString();
  }
  return true;
}

// Old runs are dropped so memory stays small on the free plan.
function prune() {
  const cutoff = Date.now() - 3 * 3600_000;
  for (const [id, r] of runs) if (Date.parse(r.startedAt) < cutoff) runs.delete(id);
}

app.get("/health", (_req, res) =>
  res.json({ ok: true, engine: ENGINE, image: IMAGE_ENGINE, github: Boolean(GITHUB_TOKEN), publishProtected: Boolean(PUBLISH_KEY) })
);

app.get("/api/employees", (_req, res) =>
  res.json({ data: ALL.map(({ id, name, role }) => ({ id, name, role })) })
);

// 1. CEO gives the goal
app.post("/api/launch", async (req, res) => {
  const product = {
    name: clean(req.body.name),
    description: clean(req.body.description),
    customer: clean(req.body.customer)
  };
  if (!product.name || !product.description || !product.customer) {
    return res.status(400).json({ error: "bad_input", message: "name, description and customer are required" });
  }
  prune();
  const active = [...runs.values()].filter((r) => !r.finishedAt).length;
  if (active >= 4) return res.status(503).json({ error: "busy", message: "Several launches are running right now. Please try again in a minute." });
  if (!allow(req, "launch", LIMITS.launch)) return tooMany(res, "launches");
  const id = crypto.randomBytes(5).toString("hex");
  const run = {
    id,
    secret: crypto.randomBytes(16).toString("hex"),
    product,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    employees: Object.fromEntries(
      ALL.map((e) => [e.id, { id: e.id, name: e.name, role: e.role, status: e.id === "qa" ? "waiting" : "working", output: "", review: "pending", note: "", doneAt: null }])
    )
  };
  runs.set(id, run);
  try {
    await dispatch(run, publicUrl(req), EMPLOYEES, (e) => buildPrompt(e, product));
  } catch (err) {
    for (const e of EMPLOYEES) run.employees[e.id].status = "error";
    run.employees.qa.status = "error";
    run.finishedAt = new Date().toISOString();
    return res.status(502).json({ error: "engine_unreachable", message: err.message, data: view(run) });
  }
  res.status(201).json({ data: view(run) });
});

// 2. n8n posts each employee's result here (the built-in engine calls record() directly)
app.post("/api/callback/:id", async (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) return res.status(404).json({ error: "not_found" });
  const given = Buffer.from(String(req.get("x-secret") || ""));
  const want = Buffer.from(run.secret);
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return res.status(401).json({ error: "bad_secret" });
  const { employee, output, error } = req.body || {};
  if (!run.employees[employee]) return res.status(400).json({ error: "unknown_employee" });
  res.json({ ok: true });
  await record(run, publicUrl(req), employee, output, error);
});

app.get("/api/runs/:id", (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) return res.status(404).json({ error: "not_found", message: "Run not found (the server may have restarted)" });
  res.json({ data: view(run) });
});

// 3. CEO reviews an employee: approve or reject with feedback
app.post("/api/runs/:id/review", async (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) return res.status(404).json({ error: "not_found" });
  const { employee, action } = req.body || {};
  const note = clean(req.body?.note);
  const emp = run.employees[employee];
  const def = ALL.find((e) => e.id === employee);
  if (!emp || !def || !["approve", "reject"].includes(action)) return res.status(400).json({ error: "bad_input" });

  if (action === "approve") {
    emp.review = "approved";
    return res.json({ data: view(run) });
  }
  if (!note) return res.status(400).json({ error: "note_required", message: "Tell the employee what to fix" });
  if (emp.status === "working") return res.status(409).json({ error: "busy", message: "This employee is still working" });
  if (!allow(req, "revise", LIMITS.revise)) return tooMany(res, "revisions");
  emp.review = "rejected";
  emp.note = note;
  const previous = emp.output.slice(0, 2500);
  emp.status = "working";
  run.finishedAt = null;
  if (employee === "content") delete run.image; // the old picture belongs to the old Image line
  try {
    await dispatch(run, publicUrl(req), [def], (e) =>
      buildPrompt(e, run.product, `YOUR EARLIER ANSWER:\n${previous}\n\nTHE CEO REJECTED IT. FEEDBACK: ${note}\nRewrite your full answer fixing this feedback. Same format and word limit.`)
    );
  } catch (err) {
    emp.status = "error";
    emp.output = `Could not send the revision: ${err.message}`;
    return res.status(502).json({ error: "engine_unreachable", message: err.message, data: view(run) });
  }
  res.json({ data: view(run) });
});

// 3b. Image step: send the Content Creator's Image line to n8n (Cloudflare FLUX.1 schnell)
app.post("/api/runs/:id/image", async (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) return res.status(404).json({ error: "not_found" });
  if (run.employees.content.status !== "done") return res.status(400).json({ error: "not_ready", message: "Content Creator is not done yet" });
  if (IMAGE_ENGINE === "none") {
    return res.status(400).json({ error: "image_not_configured", message: "Image generation is not set up on this server (CF_ACCOUNT_ID with CF_API_TOKEN or N8N_IMAGE_WEBHOOK_URL)" });
  }
  const prompt = (run.employees.content.output.match(/^\s*Image:\s*(.+)$/im)?.[1] || "").trim().slice(0, 600);
  if (!prompt) return res.status(400).json({ error: "no_image_line", message: "The Content Creator output has no Image: line" });
  if (run.image?.status === "working") return res.status(409).json({ error: "busy", message: "An image is already being generated" });
  if (!allow(req, "image", LIMITS.image)) return tooMany(res, "images");

  run.image = { status: "working", error: "", at: new Date().toISOString() };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 60000);
  try {
    let j;
    if (IMAGE_ENGINE === "n8n") {
      const r = await fetch(N8N_IMAGE_WEBHOOK_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ runId: run.id, accountId: CF_ACCOUNT_ID, prompt }),
        signal: ctrl.signal
      });
      if (!r.ok) throw new Error(`n8n answered ${r.status}`);
      j = await r.json().catch(() => ({}));
    } else {
      // Built-in: call Cloudflare Workers AI (FLUX.1 schnell) directly.
      const r = await fetch(`${CF_API_BASE}/accounts/${CF_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/flux-1-schnell`, {
        method: "POST",
        headers: { authorization: `Bearer ${CF_API_TOKEN}`, "content-type": "application/json" },
        body: JSON.stringify({ prompt, steps: 4 }),
        signal: ctrl.signal
      });
      if (!r.ok) throw new Error(`Cloudflare answered ${r.status}`);
      const body = await r.json().catch(() => ({}));
      j = { image: body?.result?.image, mime: "image/jpeg", error: body?.success === false ? "Cloudflare returned an error" : "" };
    }
    if (j.error || !j.image) throw new Error(j.error || "No image was returned");
    run.image = { status: "done", error: "", at: new Date().toISOString(), mime: j.mime || "image/jpeg", data: Buffer.from(j.image, "base64") };
  } catch (err) {
    run.image = { status: "error", error: err.name === "AbortError" ? "Image generation timed out" : err.message, at: new Date().toISOString() };
    return res.status(502).json({ error: "image_failed", message: run.image.error, data: view(run) });
  } finally {
    clearTimeout(t);
  }
  res.json({ data: view(run) });
});

app.get("/api/runs/:id/image", (req, res) => {
  const img = runs.get(req.params.id)?.image;
  if (!img || img.status !== "done") return res.status(404).send("No image yet");
  res.set("content-type", img.mime);
  res.set("cache-control", "no-store");
  res.send(img.data);
});

// landing page produced by the Web Developer (served in an iframe)
const extractHtml = (text) => {
  let t = String(text || "").trim().replace(/^```(?:html)?\s*/i, "").replace(/```\s*$/, "");
  const i = t.search(/<!doctype html|<html/i);
  return i >= 0 ? t.slice(i) : `<!DOCTYPE html><html><body><pre style="white-space:pre-wrap">${t.replace(/</g, "&lt;")}</pre></body></html>`;
};

app.get("/api/runs/:id/landing", (req, res) => {
  const run = runs.get(req.params.id);
  if (!run || !run.employees.web.output) return res.status(404).send("No landing page yet");
  res.set("content-type", "text/html; charset=utf-8");
  res.set("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data: https:; form-action 'none'");
  res.send(extractHtml(run.employees.web.output));
});

// 4. Publish: commit the launch to GitHub, Render auto-deploys it under /launches/<slug>/
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "product";

async function ghPut(file, content, message) {
  const url = `https://api.github.com/repos/${GITHUB_REPO}/contents/${file}`;
  const headers = { authorization: `Bearer ${GITHUB_TOKEN}`, accept: "application/vnd.github+json", "user-agent": "ceo-console" };
  const existing = await fetch(url, { headers });
  const sha = existing.ok ? (await existing.json()).sha : undefined;
  const r = await fetch(url, {
    method: "PUT",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ message, content: Buffer.from(content).toString("base64"), sha })
  });
  if (!r.ok) throw new Error(`GitHub said ${r.status}`);
}

app.post("/api/runs/:id/publish", async (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) return res.status(404).json({ error: "not_found" });
  if (!GITHUB_TOKEN) return res.status(400).json({ error: "no_token", message: "Publishing is not set up on this server" });
  // Publishing writes to the owner's GitHub repo, so on a public site only the owner may do it.
  const local = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress) && !req.get("x-forwarded-for");
  if (PUBLISH_KEY) {
    const given = Buffer.from(String(req.body?.key || ""));
    const want = Buffer.from(PUBLISH_KEY);
    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
      return res.status(403).json({ error: "owner_only", message: "Publishing is limited to the owner. Enter the owner key." });
    }
  } else if (!local) {
    return res.status(403).json({ error: "owner_only", message: "Publishing is turned off on the public demo." });
  }
  if (run.employees.web.status !== "done") return res.status(400).json({ error: "not_ready", message: "Web Developer is not done yet" });
  const slug = slugify(run.product.name);
  const report = ALL.map((e) => `## ${e.name}\n\n${run.employees[e.id].output}\n`).join("\n");
  try {
    await ghPut(`public/launches/${slug}/index.html`, extractHtml(run.employees.web.output), `launch(${slug}): landing page by Web Developer agent`);
    await ghPut(`public/launches/${slug}/launch-report.md`, `# ${run.product.name} launch report\n\n${report}`, `launch(${slug}): launch report from all agents`);
  } catch (err) {
    return res.status(502).json({ error: "github_failed", message: err.message });
  }
  res.json({ data: { slug, url: `${publicUrl(req)}/launches/${slug}/`, note: "Render redeploys in about 1-2 minutes. The in-memory run resets after the redeploy." } });
});

app.listen(PORT, () => console.log(`CEO Console on :${PORT}  engine=${ENGINE} image=${IMAGE_ENGINE} github=${Boolean(GITHUB_TOKEN)}`));
