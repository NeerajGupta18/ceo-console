# Step 3: n8n (the Chief of Staff)

n8n cloud is easiest, because Render must reach your webhook.

1. In n8n: **Workflows, Import from file**, and pick `n8n/ceo-console-langflow.json`.
   Plan B (no Langflow): import `n8n/ceo-console-groq-direct.json` instead.
2. Create the credential for the model node (do not type keys into the node body):
   - Open the **Langflow employee** node, then **Credential**, then **Create new, Header Auth**.
     Name: `x-api-key`. Value: your Langflow API key.
   - Plan B: the **Groq employee** node, then **Header Auth**. Name: `Authorization`. Value: `Bearer <your Groq key>`.
3. Langflow version: in the **Langflow employee** node, replace `PASTE_LANGFLOW_RUN_URL_HERE` with your flow's run URL.
4. Open the **CEO Console webhook** node and copy the **Production URL** (it ends with `/webhook/ceo-console-launch`).
5. Switch the workflow to **Active** (top right). A production URL only works while the workflow is active.
6. Put the Production URL into Render as `N8N_WEBHOOK_URL` and save. Render redeploys.

## Image workflow (Post preview picture)
1. Import `n8n/ceo-console-image.json`.
2. Open the **Cloudflare FLUX.1 schnell** node and select the Header Auth credential **CloudFare Workers AI** (Name `Authorization`, Value `Bearer <your Cloudflare API token>`; the token needs Workers AI permission).
3. Activate it, copy the Production URL into `N8N_IMAGE_WEBHOOK_URL` (see `1_RENDER_ENV.md`). The Cloudflare account id is not in the workflow: the server sends it from `CF_ACCOUNT_ID`.

## Test before recording
1. Open the console, type a product, press **Launch product**.
2. In n8n, open **Executions**. You should see a run. Cards in the console turn green one by one.
3. If a card is red: open that execution in n8n, look at the model node's output (wrong URL, wrong credential, or a rate limit).

## Rate limits (Groq free tier)
The model node sends 2 employees at a time, 3 seconds apart, and retries 3 times. If you still hit a limit, lower `batchSize` to 1 in the node's Options, Batching.

I could not run n8n or Langflow in my build environment, so these workflow files were checked for valid JSON only. If the import complains about a node, tell me the exact message and I will fix it.
