// DOM 렌더링과 이벤트. 게임 규칙은 넣지 않고, 받은 값만 그린다.
const MARK = { correct: "✓ 정답", wrong: "✗ 오답" };

// 현재 화면의 키보드 처리기. 화면을 그릴 때마다 바뀐다.
let onKey = null;
document.addEventListener("keydown", (e) => onKey?.(e));

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
}

function show(root, ...children) {
  root.replaceChildren(...children);
  onKey = null;
}

export function modeLabel(mode) {
  if (mode.type === "category") return mode.category;
  return mode.type === "speed" ? "스피드 퀴즈" : "전체 문제";
}

function modeButton({ mode, count }, speedSeconds, onStart) {
  const detail = mode.type === "speed" ? `${speedSeconds}초` : `${count}문제`;
  const cls = mode.type === "category" ? "secondary" : "primary";
  return el("button", { class: cls, onclick: () => onStart(mode) }, `${modeLabel(mode)} (${detail})`);
}

export function renderStart(root, { total, points, speedSeconds, modes }, { onStart, onRanking }) {
  const [full, ...rest] = modes.map((m) => modeButton(m, speedSeconds, onStart));
  const speed = rest.pop();
  show(
    root,
    el("section", { class: "card" },
      el("h1", {}, "상식 퀴즈"),
      el("ul", { class: "rules" },
        el("li", {}, `전체 문제: 한국사 → 과학 → 지리 → 일반상식 순서로 ${total}문제`),
        el("li", {}, "카테고리별: 고른 카테고리 문제만"),
        el("li", {}, `스피드 퀴즈: ${speedSeconds}초 안에 무작위 순서로 최대한 많이, 해설 없이 바로 다음 문제`),
        el("li", {}, `정답 1문제당 ${points}점. 보기를 누르면 바로 확정돼요. 숫자키 1~4로도 고를 수 있어요.`),
      ),
      full,
      el("h2", { class: "mode-heading" }, "카테고리별"),
      el("div", { class: "mode-grid" }, ...rest),
      speed,
      el("button", { class: "secondary", onclick: onRanking }, "순위 보기"),
    ),
  );
  full.focus();
}

export function updateTimer(root, seconds) {
  const timer = root.querySelector(".timer");
  if (timer) timer.textContent = `${seconds}초`;
}

export function renderQuestion(root, view, onChoose) {
  const buttons = view.choices.map((choice, i) =>
    el("button", { class: "choice", onclick: () => onChoose(i) },
      el("span", { class: "num" }, String(i + 1)),
      el("span", { class: "text" }, choice),
      el("span", { class: "mark" }),
    ),
  );
  show(
    root,
    el("section", { class: "card" },
      el("header", { class: "status" },
        el("span", { class: "category" }, view.category),
        el("span", {}, view.total ? `${view.number}/${view.total}` : `${view.number}번째`),
        view.secondsLeft !== null ? el("span", { class: "timer", role: "timer" }, `${view.secondsLeft}초`) : "",
        el("span", { class: "score" }, `${view.score}점`),
      ),
      el("h2", { class: "question" }, view.question),
      el("div", { class: "choices" }, ...buttons),
      el("p", { class: "feedback", "aria-live": "polite" }),
      // 스피드 퀴즈는 답하면 바로 넘어가므로 다음 버튼이 없다.
      view.secondsLeft !== null ? "" : el("button", { class: "primary next", disabled: "" }, view.isLast ? "결과 보기" : "다음"),
    ),
  );
  onKey = (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const i = Number(e.key) - 1;
    if (i >= 0 && i < buttons.length) onChoose(i);
  };
}

function markChoice(button, kind) {
  button.classList.add(kind);
  button.querySelector(".mark").textContent = MARK[kind];
}

export function showFeedback(root, { choiceIndex, answerIndex, correct, score, explanation, correctText }, onNext) {
  const buttons = root.querySelectorAll(".choice");
  buttons.forEach((b) => (b.disabled = true));
  markChoice(buttons[answerIndex], "correct");
  if (!correct) markChoice(buttons[choiceIndex], "wrong");

  root.querySelector(".score").textContent = `${score}점`;
  const feedback = root.querySelector(".feedback");
  feedback.className = `feedback ${correct ? "correct" : "wrong"}`;
  feedback.replaceChildren(
    el("strong", {}, correct ? "✓ 정답입니다!" : `✗ 오답입니다. 정답은 ${answerIndex + 1}번 「${correctText}」`),
  );
  if (explanation) feedback.append(el("span", { class: "explanation" }, explanation));

  const nextButton = root.querySelector(".next");
  nextButton.disabled = false;
  nextButton.addEventListener("click", onNext);
  nextButton.focus();
  onKey = null;
}

