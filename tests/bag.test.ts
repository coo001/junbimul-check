import assert from "node:assert/strict";
import test from "node:test";
import { buildBag, koreaToday } from "../src/lib/bag";
import { bagExamples, exampleDay } from "../src/lib/bag-examples";
import { normalizeNotice } from "../src/lib/notice";

test("builds one next-morning card from three sources and holds other and ambiguous actions back", () => {
  const { sources, children } = bagExamples[0];
  const rows = buildBag(sources, children, exampleDay);
  const select = (group: string) => rows.filter((row) => row.group === group);
  assert.deepEqual(select("bag").map(({ item, child }) => [item.label, child]), [
    ["실내화", "첫째 · 2학년"], ["우유팩 3개", "둘째 · 1학년"],
  ]);
  assert.deepEqual(select("urgent").map(({ item, child, review }) => [item.label, child, review]), [
    ["공개수업 동의서 서명", "공통 공지", false],
  ]);
  assert.deepEqual(select("other").map(({ item }) => item.label), ["운동화"]);
  assert.deepEqual(select("week").map(({ item, date, review }) => [item.label, date, review]), [["보충수업 신청", null, true]]);
  assert.deepEqual(select("tonight").map(({ item, review }) => [item.label, review]), [["우유팩을 씻어 미리 모으기", false]]);
  assert.ok(rows.every(({ evidence }) => evidence.every(({ item }) => item.span)));
});

test("deduplicates the same bag item for the same child and retains both source passages", () => {
  const { sources, children } = bagExamples[0];
  const school = sources[0];
  const rows = buildBag([school, { ...school, id: 9 }], children, exampleDay).filter(({ group }) => group === "bag");
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].evidence.map(({ source }) => source.id), [1, 9]);
});

test("uses the notice date for a grounded relative date and flags an ungrounded date", () => {
  const evidence = "2학년 준비물: 연필을 내일 가져오세요.";
  const sourceText = "공지일: 2026년 12월 10일\n" + evidence;
  const item = { kind: "supply", grades: ["2"], label: "연필", evidence, dateText: "내일", timeText: "" };
  const notice = normalizeNotice({ title: "준비물", sourceText, grades: ["2"], items: [item, { ...item, dateText: "12월 11일" }] }, undefined, exampleDay);
  const rows = buildBag([{ id: 1, category: "학교", recipient: "all", notice }], [{ grade: "2" }], exampleDay);
  assert.deepEqual(rows.map(({ group, date, review }) => [group, date, review]), [["bag", "2026-12-11", false], ["week", null, true]]);
  assert.equal(koreaToday(new Date("2026-12-09T16:00:00Z")), "2026-12-10");
});

test("uses a manually assigned recipient for a notice with no grade rules", () => {
  const { sources, children } = bagExamples[0];
  const care = sources[1];
  const ungraded = { ...care.notice, grades: [], items: care.notice.items.map((item) => ({ ...item, grades: [] })) };
  const rows = buildBag([{ ...care, notice: ungraded }], children, exampleDay);
  assert.equal(rows.find(({ group }) => group === "bag")?.child, "둘째 · 1학년");
  const unassigned = buildBag([{ ...care, recipient: "all", notice: ungraded }], children, exampleDay);
  assert.ok(unassigned.every(({ child }) => child === "공통 공지"));
  assert.equal(unassigned.find(({ item }) => item.kind === "supply")?.review, true);
});
