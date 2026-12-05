# Study-04: 냉장고 레시피

냉장고 사진에서 식재료를 인식하고 레시피를 추천하는 웹 앱. 계획은 `PRD_step1~3.md`.

## 화면

### 1. 냉장고 사진 올리기
사진을 고르거나 끌어다 놓으면 미리보기가 나온다.

![사진 올리기 화면](docs/screenshots/1-upload.jpg)

### 2. 찾은 재료 확인
AI가 찾은 재료를 고치거나 추가하고, 조리 시간과 인원을 고른다.

![재료 확인 화면](docs/screenshots/2-ingredients.jpg)

### 3. 추천 레시피
레시피 카드를 펼치면 가진 재료, 사야 할 재료, 조리 순서가 보인다. 프로필을 고르면 레시피를 저장할 수 있다.

![추천 레시피 화면](docs/screenshots/3-recipes.jpg)

> 스크린샷의 사진은 직접 그린 연습용 그림이고, 재료와 레시피는 실제 모델 응답이다.

## 실행
1. `.env.example`을 `.env`로 복사하고 OpenRouter API 키를 넣는다.
2. `python server.py` (Python 3.12, 설치할 패키지 없음)
3. http://localhost:8000 접속

## 테스트
`python test_server.py` (네트워크 호출 없음)
