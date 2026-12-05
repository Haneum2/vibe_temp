---
description: 선생님 모드 보고서(teacher_report.html 또는 teacher-report-*.md)를 읽어 표는 CSV로, 보고서 전체는 PDF로 저장한다
argument-hint: "[보고서 파일] [csv|pdf|both] (비우면 teacher_report.html, both)"
allowed-tools: Read, Write, Glob, Bash
---

선생님 모드 보고서를 CSV나 PDF로 내보내 줘. 원본 보고서는 절대 수정하지 않는다.

## 입력
- 인자: "$ARGUMENTS"
- 첫 번째 값: 보고서 파일 경로. 비어 있으면 현재 폴더의 `teacher_report.html`, 없으면 현재 폴더와 `./students`에서 가장 최근 `teacher-report-*.md`(`/teacher-mode --save`가 만든 파일)를 쓰겠다고 알리고 진행한다. 둘 다 없으면 `/teacher-mode --save`로 보고서를 먼저 만드는 방법과 사용법(`/export-report teacher_report.html pdf`)만 알려 준다.
- 두 번째 값: `csv`, `pdf`, `both` 중 하나. 비우면 `both`. 다른 값이면 사용할 수 있는 값만 알려 준다.
- 확장자가 `.html`/`.htm`/`.md`가 아니면 이유만 알려 준다.

## 출력 파일 공통
- 보고서와 같은 폴더에 `보고서이름.확장자`로 만든다. 같은 이름이 있으면 `-2`, `-3`을 붙여 덮어쓰지 않는다.

## csv
1. 보고서의 표를 모두 찾는다. HTML은 `<table>`, Markdown은 `| … |` 표.
2. 표마다 CSV 파일 하나: `보고서이름-표제목.csv`. 표제목은 표 바로 위의 가장 가까운 제목(`h1~h4` 또는 `#` 제목)이고, 없으면 `표1`, `표2`. 파일 이름에 못 쓰는 문자(`\ / : * ? " < > |`)는 `_`로 바꾼다.
3. 첫 줄은 헤더. 셀은 태그·마크다운 강조(`**`, `` ` ``)를 빼고 보이는 글자만 넣는다. 값에 쉼표·큰따옴표·줄바꿈이 있으면 큰따옴표로 감싸고 안의 `"`는 `""`로 쓴다(RFC 4180).
4. 엑셀에서 한글이 깨지지 않도록 **UTF-8 BOM**을 붙이고 줄바꿈은 CRLF로 쓴다.
5. 🔼🔽⚠️ 같은 표시 기호는 그대로 둔다. 숫자 칸의 `%`, `점` 같은 단위도 그대로 둔다(값을 바꾸지 않는다).
6. 표가 하나도 없으면 CSV는 만들지 않고 그렇게 알린다.

## pdf
1. HTML 보고서는 그대로 쓴다. Markdown 보고서는 스크래치 폴더에 HTML로 바꿔 쓴다: `<meta charset="utf-8">`, 제목·표·목록만 변환, 표에 `border-collapse: collapse; border: 1px solid #999; padding: 4px`, 본문 글꼴 `'Malgun Gothic', sans-serif`.
2. 설치된 Chrome 또는 Edge의 헤드리스 인쇄로 PDF를 만든다(추가 설치 금지).
   - Windows: `"C:/Program Files/Google/Chrome/Application/chrome.exe"` → 없으면 `"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"`
   - macOS: `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`, Linux: `google-chrome` 또는 `chromium`
   - 명령: `브라우저 --headless --disable-gpu --no-pdf-header-footer --print-to-pdf="출력 절대경로.pdf" "file:///HTML 절대경로"`
3. 둘 다 없으면 PDF는 건너뛰고, 보고서 HTML을 브라우저로 열어 [인쇄 → PDF로 저장]하는 방법을 알려 준다.
4. 만든 PDF의 크기가 0바이트면 실패로 보고 출력 메시지를 보여 준다.

## 출력 형식
아래 표 하나와 요약 한 줄만 출력한다.

| 형식 | 파일 | 내용 |
|---|---|---|

요약: [보고서] → CSV N개 · PDF M개 (건너뛴 것과 이유)
