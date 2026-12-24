/** 퀴즈의 문제 규칙과 채점. 화면과 서버가 함께 쓴다. */
export const QUIZ_MAX = 5;
export const PASS_RATIO = 0.8;
export const OX = ['O', 'X'];
const MAX_TEXT = 500;
const MAX_OPTION = 200;
const CHOICES = 4;

export const neededCorrect = (total) => Math.ceil(total * PASS_RATIO);

const textWithin = (value, max, label) => {
  const text = String(value ?? '').trim();
  if (!text) throw new Error(`${label} 입력해 주세요.`);
  if (text.length > max) throw new Error(`${label} ${max}자 이내로 입력해 주세요.`);
  return text;
};

export function cleanQuestions(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > QUIZ_MAX) {
    throw new Error(`문제는 1개부터 ${QUIZ_MAX}개까지 넣을 수 있습니다.`);
  }
  return input.map((q, i) => {
    const n = `${i + 1}번`;
    if (q?.type !== 'ox' && q?.type !== 'choice') throw new Error(`${n} 문제의 유형을 골라 주세요.`);
    const text = textWithin(q.text, MAX_TEXT, `${n} 문제를`);
    let options = [...OX];
    if (q.type === 'choice') {
      if (!Array.isArray(q.options) || q.options.length !== CHOICES) throw new Error(`${n} 문제에는 보기 ${CHOICES}개가 필요합니다.`);
      options = q.options.map((o) => textWithin(o, MAX_OPTION, `${n} 문제의 보기를`));
    }
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= options.length) throw new Error(`${n} 문제의 정답을 골라 주세요.`);
    return { type: q.type, text, options, answer: q.answer };
  });
}

export function grade(questions, answers) {
  const wrong = questions.flatMap((q, i) => (answers[i] === q.answer ? [] : [i]));
  const total = questions.length;
  const score = total - wrong.length;
  const needed = neededCorrect(total);
  return { score, total, needed, passed: score >= needed, wrong };
}

/** 수강생에게 보내는 모양. 정답은 담지 않는다. */
export const publicQuiz = (row) => ({
  version: row.version,
  questions: row.questions.map(({ type, text, options }) => ({ type, text, options })),
});
