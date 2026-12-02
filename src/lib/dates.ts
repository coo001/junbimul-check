const fullDate = /^(\d{4})(?:\s*년\s*|[./-]\s*)(\d{1,2})(?:\s*월\s*|[./-]\s*)(\d{1,2})(?:\s*일|\.)?(?!\d)/;
const shortDate = /^(\d{1,2})(?:\s*월\s*|[./-]\s*)(\d{1,2})(?:\s*일|\.)?(?!\d)/;
const weekdayNames = "일월화수목금토";
const isoPattern = /^(\d{4})-(\d{2})-(\d{2})$/;

function isoDate(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 ? date.toISOString().slice(0, 10) : null;
}

export function validDate(value: string) {
  const parts = value.match(isoPattern);
  return Boolean(parts && isoDate(Number(parts[1]), Number(parts[2]), Number(parts[3])) === value);
}

export function koreaToday(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short" }).format(now);
}

export function referenceDate(source: string, allowStandalone = true) {
  const labeled = new Set<string>();
  const standalone = new Set<string>();
  const signed = new Set<string>();
  const lines = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (const [index, line] of lines.entries()) {
    const match = line.match(/^\s*[*•-]?\s*(?:작성일|발행일|공지일|게시일|안내일|기준일)\s*[:：]?\s*(.*)$/);
    const value = match?.[1] ?? line;
    const base = value.match(fullDate);
    const date = base && isoDate(Number(base[1]), Number(base[2]), Number(base[3]));
    if (!base || !date) continue;
    if (match) {
      labeled.add(date);
    } else if (/^\s*(?:\([일월화수목금토](?:요일)?\)|[일월화수목금토]요일)?\s*$/.test(value.slice(base[0].length))) {
      standalone.add(date);
      if (/학교장|교장|원장|센터장/.test(lines[index + 1] ?? "")) signed.add(date);
    }
  }
  const candidates = labeled.size ? labeled : signed.size ? signed : allowStandalone ? standalone : null;
  return candidates?.size === 1 ? [...candidates][0] : null;
}

export function resolveDate(value: string, reference: string | null, evidence = value, published = reference): string | null {
  const text = value.trim().replace(/\s*\([일월화수목금토](?:요일)?\)$/, "");
  if (/(?:또는|혹은|중\s*하나|[~～])/.test(text)) return null;
  const full = text.match(fullDate);
  if (full) return isoDate(Number(full[1]), Number(full[2]), Number(full[3]));
  const monthDay = text.match(shortDate);
  if (monthDay) {
    // The model may quote only the month/day in a line with an explicit year.
    const explicit = [...evidence.matchAll(/\b\d{4}(?:\s*년\s*|[./-]\s*)\d{1,2}(?:\s*월\s*|[./-]\s*)\d{1,2}(?:\s*일|\.)?/g)]
      .map(([quote]) => quote.match(fullDate))
      .filter((parts) => parts && Number(parts[2]) === Number(monthDay[1]) && Number(parts[3]) === Number(monthDay[2]));
    if (explicit.length > 1) return null;
    const year = explicit[0]?.[1] ?? reference?.slice(0, 4);
    const date = year ? isoDate(Number(year), Number(monthDay[1]), Number(monthDay[2])) : null;
    // Without a stated year, a date before the notice could belong to a different year.
    return date && (explicit.length || !reference || date >= reference) ? date : null;
  }
  if (!published || !validDate(published)) return null;
  const base = new Date(published + "T00:00:00Z");
  const relative = text.match(/^(오늘|내일|모레)(?:까지|에)?$/);
  const nextWeek = text.match(/^(이번|다음)\s*주\s*([일월화수목금토])요일(?:까지|에)?$/);
  let offset: number;
  if (relative) {
    offset = ["오늘", "내일", "모레"].indexOf(relative[1]);
  } else if (nextWeek) {
    const mondayOffset = (base.getUTCDay() + 6) % 7;
    const target = (weekdayNames.indexOf(nextWeek[2]) + 6) % 7;
    offset = target - mondayOffset + (nextWeek[1] === "다음" ? 7 : 0);
  } else {
    return null;
  }
  base.setUTCDate(base.getUTCDate() + offset);
  const date = base.toISOString().slice(0, 10);
  return validDate(date) ? date : null;
}

const dateToken = String.raw`(?:(?:\d{4}\s*(?:년\s*|[./-]\s*))?\d{1,2}\s*(?:월\s*|[./-]\s*)\d{1,2}(?:\s*일|\.)?|\d{1,2}\s*일|\d{1,2}\.\s*(?=\([일월화수목금토]\))|(?:이번|다음)\s*주\s*[일월화수목금토]요일|오늘|내일|모레)`;
const clockToken = String.raw`(?:(?:오전|오후)\s*)?\d{1,2}(?::\d{2}|\s*시(?!간)(?:\s*\d{1,2}\s*분)?)|정오|자정`;
const weekdayToken = String.raw`(?:\s*\([일월화수목금토](?:요일)?\))?`;
const replyCue = /(?:신청|접수|제출|회신|납부|입금|서명|응모|등록|동의서|신청서|회신서|마감)/;
const periodLabel = /(?:신청|접수|제출|회신|납부|입금|응모|등록|모집)\s*(?:기간|일정|일시|시간|기한)/;
const otherPeriod = /(?:교육|운영|행사|활동|체험|수업|개인정보.{0,10}보유)\s*(?:기간|일정|일시)|^\s*(?:\d+[.)]\s*)?일시\s*[:：]/;
const endOfRange = new RegExp(String.raw`(?<![\d./:-])(?<start>${dateToken})${weekdayToken}\s*(?:[,，]?\s*(?<startTime>${clockToken}))?\s*(?:부터\s*)?(?:[~～∼〜–—-]\s*|(?<=부터)\s*)(?<tail>[^\n]*)`, "u");
const alternativeDate = new RegExp(String.raw`(?:${dateToken})${weekdayToken}\s*(?:또는|혹은|이나|/|·)\s*(?:(?:이번|다음)\s*주\s*)?(?:${dateToken}|[일월화수목금토]요일)`, "u");
const wrappedRange = /(?:([~～∼〜–—-]|부터)[ \t]*\n[ \t]*|[ \t]*\n[ \t]*([~～∼〜–—-]))/g;

