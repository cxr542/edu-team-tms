/** 과정의 계산 규칙. 화면과 서버가 함께 쓴다. */

/** 수강생별로 볼 수 있는 강의. 수강 중(approved)인 과정의 강의 합집합이다. */
export function accessMap(courses, enrollments) {
  const byCourse = new Map(courses.map((c) => [c.id, c.lectureIds]));
  const access = {};
  for (const e of enrollments) {
    if (e.status !== 'approved' || !byCourse.has(e.courseId)) continue;
    access[e.userCode] = [...new Set([...(access[e.userCode] || []), ...byCourse.get(e.courseId)])];
  }
  return access;
}

/** 한국 시간의 날짜(YYYY-MM-DD). */
export const koreaDay = (ms) => new Date(ms + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

export function courseProgress(course, progress, userCode, lectures, today) {
  const rows = (course.lectureIds || [])
    .map((id) => lectures.find((l) => l.id === id))
    .filter(Boolean)
    .map((l) => {
      const p = progress[`${l.id}:${userCode}`];
      return { done: Boolean(p?.done), ratio: p?.done ? 1 : Math.min(1, (p?.seen?.length || 0) / l.pages) };
    });
  // 완료는 모든 강의를 「완료로 표시」했을 때다. 쪽을 다 본 것만으로는 완료가 아니다.
  const complete = rows.length > 0 && rows.every((r) => r.done);
  const percent = rows.length ? Math.round((rows.reduce((sum, r) => sum + r.ratio, 0) / rows.length) * 100) : 0;
  return { percent, complete, overdue: Boolean(course.dueDate) && today > course.dueDate && !complete };
}
