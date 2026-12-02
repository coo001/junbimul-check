import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import publicNotices from "../fixtures/public-notices/manifest.json";
import syntheticNotices from "../fixtures/manifest.json";
import { analyzeWithGemini, defaultModel, GeminiError, imageMimeType, type Input } from "../src/lib/gemini";
import { noticeSchema } from "../src/lib/schema";
import { expectedValues, fields, matchedFields, measuredValues, photoSupplyWordingOnly, type Values } from "./notice-score";

const fixtures = new URL("../fixtures/", import.meta.url);
const fixturePath = (path: string) => fileURLToPath(new URL(path, fixtures));
const suites = { public: "공개 공지", photo: "A4 예제 사진", synthetic: "기존 합성 공지" } as const;
const fieldNames = { grades: "대상 학년", supplies: "준비물", deadlines: "마감일" } as const;
type Suite = keyof typeof suites;
type Sample = { id: string; title: string; suite: Suite; url?: string; input: Input; expected: Values };
type Result = Omit<Sample, "input"> & {
  elapsedMs: number;
  actual: Values | null;
  correct: (typeof fields)[number][];
  supplyWordingOnly?: boolean;
  error?: string;
};

const photos = [
  { id: "school", title: "학년별 겨울 현장학습 안내", expected: { grades: ["2", "4"], supplies: ["실내화", "운동화"], deadlines: [] } },
  { id: "care", title: "우유팩으로 만드는 겨울 동네", expected: { grades: ["1"], supplies: ["우유팩 3개"], deadlines: [] } },
  { id: "academy", title: "겨울 공개수업과 보충수업 안내", expected: { grades: [], supplies: [], deadlines: ["2026-12-11"] } },
];

async function photoInput(path: string): Promise<Input> {
  const image = await readFile(fixturePath(path));
  const mimeType = imageMimeType(image);
  if (!mimeType) throw new Error("PNG/JPG 예제 사진을 읽을 수 없습니다.");
  return { image, mimeType };
}

async function loadSamples(): Promise<Sample[]> {
  const publicSamples: Sample[] = publicNotices.map(({ id, title, url, text, expected }) => ({
    id, title, url, suite: "public", input: { text }, expected: expectedValues(expected),
  }));
  const photoSamples = await Promise.all(photos.map(async ({ id, title, expected }): Promise<Sample> => ({
    id, title, suite: "photo", input: await photoInput(`bag-demo/${id}.png`), expected: expectedValues(expected),
  })));
  const syntheticSamples = await Promise.all(syntheticNotices.map(async ({ id, name, input, text }): Promise<Sample> => ({
    id, title: name, suite: "synthetic",
    input: input === "image" ? await photoInput(`notices/${id}.png`) : { text },
    expected: measuredValues(noticeSchema.parse(JSON.parse(await readFile(fixturePath(`expected/${id}.json`), "utf8")))),
  })));
  return [...publicSamples, ...photoSamples, ...syntheticSamples];
}

function summarize(results: Result[]) {
  const timings = results.filter(({ actual }) => actual !== null).map(({ elapsedMs }) => elapsedMs).sort((a, b) => a - b);
  const midpoint = Math.floor(timings.length / 2);
  return {
    count: results.length,
    completed: timings.length,
    medianElapsedMs: timings.length ? Math.round((timings[midpoint] + timings[Math.floor((timings.length - 1) / 2)]) / 2) : null,
    maxElapsedMs: timings.at(-1) ?? null,
    fields: Object.fromEntries(fields.map((field) => {
      const positive = results.filter(({ expected }) => expected[field].length > 0);
      return [field, {
        exact: results.filter(({ correct }) => correct.includes(field)).length,
        count: results.length,
        positiveExact: positive.filter(({ correct }) => correct.includes(field)).length,
        positiveCount: positive.length,
      }] as const;
    })),
  };
}

type Summary = ReturnType<typeof summarize>;

