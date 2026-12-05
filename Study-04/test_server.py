"""실행: python test_server.py (네트워크 호출 없음)"""
import base64
import os
import tempfile

# 실제 data/app.db를 건드리지 않도록 server를 불러오기 전에 임시 DB를 지정한다
os.environ["APP_DB"] = os.path.join(tempfile.mkdtemp(), "test.db")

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
for bad in [None, "", "data:image/gif;base64,AAAA", "data:image/png;base64,!!!", "data:image/png;base64,",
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

assert server.find_route("DELETE", "/api/profiles/3/recipes/7")[2] == ("3", "7")
expect_error(405, server.find_route, "PATCH", "/api/profiles/3")
expect_error(404, server.find_route, "GET", "/api/profiles/abc")

print("OK")
