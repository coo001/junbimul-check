import { normalizeNotice } from "./notice";
import type { Child, Recipient, Source } from "./bag";
import type { RawNotice } from "./schema";

const school = `모눈빛초등학교 · 학년별 겨울 현장학습 안내
가정통신문 제2026-127호
공지일: 2026년 12월 10일

학부모님 안녕하십니까. 겨울을 맞아 교실에서 배운 내용을 직접 살펴보는 학년별 현장학습을 운영합니다. 학년마다 활동 장소의 바닥과 이동 동선이 다릅니다. 아래 표에서 자녀의 학년에 해당하는 항목을 살펴봐 주시기 바랍니다.

1. 활동 개요
대상: 2학년, 4학년
활동일: 2026년 12월 11일 금요일
활동: 2학년 실내 전시 관람 · 4학년 야외 관찰 활동
귀가: 평소 금요일과 같음

2. 학년별 준비물과 복장
학년 | 지참일 | 준비물과 착용 안내
2학년 | 12월 11일 | 실내화
4학년 | 12월 11일 | 운동화 착용
관람 활동이 끝나면 교실로 돌아와 배운 내용을 정리합니다. 날씨에 따라 이동 동선이 바뀔 수 있으며 변경 사항은 교실에서 안내합니다.

현장학습 안내 확인란
활동 안내와 학년별 준비물을 확인했습니다. □
가정 보관용입니다. 학교에 별도로 회신할 필요가 없습니다.
촬영용 가상 공지 · 가상 기관`;

const care = `포근결 돌봄교실 · 우유팩으로 만드는 겨울 동네
돌봄 소식 제2026-041호
공지일: 2026년 12월 9일

학부모님 안녕하십니까. 이번 돌봄 만들기 시간에는 다 쓴 우유팩을 작은 집으로 꾸미고, 친구들의 집을 모아 겨울 동네를 만듭니다. 아이가 평소 버리던 종이 용기의 쓰임을 다시 생각할 수 있도록 가정에서 함께 준비해 주세요.

1. 활동 개요
대상: 1학년 돌봄 참여 학생
활동일: 2026년 12월 11일 금요일
장소: 돌봄교실
귀가: 기존 신청한 귀가 시간과 동일

2. 가정에서 가져올 재료
12월 11일에는 깨끗한 우유팩 3개를 가져오세요. 가져오기 전날에 우유팩을 씻어 물기를 빼고 미리 모아 주세요.
구분 | 준비 장소 | 사용 방법
꾸미기 도구 | 돌봄교실에서 제공 | 활동 시간에 나누어 사용
완성 작품 | 돌봄교실 책장 | 일주일간 함께 전시

가정 보관용 활동 확인란
만들기 활동과 우유팩 지참 안내를 확인했습니다. □
활동 참여를 위한 별도 회신은 필요하지 않습니다.
촬영용 가상 공지 · 가상 기관`;

const academy = `종이별 배움학원 · 겨울 공개수업과 보충수업 안내
수업 안내 제2026-058호
공지일: 2026년 12월 10일

보호자님 안녕하세요. 정규 수업을 참관할 수 있는 공개수업을 마련했습니다. 보호자 대기 공간과 수업 진행 순서는 아래에서 확인하실 수 있습니다. 정규 시간에 참관하기 어려운 가정을 위해 보충수업 신청도 함께 받습니다.

1. 공개수업 개요
운영일: 2026년 12월 17일 목요일
운영: 평소 수업 시간에 진행
참관 장소: 학원 강의실 뒤편
비치 자료: 활동지는 학원에서 제공

2. 보호자 확인과 보충수업 신청
12월 11일까지 보호자가 공개수업 동의서에 서명해 주세요.
보충수업 신청은 다음 주 화요일 또는 수요일까지입니다.
수업 시작 전에는 복도 대기 공간을 이용해 주세요. 보충수업의 시작 시각은 신청 확인 후 안내합니다.

공개수업 보호자 동의서
공개수업 참관에 동의합니다. □
보호자 서명 __________________________________
촬영용 가상 공지 · 가상 기관`;

function exampleSource(id: number, category: string, recipient: Recipient, sourceText: string, grades: RawNotice["grades"], items: RawNotice["items"]): Source {
  const title = sourceText.split("\n")[0].split(" · ")[1];
  return { id, category, recipient, notice: normalizeNotice({ title, grades, sourceText, items }) };
}

const schoolSource = exampleSource(1, "학교", "0", school, ["2", "4"], [
  { kind: "supply", grades: ["2"], label: "실내화", evidence: "2학년 | 12월 11일 | 실내화", dateText: "12월 11일", timeText: "" },
  { kind: "supply", grades: ["4"], label: "운동화", evidence: "4학년 | 12월 11일 | 운동화 착용", dateText: "12월 11일", timeText: "" },
]);
const careSource = exampleSource(2, "돌봄", "1", care, ["1"], [
  { kind: "supply", grades: ["1"], label: "우유팩 3개", evidence: "12월 11일에는 깨끗한 우유팩 3개를 가져오세요.", dateText: "12월 11일", timeText: "" },
  { kind: "condition", grades: ["1"], label: "우유팩을 씻어 미리 모으기", evidence: "12월 11일에는 깨끗한 우유팩 3개를 가져오세요. 가져오기 전날에 우유팩을 씻어 물기를 빼고 미리 모아 주세요.", dateText: "12월 11일", timeText: "" },
]);
const academySource = exampleSource(3, "학원", "all", academy, [], [
  { kind: "reply", grades: [], label: "공개수업 동의서 서명", evidence: "12월 11일까지 보호자가 공개수업 동의서에 서명해 주세요.", dateText: "12월 11일", timeText: "" },
  { kind: "reply", grades: [], label: "보충수업 신청", evidence: "보충수업 신청은 다음 주 화요일 또는 수요일까지입니다.", dateText: "다음 주 화요일 또는 수요일", timeText: "" },
]);

export const exampleDay = "2026-12-10";
export const bagExamples: { name: string; children: Child[]; sources: Source[] }[] = [
  { name: "두 아이 · 공지 3장", children: [{ grade: "2" }, { grade: "1" }], sources: [schoolSource, careSource, academySource] },
  { name: "한 아이 · 학교 1장", children: [{ grade: "2" }], sources: [schoolSource] },
  { name: "날짜가 모호한 공지", children: [{ grade: "2" }], sources: [academySource] },
];
