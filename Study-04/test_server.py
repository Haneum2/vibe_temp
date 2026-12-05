"""실행: python test_server.py (네트워크 호출 없음)"""
import base64
import os
import tempfile

# 실제 data/app.db를 건드리지 않도록 server를 불러오기 전에 임시 DB를 지정한다
os.environ["APP_DB"] = os.path.join(tempfile.mkdtemp(), "test.db")
os.environ.pop("OPENROUTER_API_KEY", None)  # 키가 없어도 import할 수 있어야 한다(키는 서버 시작 때 읽음)

from server import ApiError, parse_ingredients, validate_image

# 코드블록, 앞뒤 설명, <think> 블록이 붙어 와도 JSON을 꺼낸다
assert parse_ingredients('```json\n{"ingredients":[{"name":"달걀","quantity":"6개"}]}\n```') == [
    {"name": "달걀", "quantity": "6개"}]
assert parse_ingredients('<think>음 {"x":1}</think>찾았어요: {"ingredients":[{"name":" 대파 ","quantity":null}]} 끝') == [
    {"name": "대파", "quantity": None}]
# 이름이 없거나 잘못된 항목은 버리고, 숫자 수량은 문자열로
assert parse_ingredients('{"ingredients":[{"name":""},{"quantity":"1"},"우유",{"name":"두부","quantity":2}]}') == [
    {"name": "두부", "quantity": "2"}]
assert parse_ingredients('{"ingredients":[]}') == []

for bad in ["식재료가 없어요", '{"items":[]}', '{"ingredients":"달걀"}']:
    try:
        parse_ingredients(bad)
        raise AssertionError(f"통과하면 안 됨: {bad}")
    except ValueError:
        pass

png = "data:image/png;base64," + base64.b64encode(b"\x89PNG fake").decode()
validate_image(png)
validate_image("data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff\xe0 fake").decode())
validate_image("data:image/webp;base64," + base64.b64encode(b"RIFF\0\0\0\0WEBPVP8 ").decode())
for bad in [None, "", "data:image/gif;base64,AAAA", "data:image/png;base64,!!!", "data:image/png;base64,",
            "data:image/png;base64," + base64.b64encode(b"GIF89a not png").decode(),  # 실제 바이트가 이미지가 아님
            "data:image/jpeg;base64," + base64.b64encode(b"x" * (5 * 1024 * 1024 + 1)).decode()]:
    try:
        validate_image(bad)
        raise AssertionError(f"통과하면 안 됨: {str(bad)[:40]}")
    except ApiError as e:
        assert e.status == 400

# ---- 2단계 ----
import json

from server import is_owned, parse_recipes, validate_recipe_request

OWNED = {"달걀", "대파", "파"}
assert is_owned("유정란 달걀", OWNED) and is_owned("대파 흰 부분", OWNED) and is_owned("소금", OWNED)
assert not is_owned("파프리카", OWNED)  # 한 글자 '파'는 정확히 같을 때만
assert not is_owned("해물", OWNED) and not is_owned("참기름", OWNED)
assert is_owned("진간장", OWNED) and is_owned("식용유 약간", OWNED) and is_owned("물", OWNED)  # 기본 양념 포함 비교
assert not is_owned("고추", {"고추장"}) and is_owned("고추장 1큰술", {"고추장"})  # 가진 재료가 더 긴 이름을 덮지 않음


def recipe(title, names=("달걀", "소금"), **extra):
    return {"title": title, "minutes": 15, "difficulty": "쉬움", "servings": 2,
            "ingredients": [{"name": n, "amount": "조금"} for n in names],
            "missing": [],  # 모델이 비워 보내도 서버가 다시 계산한다
            "steps": ["굽는다."], **extra}


