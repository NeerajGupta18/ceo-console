import express from "express";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EMPLOYEES, QA, ALL, buildPrompt } from "./employees.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Local secrets (git-ignored). On Render there is no file; real env vars are used.
try { process.loadEnvFile(path.join(__dirname, ".env.local")); } catch {}
const app = express();
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

const PORT = process.env.PORT || 3000;
const N8N_WEBHOOK_URL = process.env.N8N_WEBHOOK_URL || "";
const N8N_IMAGE_WEBHOOK_URL = process.env.N8N_IMAGE_WEBHOOK_URL || "";
const CF_ACCOUNT_ID = process.env.CF_ACCOUNT_ID || "";
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || "";
const GITHUB_REPO = process.env.GITHUB_REPO || "NeerajGupta18/ceo-console";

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

app.get("/health", (_req, res) =>
  res.json({ ok: true, n8n: Boolean(N8N_WEBHOOK_URL), image: Boolean(N8N_IMAGE_WEBHOOK_URL && CF_ACCOUNT_ID), github: Boolean(GITHUB_TOKEN) })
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
    await sendToN8n(run, publicUrl(req), EMPLOYEES, (e) => buildPrompt(e, product));
  } catch (err) {
    for (const e of EMPLOYEES) run.employees[e.id].status = "error";
    run.employees.qa.status = "error";
    return res.status(502).json({ error: "n8n_unreachable", message: err.message, data: view(run) });
  }
  res.status(201).json({ data: view(run) });
});

// 2. n8n posts each employee's result here
app.post("/api/callback/:id", async (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) return res.status(404).json({ error: "not_found" });
  if (req.get("x-secret") !== run.secret) return res.status(401).json({ error: "bad_secret" });
  const { employee, output, error } = req.body || {};
  const emp = run.employees[employee];
  if (!emp) return res.status(400).json({ error: "unknown_employee" });
  if (error || !String(output || "").trim()) {
    emp.status = "error";
    emp.output = `Could not finish: ${error || "empty answer"}`;
  } else {
    emp.status = "done";
    emp.output = String(output);
  }
  emp.doneAt = new Date().toISOString();
  res.json({ ok: true });

  // when all employees are finished (done or error), the QA Reviewer starts
  const allWorkers = EMPLOYEES.every((e) => ["done", "error"].includes(run.employees[e.id].status));
  if (allWorkers && run.employees.qa.status === "waiting") {
    run.employees.qa.status = "working";
    const teamWork = EMPLOYEES.map((e) => `--- ${e.name} ---\n${run.employees[e.id].output.slice(0, 1400)}`).join("\n\n");
    try {
      await sendToN8n(run, publicUrl(req), [QA], (e) => buildPrompt(e, run.product, `TEAM WORK TO REVIEW:\n${teamWork}`));
    } catch (err) {
      run.employees.qa.status = "error";
      run.employees.qa.output = `Could not start QA: ${err.message}`;
    }
  }
  if (ALL.every((e) => ["done", "error"].includes(run.employees[e.id].status))) {
    run.finishedAt = run.finishedAt || new Date().toISOString();
  }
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
  emp.review = "rejected";
  emp.note = note;
  const previous = emp.output.slice(0, 2500);
  emp.status = "working";
  run.finishedAt = null;
  if (employee === "content") delete run.image; // the old picture belongs to the old Image line
  try {
    await sendToN8n(run, publicUrl(req), [def], (e) =>
      buildPrompt(e, run.product, `YOUR EARLIER ANSWER:\n${previous}\n\nTHE CEO REJECTED IT. FEEDBACK: ${note}\nRewrite your full answer fixing this feedback. Same format and word limit.`)
    );
  } catch (err) {
    emp.status = "error";
    emp.output = `Could not send the revision: ${err.message}`;
    return res.status(502).json({ error: "n8n_unreachable", message: err.message, data: view(run) });
  }
  res.json({ data: view(run) });
});

// 3b. Image step: send the Content Creator's Image line to n8n (Cloudflare FLUX.1 schnell)
app.post("/api/runs/:id/image", async (req, res) => {
  const run = runs.get(req.params.id);
  if (!run) return res.status(404).json({ error: "not_found" });
  if (run.employees.content.status !== "done") return res.status(400).json({ error: "not_ready", message: "Content Creator is not done yet" });
  if (!N8N_IMAGE_WEBHOOK_URL || !CF_ACCOUNT_ID) {
    return res.status(400).json({ error: "image_not_configured", message: "N8N_IMAGE_WEBHOOK_URL and CF_ACCOUNT_ID must be set on the server" });
  }
  const prompt = (run.employees.content.output.match(/^\s*Image:\s*(.+)$/im)?.[1] || "").trim().slice(0, 600);
  if (!prompt) return res.status(400).json({ error: "no_image_line", message: "The Content Creator output has no Image: line" });
  if (run.image?.status === "working") return res.status(409).json({ error: "busy", message: "An image is already being generated" });

  run.image = { status: "working", error: "", at: new Date().toISOString() };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 60000);
  try {
    const r = await fetch(N8N_IMAGE_WEBHOOK_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ runId: run.id, accountId: CF_ACCOUNT_ID, prompt }),
      signal: ctrl.signal
    });
    if (!r.ok) throw new Error(`n8n answered ${r.status}`);
    const j = await r.json().catch(() => ({}));
    if (j.error || !j.image) throw new Error(j.error || "n8n returned no image");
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
  if (!GITHUB_TOKEN) return res.status(400).json({ error: "no_token", message: "GITHUB_TOKEN is not set on the server" });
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

app.listen(PORT, () => console.log(`CEO Console on :${PORT}  n8n=${Boolean(N8N_WEBHOOK_URL)} github=${Boolean(GITHUB_TOKEN)}`));
