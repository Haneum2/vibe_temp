"""실행: python test_server.py (네트워크 호출 없음)"""
import os

os.environ.pop("OPENROUTER_API_KEY", None)

from server import ApiError, PROMPT, parse_diary, validate_text

ok = '{"emotion":"기쁨","emoji":"😊","intensity":4,"message":"좋은 하루였네요."}'
want = {"emotion": "기쁨", "emoji": "😊", "intensity": 4, "message": "좋은 하루였네요."}
assert parse_diary(ok) == want
assert parse_diary("```json\n" + ok + "\n```") == want
assert parse_diary("<think>{x}</think>결과: " + ok + " 끝") == want
# intensity 보정: 범위 밖, 문자열, 소수
assert parse_diary(ok.replace("4", "9"))["intensity"] == 5
assert parse_diary(ok.replace("4", "0"))["intensity"] == 1
assert parse_diary(ok.replace("4", '"3"'))["intensity"] == 3
assert parse_diary(ok.replace("4", "2.6"))["intensity"] == 3

for bad in ["그냥 말", "{}", '{"emotion":"기쁨"}', ok.replace('"emoji":"😊",', ""),
            ok.replace('"좋은 하루였네요."', '""'), ok.replace("4", "null"), ok.replace("4", '"많이"'),
            '["a"]', "{깨진 json}"]:
    try:
        parse_diary(bad)
        raise AssertionError(f"통과하면 안 됨: {bad}")
    except (ValueError, AttributeError):
        pass

assert validate_text({"text": "  오늘 좋았다  "}) == "오늘 좋았다"
assert validate_text({"text": "가" * 500})
for bad in [{}, {"text": ""}, {"text": "  "}, {"text": 5}, {"text": "가" * 501}, {"text": "\ud800"}, [], None]:
    try:
        validate_text(bad)
        raise AssertionError(f"통과하면 안 됨: {bad}")
    except ApiError as e:
        assert e.status == 400

# \uXXXX 이스케이프 본문도 한글 본문과 같게 해석된다(Git Bash curl 400은 셸이 바이트를 바꾼 탓)
import json
assert validate_text(json.loads(rb'{"text":"\uc624\ub298"}')) == "오늘"

assert "109" in PROMPT
print("OK")
