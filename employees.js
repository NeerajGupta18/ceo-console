// The AI employees. One source of truth: the server builds each prompt, n8n just forwards it.
// Models are spread over two Groq models so free-tier limits are shared less.
const BIG = "openai/gpt-oss-120b";
const SMALL = "openai/gpt-oss-20b";

const RULES = "Be concrete and specific to this product. Plain text only, no preamble. Do not invent statistics; if you estimate, say 'estimate'.";

export const EMPLOYEES = [
  {
    id: "researcher", name: "Market Researcher", role: "Research", model: BIG,
    task: "List 4 likely competitor types or alternatives (no invented company facts), the top 5 customer pains, and 3 market gaps this product can use. Max 220 words."
  },
  {
    id: "pm", name: "Product Manager", role: "Product", model: BIG,
    task: "Write a one-page product requirements doc: problem, target user, 5 must-have features, 3 later features, success metrics. Max 250 words."
  },
  {
    id: "brand", name: "Brand Designer", role: "Brand", model: SMALL,
    task: "Give: 3 name ideas (or confirm the given one), 5 tagline options, brand voice in 3 bullets, a colour palette with 4 hex codes. Max 150 words."
  },
  {
    id: "web", name: "Web Developer", role: "Engineering", model: BIG,
    task: "Build ONE self-contained landing page as a single HTML file with inline CSS (no external files, no JavaScript needed): hero with headline and call to action, 3 benefits, how it works in 3 steps, pricing placeholder, email signup form (non-functional), footer. Clean modern design. Output ONLY the HTML starting with <!DOCTYPE html>. No markdown fences."
  },
  {
    id: "marketer", name: "Marketer", role: "Marketing", model: SMALL,
    task: "Write 5 LinkedIn/Twitter posts and a 3-email launch sequence (subject + short body each). Max 350 words total."
  },
  {
    id: "sales", name: "Sales Agent", role: "Sales", model: SMALL,
    task: "Write one cold outreach message to the target customer (max 90 words), 3 objection answers, and a suggested pricing model with 3 tiers (label prices as suggestions). Max 250 words."
  },
  {
    id: "support", name: "Support Agent", role: "Support", model: SMALL,
    task: "Write 8 FAQs with short answers a new customer would ask, plus a friendly 3-line support reply template. Max 250 words."
  },
  {
    id: "content", name: "Content Creator", role: "Content", model: SMALL,
    task: "Write an Instagram launch post for this product as exactly four labelled lines and nothing else, one per line, in this order: 'Caption:' (a short engaging caption, 1-2 sentences), 'Hashtags:' (exactly 8 hashtags separated by spaces), 'ALT:' (one sentence of image alt text), 'Image:' (one vivid sentence prompt for an AI image model; the picture must contain no text or logos). No extra lines, no blank lines, no markdown."
  }
];

// Runs after the others finish and reviews their work.
export const QA = {
  id: "qa", name: "QA Reviewer", role: "Quality", model: BIG,
  task: "You are the quality reviewer. Review the teammates' work below. Find inconsistencies (names, prices, claims), risky or unverifiable claims, and missing pieces. Give a verdict: SHIP, FIX FIRST, or BLOCK, then a numbered list of up to 6 concrete fixes naming which employee should fix each. Max 220 words."
};

export const ALL = [...EMPLOYEES, QA];

export function buildPrompt(emp, product, extra = "") {
  return [
    `You are the ${emp.name} (${emp.role} department) at a company launching a new product. The CEO has given you this goal.`,
    ``,
    `PRODUCT NAME: ${product.name}`,
    `WHAT IT DOES: ${product.description}`,
    `TARGET CUSTOMER: ${product.customer}`,
    ``,
    `YOUR TASK: ${emp.task}`,
    ``,
    RULES,
    extra ? `\n${extra}` : ""
  ].join("\n");
}
