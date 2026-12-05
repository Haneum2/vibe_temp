# PRD 3단계: 사용자 프로필과 레시피 저장

## 목표
사용자가 프로필을 만들고, 마음에 드는 레시피를 프로필에 저장해 다시 볼 수 있게 한다. 프로필의 알레르기 정보는 레시피 추천에 반영한다.
전제: 1·2단계 구조를 그대로 쓰고, 저장소는 Python 표준 라이브러리 `sqlite3`를 쓴다(파일: `data/app.db`, git에 넣지 않는다).

## 범위 결정
- 이 앱은 한 컴퓨터에서 가족끼리 쓰는 로컬 앱으로 본다. 그래서 **로그인과 비밀번호 없이** 프로필을 골라서 쓴다(넷플릭스 프로필 선택처럼).
- 인터넷에 공개하려면 로그인이 꼭 필요하다. 이 경우는 이번 범위가 아니다.

## 사용 흐름
1. 첫 화면에서 프로필을 고르거나 "새 프로필"을 만든다(이름, 알레르기, 못 먹는 재료).
2. 고른 프로필은 브라우저 `localStorage`에 기억해 다음 방문 때 자동으로 선택한다.
3. 레시피 상세 화면의 "저장" 버튼으로 레시피를 프로필에 저장한다.
4. "내 레시피" 화면에서 저장한 레시피 목록을 보고, 열어 보고, 지운다.

## 기능 요구사항
| ID | 요구사항 |
|---|---|
| F3-1 | 프로필 만들기: 이름(필수, 1~20자, 중복 불가), 알레르기(여러 개), 못 먹는 재료(여러 개). |
| F3-2 | 프로필 목록 보기, 수정, 삭제. 삭제하면 그 프로필의 저장 레시피도 함께 지운다. 삭제 전에 확인 창을 띄운다. |
| F3-3 | 레시피 저장: 2단계 레시피 JSON을 그대로 저장한다. 같은 프로필에 같은 제목이 있으면 "이미 저장된 레시피예요"를 보여 준다. |
| F3-4 | 2단계 `/api/recipes` 요청에 `profileId`를 받는다. 서버가 그 프로필의 알레르기와 못 먹는 재료를 프롬프트에 넣는다. 응답 레시피의 재료에 해당 항목이 있으면 서버가 그 레시피를 빼고 결과를 준다. |
| F3-5 | 내 레시피: 저장한 날짜 최신순 목록, 상세 보기, 삭제. |

## 데이터 구조 (SQLite)
```sql
CREATE TABLE profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,  -- 지운 번호를 다시 쓰지 않는다(브라우저가 기억한 id가 남의 프로필을 가리키지 않게)
  name TEXT NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 20),
  allergies TEXT NOT NULL DEFAULT '[]',   -- JSON 배열
  dislikes TEXT NOT NULL DEFAULT '[]',    -- JSON 배열
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE saved_recipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,  -- 지운 번호를 다시 쓰지 않는다(브라우저가 기억한 id가 남의 프로필을 가리키지 않게)
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  recipe TEXT NOT NULL,                   -- 2단계 레시피 JSON
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (profile_id, title)
);
```
- 연결할 때마다 `PRAGMA foreign_keys = ON`을 실행한다(SQLite 기본값은 꺼짐이라 CASCADE가 동작하지 않는다).
- SQL은 항상 `?` 자리표시자로 값을 넣는다. 문자열을 이어 붙여 SQL을 만들지 않는다.

## API 명세
| 메서드와 경로 | 요청 | 성공 응답 |
|---|---|---|
| `GET /api/profiles` | - | `{ "profiles": [ { "id", "name", "allergies", "dislikes" } ] }` |
| `POST /api/profiles` | `{ "name", "allergies": [], "dislikes": [] }` | 201, 만든 프로필 |
| `PUT /api/profiles/{id}` | 위와 같음 | 200, 고친 프로필 |
| `DELETE /api/profiles/{id}` | - | 204 |
| `GET /api/profiles/{id}/recipes` | - | `{ "recipes": [ { "id", "title", "recipe", "createdAt" } ] }` |
| `POST /api/profiles/{id}/recipes` | `{ "recipe": <2단계 레시피 객체> }` | 201 |
| `DELETE /api/profiles/{id}/recipes/{recipeId}` | - | 204 |

- 오류: 입력 오류 400, 없는 프로필이나 레시피 404, 이름이나 제목 중복 409. 본문은 `{ "error": "<한국어 메시지>" }`.
- 저장할 레시피 JSON은 2단계 서버 검증과 같은 규칙으로 검사하고, 64KB를 넘으면 거절한다.

## 화면 표시
- 사용자가 입력한 값(프로필 이름, 재료)과 모델이 만든 값(레시피 문구)은 `textContent`로 넣는다. `innerHTML`에 그대로 넣지 않는다.

## 완료 기준
- 프로필 2개를 만들고 각자 레시피를 저장했을 때 서로의 목록에 섞이지 않는다.
- 서버를 껐다 켜도 프로필과 저장 레시피가 남아 있다.
- 프로필을 지우면 저장 레시피도 함께 지워진다.
- "달걀" 알레르기 프로필로 추천받으면 달걀이 들어간 레시피가 나오지 않는다.

## 범위 밖
- 로그인과 비밀번호, 여러 기기 간 동기화, 레시피 공유, 평점과 메모
