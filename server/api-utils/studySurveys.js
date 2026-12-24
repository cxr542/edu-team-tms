/**
 * 학습실 만족도 조사. study_surveys (id = `{courseId}:{userCode}`, data jsonb)를 서버만 읽고 쓴다.
 * 과정의 수강생인지, 과정을 완료했는지는 부르는 쪽(studyRoom.js)이 확인한다.
 */
import { COMMENT_MAX, SURVEY_QUESTIONS } from '../../src/utils/studySurvey.js';

const TABLE = 'study_surveys';

function unwrap({ data, error }) {
  if (error) throw new TypeError(error.message || String(error));
  return data;
}

export const listSurveys = async (client) => (unwrap(await client.from(TABLE).select('data')) || []).map((r) => r.data);

export async function saveSurvey(client, { courseId, userCode, scores, comment }, now = Date.now()) {
  const valid = Array.isArray(scores) && scores.length === SURVEY_QUESTIONS.length && scores.every((n) => Number.isInteger(n) && n >= 1 && n <= 5);
  if (!valid) throw new Error('모든 문항에 1~5점으로 답해 주세요.');
  const text = String(comment || '').trim();
  if (text.length > COMMENT_MAX) throw new Error(`의견은 ${COMMENT_MAX}자까지 입력할 수 있습니다.`);
  const id = `${courseId}:${userCode}`;
  const { error } = await client.from(TABLE).insert([{ id, data: { id, courseId, userCode, scores, comment: text, at: now } }]);
  if (error?.code === '23505') throw new Error('이미 응답한 과정입니다.');
  unwrap({ error });
}

export async function deleteSurveys(client, courseId) {
  for (const row of await listSurveys(client)) {
    if (row.courseId === courseId) unwrap(await client.from(TABLE).delete().eq('id', row.id));
  }
}

/** 관리자에게 보낼 과정별 집계. 누가 냈는지는 담지 않고, 의견은 순서로 짐작하지 못하게 글자순으로 둔다. */
export function surveyResults(rows) {
  const byCourse = {};
  for (const row of rows) (byCourse[row.courseId] ||= []).push(row);
  return Object.fromEntries(Object.entries(byCourse).map(([courseId, list]) => [courseId, {
    count: list.length,
    averages: SURVEY_QUESTIONS.map((_, i) => Math.round((list.reduce((sum, r) => sum + r.scores[i], 0) / list.length) * 10) / 10),
    comments: list.map((r) => r.comment).filter(Boolean).sort(),
  }]));
}
