import { grades, type Notice } from "../src/lib/schema";

export const fields = ["grades", "supplies", "deadlines"] as const;
export type Values = Record<(typeof fields)[number], string[]>;

const supplyKey = (value: string) => value.normalize("NFC").replace(/\s*\([^()]*\)/g, "").replace(/[\p{P}\s]/gu, "");
const sortedSet = (values: string[]) => [...new Set(values)].sort();

export function expectedValues(expected: Values): Values {
  return {
    grades: expected.grades.includes("all") ? [...grades] : sortedSet(expected.grades),
    supplies: sortedSet(expected.supplies.map(supplyKey)),
    deadlines: sortedSet(expected.deadlines),
  };
}

export function measuredValues(notice: Notice): Values {
  return expectedValues({
    grades: notice.grades,
    supplies: notice.items.flatMap((item) => item.kind === "supply" && item.span ? [item.label] : []),
    deadlines: notice.items.flatMap((item) => item.kind === "reply" && item.schedule?.date ? [item.schedule.date] : []),
  });
}

export function photoSupplyWordingOnly(actual: Values, expected: Values) {
  const variants = new Map([
    ["운동화착용", "운동화"],
    ["깨끗한우유팩3개", "우유팩3개"],
  ]);
  const canonical = sortedSet(actual.supplies.map((label) => variants.get(label) ?? label));
  return actual.supplies.length === expected.supplies.length &&
    JSON.stringify(actual.supplies) !== JSON.stringify(expected.supplies) &&
    JSON.stringify(canonical) === JSON.stringify(expected.supplies);
}

export function matchedFields(actual: Values, expected: Values) {
  return fields.filter((field) => JSON.stringify(actual[field]) === JSON.stringify(expected[field]));
}
