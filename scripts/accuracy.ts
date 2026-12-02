import { readFile } from "node:fs/promises";
import { join } from "node:path";
import examples from "../fixtures/manifest.json";
import { fixtureInput } from "../src/lib/fixtures";
import { analyzeWithGemini, defaultModel } from "../src/lib/gemini";
import { grades, noticeSchema, type Item, type Notice } from "../src/lib/schema";

const fields = ["학년", "준비물", "회신일", "집합 시간", "조건", "원문 근거"] as const;
type Field = (typeof fields)[number];

const normalize = (value: string) => value.normalize("NFC").replace(/[\p{P}\s]/gu, "").toLowerCase();
const sorted = (values: string[]) => [...values].sort();
const audience = (values: Item["grades"]) => values.includes("all") ? [...grades] : sorted(values);

function project(notice: Notice): Record<Field, string[]> {
  const scope = (item: Item) => (item.grades.includes("all") ? audience(notice.grades) : audience(item.grades)).join(",");
  const items = (kind: Item["kind"], value: (item: Item) => string) => sorted(
    notice.items.filter((item) => item.kind === kind).map((item) => scope(item) + "|" + value(item)),
  );
  const dateTime = (item: Item) => [
    item.schedule?.date ?? (item.dateText ? normalize(item.dateText) : ""),
    item.schedule?.time ?? (item.timeText ? normalize(item.timeText) : ""),
    item.schedule?.status,
  ].join("|");
  return {
    학년: audience(notice.grades),
    준비물: items("supply", (item) => normalize(item.label)),
    회신일: items("reply", dateTime),
    "집합 시간": items("meeting", dateTime),
    조건: items("condition", (item) => normalize(item.label)),
    "원문 근거": sorted(notice.items.map((item) => [
      item.kind, scope(item), item.span ? normalize(item.evidence) : "<근거 불일치>",
    ].join("|"))),
  };
}

async function main() {
  try {
    process.loadEnvFile(join(process.cwd(), ".env.local"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new Error("GEMINI_API_KEY를 환경변수 또는 앱의 .env.local에 설정해 주세요.");
  const model = process.env.GEMINI_MODEL?.trim() || defaultModel;
  const totals = Object.fromEntries(fields.map((field) => [field, 0])) as Record<Field, number>;
  let completed = 0;

  console.log(`Gemini 모델 ${model} · 합성 공지 ${examples.length}건`);
  for (const fixture of examples) {
    const expected = noticeSchema.parse(JSON.parse(await readFile(join(process.cwd(), "fixtures", "expected", fixture.id + ".json"), "utf8")));
    try {
      const input = await fixtureInput(fixture);
      const { notice } = await analyzeWithGemini(input, key, model);
      const expectedFields = project(expected);
      const actualFields = project(notice);
      const mismatches = fields.filter((field) => {
        if (JSON.stringify(expectedFields[field]) !== JSON.stringify(actualFields[field])) return true;
        totals[field]++;
        return false;
      });
      console.log(`${fixture.id} ${fixture.name} · ${fields.length - mismatches.length}/${fields.length}`);
      for (const field of mismatches) {
        console.log(" ", field, JSON.stringify({ expected: expectedFields[field], actual: actualFields[field] }));
      }
      completed++;
    } catch (error) {
      const message = error instanceof Error ? error.message : "알 수 없는 오류";
      console.log(`${fixture.id} ${fixture.name} · 0/${fields.length} · ${message}`);
    }
  }
  for (const field of fields) {
    console.log(`${field} ${totals[field]}/${examples.length} (${(totals[field] / examples.length * 100).toFixed(1)}%)`);
  }
  const count = Object.values(totals).reduce((sum, value) => sum + value, 0);
  const maximum = examples.length * fields.length;
  console.log(`전체 ${count}/${maximum} (${(count / maximum * 100).toFixed(1)}%) · 응답 수신 ${completed}/${examples.length}`);
  if (completed < examples.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