text = "```json\n" + json.dumps({"recipes": [
    recipe("달걀말이", names=["달걀", "버터", "대파"]),       # 버터만 없음
    recipe("계란국", names=["달걀", "두부", "애호박", "버섯"]),  # 없는 재료 3개 → 버림
    recipe("스크램블", difficulty="아주 쉬움"),                 # 모르는 난이도 → 보통
    recipe(""),                                               # 제목 없음 → 버림
    recipe("달걀찜", steps=[]),                                # 조리 순서 없음 → 버림
    recipe("오믈렛"), recipe("달걀볶음밥"),
]}, ensure_ascii=False) + "\n```"
got = parse_recipes(text, OWNED, exclude=["오믈렛"])
assert [r["title"] for r in got] == ["달걀말이", "스크램블", "달걀볶음밥"], got  # 제외 목록 빼고 최대 3개
assert got[0]["missing"] == ["버터"] and got[1]["missing"] == []
assert got[1]["difficulty"] == "보통"
# 조리 시간 조건을 넘는 레시피, minutes가 Infinity/NaN인 레시피는 뺀다
text = json.dumps({"recipes": [recipe("오래 걸림", minutes=40), recipe("빠름")]}, ensure_ascii=False)
assert [r["title"] for r in parse_recipes(text, OWNED, max_minutes=30)] == ["빠름"]
assert [r["title"] for r in parse_recipes(
    '{"recipes":[%s,%s]}' % (json.dumps(recipe("무한"))[:-1] + ',"minutes":Infinity}',
                             json.dumps(recipe("정상"))), OWNED)] == ["정상"]
for bad in ['{"recipes":[]}', '{"recipes":[{"title":"x"}]}', "레시피 없음"]:
    try:
        parse_recipes(bad, OWNED)
        raise AssertionError(f"통과하면 안 됨: {bad}")
    except ValueError:
        pass

ings, mm, sv, ex = validate_recipe_request(
    {"ingredients": [{"name": " 달걀 ", "quantity": ""}, {"name": ""}, "x"], "maxMinutes": 15, "exclude": ["a", 3]})
assert ings == [{"name": "달걀", "quantity": None}] and mm == 15 and sv == 2 and ex == ["a"]
for bad in [{}, {"ingredients": []}, {"ingredients": [{"name": " "}]},
            {"ingredients": [{"name": "달걀"}], "maxMinutes": 20},
            {"ingredients": [{"name": "달걀"}], "servings": 5},
            {"ingredients": [{"name": "달걀"}], "servings": True}]:
    try:
        validate_recipe_request(bad)
        raise AssertionError(f"통과하면 안 됨: {bad}")
    except ApiError as e:
        assert e.status == 400

# ---- 3단계 ----
import server

# 알레르기: 재료, 제목, 조리 순서 어디에 있든, 동의어(달걀↔계란)로 써도 뺀다
text = json.dumps({"recipes": [
    recipe("계란말이", names=["계란", "소금"]),
    recipe("간장 볶음", names=["대파", "소금"], steps=["달걀물을 붓는다."]),
    recipe("대파 볶음", names=["대파", "소금"]),
]}, ensure_ascii=False)
assert [r["title"] for r in parse_recipes(text, OWNED, banned=["달걀"])] == ["대파 볶음"]
try:
    parse_recipes(json.dumps({"recipes": [recipe("달걀말이")]}, ensure_ascii=False), OWNED, banned=["달걀"])
    raise AssertionError("모두 걸러지면 ValueError여야 함(재시도용)")
except ValueError:
    pass


def expect_error(status, func, *args):
    try:
        func(*args)
    except ApiError as e:
        assert e.status == status, (e.status, e.message)
        return
    raise AssertionError(f"{status} 오류가 나야 함")