async function main() {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    console.error("GEMINI_API_KEY 환경변수를 설정한 뒤 실행하세요.");
    process.exitCode = 1;
    return;
  }
  const model = process.env.GEMINI_MODEL?.trim() || defaultModel;
  const paceMs = Number(process.env.GEMINI_EVAL_DELAY_MS ?? 6000);
  if (!Number.isFinite(paceMs) || paceMs < 0) throw new Error("GEMINI_EVAL_DELAY_MS must be a nonnegative number");
  const details: Result[] = [];
  for (const { input, ...sample } of await loadSamples()) {
    let elapsedMs = 0;
    let result: Result;
    try {
      let notice;
      for (let attempt = 0; ; attempt++) {
        try {
          ({ notice } = await analyzeWithGemini(input, key, model, {
            intervalMs: paceMs, onAttemptElapsed: (ms) => { elapsedMs += ms; },
          }));
          break;
        } catch (error) {
          if (attempt < 2 && error instanceof GeminiError && error.status === 429 && error.retryAfter <= 60_000) {
            await new Promise((resolve) => setTimeout(resolve, Math.max(error.retryAfter, 20_000 * (attempt + 1))));
            continue;
          }
          throw error;
        }
      }
      const actual = measuredValues(notice);
      const correct = matchedFields(actual, sample.expected);
      const supplyWordingOnly = sample.suite === "photo" && photoSupplyWordingOnly(actual, sample.expected);
      result = { ...sample, actual, correct, elapsedMs: Math.round(elapsedMs), ...(supplyWordingOnly ? { supplyWordingOnly } : {}) };
    } catch (error) {
      const message = error instanceof GeminiError ? error.message
        : error instanceof Error && error.name === "TimeoutError" ? "분석 시간 초과" : "응답 추출 또는 형식 검증 실패";
      result = { ...sample, actual: null, correct: [], error: message, elapsedMs: Math.round(elapsedMs) };
    }
    details.push(result);
    console.log(`${sample.suite}/${sample.id} · ${result.correct.length}/3${result.error ? " · " + result.error : ""}`);
  }
  const runAt = new Date().toISOString();
  const overall = summarize(details);
  const bySuite = Object.fromEntries((Object.keys(suites) as Suite[]).map((suite) =>
    [suite, summarize(details.filter((row) => row.suite === suite))])) as Record<Suite, Summary>;
  const lines = [
    "# 제출 모델 Gemini 실측", "",
    `모델 \`${model}\` · 완료 시각 ${runAt}`,
    "",
    "공지별 대상 학년·준비물·마감일 집합의 완전 일치로 채점했다. 괄호 설명·구두점·공백은 준비물 비교에서 제외한다. 각 칸은 전체 공지 일치율과 정답에 해당 값이 있는 공지의 일치율을 함께 표시한다. 응답 실패는 전체 필드 불일치로 센다.",
    "",
    `| 묶음 | 유효 응답 | ${fields.map((field) => fieldNames[field]).join(" | ")} | 분석 중앙값 | 분석 최대값 |`,
    "|---|---:|---:|---:|---:|---:|---:|",
  ];
  const rows: [string, Summary][] = [["전체", overall], ...((Object.keys(suites) as Suite[]).map((suite) => [suites[suite], bySuite[suite]] as [string, Summary]))];
  for (const [label, summary] of rows) {
    const cells = fields.map((field) => {
      const { exact, count, positiveExact, positiveCount } = summary.fields[field];
      return `${exact}/${count} · ${positiveCount ? `${positiveExact}/${positiveCount}` : "—"}`;
    });
    const timing = [summary.medianElapsedMs, summary.maxElapsedMs].map((ms) => ms === null ? "—" : `${ms} ms`);
    lines.push(`| ${label} | ${summary.completed}/${summary.count} | ${cells.join(" | ")} | ${timing.join(" | ")} |`);
  }
  lines.push("", "분석 시간은 요청 시작부터 응답 검증까지 걸린 시간의 합이다. 요청 간격과 재시도 대기는 제외했다. 중앙값과 최대값은 유효 응답 기준이다.");
  const wording = details.filter(({ supplyWordingOnly }) => supplyWordingOnly);
  if (wording.length) {
    lines.push("", `A4 사진 준비물의 불일치 중 ${wording.length}건은 물품·수량이 일치하는 표기 차이다. 표의 완전 일치 점수와 별도로 표시한다.`);
    for (const { title, actual, expected } of wording) {
      const differing = actual?.supplies.filter((label) => !expected.supplies.includes(label)).join(", ");
      lines.push("", `- ${title} · 결과 ‘${differing}’, 기준 답 ‘${expected.supplies.filter((label) => !actual?.supplies.includes(label)).join(", ")}’`);
    }
  }
  lines.push("", "공지별 정답·분석 결과·소요 시간은 [gemini-results.json](./gemini-results.json)에 있다.", "");
  await writeFile(fixturePath("public-notices/gemini-results.json"), JSON.stringify({ model, runAt, overall, bySuite, details }, null, 2) + "\n");
  await writeFile(fixturePath("public-notices/gemini-results.md"), lines.join("\n"));
  if (overall.completed < overall.count) process.exitCode = 1;
}

main().catch(() => {
  console.error("실측 자료를 읽거나 결과 파일을 쓰지 못했습니다.");
  process.exitCode = 1;
});