export function hasAlternativeDate(evidence: string) {
  return alternativeDate.test(evidence);
}

// null means the cited text does not contain an application window.
export function replyDeadline(scope: string, reference: string | null, quotedDate: string, published = reference) {
  const unresolved = { date: null, time: null, dateText: "", timeText: "" };
  const candidates: { date: string | null; time: string | null; dateText: string; timeText: string }[] = [];
  let followsPeriodHeading = false;
  let nonReplyDate = false;
  let hasReplyDate = false;
  for (const sourceLine of scope.replace(wrappedRange, (_, trailing, leading) => " " + (trailing ?? leading) + " ").split("\n")) {
    const heading = periodLabel.exec(sourceLine);
    const relevant = Boolean(heading || followsPeriodHeading || replyCue.test(sourceLine));
    followsPeriodHeading = Boolean(heading && /^(?:\s|[:：])*$/.test(sourceLine.slice(heading.index + heading[0].length)));
    if (otherPeriod.test(sourceLine) && !heading) {
      nonReplyDate ||= Boolean(quotedDate && sourceLine.includes(quotedDate));
      continue;
    }
    if (!relevant) continue;
    const line = heading ? sourceLine.slice(heading.index) : sourceLine;
    const alternative = alternativeDate.exec(line);
    if (alternative) return { ...unresolved, dateText: alternative[0] };
    const range = endOfRange.exec(line)?.groups;
    if (!range) {
      if ((new RegExp(String.raw`${dateToken}${weekdayToken}\s*(?:${clockToken})?\s*(?:부터|개시|시작)`, "u").test(line) ||
          /(?:신청|접수|제출|회신)\s*(?:개시|시작)(?:일|일시)?\s*[:：]/.test(line)) && !line.includes("까지")) {
        return unresolved;
      }
      hasReplyDate ||= Boolean(quotedDate && line.includes(quotedDate));
      continue;
    }
    const start = resolveDate(range.start, reference, line, published);
    const end = new RegExp(String.raw`^\s*(?<day>${dateToken})${weekdayToken}\s*(?:[,，]?\s*(?<clock>${clockToken}))?`, "u").exec(range.tail)?.groups;
    const clockOnly = range.startTime && new RegExp(String.raw`^\s*(?<clock>${clockToken})\s*(?:까지|$)`, "u").exec(range.tail)?.groups;
    if (!end && !clockOnly) return unresolved;

    const day = end?.day ?? range.start;
    const clock = end?.clock ?? (clockOnly ? clockOnly.clock : "");
    const dayOnly = day.match(/^(\d{1,2})\s*(?:일|\.)$/);
    let date = resolveDate(day, reference, line, published);
    if (start && dayOnly) {
      date = isoDate(Number(start.slice(0, 4)), Number(start.slice(5, 7)), Number(dayOnly[1]));
    } else if (start && !day.match(fullDate)) {
      const short = day.match(shortDate);
      if (short) {
        const newYear = start.slice(5, 7) === "12" && Number(short[1]) === 1;
        date = isoDate(Number(start.slice(0, 4)) + Number(newYear), Number(short[1]), Number(short[2]));
      }
    }
    if (start && date && date < start) date = null;
    candidates.push({ date, time: date ? resolveTime(clock) : null, dateText: day, timeText: clock });
  }
  if (candidates.length > 1 || (nonReplyDate && !hasReplyDate && !candidates.length)) return unresolved;
  return candidates[0] ?? null;
}

export function validTime(value: string) {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function resolveTime(value: string): string | null {
  const text = value.trim();
  const match = text.match(/^(?:(오전|오후)\s*)?(\d{1,2})(?::(\d{2})|\s*시(?:\s*(\d{1,2})\s*분)?)(?:까지|에)?$/);
  if (!match) return text === "정오" ? "12:00" : text === "자정" ? "00:00" : null;
  const period = match[1];
  let hour = Number(match[2]);
  const minute = Number(match[3] ?? match[4] ?? 0);
  if (period) {
    if (hour < 1 || hour > 12) return null;
    hour = hour % 12 + (period === "오후" ? 12 : 0);
  } else if (!match[3] && hour <= 12) {
    return null;
  }
  const time = [hour, minute].map((part) => String(part).padStart(2, "0")).join(":");
  return validTime(time) ? time : null;
}
