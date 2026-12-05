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

// 저장소를 못 써도 게임은 계속한다. 실패하면 fallback.
async function safely(task, fallback) {
  try {
    return await task();
  } catch {
    return fallback;
  }
}

async function loadProfile() {
  return game.normalizeProfile(await safely(storage.getProfile, null));
}

async function showResult(ctx) {
  const { root, state, questions } = ctx;
  clearInterval(ctx.timer);
  const record = game.createRecord(state, new Date());
  if (record) await safely(() => storage.addRecord(record));
  const profile = await loadProfile();
  const summary = {
    mode: state.mode,
    score: game.score(state),
    maxScore: game.maxScore(state),
    stats: game.gameStats(state),
    nickname: profile.nickname,
  };
  ui.renderResult(root, summary, {
    onRanking: () => save(ctx, profile),
    onRestart: () => play(root, questions, state.mode),
    onHome: () => showStart(root, questions),
  });
}

async function save({ root, state, questions }, profile) {
  const entry = game.createEntry(state, profile.nickname, new Date(), profile.avatar);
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

// 진행 중인 게임. 상단 메뉴로 화면을 떠나면 스피드 타이머를 멈춰야 한다.
let active = null;

function leaveGame() {
  if (active) clearInterval(active.timer);
  active = null;
}

function play(root, questions, mode) {
  leaveGame();
  const state = game.createGame(questions, Math.random, mode);
  game.startTimer(state, Date.now());
  const ctx = { root, state, questions, timer: null };
  active = ctx;
  showQuestion(ctx);
  if (isSpeed(state)) startCountdown(ctx);
}

function showStart(root, questions) {
  leaveGame();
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

const modeByKey = (key) => game.MODES.find((m) => game.modeKey(m) === key);

async function loadSummary() {
  return game.summarizeHistory(await safely(storage.getHistory, []));
}

async function showStats(root, questions) {
  leaveGame();
  const summary = await loadSummary();
  summary.recent = summary.recent.map((r) => ({ ...r, modeLabel: modeByKey(r.mode) ? ui.modeLabel(modeByKey(r.mode)) : "-" }));
  ui.renderStats(root, summary, { onHome: () => showStart(root, questions) });
}

async function showProfile(root, questions, message) {
  leaveGame();
  const view = { profile: await loadProfile(), avatars: game.AVATARS, nicknameMax: game.NICKNAME_MAX, summary: await loadSummary() };
  const reload = (text, isError) => showProfile(root, questions, { text, isError });
  ui.renderProfile(root, view, {
    onSave: (profile) => saveProfile(root, profile, reload),
    onBackup: () => backup(root),
    onRestore: (file) => restore(root, file, reload),
    onReset: () => reset(root, reload),
  });
  if (message) ui.showMessage(root, message.text, message.isError);
}

async function saveProfile(root, profile, reload) {
  try {
    await storage.saveProfile(game.normalizeProfile(profile));
    reload("저장했어요.");
  } catch {
    ui.showMessage(root, "저장할 수 없습니다. 브라우저 저장소를 쓸 수 없는 환경이에요.", true);
  }
}

async function backup(root) {
  try {
    const data = await storage.exportData();
    ui.downloadJson(`quiz-backup-${data.exportedAt.slice(0, 10)}.json`, data);
    ui.showMessage(root, "백업 파일을 내려받았어요.");
  } catch {
    ui.showMessage(root, "백업할 수 없습니다. 브라우저 저장소를 쓸 수 없는 환경이에요.", true);
  }
}

async function restore(root, file, reload) {
  try {
    const data = storage.parseBackup(await file.text());
    if (!ui.confirmAction("지금 데이터를 지우고 백업 파일 내용으로 바꿀까요?")) return;
    await storage.restoreData(data);
    reload("복원했어요.");
  } catch (err) {
    ui.showMessage(root, `복원하지 못했어요. ${err instanceof SyntaxError ? "JSON 파일이 아니에요." : err.message}`, true);
  }
}

async function reset(root, reload) {
  if (!ui.confirmAction("프로필, 순위, 통계를 모두 지울까요? 되돌릴 수 없어요.")) return;
  try {
    await storage.resetData();
    reload("초기화했어요.");
  } catch {
    ui.showMessage(root, "초기화할 수 없습니다. 브라우저 저장소를 쓸 수 없는 환경이에요.", true);
  }
}

async function main() {
  const root = document.getElementById("app");
  try {
    const questions = await loadQuestions();
    ui.bindNav({
      onHome: () => showStart(root, questions),
      onStats: () => showStats(root, questions),
      onProfile: () => showProfile(root, questions),
    });
    showStart(root, questions);
  } catch (err) {
    ui.renderError(root, `문제를 불러오지 못했습니다 (${err.message}). 로컬 서버로 열었는지 확인해 주세요.`);
  }
}

main();
