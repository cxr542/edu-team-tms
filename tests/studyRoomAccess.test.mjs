import { describe, expect, it } from 'vitest';
import { resolveStudyRoomRole } from '../src/utils/studyRoomAccess.js';
import { canAccessTeamModule } from '../src/hooks/useTeamAccess.js';
import { resolveAppModuleId } from '../src/utils/appRoute.js';
import { NAV_GROUP_DEFAULT_ORDER } from '../src/utils/navOrder.js';
import { DEFAULT_NAV_LABELS } from '../src/constants/navLabels.js';

describe('study room role', () => {
  it('gives admin on /admin, member on member routes, nothing on public', () => {
    expect(resolveStudyRoomRole({ scope: 'admin', memberCode: 'B' })).toEqual({ isAdmin: true, userCode: 'admin' });
    expect(resolveStudyRoomRole({ scope: 'user', memberCode: 'B' })).toEqual({ isAdmin: false, userCode: 'B' });
    expect(resolveStudyRoomRole({ scope: 'public', memberCode: null })).toBeNull();
  });
});

describe('study room module', () => {
  it('is routable, open to members, and listed in the menu', () => {
    expect(resolveAppModuleId('study-room')).toBe('study-room');
    expect(canAccessTeamModule({ isAdmin: false, isMemberScope: true, scopedMember: 'B' }, 'study-room')).toBe(true);
    expect(NAV_GROUP_DEFAULT_ORDER.common).toContain('study-room');
    expect(DEFAULT_NAV_LABELS['study-room']).toBe('학습실');
  });
});
