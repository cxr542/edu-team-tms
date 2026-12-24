/**
 * 학습실 공지. study_notices(공지)와 study_notice_reads(id = `{noticeId}:{userCode}`)를 서버만 읽고 쓴다.
 * 읽음을 공지와 나눈 것은 여러 사람이 동시에 읽어도 서로 덮어쓰지 않게 하려는 것이다.
 */
import { randomUUID } from 'node:crypto';

const NOTICES = 'study_notices';
const READS = 'study_notice_reads';
export const MAX_TITLE = 80;
export const MAX_BODY = 2000;

function unwrap({ data, error }) {
  if (error) throw new TypeError(error.message || String(error));
  return data;
}

const list = async (client, table) => (unwrap(await client.from(table).select('data')) || []).map((r) => r.data);

/** 최신 순. */
export const listNotices = async (client) => (await list(client, NOTICES)).sort((a, b) => b.createdAt - a.createdAt);
export const listReads = (client) => list(client, READS);

export async function createNotice(client, { title, body, courseId }, courseIds, now = Date.now()) {
  const heading = typeof title === 'string' ? title.trim() : '';
  const text = typeof body === 'string' ? body.trim() : '';
  if (!heading || heading.length > MAX_TITLE) throw new Error('제목을 80자 안으로 적어 주세요.');
  if (!text || text.length > MAX_BODY) throw new Error('내용을 2,000자 안으로 적어 주세요.');
  if (courseId && !courseIds.includes(courseId)) throw new Error('과정을 찾을 수 없습니다.');
  const id = randomUUID();
  unwrap(await client.from(NOTICES).insert([{ id, data: { id, title: heading, body: text, courseId: courseId || '', createdAt: now } }]));
  return id;
}

export async function markNoticeRead(client, noticeId, userCode, now = Date.now()) {
  const id = `${noticeId}:${userCode}`;
  const { error } = await client.from(READS).insert([{ id, data: { id, noticeId, userCode, readAt: now } }]);
  if (error && error.code !== '23505') unwrap({ error });
}

export async function deleteNotice(client, id) {
  for (const read of await listReads(client)) {
    if (read.noticeId === id) unwrap(await client.from(READS).delete().eq('id', read.id));
  }
  unwrap(await client.from(NOTICES).delete().eq('id', id));
}

export async function deleteCourseNotices(client, courseId) {
  for (const notice of await listNotices(client)) {
    if (notice.courseId === courseId) await deleteNotice(client, notice.id);
  }
}
