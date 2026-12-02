import { validDate, validTime } from "./dates";

export type CalendarEvent = { id: string; title: string; date: string; time: string; description?: string };

function escapeText(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/[,;]/g, "\\$&");
}

function foldLine(line: string) {
  const encoder = new TextEncoder();
  let folded = "";
  let length = 0;
  for (const character of line) {
    const bytes = encoder.encode(character).length;
    if (length + bytes > 75) {
      folded += "\r\n ";
      length = 1;
    }
    folded += character;
    length += bytes;
  }
  return folded;
}

function toUtc(value: Date) {
  return value.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function makeCalendar(events: CalendarEvent[], now = new Date()): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Junbimul Check//School Notice Calendar//KO", "CALSCALE:GREGORIAN"];
  for (const event of events) {
    if (!validDate(event.date) || (event.time && !validTime(event.time))) throw new Error("날짜와 시간을 확인해 주세요.");
    const start = event.time
      ? "DTSTART:" + toUtc(new Date(`${event.date}T${event.time}:00+09:00`))
      : "DTSTART;VALUE=DATE:" + event.date.replaceAll("-", "");
    lines.push("BEGIN:VEVENT", "UID:" + escapeText(event.id) + "@junbimul-check", "DTSTAMP:" + toUtc(now), start, "SUMMARY:" + escapeText(event.title));
    if (event.description) lines.push("DESCRIPTION:" + escapeText(event.description));
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
