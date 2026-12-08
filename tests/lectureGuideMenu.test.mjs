import { describe, expect, it } from 'vitest';
import { resolveAppModuleId } from '../src/utils/appRoute.js';
import { NAV_GROUP_DEFAULT_ORDER } from '../src/utils/navOrder.js';
import { DEFAULT_NAV_LABELS, NAV_LABEL_IDS } from '../src/constants/navLabels.js';
import { MEMBER_WORK_MODULES, TEAM_COMMON_MODULES } from '../src/constants/teamAccess.js';
import { canAccessTeamModule } from '../src/hooks/useTeamAccess.js';
import { normalizeViewerMenuVisibility } from '../src/constants/viewerMenu.js';
import { LECTURE_HOME_ID, isLectureGuideDocId } from '../src/constants/referenceDocs.js';

describe('강의 가이드·강의일지 메뉴 (사용자 업무)', () => {
  it('강의 가이드는 별도 모듈로 인식된다', () => {
    expect(resolveAppModuleId('lecture-guide')).toBe('lecture-guide');
  });

  it('사이드바 사용자 업무 그룹에만 있고 관리·공통에는 없다', () => {
    expect(NAV_GROUP_DEFAULT_ORDER.memberWork).toEqual(
      expect.arrayContaining(['lecture-guide', 'lecture-journal'])
    );
    expect(NAV_GROUP_DEFAULT_ORDER.common).not.toContain('lecture-journal');
    expect(NAV_GROUP_DEFAULT_ORDER.common).not.toContain('lecture-guide');
  });

  it('이름 설정에 강의 가이드가 있다', () => {
    expect(NAV_LABEL_IDS).toContain('lecture-guide');
    expect(DEFAULT_NAV_LABELS['lecture-guide']).toBe('강의 가이드');
  });

  it('두 메뉴 모두 구성원 범위에서 접근 가능하다', () => {
    for (const mod of ['lecture-guide', 'lecture-journal']) {
      expect(MEMBER_WORK_MODULES.has(mod)).toBe(true);
      expect(TEAM_COMMON_MODULES.has(mod)).toBe(false);
      expect(canAccessTeamModule({ isMemberScope: true }, mod)).toBe(true);
    }
  });

  it('조회 메뉴 설정: 강의 가이드는 따로 정하기 전까지 참고문서 설정을 이어받는다', () => {
    expect(normalizeViewerMenuVisibility({ docs: true })['lecture-guide']).toBe(true);
    expect(normalizeViewerMenuVisibility({ docs: true, 'lecture-guide': false })['lecture-guide']).toBe(false);
    expect(normalizeViewerMenuVisibility({})['lecture-guide']).toBe(false);
  });

  it('강의 가이드 문서 id 를 가려낸다', () => {
    expect(isLectureGuideDocId(LECTURE_HOME_ID)).toBe(true);
    expect(isLectureGuideDocId('lecture-u-abc')).toBe(true);
    expect(isLectureGuideDocId('kpi-definition')).toBe(false);
    expect(isLectureGuideDocId('')).toBe(false);
  });
});
