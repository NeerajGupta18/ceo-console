# Step 2: Langflow (the employee brain)

One small flow is used by all 8 employees. n8n sends each employee's full prompt as the chat input.

Important: n8n must be able to reach Langflow over the internet, so use Langflow **cloud** (or any public Langflow). A Langflow on your laptop only works if n8n also runs on your laptop, and then Render can't reach n8n. If Langflow cloud gives trouble, skip this step and use the Groq-direct workflow (Plan B in step 3).

1. Open Langflow and create a new flow named `Employee`.
2. Add three components and connect them in a line:
   **Chat Input**  ->  **Groq** (from Models)  ->  **Chat Output**.
   - In Groq: paste your Groq API key in its key field and choose a model, for example `llama-3.3-70b-versatile`.
   - Connect Chat Input's message into the Groq input, and Groq's message output into Chat Output.
3. Open the **Playground**, type `Say hello in 5 words`, and check you get an answer.
4. Click **API** (or the code button) on the flow. Note the **run URL**. It looks like `https://<host>/api/v1/run/<flow-id>`.
5. Create a Langflow **API key** (account or settings page). Keep it private. You will put it in n8n as a credential, not in the workflow.

Labels in the Langflow UI change between versions. If a name differs, look for the same idea.
