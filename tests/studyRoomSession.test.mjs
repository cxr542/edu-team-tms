import { describe, expect, it } from 'vitest';
import { createStudyApi } from '../src/utils/studyApi.js';
import { createRoomController } from '../src/utils/studyRoomSession.js';

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};
function harness(api) {
  let state = { loading: true, needsLogin: false, error: '', lectures: [], me: null };
  const set = (next) => (state = typeof next === 'function' ? next(state) : next);
  return { controller: createRoomController(api, set), get: () => state };
}

describe('study room screen session', () => {
  it('ignores a room response that arrives after logout', async () => {
    const slow = deferred();
    const h = harness({ loadRoom: () => slow.promise, logout: async () => {} });
    const loading = h.controller.reload();
    await h.controller.logout();
    slow.resolve({ lectures: [{ id: 'a' }], me: { userCode: 'A' } });
    await loading;
    expect([h.get().needsLogin, h.get().me, h.get().lectures]).toEqual([true, null, []]);
  });

  it('clears the screen on logout without needing another request', async () => {
    const h = harness({ loadRoom: async () => ({ lectures: [{ id: 'a' }], me: { userCode: 'A' } }), logout: async () => {} });
    await h.controller.reload();
    expect(h.get().me.userCode).toBe('A');
    await h.controller.logout();
    expect([h.get().needsLogin, h.get().me, h.get().lectures]).toEqual([true, null, []]);
  });

  it('reports a session that ended during any call, but not a failed login', async () => {
    const api = createStudyApi(async () => ({ json: async () => ({ ok: false, code: 'learner-login', message: 'x' }) }));
    let ended = 0;
    const off = api.onSignedOut(() => (ended += 1));
    await expect(api.login('a', 'b')).rejects.toThrow('x');
    expect(ended).toBe(0);
    await expect(api.markSeen({}, 'l', 1)).rejects.toThrow('x');
    await expect(api.listPosts('l')).rejects.toThrow('x');
    expect(ended).toBe(2);
    off();
    await expect(api.loadDashboard()).rejects.toThrow('x');
    expect(ended).toBe(2);
  });
});
