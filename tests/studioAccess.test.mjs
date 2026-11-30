import { describe, expect, it } from 'vitest';
import { canAccessTeamModule } from '../src/hooks/useTeamAccess.js';
import { resolveAppModuleId } from '../src/utils/appRoute.js';
import { NAV_GROUP_DEFAULT_ORDER } from '../src/utils/navOrder.js';
import { DEFAULT_NAV_LABELS } from '../src/constants/navLabels.js';
import { TEAM_COMMON_MODULES } from '../src/constants/teamAccess.js';

describe('studio module', () => {
  it('is routable and admin-only', () => {
    expect(resolveAppModuleId('studio')).toBe('studio');
    expect(canAccessTeamModule({ isAdmin: true, isMemberScope: false }, 'studio')).toBe(true);
    expect(canAccessTeamModule({ isAdmin: false, isMemberScope: true, scopedMember: 'B' }, 'studio')).toBe(false);
    expect(canAccessTeamModule({ isAdmin: false, isMemberScope: false }, 'studio')).toBe(false);
  });

  it('sits in the leader nav group with the beta label', () => {
    expect(NAV_GROUP_DEFAULT_ORDER.leader).toContain('studio');
    expect(DEFAULT_NAV_LABELS.studio).toBe('아카데미 스튜디오 (베타)');
  });

  it('leaves the existing academizer module unchanged', () => {
    expect(TEAM_COMMON_MODULES.has('academizer')).toBe(true);
    expect(DEFAULT_NAV_LABELS.academizer).toBe('PPT 아카데미화');
  });
});
