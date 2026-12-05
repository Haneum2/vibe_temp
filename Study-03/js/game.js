// 게임 상태와 규칙: 출제, 셔플, 채점, 시간 계산. DOM에 손대지 않는다.
export const CATEGORIES = ["한국사", "과학", "지리", "일반상식"];
export const POINTS_PER_CORRECT = 10;
export const SPEED_SECONDS = 60;

// 게임 방식: 전체(카테고리 순서), 카테고리 하나, 스피드(제한 시간 안에 무작위 순서로)
export const FULL = { type: "full" };
export const MODES = [FULL, ...CATEGORIES.map((category) => ({ type: "category", category })), { type: "speed" }];

// 순위를 방식별로 따로 저장할 때 쓰는 키
export function modeKey(mode) {
  return mode.type === "category" ? `category:${mode.category}` : mode.type;
}

// Fisher–Yates. random을 주입하면 테스트에서 결과를 고정할 수 있다.
export function shuffle(items, random = Math.random) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function shuffleChoices(question, random = Math.random) {
  const order = shuffle(question.choices.map((_, i) => i), random);
  return {
    ...question,
    choices: order.map((i) => question.choices[i]),
    answerIndex: order.indexOf(question.answerIndex),
  };
}

function shuffleAll(questions, random) {
  return shuffle(questions, random).map((q) => shuffleChoices(q, random));
}

export function buildRound(questions, random = Math.random, mode = FULL) {
  if (mode.type === "category") return shuffleAll(questions.filter((q) => q.category === mode.category), random);
  if (mode.type === "speed") return shuffleAll(questions, random);
  return CATEGORIES.flatMap((category) => shuffleAll(questions.filter((q) => q.category === category), random));
}

export function createGame(questions, random = Math.random, mode = FULL) {
  return { mode, questions: buildRound(questions, random, mode), index: 0, answers: [], startedAt: null, endedAt: null };
}

export function startTimer(game, now) {
  game.startedAt = now;
}

export function currentQuestion(game) {
  return game.questions[game.index];
}

export function isAnswered(game) {
  return game.answers[game.index] !== undefined;
}

export function isLastQuestion(game) {
  return game.index === game.questions.length - 1;
}

// 한 번 확정된 답은 바꿀 수 없다. 이미 답했거나 게임이 끝났으면 null.
export function answer(game, choiceIndex, now) {
  if (isAnswered(game) || isFinished(game)) return null;
  const correct = choiceIndex === currentQuestion(game).answerIndex;
  game.answers[game.index] = { choiceIndex, correct };
  if (isLastQuestion(game)) game.endedAt = now;
  return correct;
}

export function next(game) {
  if (isAnswered(game) && !isLastQuestion(game)) game.index += 1;
}

export function score(game) {
  return game.answers.filter((a) => a.correct).length * POINTS_PER_CORRECT;
}

// 스피드 퀴즈는 푼 만큼만 점수가 나므로 만점이 없다(null).
export function maxScore(game) {
  return game.mode.type === "speed" ? null : game.questions.length * POINTS_PER_CORRECT;
}

// total은 푼 문제 수. 끝까지 푸는 방식에서는 카테고리 문제 수와 같다.
export function categoryResults(game) {
  return CATEGORIES.map((category) => {
    const indexes = game.questions.flatMap((q, i) => (q.category === category && game.answers[i] ? [i] : []));
    const correct = indexes.filter((i) => game.answers[i]?.correct).length;
    return { category, correct, total: indexes.length };
  });
}

export function elapsedSeconds(game) {
  return Math.round((game.endedAt - game.startedAt) / 1000);
}

export const DEFAULT_NICKNAME = "익명";
export const NICKNAME_MAX = 10;
export const RANKING_SIZE = 10;

// 마지막 문제를 답했거나 스피드 퀴즈 시간이 다 되면 끝난다.
export function isFinished(game) {
  return game.endedAt !== null;
}

export function secondsLeft(game, now) {
  return Math.max(0, Math.ceil((game.startedAt + SPEED_SECONDS * 1000 - now) / 1000));
}

// 스피드 퀴즈 시간 종료. 끝난 시각은 제한 시간으로 고정한다.
export function timeUp(game) {
  if (!isFinished(game)) game.endedAt = game.startedAt + SPEED_SECONDS * 1000;
}

// 앞뒤 공백 제거, 비면 '익명', 10자(코드 포인트 기준) 초과분은 자른다.
export function normalizeNickname(input) {
  const name = [...String(input ?? "").trim()].slice(0, NICKNAME_MAX).join("");
  return name || DEFAULT_NICKNAME;
}

