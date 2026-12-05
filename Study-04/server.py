"""냉장고 식재료 인식 서버. 실행: python server.py → http://localhost:8000"""
import base64
import binascii
import http.client
import json
import math
import os
import re
import sqlite3
import time
import urllib.error
from contextlib import closing
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).parent
VISION_MODEL = "nvidia/nemotron-3.5-super-vl:free"
TEXT_MODEL = "nvidia/nemotron-3-ultra-550b-a55b:free"
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_BODY_BYTES = MAX_IMAGE_BYTES * 4 // 3 + 1024  # base64는 원본보다 약 4/3배 크다
IMAGE_PREFIX = re.compile(r"^data:image/(jpeg|png|webp);base64,")

RECOGNIZE_PROMPT = """이 냉장고 사진에 보이는 식재료를 모두 찾아 줘.
아래 JSON 형식으로만 답하고 다른 말은 쓰지 마.
{"ingredients":[{"name":"달걀","quantity":"6개"}]}
- name은 한국어 식재료 이름.
- quantity는 보이는 양(예: "6개", "1팩", "반 통"). 알 수 없으면 null.
- 용기, 선반, 포장재 같은 음식이 아닌 물건은 넣지 마.
- 식재료가 없으면 {"ingredients":[]}."""


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


def load_api_key():
    key = os.environ.get("OPENROUTER_API_KEY")
    env = ROOT / ".env"
    if not key and env.exists():
        for line in env.read_text(encoding="utf-8-sig").splitlines():
            name, _, value = line.partition("=")
            if name.strip() == "OPENROUTER_API_KEY":
                key = value.strip().strip("'\"")
    if not key:
        raise SystemExit(".env에 OPENROUTER_API_KEY가 없습니다. .env.example을 참고하세요.")
    return key


API_KEY = None  # 서버 시작 때 읽는다(테스트는 키 없이 import할 수 있게)
RETRY_LIMIT_SECONDS = 60  # 첫 호출이 이보다 오래 걸렸으면 재시도하지 않는다(재시도 1회 + 소켓 120초 ≤ 프런트 180초)


