export function describeEntry(section, value) {
  if (value === null || value === undefined) return '삭제됨';
  if (typeof value === 'string') return value;
  if (section === 'prefs') return JSON.stringify(value, null, 1);
  const lines = (value.tasks || []).map(
    (task) => `${task.title || '(제목 없음)'} (${Number(task.actual) || 0}h)${task.done ? ' · 완료' : ''}`
  );
  if (value.holiday) lines.unshift('휴일');
  return lines.join('\n') || '업무 없음';
}
