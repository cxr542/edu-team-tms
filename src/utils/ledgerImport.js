/**
 * 엑셀에서 읽은 지출을 기존 장부에 더한다. 기존 항목은 지우지 않는다.
 * 날짜·내용·금액이 같은 행은 개수를 세어, 장부에 있는 개수만큼만 건너뛴다.
 */
export function mergeImportedTransactions(existing, parsed) {
  const keyOf = (t) => JSON.stringify([t.date, t.description, t.amount]);
  const remaining = new Map();
  for (const t of existing) remaining.set(keyOf(t), (remaining.get(keyOf(t)) || 0) + 1);
  const added = parsed.filter((t) => {
    const left = remaining.get(keyOf(t)) || 0;
    if (!left) return true;
    remaining.set(keyOf(t), left - 1);
    return false;
  });
  return [...existing, ...added];
}
