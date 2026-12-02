import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import examples from "../fixtures/manifest.json";
import publicNotices from "../fixtures/public-notices/manifest.json";
import { photoSupplyWordingOnly } from "../scripts/notice-score";
import { buildBag } from "../src/lib/bag";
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
  const textResult = await analyzeWithGemini({ text: notice.sourceText }, "local-test-key", "example-model", { intervalMs: 0 });
  const imageResult = await analyzeWithGemini(picture, "local-test-key", "example-model", { intervalMs: 0 });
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

test("grounds yearless dates from the API card date or a signed notice date and places the actions", async (context) => {
  const { POST } = await import("../src/app/api/analyze/route");
  const { mock } = context;
  const supplies = "12월 4일(금) 과학실험 준비물은 앞치마와 물티슈 1개입니다.";
  const reply = "12월 3일(목)까지 동의서를 제출해 주세요.";
  const sourceText = `3학년 과학실험 안내. ${supplies} ${reply}`;
  const raw = { title: "과학실험 안내", sourceText: "", grades: ["3"], items: [
    ...["앞치마", "물티슈 1개"].map((label) => ({ kind: "supply", label, grades: ["3"], evidence: supplies, dateText: "12월 4일(금)", timeText: "" })),
    { kind: "reply", label: "동의서 제출", grades: ["3"], evidence: reply, dateText: "12월 3일(목)", timeText: "" },
  ] };
  const fetchMock = mock.method(globalThis, "fetch", async () => Response.json({
    candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(raw) }] } }],
  }));
  const before = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "local-test-key";
  try {
    const form = new FormData();
    form.set("text", sourceText);
    form.set("referenceDate", "2026-12-02");
    const response = await POST(new Request("http://localhost/api/analyze", { method: "POST", body: form }));
    assert.equal(response.status, 200);
    const { notice } = await response.json();
    const card = (normalized: Notice, day: string) => buildBag(
      [{ id: 1, category: "학교", recipient: "all", notice: normalized }], [{ grade: "3" }], day,
    ).map(({ item, group, date }) => [item.label, group, date]);
    const expectedCard = [
      ["동의서 제출", "urgent", "2026-12-03"],
      ["앞치마", "later", "2026-12-04"],
      ["물티슈 1개", "later", "2026-12-04"],
    ];
    assert.deepEqual(card(notice, "2026-12-02"), expectedCard);
    assert.deepEqual(card(notice, "2026-12-03").map((row) => row[1]), ["urgent", "bag", "bag"]);
    const signed = normalizeNotice(raw, `3학년 과학실험 안내\n${supplies}\n${reply}\n2026. 12. 2.\n○○초등학교장`, "2027-12-02");
    assert.equal(signed.referenceDate, "2026-12-02");
    assert.deepEqual(card(signed, "2026-12-02"), expectedCard);

    form.set("referenceDate", "2026-02-30");
    assert.equal((await POST(new Request("http://localhost/api/analyze", { method: "POST", body: form }))).status, 400);
    assert.equal(fetchMock.mock.callCount(), 1);
  } finally {
    if (before === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = before;
  }
});

test("uses the card date for a yearless month-day and leaves unanchored relative dates unresolved", () => {
  const evidence = ["다음 주 화요일에 물병을 가져오세요.", "12월 9일(수) 실내화를 가져오세요.", "1월 9일 색종이를 가져오세요.", "12월 9일 또는 10일에 우산을 가져오세요."];
  const sourceText = evidence.join("\n");
  const dates = ["다음 주 화요일", "12월 9일(수)", "1월 9일", "12월 9일"];
  const notice = normalizeNotice({ title: "안내", sourceText, grades: ["2"], items: evidence.map((quote, i) => ({
    kind: "supply", grades: ["2"], label: ["물병", "실내화", "색종이", "우산"][i], evidence: quote, dateText: dates[i], timeText: "",
  })) }, undefined, "2026-12-02");
  assert.deepEqual(notice.items.map(({ dueDate }) => dueDate), [null, "2026-12-09", null, null]);
  assert.equal(referenceDate("2026년 12월 2일(수)"), "2026-12-02");
});

