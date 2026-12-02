import { koreaToday } from "./dates";
import { normalizeNotice } from "./notice";
import { extractionPrompt } from "./prompt";
import { responseSchema } from "./schema";

export const defaultModel = "gemini-3.5-flash-lite";
export const maxImageBytes = 4_000_000;
export const maxTextLength = 15000;
export type Input = { text: string } | { image: Buffer; mimeType: "image/png" | "image/jpeg" };

export function imageMimeType(bytes: Uint8Array) {
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  return null;
}

export class GeminiError extends Error {
  constructor(readonly status: number, readonly retryAfter = 0) {
    super(`Gemini API HTTP ${status}`);
  }
}

const requestTimeout = 55_000;
let nextRequestAt = 0;

async function waitForRequestSlot(intervalMs: number, retryDelay: number, deadline: number) {
  const now = performance.now();
  const start = Math.max(now + retryDelay, nextRequestAt);
  if (start >= deadline) throw new DOMException("Gemini 요청 대기 시간 초과", "TimeoutError");
  if (intervalMs > 0) nextRequestAt = start + intervalMs;
  if (start > now) await new Promise((resolve) => setTimeout(resolve, Math.ceil(start - now)));
}

function retryAfterMs(response: Response) {
  const value = response.headers.get("retry-after");
  if (!value) return 0;
  const seconds = Number(value);
  return Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : Math.max(0, Date.parse(value) - Date.now()) || 0;
}

type AnalysisOptions = { cardDate?: string; intervalMs?: number; onAttemptElapsed?: (ms: number) => void };

export async function analyzeWithGemini(input: Input, key: string, model = defaultModel, {
  cardDate = koreaToday(), intervalMs = 6000, onAttemptElapsed,
}: AnalysisOptions = {}) {
  const parts = "text" in input
    ? [{ text: "붙여넣은 공지 원문:\n" + input.text }]
    : [{ inlineData: { mimeType: input.mimeType, data: input.image.toString("base64") } }];
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const request: RequestInit = {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: extractionPrompt }] },
      contents: [{ role: "user", parts }],
      generationConfig: { responseMimeType: "application/json", responseJsonSchema: responseSchema, maxOutputTokens: 10000 },
    }),
    cache: "no-store",
  };

  const deadline = performance.now() + requestTimeout;
  let retryDelay = 0;
  for (let attempt = 0; ; attempt++) {
    await waitForRequestSlot(intervalMs, retryDelay, deadline);
    const started = performance.now();
    try {
      const remaining = Math.floor(deadline - started);
      if (remaining <= 0) throw new DOMException("Gemini 분석 시간 초과", "TimeoutError");
      const response = await fetch(url, { ...request, signal: AbortSignal.timeout(remaining) });
      if (!response.ok) {
        const delay = retryAfterMs(response);
        void response.body?.cancel().catch(() => {});
        throw new GeminiError(response.status, delay);
      }
      const data: { candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[] } = await response.json();
      const candidate = data.candidates?.[0];
      const json = candidate?.content?.parts?.filter((part) => !part.thought).map((part) => part.text ?? "").join("");
      if (!json || candidate?.finishReason !== "STOP") throw new Error("Gemini 응답을 끝까지 받지 못했습니다.");
      return { notice: normalizeNotice(JSON.parse(json), "text" in input ? input.text : undefined, cardDate), raw: json, model };
    } catch (error) {
      if (attempt !== 0 || !(error instanceof GeminiError) || ![429, 503].includes(error.status)) throw error;
      retryDelay = Math.max(1500, error.retryAfter);
      if (Math.max(performance.now() + retryDelay, nextRequestAt) >= deadline) throw error;
    } finally {
      onAttemptElapsed?.(performance.now() - started);
    }
  }
}
