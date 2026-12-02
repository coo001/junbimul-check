import { validDate } from "./dates";
import type { Grade, Item, Notice } from "./schema";
import { isForGrade } from "./notice";

export const childNames = ["첫째", "둘째"] as const;
export type Child = { grade: Grade };
export type Recipient = "all" | "0" | "1";

export function koreaToday(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short" }).format(now);
}

export function addDays(date: string, days: number) {
  const value = new Date(date + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function compactDate(date: string) {
  const [, month, day] = date.split("-");
  return Number(month) + "월 " + Number(day) + "일";
}

export function tomorrowLabel(date: string) {
  const day = new Date(date + "T00:00:00Z").getUTCDay();
  return compactDate(date) + " (" + "일월화수목금토"[day] + ")";
}

export type Source = { id: number; category: string; recipient: Recipient; notice: Notice; photo?: File };
type Group = "urgent" | "tonight" | "bag" | "week" | "later" | "other";
export type BagRow = {
  id: string;
  item: Item;
  child: string;
  group: Group;
  date: string | null;
  review: boolean;
  evidence: { source: Source; item: Item }[];
};

function groupFor(item: Item, date: string | null, today: string, tomorrow: string, sunday: string): Group {
  if (!item.span || !date || !validDate(date)) return "week";
  if (date < today) return "later";
  if (item.kind === "reply" && date <= tomorrow) return "urgent";
  if (item.kind === "condition" && date === tomorrow && /미리|전날/.test(item.evidence) &&
      !/경우|(?:오|되|하)면|때에만/.test(item.evidence)) return "tonight";
  if (item.kind === "supply") return date === tomorrow ? "bag" : "later";
  return date <= sunday ? "week" : "later";
}

export function buildBag(sources: Source[], children: Child[], today: string) {
  const tomorrow = addDays(today, 1);
  const sunday = addDays(today, (7 - new Date(today + "T00:00:00Z").getUTCDay()) % 7);
  const rows = new Map<string, BagRow>();
  for (const source of sources) {
    const assignedWithoutGradeRules = source.recipient !== "all" && source.notice.grades.length === 0 &&
      source.notice.items.every(({ grades }) => !grades.length || grades.includes("all"));
    source.notice.items.forEach((item, index) => {
      const recipients = children.flatMap(({ grade }, i) => {
        const addressed = source.recipient === "all" || source.recipient === String(i);
        if (!addressed || (!assignedWithoutGradeRules && !isForGrade(item, source.notice.grades, grade))) return [];
        return [children.length > 1 ? childNames[i] + " · " + grade + "학년" : grade + "학년"];
      });
      const unspecified = !item.grades.length || (item.grades.includes("all") && !source.notice.grades.length);
      const common = source.recipient === "all" &&
        (unspecified || (item.kind !== "supply" && item.grades.includes("all") && source.notice.grades.includes("all")));
      const unknownAudience = !recipients.length && unspecified && (!common || item.kind === "supply");
      const child = common ? "공통 공지" : recipients.join(" / ") || (unknownAudience ? "대상 미기재" : "선택한 아이 대상 아님");
      const date = item.schedule?.date ?? item.dueDate ?? null;
      const group = unknownAudience ? "week" : common || recipients.length ? groupFor(item, date, today, tomorrow, sunday) : "other";
      const review = !item.span || unknownAudience || item.schedule?.status === "review" ||
        (!date && (item.kind === "supply" || Boolean(item.dateText)));
      const key = group === "bag"
        ? [child, item.label.normalize("NFC").replace(/\s+/g, " "), date].join("|")
        : source.id + ":" + index;
      const found = rows.get(key);
      if (found) {
        found.evidence.push({ source, item });
      } else {
        rows.set(key, { id: key, item, child, group, date, review, evidence: [{ source, item }] });
      }
    });
  }
  return [...rows.values()].sort((a, b) => (a.date ?? "9999-99-99").localeCompare(b.date ?? "9999-99-99"));
}