def call_openrouter(model, content, **options):
    """모델 답변 문자열을 돌려준다. 실패하면 ApiError. options는 요청 본문에 그대로 붙는다."""
    body = json.dumps({"model": model, "messages": [{"role": "user", "content": content}], **options}).encode()
    req = urllib.request.Request(OPENROUTER_URL, body, {
        "Authorization": f"Bearer {API_KEY}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=120) as res:
            data = json.load(res)
        if isinstance(data, dict) and isinstance(data.get("error"), dict) and data["error"].get("code") == 429:
            raise ApiError(429, "지금 사용량이 많아요. 잠시 뒤 다시 시도해 주세요.")
        return data["choices"][0]["message"]["content"] or ""
    except urllib.error.HTTPError as e:
        print(f"OpenRouter HTTP {e.code}: {e.read()[:300]!r}")
        if e.code == 429:
            raise ApiError(429, "지금 사용량이 많아요. 잠시 뒤 다시 시도해 주세요.")
        raise ApiError(502, "분석에 실패했어요. 다시 시도해 주세요.")
    except (OSError, http.client.HTTPException, KeyError, IndexError, TypeError, ValueError) as e:
        print(f"OpenRouter 호출 실패: {e!r}")
        raise ApiError(502, "분석에 실패했어요. 다시 시도해 주세요.")


def extract_json(text):
    """모델 답변에서 JSON 객체를 꺼낸다. 코드블록이나 앞뒤 설명이 붙어 와도 처리한다."""
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S)
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end < start:
        raise ValueError("JSON 없음")
    return json.loads(text[start:end + 1])


def parse_ingredients(text):
    """모델 답변 → [{"name", "quantity"}]. 형식이 틀리면 ValueError."""
    items = extract_json(text).get("ingredients")
    if not isinstance(items, list):
        raise ValueError("ingredients가 배열이 아님")
    result = []
    for item in items:
        if not isinstance(item, dict) or not isinstance(item.get("name"), str) or not item["name"].strip():
            continue
        qty = item.get("quantity")
        result.append({"name": item["name"].strip()[:30],
                       "quantity": str(qty).strip()[:30] if qty not in (None, "") else None})
    return result


def validate_image(image):
    if not isinstance(image, str) or not IMAGE_PREFIX.match(image):
        raise ApiError(400, "이미지를 다시 선택해 주세요.")
    try:
        raw = base64.b64decode(image.split(",", 1)[1], validate=True)
    except (binascii.Error, ValueError):
        raise ApiError(400, "이미지를 다시 선택해 주세요.")
    if not raw or len(raw) > MAX_IMAGE_BYTES:
        raise ApiError(400, "이미지를 다시 선택해 주세요.")
    # 이름만 이미지인 파일을 막는다: JPEG, PNG, WebP 매직 바이트
    if not (raw.startswith((b"\xff\xd8\xff", b"\x89PNG")) or (raw[:4] == b"RIFF" and raw[8:12] == b"WEBP")):
        raise ApiError(400, "이미지를 다시 선택해 주세요.")


def ask_parsed(model, content, parse, **options):
    """모델을 불러 parse(답변)을 돌려준다. 해석에 실패하면 1회만 다시 요청한다.
    첫 호출이 RETRY_LIMIT_SECONDS보다 오래 걸렸으면 다시 요청하지 않는다(전체 대기 시간 상한)."""
    start = time.monotonic()
    for attempt in range(2):
        answer = call_openrouter(model, content, **options)
        try:
            return parse(answer)
        except (ValueError, AttributeError, TypeError) as e:
            print(f"응답 해석 실패({attempt + 1}회): {e}; 답변 앞부분: {answer[:200]!r}")
        if time.monotonic() - start > RETRY_LIMIT_SECONDS:
            break
    raise ApiError(502, "분석에 실패했어요. 다시 시도해 주세요.")


def recognize(payload):
    image = payload.get("image")
    validate_image(image)
    content = [{"type": "text", "text": RECOGNIZE_PROMPT},
               {"type": "image_url", "image_url": {"url": image}}]
    return {"ingredients": ask_parsed(VISION_MODEL, content, parse_ingredients)}


# ---- 2단계: 레시피 ----

DIFFICULTIES = ("쉬움", "보통", "어려움")
MAX_MISSING = 2
BASIC_SEASONINGS = {"소금", "설탕", "간장", "식용유", "물"}  # 있다고 보는 기본 양념 (PRD F2-3)
WORD_SEPARATORS = re.compile(r"[,，、\n]+")  # 알레르기 입력 구분자. 공백은 '땅콩 버터' 같은 이름 때문에 쓰지 않는다


def clean_text(value, limit=30):
    return value.strip()[:limit] if isinstance(value, str) else ""


def validate_recipe_request(payload):
    """요청을 검사해 (재료, 최대 조리 시간, 인원, 제외할 요리) 를 돌려준다."""
    items = payload.get("ingredients")
    if not isinstance(items, list):
        raise ApiError(400, "재료를 하나 이상 입력해 주세요.")
    ingredients = []
    for item in items[:50]:
        if not isinstance(item, dict) or not clean_text(item.get("name")):
            continue
        ingredients.append({"name": clean_text(item["name"]),
                            "quantity": clean_text(item.get("quantity")) or None})
    if not ingredients:
        raise ApiError(400, "재료를 하나 이상 입력해 주세요.")

    max_minutes = payload.get("maxMinutes")
    if max_minutes not in (None, 15, 30):
        raise ApiError(400, "조리 시간 조건이 잘못됐어요.")
    servings = payload.get("servings", 2)
    if not isinstance(servings, int) or isinstance(servings, bool) or not 1 <= servings <= 4:
        raise ApiError(400, "인원 수는 1~4명 중에서 골라 주세요.")
    exclude = payload.get("exclude") or []
    if not isinstance(exclude, list):
        raise ApiError(400, "요청 형식이 잘못됐어요.")
    exclude = [t for t in (clean_text(x, 50) for x in exclude[:30]) if t]
    return ingredients, max_minutes, servings, exclude


def build_recipe_prompt(ingredients, max_minutes, servings, exclude, banned=()):
    have = ", ".join(f"{i['name']}({i['quantity']})" if i["quantity"] else i["name"] for i in ingredients)
    lines = [
        "너는 한국 가정 요리 전문가야. 아래 재료로 만들 수 있는 레시피 3개를 추천해 줘.",
        f"가진 재료: {have}",
        f"인원: {servings}인분",
        "규칙:",
        "- 가진 재료를 최대한 활용해.",
        f"- 가진 재료에 없는 재료는 레시피마다 {MAX_MISSING}개 이하로만 쓰고 missing에 이름을 적어.",
        f"- 기본 양념({', '.join(sorted(BASIC_SEASONINGS))})만 있다고 봐. 버터, 참기름, 후추 등 그 밖의 재료는 없는 재료야.",
        "- ingredients에는 기본 양념을 포함해 레시피에 쓰는 재료를 모두 적어.",
        "- 조리 순서는 한 단계에 한 문장으로 구체적으로 써.",
    ]
    if max_minutes:
        lines.append(f"- 조리 시간은 {max_minutes}분 이내.")
    if exclude:
        lines.append(f"- 다음 요리는 이미 추천했으니 빼: {', '.join(exclude)}")
    if banned:
        lines.append(f"- 알레르기나 못 먹는 재료라서 절대 쓰지 마(이 재료가 들어간 가공품과 소스도 금지): "
                     f"{', '.join(sorted(expand_synonyms(banned)))}. 가진 재료에 있어도 쓰지 마.")
    lines.append("""아래 JSON 형식으로만 답하고 다른 말은 쓰지 마.
{"recipes":[{"title":"요리 이름","minutes":15,"difficulty":"쉬움","servings":2,
"ingredients":[{"name":"달걀","amount":"3개"}],"missing":[],"steps":["첫 단계","둘째 단계"]}]}
difficulty는 쉬움, 보통, 어려움 중 하나.""")
    return "\n".join(lines)


def is_owned(name, owned):
    """가진 재료나 기본 양념인가.
    레시피 재료 이름이 가진 재료를 포함하면('유정란 달걀' ⊃ '달걀') 같다고 본다. 반대 방향은 아니다
    (가진 '고추장'이 '고추'를 덮지 않게). 가진 재료가 한 글자면('파'와 '파프리카') 정확히 같아야 한다.
    기본 양념도 포함 비교('진간장', '식용유 약간')지만 '물'은 '해물' 때문에 정확히 같아야 한다.
    ponytail: 글자 비교라 '계란'과 '달걀' 같은 동의어는 못 잡는다. 자주 틀리면 동의어 표를 추가."""
    if name in owned or name == "물":
        return True
    if any(s in name for s in BASIC_SEASONINGS - {"물"}):
        return True
    return any(len(o) >= 2 and o in name for o in owned)


def clean_recipe(r, owned=None):
    """레시피 하나를 검사해 정리한다. 쓸 수 없으면 None.
    owned를 주면 missing을 모델 답 대신 가진 재료와 비교해 다시 계산한다(추천할 때).
    owned가 None이면 받은 missing을 그대로 정리한다(저장할 때)."""
    if not isinstance(r, dict):
        return None
    title = clean_text(r.get("title"), 50)
    minutes = r.get("minutes")
    items = r.get("ingredients")
    steps = r.get("steps")
    if not title or not isinstance(minutes, (int, float)) or isinstance(minutes, bool) \
            or not math.isfinite(minutes) or minutes <= 0:
        return None
    if not isinstance(items, list) or not isinstance(steps, list):
        return None
    ingredients = [{"name": clean_text(i.get("name")), "amount": clean_text(i.get("amount"))}
                   for i in items if isinstance(i, dict) and clean_text(i.get("name"))]
    steps = [s.strip()[:300] for s in steps if isinstance(s, str) and s.strip()]
    if owned is None:
        given = r.get("missing") if isinstance(r.get("missing"), list) else []
        missing = [m for m in (clean_text(x) for x in given) if m]
    else:
        missing = [i["name"] for i in ingredients if not is_owned(i["name"], owned)]
    if not ingredients or not steps or len(missing) > MAX_MISSING:
        return None
    servings = r.get("servings")
    return {
        "title": title,
        "minutes": int(minutes),
        "difficulty": r.get("difficulty") if r.get("difficulty") in DIFFICULTIES else "보통",
        "servings": servings if isinstance(servings, int) and not isinstance(servings, bool) else None,
        "ingredients": ingredients,
        "missing": missing,
        "steps": steps,
    }


SYNONYMS = [{"달걀", "계란"}, {"우유", "밀크"}, {"대두", "콩"}]
# 한 방향(상위 → 하위): 우유 알레르기면 치즈도 빼지만, 치즈를 못 먹는다고 우유까지 빼지는 않는다.
# '면'은 넣지 않는다. 글자 포함 비교라 '익으면' 같은 조리 문장에 걸려 모든 레시피가 빠진다.
ALLERGEN_FAMILY = {"우유": {"치즈", "버터", "생크림", "요거트", "요구르트"},
                   "밀": {"밀가루", "빵", "부침가루"}, "달걀": {"마요네즈"}}


def expand_synonyms(words):
    result = set(words)
    for group in SYNONYMS:
        if result & group:
            result |= group
    for word in list(result):
        result |= ALLERGEN_FAMILY.get(word, set())
    return result


def contains_banned(recipe, banned):
    """레시피 제목, 재료, 조리 순서 어디든 금지 재료 이름이 들어 있으면 True.
    알레르기는 놓치면 위험하니 '콩'이 '콩나물'에 걸리는 식으로 넓게 잡는다(오탐은 괜찮다).
    ponytail: 동의어는 SYNONYMS 표만 안다. 가공품(마요네즈 속 달걀 등)은 프롬프트 지시에 기댄다."""
    text = " ".join([recipe["title"], *(i["name"] for i in recipe["ingredients"]), *recipe["steps"]])
    return any(word in text for word in banned)


def parse_recipes(text, owned, exclude=(), banned=(), max_minutes=None):
    """모델 답변 → 검사를 통과한 레시피 1~3개. 하나도 없으면 ValueError."""
    raw = extract_json(text).get("recipes")
    if not isinstance(raw, list):
        raise ValueError("recipes가 배열이 아님")
    seen = set(exclude)
    banned = expand_synonyms(banned)
    recipes = []
    for r in raw:
        recipe = clean_recipe(r, owned)
        if recipe and max_minutes and recipe["minutes"] > max_minutes:
            continue
        if recipe and contains_banned(recipe, banned):
            print(f"금지 재료가 들어 있어 뺌: {recipe['title']}")
            continue
        if recipe and recipe["title"] not in seen:
            seen.add(recipe["title"])
            recipes.append(recipe)
    if not recipes:
        raise ValueError("쓸 수 있는 레시피 없음")
    return recipes[:3]


def recipes(payload):
    ingredients, max_minutes, servings, exclude = validate_recipe_request(payload)
    banned = []
    if payload.get("profileId") is not None:
        profile = get_profile(payload["profileId"])
        banned = profile["allergies"] + profile["dislikes"]
    prompt = build_recipe_prompt(ingredients, max_minutes, servings, exclude, banned)
    owned = {i["name"] for i in ingredients}
    # 추론을 끄면 응답이 약 85초 → 19초로 줄고 결과 형식은 같다 (2026-12-06 측정)
    return {"recipes": ask_parsed(TEXT_MODEL, prompt, lambda text: parse_recipes(text, owned, exclude, banned, max_minutes),
                                  reasoning={"enabled": False})}


# ---- 3단계: 프로필과 저장 레시피 (SQLite) ----

DB_PATH = Path(os.environ.get("APP_DB", ROOT / "data" / "app.db"))
MAX_RECIPE_BYTES = 64 * 1024
SCHEMA = """
CREATE TABLE IF NOT EXISTS profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,  -- 지운 번호를 다시 쓰지 않는다(브라우저가 기억한 id가 남의 프로필을 가리키지 않게)
  name TEXT NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 20),
  allergies TEXT NOT NULL DEFAULT '[]',
  dislikes TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS saved_recipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,  -- 지운 번호를 다시 쓰지 않는다(브라우저가 기억한 id가 남의 프로필을 가리키지 않게)
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  recipe TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (profile_id, title)
);
"""


def db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")  # 기본값이 꺼짐이라 켜야 CASCADE가 동작한다
    return conn


def init_db():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with closing(db()) as conn:
        conn.executescript(SCHEMA)


def profile_json(row):
    return {"id": row["id"], "name": row["name"],
            "allergies": json.loads(row["allergies"]), "dislikes": json.loads(row["dislikes"])}


def to_id(value, message="프로필을 찾을 수 없어요."):
    """정수나 숫자 문자열만 id로 받는다(1.9, True, SQLite 범위 밖 숫자는 404)."""
    if isinstance(value, str) and value.isascii() and value.isdigit():
        value = int(value)
    if isinstance(value, int) and not isinstance(value, bool) and 0 < value < 2 ** 63:
        return value
    raise ApiError(404, message)


def get_profile(profile_id):
    with closing(db()) as conn:
        row = conn.execute("SELECT * FROM profiles WHERE id = ?", (to_id(profile_id),)).fetchone()
    if not row:
        raise ApiError(404, "프로필을 찾을 수 없어요.")
    return profile_json(row)


def clean_word_list(value):
    if value is None:
        return []
    if not isinstance(value, list):
        raise ApiError(400, "알레르기와 못 먹는 재료는 목록으로 보내 주세요.")
    words = []
    for v in value[:20]:
        for part in WORD_SEPARATORS.split(v) if isinstance(v, str) else ():
            word = clean_text(part)
            if word and word not in words:
                words.append(word)
    return words[:20]


def validate_profile(payload):
    name = clean_text(payload.get("name"), 100)
    if not 1 <= len(name) <= 20:
        raise ApiError(400, "이름은 1~20자로 입력해 주세요.")
    return name, json.dumps(clean_word_list(payload.get("allergies")), ensure_ascii=False), \
        json.dumps(clean_word_list(payload.get("dislikes")), ensure_ascii=False)


def list_profiles(payload):
    with closing(db()) as conn:
        return {"profiles": [profile_json(r) for r in conn.execute("SELECT * FROM profiles ORDER BY id")]}


def create_profile(payload):
    name, allergies, dislikes = validate_profile(payload)
    try:
        with closing(db()) as conn, conn:
            cur = conn.execute("INSERT INTO profiles (name, allergies, dislikes) VALUES (?, ?, ?)",
                               (name, allergies, dislikes))
    except sqlite3.IntegrityError:
        raise ApiError(409, "이미 있는 이름이에요.")
    return get_profile(cur.lastrowid)


def update_profile(payload, profile_id):
    profile_id = get_profile(profile_id)["id"]
    name, allergies, dislikes = validate_profile(payload)
    try:
        with closing(db()) as conn, conn:
            conn.execute("UPDATE profiles SET name = ?, allergies = ?, dislikes = ? WHERE id = ?",
                         (name, allergies, dislikes, profile_id))
    except sqlite3.IntegrityError:
        raise ApiError(409, "이미 있는 이름이에요.")
    return get_profile(profile_id)


def delete_profile(payload, profile_id):
    profile_id = get_profile(profile_id)["id"]
    with closing(db()) as conn, conn:
        conn.execute("DELETE FROM profiles WHERE id = ?", (profile_id,))


def list_saved(payload, profile_id):
    profile_id = get_profile(profile_id)["id"]
    with closing(db()) as conn:
        rows = conn.execute("SELECT * FROM saved_recipes WHERE profile_id = ? ORDER BY created_at DESC, id DESC",
                            (profile_id,)).fetchall()
    return {"recipes": [{"id": r["id"], "title": r["title"], "recipe": json.loads(r["recipe"]),
                         "createdAt": r["created_at"]} for r in rows]}


def save_recipe(payload, profile_id):
    profile_id = to_id(profile_id)
    recipe = clean_recipe(payload.get("recipe"))
    if not recipe:
        raise ApiError(400, "저장할 수 없는 레시피예요.")
    data = json.dumps(recipe, ensure_ascii=False)
    if len(data.encode()) > MAX_RECIPE_BYTES:
        raise ApiError(400, "레시피가 너무 길어요.")
    try:
        with closing(db()) as conn, conn:
            cur = conn.execute("INSERT INTO saved_recipes (profile_id, title, recipe) VALUES (?, ?, ?)",
                               (profile_id, recipe["title"], data))
    except sqlite3.IntegrityError as e:  # 없는 프로필은 FOREIGN KEY 오류로 온다(따로 조회하지 않는다)
        if "UNIQUE" in str(e):
            raise ApiError(409, "이미 저장된 레시피예요.")
        raise ApiError(404, "프로필을 찾을 수 없어요.")
    return {"id": cur.lastrowid, "title": recipe["title"], "recipe": recipe}


def delete_saved(payload, profile_id, recipe_id):
    profile_id = get_profile(profile_id)["id"]
    with closing(db()) as conn, conn:
        cur = conn.execute("DELETE FROM saved_recipes WHERE id = ? AND profile_id = ?",
                           (to_id(recipe_id, "레시피를 찾을 수 없어요."), profile_id))
    if cur.rowcount == 0:
        raise ApiError(404, "레시피를 찾을 수 없어요.")


# (메서드, 경로 패턴, 처리 함수, 성공 상태 코드). 경로의 (\d+)는 함수 인자로 넘어간다.
ROUTES = [
    ("POST", r"/api/recognize", recognize, 200),
    ("POST", r"/api/recipes", recipes, 200),
    ("GET", r"/api/profiles", list_profiles, 200),
    ("POST", r"/api/profiles", create_profile, 201),
    ("PUT", r"/api/profiles/(\d+)", update_profile, 200),
    ("DELETE", r"/api/profiles/(\d+)", delete_profile, 204),
    ("GET", r"/api/profiles/(\d+)/recipes", list_saved, 200),
    ("POST", r"/api/profiles/(\d+)/recipes", save_recipe, 201),
    ("DELETE", r"/api/profiles/(\d+)/recipes/(\d+)", delete_saved, 204),
]


def find_route(method, path):
    """(함수, 상태 코드, 경로 인자). 경로는 있는데 메서드가 다르면 405, 없으면 404."""
    path_found = False
    for m, pattern, func, status in ROUTES:
        match = re.fullmatch(pattern, path)
        if match:
            path_found = True
            if m == method:
                return func, status, match.groups()
    raise ApiError(405 if path_found else 404, "없는 주소예요.")


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT / "static"), **kwargs)

    def do_GET(self):
        if self.path.startswith("/api/"):
            return self.handle_api("GET")
        super().do_GET()

    def do_POST(self):
        self.handle_api("POST")

    def do_PUT(self):
        self.handle_api("PUT")

    def do_DELETE(self):
        self.handle_api("DELETE")

    def read_payload(self):
        # 다른 사이트의 폼·text/plain 단순 요청(CSRF)을 막는다. 브라우저는 교차 출처 JSON 요청에 사전 확인을 한다.
        if self.command in ("POST", "PUT") and \
                self.headers.get("Content-Type", "").split(";")[0].strip().lower() != "application/json":
            raise ApiError(415, "JSON으로 보내 주세요.")
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            raise ApiError(400, "요청 형식이 잘못됐어요.")
        if length < 0:
            raise ApiError(400, "요청 형식이 잘못됐어요.")
        if length > MAX_BODY_BYTES:
            raise ApiError(400, "요청이 너무 커요.")
        if length == 0:
            return {}
        try:
            payload = json.loads(self.rfile.read(length))
        except ValueError:
            raise ApiError(400, "요청 형식이 잘못됐어요.")
        if not isinstance(payload, dict):
            raise ApiError(400, "요청 형식이 잘못됐어요.")
        return payload

    def handle_api(self, method):
        try:
            # DNS 리바인딩으로 다른 사이트가 이 서버를 같은 출처처럼 부르는 것을 막는다
            port = self.server.server_address[1]
            if self.headers.get("Host") not in (f"localhost:{port}", f"127.0.0.1:{port}"):
                raise ApiError(403, "허용되지 않은 요청이에요.")
            func, status, args = find_route(method, self.path.split("?", 1)[0])
            result = func(self.read_payload(), *args)
            if status == 204:
                self.send_response(204)
                self.end_headers()
            else:
                self.send_json(status, result)
        except ApiError as e:
            self.send_json(e.status, {"error": e.message})
        except Exception as e:  # 예상 못 한 오류도 JSON으로 돌려줘서 화면이 멈추지 않게 한다
            print(f"서버 오류: {e!r}")
            self.send_json(500, {"error": "서버에 문제가 생겼어요. 다시 시도해 주세요."})

    def send_json(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8000))
    API_KEY = load_api_key()
    init_db()
    print(f"http://localhost:{port}")
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
