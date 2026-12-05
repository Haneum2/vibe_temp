// 순위 저장소. 지금은 localStorage, 나중에 서버 API로 바꿔도 호출부가 그대로이도록 async로 둔다.
// localStorage를 쓸 수 없으면(차단, 용량 초과 등) Promise가 reject된다.
import { rankEntries } from "./game.js";

const KEY = "quiz-ranking-v1";

// 순위는 게임 방식(modeKey)마다 따로. 전체 방식은 예전 키를 그대로 쓴다.
function keyFor(mode) {
  return mode === "full" ? KEY : `${KEY}:${mode}`;
}

function read(mode) {
  const raw = localStorage.getItem(keyFor(mode));
  try {
    const list = JSON.parse(raw ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return []; // 깨진 데이터는 빈 순위로 취급
  }
}

export async function getRanking(mode = "full") {
  return rankEntries(read(mode));
}

// 저장 후 정렬·10개 제한이 적용된 순위를 돌려준다.
export async function saveEntry(entry, mode = "full") {
  const ranking = rankEntries([...read(mode), entry]);
  localStorage.setItem(keyFor(mode), JSON.stringify(ranking));
  return ranking;
}

// ── 프로필 · 플레이 기록 · 백업 ──
const PROFILE_KEY = "quiz-profile-v1";
const HISTORY_KEY = "quiz-history-v1";
const HISTORY_MAX = 500; // ponytail: 오래된 기록은 버린다. 장기 통계가 필요하면 집계값을 따로 저장
const PREFIX = "quiz-"; // 이 앱이 쓰는 키는 모두 이 접두사로 시작한다

function readJson(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

export async function getProfile() {
  return readJson(PROFILE_KEY, null);
}

export async function saveProfile(profile) {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
}

export async function getHistory() {
  const list = readJson(HISTORY_KEY, []);
  return Array.isArray(list) ? list.filter((r) => r && typeof r === "object") : [];
}

export async function addRecord(record) {
  const list = [...(await getHistory()), record].slice(-HISTORY_MAX);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
}

function appKeys() {
  return Object.keys(localStorage).filter((k) => k.startsWith(PREFIX));
}

export async function exportData() {
  return { app: "quiz", version: 1, exportedAt: new Date().toISOString(), data: Object.fromEntries(appKeys().map((k) => [k, localStorage.getItem(k)])) };
}

export async function resetData() {
  appKeys().forEach((k) => localStorage.removeItem(k));
}

// 백업 파일은 사용자가 고른 외부 파일이므로 형식을 확인한 뒤에만 덮어쓴다.
export function parseBackup(text) {
  const backup = JSON.parse(text);
  const data = backup?.app === "quiz" ? backup.data : null;
  if (!data || typeof data !== "object") throw new Error("퀴즈 백업 파일이 아니에요.");
  const entries = Object.entries(data);
  if (!entries.every(([k, v]) => k.startsWith(PREFIX) && typeof v === "string")) throw new Error("백업 파일 내용이 올바르지 않아요.");
  entries.forEach(([, v]) => JSON.parse(v)); // 값도 JSON이어야 한다
  return data;
}

function writeAll(data) {
  Object.entries(data).forEach(([k, v]) => localStorage.setItem(k, v));
}

// 쓰다가 실패하면(용량 초과 등) 원래 데이터로 되돌리고 reject.
export async function restoreData(data) {
  const before = (await exportData()).data;
  await resetData();
  try {
    writeAll(data);
  } catch (err) {
    await resetData();
    writeAll(before);
    throw err;
  }
}