function formatSeconds(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}분 ${s}초` : `${s}초`;
}

function statRow(label, value) {
  return el("li", {}, el("span", {}, label), el("span", {}, value));
}

// 막대는 장식(aria-hidden), 수치는 글자로 함께 보여 준다.
function barRow(label, correct, total) {
  const pct = total ? Math.round((correct / total) * 100) : 0;
  return el("li", { class: "bar-row" },
    el("span", { class: "bar-label" }, label),
    el("span", { class: "bar", "aria-hidden": "true" }, el("span", { style: `width:${pct}%` })),
    el("span", { class: "bar-value" }, total ? `${correct}/${total} (${pct}%)` : "기록 없음"),
  );
}

export function renderResult(root, { mode, score, maxScore, stats, nickname }, { onRanking, onRestart, onHome }) {
  const ranking = el("button", { class: "primary", onclick: () => { ranking.disabled = true; onRanking(); } }, "순위 확인");
  show(
    root,
    el("section", { class: "card" },
      el("h1", {}, `결과 · ${modeLabel(mode)}`),
      el("p", { class: "final-score" }, `${score}점 `, maxScore !== null ? el("small", {}, `/ ${maxScore}점`) : ""),
      el("ul", { class: "results" },
        statRow("정답 / 오답", `${stats.correct} / ${stats.wrong}`),
        statRow("정답률", `${stats.accuracy}%`),
        statRow("문제당 평균 시간", `${stats.perQuestion}초`),
        statRow("총 소요 시간", formatSeconds(stats.seconds)),
      ),
      el("h2", { class: "mode-heading" }, "카테고리별"),
      el("ul", { class: "bars" }, ...stats.categories.map((c) => barRow(c.category, c.correct, c.total))),
      el("h2", { class: "mode-heading" }, "난이도별"),
      el("ul", { class: "bars" }, ...stats.difficulties.map((d) => barRow(d.label, d.correct, d.total))),
      el("p", { class: "hint" }, `「${nickname}」 이름으로 순위에 올라가요. 이름은 상단 [프로필]에서 바꿀 수 있어요.`),
      el("p", { class: "notice", role: "alert" }),
      ranking,
      el("button", { class: "secondary", onclick: onRestart }, "다시 하기"),
      el("button", { class: "secondary", onclick: onHome }, "처음으로"),
    ),
  );
  ranking.focus();
}

// 저장 실패: 안내만 띄우고 게임은 계속(다시 하기 가능).
export function showSaveError(root, message) {
  root.querySelector(".notice").textContent = message;
  root.querySelector(".secondary").focus();
}

function formatDate(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${String(d.getFullYear()).slice(2)}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

function rankingRow(entry, rank, isMine) {
  // 닉네임은 el()이 텍스트 노드로 넣으므로 HTML로 해석되지 않는다.
  const name = el("td", { class: "name" }, `${entry.avatar ?? ""} ${entry.nickname}`.trim());
  if (isMine) name.append(el("span", { class: "badge" }, "방금"));
  return el("tr", isMine ? { class: "mine", "aria-current": "true" } : {},
    el("td", {}, String(rank)),
    name,
    el("td", {}, `${entry.score}`),
    el("td", {}, formatSeconds(entry.durationSec)),
    el("td", {}, formatDate(entry.playedAt)),
  );
}

function rankingTable(ranking, highlight) {
  if (ranking.length === 0) return el("p", { class: "notice" }, "아직 기록이 없어요.");
  return el("table", { class: "ranking" },
    el("thead", {}, el("tr", {}, ...["순위", "닉네임", "점수", "시간", "날짜"].map((h) => el("th", { scope: "col" }, h)))),
    el("tbody", {}, ...ranking.map((e, i) => rankingRow(e, i + 1, e.playedAt === highlight))),
  );
}

// error가 있으면 순위표 대신 안내 문구를 보여 준다.
function modeSelect({ list, selected }, onMode) {
  const select = el("select", { id: "ranking-mode", onchange: (e) => onMode(Number(e.target.value)) },
    ...list.map((mode, i) => el("option", { value: String(i) }, modeLabel(mode))),
  );
  select.value = String(selected);
  return el("div", { class: "mode-select" }, el("label", { for: "ranking-mode" }, "게임 방식"), select);
}

export function renderRanking(root, { ranking, highlight, error, modes }, { onMode, onRestart, onHome }) {
  const restart = el("button", { class: "primary", onclick: onRestart }, `${modeLabel(modes.list[modes.selected])} 다시 하기`);
  show(
    root,
    el("section", { class: "card" },
      el("h1", {}, "순위"),
      modeSelect(modes, onMode),
      error ? el("p", { class: "notice", role: "alert" }, error) : rankingTable(ranking, highlight),
      el("p", { class: "hint" }, "기록은 이 브라우저에 저장되며, 브라우저 데이터를 지우면 사라집니다."),
      restart,
      el("button", { class: "secondary", onclick: onHome }, "처음으로"),
    ),
  );
  restart.focus();
}

export function bindNav({ onHome, onStats, onProfile }) {
  document.getElementById("nav-home").addEventListener("click", onHome);
  document.getElementById("nav-stats").addEventListener("click", onStats);
  document.getElementById("nav-profile").addEventListener("click", onProfile);
}

function formatDuration(seconds) {
  const h = Math.floor(seconds / 3600);
  return h > 0 ? `${h}시간 ${formatSeconds(seconds % 3600)}` : formatSeconds(seconds);
}

function summaryTiles(summary) {
  const tile = (label, value) => el("div", { class: "tile" }, el("span", { class: "tile-value" }, value), el("span", { class: "tile-label" }, label));
  return el("div", { class: "tiles" },
    tile("총 게임", `${summary.games}판`),
    tile("총 점수", `${summary.totalScore}점`),
    tile("정답률", `${summary.accuracy}%`),
  );
}

function recentTable(recent) {
  if (recent.length === 0) return el("p", { class: "hint" }, "아직 플레이 기록이 없어요.");
  return el("table", { class: "ranking" },
    el("thead", {}, el("tr", {}, ...["날짜", "방식", "점수", "정답"].map((h) => el("th", { scope: "col" }, h)))),
    el("tbody", {}, ...recent.map((r) => el("tr", {},
      el("td", {}, formatDate(r.playedAt)),
      el("td", {}, r.modeLabel),
      el("td", {}, `${r.score}`),
      el("td", {}, `${r.correct}/${r.answered}`),
    ))),
  );
}

export function renderStats(root, summary, { onHome }) {
  const home = el("button", { class: "secondary", onclick: onHome }, "처음으로");
  show(
    root,
    el("section", { class: "card" },
      el("h1", {}, "통계"),
      summaryTiles(summary),
      el("ul", { class: "results" },
        statRow("맞힌 문제 / 푼 문제", `${summary.correct} / ${summary.answered}`),
        statRow("총 플레이 시간", formatDuration(summary.totalSec)),
      ),
      el("h2", { class: "mode-heading" }, "카테고리별 정답률"),
      el("ul", { class: "bars" }, ...summary.categories.map((c) => barRow(c.category, c.correct, c.total))),
      el("h2", { class: "mode-heading" }, "방식별 최고 점수"),
      el("ul", { class: "results" }, ...summary.modes.map((m) =>
        statRow(modeLabel(m.mode), m.best === null ? "기록 없음" : `${m.best}점 (${m.games}판)`))),
      el("h2", { class: "mode-heading" }, "최근 게임"),
      recentTable(summary.recent),
      home,
    ),
  );
  home.focus();
}

function avatarPicker(avatars, selected) {
  return el("fieldset", { class: "avatars" },
    el("legend", {}, "아바타"),
    ...avatars.map((a, i) => el("label", { class: "avatar" },
      el("input", { type: "radio", name: "avatar", value: a, ...(a === selected ? { checked: "" } : {}), "aria-label": `아바타 ${i + 1}` }),
      el("span", { "aria-hidden": "true" }, a),
    )),
  );
}

export function renderProfile(root, { profile, avatars, nicknameMax, summary }, { onSave, onBackup, onRestore, onReset }) {
  const input = el("input", { id: "nickname", maxlength: String(nicknameMax), autocomplete: "off" });
  input.value = profile.nickname;
  const file = el("input", { type: "file", accept: "application/json,.json", hidden: "" });
  file.addEventListener("change", () => file.files[0] && onRestore(file.files[0]));
  const form = el("form", { class: "save-form" },
    el("label", { for: "nickname" }, `닉네임 (1~${nicknameMax}자)`),
    el("div", { class: "save-row" }, input),
    avatarPicker(avatars, profile.avatar),
    el("button", { type: "submit", class: "primary" }, "저장"),
  );
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    onSave({ nickname: input.value, avatar: form.elements.avatar.value });
  });
  show(
    root,
    el("section", { class: "card" },
      el("h1", {}, el("span", { class: "profile-avatar" }, profile.avatar), ` ${profile.nickname}`),
      summaryTiles(summary),
      form,
      el("p", { class: "message", role: "status" }),
      el("div", { class: "mode-grid" },
        el("button", { class: "secondary", onclick: onBackup }, "데이터 백업"),
        el("button", { class: "secondary", onclick: () => file.click() }, "데이터 복원"),
      ),
      file,
      el("button", { class: "danger", onclick: onReset }, "초기화"),
    ),
  );
  input.focus();
}

export function showMessage(root, text, isError = false) {
  const msg = root.querySelector(".message");
  msg.textContent = text;
  msg.classList.toggle("error", isError);
}

// JSON 파일 내려받기. 브라우저 기본 다운로드를 쓴다.
export function downloadJson(filename, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  el("a", { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function confirmAction(message) {
  return window.confirm(message);
}

export function renderError(root, message) {
  show(root, el("section", { class: "card" }, el("p", { role: "alert" }, message)));
}
