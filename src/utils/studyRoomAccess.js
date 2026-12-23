/** 관리자 계정. 구성원 코드(A·B·C)와 겹치지 않아 팀장도 /yhkim 에서는 수강생이 된다. */
export const STUDY_ADMIN_CODE = 'admin';

/** /admin 은 관리자, 구성원 주소는 수강생. 공개 주소에는 학습실이 없다. */
export function resolveStudyRoomRole(route) {
  if (route?.scope === 'admin') return { isAdmin: true, userCode: STUDY_ADMIN_CODE };
  if (route?.scope === 'user' && route.memberCode) return { isAdmin: false, userCode: route.memberCode };
  return null;
}
