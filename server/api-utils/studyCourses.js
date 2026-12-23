/**
 * 학습실 과정과 수강 상태. study_courses, study_enrollments (id, data jsonb)를 서버만 읽고 쓴다.
 * 수강 행 id 는 `{courseId}:{userCode}` 이고 상태는 requested | approved | rejected 다.
 */
import { randomUUID } from 'node:crypto';

const COURSES = 'study_courses';
const ENROLLMENTS = 'study_enrollments';

function unwrap({ data, error }) {
  if (error) throw new TypeError(error.message || String(error));
  return data;
}

const all = async (client, table) => (unwrap(await client.from(table).select('data')) || []).map((r) => r.data);
const one = async (client, table, id) => unwrap(await client.from(table).select('data').eq('id', id))?.[0]?.data || null;
const put = async (client, table, data) => unwrap(await client.from(table).upsert([{ id: data.id, data }]));
const drop = async (client, table, id) => unwrap(await client.from(table).delete().eq('id', id));

// 같은 인스턴스 안에서는 한 번에 하나씩 처리한다. 서버 인스턴스가 여럿이면 이것만으로는 부족해서,
// 승인·배정은 쓴 뒤에 정원을 다시 세고, 신청은 먼저 있는 기록을 덮어쓰지 않게 쓴다.
let tail = Promise.resolve();
const serial = (fn) => (...args) => {
  const run = tail.then(() => fn(...args));
  tail = run.catch(() => {});
  return run;
};

export const listCourses = async (client) => (await all(client, COURSES)).sort((a, b) => a.createdAt - b.createdAt);
export const listEnrollments = (client) => all(client, ENROLLMENTS);

const validDay = (day) => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day)) && new Date(day).toISOString().startsWith(day);

async function findCourse(client, id) {
  const course = await one(client, COURSES, String(id));
  if (!course) throw new Error('과정을 찾을 수 없습니다.');
  return course;
}

export const saveCourse = serial(async (client, input, existingLectureIds, now = Date.now()) => {
  const name = String(input.name || '').trim();
  if (!name || name.length > 100) throw new Error('과정 이름은 1~100자로 입력해 주세요.');
  const description = String(input.description || '').trim();
  if (description.length > 2000) throw new Error('설명은 2000자까지 입력할 수 있습니다.');
  const lectureIds = [...new Set(Array.isArray(input.lectureIds) ? input.lectureIds : [])];
  if (lectureIds.length === 0 || lectureIds.some((id) => !existingLectureIds.includes(id))) throw new Error('강의를 한 개 이상 골라 주세요.');
  if (!['assigned', 'open'].includes(input.kind)) throw new Error('수강 방식을 골라 주세요.');
  const capacity = input.capacity ?? null;
  if (capacity !== null && !(Number.isInteger(capacity) && capacity >= 1)) throw new Error('정원은 1 이상의 정수로 입력해 주세요.');
  const dueDate = String(input.dueDate || '');
  if (dueDate && !validDay(dueDate)) throw new Error('학습 기한 날짜를 확인해 주세요.');
  const before = input.id ? await findCourse(client, input.id) : null;
  const course = {
    id: before?.id || randomUUID(),
    name,
    description,
    lectureIds,
    kind: input.kind,
    capacity,
    dueDate,
    accepting: input.accepting !== false,
    createdAt: before?.createdAt ?? now,
  };
  await put(client, COURSES, course);
  return course.id;
});

export const deleteCourse = serial(async (client, id) => {
  for (const e of await listEnrollments(client)) {
    if (e.courseId === id) await drop(client, ENROLLMENTS, e.id);
  }
  await drop(client, COURSES, String(id));
});

/** 삭제한 강의를 과정에서 뺀다. */
export const removeLectureFromCourses = serial(async (client, lectureId) => {
  for (const course of await listCourses(client)) {
    if (course.lectureIds.includes(lectureId)) {
      await put(client, COURSES, { ...course, lectureIds: course.lectureIds.filter((id) => id !== lectureId) });
    }
  }
});

const rowId = (courseId, userCode) => `${courseId}:${userCode}`;
const findRow = (client, courseId, userCode) => one(client, ENROLLMENTS, rowId(courseId, userCode));

