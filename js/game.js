// 게임 상태와 규칙: 출제, 셔플, 채점, 시간 계산. DOM에 손대지 않는다.
export const CATEGORIES = ["한국사", "과학", "지리", "일반상식"];
export const POINTS_PER_CORRECT = 10;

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

export function buildRound(questions, random = Math.random) {
  return CATEGORIES.flatMap((category) =>
    shuffle(questions.filter((q) => q.category === category), random).map((q) => shuffleChoices(q, random)),
  );
}

export function createGame(questions, random = Math.random) {
  return { questions: buildRound(questions, random), index: 0, answers: [], startedAt: null, endedAt: null };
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

// 한 번 확정된 답은 바꿀 수 없다. 이미 답했으면 null.
export function answer(game, choiceIndex, now) {
  if (isAnswered(game)) return null;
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

export function maxScore(game) {
  return game.questions.length * POINTS_PER_CORRECT;
}

export function categoryResults(game) {
  return CATEGORIES.map((category) => {
    const indexes = game.questions.flatMap((q, i) => (q.category === category ? [i] : []));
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

export function isFinished(game) {
  return game.questions.every((_, i) => game.answers[i] !== undefined);
}

// 앞뒤 공백 제거, 비면 '익명', 10자(코드 포인트 기준) 초과분은 자른다.
export function normalizeNickname(input) {
  const name = [...String(input ?? "").trim()].slice(0, NICKNAME_MAX).join("");
  return name || DEFAULT_NICKNAME;
}

// 40문제를 다 풀지 않았으면 기록하지 않는다(null).
export function createEntry(game, nickname, now) {
  if (!isFinished(game)) return null;
  return {
    nickname: normalizeNickname(nickname),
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
