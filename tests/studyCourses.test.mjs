import { beforeEach, describe, expect, it } from 'vitest';
import {
  approveRequest, assignCourse, cancelRequest, deleteCourse, listCourses, listEnrollments,
  rejectRequest, removeEnrollment, requestCourse, saveCourse,
} from '../server/api-utils/studyCourses.js';
import { accessMap, courseProgress, koreaDay } from '../src/utils/studyCourses.js';
import { makeFakeStudySupabase } from './helpers/fakeStudySupabase.mjs';

let db;
beforeEach(() => {
  db = makeFakeStudySupabase();
});
const EXISTING = ['l1', 'l2'];
const ACTIVE = ['A', 'b', 'c'];
const input = (extra = {}) => ({ name: '입문', description: '', lectureIds: ['l1'], kind: 'open', capacity: null, dueDate: '', accepting: true, ...extra });
const add = (extra, now = 1) => saveCourse(db, input(extra), EXISTING, now);
const rows = async () => (await listEnrollments(db)).map((e) => [e.userCode, e.status]);

describe('course rules', () => {
  it('opens lectures of approved courses only, without duplicates', () => {
    const courses = [{ id: 'x', lectureIds: ['l1', 'l2'] }, { id: 'y', lectureIds: ['l2', 'l3'] }, { id: 'z', lectureIds: ['l4'] }];
    const enrollments = [
      { courseId: 'x', userCode: 'A', status: 'approved' },
      { courseId: 'y', userCode: 'A', status: 'approved' },
      { courseId: 'z', userCode: 'A', status: 'requested' },
    ];
    expect(accessMap(courses, enrollments)).toEqual({ A: ['l1', 'l2', 'l3'] });
    expect(accessMap(courses, enrollments.slice(1))).toEqual({ A: ['l2', 'l3'] });
  });

  it('marks overdue from the day after the due date in Korea', () => {
    expect(koreaDay(Date.parse('2027-01-15T14:59:59Z'))).toBe('2027-01-15');
    expect(koreaDay(Date.parse('2027-01-15T15:00:00Z'))).toBe('2027-01-16');
    const course = { lectureIds: ['l1'], dueDate: '2027-01-15' };
    const lectures = [{ id: 'l1', pages: 2 }];
    expect(courseProgress(course, {}, 'A', lectures, '2027-01-15').overdue).toBe(false);
    expect(courseProgress(course, {}, 'A', lectures, '2027-01-16').overdue).toBe(true);
    expect(courseProgress(course, { 'l1:A': { done: true, seen: [] } }, 'A', lectures, '2027-01-16')).toEqual({ percent: 100, complete: true, overdue: false });
  });

  it('averages the lectures that still exist', () => {
    const course = { lectureIds: ['l1', 'gone', 'l2'], dueDate: '' };
    const lectures = [{ id: 'l1', pages: 4 }, { id: 'l2', pages: 2 }];
    const progress = { 'l1:A': { done: false, seen: [1], read: [1] }, 'l2:A': { done: true, seen: [] } };
    expect(courseProgress(course, progress, 'A', lectures, '2027-01-01')).toEqual({ percent: 63, complete: false, overdue: false });
    expect(courseProgress({ lectureIds: ['gone'] }, {}, 'A', lectures, '2027-01-01')).toEqual({ percent: 0, complete: false, overdue: false });
  });
});

