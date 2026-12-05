// Usage: node --test scripts/test-game.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as game from "../js/game.js";

const questions = JSON.parse(readFileSync(new URL("../data/questions.json", import.meta.url), "utf8"));

// 시드 고정 난수 (mulberry32)
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const original = (id) => questions.find((q) => q.id === id);
const correctText = (q) => q.choices[q.answerIndex];

test("셔플 후에도 정답 보기의 내용이 원래 정답과 같다", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const round = game.buildRound(questions, seeded(seed));
    for (const q of round) {
      assert.equal(correctText(q), correctText(original(q.id)), q.id);
      assert.deepEqual([...q.choices].sort(), [...original(q.id).choices].sort(), q.id);
    }
  }
});

test("셔플 후 정답 위치를 고르면 정답, 다른 위치는 오답", () => {
  const state = game.createGame(questions, seeded(7));
  const q = game.currentQuestion(state);
  assert.equal(game.answer(state, q.answerIndex, 0), true);
  game.next(state);
  const q2 = game.currentQuestion(state);
  assert.equal(game.answer(state, (q2.answerIndex + 1) % 4, 0), false);
});

test("보기 순서가 실제로 섞인다", () => {
  const round = game.buildRound(questions, seeded(3));
  assert.ok(round.some((q) => q.choices.join() !== original(q.id).choices.join()));
});

