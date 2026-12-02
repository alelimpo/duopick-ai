/**
 * Client REST minimale per Gemini (generateContent, v1beta) con:
 *  - Structured Outputs (responseMimeType + responseJsonSchema)
 *  - Google Search Grounding opzionale (tools: [{ googleSearch: {} }])
 *  - livello di "thinking" ridotto per contenere i token di output fatturati
 */

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export type ThinkingLevel = "minimal" | "low" | "medium" | "high";

export interface GeminiRequest {
  model: string;
  system: string;
  prompt: string;
  schema: Record<string, unknown>;
  grounding?: boolean;
  temperature?: number;
  maxOutputTokens?: number;
  thinkingLevel?: ThinkingLevel;
  /** Se true NON invia lo schema (fallback quando grounding+schema non è supportato). */
  schemaInPromptOnly?: boolean;
  timeoutMs?: number;
}

export interface GeminiUsage {
  inputTokens: number;
  outputTokens: number; // include i token di thinking (fatturati come output)
  searchQueries: number;
}

export interface GeminiResult<T> {
  data: T;
  model: string;
  usage: GeminiUsage;
  grounded: boolean;
  sources: { title?: string; uri: string }[];
}

export class GeminiError extends Error {
  constructor(
    public status: number,
    message: string,
    public model: string,
  ) {
    super(message);
  }
  /** Errori per cui ha senso passare al modello successivo della catena. */
  get retryable(): boolean {
    return this.status === 429 || this.status === 404 || this.status >= 500 || this.status === 0;
  }
}

interface RawResponse {
  candidates?: {
    content?: { parts?: { text?: string; thought?: boolean }[] };
    finishReason?: string;
    groundingMetadata?: {
      webSearchQueries?: string[];
      groundingChunks?: { web?: { uri: string; title?: string } }[];
    };
  }[];
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
    toolUsePromptTokenCount?: number;
  };
  promptFeedback?: { blockReason?: string };
}

/** Estrae il primo oggetto JSON da un testo (usato quando lo schema non è stato inviato). */
export function extractJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error("No JSON object in model output");
  }
}

export async function generateJson<T>(apiKey: string, req: GeminiRequest): Promise<GeminiResult<T>> {
  const generationConfig: Record<string, unknown> = {
    temperature: req.temperature ?? 0.3,
    maxOutputTokens: req.maxOutputTokens ?? 2048,
  };
  if (req.thinkingLevel) generationConfig.thinkingConfig = { thinkingLevel: req.thinkingLevel };

  let systemText = req.system;
  if (req.schemaInPromptOnly) {
    systemText += `\n\nRispondi SOLO con un oggetto JSON valido conforme a questo JSON Schema, senza testo extra:\n${JSON.stringify(req.schema)}`;
  } else {
    generationConfig.responseMimeType = "application/json";
    generationConfig.responseJsonSchema = req.schema;
  }

  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: systemText }] },
    contents: [{ role: "user", parts: [{ text: req.prompt }] }],
    generationConfig,
  };
  if (req.grounding) body.tools = [{ googleSearch: {} }];

  let res: Response;
  try {
    res = await fetch(`${BASE}/${encodeURIComponent(req.model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(req.timeoutMs ?? 25_000),
    });
  } catch (e) {
    throw new GeminiError(0, `Network/timeout: ${(e as Error).message}`, req.model);
  }

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 500);
    throw new GeminiError(res.status, detail, req.model);
  }

  const raw = (await res.json()) as RawResponse;
  const cand = raw.candidates?.[0];
  if (!cand) throw new GeminiError(502, `Empty response (${raw.promptFeedback?.blockReason ?? "no candidates"})`, req.model);

  const text = (cand.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("");

  let data: T;
  try {
    data = extractJson(text) as T;
  } catch {
    throw new GeminiError(502, `Invalid JSON (finishReason=${cand.finishReason ?? "?"})`, req.model);
  }

  const u = raw.usageMetadata ?? {};
  const gm = cand.groundingMetadata;
  return {
    data,
    model: req.model,
    grounded: Boolean(req.grounding),
    usage: {
      inputTokens: (u.promptTokenCount ?? 0) + (u.toolUsePromptTokenCount ?? 0),
      outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0),
      searchQueries: gm?.webSearchQueries?.length ?? 0,
    },
    sources: (gm?.groundingChunks ?? []).flatMap((c) => (c.web?.uri ? [{ uri: c.web.uri, title: c.web.title }] : [])),
  };
}