// 게임이 끝나지 않았으면 기록하지 않는다(null).
export function createEntry(game, nickname, now, avatar = AVATARS[0]) {
  if (!isFinished(game)) return null;
  return {
    nickname: normalizeNickname(nickname),
    avatar: normalizeProfile({ avatar }).avatar,
    score: score(game),
    categoryCorrect: Object.fromEntries(categoryResults(game).map((c) => [c.category, c.correct])),
    durationSec: elapsedSeconds(game),
    playedAt: now.toISOString(),
  };
}

// 점수 높은 순 → 소요 시간 짧은 순 → 먼저 기록한 순. 상위 RANKING_SIZE개만 남긴다.
export function compareEntries(a, b) {
  return b.score - a.score || a.durationSec - b.durationSec || a.playedAt.localeCompare(b.playedAt);
}

export function rankEntries(entries) {
  return [...entries].sort(compareEntries).slice(0, RANKING_SIZE);
}

// ── 세부 통계 · 플레이 기록 · 프로필 ──

export const DIFFICULTIES = [["easy", "쉬움"], ["medium", "보통"], ["hard", "어려움"]];

function answeredIndexes(game, pick) {
  return game.questions.flatMap((q, i) => (game.answers[i] && pick(q) ? [i] : []));
}

function tally(game, pick) {
  const indexes = answeredIndexes(game, pick);
  return { correct: indexes.filter((i) => game.answers[i].correct).length, total: indexes.length };
}

export function difficultyResults(game) {
  return DIFFICULTIES.map(([key, label]) => ({ key, label, ...tally(game, (q) => q.difficulty === key) }));
}

export function percent(correct, total) {
  return total ? Math.round((correct / total) * 100) : 0;
}

// 결과 화면에 쓰는 세부 통계. 문제당 시간은 푼 문제 기준.
export function gameStats(game) {
  const { correct, total } = tally(game, () => true);
  const seconds = elapsedSeconds(game);
  return {
    correct,
    wrong: total - correct,
    answered: total,
    accuracy: percent(correct, total),
    seconds,
    perQuestion: total ? Math.round((seconds / total) * 10) / 10 : 0,
    categories: categoryResults(game).filter((c) => c.total > 0),
    difficulties: difficultyResults(game).filter((d) => d.total > 0),
  };
}

// 순위와 별개로, 끝난 게임은 모두 기록해 통계에 쓴다.
export function createRecord(game, now) {
  if (!isFinished(game)) return null;
  const { correct, answered, seconds } = gameStats(game);
  return {
    mode: modeKey(game.mode),
    score: score(game),
    correct,
    answered,
    durationSec: seconds,
    categories: Object.fromEntries(categoryResults(game).map((c) => [c.category, { correct: c.correct, total: c.total }])),
    playedAt: now.toISOString(),
  };
}

function sum(list, pick) {
  return list.reduce((acc, item) => acc + (Number(pick(item)) || 0), 0);
}

// 기록 목록 → 대시보드 요약. 깨진 기록의 빈 값은 0으로 센다.
export function summarizeHistory(history) {
  const correct = sum(history, (r) => r.correct);
  const answered = sum(history, (r) => r.answered);
  return {
    games: history.length,
    totalScore: sum(history, (r) => r.score),
    correct,
    answered,
    accuracy: percent(correct, answered),
    totalSec: sum(history, (r) => r.durationSec),
    categories: CATEGORIES.map((category) => {
      const c = sum(history, (r) => r.categories?.[category]?.correct);
      const t = sum(history, (r) => r.categories?.[category]?.total);
      return { category, correct: c, total: t, accuracy: percent(c, t) };
    }),
    modes: MODES.map((mode) => {
      const games = history.filter((r) => r.mode === modeKey(mode));
      return { mode, games: games.length, best: games.length ? Math.max(...games.map((r) => r.score)) : null };
    }),
    recent: [...history].sort((a, b) => String(b.playedAt ?? "").localeCompare(String(a.playedAt ?? ""))).slice(0, 10),
  };
}

export const AVATARS = ["🙂", "😎", "🤓", "🦊", "🐱", "🐶", "🐼", "🐯", "🦉", "🐧", "🚀", "🌟"];

// 저장된 프로필이 깨졌거나 없어도 항상 쓸 수 있는 값을 돌려준다.
export function normalizeProfile(profile) {
  return {
    nickname: normalizeNickname(profile?.nickname),
    avatar: AVATARS.includes(profile?.avatar) ? profile.avatar : AVATARS[0],
  };
}
