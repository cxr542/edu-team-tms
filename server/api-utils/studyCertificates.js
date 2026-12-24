/**
 * 학습실 수료증 발급 기록. study_certificates (id = `{courseId}:{userCode}`, data jsonb)를 서버만 읽고 쓴다.
 * 과정의 수강생인지, 과정을 완료했는지는 부르는 쪽(studyRoom.js)이 확인한다.
 */
import { koreaDay } from '../../src/utils/studyCourses.js';

const TABLE = 'study_certificates';
const TRIES = 5;

function unwrap({ data, error }) {
  if (error) throw new TypeError(error.message || String(error));
  return data;
}

export const listCertificates = async (client) => (unwrap(await client.from(TABLE).select('data')) || []).map((r) => r.data);

/** 화면에 보낼 값. 누구의 것인지 나타내는 코드는 뺀다. */
export const sheetOf = ({ no, name, course, issuedOn }) => ({ no, name, course, issuedOn });

function nextNo(rows, year) {
  const last = rows.reduce((max, r) => (r.no.startsWith(`${year}-`) ? Math.max(max, Number(r.no.slice(5))) : max), 0);
  return `${year}-${String(last + 1).padStart(4, '0')}`;
}

// 같은 인스턴스 안에서는 하나씩 발급한다. 다른 인스턴스와 번호가 겹치면 번호의 고유 색인이 막아 다시 센다.
let tail = Promise.resolve();

async function issue(client, { courseId, userCode, name, course }, now) {
  const id = `${courseId}:${userCode}`;
  const issuedOn = koreaDay(now);
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const rows = await listCertificates(client);
    const mine = rows.find((r) => r.id === id);
    if (mine) return mine;
    const data = { id, courseId, userCode, no: nextNo(rows, issuedOn.slice(0, 4)), name, course, issuedOn };
    const { error } = await client.from(TABLE).insert([{ id, data }]);
    if (!error) return data;
    if (error.code !== '23505') unwrap({ error });
  }
  throw new Error('수료증 번호를 정하지 못했습니다. 잠시 후 다시 시도해 주세요.');
}

export function issueCertificate(client, input, now = Date.now()) {
  const run = tail.then(() => issue(client, input, now));
  tail = run.catch(() => {});
  return run;
}

export async function deleteCertificates(client, courseId) {
  for (const row of await listCertificates(client)) {
    if (row.courseId === courseId) unwrap(await client.from(TABLE).delete().eq('id', row.id));
  }
}