server.init_db()
a = server.create_profile({"name": " 엄마 ", "allergies": ["달걀", "달걀", " "], "dislikes": ["오이"]})
assert a["name"] == "엄마" and a["allergies"] == ["달걀"] and a["dislikes"] == ["오이"]
b = server.create_profile({"name": "아빠"})
expect_error(409, server.create_profile, {"name": "엄마"})
expect_error(400, server.create_profile, {"name": ""})
expect_error(400, server.create_profile, {"name": "가" * 21})
expect_error(400, server.create_profile, {"name": "형", "allergies": "달걀"})
expect_error(404, server.get_profile, 999)
expect_error(404, server.get_profile, True)
expect_error(409, server.update_profile, {"name": "아빠"}, str(a["id"]))
assert server.update_profile({"name": "엄마", "allergies": ["땅콩"]}, str(a["id"]))["allergies"] == ["땅콩"]

saved = recipe("대파 볶음", names=["대파", "소금"])
saved["missing"] = ["버터"]
r1 = server.save_recipe({"recipe": saved}, str(a["id"]))
assert r1["recipe"]["missing"] == ["버터"]  # 저장할 때는 받은 missing을 그대로 둔다
expect_error(409, server.save_recipe, {"recipe": saved}, str(a["id"]))  # 같은 프로필에 같은 제목
server.save_recipe({"recipe": saved}, str(b["id"]))                    # 다른 프로필엔 저장 가능
expect_error(400, server.save_recipe, {"recipe": {"title": "x"}}, str(a["id"]))
expect_error(400, server.save_recipe, {"recipe": recipe("긴 레시피", steps=["가" * 300] * 300)}, str(a["id"]))
assert [r["title"] for r in server.list_saved({}, str(a["id"]))["recipes"]] == ["대파 볶음"]
expect_error(404, server.delete_saved, {}, str(b["id"]), str(r1["id"]))  # 남의 레시피는 못 지운다

server.delete_profile({}, str(a["id"]))  # 프로필을 지우면 저장 레시피도 함께 지워진다
with server.closing(server.db()) as conn:
    assert conn.execute("SELECT count(*) FROM saved_recipes WHERE profile_id = ?", (a["id"],)).fetchone()[0] == 0
assert [p["name"] for p in server.list_profiles({})["profiles"]] == ["아빠"]
server.delete_profile({}, str(b["id"]))
assert server.create_profile({"name": "새 사람"})["id"] > b["id"]  # 지운 번호를 다시 쓰지 않는다

# 알레르기를 쉼표 말고 전각 쉼표·、·줄바꿈으로 나눠 써도 단어별로 저장한다
c = server.create_profile({"name": "구분자", "allergies": ["달걀，땅콩、우유\n새우, 게"]})
assert c["allergies"] == ["달걀", "땅콩", "우유", "새우", "게"], c

# id: 정수나 숫자 문자열만, SQLite 범위 밖은 404(500 아님)
for bad in [1.9, "1.9", "-1", "0", "99999999999999999999", 2 ** 63, None]:
    expect_error(404, server.get_profile, bad)
expect_error(404, server.delete_saved, {}, str(c["id"]), "99999999999999999999")

# 지워진 프로필에 저장하면 409가 아니라 404, minutes가 Infinity면 500이 아니라 400
gone = server.create_profile({"name": "지울 사람"})
server.delete_profile({}, str(gone["id"]))
expect_error(404, server.save_recipe, {"recipe": recipe("달걀말이")}, str(gone["id"]))
expect_error(400, server.save_recipe, {"recipe": recipe("무한", minutes=float("inf"))}, str(c["id"]))

# 한 방향 알레르기 묶음: 우유 → 치즈, 계란(→달걀) → 마요네즈. 치즈를 빼도 우유는 그대로
assert {"치즈", "버터"} <= server.expand_synonyms(["우유"]) and "마요네즈" in server.expand_synonyms(["계란"])
assert "우유" not in server.expand_synonyms(["치즈"])

# ---- 모델 호출 (call_openrouter를 가짜로 바꿔 네트워크 없이 검사) ----
real_call = server.call_openrouter
calls = []


def fake_answers(*answers):
    def fake(model, content, **options):
        calls.append((model, content, options))
        return answers[len(calls) - 1]
    calls.clear()
    server.call_openrouter = fake


