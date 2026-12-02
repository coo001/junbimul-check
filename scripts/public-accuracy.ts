import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import fixtures from "../fixtures/public-notices/manifest.json";
import { normalizeNotice } from "../src/lib/notice";
import { extractionPrompt } from "../src/lib/prompt";
import { responseSchema } from "../src/lib/schema";
import { expectedValues, fields, matchedFields, measuredValues } from "./notice-score";

const model = "qwen3-vl:4b-instruct";

async function analyze(text: string) {
  const response = await fetch("http://127.0.0.1:11585/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model, stream: false, temperature: 0, max_tokens: 3300,
      response_format: { type: "json_schema", json_schema: { name: "notice", schema: responseSchema } },
      messages: [{ role: "system", content: extractionPrompt }, { role: "user", content: "붙여넣은 공지 원문:\n" + text }],
    }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!response.ok) throw new Error("Ollama HTTP " + response.status + " · " + await response.text());
  const { choices } = await response.json();
  const result = choices?.[0];
  if (result?.finish_reason !== "stop") throw new Error("응답 미완료 · " + result?.finish_reason);
  return normalizeNotice(JSON.parse(result.message.content), text);
}

async function main() {
  const totals = { grades: 0, supplies: 0, deadlines: 0 };
  const positive = { grades: { exact: 0, count: 0 }, supplies: { exact: 0, count: 0 }, deadlines: { exact: 0, count: 0 } };
  const details: object[] = [];
  const evidence = { matched: 0, items: 0 };
  let completed = 0;
  for (const fixture of fixtures) {
    const expected = expectedValues(fixture.expected);
    for (const field of fields) if (expected[field].length) positive[field].count++;
    const start = performance.now();
    try {
      const result = await analyze(fixture.text);
      const actual = measuredValues(result);
      const correct = matchedFields(actual, expected);
      for (const field of correct) {
        totals[field]++;
        if (expected[field].length) positive[field].exact++;
      }
      evidence.items += result.items.length;
      evidence.matched += result.items.filter((item) => item.span).length;
      completed++;
      details.push({ id: fixture.id, expected, actual, correct, elapsedMs: Math.round(performance.now() - start) });
      console.log(fixture.id, correct.length + "/3", fixture.title);
    } catch (error) {
      details.push({ id: fixture.id, expected, error: String(error), elapsedMs: Math.round(performance.now() - start) });
      console.error(fixture.id, String(error));
    }
  }
  const summary = { model, count: fixtures.length, completed, totals, positive, evidence, details };
  const path = resolve(process.cwd(), "fixtures", "public-notices", "local-results.json");
  await writeFile(path, JSON.stringify(summary, null, 2) + "\n");
  console.log(JSON.stringify({ count: fixtures.length, completed, totals, positive, evidence }));
  if (completed < fixtures.length) process.exitCode = 1;
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
