import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import examples from "../fixtures/manifest.json";
import { referenceDate, resolveDate, resolveTime } from "../src/lib/dates";
import { fixtureInput, replayFixture } from "../src/lib/fixtures";
import { analyzeWithGemini } from "../src/lib/gemini";
import { makeCalendar } from "../src/lib/ics";
import { filterByGrade, normalizeNotice } from "../src/lib/notice";
import { noticeSchema, rawNoticeSchema, type Notice } from "../src/lib/schema";

function expected(id: string): Notice {
  return noticeSchema.parse(JSON.parse(readFileSync(join(process.cwd(), "fixtures", "expected", id + ".json"), "utf8")));
}

test("rejects invalid kinds, grades and mismatched source spans", () => {
  const good = expected("01");
  assert.equal(rawNoticeSchema.safeParse({ title: "안내", grades: ["2", "all"], sourceText: "", items: [] }).success, false);
  assert.equal(rawNoticeSchema.safeParse({ title: "안내", grades: ["7"], sourceText: "", items: [] }).success, false);
  assert.equal(noticeSchema.safeParse({ ...good, items: [{ ...good.items[0], kind: "memo" }] }).success, false);
  assert.equal(noticeSchema.safeParse({ ...good, items: [{ ...good.items[0], span: { start: 0, end: 5 } }] }).success, false);
});

test("filters each school's shared scope and excludes unknown audience", () => {
  const image = expected("01");
  const second = filterByGrade(image, "2");
  assert.deepEqual(second.filter((item) => item.kind === "supply").map((item) => item.label), ["물병", "실내화"]);
  assert.equal(second.find((item) => item.kind === "meeting")?.schedule?.time, "08:45");
  assert.ok(second.some((item) => item.kind === "condition"));
  assert.deepEqual(filterByGrade(image, "5"), []);
  assert.equal(filterByGrade(expected("07"), "6").length, 2);
  assert.deepEqual(filterByGrade({ ...image, items: [{ ...image.items[0], grades: [] }] }, "2"), []);
});

test("derives calendar dates from explicit source anchors only", () => {
  assert.equal(referenceDate("작성일 2026년 12월 2일"), "2026-12-02");
  assert.equal(referenceDate("작성일 2026-12-02\n공지일 2026-12-03"), null);
  assert.equal(resolveDate("다음 주 금요일", "2026-12-02"), "2026-12-11");
  assert.equal(resolveDate("모레", "2026-12-31"), "2027-01-02");
  assert.equal(resolveDate("다음 주 금요일", null), null);
  assert.equal(resolveDate("12월 9일", null), null);
  assert.equal(resolveDate("1월 9일", "2026-12-02"), null);
  assert.equal(resolveDate("12월 9일 또는 10일", "2026-12-02"), null);
  assert.equal(resolveDate("2026-02-29", null), null);
  assert.equal(resolveDate("2028-02-29", null), "2028-02-29");
  assert.equal(resolveDate("12월 10일", null, "2026년 12월 10일"), "2026-12-10");
  assert.equal(resolveTime("오후 12시"), "12:00");
  assert.equal(resolveTime("오전 12시"), "00:00");
  assert.equal(resolveTime("오전 8시 45분"), "08:45");
  assert.equal(resolveTime("8시"), null);
  assert.equal(resolveTime("24:00"), null);
});

test("unanchored, unquoted and missing schedule values need review", () => {
  const normalizeExpected = (id: string) => {
    const { items, referenceDate: _date, ...notice } = expected(id);
    return normalizeNotice({ ...notice, items: items.map(({ span: _span, schedule: _schedule, ...item }) => item) }, notice.sourceText);
  };
  assert.equal(normalizeExpected("03").items[1].schedule?.status, "review");
  assert.equal(normalizeExpected("09").items[1].schedule?.date, null);
  assert.equal(normalizeExpected("10").items[1].schedule?.status, "review");
  assert.equal(normalizeExpected("01").items[4].schedule?.status, "ready");
  const notice = expected("04");
  const result = normalizeNotice({ title: notice.title, grades: notice.grades, sourceText: "", items: [{
    kind: "reply", grades: ["1"], label: "회신", evidence: "원문에 없는 회신", dateText: "2026-12-03", timeText: "",
  }] }, notice.sourceText);
  assert.deepEqual(result.items[0].schedule, { status: "review", date: null, time: null });
});

