// One shape of model call: a tool call whose arguments are the structured
// answer. Goes through OpenRouter, so the model is a config value. The tool is
// offered with tool_choice "auto" rather than forced, because the current
// Claude models refuse a forced choice ("tool_choice: type tool and any are not
// supported for this model"); it is the only tool and the prompt says to use
// it, and a reply that comes back as bare JSON text is accepted too.

const BASE_URL = "https://openrouter.ai/api/v1/chat/completions";
const RETRYABLE = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

export function hasModel() {
  return Boolean(process.env.OPENROUTER_API_KEY);
}

async function once({ model, system, user, tool, maxTokens, timeoutMs }) {
  const res = await fetch(BASE_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://github.com/viraatdas/viraat-gazette",
      "X-Title": "The Viraat Gazette",
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: `${system}\n\nAnswer only by calling the ${tool.name} tool, once.` },
        { role: "user", content: user },
      ],
      tools: [
        {
          type: "function",
          function: { name: tool.name, description: tool.description, parameters: tool.parameters },
        },
      ],
      tool_choice: "auto",
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`${model}: HTTP ${res.status} ${text.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  const body = JSON.parse(text);
  const message = body.choices?.[0]?.message ?? {};
  const call = (message.tool_calls ?? []).find((c) => c.function?.name === tool.name);
  let value;
  if (call) {
    const args = call.function.arguments;
    value = typeof args === "string" ? JSON.parse(args) : args;
  } else {
    const json = String(message.content ?? "").match(/\{[\s\S]*\}/);
    if (!json) throw new Error(`${model}: answered without calling ${tool.name}`);
    value = JSON.parse(json[0]);
  }
  return {
    value,
    model: body.model ?? model,
    usage: body.usage ?? null,
  };
}

export async function callTool({
  models,
  system,
  user,
  tool,
  maxTokens = 4000,
  timeoutMs = 180_000,
}) {
  let last;
  for (const model of models) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        return await once({ model, system, user, tool, maxTokens, timeoutMs });
      } catch (err) {
        last = err;
        console.warn(`  ${tool.name} via ${model} (attempt ${attempt}): ${err.message}`);
        // A bad key or a malformed request fails the same way every time.
        if (err.status && !RETRYABLE.has(err.status) && err.status !== 404 && err.status !== 402) {
          throw err;
        }
        if (err.status === 404 || err.status === 402) break;
      }
    }
  }
  throw last ?? new Error("no models configured");
}
