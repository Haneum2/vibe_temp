# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 위치와 상태
- 이 폴더는 모노레포 `vibe_temp`(바이브 코딩 연습 모음)의 한 프로젝트다. 프로젝트마다 폴더 하나씩이고, 서로 코드를 공유하지 않는다.
- 냉장고 사진 → 식재료 인식 → 레시피 추천 웹 앱. 단계별 요구사항은 `PRD_step1.md`(구현됨), `PRD_step2.md`(구현됨), `PRD_step3.md`(구현됨).
- 레시피 요청은 `reasoning={"enabled": False}`로 모델의 추론을 끈다. 켜면 85초 안팎이 걸려 120초 타임아웃에 가깝다.
- 레시피의 `missing`(사야 할 재료)은 모델 답을 쓰지 않고 서버의 `is_owned`가 가진 재료와 비교해 다시 계산한다. 모델이 버터·참기름을 기본 양념으로 넘기는 일이 있었다.

## 명령어
- 실행: `python server.py` → http://localhost:8000
- 테스트: `python test_server.py` (assert 기반, 네트워크 호출 없음, 성공 시 `OK`)

## 구조
- Python 표준 라이브러리만 쓴다(외부 패키지 금지). 프런트는 바닐라 JS, 빌드 도구 없음.
- `server.py`: `static/`을 정적 파일로 제공하고 `/api/*`를 처리한다. OpenRouter 호출은 `call_openrouter`, 모델 답변 해석과 1회 재시도는 `ask_parsed`로 공통 처리한다.
- API는 `ROUTES` 목록에 (메서드, 경로 정규식, 함수, 성공 코드)로 등록한다. 함수는 `(payload, *경로 인자)`를 받는다.
- 저장소는 SQLite `data/app.db`(git 제외, 서버 시작 때 `init_db`가 만든다). 테스트는 `APP_DB` 환경변수로 임시 DB를 쓴다. 연결은 `db()`로만 열어야 `PRAGMA foreign_keys`가 켜진다.
- 프로필의 알레르기·못 먹는 재료는 프롬프트에 넣고, `contains_banned`가 결과를 한 번 더 걸러낸다(동의어는 `SYNONYMS`).
- 오류는 `ApiError(status, 한국어 메시지)`로 던지면 `{ "error": ... }` JSON으로 응답된다.
- `static/` 밖의 파일(`.env`, `server.py`)은 브라우저에서 열리지 않는다. 정적 파일 루트를 바꾸지 않는다.
- 화면에 넣는 값은 `textContent`로 넣는다(`innerHTML` 금지).

## 사용 모델 (OpenRouter, 둘 다 `POST https://openrouter.ai/api/v1/chat/completions`)
- 텍스트: `nvidia/nemotron-3-ultra-550b-a55b:free`
- 이미지(냉장고 사진 속 식재료 인식): `nvidia/nemotron-3.5-super-vl:free`. 이미지는 `content`에 `{"type":"image_url","image_url":{"url":"data:image/png;base64,..."}}`로 넣는다.
- 쓰지 않는 모델과 이유:
  - `google/gemma-4-*:free`: 무료 사용량이 자주 막힌다(429).
  - `perplexity/pplx-decider-*`: 미리 정한 질문에만 답하는 결정 모델이라 식재료 목록을 자유롭게 받을 수 없다.
  - `particle-ai/particle-1:free`: 답에 생각 과정과 깨진 글자가 섞여 나온다.

## 저장소 관례 (형제 폴더 기준)
- 문서(README, CLAUDE.md, 커밋 메시지)는 한국어로 쓴다. 커밋 메시지는 `Study-04: <변경 내용>` 형식.
- 폴더를 만들거나 크게 바꾸면 상위 `../README.md`의 프로젝트 표에 한 줄 추가한다.
- 폴더 안 `README.md`에 실행 방법을 적는다.
- 참고 예시: `../Study-03/CLAUDE.md` (정적 웹 앱, 의존성 없는 Node 검증·테스트 스크립트).

## 비밀값
- `.env`는 커밋하지 않는다(`.gitignore`에 있음). 형식은 `.env.example` 참고. 키는 코드에 하드코딩하지 말고 환경변수로 읽는다.
- 키 값을 출력·로그·에러 메시지에 남기지 않는다. 브라우저(프런트엔드) 코드에 넣으면 노출되므로 서버나 스크립트에서만 쓴다.
- 현재 키는 무료 티어: 크레딧 한도 $0이라 `:free` 모델만 호출 가능, 무료 모델 하루 50회. 만료 2027-01-04.
- 키 상태 확인(비용 없음): `curl https://openrouter.ai/api/v1/key -H "Authorization: Bearer $OPENROUTER_API_KEY"`