/** 사용 중인 계정 가운데 수강 중인 인원. 중지한 계정은 자리를 차지하지 않는다. */
const takenSeats = async (client, courseId, activeCodes) =>
  (await listEnrollments(client)).filter((e) => e.courseId === courseId && e.status === 'approved' && activeCodes.includes(e.userCode)).length;

async function ensureSeat(client, course, activeCodes) {
  if (course.capacity !== null && (await takenSeats(client, course.id, activeCodes)) >= course.capacity) {
    throw new Error('정원이 찼습니다.');
  }
}

/** 승인·배정. 다른 인스턴스가 동시에 쓴 경우를 위해 쓴 뒤에 다시 세고, 넘었으면 되돌린다. */
async function approve(client, course, userCode, activeCodes, before) {
  await ensureSeat(client, course, activeCodes);
  await write(client, course.id, userCode, 'approved');
  if (course.capacity !== null && (await takenSeats(client, course.id, activeCodes)) > course.capacity) {
    if (before) await put(client, ENROLLMENTS, before);
    else await drop(client, ENROLLMENTS, rowId(course.id, userCode));
    throw new Error('정원이 찼습니다.');
  }
}

function ensureActive(userCode, activeCodes) {
  if (!activeCodes.includes(userCode)) throw new Error('사용 중인 계정이 아닙니다.');
}

const write = (client, courseId, userCode, status, at = Date.now()) =>
  put(client, ENROLLMENTS, { id: rowId(courseId, userCode), courseId, userCode, status, at });

async function pendingRow(client, courseId, userCode) {
  const row = await findRow(client, courseId, userCode);
  if (row?.status !== 'requested') throw new Error('승인 대기 중인 신청이 없습니다.');
  return row;
}

export const assignCourse = serial(async (client, courseId, userCode, activeCodes) => {
  const course = await findCourse(client, courseId);
  ensureActive(userCode, activeCodes);
  const before = await findRow(client, course.id, userCode);
  if (before?.status === 'approved') return;
  await approve(client, course, userCode, activeCodes, before);
});

export const approveRequest = serial(async (client, courseId, userCode, activeCodes) => {
  const course = await findCourse(client, courseId);
  const before = await pendingRow(client, course.id, userCode);
  ensureActive(userCode, activeCodes);
  await approve(client, course, userCode, activeCodes, before);
});

export const rejectRequest = serial(async (client, courseId, userCode) => {
  await pendingRow(client, courseId, userCode);
  await write(client, courseId, userCode, 'rejected');
});

export const removeEnrollment = serial((client, courseId, userCode) => drop(client, ENROLLMENTS, rowId(courseId, userCode)));

export const requestCourse = serial(async (client, courseId, userCode, activeCodes, now = Date.now()) => {
  const course = await findCourse(client, courseId);
  const row = await findRow(client, course.id, userCode);
  if (row && row.status !== 'rejected') throw new Error('이미 신청한 과정입니다.');
  if (course.kind !== 'open' || !course.accepting) throw new Error('지금은 신청할 수 없는 과정입니다.');
  ensureActive(userCode, activeCodes);
  await ensureSeat(client, course, activeCodes);
  const id = rowId(course.id, userCode);
  const data = { id, courseId: course.id, userCode, status: 'requested', at: now };
  // 읽은 뒤에 관리자가 배정했을 수 있다. 새 신청은 insert, 재신청은 「반려」인 행만 고친다.
  if (row) {
    const changed = unwrap(await client.from(ENROLLMENTS).update({ data }).eq('id', id).eq('data->>status', 'rejected').select('id'));
    if (!changed?.length) throw new Error('이미 신청한 과정입니다.');
  } else {
    const { error } = await client.from(ENROLLMENTS).insert([{ id, data }]);
    if (error?.code === '23505') throw new Error('이미 신청한 과정입니다.');
    unwrap({ error });
  }
});

export const cancelRequest = serial(async (client, courseId, userCode) => {
  await pendingRow(client, courseId, userCode);
  await drop(client, ENROLLMENTS, rowId(courseId, userCode));
});