describe('course storage', () => {
  it('refuses an empty name, no lecture, an unknown lecture, a bad capacity or date', async () => {
    await expect(add({ name: ' ' })).rejects.toThrow('과정 이름');
    await expect(add({ lectureIds: [] })).rejects.toThrow('강의를');
    await expect(add({ lectureIds: ['nope'] })).rejects.toThrow('강의를');
    await expect(add({ capacity: 0 })).rejects.toThrow('정원');
    await expect(add({ capacity: 1.5 })).rejects.toThrow('정원');
    await expect(add({ dueDate: '2027-13-40' })).rejects.toThrow('기한');
    await expect(add({ kind: 'other' })).rejects.toThrow('방식');
    expect(await listCourses(db)).toEqual([]);
  });

  it('keeps the creation time and id when a course is edited', async () => {
    const id = await add({}, 5);
    await saveCourse(db, { ...input({ name: '심화' }), id }, EXISTING, 9);
    expect((await listCourses(db)).map((c) => [c.id, c.name, c.createdAt])).toEqual([[id, '심화', 5]]);
    await expect(saveCourse(db, { ...input(), id: 'nope' }, EXISTING, 9)).rejects.toThrow('과정을 찾을 수 없습니다.');
  });

  it('moves a request through approve, reject and reapply', async () => {
    const id = await add();
    await requestCourse(db, id, 'A', ACTIVE, 1);
    await rejectRequest(db, id, 'A');
    expect(await rows()).toEqual([['A', 'rejected']]);
    await requestCourse(db, id, 'A', ACTIVE, 2);
    await approveRequest(db, id, 'A', ACTIVE);
    expect(await rows()).toEqual([['A', 'approved']]);
    await expect(approveRequest(db, id, 'A', ACTIVE)).rejects.toThrow('승인 대기');
    await removeEnrollment(db, id, 'A');
    expect(await rows()).toEqual([]);
  });

  it('cancels only a pending request', async () => {
    const id = await add();
    await requestCourse(db, id, 'A', ACTIVE, 1);
    await cancelRequest(db, id, 'A');
    expect(await rows()).toEqual([]);
    await assignCourse(db, id, 'A', ACTIVE);
    await expect(cancelRequest(db, id, 'A')).rejects.toThrow('승인 대기');
  });

  it('keeps one row when the same learner requests twice', async () => {
    const id = await add();
    const results = await Promise.allSettled([requestCourse(db, id, 'A', ACTIVE, 1), requestCourse(db, id, 'A', ACTIVE, 1)]);
    expect(results.map((r) => r.reason?.message)).toEqual([undefined, '이미 신청한 과정입니다.']);
    expect(await rows()).toHaveLength(1);
  });

  it('never approves or assigns beyond capacity, counting active accounts only', async () => {
    const id = await add({ capacity: 1 });
    await requestCourse(db, id, 'b', ACTIVE, 1);
    await assignCourse(db, id, 'A', ACTIVE);
    await expect(approveRequest(db, id, 'b', ACTIVE)).rejects.toThrow('정원이 찼습니다.');
    await expect(assignCourse(db, id, 'c', ACTIVE)).rejects.toThrow('정원이 찼습니다.');
    await expect(requestCourse(db, id, 'c', ACTIVE, 1)).rejects.toThrow('정원이 찼습니다.');
    await approveRequest(db, id, 'b', ['b', 'c']); // A 가 중지되면 자리가 난다
    await expect(assignCourse(db, id, 'stopped', ACTIVE)).rejects.toThrow('계정');
  });

  it('refuses a request to an assigned course or one not accepting', async () => {
    const assigned = await add({ kind: 'assigned' });
    const closed = await add({ accepting: false });
    await expect(requestCourse(db, assigned, 'A', ACTIVE, 1)).rejects.toThrow('신청할 수 없는');
    await expect(requestCourse(db, closed, 'A', ACTIVE, 1)).rejects.toThrow('신청할 수 없는');
  });

  it('deletes enrollments with the course and leaves progress', async () => {
    const id = await add();
    await assignCourse(db, id, 'A', ACTIVE);
    db.tables.study_progress.push({ id: 'l1:A', data: { id: 'l1:A' } });
    await deleteCourse(db, id);
    expect([await listCourses(db), await listEnrollments(db), db.tables.study_progress.length]).toEqual([[], [], 1]);
  });
});

describe('course storage across server instances', () => {
  const second = () => import('../server/api-utils/studyCourses.js?second');

  it('never ends over capacity when two instances assign at once', async () => {
    const other = await second();
    const id = await add({ capacity: 1 });
    await Promise.allSettled([assignCourse(db, id, 'A', ACTIVE), other.assignCourse(db, id, 'b', ACTIVE)]);
    expect((await rows()).filter(([, status]) => status === 'approved').length).toBeLessThanOrEqual(1);
  });

  it('puts a pending request back when the approval finds no seat left', async () => {
    const other = await second();
    const id = await add({ capacity: 1 });
    await requestCourse(db, id, 'b', ACTIVE, 1);
    await Promise.allSettled([approveRequest(db, id, 'b', ACTIVE), other.assignCourse(db, id, 'A', ACTIVE)]);
    const after = await rows();
    expect(after.filter(([, status]) => status === 'approved').length).toBeLessThanOrEqual(1);
    expect(after.find(([code]) => code === 'b')).toBeDefined();
  });

  it('does not let a request overwrite an assignment made at the same time', async () => {
    const other = await second();
    for (const first of ['request', 'assign']) {
      for (const rejected of [false, true]) {
        const id = await add();
        if (rejected) {
          await requestCourse(db, id, 'A', ACTIVE, 1);
          await rejectRequest(db, id, 'A');
        }
        const calls = [() => requestCourse(db, id, 'A', ACTIVE, 2), () => other.assignCourse(db, id, 'A', ACTIVE)];
        if (first === 'assign') calls.reverse();
        await Promise.allSettled(calls.map((call) => call()));
        const mine = (await listEnrollments(db)).find((e) => e.courseId === id);
        expect([first, rejected, mine.status]).toEqual([first, rejected, 'approved']);
      }
    }
  });
});
