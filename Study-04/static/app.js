const MAX_SIDE = 1024;
const $ = (id) => document.getElementById(id);

let imageData = null; // 줄인 사진의 data URL
let photoReq = 0; // 사진 선택·분석 순번. 늦게 끝난 이전 작업의 결과는 버린다

let statusTimer = null;

// 화면 아래 알림. 안내는 5초 뒤 사라지고, 오류와 loading은 닫거나 다음 알림이 올 때까지 남는다.
function setStatus(text, isError = false, loading = false) {
  clearTimeout(statusTimer);
  $("status").textContent = text;
  $("toast").hidden = !text;
  $("toast").classList.toggle("error", isError);
  $("status").classList.toggle("loading", loading);
  $("closeStatus").hidden = !isError;
  if (text && !loading && !isError) statusTimer = setTimeout(() => setStatus(""), 5000);
}
$("closeStatus").onclick = () => setStatus("");

// 긴 변을 MAX_SIDE 이하로 줄이고 JPEG data URL로 바꾼다.
async function shrinkImage(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

function addRow(name = "", quantity = "") {
  const li = document.createElement("li");
  const nameInput = Object.assign(document.createElement("input"),
    { className: "name", value: name, placeholder: "재료 이름", maxLength: 30 });
  const qtyInput = Object.assign(document.createElement("input"),
    { className: "qty", value: quantity ?? "", placeholder: "수량", maxLength: 30 });
  nameInput.setAttribute("aria-label", "재료 이름");
  qtyInput.setAttribute("aria-label", "수량");
  const del = Object.assign(document.createElement("button"), { textContent: "✕" });
  del.setAttribute("aria-label", "재료 삭제");
  del.onclick = () => li.remove();
  li.append(nameInput, qtyInput, del);
  $("ingredients").append(li);
  return nameInput;
}

// 2단계에서 쓸 확정 재료 목록
export function getIngredients() {
  return [...$("ingredients").children]
    .map((li) => ({
      name: li.querySelector(".name").value.trim(),
      quantity: li.querySelector(".qty").value.trim() || null,
    }))
    .filter((item) => item.name);
}

$("photo").onchange = async () => {
  const file = $("photo").files[0];
  const req = ++photoReq;
  imageData = null;
  $("analyze").disabled = true;
  if (!file) return;
  try {
    const data = await shrinkImage(file);
    if (req !== photoReq) return;
    imageData = data;
    $("preview").src = imageData;
    $("preview").hidden = false;
    $("previewEmpty").hidden = true;
    $("analyze").disabled = false;
    setStatus("");
  } catch {
    if (req === photoReq) setStatus("이미지를 읽을 수 없어요. 다른 사진을 선택해 주세요.", true);
  }
};

$("analyze").onclick = async () => {
  if (!$("result").hidden && getIngredients().length
    && !confirm("다시 분석하면 지금 목록이 새 결과로 바뀌어요. 고친 내용은 사라져요. 계속할까요?")) return;
  const req = ++photoReq;
  $("analyze").disabled = true;
  setStatus("재료를 분석하고 있어요...", false, true);
  try {
    const data = await api("POST", "/api/recognize", { image: imageData });
    if (req !== photoReq) return;

    $("ingredients").replaceChildren();
    data.ingredients.forEach((item) => addRow(item.name, item.quantity));
    $("result").hidden = false;
    if (data.ingredients.length) {
      setStatus(`재료 ${data.ingredients.length}개를 찾았어요. 틀린 건 고쳐 주세요.`);
    } else {
      setStatus("식재료를 찾지 못했어요. 냉장고 안이 잘 보이게 다시 찍어 주세요. 아래에서 직접 입력할 수도 있어요.");
      addRow().focus();
    }
  } catch (e) {
    if (req === photoReq) setStatus(`${e.message} 사진 없이 재료를 직접 입력할 수도 있어요.`, true);
  } finally {
    if (req === photoReq) $("analyze").disabled = !imageData;
  }
};

$("add").onclick = () => addRow().focus();

// 사진 인식이 안 되거나(사용량 초과 등) 사진이 없어도 재료를 직접 적어 추천받을 수 있다
$("manual").onclick = () => {
  $("result").hidden = false;
  const empty = [...$("ingredients").querySelectorAll(".name")].find((input) => !input.value.trim());
  (empty || addRow()).focus();
};

// 사진을 끌어다 놓으면 파일 선택과 똑같이 처리한다
const dropzone = $("dropzone");
["dragenter", "dragover"].forEach((type) => dropzone.addEventListener(type, (e) => {
  e.preventDefault();
  dropzone.classList.add("dragover");
}));
["dragleave", "drop"].forEach((type) => dropzone.addEventListener(type, () => dropzone.classList.remove("dragover")));
dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  const file = e.dataTransfer.files[0];
  if (!file?.type.startsWith("image/")) {
    setStatus("이미지 파일만 올릴 수 있어요.", true);
    return;
  }
  $("photo").files = e.dataTransfer.files;
  $("photo").onchange();
});

