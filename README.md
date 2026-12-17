<h1 align="center">🧑‍💼 CEO Console — AI Employees</h1>

<p align="center"><em>One goal in, a launched product out: a team of AI employees does the launch work in parallel while the CEO reviews, approves and publishes.</em></p>

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-20%2B-339933?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js 20+" />
  <img src="https://img.shields.io/badge/Express-4-000000?style=for-the-badge&logo=express&logoColor=white" alt="Express 4" />
  <img src="https://img.shields.io/badge/n8n-workflows-EA4B71?style=for-the-badge&logo=n8n&logoColor=white" alt="n8n workflows" />
  <img src="https://img.shields.io/badge/Langflow-agent%20brain-7C3AED?style=for-the-badge" alt="Langflow" />
  <img src="https://img.shields.io/badge/Groq-gpt--oss%2020B%20%7C%20120B-F55036?style=for-the-badge" alt="Groq gpt-oss 20B and 120B" />
  <img src="https://img.shields.io/badge/Cloudflare-FLUX.1%20schnell-F38020?style=for-the-badge&logo=cloudflare&logoColor=white" alt="Cloudflare FLUX.1 schnell" />
</p>
<p align="center">
  <img src="https://img.shields.io/badge/Engine-n8n_|_built--in-0EA5E9?style=for-the-badge" alt="Engines: n8n or built-in" />
  <img src="https://img.shields.io/badge/Tests-both_engines_end_to_end-2ea44f?style=for-the-badge" alt="Tests: both engines end to end" />
  <img src="https://img.shields.io/badge/Deploy-Render-46E3B7?style=for-the-badge&logo=render&logoColor=black" alt="Deploy: Render" />
  <img src="https://img.shields.io/badge/STATUS-LIVE-brightgreen?style=for-the-badge" alt="Status: live" />
</p>

<p align="center">
  🌐 <a href="https://ceo-console.onrender.com">ceo-console.onrender.com</a> &nbsp;·&nbsp;
  🛍️ <a href="https://ceo-console.onrender.com/launches/agentcamp/">AgentCamp</a> &nbsp;·&nbsp;
  🛍️ <a href="https://ceo-console.onrender.com/launches/panipure/">PaniPure</a>
</p>

---

## 📌 Overview

**CEO Console** is a web console where the CEO types a product idea and a team of **eight AI employees** does the
launch work at the same time: market research, product requirements, brand, a landing page, marketing, sales, support
and a social post with a picture. When all of them are done, a **QA Reviewer** checks the whole set of work.

The CEO sees one card per employee turn green as answers come back, then **approves or rejects each result with
feedback** (a rejected employee redoes the work with that feedback). Once the landing page is right, **Publish**
commits it to this repository under `public/launches/<slug>/`, and Render deploys it.

