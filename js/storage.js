// 순위 저장소. 지금은 localStorage, 나중에 서버 API로 바꿔도 호출부가 그대로이도록 async로 둔다.
// localStorage를 쓸 수 없으면(차단, 용량 초과 등) Promise가 reject된다.
import { rankEntries } from "./game.js";

const KEY = "quiz-ranking-v1";

function read() {
  const raw = localStorage.getItem(KEY);
  try {
    const list = JSON.parse(raw ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return []; // 깨진 데이터는 빈 순위로 취급
  }
}

export async function getRanking() {
  return rankEntries(read());
}

// 저장 후 정렬·10개 제한이 적용된 순위를 돌려준다.
export async function saveEntry(entry) {
  const ranking = rankEntries([...read(), entry]);
  localStorage.setItem(KEY, JSON.stringify(ranking));
  return ranking;
}