test("카테고리 순서대로, 모든 문제가 한 번씩 출제", () => {
  const round = game.buildRound(questions, seeded(11));
  assert.equal(round.length, questions.length);
  assert.equal(new Set(round.map((q) => q.id)).size, questions.length);
  const order = round.map((q) => game.CATEGORIES.indexOf(q.category));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test("카테고리별: 고른 카테고리 문제만 모두 출제", () => {
  const mode = { type: "category", category: "지리" };
  const round = game.buildRound(questions, seeded(17), mode);
  assert.equal(round.length, questions.filter((q) => q.category === "지리").length);
  assert.ok(round.every((q) => q.category === "지리"));
  assert.equal(game.modeKey(mode), "category:지리");
});

test("스피드 퀴즈: 시간이 끝나면 푼 만큼만 기록, 이후 답은 무시", () => {
  const state = game.createGame(questions, seeded(19), { type: "speed" });
  assert.equal(state.questions.length, questions.length);
  game.startTimer(state, 0);
  assert.equal(game.secondsLeft(state, 500), game.SPEED_SECONDS);
  for (let n = 0; n < 3; n++) {
    game.answer(state, game.currentQuestion(state).answerIndex, 1_000);
    game.next(state);
  }
  assert.equal(game.createEntry(state, "", new Date()), null);
  assert.equal(game.secondsLeft(state, 61_000), 0);
  game.timeUp(state);
  assert.equal(game.answer(state, 0, 61_000), null);
  const e = game.createEntry(state, "빠름", new Date());
  assert.equal(e.score, 30);
  assert.equal(e.durationSec, game.SPEED_SECONDS);
  assert.equal(game.maxScore(state), null);
  assert.equal(game.categoryResults(state).reduce((n, c) => n + c.total, 0), 3);
});

test("한 판 전체: 점수, 카테고리별 정답 수, 소요 시간", () => {
  const state = game.createGame(questions, seeded(5));
  game.startTimer(state, 1_000);
  // 한국사 전부 정답, 과학 홀수 번째만 정답, 지리 전부 오답, 일반상식 첫 문제만 정답
  const plan = [(i) => true, (i) => i % 2 === 0, () => false, (i) => i === 0];
  const total = questions.length;
  const seen = {};
  for (let n = 0; n < total; n++) {
    const q = game.currentQuestion(state);
    const i = (seen[q.category] = (seen[q.category] ?? -1) + 1);
    const right = plan[game.CATEGORIES.indexOf(q.category)](i);
    game.answer(state, right ? q.answerIndex : (q.answerIndex + 1) % 4, 1_000 + (n + 1) * 2_000);
    game.next(state);
  }
  const counts = game.CATEGORIES.map((c) => questions.filter((q) => q.category === c).length);
  const expected = [counts[0], Math.ceil(counts[1] / 2), 0, 1];
  assert.equal(game.score(state), expected.reduce((a, b) => a + b) * 10);
  assert.equal(game.maxScore(state), total * 10);
  assert.deepEqual(
    game.categoryResults(state).map((c) => c.correct),
    expected,
  );
  assert.equal(game.elapsedSeconds(state), total * 2);
});

test("답은 한 번 확정되면 바꿀 수 없고, 답하기 전에는 다음으로 못 간다", () => {
  const state = game.createGame(questions, seeded(9));
  game.next(state);
  assert.equal(state.index, 0);
  const q = game.currentQuestion(state);
  assert.equal(game.answer(state, (q.answerIndex + 1) % 4, 0), false);
  assert.equal(game.answer(state, q.answerIndex, 0), null);
  assert.equal(game.score(state), 0);
});

const entry = (score, durationSec, playedAt, nickname = "a") => ({ nickname, score, durationSec, playedAt, categoryCorrect: {} });

test("순위 정렬: 점수 높은 순 → 시간 짧은 순 → 먼저 기록한 순", () => {
  const ranked = game.rankEntries([
    entry(300, 100, "2026-01-01T00:00:03Z", "느림"),
    entry(400, 200, "2026-01-01T00:00:02Z", "만점"),
    entry(300, 50, "2026-01-01T00:00:04Z", "빠름"),
    entry(300, 100, "2026-01-01T00:00:01Z", "먼저"),
  ]);
  assert.deepEqual(ranked.map((e) => e.nickname), ["만점", "빠름", "먼저", "느림"]);
});

test("완전 동점(점수·시간·기록 시각 모두 같음)이면 기존 기록이 앞선다", () => {
  const old = entry(300, 100, "2026-01-01T00:00:00Z", "기존");
  const ranked = game.rankEntries([old, entry(300, 100, "2026-01-01T00:00:00Z", "신규")]);
  assert.deepEqual(ranked.map((e) => e.nickname), ["기존", "신규"]);
});

test("순위는 최대 10개, 넘치면 순위가 낮은 기록이 빠진다", () => {
  const many = Array.from({ length: 12 }, (_, i) => entry(i * 10, 60, `2026-01-01T00:00:${String(i).padStart(2, "0")}Z`, `p${i}`));
  const ranked = game.rankEntries(many);
  assert.equal(ranked.length, 10);
  assert.ok(!ranked.some((e) => e.nickname === "p0" || e.nickname === "p1"));
  assert.equal(ranked[0].nickname, "p11");
});

test("닉네임: 앞뒤 공백 제거, 비면 익명, 10자까지", () => {
  assert.equal(game.normalizeNickname("  "), "익명");
  assert.equal(game.normalizeNickname(""), "익명");
  assert.equal(game.normalizeNickname(" 홍길동 "), "홍길동");
  assert.equal(game.normalizeNickname("가나다라마바사아자차카"), "가나다라마바사아자차");
});

test("모든 문제를 다 풀지 않으면 기록이 만들어지지 않는다", () => {
  const state = game.createGame(questions, seeded(13));
  game.startTimer(state, 0);
  for (let n = 0; n < questions.length - 1; n++) {
    game.answer(state, 0, 1_000);
    game.next(state);
  }
  assert.equal(game.createEntry(state, "중도", new Date()), null);
  game.answer(state, game.currentQuestion(state).answerIndex, 61_000);
  const e = game.createEntry(state, "", new Date("2026-10-19T00:00:00Z"));
  assert.equal(e.nickname, "익명");
  assert.equal(e.durationSec, 61);
  assert.equal(e.playedAt, "2026-10-19T00:00:00.000Z");
  assert.deepEqual(Object.keys(e.categoryCorrect), game.CATEGORIES);
});

test("storage: 저장하면 정렬·10개 제한이 적용되고, localStorage를 못 쓰면 reject", async () => {
  const data = new Map();
  const fake = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
  const storage = await import("../js/storage.js");
  for (let i = 0; i < 12; i++) await storage.saveEntry(entry(i * 10, 60, `2026-01-01T00:00:${String(i).padStart(2, "0")}Z`));
  const ranking = await storage.getRanking();
  assert.equal(ranking.length, 10);
  assert.equal(ranking[0].score, 110);

  Object.defineProperty(globalThis, "localStorage", { get() { throw new Error("SecurityError"); }, configurable: true });
  await assert.rejects(storage.saveEntry(entry(10, 1, "2026-01-01T00:00:00Z")));
  await assert.rejects(storage.getRanking());
});

function finishedGame(seed, pickCorrect) {
  const state = game.createGame(questions, seeded(seed), { type: "category", category: "과학" });
  game.startTimer(state, 0);
  state.questions.forEach((q, i) => {
    game.answer(state, pickCorrect(i) ? q.answerIndex : (q.answerIndex + 1) % 4, 20_000);
    game.next(state);
  });
  return state;
}

test("세부 통계와 플레이 기록: 정답 수·정답률·난이도별이 맞는다", () => {
  const state = finishedGame(3, (i) => i < 7);
  const stats = game.gameStats(state);
  assert.deepEqual([stats.correct, stats.wrong, stats.accuracy, stats.perQuestion], [7, 3, 70, 2]);
  assert.equal(stats.difficulties.reduce((n, d) => n + d.total, 0), 10);
  const r = game.createRecord(state, new Date("2026-12-06T00:00:00Z"));
  assert.deepEqual([r.mode, r.score, r.correct, r.answered], ["category:과학", 70, 7, 10]);
  assert.deepEqual(r.categories["과학"], { correct: 7, total: 10 });
  assert.equal(game.createRecord(game.createGame(questions), new Date()), null);
});

test("통계 요약: 합계·정답률·방식별 최고 점수, 깨진 기록은 0으로", () => {
  const a = game.createRecord(finishedGame(1, () => true), new Date("2026-12-01T00:00:00Z"));
  const b = game.createRecord(finishedGame(2, (i) => i < 5), new Date("2026-12-02T00:00:00Z"));
  const s = game.summarizeHistory([a, b, {}]);
  assert.deepEqual([s.games, s.totalScore, s.correct, s.answered, s.accuracy], [3, 150, 15, 20, 75]);
  assert.equal(s.modes.find((m) => m.mode.category === "과학").best, 100);
  assert.equal(s.modes.find((m) => m.mode.type === "full").best, null);
  assert.equal(s.recent[0], b);
  assert.equal(game.summarizeHistory([]).accuracy, 0);
});

test("프로필: 깨진 값은 기본값으로", () => {
  assert.deepEqual(game.normalizeProfile(null), { nickname: "익명", avatar: game.AVATARS[0] });
  assert.deepEqual(game.normalizeProfile({ nickname: "  철수 ", avatar: "🦊" }), { nickname: "철수", avatar: "🦊" });
  assert.equal(game.normalizeProfile({ avatar: "<b>" }).avatar, game.AVATARS[0]);
});

test("storage: 백업 → 초기화 → 복원하면 데이터가 돌아오고, 잘못된 백업은 거부", async () => {
  const fake = {};
  Object.defineProperties(fake, {
    getItem: { value: (k) => (Object.hasOwn(fake, k) ? fake[k] : null) },
    setItem: { value: (k, v) => (fake[k] = String(v)) },
    removeItem: { value: (k) => delete fake[k] },
  });
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
  const storage = await import("../js/storage.js");
  fake["other-app"] = "keep";
  await storage.saveProfile({ nickname: "영희", avatar: "🐱" });
  await storage.addRecord({ score: 10 });
  const backup = await storage.exportData();
  await storage.resetData();
  assert.equal(await storage.getProfile(), null);
  assert.equal(fake["other-app"], "keep");
  await storage.restoreData(storage.parseBackup(JSON.stringify(backup)));
  assert.deepEqual(await storage.getProfile(), { nickname: "영희", avatar: "🐱" });
  assert.deepEqual(await storage.getHistory(), [{ score: 10 }]);
  assert.throws(() => storage.parseBackup("{}"));
  assert.throws(() => storage.parseBackup(JSON.stringify({ app: "quiz", data: { "evil": "1" } })));
  assert.throws(() => storage.parseBackup("not json"));
});
