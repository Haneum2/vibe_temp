# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 제품 요약
- 4지선다 상식 퀴즈. 카테고리 4개(한국사, 과학, 지리, 일반상식), 총 41문제(한국사 11, 나머지 10).
- 게임 방식은 시작 화면에서 고른다. 방식 목록은 `js/game.js`의 `MODES`.
  - 전체 문제: 41문제 전체를 카테고리 순서(한국사 → 과학 → 지리 → 일반상식)대로 진행. 만점 410점.
  - 카테고리별: 고른 카테고리 문제만 진행.
  - 스피드 퀴즈: 60초(`SPEED_SECONDS`) 안에 전체 문제를 무작위 순서로, 해설 없이 바로 다음 문제. 만점 없음.
- 정답 1문제당 10점. 순위는 방식(카테고리별은 카테고리마다)별로 따로 저장한다.
- 서버 없이 정적 파일(HTML, CSS, 바닐라 JavaScript)로 동작. 프레임워크·빌드 도구·npm 의존성 금지.

## 명령어
- 로컬 실행: `python3 -m http.server 8000` (Windows는 `python -m http.server 8000`) 후 http://localhost:8000. `file://`로 열면 `fetch`/ES 모듈이 안 된다.
- 문제 검증: `node scripts/validate-questions.js` (실패 시 종료 코드 1). `data/questions.json`을 고칠 때마다 실행한다.
- 게임 로직 테스트: `node --test scripts/test-game.mjs` (Node 내장 test 러너, 의존성 없음). 린터는 없다.

## 구조
- `index.html`이 `js/app.js`를 `type="module"`로 불러온다.
- `js/app.js`: 진입점. `data/questions.json`을 `fetch`해서 게임을 시작한다.
- `js/game.js`: 게임 상태와 규칙(진행 순서, 채점). DOM에 손대지 않는다.
- `js/ui.js`: DOM 렌더링과 이벤트. 게임 규칙을 넣지 않는다.
- `js/storage.js`: `localStorage` 읽기/쓰기만 담당. 접근이 실패할 수 있으니 try/catch로 감싼다.
- `scripts/validate-questions.js`: Node 전용(CommonJS). 브라우저 코드에서 import하지 않는다.

## 코드 규칙
- 바닐라 JS, ES 모듈(`import`/`export`). 전역 변수 금지.
- 함수는 짧게, 한 가지 일만 한다.

## 문제 데이터 규칙 (`data/questions.json`)
- 형식: `{ id, category, question, choices(4개), answerIndex(0~3), difficulty(easy|medium|hard), explanation, source }`
- id는 `history-01`, `science-01`, `geography-01`, `general-01` 형식.
- 카테고리마다 난이도 easy 4, medium 4, hard 2. 한국사만 medium 5 (검증 스크립트의 `DIFFICULTY_PER_CATEGORY`가 확인한다).
- 정답은 하나만. 시간이 지나면 바뀌는 정보(현직 인물, 인구, 순위 등)는 금지.
- 보기 길이와 문체를 비슷하게 맞추고, '모두 정답'·'해당 없음' 보기는 금지.
- `source`에는 근거를 확인할 수 있는 출처 이름이나 링크를 적는다.
- 정답 위치(answerIndex)가 한쪽으로 몰리지 않게 섞는다.

퀴즈 문제 교차 검증 가이드라인

모든 문제 작성 시 확인 사항
1. 정답이 하나뿐인가?
	- 다른 해석 가능 시 조건 명시 (예: 면적 기준, 2024년 기준)
2. 최상급 표현에 기준이 있는가?
	- '가장 큰', '최초의' 등 표현에 측정 기준 명시
3. 시간과 범위가 명확한가?
	- 변할 수 있는 정보는 시점 명시
	- 지리적, 분류적 범위 한정
4. 교차 검증했는가?
	- 의심스러운 정보는 2개 이상 출처 확인
	- 논란 있는 내용은 주류 학설 기준
