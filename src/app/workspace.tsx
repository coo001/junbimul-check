"use client";

import { Backpack, BookOpen, FileText, ImagePlus, Plus, ShieldCheck, Sparkles, X } from "lucide-react";
import { type ChangeEvent, type FormEvent, useRef, useState } from "react";
import { type Child, type Recipient, type Source, childNames } from "../lib/bag";
import { bagExamples, exampleDay } from "../lib/bag-examples";
import { grades, noticeSchema, type Grade } from "../lib/schema";
import BagCard from "./bag-card";

const categories = ["학교", "돌봄", "학원", "기타"];
const maxNotices = 5;
type Draft = { id: number; category: string; recipient: Recipient; text?: string; photo?: File };
type Attempt = { draft: Draft; source: Source } | { draft: Draft; error: string };
type Result = { attempts: Attempt[]; children: Child[]; day: string; mode: "live" | "example"; revision: number };

function blankDraft(id: number): Draft {
  return { id, category: "학교", recipient: "all", text: "" };
}

async function analyze(draft: Draft, day: string): Promise<Attempt> {
  const body = new FormData();
  body.set("referenceDate", day);
  if (draft.photo) body.set("image", draft.photo);
  else body.set("text", draft.text ?? "");
  try {
    const response = await fetch("/api/analyze", { method: "POST", body, signal: AbortSignal.timeout(65_000) });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error || "잠시 후 다시 시도해 주세요.");
    if (data?.mode === "example") return { draft, error: data.message };
    return { draft, source: { ...draft, notice: noticeSchema.parse(data.notice) } };
  } catch (reason) {
    const message = reason instanceof Error && !["TypeError", "TimeoutError", "ZodError"].includes(reason.name)
      ? reason.message : "연결을 확인한 뒤 다시 시도해 주세요.";
    return { draft, error: message };
  }
}

function analyzeBatch(attempts: (Attempt | { draft: Draft })[], day: string) {
  let pending = 0;
  return Promise.all(attempts.map(async (attempt) => {
    if ("source" in attempt) return attempt;
    const delay = pending++ * 6000;
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    return analyze(attempt.draft, day);
  }));
}