test("uses the grounded closing date and time when the model quotes only the application start", () => {
  const cases = [
    { line: "신청기간: 2026. 8. 24.(월) 13:00 ~ 8. 26.(수) 16:00", start: "2026. 8. 24.", time: "13:00", date: "2026-08-26", endTime: "16:00" },
    { line: "신청 기간\n2026년 8월 24일(월) 12:00부터 ~ 2026년 8월 26일(수) 15:00까지", start: "2026년 8월 24일", time: "12:00", date: "2026-08-26", endTime: "15:00" },
    { line: "신청기간: 2026년 8월 24일 ~\n8월 26일 오후 5시까지", start: "2026년 8월 24일", time: "", date: "2026-08-26", endTime: "17:00" },
    { line: "접수 기간 : 2026.11.2.(월) - 11.4.(수) 14:00까지 (3일간)", start: "2026.11.2.", time: "", date: "2026-11-04", endTime: "14:00" },
    { line: "신청기간: 2026년 8월 24일부터 26일까지", start: "2026년 8월 24일", time: "", date: "2026-08-26", endTime: null },
    { line: "접수 기간: 2026년 8월 24일 09:00~17:00", start: "2026년 8월 24일", time: "09:00", date: "2026-08-24", endTime: "17:00" },
    { line: "접수 기간: 2026. 12. 31. ~ 1. 2.", start: "2026. 12. 31.", time: "", date: "2027-01-02", endTime: null },
  ];
  for (const { line, start, time, date, endTime } of cases) {
    const sourceText = line + "\n교육기간: 2026년 9월 1일 ~ 2026년 9월 30일";
    const [item] = normalizeNotice({ title: "안내", grades: [], sourceText, items: [{
      kind: "reply", grades: [], label: "신청", evidence: [start, time].filter(Boolean).join(
        line.includes("(월)") && time ? "(월) " : " "
      ), dateText: start, timeText: time,
    }] }).items;
    assert.deepEqual(item.schedule, { status: "ready", date, time: endTime }, line);
    assert.equal(sourceText.slice(item.span?.start, item.span?.end), item.evidence);
    assert.ok(!item.evidence.includes("교육기간"));
  }
});

test("requires review for rolling, ambiguous and activity-only timing", () => {
  const cases = [
    ["신청기간: 2026. 10. 12.(월) 9:00~ 정원 마감 시 자동 종료", "2026. 10. 12."],
    ["신청은 2026년 8월 24일부터 선착순으로 진행합니다.", "2026년 8월 24일"],
    ["신청은 다음 주 화요일 또는 수요일까지입니다.", "다음 주 화요일"],
    ["교육기간: 2026년 8월 24일 ~ 2026년 8월 26일", "2026년 8월 24일"],
  ];
  for (const [evidence, dateText] of cases) {
    const sourceText = "게시일: 2026-08-20\n" + evidence;
    const [item] = normalizeNotice({ title: "안내", grades: [], sourceText, items: [{
      kind: "reply", grades: [], label: "신청", evidence, dateText, timeText: "",
    }] }).items;
    assert.deepEqual(item.schedule, { status: "review", date: null, time: null }, evidence);
  }
});

test("all expected fixture JSON files reproduce normalized date and evidence", () => {
  assert.equal(examples.length, 10);
  assert.equal(examples.filter((example) => example.input === "image").length, 1);
  for (const example of examples) {
    const gold = expected(example.id);
    const { referenceDate: _date, items, ...notice } = gold;
    const raw = { ...notice, items: items.map(({ span: _span, schedule: _schedule, ...item }) => item) };
    assert.equal(example.text, gold.sourceText);
    assert.deepEqual(normalizeNotice(raw, example.text), gold, example.id);
  }
});

