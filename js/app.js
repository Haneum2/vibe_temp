// 진입점: 문제를 불러와 게임 로직(game.js)과 화면(ui.js)을 잇는다.
import * as game from "./game.js";
import * as ui from "./ui.js";
import * as storage from "./storage.js";

async function loadQuestions() {
  const res = await fetch("data/questions.json");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function showQuestion(ctx) {
  const { root, state } = ctx;
  const q = game.currentQuestion(state);
  const view = {
    category: q.category,
    number: state.index + 1,
    total: state.questions.length,
    score: game.score(state),
    question: q.question,
    choices: q.choices,
    isLast: game.isLastQuestion(state),
  };
  ui.renderQuestion(root, view, (choiceIndex) => choose(ctx, choiceIndex));
}

function choose(ctx, choiceIndex) {
  const { root, state } = ctx;
  const correct = game.answer(state, choiceIndex, Date.now());
  if (correct === null) return;
  const q = game.currentQuestion(state);
  const feedback = {
    choiceIndex,
    answerIndex: q.answerIndex,
    correct,
    score: game.score(state),
    explanation: q.explanation,
    correctText: q.choices[q.answerIndex],
  };
  ui.showFeedback(root, feedback, () => advance(ctx));
}

function advance(ctx) {
  if (game.isLastQuestion(ctx.state)) return showResult(ctx);
  game.next(ctx.state);
  showQuestion(ctx);
}

const SAVE_ERROR = "순위를 저장할 수 없습니다. 브라우저 저장소를 쓸 수 없는 환경이에요. 게임은 계속할 수 있어요.";
const LOAD_ERROR = "순위를 불러올 수 없습니다. 브라우저 저장소를 쓸 수 없는 환경이에요.";

function showResult(ctx) {
  const { root, state, questions } = ctx;
  const summary = {
    score: game.score(state),
    maxScore: game.maxScore(state),
    categories: game.categoryResults(state),
    seconds: game.elapsedSeconds(state),
    nicknameMax: game.NICKNAME_MAX,
  };
  ui.renderResult(root, summary, {
    onSave: (nickname) => save(ctx, nickname),
    onRestart: () => play(root, questions),
  });
}

async function save({ root, state, questions }, nickname) {
  const entry = game.createEntry(state, nickname, new Date());
  if (!entry) return; // 40문제를 다 풀지 않았으면 기록하지 않는다
  try {
    showRanking(root, questions, { ranking: await storage.saveEntry(entry), highlight: entry.playedAt });
  } catch {
    ui.showSaveError(root, SAVE_ERROR);
  }
}

async function openRanking(root, questions) {
  try {
    showRanking(root, questions, { ranking: await storage.getRanking() });
  } catch {
    showRanking(root, questions, { error: LOAD_ERROR });
  }
}

function showRanking(root, questions, view) {
  ui.renderRanking(root, view, {
    onRestart: () => play(root, questions),
    onHome: () => showStart(root, questions),
  });
}

function play(root, questions) {
  const state = game.createGame(questions);
  showQuestion({ root, state, questions });
  game.startTimer(state, Date.now());
}

function showStart(root, questions) {
  const info = { total: questions.length, points: game.POINTS_PER_CORRECT };
  ui.renderStart(root, info, {
    onStart: () => play(root, questions),
    onRanking: () => openRanking(root, questions),
  });
}

async function main() {
  const root = document.getElementById("app");
  try {
    showStart(root, await loadQuestions());
  } catch (err) {
    ui.renderError(root, `문제를 불러오지 못했습니다 (${err.message}). 로컬 서버로 열었는지 확인해 주세요.`);
  }
}

main();
