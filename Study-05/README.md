# Study-05

OpenRouter 무료 모델을 쓰는 웹 앱 두 개. API 키는 이 폴더의 `.env`에 `OPENROUTER_API_KEY=...`로 둔다(git 제외). 키는 서버만 읽고 브라우저로 가지 않는다.

## AI 공감 다이어리
오늘 있었던 일을 한 줄 쓰면 AI가 감정을 분석하고 공감·위로 메시지를 준다. 지난 일기는 브라우저(localStorage)에 저장된다.

- 실행: `python server.py` → http://localhost:8000
- 테스트: `python test_server.py`

## PDF 요약
PDF를 끌어다 놓으면 텍스트를 추출해 AI가 한국어로 요약한다(10MB, 50쪽, 6만 자까지). 명세는 `PRD_pdf.md`.

- 설치: `pip install -r requirements.txt` (pypdf)
- 실행: `python pdf_server.py` → http://localhost:8001
- 테스트: `python test_pdf_server.py`

모델 기본값은 `nvidia/nemotron-3-ultra-550b-a55b:free`. 바꾸려면 환경변수 `DIARY_MODEL` / `PDF_MODEL`.
