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

function nicknameForm(maxLength, onSave) {
  const input = el("input", { id: "nickname", maxlength: String(maxLength), placeholder: "비우면 익명", autocomplete: "off" });
  const save = el("button", { type: "submit", class: "primary" }, "기록 저장");
  const form = el("form", { class: "save-form" },
    el("label", { for: "nickname" }, `닉네임 (1~${maxLength}자)`),
    el("div", { class: "save-row" }, input, save),
    el("p", { class: "notice", role: "alert" }),
  );
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    save.disabled = true;
    onSave(input.value);
  });
  return { form, input };
}

export function renderResult(root, { mode, score, maxScore, categories, seconds, nicknameMax }, { onSave, onRestart, onHome }) {
  const { form, input } = nicknameForm(nicknameMax, onSave);
  show(
    root,
    el("section", { class: "card" },
      el("h1", {}, `결과 · ${modeLabel(mode)}`),
      el("p", { class: "final-score" }, `${score}점 `, maxScore !== null ? el("small", {}, `/ ${maxScore}점`) : ""),
      el("ul", { class: "results" },
        ...categories.map((c) => el("li", {}, el("span", {}, c.category), el("span", {}, `${c.correct}/${c.total}`))),
        el("li", {}, el("span", {}, "총 소요 시간"), el("span", {}, formatSeconds(seconds))),
      ),
      form,
      el("button", { class: "secondary", onclick: onRestart }, "다시 하기"),
      el("button", { class: "secondary", onclick: onHome }, "처음으로"),
    ),
  );
  input.focus();
}

// 저장 실패: 폼 안에 안내만 띄우고 게임은 계속(다시 하기 가능).
export function showSaveError(root, message) {
  root.querySelector(".save-form .notice").textContent = message;
  root.querySelector(".save-form button").remove();
  root.querySelector(".secondary").focus();
}

function formatDate(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${String(d.getFullYear()).slice(2)}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

function rankingRow(entry, rank, isMine) {
  // 닉네임은 el()이 텍스트 노드로 넣으므로 HTML로 해석되지 않는다.
  const name = el("td", { class: "name" }, entry.nickname);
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

export function renderError(root, message) {
  show(root, el("section", { class: "card" }, el("p", { role: "alert" }, message)));
}
