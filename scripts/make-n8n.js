// Generates the two importable n8n workflows. Run: node scripts/make-n8n.js
import fs from "node:fs";

const fanOut = `const b = $input.first().json.body;
return b.employees.map(e => ({ json: {
  runId: b.runId, callbackUrl: b.callbackUrl, secret: b.secret,
  employeeId: e.id, employeeName: e.name, model: e.model, prompt: e.prompt
}}));`;

const extractLangflow = `const src = $('Fan out').item.json;
const r = $json;
const o = r?.outputs?.[0]?.outputs?.[0];
let text = o?.results?.message?.data?.text
  ?? o?.results?.message?.text
  ?? o?.outputs?.message?.message?.text
  ?? o?.outputs?.message?.message
  ?? o?.messages?.[0]?.message;
let error = r?.error ? (typeof r.error === 'string' ? r.error : JSON.stringify(r.error).slice(0, 300)) : '';
if (!text && !error) error = 'Langflow returned no text';
return { json: { callbackUrl: src.callbackUrl, secret: src.secret, employee: src.employeeId, output: text || '', error } };`;

const extractGroq = `const src = $('Fan out').item.json;
const r = $json;
let text = r?.choices?.[0]?.message?.content;
let error = r?.error ? (typeof r.error === 'string' ? r.error : JSON.stringify(r.error).slice(0, 300)) : '';
if (!text && !error) error = 'Groq returned no text';
return { json: { callbackUrl: src.callbackUrl, secret: src.secret, employee: src.employeeId, output: text || '', error } };`;

function build(name, mode) {
  const llm = mode === "langflow"
    ? {
        name: "Langflow employee",
        url: "PASTE_LANGFLOW_RUN_URL_HERE",
        body: '={{ JSON.stringify({ input_value: $json.prompt, input_type: "chat", output_type: "chat" }) }}',
        auth: "httpHeaderAuth"
      }
    : {
        name: "Groq employee",
        url: "https://api.groq.com/openai/v1/chat/completions",
        body: '={{ JSON.stringify({ model: $json.model, messages: [{ role: "user", content: $json.prompt }], temperature: 0.6, reasoning_effort: "low", max_completion_tokens: 4500 }) }}',
        auth: "httpHeaderAuth"
      };
  return {
    name,
    nodes: [
      { parameters: { httpMethod: "POST", path: "ceo-console-launch", responseMode: "onReceived", options: {} },
        id: "n1", name: "CEO Console webhook", type: "n8n-nodes-base.webhook", typeVersion: 2, position: [0, 0], webhookId: "ceo-console-launch-0001" },
      { parameters: { jsCode: fanOut }, id: "n2", name: "Fan out", type: "n8n-nodes-base.code", typeVersion: 2, position: [240, 0] },
      { parameters: {
          method: "POST", url: llm.url, authentication: "genericCredentialType", genericAuthType: llm.auth,
          sendBody: true, specifyBody: "json", jsonBody: llm.body,
          options: { batching: { batch: { batchSize: 2, batchInterval: 3000 } }, timeout: 120000 }
        },
        id: "n3", name: llm.name, type: "n8n-nodes-base.httpRequest", typeVersion: 4.2, position: [480, 0],
        retryOnFail: true, maxTries: 3, waitBetweenTries: 5000, onError: "continueRegularOutput" },
      { parameters: { mode: "runOnceForEachItem", jsCode: mode === "langflow" ? extractLangflow : extractGroq }, id: "n4", name: "Extract answer", type: "n8n-nodes-base.code", typeVersion: 2, position: [720, 0] },
      { parameters: {
          method: "POST", url: "={{ $json.callbackUrl }}", sendHeaders: true,
          headerParameters: { parameters: [{ name: "x-secret", value: "={{ $json.secret }}" }] },
          sendBody: true, specifyBody: "json",
          jsonBody: '={{ JSON.stringify({ employee: $json.employee, output: $json.output, error: $json.error }) }}',
          options: {}
        },
        id: "n5", name: "Report to CEO Console", type: "n8n-nodes-base.httpRequest", typeVersion: 4.2, position: [960, 0],
        retryOnFail: true, maxTries: 3, waitBetweenTries: 3000 }
    ],
    connections: {
      "CEO Console webhook": { main: [[{ node: "Fan out", type: "main", index: 0 }]] },
      "Fan out": { main: [[{ node: llm.name, type: "main", index: 0 }]] },
      [llm.name]: { main: [[{ node: "Extract answer", type: "main", index: 0 }]] },
      "Extract answer": { main: [[{ node: "Report to CEO Console", type: "main", index: 0 }]] }
    },
    settings: { executionOrder: "v1" },
    active: false
  };
}

