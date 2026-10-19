// 진입점: 문제를 불러와 게임 로직(game.js)과 화면(ui.js)을 잇는다.
import * as game from "./game.js";
import * as ui from "./ui.js";
import * as storage from "./storage.js";

async function loadQuestions() {
  const res = await fetch("data/questions.json");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const isSpeed = (state) => state.mode.type === "speed";

function showQuestion(ctx) {
  const { root, state } = ctx;
  const q = game.currentQuestion(state);
  const view = {
    category: q.category,
    number: state.index + 1,
    total: isSpeed(state) ? null : state.questions.length,
    score: game.score(state),
    question: q.question,
    choices: q.choices,
    isLast: game.isLastQuestion(state),
    secondsLeft: isSpeed(state) ? game.secondsLeft(state, Date.now()) : null,
  };
  ui.renderQuestion(root, view, (choiceIndex) => choose(ctx, choiceIndex));
}

function choose(ctx, choiceIndex) {
  const { root, state } = ctx;
  const correct = game.answer(state, choiceIndex, Date.now());
  if (correct === null) return;
  if (isSpeed(state)) return advance(ctx); // 스피드 퀴즈는 해설 없이 바로 다음 문제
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

// 스피드 퀴즈: 남은 시간을 갱신하다가 0이 되면 결과로.
function startCountdown(ctx) {
  ctx.timer = setInterval(() => {
    if (game.isFinished(ctx.state)) return clearInterval(ctx.timer);
    const left = game.secondsLeft(ctx.state, Date.now());
    ui.updateTimer(ctx.root, left);
    if (left > 0) return;
    game.timeUp(ctx.state);
    showResult(ctx);
  }, 250);
}

const SAVE_ERROR = "순위를 저장할 수 없습니다. 브라우저 저장소를 쓸 수 없는 환경이에요. 게임은 계속할 수 있어요.";
const LOAD_ERROR = "순위를 불러올 수 없습니다. 브라우저 저장소를 쓸 수 없는 환경이에요.";

function showResult(ctx) {
  const { root, state, questions } = ctx;
  clearInterval(ctx.timer);
  const summary = {
    mode: state.mode,
    score: game.score(state),
    maxScore: game.maxScore(state),
    categories: game.categoryResults(state).filter((c) => c.total > 0),
    seconds: game.elapsedSeconds(state),
    nicknameMax: game.NICKNAME_MAX,
  };
  ui.renderResult(root, summary, {
    onSave: (nickname) => save(ctx, nickname),
    onRestart: () => play(root, questions, state.mode),
    onHome: () => showStart(root, questions),
  });
}

async function save({ root, state, questions }, nickname) {
  const entry = game.createEntry(state, nickname, new Date());
  if (!entry) return; // 게임이 끝나지 않았으면 기록하지 않는다
  try {
    const ranking = await storage.saveEntry(entry, game.modeKey(state.mode));
    showRanking(root, questions, state.mode, { ranking, highlight: entry.playedAt });
  } catch {
    ui.showSaveError(root, SAVE_ERROR);
  }
}

async function openRanking(root, questions, mode) {
  try {
    showRanking(root, questions, mode, { ranking: await storage.getRanking(game.modeKey(mode)) });
  } catch {
    showRanking(root, questions, mode, { error: LOAD_ERROR });
  }
}

function showRanking(root, questions, mode, view) {
  const modes = { list: game.MODES, selected: game.MODES.findIndex((m) => game.modeKey(m) === game.modeKey(mode)) };
  ui.renderRanking(root, { ...view, modes }, {
    onMode: (i) => openRanking(root, questions, game.MODES[i]),
    onRestart: () => play(root, questions, mode),
    onHome: () => showStart(root, questions),
  });
}

function play(root, questions, mode) {
  const state = game.createGame(questions, Math.random, mode);
  game.startTimer(state, Date.now());
  const ctx = { root, state, questions, timer: null };
  showQuestion(ctx);
  if (isSpeed(state)) startCountdown(ctx);
}

function showStart(root, questions) {
  const info = {
    total: questions.length,
    points: game.POINTS_PER_CORRECT,
    speedSeconds: game.SPEED_SECONDS,
    modes: game.MODES.map((mode) => ({
      mode,
      count: mode.type === "category" ? questions.filter((q) => q.category === mode.category).length : questions.length,
    })),
  };
  ui.renderStart(root, info, {
    onStart: (mode) => play(root, questions, mode),
    onRanking: () => openRanking(root, questions, game.FULL),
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
