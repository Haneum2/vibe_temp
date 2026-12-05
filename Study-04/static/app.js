const MAX_SIDE = 1024;
const $ = (id) => document.getElementById(id);

let imageData = null; // 줄인 사진의 data URL

let statusTimer = null;

// 화면 아래 알림. loading이면 사라지지 않고, 나머지는 몇 초 뒤 사라진다.
function setStatus(text, isError = false, loading = false) {
  clearTimeout(statusTimer);
  $("status").textContent = text;
  $("status").classList.toggle("error", isError);
  $("status").classList.toggle("loading", loading);
  if (text && !loading) statusTimer = setTimeout(() => setStatus(""), isError ? 8000 : 5000);
}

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
  imageData = null;
  $("analyze").disabled = true;
  if (!file) return;
  try {
    imageData = await shrinkImage(file);
    $("preview").src = imageData;
    $("preview").hidden = false;
    $("previewEmpty").hidden = true;
    $("analyze").disabled = false;
    setStatus("");
  } catch {
    setStatus("이미지를 읽을 수 없어요. 다른 사진을 선택해 주세요.", true);
  }
};

$("analyze").onclick = async () => {
  $("analyze").disabled = true;
  setStatus("재료를 분석하고 있어요...", false, true);
  try {
    const res = await fetch("/api/recognize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: imageData }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "분석에 실패했어요. 다시 시도해 주세요.");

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
    setStatus(e.message === "Failed to fetch" ? "서버에 연결할 수 없어요." : e.message, true);
  } finally {
    $("analyze").disabled = false;
  }
};

$("add").onclick = () => addRow().focus();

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

// 서버 API 호출. 실패하면 서버가 보낸 한국어 메시지로 Error를 던진다.
async function api(method, path, body) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("서버에 연결할 수 없어요.");
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "요청에 실패했어요. 다시 시도해 주세요.");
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
      button.disabled = e.message.includes("이미 저장"); // 중복이면 계속 막아 둔다
    }
  };
  return button;
}

async function requestRecipes() {
  const ingredients = getIngredients();
  if (!ingredients.length) {
    setStatus("재료를 하나 이상 입력해 주세요.", true);
    return;
  }
  const key = JSON.stringify(ingredients);
  if (key !== lastIngredientsKey) { // 재료가 바뀌면 제외 목록을 새로 시작
    shownTitles = [];
    lastIngredientsKey = key;
  }
  $("next").disabled = $("again").disabled = true;
  setStatus("레시피를 만들고 있어요... 30초 넘게 걸릴 수 있어요.", false, true);
  try {
    const data = await api("POST", "/api/recipes", {
      ingredients,
      maxMinutes: Number($("maxMinutes").value) || null,
      servings: Number($("servings").value),
      exclude: shownTitles,
      profileId: currentProfile()?.id ?? null,
    });
    shownTitles.push(...data.recipes.map((r) => r.title));
    $("recipes").replaceChildren(...data.recipes.map((r) => renderRecipe(r, saveButton(r))));
    $("recipeSection").hidden = false;
    setStatus(`레시피 ${data.recipes.length}개를 찾았어요. 카드를 누르면 자세히 볼 수 있어요.`);
    $("recipeSection").scrollIntoView({ behavior: "smooth" });
  } catch (e) {
    setStatus(e.message, true);
  } finally {
    $("next").disabled = $("again").disabled = false;
  }
}

$("next").onclick = requestRecipes;
$("again").onclick = requestRecipes;

// ---- 3단계: 프로필과 내 레시피 ----

const PROFILE_KEY = "fridge.profileId";
let profiles = [];
let editingId = null; // 수정 중인 프로필 id, 새로 만들면 null

function currentProfile() {
  return profiles.find((p) => String(p.id) === $("profile").value) || null;
}

