import { replayFixture } from "../../../lib/fixtures";
import { analyzeWithGemini, GeminiError, imageMimeType, maxImageBytes, maxTextLength, type Input } from "../../../lib/gemini";
import { koreaToday, validDate } from "../../../lib/dates";

export const runtime = "nodejs";
export const maxDuration = 60;

const problem = (error: string, status: number) => Response.json({ error }, { status });

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length")) > maxImageBytes + 100_000) {
    return problem("사진은 4MB 이하로 올려 주세요.", 413);
  }
  let data: FormData;
  try {
    data = await request.formData();
  } catch {
    return problem("공지 입력을 읽을 수 없습니다.", 400);
  }

  const text = data.get("text");
  const photo = data.get("image");
  const date = data.get("referenceDate");
  if (date !== null && (typeof date !== "string" || !validDate(date))) {
    return problem("카드 기준일을 확인해 주세요.", 400);
  }
  const cardDate = date ?? koreaToday();
  let input: Input;
  if (photo instanceof File && photo.size) {
    if (typeof text === "string" && text.trim()) return problem("텍스트와 사진 중 하나를 선택해 주세요.", 400);
    if (photo.size > maxImageBytes) return problem("사진은 4MB 이하로 올려 주세요.", 413);
    const image = Buffer.from(await photo.arrayBuffer());
    const mimeType = imageMimeType(image);
    if (!mimeType) return problem("PNG 또는 JPG 사진을 올려 주세요.", 415);
    input = { image, mimeType };
  } else if (typeof text === "string" && text.trim()) {
    if (text.length > maxTextLength) return problem("공지 텍스트는 15,000자 이하로 입력해 주세요.", 413);
    // Multipart form bodies canonicalize line breaks to CRLF.
    input = { text: text.replace(/\r\n?/g, "\n").trim() };
  } else {
    return problem("공지 텍스트를 붙여넣거나 사진을 올려 주세요.", 400);
  }

  const key = process.env.GEMINI_API_KEY?.trim();
  try {
    if (key) {
      const { notice, model } = await analyzeWithGemini(input, key, process.env.GEMINI_MODEL?.trim() || undefined, { cardDate });
      return Response.json({ notice, mode: "live", model });
    }
    const record = await replayFixture(input, cardDate);
    if (record) return Response.json({ ...record, mode: "replay" });
    return Response.json({ mode: "example", message: "실시간 분석 연결이 준비되면 내 공지를 읽을 수 있어요." });
  } catch (error) {
    if (error instanceof GeminiError && error.status === 429) {
      return problem("분석 요청이 몰리고 있어요. 잠시 후 다시 시도해 주세요.", 429);
    }
    if (error instanceof GeminiError && error.status === 503) {
      return problem("분석 연결이 잠시 불안정해요. 잠시 후 다시 시도해 주세요.", 503);
    }
    if (error instanceof GeminiError && [400, 401, 403, 404].includes(error.status)) {
      return problem("Gemini 연결 설정을 확인해 주세요.", 502);
    }
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return problem(timedOut ? "분석 시간이 초과됐어요. 다시 시도해 주세요." : "공지에서 결과를 읽지 못했어요. 사진을 다시 찍거나 텍스트로 시도해 주세요.", timedOut ? 504 : 502);
  }
}