// ---- 2단계: 레시피 ----

let shownTitles = []; // 같은 재료로 이미 보여 준 요리 (다시 추천 때 제외)
let lastIngredientsKey = "";
let recipeReq = 0; // 레시피 요청 순번. 프로필이 바뀌면 올려서 늦게 온 이전 결과를 버린다

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function listSection(title, items, className) {
  const wrap = el("div");
  wrap.append(el("h4", title, className));
  const list = el("ul");
  items.forEach((text) => list.append(el("li", text, className)));
  wrap.append(list);
  return wrap;
}

// 서버가 모델 재시도까지 포함해 최대 약 180초 안에 답하므로 그보다 오래 기다리지 않는다
const API_TIMEOUT_MS = 180000;

// 서버 API 호출. 실패하면 서버가 보낸 한국어 메시지로 Error를 던진다(e.status에 HTTP 상태, 연결 실패면 0).
// signal을 주면 그걸로 요청을 취소할 수 있다(e.name === "AbortError").
async function api(method, path, body, signal) {
  let res;
  const timeout = AbortSignal.timeout(API_TIMEOUT_MS);
  try {
    res = await fetch(path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (e) {
    if (signal?.aborted) throw Object.assign(new Error("요청을 취소했어요."), { name: "AbortError", status: 0 });
    const message = e.name === "TimeoutError"
      ? "응답이 너무 오래 걸려요. 잠시 뒤 다시 시도해 주세요." : "서버에 연결할 수 없어요. 인터넷 연결을 확인하고 다시 시도해 주세요.";
    throw Object.assign(new Error(message), { status: 0 });
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(data.error || "요청에 실패했어요. 다시 시도해 주세요."), { status: res.status });
  }
  return data;
}

// action: 카드 안에 넣을 버튼(저장 또는 삭제). 없으면 생략.
function renderRecipe(recipe, action) {
  const card = el("details", undefined, "recipe");
  const summary = el("summary");
  const missingText = recipe.missing.length ? ` · 없는 재료 ${recipe.missing.length}개` : " · 재료 모두 있음";
  summary.append(el("strong", recipe.title), el("br"),
    el("span", `${recipe.minutes}분 · ${recipe.difficulty}${missingText}`, "meta"));
  card.append(summary);

  const missing = new Set(recipe.missing);
  const have = recipe.ingredients.filter((i) => !missing.has(i.name));
  const amountOf = (name) => recipe.ingredients.find((i) => i.name === name)?.amount;
  const label = (name, amount) => (amount ? `${name} ${amount}` : name);
  card.append(listSection("가진 재료", have.map((i) => label(i.name, i.amount))));
  if (recipe.missing.length) {
    card.append(listSection("사야 할 재료", recipe.missing.map((n) => label(n, amountOf(n))), "missing"));
  }
  card.append(el("h4", "조리 순서"));
  const steps = el("ol");
  recipe.steps.forEach((step) => steps.append(el("li", step)));
  card.append(steps);
  if (action) card.append(action);
  return card;
}

function saveButton(recipe) {
  const button = el("button", "⭐ 이 레시피 저장", "primary");
  button.onclick = async () => {
    if (!currentProfile()) {
      setStatus("레시피를 저장하려면 위에서 프로필을 먼저 골라 주세요.", true);
      return;
    }
    button.disabled = true;
    try {
      await api("POST", `/api/profiles/${currentProfile().id}/recipes`, { recipe });
      button.textContent = "저장됨";
      setStatus(`"${recipe.title}"을(를) ${currentProfile().name}님의 레시피에 저장했어요.`);
    } catch (e) {
      setStatus(e.message, true);
      button.disabled = e.status === 409; // 이미 저장된 레시피면 계속 막아 둔다
    }
  };
  return button;
}

let recipeAbort = null; // 진행 중인 레시피 요청의 AbortController

function stopRecipeProgress() {
  recipeAbort?.abort();
  recipeAbort = null;
  $("recipeProgress").hidden = true;
  $("next").disabled = $("again").disabled = false;
  if (!$("recipes").children.length) $("recipeSection").hidden = true;
}

async function requestRecipes() {
  const ingredients = getIngredients();
  if (!ingredients.length) {
    setStatus("재료를 하나 이상 입력해 주세요. \"+ 재료 추가\"를 눌러 적을 수 있어요.", true);
    return;
  }
  if (ingredients.length > 50) {
    setStatus(`재료는 50개까지 넣을 수 있어요. 지금 ${ingredients.length}개라 덜 중요한 재료를 지워 주세요.`, true);
    return;
  }
  const key = JSON.stringify(ingredients);
  if (key !== lastIngredientsKey) { // 재료가 바뀌면 제외 목록을 새로 시작
    shownTitles = [];
    lastIngredientsKey = key;
  }
  const req = ++recipeReq;
  const controller = recipeAbort = new AbortController();
  $("next").disabled = $("again").disabled = true;
  setStatus("");
  const started = Date.now();
  const tick = () => { $("recipeElapsed").textContent = `(${Math.round((Date.now() - started) / 1000)}초 지남)`; };
  tick();
  const timer = setInterval(tick, 1000);
  $("recipeProgress").hidden = false;
  $("recipeSection").hidden = false;
  $("recipeSection").scrollIntoView({ behavior: "smooth" });
  $("cancelRecipe").focus({ preventScroll: true });
  try {
    const data = await api("POST", "/api/recipes", {
      ingredients,
      maxMinutes: Number($("maxMinutes").value) || null,
      servings: Number($("servings").value),
      exclude: shownTitles,
      profileId: currentProfile()?.id ?? null,
    }, controller.signal);
    if (req !== recipeReq) return;
    shownTitles.push(...data.recipes.map((r) => r.title));
    $("recipes").replaceChildren(...data.recipes.map((r) => renderRecipe(r, saveButton(r))));
    setStatus(`레시피 ${data.recipes.length}개를 찾았어요. 카드를 누르면 자세히 볼 수 있어요.`);
    $("recipeSection").scrollIntoView({ behavior: "smooth" });
    $("recipes").querySelector("summary")?.focus({ preventScroll: true }); // 취소 버튼이 사라져도 포커스가 길을 잃지 않게
  } catch (e) {
    if (req === recipeReq) setStatus(e.name === "AbortError" ? "레시피 추천을 취소했어요." : e.message, e.name !== "AbortError");
  } finally {
    clearInterval(timer);
    if (req === recipeReq) stopRecipeProgress();
  }
}

$("cancelRecipe").onclick = () => {
  stopRecipeProgress();
  $("next").focus();
};

$("next").onclick = requestRecipes;
$("again").onclick = requestRecipes;

// ---- 3단계: 프로필과 내 레시피 ----

const PROFILE_KEY = "fridge.profileId";
let profiles = [];
let editingId = null; // 수정 중인 프로필 id, 새로 만들면 null

function currentProfile() {
  return profiles.find((p) => String(p.id) === $("profile").value) || null;
}

const splitWords = (text) => text.split(/[,，、\n]+/).map((w) => w.trim()).filter(Boolean);

function rememberProfile(id) {
  try {
    if (id) localStorage.setItem(PROFILE_KEY, String(id));
    else localStorage.removeItem(PROFILE_KEY);
  } catch { /* 저장소를 못 써도 앱은 동작한다 */ }
}

function savedProfileId() {
  try { return localStorage.getItem(PROFILE_KEY); } catch { return null; }
}

function renderProfiles(selectId) {
  $("profile").replaceChildren(new Option("프로필 선택 안 함", ""),
    ...profiles.map((p) => new Option(p.name, p.id)));
  $("profile").value = profiles.some((p) => String(p.id) === String(selectId)) ? String(selectId) : "";
  return onProfileChange();
}

const CLEARED_MSG = "프로필이 바뀌어 이전 추천을 지웠어요. 다시 추천받아 주세요.";

// 단어 목록을 칩으로 보여 준다(입력이 어떻게 나뉘어 저장되는지 확인용)
function renderChips(container, words) {
  container.replaceChildren(...words.map((w) => el("span", w, "chip")));
}

// 추천 결과를 지웠으면 true를 돌려준다
function onProfileChange() {
  const p = currentProfile();
  rememberProfile(p?.id);
  ["editProfile", "deleteProfile", "showSaved"].forEach((id) => { $(id).disabled = !p; });
  const banned = p ? [...p.allergies, ...p.dislikes] : [];
  renderChips($("profileInfo"), banned);
  if (banned.length) $("profileInfo").prepend(el("span", "추천에서 빼는 재료"));
  $("profileInfo").hidden = !banned.length;
  // 프로필이 바뀌면 이전 추천은 새 조건(알레르기)에 맞지 않을 수 있으니 지운다.
  // 진행 중이던 추천 요청도 취소하고 결과를 버린다(늦게 와서 새 프로필 화면에 그려지지 않게)
  const cleared = !$("recipeSection").hidden;
  recipeReq++;
  shownTitles = [];
  $("recipes").replaceChildren();
  stopRecipeProgress();
  showMain();
  if (cleared) setStatus(CLEARED_MSG);
  return cleared;
}

async function loadProfiles(selectId = savedProfileId()) {
  try {
    profiles = (await api("GET", "/api/profiles")).profiles;
    return renderProfiles(selectId);
  } catch (e) {
    setStatus(e.message, true);
    return false;
  }
}

function openProfileForm(profile) {
  editingId = profile?.id ?? null;
  $("profileFormTitle").textContent = profile ? "프로필 수정" : "새 프로필";
  $("profileName").value = profile?.name ?? "";
  $("profileAllergies").value = profile?.allergies.join(", ") ?? "";
  $("profileDislikes").value = profile?.dislikes.join(", ") ?? "";
  $("profileError").textContent = "";
  $("saveProfile").disabled = false;
  updateChips();
  $("profileDialog").showModal();
  $("profileName").focus();
}

$("newProfile").onclick = () => openProfileForm(null);
$("editProfile").onclick = () => openProfileForm(currentProfile());
$("cancelProfile").onclick = () => $("profileDialog").close();
$("profile").onchange = onProfileChange;

function updateChips() {
  renderChips($("allergyChips"), splitWords($("profileAllergies").value));
  renderChips($("dislikeChips"), splitWords($("profileDislikes").value));
}
$("profileAllergies").oninput = updateChips;
$("profileDislikes").oninput = updateChips;

// 서버는 넘치는 단어를 말없이 잘라 내므로 저장 전에 알려 준다
function wordListError(label, words) {
  if (words.length > 20) return `${label}는 20개까지 입력할 수 있어요. 지금 ${words.length}개예요.`;
  const long = words.find((w) => w.length > 30);
  return long ? `${label}의 "${long.slice(0, 10)}…"이(가) 너무 길어요. 재료 하나는 30자까지예요. 쉼표로 나눴는지 확인해 주세요.` : "";
}

$("profileForm").onsubmit = async (event) => {
  event.preventDefault();
  const body = {
    name: $("profileName").value.trim(),
    allergies: splitWords($("profileAllergies").value),
    dislikes: splitWords($("profileDislikes").value),
  };
  const error = (!body.name && "이름을 입력해 주세요.")
    || wordListError("알레르기", body.allergies) || wordListError("못 먹는 재료", body.dislikes);
  $("profileError").textContent = error;
  if (error) return;
  $("saveProfile").disabled = true; // 두 번 눌러 같은 프로필이 두 번 만들어지지 않게
  try {
    const saved = editingId
      ? await api("PUT", `/api/profiles/${editingId}`, body)
      : await api("POST", "/api/profiles", body);
    $("profileDialog").close();
    const cleared = await loadProfiles(saved.id);
    setStatus(`${saved.name} 프로필을 저장했어요.${cleared ? ` ${CLEARED_MSG}` : ""}`);
  } catch (e) {
    $("profileError").textContent = e.message; // 모달 위에서는 아래 알림이 가려지므로 창 안에 보여 준다
  } finally {
    $("saveProfile").disabled = false;
  }
};

$("deleteProfile").onclick = async () => {
  const p = currentProfile();
  if (!p || !confirm(`${p.name} 프로필을 지울까요? 저장한 레시피도 모두 지워져요.`)) return;
  try {
    await api("DELETE", `/api/profiles/${p.id}`);
    const cleared = await loadProfiles(null);
    setStatus(`${p.name} 프로필을 지웠어요.${cleared ? ` ${CLEARED_MSG}` : ""}`);
  } catch (e) {
    setStatus(e.message, true);
  }
};

function showMain() {
  $("savedView").hidden = true;
  $("mainView").hidden = false;
}

const EMPTY_SAVED = "아직 저장한 레시피가 없어요. 추천받은 레시피에서 \"이 레시피 저장\"을 눌러 보세요.";
const savedTitle = (profile, count) => `${profile.name}님의 레시피 (${count}개)`;

function deleteSavedButton(profile, item) {
  const button = el("button", "삭제");
  button.onclick = async () => {
    if (!confirm(`"${item.title}" 레시피를 지울까요?`)) return;
    try {
      await api("DELETE", `/api/profiles/${profile.id}/recipes/${item.id}`);
      // 목록을 다시 받지 않고 이 카드만 뺀다(스크롤 위치도 그대로)
      button.closest(".recipe").remove();
      const left = $("savedList").children.length;
      $("savedTitle").textContent = savedTitle(profile, left);
      if (!left) $("savedList").append(el("p", EMPTY_SAVED, "empty"));
      setStatus(`"${item.title}" 레시피를 지웠어요.`);
    } catch (e) {
      setStatus(e.message, true);
    }
  };
  return button;
}

async function showSaved() {
  const p = currentProfile();
  if (!p) return;
  try {
    const { recipes } = await api("GET", `/api/profiles/${p.id}/recipes`);
    $("savedTitle").textContent = savedTitle(p, recipes.length);
    $("savedList").replaceChildren(...(recipes.length
      ? recipes.map((item) => {
        const card = renderRecipe(item.recipe, deleteSavedButton(p, item));
        // createdAt은 UTC("YYYY-MM-DD HH:MM:SS")라 내 시간대 날짜로 바꾼다
        const savedAt = new Date(`${item.createdAt.replace(" ", "T")}Z`).toLocaleDateString("sv-SE");
        card.querySelector("summary .meta").textContent += ` · 저장 ${savedAt}`;
        return card;
      })
      : [el("p", EMPTY_SAVED, "empty")]));
    $("mainView").hidden = true;
    $("savedView").hidden = false;
    $("savedView").scrollIntoView({ behavior: "smooth" });
    setStatus("");
  } catch (e) {
    setStatus(e.message, true);
  }
}

$("showSaved").onclick = showSaved;
$("backToMain").onclick = showMain;

loadProfiles();