fs.writeFileSync("n8n/ceo-console-langflow.json", JSON.stringify(build("CEO Console - Chief of Staff (Langflow)", "langflow"), null, 2));
fs.writeFileSync("n8n/ceo-console-groq-direct.json", JSON.stringify(build("CEO Console - Chief of Staff (Groq direct)", "groq"), null, 2));

// Image workflow: Cloudflare Workers AI FLUX.1 schnell. The account id comes in the request
// (from the server's CF_ACCOUNT_ID); the API token is the n8n Header Auth credential. Nothing secret is written here.
const pickImage = `const r = $json;
const img = r?.result?.image;
if (img) return { json: { image: img, mime: "image/jpeg" } };
const msg = r?.errors?.[0]?.message || (typeof r?.error === "string" ? r.error : r?.error?.message) || "Cloudflare returned no image";
return { json: { error: String(msg).slice(0, 300) } };`;

const imageFlow = {
  name: "CEO Console - Image (Cloudflare FLUX.1 schnell)",
  nodes: [
    { parameters: { httpMethod: "POST", path: "ceo-console-image", responseMode: "responseNode", options: {} },
      id: "i1", name: "Image webhook", type: "n8n-nodes-base.webhook", typeVersion: 2, position: [0, 0], webhookId: "ceo-console-image-0001" },
    { parameters: {
        method: "POST",
        url: "=https://api.cloudflare.com/client/v4/accounts/{{ $json.body.accountId }}/ai/run/@cf/black-forest-labs/flux-1-schnell",
        authentication: "genericCredentialType", genericAuthType: "httpHeaderAuth",
        sendBody: true, specifyBody: "json",
        jsonBody: '={{ JSON.stringify({ prompt: $json.body.prompt, steps: 4 }) }}',
        options: { timeout: 60000 }
      },
      id: "i2", name: "Cloudflare FLUX.1 schnell", type: "n8n-nodes-base.httpRequest", typeVersion: 4.2, position: [240, 0],
      credentials: { httpHeaderAuth: { id: "", name: "CloudFare Workers AI" } },
      retryOnFail: true, maxTries: 2, waitBetweenTries: 3000, onError: "continueRegularOutput" },
    { parameters: { jsCode: pickImage }, id: "i3", name: "Pick image", type: "n8n-nodes-base.code", typeVersion: 2, position: [480, 0] },
    { parameters: { respondWith: "firstIncomingItem", options: {} }, id: "i4", name: "Respond to Console", type: "n8n-nodes-base.respondToWebhook", typeVersion: 1.1, position: [720, 0] }
  ],
  connections: {
    "Image webhook": { main: [[{ node: "Cloudflare FLUX.1 schnell", type: "main", index: 0 }]] },
    "Cloudflare FLUX.1 schnell": { main: [[{ node: "Pick image", type: "main", index: 0 }]] },
    "Pick image": { main: [[{ node: "Respond to Console", type: "main", index: 0 }]] }
  },
  settings: { executionOrder: "v1" },
  active: false
};
fs.writeFileSync("n8n/ceo-console-image.json", JSON.stringify(imageFlow, null, 2));
console.log("written");
