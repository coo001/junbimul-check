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
  constructor(readonly status: number) {
    super(`Gemini API HTTP ${status}`);
  }
}

export async function analyzeWithGemini(input: Input, key: string, model = defaultModel) {
  const parts = "text" in input
    ? [{ text: "붙여넣은 공지 원문:\n" + input.text }]
    : [{ inlineData: { mimeType: input.mimeType, data: input.image.toString("base64") } }];
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: extractionPrompt }] },
      contents: [{ role: "user", parts }],
      generationConfig: { responseMimeType: "application/json", responseJsonSchema: responseSchema, maxOutputTokens: 10000 },
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(55_000),
  });
  if (!response.ok) throw new GeminiError(response.status);
  const data: { candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[] } = await response.json();
  const candidate = data.candidates?.[0];
  const json = candidate?.content?.parts?.filter((part) => !part.thought).map((part) => part.text ?? "").join("");
  if (!json || candidate?.finishReason !== "STOP") throw new Error("Gemini 응답을 끝까지 받지 못했습니다.");
  return { notice: normalizeNotice(JSON.parse(json), "text" in input ? input.text : undefined), raw: json, model };
}
