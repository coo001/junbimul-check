import { z } from "zod";

export const grades = ["1", "2", "3", "4", "5", "6"] as const;
export type Grade = (typeof grades)[number];
const kinds = ["supply", "reply", "meeting", "condition"] as const;
const audience = z.array(z.enum([...grades, "all"])).max(6).refine(
  (values) => new Set(values).size === values.length && (!values.includes("all") || values.length === 1),
  "중복 학년 또는 공통 표기가 올바르지 않습니다.",
);

export const rawItemSchema = z.strictObject({
  kind: z.enum(kinds),
  grades: audience,
  label: z.string().trim().min(1).max(160),
  evidence: z.string().trim().min(1).max(600),
  dateText: z.string().trim().max(90),
  timeText: z.string().trim().max(90),
});

export const rawNoticeSchema = z.strictObject({
  title: z.string().trim().min(1).max(160),
  grades: audience,
  sourceText: z.string().max(15000),
  items: z.array(rawItemSchema).max(75),
});
export type RawNotice = z.infer<typeof rawNoticeSchema>;

const span = z.strictObject({ start: z.number().int().nonnegative(), end: z.number().int().positive() });
const schedule = z.strictObject({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  time: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
  status: z.enum(["ready", "review"]),
});

export const noticeSchema = rawNoticeSchema.extend({
  sourceText: z.string().min(1).max(15000),
  referenceDate: schedule.shape.date,
  items: z.array(rawItemSchema.extend({
    span: span.nullable(), schedule: schedule.optional(), dueDate: schedule.shape.date.optional(),
  })).max(75),
}).superRefine((notice, context) => {
  notice.items.forEach((item, index) => {
    if (item.span && (
      item.span.end <= item.span.start || item.span.end > notice.sourceText.length ||
      notice.sourceText.slice(item.span.start, item.span.end) !== item.evidence
    )) context.addIssue({ code: "custom", message: "근거 구간이 원문과 일치하지 않습니다.", path: ["items", index, "span"] });
    const isSchedule = item.kind === "reply" || item.kind === "meeting";
    if (isSchedule !== Boolean(item.schedule)) {
      context.addIssue({ code: "custom", message: "일정 필드가 항목 유형과 맞지 않습니다.", path: ["items", index, "schedule"] });
    }
    if (item.schedule?.status === "ready" && (!item.span || !item.schedule.date || (item.kind === "meeting" && !item.schedule.time))) {
      context.addIssue({ code: "custom", message: "원문 근거와 날짜·시간을 확인해야 합니다.", path: ["items", index, "schedule"] });
    }
  });
});
export type Notice = z.infer<typeof noticeSchema>;
export type Item = Notice["items"][number];
export type Span = z.infer<typeof span>;

const { $schema: _draft, ...responseSchema } = z.toJSONSchema(rawNoticeSchema, {
  override: ({ jsonSchema }) => {
    // Gemini constrains the shape. Zod checks bounds after decoding.
    delete jsonSchema.minLength;
    delete jsonSchema.maxLength;
    delete jsonSchema.maxItems;
  },
});
export { responseSchema };
