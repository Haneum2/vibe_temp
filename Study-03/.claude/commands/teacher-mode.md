---
description: 선생님 모드 통합 명령. 학생 백업 파일 수집 → 성적 비교 → 보충 지도 대상 → (선택) 학생 상세까지 한 번에 실행하고, 원하면 보고서 파일로 저장하고 CSV·PDF로 내보낸다
argument-hint: "[학생 백업 폴더] [학생이름…] [--save] [--export csv|pdf|both] (비우면 ./students)"
allowed-tools: Read, Glob, Write, Bash
---

선생님 모드를 한 번에 실행해 줘.

## 입력
- 인자: "$ARGUMENTS"
- 첫 번째 값이 존재하는 폴더면 학생 백업 폴더로 쓰고, 아니면 폴더는 `./students`이고 그 값부터 학생 이름으로 본다.
- `--save`, `--export`와 그 값을 제외한 나머지 값은 상세히 볼 학생 이름들이다(없으면 상세 단계 생략).
- `--save`가 있으면 마지막에 보고서 파일을 만든다.
- `--export`가 있으면 `--save`가 없어도 보고서를 저장한 뒤 내보낸다. 값이 없으면 `both`.

## 실행 순서
각 단계는 해당 명령 파일을 읽고 그 지시(입력 처리 제외)와 출력 형식을 그대로 따른다. 단계마다 `## 1. 학생 명단`처럼 제목을 붙인다. 학생 데이터는 처음 한 번만 읽고 모든 단계에서 재사용한다.

1. **학생 명단** — `.claude/commands/teacher-collect.md` (폴더)
   - 기록 있는 학생이 0명이면 여기서 멈추고 이유와 다음 할 일만 알려 준다.
2. **성적 비교** — `.claude/commands/teacher-compare.md` (폴더, 모든 방식, 정답률 순)
3. **보충 지도 대상** — `.claude/commands/teacher-weak.md` (폴더, 기준 60%)
4. **학생 상세** — `.claude/commands/teacher-student.md`를 지정한 학생마다 실행. 지정한 학생이 없으면 3단계의 보충 지도 대상 상위 1명만 자동으로 보여 주고(대상이 없으면 생략) 그렇게 골랐다고 한 줄로 알린다.

## 마무리
- 마지막에 `## 종합` 제목 아래 3줄 이내로: 반 전체 정답률과 1위, 반 약점 카테고리, 먼저 챙길 학생.
- `--save`가 있으면 위 출력 전체를 `teacher-report-YYYY-MM-DD.md`(오늘 날짜)로 학생 백업 폴더 안에 저장한다. 같은 이름이 있으면 `-2`, `-3`을 붙여 덮어쓰지 않는다. 저장한 경로를 맨 끝에 한 줄로 알린다.
- `--export`가 있으면 저장한 보고서로 `.claude/commands/export-report.md`의 지시를 따라 CSV·PDF를 만들고, 그 출력 형식(표 하나와 요약 한 줄)을 맨 끝에 붙인다.
- 학생 백업 파일은 절대 수정하지 않는다.
- 개별 단계만 다시 보고 싶으면 `/teacher-collect`, `/teacher-compare`, `/teacher-student`, `/teacher-weak`, 내보내기만 다시 하려면 `/export-report`를 쓰면 된다고 한 줄로 안내한다.
