import { TEAM_LEADER_MEMBER_CODE } from '../constants/kpiMembers.js';

/** /admin 은 관리자(팀장 코드로 기록), 구성원 주소는 팀원. 공개 주소에는 학습실이 없다. */
export function resolveStudyRoomRole(route) {
  if (route?.scope === 'admin') return { isAdmin: true, userCode: TEAM_LEADER_MEMBER_CODE };
  if (route?.scope === 'user' && route.memberCode) return { isAdmin: false, userCode: route.memberCode };
  return null;
}