good = json.dumps({"recipes": [recipe("달걀말이"), recipe("볶음", names=["대파", "땅콩"]), recipe("느린 요리", minutes=40)]},
                  ensure_ascii=False)
fake_answers("이상한 답", good)  # 해석 실패 1회 → 다시 요청해 성공
peanut = server.create_profile({"name": "땅콩 알레르기", "allergies": ["땅콩"]})
got = server.recipes({"ingredients": [{"name": "달걀"}, {"name": "대파"}], "maxMinutes": 30, "profileId": peanut["id"]})
assert len(calls) == 2 and [r["title"] for r in got["recipes"]] == ["달걀말이"]  # 땅콩 알레르기, 40분 요리 제외
prompt = calls[0][1]
assert "땅콩" in prompt and "30분 이내" in prompt and calls[0][2] == {"reasoning": {"enabled": False}}

fake_answers("이상한 답", "또 이상한 답", good)  # 두 번 다 실패하면 502, 세 번째는 부르지 않음
expect_error(502, server.recipes, {"ingredients": [{"name": "달걀"}]})
assert len(calls) == 2

real_monotonic = server.time.monotonic
ticks = iter([0, server.RETRY_LIMIT_SECONDS + 1])
server.time.monotonic = lambda: next(ticks)
fake_answers("이상한 답", good)  # 첫 호출이 너무 오래 걸렸으면 다시 요청하지 않는다
expect_error(502, server.recipes, {"ingredients": [{"name": "달걀"}]})
assert len(calls) == 1
server.time.monotonic = real_monotonic
server.call_openrouter = real_call

# call_openrouter 오류 변환: 연결 끊김은 502, 200 본문 속 429는 429 (urlopen을 가짜로)
import io

real_urlopen = server.urllib.request.urlopen


def fake_urlopen(result):
    def fake(req, timeout):
        if isinstance(result, Exception):
            raise result
        return io.BytesIO(json.dumps(result).encode())
    server.urllib.request.urlopen = fake


fake_urlopen(ConnectionResetError())
expect_error(502, server.call_openrouter, "m", "hi")
fake_urlopen(server.http.client.IncompleteRead(b""))
expect_error(502, server.call_openrouter, "m", "hi")
fake_urlopen({"error": {"code": 429, "message": "rate limited"}})
expect_error(429, server.call_openrouter, "m", "hi")
fake_urlopen({"choices": [{"message": {"content": "답"}}]})
assert server.call_openrouter("m", "hi") == "답"
server.urllib.request.urlopen = real_urlopen

# ---- HTTP 처리 (127.0.0.1 임시 포트, 외부 네트워크 없음) ----
import http.client
import threading


class QuietHandler(server.Handler):
    def log_message(self, *args):
        pass


httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
threading.Thread(target=httpd.serve_forever, daemon=True).start()
port = httpd.server_address[1]


def http_status(method, path, body=None, **headers):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    conn.request(method, path, body=body, headers=headers)
    res = conn.getresponse()
    res.read()
    conn.close()
    return res.status


assert http_status("GET", "/api/profiles") == 200
assert http_status("GET", "/api/profiles", Host="evil.example:80") == 403          # DNS 리바인딩
assert http_status("POST", "/api/profiles", '{"name":"x"}', **{"Content-Type": "text/plain"}) == 415  # CSRF 단순 요청
assert http_status("POST", "/api/profiles", '{"name":"제이슨"}'.encode(), **{"Content-Type": "application/json"}) == 201
assert http_status("POST", "/api/profiles", **{"Content-Type": "application/json", "Content-Length": "-1"}) == 400
assert http_status("POST", "/api/profiles", **{"Content-Type": "application/json", "Content-Length": "abc"}) == 400
httpd.shutdown()

assert server.find_route("DELETE", "/api/profiles/3/recipes/7")[2] == ("3", "7")
expect_error(405, server.find_route, "PATCH", "/api/profiles/3")
expect_error(404, server.find_route, "GET", "/api/profiles/abc")

print("OK")
