# CEO Console

**One goal in. A launched product out.**

A web console where the CEO types a product idea and a team of AI employees (a research agent, product manager, brand designer, web developer, marketer, sales agent, support agent, and a QA reviewer) does the launch work in parallel. The CEO reviews each result, approves or rejects with feedback, and can publish the landing page to GitHub, where Render deploys it.

## How it fits together

```
CEO Console (Express on Render)
   | POST launch
   v
n8n workflow (Chief of Staff): fans out one job per employee, 2 at a time
   | each job
   v
Langflow flow (employee brain: Groq model)   [or Groq directly: Plan B]
   | answer
   v
n8n posts it back  ->  CEO Console card turns green
   (when all 8 are done, the QA Reviewer runs on all of their work)
Generate image -> n8n image workflow -> Cloudflare FLUX.1 schnell -> Post preview (copy caption, download PNG)
Publish -> GitHub commit -> Render auto-deploys /launches/<slug>/
```

- `server.js`: the API and in-memory run store
- `employees.js`: all employee prompts (single source of truth)
- `public/index.html`: the console UI
- `n8n/`: importable workflows (Langflow version, Groq-direct Plan B, and the image workflow)
- `docs/`: setup steps and the video plan

## Environment variables (Render)

| Name | Needed for |
|---|---|
| `N8N_WEBHOOK_URL` | the production webhook URL of the n8n workflow |
| `N8N_IMAGE_WEBHOOK_URL` | production URL of the image workflow (Content Creator picture via Cloudflare FLUX.1 schnell) |
| `CF_ACCOUNT_ID` | Cloudflare account id for the image step (local: `.env.local`, git-ignored) |
| `GITHUB_TOKEN` | optional: the Publish button (fine-grained token, Contents: read and write, only this repo) |

No LLM key is kept in this app. Keys live in n8n and Langflow credentials.

## Run and test locally

```
npm install
npm test        # full flow against a fake n8n
N8N_WEBHOOK_URL=... npm start
```

Notes: runs are kept in memory, so a Render restart or redeploy clears them (the browser keeps its own copy of the last run). Free Render instances sleep when idle.
