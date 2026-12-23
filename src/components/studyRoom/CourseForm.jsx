import React, { useState } from 'react';

const BLANK = { name: '', description: '', lectureIds: [], kind: 'assigned', capacity: null, dueDate: '', accepting: true };

export default function CourseForm({ course, lectures, busy = false, onSave, onCancel }) {
  const [form, setForm] = useState(() => {
    const start = { ...BLANK, ...course };
    return {
      ...start,
      capacity: start.capacity ?? '',
      lectureIds: start.lectureIds.filter((id) => lectures.some((l) => l.id === id)),
    };
  });
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const titleOf = (id) => lectures.find((l) => l.id === id).title;
  const toggle = (id) => set({ lectureIds: form.lectureIds.includes(id) ? form.lectureIds.filter((x) => x !== id) : [...form.lectureIds, id] });
  const move = (index, step) => {
    const next = [...form.lectureIds];
    [next[index], next[index + step]] = [next[index + step], next[index]];
    set({ lectureIds: next });
  };
  const submit = (e) => {
    e.preventDefault();
    onSave({ ...form, capacity: form.capacity === '' ? null : Number(form.capacity) });
  };

  return (
    <form className="study-card study-form" onSubmit={submit}>
      <label>
        과정 이름
        <input type="text" maxLength={100} value={form.name} onChange={(e) => set({ name: e.target.value })} required autoFocus />
      </label>
      <label>
        설명(선택)
        <textarea rows={2} maxLength={2000} value={form.description} onChange={(e) => set({ description: e.target.value })} />
      </label>
      <fieldset className="study-fieldset">
        <legend>수강 방식</legend>
        {[['assigned', '배정 (관리자가 수강생을 지정합니다)'], ['open', '신청 (수강생이 신청하고 관리자가 승인합니다)']].map(([value, text]) => (
          <label className="study-check" key={value}>
            <input type="radio" name="kind" value={value} checked={form.kind === value} onChange={() => set({ kind: value })} />
            {text}
          </label>
        ))}
        {form.kind === 'open' && (
          <label className="study-check">
            <input type="checkbox" checked={form.accepting} onChange={(e) => set({ accepting: e.target.checked })} />
            신청 받기
          </label>
        )}
      </fieldset>
      <label>
        정원(선택, 비우면 제한 없음)
        <input type="number" min={1} step={1} value={form.capacity} onChange={(e) => set({ capacity: e.target.value })} />
      </label>
      <label>
        학습 기한(선택)
        <input type="date" value={form.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
      </label>
      <fieldset className="study-fieldset">
        <legend>강의(한 개 이상)</legend>
        {lectures.length === 0 && <p className="study-hint">먼저 강의를 올려 주세요.</p>}
        {lectures.map((l) => (
          <label className="study-check" key={l.id}>
            <input type="checkbox" checked={form.lectureIds.includes(l.id)} onChange={() => toggle(l.id)} />
            {l.title}
          </label>
        ))}
      </fieldset>
      {form.lectureIds.length > 0 && (
        <div>
          <p className="study-hint">학습 순서</p>
          <ol className="study-order">
            {form.lectureIds.map((id, i) => (
              <li key={id}>
                <span>{titleOf(id)}</span>
                <button type="button" className="study-link" aria-label={`${titleOf(id)} 위로`} disabled={i === 0} onClick={() => move(i, -1)}>위로</button>
                <button type="button" className="study-link" aria-label={`${titleOf(id)} 아래로`} disabled={i === form.lectureIds.length - 1} onClick={() => move(i, 1)}>아래로</button>
              </li>
            ))}
          </ol>
        </div>
      )}
      <div className="study-actions">
        <button type="submit" className="study-btn" disabled={busy || form.lectureIds.length === 0}>저장</button>
        <button type="button" className="study-btn study-btn--ghost" onClick={onCancel}>취소</button>
      </div>
    </form>
  );
}
