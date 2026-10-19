// Usage: node scripts/validate-questions.js
const fs = require("fs");
const path = require("path");

const CATEGORIES = ["한국사", "과학", "지리", "일반상식"];
const PER_CATEGORY = 10;
const DIFFICULTY_PER_CATEGORY = { easy: 4, medium: 4, hard: 2 };
const FIELDS = ["id", "category", "question", "choices", "answerIndex", "difficulty", "explanation", "source"];

const file = path.join(__dirname, "..", "data", "questions.json");
const questions = JSON.parse(fs.readFileSync(file, "utf8"));
const errors = [];

function isEmpty(v) {
  return v === undefined || v === null || (typeof v === "string" && v.trim() === "");
}

function checkQuestion(q, i) {
  const at = `#${i} (${q.id ?? "id 없음"})`;
  for (const f of FIELDS) if (isEmpty(q[f])) errors.push(`${at}: 빈 필드 ${f}`);
  if (!CATEGORIES.includes(q.category)) errors.push(`${at}: 알 수 없는 카테고리 ${q.category}`);
  if (!(q.difficulty in DIFFICULTY_PER_CATEGORY)) errors.push(`${at}: 알 수 없는 난이도 ${q.difficulty}`);
  if (!Array.isArray(q.choices) || q.choices.length !== 4) {
    errors.push(`${at}: 보기는 4개여야 함`);
    return;
  }
  if (q.choices.some(isEmpty)) errors.push(`${at}: 빈 보기`);
  if (new Set(q.choices.map((c) => String(c).trim())).size !== 4) errors.push(`${at}: 중복 보기`);
  if (!Number.isInteger(q.answerIndex) || q.answerIndex < 0 || q.answerIndex > 3) {
    errors.push(`${at}: answerIndex는 0~3 정수여야 함`);
  }
}

function checkCounts() {
  if (questions.length !== CATEGORIES.length * PER_CATEGORY) {
    errors.push(`총 문제 수 ${questions.length} (기대 ${CATEGORIES.length * PER_CATEGORY})`);
  }
  for (const cat of CATEGORIES) {
    const inCat = questions.filter((q) => q.category === cat);
    if (inCat.length !== PER_CATEGORY) errors.push(`${cat}: ${inCat.length}문제 (기대 ${PER_CATEGORY})`);
    for (const [level, want] of Object.entries(DIFFICULTY_PER_CATEGORY)) {
      const got = inCat.filter((q) => q.difficulty === level).length;
      if (got !== want) errors.push(`${cat}: ${level} ${got}문제 (기대 ${want})`);
    }
  }
}

function checkIds() {
  const seen = new Set();
  for (const q of questions) {
    if (seen.has(q.id)) errors.push(`id 중복: ${q.id}`);
    seen.add(q.id);
  }
}

if (!Array.isArray(questions)) {
  console.error("questions.json은 배열이어야 함");
  process.exit(1);
}
questions.forEach(checkQuestion);
checkCounts();
checkIds();

if (errors.length) {
  console.error(`검증 실패 (${errors.length}건):\n- ${errors.join("\n- ")}`);
  process.exit(1);
}
console.log(`검증 통과: ${questions.length}문제, 카테고리 ${CATEGORIES.length}개`);