Locally, the employees' "brains" run in Langflow (or straight on Groq as a Plan B), and n8n is the Chief of Staff that
hands out the jobs and posts the answers back. The [live site](https://ceo-console.onrender.com) uses a **built-in engine**
instead, so it doesn't need a laptop running n8n or Langflow. Anyone can try a launch there, within the demo limits below.

> The live site runs on Render's free plan, so the first visit after a quiet spell can take a minute to wake up.

---

## ⚙️ Two ways to run the AI team

| Engine | When it's used | How it works |
|---|---|---|
| **n8n + Langflow** | `N8N_WEBHOOK_URL` is set (local setup) | The server sends the employees to an n8n workflow, which runs them through a Langflow agent on Groq and posts each answer back. |
| **Built-in** | `N8N_WEBHOOK_URL` is empty and `GROQ_API_KEY` is set (the live site) | The server runs the same prompts itself: two employees at a time, retries on rate limits, QA Reviewer last. The image step calls Cloudflare Workers AI directly. |

Both engines use the same prompts (`employees.js`) and the same results flow.

**Public demo safeguards:** each visitor can start 3 launches, 10 revisions and 5 images per hour; at most 4 launches run at once; runs are cleared after 3 hours; n8n callbacks need the run's secret; and **Publish to GitHub** needs the owner key (`PUBLISH_KEY`), so visitors can't commit to the repo.

**Tests:** `npm test` runs both engines end to end with fake n8n, Groq and Cloudflare servers.

---

## ✅ What's built

| Area | What it does |
|------|--------------|
| 🧑‍💼 **CEO Console** | One screen to type a goal, watch each employee's card, read results, approve or reject with feedback, generate the post image and publish |
| 👥 **AI employees** *(`employees.js`)* | Market Researcher · Product Manager · Web Developer *(gpt-oss-120b)* · Brand Designer · Marketer · Sales Agent · Support Agent · Content Creator *(gpt-oss-20b)* |
| 🔍 **QA Reviewer** | Runs last, on everyone's work *(gpt-oss-120b)* |
| ⚙️ **Built-in engine** | Runs the same prompts on Groq from the server, two employees at a time with retries on rate limits, and calls Cloudflare directly for the image. Powers the live site |
| 🔀 **n8n Chief of Staff** | Fans out one job per employee, two at a time, calls Langflow, extracts each answer and posts it back to `/api/callback/:id` with a per-run secret |
| 🧠 **Langflow / Groq** | Employee brain on Groq's gpt-oss models, with enough token budget for reasoning models; a Groq-direct workflow is included as Plan B |
| 🖼️ **Content Creator image** | A separate n8n workflow calls Cloudflare **FLUX.1 schnell** for the post picture, shown in a Post preview with *copy caption* and *download PNG* |
| 🚀 **Publish** | Commits the approved landing page to GitHub (`public/launches/<slug>/index.html`); Render auto-deploys it. Owner-only when `PUBLISH_KEY` is set |
| 🛡️ **Demo limits** | Per-visitor hourly limits on launches, revisions and images, and at most 4 launches at once |
| 🧪 **Tests** | `npm test` runs the full launch flow against a fake n8n (`scripts/mock-n8n-test.js`) and the built-in engine against fake Groq and Cloudflare (`scripts/builtin-test.js`) |

### 🛍️ Launched with it

| Launch | What it is | Files |
|--------|------------|-------|
| **AgentCamp** | A cohort course on building real AI agents | [Live page](https://ceo-console.onrender.com/launches/agentcamp/) · [`public/launches/agentcamp/`](public/launches/agentcamp/) · landing page + launch report |
| **PaniPure** | A hydration product for busy office workers | [Live page](https://ceo-console.onrender.com/launches/panipure/) · [`public/launches/panipure/`](public/launches/panipure/) · landing page + launch report |

Each launch report collects every employee's output in one Markdown file.

---

## 🏗️ How it fits together

```
CEO Console (Express on Render)
   | POST /api/launch
   v
Built-in engine (live site): Groq directly, 2 at a time        --- or, locally ---
n8n workflow (Chief of Staff): one job per employee, 2 at a time
   | each job
   v
Langflow flow (employee brain: Groq gpt-oss model)   [or Groq directly: Plan B]
   | answer
   v
n8n posts it back  ->  the employee's card turns green
   (when all are done, the QA Reviewer runs on all of their work)

Generate image -> Cloudflare FLUX.1 schnell (directly, or via the n8n image workflow) -> Post preview
Publish        -> GitHub commit      -> Render auto-deploys /launches/<slug>/
```

### 📁 Project structure

```
ceo-console/
├── server.js          # API, in-memory run store, built-in engine, demo limits
├── employees.js       # every employee prompt and model (single source of truth)
├── public/
│   ├── index.html     # the console UI
│   └── launches/      # published landing pages and launch reports
├── n8n/               # importable workflows: Langflow, Groq-direct (Plan B), image
├── scripts/
│   ├── make-n8n.js        # builds the n8n workflow JSON
│   ├── mock-n8n-test.js   # end-to-end test against a fake n8n
│   └── builtin-test.js    # built-in engine against fake Groq and Cloudflare
└── docs/              # step-by-step setup guides and the video plan
```

### 🔌 API

| Method | Route | Purpose |
|--------|-------|---------|
| `GET` | `/health` | Which engine and image step are in use, and whether GitHub publishing is set up and owner-only |
| `GET` | `/api/employees` | The employee list |
| `POST` | `/api/launch` | Start a run from the CEO's goal |
| `POST` | `/api/callback/:id` | n8n posts an employee's answer back |
| `GET` | `/api/runs/:id` | Poll a run |
| `POST` | `/api/runs/:id/review` | Approve or reject an employee's work with feedback |
| `POST` / `GET` | `/api/runs/:id/image` | Generate / fetch the Content Creator's picture |
| `GET` | `/api/runs/:id/landing` | Preview the landing page |
| `POST` | `/api/runs/:id/publish` | Commit the landing page to GitHub |

---

## 1. Quick start

Requirements: **Node.js 20+**.

```bash
npm install
npm test                                        # both engines against fake servers
GROQ_API_KEY=<your Groq key> npm start          # built-in engine, like the live site
N8N_WEBHOOK_URL=<your n8n webhook> npm start    # or the n8n + Langflow setup
# console on http://localhost:3000
```

Local secrets can go in `.env.local` (git-ignored); on Render the real environment variables are used.

## 2. Environment variables

| Name | Needed for |
|------|------------|
| `GROQ_API_KEY` | Built-in engine (the live site). Not needed when n8n runs the employees |
| `N8N_WEBHOOK_URL` | n8n engine: production webhook URL of the launch workflow. When set, it takes priority |
| `CF_ACCOUNT_ID` | Cloudflare account id for the image step |
| `CF_API_TOKEN` | Image step on the built-in engine (Cloudflare Workers AI) |
| `N8N_IMAGE_WEBHOOK_URL` | Image step through n8n instead |
| `GITHUB_TOKEN` | Optional: the Publish button (fine-grained token, Contents read and write, this repo only) |
| `GITHUB_REPO` | Optional: repository to publish to (defaults to `NeerajGupta18/ceo-console`) |
| `PUBLISH_KEY` | Owner key for Publish; set it on any public site so visitors can't commit |
| `LAUNCHES_PER_HOUR` | Optional: launches per visitor per hour (default `3`) |

With the n8n engine, the LLM keys live in n8n and Langflow credentials. `.env.example` lists the names.

## 3. Setup guides

| Step | Guide |
|------|-------|
| 1 | [Render environment variables](docs/1_RENDER_ENV.md) |
| 2 | [Langflow setup](docs/2_LANGFLOW_SETUP.md) |
| 3 | [n8n setup](docs/3_N8N_SETUP.md) |
| 4 | [Video plan](docs/4_VIDEO_PLAN.md) |

---

## 📍 Project status

**Live** at [ceo-console.onrender.com](https://ceo-console.onrender.com) on the built-in engine.

- ✅ Console with eight AI employees plus a QA Reviewer, approve / reject with feedback
- ✅ Built-in engine, direct Cloudflare image step, demo limits and owner-only publishing
- ✅ n8n launch workflow (Langflow and Groq-direct) and image workflow
- ✅ Publish to GitHub with Render auto-deploy
- ✅ Two launches shipped: AgentCamp and PaniPure

**Notes:** runs are kept in memory, so a Render restart or redeploy clears them (the browser keeps its own copy of
the last run). Free Render instances sleep when idle.

---

<p align="center">Built with ☕ and 🧠 by <a href="https://github.com/NeerajGupta18">Neeraj Sudesh Gupta</a></p>
