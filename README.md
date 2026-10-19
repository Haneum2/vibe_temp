# 상식 퀴즈

4지선다 상식 퀴즈 웹 앱. 한국사 11문제, 과학·지리·일반상식 각 10문제, 총 41문제(정답당 10점).
게임 방식은 셋 중에서 고른다: 전체 문제(카테고리 순서대로 41문제, 만점 410점), 카테고리별(고른 카테고리만), 스피드 퀴즈(60초 안에 무작위 순서로 최대한 많이).
서버나 빌드 도구 없이 정적 파일(HTML, CSS, 바닐라 JavaScript)로 동작하고, 순위는 게임 방식별로 브라우저 `localStorage`에 상위 10개까지 저장한다.

## 실행

```sh
python3 -m http.server 8000   # Windows에서는 python -m http.server 8000
```

브라우저에서 http://localhost:8000 을 연다. `file://`로 열면 `fetch`와 ES 모듈이 막히므로 꼭 서버로 연다.

조작: 보기를 클릭하거나 숫자키 1~4, 다음/결과 보기는 Enter. 키보드만으로 한 판을 끝까지 할 수 있다.

## 폴더 구조

```
index.html                  한 페이지 앱. js/app.js를 모듈로 불러온다
css/style.css               화면 스타일 (360px 모바일 대응, 대비 4.5:1 이상)
data/questions.json         문제 41개
js/app.js                   진입점. 문제를 불러와 game ↔ ui ↔ storage를 잇는다
js/game.js                  순수 게임 로직: 출제·셔플·채점·시간·순위 정렬 (DOM 없음)
js/ui.js                    화면 렌더링과 이벤트 (게임 규칙 없음)
js/storage.js               순위 저장소: getRanking(mode) / saveEntry(entry, mode) (localStorage)
scripts/validate-questions.js  문제 데이터 검증 (Node)
scripts/test-game.mjs       game.js / storage.js 테스트 (Node 내장 test 러너)
```

`storage.js`의 두 함수는 Promise를 돌려주므로, 나중에 서버 API(`fetch`)로 바꿔도 `app.js`는 고칠 필요가 없다.

## 문제 추가·수정

`data/questions.json`의 각 문제는 이 형식이다.

```json
{
  "id": "science-11",
  "category": "과학",
  "question": "문제 문장",
  "choices": ["보기1", "보기2", "보기3", "보기4"],
  "answerIndex": 0,
  "difficulty": "easy",
  "explanation": "정답 해설 한 줄",
  "source": "근거 출처 이름이나 링크"
}
```

- `category`: `한국사` · `과학` · `지리` · `일반상식` 중 하나. id 접두어는 각각 `history-` · `science-` · `geography-` · `general-`.
- `answerIndex`: 0~3. 화면에서는 보기가 섞이지만 정답 판정은 자동으로 맞춰진다.
- 카테고리별 난이도 수는 검증 스크립트의 `DIFFICULTY_PER_CATEGORY`로 정해진다(지금은 easy 4 · medium 4 · hard 2, 한국사만 medium 5). 문제를 늘리려면 이 기준도 함께 바꿔야 한다.
- 작성 기준(정답 하나, 최상급 표현의 기준, 시점 명시, 교차 검증 등)은 `CLAUDE.md`의 문제 데이터 규칙을 따른다.

고친 뒤에는 반드시 검증한다.

## 검증과 테스트

```sh
node scripts/validate-questions.js   # 문제 데이터 검증, 실패 시 종료 코드 1
node --test scripts/test-game.mjs    # 셔플·채점·카테고리 순서·순위 정렬/동점/10개 제한·저장소
```

## GitHub Pages 배포

정적 파일뿐이라 빌드 없이 그대로 올리면 된다. 경로가 모두 상대 경로라 `https://<사용자>.github.io/<저장소>/` 아래에서도 동작한다.

1. GitHub에서 새 저장소를 만든다 (예: `quiz`, Public).
2. 이 폴더에서 Git 저장소를 만들고 커밋한다.
   ```sh
   git init -b main
   git add .
   git commit -m "상식 퀴즈 첫 배포"
   ```
3. 원격을 연결하고 푸시한다.
   ```sh
   git remote add origin https://github.com/<사용자>/<저장소>.git
   git push -u origin main
   ```
4. 저장소의 **Settings → Pages**에서 Source를 **Deploy from a branch**, Branch를 **main** / **/(root)** 로 두고 Save.
5. 1~2분 뒤 같은 화면 위쪽에 표시되는 주소(`https://<사용자>.github.io/<저장소>/`)로 접속해 확인한다. 이후에는 `main`에 푸시할 때마다 자동으로 다시 배포된다.

참고: 순위는 접속한 사람의 브라우저에만 저장되므로, 배포 사이트에서도 사람마다 순위표가 따로다.
