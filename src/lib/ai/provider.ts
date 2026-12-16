import "server-only";
// One small interface, two providers. Nothing else in the app knows which one is in use.
export type AiFile = { mime: string; base64: string; name?: string };
export type AiRequest = { system: string; prompt: string; files?: AiFile[]; json?: boolean; maxTokens?: number };
export type AiReply = {
  text: string;
  provider: string;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
};
export interface AiProvider {
  name: "gemini" | "openai";
  generate(r: AiRequest): Promise<AiReply>;
}
export class AiError extends Error {
  constructor(
    message: string,
    public retryable = false,
  ) {
    super(message);
  }
}

async function post(url: string, headers: Record<string, string>, body: unknown) {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(50_000),
        cache: "no-store",
      });
    } catch (e) {
      throw new AiError(`The AI service did not respond (${(e as Error).name}).`, true);
    }
    if (res.ok) return res.json();
    const retryable = res.status === 429 || res.status >= 500;
    if (retryable && attempt === 0) {
      await new Promise((r) => setTimeout(r, 1200));
      continue;
    }
    throw new AiError(`AI service returned ${res.status}: ${(await res.text()).slice(0, 300)}`, retryable);
  }
}

// Model names change often, so both come from the environment. See docs/SETUP.md.
export const gemini = (
  key: string,
  model = process.env.GEMINI_MODEL || "gemini-3.8-flash",
  base = process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com",
): AiProvider => ({
  name: "gemini",
  async generate(r) {
    const d = await post(
      `${base}/v1beta/models/${model}:generateContent`,
      { "x-goog-api-key": key },
      {
        systemInstruction: { parts: [{ text: r.system }] },
        contents: [
          {
            role: "user",
            parts: [
              ...(r.files ?? []).map((f) => ({ inlineData: { mimeType: f.mime, data: f.base64 } })),
              { text: r.prompt },
            ],
          },
        ],
        generationConfig: {
          maxOutputTokens: r.maxTokens ?? 8192,
          ...(r.json ? { responseMimeType: "application/json" } : {}),
        },
      },
    );
    const c = d.candidates?.[0];
    const text = (c?.content?.parts ?? [])
      .filter((p: { thought?: boolean }) => !p.thought)
      .map((p: { text?: string }) => p.text ?? "")
      .join("");
    if (!text)
      throw new AiError(
        `The AI service returned no text (${c?.finishReason ?? d.promptFeedback?.blockReason ?? "empty"}).`,
      );
    return {
      text,
      provider: "gemini",
      model,
      inputTokens: d.usageMetadata?.promptTokenCount ?? null,
      outputTokens: d.usageMetadata?.candidatesTokenCount ?? null,
    };
  },
});
export const openai = (
  key: string,
  model = process.env.OPENAI_MODEL || "gpt-6-luna",
  base = process.env.OPENAI_BASE_URL || "https://api.openai.com",
): AiProvider => ({
  name: "openai",
  async generate(r) {
    const d = await post(
      `${base}/v1/responses`,
      { authorization: `Bearer ${key}` },
      {
        model,
        instructions: r.system,
        max_output_tokens: r.maxTokens ?? 8192,
        store: false,
        input: [
          {
            role: "user",
            content: [
              ...(r.files ?? []).map((f) =>
                f.mime === "application/pdf"
                  ? {
                      type: "input_file",
                      filename: f.name ?? "document.pdf",
                      file_data: `data:${f.mime};base64,${f.base64}`,
                    }
                  : { type: "input_image", image_url: `data:${f.mime};base64,${f.base64}`, detail: "high" },
              ),
              { type: "input_text", text: r.prompt },
            ],
          },
        ],
        ...(r.json ? { text: { format: { type: "json_object" } } } : {}),
      },
    );
    const text = (d.output ?? [])
      .flatMap((o: { content?: { type: string; text?: string }[] }) => o.content ?? [])
      .filter((c: { type: string }) => c.type === "output_text")
      .map((c: { text?: string }) => c.text ?? "")
      .join("");
    if (!text)
      throw new AiError(`The AI service returned no text (${d.incomplete_details?.reason ?? d.status ?? "empty"}).`);
    return {
      text,
      provider: "openai",
      model,
      inputTokens: d.usage?.input_tokens ?? null,
      outputTokens: d.usage?.output_tokens ?? null,
    };
  },
});

/** Providers that have a key, preferred one first. The second is the fallback when the first fails. */
export function providers(preferred = "auto"): AiProvider[] {
  const list: AiProvider[] = [];
  if (process.env.GEMINI_API_KEY) list.push(gemini(process.env.GEMINI_API_KEY));
  if (process.env.OPENAI_API_KEY) list.push(openai(process.env.OPENAI_API_KEY));
  return list.sort((a, b) => Number(b.name === preferred) - Number(a.name === preferred));
}
export async function generate(r: AiRequest, preferred?: string): Promise<AiReply> {
  const list = providers(preferred);
  let last: unknown = new AiError("No AI service is connected.");
  for (const p of list) {
    try {
      return await p.generate(r);
    } catch (e) {
      last = e;
    }
  }
  throw last;
}
/** Accepts JSON with or without a code fence around it. */
export function readJson(text: string): unknown {
  const t = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf("{"),
      b = t.lastIndexOf("}");
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(t.slice(a, b + 1));
      } catch {
        /* fall through */
      }
    }
  }
  throw new AiError("The AI service returned something that could not be read.");
}
