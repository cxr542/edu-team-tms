/**
 * 구성원별로 저장을 한 번에 하나씩 실행한다. 다음 저장은 앞선 응답이 반영된 store를 읽는다.
 * send(code, store) → { ok, sentPayload, ... }
 */
export function createMemberSaveRunner({ getStore, send, applyResult }) {
  const tails = {};
  return (memberCode) => {
    const task = (tails[memberCode] || Promise.resolve()).then(async () => {
      const result = await send(memberCode, getStore());
      if (result?.ok) applyResult(memberCode, result.sentPayload, result);
      return result;
    });
    tails[memberCode] = task.catch(() => {});
    return task;
  };
}