test("replays each real local recording and refuses unrelated pasted text", async () => {
  for (const example of examples) {
    const result = await replayFixture(await fixtureInput(example));
    assert.ok(result, example.id);
    assert.match(result.model, /qwen3-vl/i);
    assert.ok(noticeSchema.safeParse(result.notice).success);
  }
  assert.equal(await replayFixture({ text: "등록된 예제가 없는 공지" }), null);
});

test("creates UTF-8 iCalendar with KST conversion, date-only deadlines and safe folding", () => {
  const longText = "한국어 내용".repeat(28);
  const ics = makeCalendar([
    { id: "first", title: "집합, 시간; 08:45", date: "2026-12-10", time: "08:45", description: longText },
    { id: "second", title: "회신\n마감", date: "2026-12-09", time: "" },
  ], new Date("2026-12-02T01:00:00Z"));
  assert.match(ics, /DTSTAMP:20261202T010000Z/);
  assert.match(ics, /DTSTART:20261209T234500Z/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261209/);
  assert.ok(ics.includes("SUMMARY:집합\\, 시간\\; 08:45"));
  assert.ok(ics.includes("SUMMARY:회신\\n마감"));
  assert.equal(ics.match(/BEGIN:VEVENT/g)?.length, 2);
  assert.ok(ics.split("\r\n").every((line) => Buffer.byteLength(line) <= 75));
  assert.ok(ics.replace(/\r\n /g, "").includes("DESCRIPTION:" + longText));
  assert.throws(() => makeCalendar([{ id: "bad", title: "날짜 오류", date: "2026-02-30", time: "" }]));
});

test("sends text and inline photo data through the same validated Gemini client", async (context) => {
  const { items, referenceDate: _date, ...notice } = expected("02");
  const raw = { ...notice, items: items.map(({ span: _span, schedule: _schedule, ...item }) => item) };
  const fetchMock = context.mock.method(globalThis, "fetch", async () => Response.json({
    candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(raw) }] } }],
  }));
  const picture = await fixtureInput(examples[0]);
  const textResult = await analyzeWithGemini({ text: notice.sourceText }, "local-test-key", "example-model");
  const imageResult = await analyzeWithGemini(picture, "local-test-key", "example-model");
  assert.equal(textResult.notice.items.length, 3);
  assert.equal(imageResult.notice.sourceText, notice.sourceText);
  const calls = fetchMock.mock.calls as unknown as { arguments: [string, RequestInit] }[];
  const [url, photoRequest] = calls[1].arguments;
  assert.match(url, /models\/example-model:generateContent$/);
  const body = JSON.parse(String(photoRequest.body));
  assert.equal(body.contents[0].parts[0].inlineData.mimeType, "image/png");
  assert.equal(body.generationConfig.responseMimeType, "application/json");
  assert.ok(body.generationConfig.responseJsonSchema.properties.items);
  assert.equal(JSON.parse(String(calls[0].arguments[1].body)).contents[0].parts[0].text.endsWith(notice.sourceText), true);
});

test("matches a multiline fixture after multipart line break conversion", async (context) => {
  const { POST } = await import("../src/app/api/analyze/route");
  const fetchMock = context.mock.method(globalThis, "fetch", () => { throw new Error("Unexpected outbound request"); });
  const prior = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const form = new FormData();
    form.set("text", examples[2].text);
    const result = await POST(new Request("http://localhost/api/analyze", { method: "POST", body: form }));
    assert.equal(result.status, 200);
    const data = await result.json();
    assert.equal(data.mode, "replay");
    assert.equal(data.notice.sourceText, examples[2].text);
    const other = new FormData();
    other.set("text", "예제와 다른 공지");
    const fallback = await POST(new Request("http://localhost/api/analyze", { method: "POST", body: other }));
    assert.equal(fallback.status, 200);
    assert.equal((await fallback.json()).mode, "example");
    assert.equal(fetchMock.mock.callCount(), 0);
  } finally {
    if (prior !== undefined) process.env.GEMINI_API_KEY = prior;
  }
});
