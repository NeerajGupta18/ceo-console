# Step 1: Render environment variables

1. Render dashboard, open the `ceo-console` service, then **Environment**.
2. Add `N8N_WEBHOOK_URL` later, after step 3 (n8n gives you the URL). Save, and Render redeploys.
3. Optional, for the Publish button: GitHub, **Settings, Developer settings, Personal access tokens, Fine-grained tokens, Generate**.
   - Repository access: **Only select repositories**, then `ceo-console`.
   - Permissions: **Contents: Read and write**.
   - Copy the token into Render as `GITHUB_TOKEN`. Never paste it in chat or on screen.
4. Check `https://<your-service>.onrender.com/health`. It shows `{"ok":true,"n8n":...,"github":...}`.
