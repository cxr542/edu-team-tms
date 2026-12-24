export const noticeDay = (at) => new Date(at).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', timeZone: 'Asia/Seoul' });
export const noticeTarget = (n) => `[${n.courseId ? n.courseName || '삭제된 과정' : '전체'}]`;
