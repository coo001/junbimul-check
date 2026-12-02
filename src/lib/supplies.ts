import type { Grade, RawNotice } from "./schema";

type RawItem = RawNotice["items"][number];
const familyHeading = /(?:가정에서\s*(?:직접\s*)?(?:구매|구입|준비|가져올)|개인(?:별|이)?\s*(?:준비|지참))/;
const provided = /(?:학교|기관|학원|교실|센터).{0,12}(?:지원|제공|지급|비치)|(?:지원|제공|지급)\s*(?:품목|물품|목록)/;
const supplyHeading = /^(?:\d+[.)]\s*)?(?:(?:[1-6]\s*학년|공통|개인별|개인|가정)\s*)?(?:학습\s*)?준비물(?:\s*(?:목록|과 복장))?\s*(?:[:：]\s*(.*))?$/;
const tableHeading = /^\|?\s*학년\s*(?:[|\t]\s*)?(?:(?:지참일|준비일)\s*(?:[|\t]\s*)?)?(?:학습\s*)?준비물(?:과 착용 안내)?\s*\|?$/;
const gradeRow = /^\|?\s*([1-6])\s*(?:학년(?:\s*[:：|]\s*|\s+|$)|[|\t]\s*|\s+)(.*)$/;
const listMarker = /^\s*(?:[-*•●▪]|\d{1,2}[.)]|\(\d{1,2}\)|[①-⑳])\s*/;
const tableDivider = /^\|?(?:\s*:?-{2,}:?\s*\|?)+$/;
const dateCell = /^((?:(?:\d{4}\s*년\s*|\d{4}[./-]\s*)?\d{1,2}\s*(?:월\s*|[./-]\s*)\d{1,2}(?:\s*일|\.)?(?:\s*\([일월화수목금토](?:요일)?\))?|(?:이번|다음)\s*주\s*[일월화수목금토]요일|오늘|내일|모레))(?=\s|[|]|$)/;

function supplyLabels(value: string) {
  return value.replace(listMarker, "").replace(/^\s*\([^()]*\)\s*/, "")
    .replace(/(?:\s+등)?[.。]?\s*$/, "")
    .split(/\s*(?:[,，·;；]|\s+및\s+)\s*|\s+(?=\d{1,2}[.)]\s|[①-⑳])/)
    .map((label) => label.replace(listMarker, "").replace(/\s+착용$/, "").trim())
    .filter((label) => label && label !== "등" && label.length <= 35 && label.split(/\s+/).length <= 5 &&
      !/[:：|]|학교장|안내|제공|지원|확인|권장|협조|(?:습니다|입니다|세요|하시기|합니다)$|경우|선택 사항/.test(label));
}

export function listedSupplies(source: string) {
  const items: RawItem[] = [];
  const familyGrades = new Set<Grade>();
  const lines = source.split("\n");
  let section: "family" | "table" | "list" | null = null;
  let listGrade: Grade | undefined;
  let markedContinuation = false;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim();
    if (!line || tableDivider.test(line)) continue;
    if (provided.test(line)) {
      section = null;
      continue;
    }
    if (familyHeading.test(line) && /준비물|품목|목록/.test(line) && !/[:：]\s*\S/.test(line)) {
      section = "family";
      continue;
    }
    const stackedHeader = line === "학년" && /^(?:지참일|준비일)$/.test(lines[index + 1]?.trim() ?? "") &&
      /^준비물/.test(lines[index + 2]?.trim() ?? "");
    if (stackedHeader || tableHeading.test(line) || /^\d+[.)]\s*학년별\s*준비물/.test(line)) {
      section = "table";
      if (stackedHeader) index += 2;
      continue;
    }
    const heading = line.match(supplyHeading);
    if (heading) {
      section = "list";
      listGrade = heading[0].match(/([1-6])\s*학년/)?.[1] as Grade | undefined;
      markedContinuation = Boolean(heading[1]);
    }
    if (!section) continue;
    if (section === "list" && !heading && markedContinuation && !listMarker.test(line)) {
      section = null;
      continue;
    }

    const start = index;
    let evidence = line;
    let dateText = "";
    let grade = listGrade;
    let value = heading?.[1] ?? (heading ? "" : line);
    if (section !== "list") {
      const row = line.match(gradeRow);
      if (!row) {
        section = null;
        continue;
      }
      grade = row[1] as Grade;
      value = row[2].replace(/\|\s*$/, "").trim();
      if (!value && lines[index + 1]?.trim().match(dateCell)) value = lines[++index].trim();
      const date = value.match(dateCell);
      if (date) {
        dateText = date[1];
        value = value.slice(date[0].length).replace(/^\s*\|\s*/, "").trim();
      }
      if (!value && date && supplyLabels(lines[index + 1]?.trim() ?? "").length && !gradeRow.test(lines[index + 1].trim())) {
        value = lines[++index].trim();
      }
      if (start !== index) evidence = lines.slice(start, index + 1).join("\n").trim();
    }
    if (!value) continue;
    const labels = supplyLabels(value);
    if (!labels.length && section === "list") section = null;
    if (section === "family" && grade && labels.length) familyGrades.add(grade);
    for (const label of labels) {
      if (evidence.length > 600) continue;
      items.push({ kind: "supply", grades: grade ? [grade] : ["all"], label, evidence, dateText, timeText: "" });
    }
  }
  return { items, familyGrades: [...familyGrades].sort() };
}