export default function Workspace({ live, today }: { live: boolean; today: string }) {
  const nextId = useRef(2);
  const revision = useRef(0);
  const running = useRef(false);
  const [drafts, setDrafts] = useState<Draft[]>([blankDraft(1)]);
  const [children, setChildren] = useState<Child[]>([{ grade: "2" }]);
  const [day, setDay] = useState(today);
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);

  function changeDraft(id: number, changes: Partial<Draft>) {
    setDrafts((previous) => previous.map((draft) => draft.id === id ? { ...draft, ...changes } : draft));
    setError("");
  }

  function addText() {
    if (drafts.length < maxNotices) setDrafts([...drafts, blankDraft(nextId.current++)]);
  }

  function addPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    if (files.some((file) => !["image/png", "image/jpeg"].includes(file.type) || !file.size || file.size > 4_000_000)) {
      setError("사진은 한 장에 4MB 이하의 PNG 또는 JPG를 선택해 주세요.");
      return;
    }
    const retained = drafts.filter(({ photo, text }) => photo || text?.trim());
    if (retained.length + files.length > maxNotices) {
      setError("공지는 최대 5장까지 넣을 수 있어요.");
      return;
    }
    setDrafts([...retained, ...files.map((photo) => ({ ...blankDraft(nextId.current++), photo, text: undefined }))]);
    setError("");
  }

  function showResult(next: Omit<Result, "revision">) {
    setResult({ ...next, revision: ++revision.current });
    requestAnimationFrame(() => heading.current?.focus());
  }

  function runExample(index: number) {
    if (running.current) return;
    const example = bagExamples[index];
    showResult({
      day: exampleDay, children: example.children, mode: "example",
      attempts: example.sources.map((source) => ({
        source, draft: { id: source.id, category: source.category, recipient: source.recipient, text: source.notice.sourceText },
      })),
    });
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running.current) return;
    const active = drafts.filter(({ text, photo }) => photo || text?.trim());
    if (!active.length) {
      setError("사진을 추가하거나 공지 내용을 붙여넣어 주세요.");
      return;
    }
    if (!live) {
      setError("실시간 분석 연결이 준비되면 내 공지를 읽을 수 있어요. 아래에서 예제를 열 수 있어요.");
      return;
    }
    running.current = true;
    setBusy(true);
    setError("");
    try {
      const attempts = await analyzeBatch(active.map((draft) => ({ draft })), day);
      showResult({ attempts, children, day, mode: "live" });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function retry() {
    if (running.current || !result) return;
    running.current = true;
    setBusy(true);
    try {
      const attempts = await analyzeBatch(result.attempts, result.day);
      showResult({ ...result, attempts });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const sources = result?.attempts.flatMap((attempt) => "source" in attempt ? [attempt.source] : []) ?? [];
  const failures = result?.attempts.filter((attempt) => "error" in attempt) ?? [];

  return <>
    <header className="site-header">
      <div className="shell header-inner">
        <div className="wordmark"><span className="brand-mark"><Backpack size={20} /></span> 내일 가방</div>
      </div>
    </header>
    <main className="shell">
      <section className="intro" aria-labelledby="page-title">
        <h1 id="page-title">내일 아침, 뭐 챙기지?</h1>
        <p>학교·돌봄·학원 공지를 모아 아이별 준비물과 이번 주 보호자 할 일을 한 장에 담아요.</p>
      </section>
      <div className="example-bar" aria-label="즉시 실행 예제">
        <button type="button" className="primary" onClick={() => runExample(0)} disabled={busy}><BookOpen size={18} /> 예제 즉시 실행</button>
        {bagExamples.slice(1).map((example, index) => <button key={example.name} type="button" className="secondary"
          onClick={() => runExample(index + 1)} disabled={busy}>{example.name}</button>)}
      </div>
      <div className="workspace">
        {result?.mode === "example" && <section className="example-input-panel panel" aria-labelledby="example-input-title">
          <div className="panel-heading"><span className="panel-icon"><FileText size={20} /></span><div>
            <h2 id="example-input-title">예제 공지 {sources.length}장</h2>
            <p>카드를 만든 가상 공지예요.</p>
          </div></div>
          <div className="example-sources">
            {sources.map(({ id, category, notice, recipient }) => <details className="example-source" key={id}>
              <summary><span>{category} · {notice.title}</span>
                {(recipient === "all" || result.children.length > 1) && <small>{recipient === "all" ? "공통 공지" : childNames[Number(recipient)]}</small>}
              </summary>
              <div className="source-text">{notice.sourceText}</div>
            </details>)}
          </div>
          <button type="button" className="secondary" onClick={() => {
            setResult(undefined);
            requestAnimationFrame(() => document.getElementById("input-title")?.focus());
          }}>내 공지 넣기</button>
        </section>}
        <section className="input-panel panel" hidden={result?.mode === "example"} aria-labelledby="input-title">
          <div className="panel-heading"><span className="panel-icon"><FileText size={20} /></span><div>
            <h2 id="input-title" tabIndex={-1}>내 공지 넣기</h2>
            <p>사진과 텍스트를 섞어 최대 5장까지.</p>
          </div></div>
          <form onSubmit={submit}>
            <fieldset disabled={busy}>
              <legend className="sr-only">공지와 아이 정보</legend>
              <div className="child-settings">
                {children.map((child, index) => <label key={index}>{childNames[index]} 학년
                  <select value={child.grade} onChange={(event) => {
                    const grade = event.target.value as Grade;
                    setChildren(children.map((entry, i) => i === index ? { grade } : entry));
                  }}>
                    {grades.map((grade) => <option key={grade} value={grade}>{grade}학년</option>)}
                  </select>
                </label>)}
                <button type="button" className="secondary" onClick={() => {
                  if (children.length === 1) setChildren([...children, { grade: "1" }]);
                  else {
                    setChildren(children.slice(0, 1));
                    setDrafts(drafts.map((draft) => draft.recipient === "1" ? { ...draft, recipient: "all" } : draft));
                  }
                }}>{children.length === 1 ? "둘째 추가" : "둘째 제거"}</button>
              </div>
              <details className="day-details">
                <summary>카드 기준일</summary>
                <input type="date" aria-label="카드 기준일" min="1900-01-02" max="9999-12-24" required value={day}
                  onChange={(event) => setDay(event.target.value)} />
              </details>
              <div className="drafts">
                {drafts.map((draft, index) => <div className="draft" key={draft.id}>
                  <div className="draft-bar">
                    <span>공지 {index + 1}</span>
                    <select aria-label={`공지 ${index + 1} 출처`} value={draft.category}
                      onChange={(event) => changeDraft(draft.id, { category: event.target.value })}>
                      {categories.map((category) => <option key={category}>{category}</option>)}
                    </select>
                    {children.length > 1 && <select aria-label={`공지 ${index + 1} 대상`} value={draft.recipient}
                      onChange={(event) => changeDraft(draft.id, { recipient: event.target.value as Recipient })}>
                      <option value="all">두 아이</option><option value="0">첫째</option><option value="1">둘째</option>
                    </select>}
                    <button type="button" className="quiet" aria-label={`공지 ${index + 1} 삭제`}
                      onClick={() => setDrafts(drafts.filter(({ id }) => id !== draft.id))}><X size={18} /></button>
                  </div>
                  {draft.photo
                    ? <p className="draft-file"><ImagePlus size={17} /> {draft.photo.name}</p>
                    : <textarea aria-label={`공지 ${index + 1} 텍스트`} placeholder="공지 내용을 붙여넣으세요." maxLength={15000}
                      value={draft.text} onChange={(event) => changeDraft(draft.id, { text: event.target.value })} />}
                </div>)}
              </div>
              <div className="input-actions">
                <button type="button" className="secondary" onClick={addText} disabled={drafts.length >= maxNotices}><Plus size={17} /> 텍스트 추가</button>
                <label className="secondary upload-button"><ImagePlus size={17} /> 사진 추가
                  <input type="file" accept="image/png,image/jpeg" multiple onChange={addPhotos} className="sr-only" />
                </label>
              </div>
              <p className="privacy-note"><ShieldCheck size={17} /> 이름과 연락처는 가린 뒤 넣어 주세요.</p>
              <button className="primary analyze" type="submit"><Sparkles size={18} /> {busy ? "공지를 읽고 있어요" : "내일 가방 만들기"}</button>
            </fieldset>
            {error && <p className="form-error" role="alert">{error}</p>}
            {!live && <button type="button" className="secondary example-fallback" onClick={() => runExample(0)}><BookOpen size={17} /> 예제로 보기</button>}
          </form>
        </section>
        {busy && <section className="panel result-panel" aria-busy="true"><h2 role="status">공지를 읽고 있어요</h2>
          <p>각 공지에서 준비물, 마감과 원문 근거를 찾고 있어요.</p>
          {[0, 1, 2].map((index) => <div key={index} className="skeleton"><span /><span /></div>)}
        </section>}
        {result && !busy && <div className="result-panel">
          {failures.length > 0 && <div className="panel error-panel" role="alert">
            <h2 tabIndex={-1} ref={sources.length ? undefined : heading}>{failures.length}장 분석 실패</h2>
            <ul>{failures.map(({ draft, error }) => <li key={draft.id}>{draft.category} · {draft.photo?.name || `공지 ${result.attempts.findIndex((attempt) => attempt.draft.id === draft.id) + 1}`} · {error}</li>)}</ul>
            <button type="button" className="secondary" onClick={retry}>실패한 공지만 다시 분석</button>
            <button type="button" className="secondary example-fallback" onClick={() => runExample(0)}><BookOpen size={17} /> 예제로 보기</button>
          </div>}
          {sources.length > 0 && <BagCard key={result.revision} heading={heading} sources={sources}
            children={result.children} day={result.day} example={result.mode === "example"} failed={failures.length} />}
        </div>}
        {!result && !busy && <aside className="panel preview-panel">
          <div className="paper-stack" aria-hidden="true">
            {categories.slice(0, 3).map((category) => <div className="paper" key={category}><span>{category}</span><i /><i /><i /></div>)}
          </div>
          <div className="preview-card" aria-hidden="true">
            <Backpack size={22} /><strong>내일 아침 가방</strong><p>첫째 · 실내화</p><p>둘째 · 우유팩 3개</p>
          </div>
          <p className="preview-caption">공지 3장을 모으면, 내일 아침 가방 한 장</p>
        </aside>}
      </div>
    </main>
  </>;
}
