import { referenceDate, replyDeadline, resolveDate, resolveTime } from "./dates";
import { type Grade, type Item, type Notice, type Span, noticeSchema, rawNoticeSchema } from "./schema";

// Keep indices in the unmodified text so highlights work after OCR line wrapping.
function findSpan(source: string, quote: string): Span | null {
  const exact = source.indexOf(quote);
  if (exact !== -1) return { start: exact, end: exact + quote.length };
  const words = quote.split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const fuzzy = new RegExp(words.join("\\s+"), "u").exec(source);
  return fuzzy ? { start: fuzzy.index, end: fuzzy.index + fuzzy[0].length } : null;
}

function groundedValue(evidence: string, value: string): Span | null {
  if (!value) return null;
  const span = findSpan(evidence, value);
  if (!span) return null;
  const previous = evidence[span.start - 1] ?? "";
  const next = evidence[span.end] ?? "";
  if ((/^\d/.test(value) && /\d/.test(previous)) || (/\d$/.test(value) && /\d/.test(next))) return null;
  return span;
}

export function normalizeNotice(output: unknown, pastedText?: string): Notice {
  const parsed = rawNoticeSchema.parse(output);
  const sourceText = pastedText ?? parsed.sourceText.trim();
  const reference = referenceDate(sourceText);
  const items = parsed.items.map((item): Item => {
    const bareQuote = item.evidence.replace(/[.!?。！？]+$/, "");
    const span = findSpan(sourceText, item.evidence) ?? (bareQuote !== item.evidence && bareQuote.length >= 5
      ? findSpan(sourceText, bareQuote) : null);
    const evidence = span ? sourceText.slice(span.start, span.end) : item.evidence;
    const base = { ...item, evidence, span };
    const dateQuote = span && groundedValue(evidence, item.dateText);
    const date = dateQuote ? resolveDate(item.dateText, reference, evidence) : null;
    if (item.kind !== "reply" && item.kind !== "meeting") return item.dateText ? { ...base, dueDate: date } : base;

    if (item.kind === "reply" && span) {
      let start = sourceText.lastIndexOf("\n", span.start - 1) + 1;
      if (span.start === 0) start = 0;
      const previousStart = start > 1 ? sourceText.lastIndexOf("\n", start - 2) + 1 : 0;
      const header = sourceText.slice(previousStart, start).trim();
      if (/(?:신청|접수|제출|회신|납부|입금|응모|등록|모집)\s*(?:기간|일정|일시|시간|기한)\s*[:：]?\s*$/.test(header)) start = previousStart;
      let end = sourceText.indexOf("\n", span.end);
      if (end !== -1 && (/(?:[~～∼〜–—-]|부터)\s*$/.test(sourceText.slice(start, end)) ||
          /^\s*[~～∼〜–—-]/.test(sourceText.slice(end + 1)))) {
        end = sourceText.indexOf("\n", end + 1);
      }
      if (end === -1) end = sourceText.length;
      const scope = sourceText.slice(start, end);
      const deadline = replyDeadline(scope, reference, item.dateText);
      if (deadline) {
        const { date, time, dateText, timeText } = deadline;
        const hasEndpoint = dateText && groundedValue(evidence, dateText) && (!timeText || groundedValue(evidence, timeText));
        const quote = !hasEndpoint && scope.length <= 600
          ? { evidence: scope.trim(), span: { start: start + scope.length - scope.trimStart().length, end: start + scope.trimEnd().length } }
          : { evidence, span };
        const grounded = groundedValue(quote.evidence, dateText) && (!timeText || groundedValue(quote.evidence, timeText));
        const ready = grounded && date && (!timeText || time);
        return { ...base, ...quote, dateText, timeText, schedule: { date: grounded ? date : null, time: grounded ? time : null, status: ready ? "ready" : "review" } };
      }
    }

    const timeQuote = span && groundedValue(evidence, item.timeText);
    const period = timeQuote && /^\d/.test(item.timeText)
      ? evidence.slice(0, timeQuote.start).match(/(오전|오후)\s*$/)?.[1] : undefined;
    const time = timeQuote ? resolveTime(period ? period + " " + item.timeText : item.timeText) : null;
    // A date-only deadline can be exported as an all-day event. A meeting needs a time.
    // Check the cited sentence for a clock even if the model dropped the time field.
    const mentionsTime = /(?:\d{1,2}:\d{2}|\d{1,2}\s*시(?!간)|정오|자정|시간.{0,8}추후)/.test(evidence);
    const ready = date && (time || (item.kind === "reply" && !item.timeText && !mentionsTime));
    return { ...base, schedule: { date, time, status: ready ? "ready" : "review" } };
  });
  return noticeSchema.parse({ ...parsed, sourceText, referenceDate: reference, items });
}

export function isForGrade(item: Item, targets: Notice["grades"], grade: Grade): boolean {
  if (item.grades.includes(grade)) return true;
  return item.grades.includes("all") && (targets.includes("all") || targets.includes(grade));
}

export function filterByGrade(notice: Notice, grade: Grade) {
  return notice.items.filter((item) => isForGrade(item, notice.grades, grade));
}