test("marks relative deadlines and supplies for review until a notice date is present", () => {
  const supplies = "내일 실내화를 가져오세요.";
  const reply = "다음 주 금요일까지 동의서를 제출해 주세요.";
  const range = "신청기간: 2026년 12월 2일부터 다음 주 금요일까지";
  const raw = {
    title: "2학년 안내", sourceText: [supplies, reply, range].join("\n"), grades: ["2"],
    items: [
      { kind: "supply", grades: ["2"], label: "실내화", evidence: supplies, dateText: "내일", timeText: "" },
      { kind: "reply", grades: ["2"], label: "동의서 제출", evidence: reply, dateText: "다음 주 금요일", timeText: "" },
      { kind: "reply", grades: ["2"], label: "신청", evidence: range, dateText: "2026년 12월 2일", timeText: "" },
    ],
  };
  const card = (notice: Notice) => buildBag(
    [{ id: 1, category: "학교", recipient: "all", notice }], [{ grade: "2" }], "2026-12-02",
  ).map(({ item, group, date, review }) => [item.dateText, group, date, review]);
  assert.deepEqual(card(normalizeNotice(raw, undefined, "2026-12-02")), [
    ["내일", "week", null, true],
    ["다음 주 금요일", "week", null, true],
    ["다음 주 금요일", "week", null, true],
  ]);
  const unlabeled = normalizeNotice(raw, "행사 일정\n2026년 12월 2일\n" + raw.sourceText, "2026-12-02");
  assert.ok(card(unlabeled).every(([, group, date, review]) => group === "week" && date === null && review));
  assert.deepEqual(card(normalizeNotice(raw, "공지일: 2026년 12월 2일\n" + raw.sourceText, "2026-12-02")), [
    ["내일", "bag", "2026-12-03", false],
    ["다음 주 금요일", "later", "2026-12-11", false],
    ["다음 주 금요일", "later", "2026-12-11", false],
  ]);
});

test("labels the two measured A4 supply variants without masking missing items or quantities", () => {
  const values = (supplies: string[]) => ({ grades: [], supplies, deadlines: [] });
  const school = values(["실내화", "운동화"]);
  const care = values(["우유팩3개"]);
  assert.equal(photoSupplyWordingOnly(values(["실내화", "운동화착용"]), school), true);
  assert.equal(photoSupplyWordingOnly(values(["깨끗한우유팩3개"]), care), true);
  assert.equal(photoSupplyWordingOnly(values(["운동화착용"]), school), false);
  assert.equal(photoSupplyWordingOnly(values(["깨끗한우유팩2개"]), care), false);
  assert.equal(photoSupplyWordingOnly(care, care), false);
});

test("recovers all 14 home purchases from public notice 20 with grounded grade-specific items", () => {
  const sample = publicNotices.find(({ id }) => id === "20")!;
  const notice = normalizeNotice({ title: sample.title, sourceText: "", grades: ["1", "2", "3", "4", "5", "6"], items: [] }, sample.text);
  assert.deepEqual(notice.grades, sample.expected.grades);
  assert.deepEqual(notice.items.map(({ label }) => label), sample.expected.supplies);
  assert.ok(notice.items.every(({ evidence, label, span, dueDate }) => span && evidence.includes(label) && !dueDate));
  assert.deepEqual(filterByGrade(notice, "4").map(({ label }) => label), sample.expected.supplies.slice(7));
  assert.equal(filterByGrade(notice, "5").length, 0);
});

test("recovers numbered and wrapped supply lists and reconnects photo table rows to the dates", () => {
  const sourceText = "대상: 전교생\n준비물:\n1. 물병\n② 손수건, 모자\n• 색종이 및 풀\n수건\n학교에서 제공하는 준비물\n연필";
  const list = normalizeNotice({ title: "준비물", sourceText, grades: [], items: [] });
  assert.deepEqual(list.items.map(({ label }) => label), ["물병", "손수건", "모자", "색종이", "풀", "수건"]);
  assert.deepEqual(list.grades, ["all"]);
  const photo = normalizeNotice({
    title: "학년별 겨울 현장학습 안내", grades: ["2", "4"],
    sourceText: "공지일: 2026년 12월 10일\n학년 | 지참일 | 준비물과 착용 안내\n2학년 | 12월 11일 | 실내화\n4학년\n12월 11일\n운동화 착용",
    items: [{ kind: "supply", grades: ["2"], label: "실내화", dateText: "12월 11일", timeText: "", evidence: "2학년 | 12월 11일 | 실내화" }],
  });
  assert.deepEqual(photo.items.map(({ label, grades, dueDate }) => [label, grades, dueDate]), [
    ["실내화", ["2"], "2026-12-11"], ["운동화", ["4"], "2026-12-11"],
  ]);
  assert.equal(photo.items[1].evidence, "4학년\n12월 11일\n운동화 착용");
});

test("retries Gemini 503 and 429 once and reports active attempt time separately", async (context) => {
  const statuses = [503, 200, 429, 200];
  const starts: number[] = [];
  const timings: number[] = [];
  context.mock.method(globalThis, "fetch", async () => {
    starts.push(performance.now());
    const status = statuses.shift()!;
    if (status !== 200) return new Response(null, { status, headers: { "Retry-After": "1" } });
    return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [
      { text: JSON.stringify({ title: "안내", sourceText: "", grades: [], items: [] }) },
    ] } }] });
  });
  const options = { intervalMs: 0, onAttemptElapsed: (ms: number) => timings.push(ms) };
  for (let i = 0; i < 2; i++) await analyzeWithGemini({ text: "안내" }, "local-test-key", "example-model", options);
  assert.equal(starts.length, 4);
  assert.equal(timings.length, 4);
  for (const i of [0, 2]) assert.ok(starts[i + 1] - starts[i] - timings[i] >= 1450);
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