const splitWords = (text) => text.split(",").map((w) => w.trim()).filter(Boolean);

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
  $("profile").replaceChildren(new Option("선택 안 함", ""),
    ...profiles.map((p) => new Option(p.name, p.id)));
  $("profile").value = profiles.some((p) => String(p.id) === String(selectId)) ? String(selectId) : "";
  onProfileChange();
}

function onProfileChange() {
  const p = currentProfile();
  rememberProfile(p?.id);
  ["editProfile", "deleteProfile", "showSaved"].forEach((id) => { $(id).disabled = !p; });
  const banned = p ? [...p.allergies, ...p.dislikes] : [];
  $("profileInfo").textContent = banned.length ? `레시피 추천에서 빼는 재료: ${banned.join(", ")}` : "";
  // 프로필이 바뀌면 이전 추천은 새 조건(알레르기)에 맞지 않을 수 있으니 지운다
  shownTitles = [];
  $("recipes").replaceChildren();
  $("recipeSection").hidden = true;
  showMain();
}

async function loadProfiles(selectId = savedProfileId()) {
  try {
    profiles = (await api("GET", "/api/profiles")).profiles;
    renderProfiles(selectId);
  } catch (e) {
    setStatus(e.message, true);
  }
}

function openProfileForm(profile) {
  editingId = profile?.id ?? null;
  $("profileFormTitle").textContent = profile ? "프로필 수정" : "새 프로필";
  $("profileName").value = profile?.name ?? "";
  $("profileAllergies").value = profile?.allergies.join(", ") ?? "";
  $("profileDislikes").value = profile?.dislikes.join(", ") ?? "";
  $("profileDialog").showModal();
  $("profileName").focus();
}

$("newProfile").onclick = () => openProfileForm(null);
$("editProfile").onclick = () => openProfileForm(currentProfile());
$("cancelProfile").onclick = () => $("profileDialog").close();
$("profile").onchange = onProfileChange;

$("profileForm").onsubmit = async (event) => {
  event.preventDefault();
  const body = {
    name: $("profileName").value.trim(),
    allergies: splitWords($("profileAllergies").value),
    dislikes: splitWords($("profileDislikes").value),
  };
  try {
    const saved = editingId
      ? await api("PUT", `/api/profiles/${editingId}`, body)
      : await api("POST", "/api/profiles", body);
    $("profileDialog").close();
    await loadProfiles(saved.id);
    setStatus(`${saved.name} 프로필을 저장했어요.`);
  } catch (e) {
    setStatus(e.message, true);
  }
};

$("deleteProfile").onclick = async () => {
  const p = currentProfile();
  if (!p || !confirm(`${p.name} 프로필을 지울까요? 저장한 레시피도 모두 지워져요.`)) return;
  try {
    await api("DELETE", `/api/profiles/${p.id}`);
    await loadProfiles(null);
    setStatus(`${p.name} 프로필을 지웠어요.`);
  } catch (e) {
    setStatus(e.message, true);
  }
};

function showMain() {
  $("savedView").hidden = true;
  $("mainView").hidden = false;
}

function deleteSavedButton(profile, item) {
  const button = el("button", "삭제");
  button.onclick = async () => {
    if (!confirm(`"${item.title}" 레시피를 지울까요?`)) return;
    try {
      await api("DELETE", `/api/profiles/${profile.id}/recipes/${item.id}`);
      await showSaved();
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
    $("savedTitle").textContent = `${p.name}님의 레시피 (${recipes.length}개)`;
    $("savedList").replaceChildren(...(recipes.length
      ? recipes.map((item) => {
        const card = renderRecipe(item.recipe, deleteSavedButton(p, item));
        card.querySelector("summary .meta").textContent += ` · 저장 ${item.createdAt.slice(0, 10)}`;
        return card;
      })
      : [el("p", "아직 저장한 레시피가 없어요. 추천받은 레시피에서 \"이 레시피 저장\"을 눌러 보세요.", "empty")]));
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
