# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 위치와 상태
- 이 폴더는 모노레포 `vibe_temp`(바이브 코딩 연습 모음)의 한 프로젝트다. 프로젝트마다 폴더 하나씩이고, 서로 코드를 공유하지 않는다.
- 앱 두 개가 같은 폴더에 독립적으로 있다(코드 공유 없음). 실행·테스트 명령은 `README.md`.
  - 공감 다이어리: `server.py`(8000) + `index.html` + `test_server.py`. Python 표준 라이브러리만.
  - PDF 요약: `pdf_server.py`(8001) + `index_pdf.html` + `test_pdf_server.py`, 명세 `PRD_pdf.md`. 외부 의존성은 pypdf 하나.
- 두 서버 모두 `.env`의 `OPENROUTER_API_KEY`를 읽어 OpenRouter를 대신 호출한다. 키를 브라우저/HTML에 넣지 않는다. 정적 파일은 각 앱의 HTML 하나만 제공한다.
- 모델은 OpenRouter 무료 모델만 쓴다(DeepSeek 무료판이 없음, 유료 호출 금지). `reasoning: {enabled: false}`로 응답이 빨라진다. 무료 모델은 429가 잦다.
- 테스트는 assert 기반이고 네트워크를 쓰지 않는다(모델 호출 함수를 가짜로 바꿔 끼움). 성공 시 `OK`.
- `.claude/agents/`에 서브에이전트가 있다: 범용(product-manager, backend-developer, ai-integration-specialist, frontend-developer, qa-engineer)과 PDF 앱용(product-manager-prd, backend-architect, pdf-*).

## 저장소 관례 (형제 폴더 기준)
- 문서(README, CLAUDE.md, 커밋 메시지)는 한국어로 쓴다. 커밋 메시지는 `Study-05: <변경 내용>` 형식.
- 폴더를 만들거나 크게 바꾸면 상위 `../README.md`의 프로젝트 표에 한 줄 추가한다.
- 폴더 안 `README.md`에 실행 방법을 적는다.
- 형제 프로젝트는 외부 의존성 없이 만드는 편이다(바닐라 JS + 정적 파일, Python 표준 라이브러리, assert/`node --test` 기반 테스트). 참고 예시:
  - `../Study-03/CLAUDE.md`: 정적 웹 앱, 의존성 없는 Node 검증·테스트 스크립트.
  - `../Study-04/CLAUDE.md`: Python 표준 라이브러리 서버 + SQLite + OpenRouter 호출, `.env`로 키 관리.
