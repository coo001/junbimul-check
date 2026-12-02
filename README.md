# 내일 가방

학교·돌봄·학원 공지 사진과 텍스트 최대 5장에서 내일 아침 아이별 준비물과 이번 주 보호자 할 일을 모은다. 카드에서 줄마다 원문을 펼치고, 텍스트로 복사하거나 확인한 일정의 캘린더 파일을 받을 수 있다.

## 로컬 실행

Node.js 22 이상에서 실행한다.

```sh
npm --prefix /Users/coo/contest-work/sjcu-ai-service-2/app ci
npm --prefix /Users/coo/contest-work/sjcu-ai-service-2/app run dev
```

브라우저에서 `http://localhost:3000`을 연다. ‘예제 즉시 실행’은 앱에 포함된 가상 공지 3장의 검토된 결과를 보여 준다. 페이지가 열린 후에는 예제 3종 모두 추가 네트워크 요청과 API 키 없이 작동한다.

사용자 공지 분석은 장마다 서버 경로를 호출한다. 서비스에 AI 연결 설정이 없거나 분석이 실패하면 작업 화면에서 ‘예제로 보기’를 열 수 있다. 예제에서 ‘내 공지 넣기’로 돌아오면 편집 중인 입력을 이어서 쓸 수 있다. 서버의 `GEMINI_API_KEY`를 앱 폴더 `.env.local`에서 설정하며 `GEMINI_MODEL`로 기본 모델(`gemini-3.5-flash-lite`)을 바꿀 수 있다. Vercel 프로젝트의 루트 디렉터리는 `app`이다. 사진은 장당 4MB 이하의 PNG·JPG, 텍스트는 장당 최대 15,000자다. 분석에서 일부 공지가 실패하면 입력과 성공분을 유지하고 실패한 공지만 다시 분석할 수 있다.

카드의 기본 기준일은 한국 시간으로 오늘이다. 과거 공지 재현에는 입력 화면의 ‘카드 기준일’을 바꾼다. 원문의 ‘내일’과 같은 표현은 원문에 기준일이 있는 경우에만 계산한다.

## 검증

```sh
npm --prefix /Users/coo/contest-work/sjcu-ai-service-2/app test
npm --prefix /Users/coo/contest-work/sjcu-ai-service-2/app run build
npm --prefix /Users/coo/contest-work/sjcu-ai-service-2/app run accuracy:public
```

공개 공지의 로컬 평가 명령은 로컬 주소 `127.0.0.1:11585`에 llama.cpp OpenAI 호환 서버와 `qwen3-vl:4b-instruct` 별칭을 설정해 실행한다. 서버는 JSON 스키마 응답을 지원해야 한다. 앱의 추출 프롬프트·형식 검증·근거 및 날짜 정규화를 사용한다. [출처와 채점 기준](/Users/coo/contest-work/sjcu-ai-service-2/app/fixtures/public-notices/manifest.json) · [v1 측정 기록 20건](/Users/coo/contest-work/sjcu-ai-service-2/app/fixtures/public-notices/local-results.json)

제출 모델 Gemini의 전체 표본을 측정할 때는 아래 명령을 쓴다. 키는 프로세스 환경의 `GEMINI_API_KEY`에서 읽고 앱과 같은 기본 모델 및 `GEMINI_MODEL` 설정을 적용한다.

```sh
npm --prefix /Users/coo/contest-work/sjcu-ai-service-2/app run eval:gemini
```

공개 발췌 26건, A4 예제 PNG 3장, 기존 합성 10건을 분석한다. 공지별 대상·준비물·마감일 일치 결과와 소요 시간을 `app/fixtures/public-notices/gemini-results.json`에 기록하고, 같은 폴더에 `gemini-results.md` 요약을 쓴다.

## fixtures

- 가상의 학교·돌봄·학원 공지 3장. [인쇄용 공지](/Users/coo/contest-work/sjcu-ai-service-2/app/fixtures/bag-demo/print.html) · [학교 PNG](/Users/coo/contest-work/sjcu-ai-service-2/app/fixtures/bag-demo/school.png) · [돌봄 PNG](/Users/coo/contest-work/sjcu-ai-service-2/app/fixtures/bag-demo/care.png) · [학원 PNG](/Users/coo/contest-work/sjcu-ai-service-2/app/fixtures/bag-demo/academy.png)
- 학교 홈페이지에 공개된 실제 가정통신문 발췌 26건. 그중 8건에 가정에서 준비할 물품이 명시되어 있다. 게시물 URL과 필요한 경우 PDF 첨부 URL, 원문을 대조해 정한 기준 답을 기록했다. [출처와 입력](/Users/coo/contest-work/sjcu-ai-service-2/app/fixtures/public-notices/manifest.json)
- v1 합성 공지 10건은 기존 입력 호환과 회귀 검증에 쓰인다. [목록](/Users/coo/contest-work/sjcu-ai-service-2/app/fixtures/manifest.json) · [기대 출력](/Users/coo/contest-work/sjcu-ai-service-2/app/fixtures/expected) · [로컬 AI 저장 응답](/Users/coo/contest-work/sjcu-ai-service-2/app/fixtures/recorded)
