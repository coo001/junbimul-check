"use client";

import { Backpack, CalendarDays, ClipboardCheck, Copy, Download, FileText, Quote, X } from "lucide-react";
import { type RefObject, useEffect, useId, useRef, useState } from "react";
import { addDays, buildBag, compactDate, tomorrowLabel, type BagRow, type Child, type Source } from "../lib/bag";
import { validDate, validTime } from "../lib/dates";
import { makeCalendar } from "../lib/ics";

function SourcePhoto({ photo }: { photo: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(photo);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [photo]);
  return <details className="source-photo"><summary>원본 사진</summary>
    {url && <img src={url} alt="업로드한 공지 원본 사진" />}
  </details>;
}

type CalendarEdit = { date: string; time: string; allDay: boolean; approved: boolean };

function draftSchedule(row: BagRow): CalendarEdit {
  const schedule = row.item.schedule;
  return {
    date: schedule?.date ?? "", time: schedule?.time ?? "",
    allDay: row.item.kind === "reply" && schedule?.status === "ready" && !schedule.time,
    approved: false,
  };
}

function validSchedule(edit: CalendarEdit) {
  return validDate(edit.date) && (edit.allDay || validTime(edit.time));
}

export default function BagCard({ sources, children, day, example, failed, heading }: {
  sources: Source[]; children: Child[]; day: string; example: boolean; failed: number; heading: RefObject<HTMLHeadingElement | null>;
}) {
  const rows = buildBag(sources, children, day);
  const tonight = [...rows.filter(({ group }) => group === "urgent"), ...rows.filter(({ group }) => group === "tonight")];
  const bag = rows.filter(({ group }) => group === "bag");
  const week = rows.filter(({ group }) => group === "week");
  const other = rows.filter(({ group }) => group === "other" || group === "later");
  const scheduled = rows.filter(({ group, item }) => group !== "other" && item.schedule);
  const [active, setActive] = useState<string>();
  const [packed, setPacked] = useState<Record<string, boolean>>({});
  const [labels, setLabels] = useState<Record<string, string>>({});
  const calendarId = useId();
  const [scheduleEdits, setScheduleEdits] = useState<Record<string, CalendarEdit>>({});
  const [status, setStatus] = useState("");
  const [manualCopy, setManualCopy] = useState("");
  const sourceHeading = useRef<HTMLHeadingElement>(null);
  const evidenceButton = useRef<HTMLButtonElement>(null);
  const manualField = useRef<HTMLTextAreaElement>(null);
  const tomorrow = addDays(day, 1);
  const title = "내일 가방 카드";
  const name = (row: BagRow) => labels[row.id]?.trim() || row.item.label;
  const shortList = (items: BagRow[], withChild = false) => items.slice(0, 2).map((row) => {
    const child = row.child.split(" · ")[0];
    return withChild && !child.includes("/") ? `${child} ${name(row)}` : name(row);
  }).join(", ") + (items.length > 2 ? ` 외 ${items.length - 2}건` : "");
  const readyTonight = tonight.filter(({ review }) => !review);
  const conclusion = [
    readyTonight.length && `오늘 밤 ${shortList(readyTonight)}`,
    bag.length && `내일 아침 ${shortList(bag, true)}`,
  ].filter(Boolean).join(" · ") || (rows.some(({ review, group }) => review && group !== "other" && group !== "later")
    ? "날짜나 대상을 확인할 공지가 있어요."
    : week.length ? "이번 주 할 일을 카드에서 확인하세요." : "오늘 밤과 내일 아침에 챙길 항목이 없어요.");
  const timing = (row: BagRow) => row.group === "urgent"
    ? (row.date === tomorrow ? "내일 마감" : "오늘 마감")
    : row.date && row.group !== "bag" && row.group !== "tonight" ? compactDate(row.date) : "";

  useEffect(() => { if (active !== undefined) sourceHeading.current?.focus(); }, [active]);
  useEffect(() => { if (manualCopy) { manualField.current?.focus(); manualField.current?.select(); } }, [manualCopy]);

  async function copyCard() {
    const copyRow = (row: BagRow) => [
      (row.group === "bag" && packed[row.id] ? "✓ " : "□ ") + name(row),
      row.child, timing(row), row.item.schedule?.time,
      row.review && ("확인 필요" + (!row.date && row.item.dateText ? " · " + row.item.dateText : "")),
    ].filter(Boolean).join(" · ");
    const lines = [
      `[${title} · ${tomorrowLabel(tomorrow)}]`,
      conclusion,
      ...(failed ? [`※ 공지 ${failed}장 분석 실패 · 원문 확인 필요`] : []),
      "", "[오늘 밤]", ...(tonight.length ? tonight.map(copyRow) : ["오늘 밤 할 일이 없어요."]),
      "", "[내일 아침 가방]", ...(bag.length ? bag.map(copyRow) : ["날짜를 확인한 내일 준비물이 없어요."]),
      "", "[이번 주]", ...(week.length ? week.map(copyRow) : ["이번 주 추가 항목이 없어요."]),
    ];
    const value = lines.join("\n");
    setManualCopy("");
    try {
      await navigator.clipboard.writeText(value);
      setStatus("카드 내용을 복사했어요.");
    } catch {
      setManualCopy(value);
      setStatus("아래에서 선택된 텍스트를 복사해 주세요.");
    }
  }

  function changeSchedule(row: BagRow, changes: Partial<CalendarEdit>) {
    setScheduleEdits((previous) => ({
      ...previous, [row.id]: { ...(previous[row.id] ?? draftSchedule(row)), approved: false, ...changes },
    }));
  }

  const approved = scheduled.flatMap((row) => {
    const edit = scheduleEdits[row.id];
    return edit?.approved && validSchedule(edit) ? [{ row, edit }] : [];
  });

  function download() {
    if (!approved.length) return;
    const calendar = makeCalendar(approved.map(({ row, edit }) => ({
      id: calendarId + "-" + row.id, title: name(row), date: edit.date, time: edit.allDay ? "" : edit.time,
      description: row.item.span ? row.item.evidence : "사용자가 확인한 일정",
    })));
    const url = URL.createObjectURL(new Blob([calendar], { type: "text/calendar;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "내일가방.ics";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setStatus(`확인한 일정 ${approved.length}건을 내려받았어요.`);
  }

  function renderRow(row: BagRow) {
    const expanded = active === row.id;
    return <li key={row.id} className="card-row">
      <div className="row-top">
        {row.group === "bag" && <input type="checkbox" aria-label={name(row) + " 챙김"} checked={Boolean(packed[row.id])}
          onChange={(event) => setPacked({ ...packed, [row.id]: event.target.checked })} />}
        <div className="row-copy">
          <span className="row-context">{timing(row) && <><span className={row.group === "urgent" ? "deadline-tag" : undefined}>{timing(row)}</span>{" · "}</>}{row.child}
            {row.item.schedule?.time ? " " + row.item.schedule.time : ""}</span>
          <strong className={packed[row.id] ? "packed" : undefined}>{name(row)}</strong>
          {row.review && <span className="review-text">확인 필요{!row.date && row.item.dateText ? " · " + row.item.dateText : ""}</span>}
        </div>
        <button type="button" className="quiet evidence-toggle" aria-expanded={expanded}
          aria-label={name(row) + " 원문 근거"} onClick={(event) => {
            evidenceButton.current = event.currentTarget;
            setActive(expanded ? undefined : row.id);
          }}><Quote size={16} /> 원문</button>
      </div>
      {expanded && <section className="evidence-box" aria-label="항목별 원문 근거">
        <div className="evidence-heading"><h4 tabIndex={-1} ref={sourceHeading}>원문 근거</h4>
          <button type="button" className="quiet" aria-label="원문 근거 닫기" onClick={() => {
            setActive(undefined);
            evidenceButton.current?.focus();
          }}><X size={17} /></button></div>
        {row.evidence.map(({ source, item }, index) => <div key={source.id + "-" + index}>
          <p className="source-name">{source.category} · {source.notice.title}</p>
          {!item.span && <p className="review-text">원문에서 같은 구절을 찾지 못했어요. 직접 확인해 주세요.</p>}
          <div className="source-text">{item.span ? <>
            {item.span.start > 70 ? "… " : ""}{source.notice.sourceText.slice(Math.max(0, item.span.start - 70), item.span.start)}
            <mark>{item.evidence}</mark>
            {source.notice.sourceText.slice(item.span.end, item.span.end + 120)}{source.notice.sourceText.length > item.span.end + 120 ? " …" : ""}
          </> : source.notice.sourceText}</div>
          {source.photo && <SourcePhoto photo={source.photo} />}
        </div>)}
        <details className="day-details"><summary>카드 표시 이름 수정</summary>
          <input aria-label="카드 표시 이름" maxLength={160} value={labels[row.id] ?? row.item.label}
            onChange={(event) => setLabels({ ...labels, [row.id]: event.target.value })} />
        </details>
      </section>}
    </li>;
  }

  return <article className="panel bag-card" aria-labelledby="results-title">
    <p className="card-conclusion">{conclusion}</p>
    <div className="card-heading">
      <div className="panel-heading"><span className="panel-icon"><Backpack size={23} /></span><div>
        <h2 id="results-title" ref={heading} tabIndex={-1}>{title}</h2>
        <p>{tomorrowLabel(tomorrow)} · {sources.length}장 {example ? "· 예제 결과" : "분석"}</p>
      </div></div>
      <button className="primary card-copy" type="button" onClick={copyCard}><Copy size={17} /> 텍스트로 복사</button>
    </div>
    <p className="action-status" role="status">{status}</p>
    {manualCopy && <textarea ref={manualField} aria-label="복사할 카드 텍스트" readOnly value={manualCopy} />}
    <section className="card-section">
      <h3><ClipboardCheck size={17} /> 오늘 밤</h3>
      {tonight.length ? <ul>{tonight.map(renderRow)}</ul> : <p>오늘 밤 할 일이 없어요.</p>}
    </section>
    <section className="card-section bag-section">
      <h3><Backpack size={17} /> 내일 아침 가방</h3>
      {bag.length ? <ul>{bag.map(renderRow)}</ul> : <p>날짜를 확인한 내일 준비물이 없어요.</p>}
    </section>
    <section className="card-section">
      <h3><CalendarDays size={17} /> 이번 주</h3>
      {week.length ? <ul>{week.map(renderRow)}</ul> : <p>이번 주 추가 항목이 없어요.</p>}
    </section>
    {other.length > 0 && <details className="card-details">
      <summary>다른 날짜·대상 ({other.length})</summary>
      <ul>{other.map(renderRow)}</ul>
    </details>}
    {!example && <details className="card-details">
      <summary><FileText size={16} /> 사용한 공지 ({sources.length}장)</summary>
      {sources.map((source) => <details className="source-photo" key={source.id}>
        <summary>{source.category} · {source.notice.title}</summary>
        <div className="source-text">{source.notice.sourceText}</div>
        {source.photo && <SourcePhoto photo={source.photo} />}
      </details>)}
    </details>}
    {scheduled.length > 0 && <details className="card-details">
      <summary><CalendarDays size={16} /> 캘린더로 저장</summary>
      {scheduled.map((row) => {
        const edit = scheduleEdits[row.id] ?? draftSchedule(row);
        const ready = validSchedule(edit);
        return <div className="calendar-edit" key={row.id}>
          <strong>{name(row)}</strong>{row.item.schedule?.status === "review" && <p className="review-text">원문에서 날짜와 시간을 확인해 주세요.</p>}
          <div className="date-inputs">
            <label>날짜<input type="date" value={edit.date} onChange={(event) => changeSchedule(row, { date: event.target.value })} /></label>
            {!edit.allDay && <label>시간 (한국)<input type="time" value={edit.time} onChange={(event) => changeSchedule(row, { time: event.target.value })} /></label>}
          </div>
          {row.item.kind === "reply" && <label className="check-label">
            <input type="checkbox" checked={edit.allDay} onChange={(event) => changeSchedule(row, { allDay: event.target.checked })} /> 종일
          </label>}
          <label className="check-label"><input type="checkbox" disabled={!ready} checked={edit.approved}
            onChange={(event) => changeSchedule(row, { approved: event.target.checked })} /> 확인했고 캘린더에 담기</label>
        </div>;
      })}
      <button type="button" className="secondary" disabled={!approved.length} onClick={download}><Download size={17} /> 확인한 일정 내려받기</button>
    </details>}
  </article>;
}
