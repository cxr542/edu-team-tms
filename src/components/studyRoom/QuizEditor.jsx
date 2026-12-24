import React, { useEffect, useState } from 'react';
import { studyStore } from '../../hooks/useStudyRoom.js';
import { OX, QUIZ_MAX } from '../../utils/studyQuiz.js';
import ConfirmDialog from './ConfirmDialog.jsx';

const emptyQuestion = () => ({ type: 'choice', text: '', options: ['', '', '', ''], answer: null });

/** 관리자의 문제 입력. 저장할 때 서버가 규칙을 확인한다. */
export default function QuizEditor({ role, lecture, onChanged }) {
  const [questions, setQuestions] = useState(null);
  const [saved, setSaved] = useState(false);
  const [review, setReview] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    studyStore.getQuiz(lecture.id).then((quiz) => {
      setQuestions(quiz ? quiz.questions : [emptyQuestion()]);
      setSaved(Boolean(quiz));
      setReview(Boolean(quiz?.review));
    }, (err) => setError(err.message));
  }, [lecture.id]);

  const change = (i, patch) => {
    setNotice('');
    setQuestions((list) => list.map((q, k) => (k === i ? { ...q, ...patch } : q)));
  };

  const run = async (work, message) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
      setNotice(message);
      await onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const save = () => run(async () => {
    await studyStore.saveQuiz(role, lecture.id, questions);
    setSaved(true);
    setReview(false);
  }, '퀴즈를 저장했습니다.');

  if (!questions) return error ? <p className="study-error" role="alert">{error}</p> : <p className="study-hint">문제를 불러오는 중입니다.</p>;

  return (
    <form className="study-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
      {review && <p className="study-error" role="alert">슬라이드가 바뀌었습니다. 문제를 확인해 다시 저장해 주세요.</p>}
      <p className="study-hint">문제는 {QUIZ_MAX}개까지 넣을 수 있고, 80% 이상 맞히면 통과합니다.</p>
      {questions.map((q, i) => {
        const options = q.type === 'ox' ? OX : q.options;
        return (
          <fieldset className="study-fieldset" key={i}>
            <legend>{i + 1}번 문제</legend>
            <label>
              유형
              <select value={q.type} onChange={(e) => change(i, { type: e.target.value, options: e.target.value === 'ox' ? [...OX] : ['', '', '', ''], answer: null })}>
                <option value="choice">4지선다</option>
                <option value="ox">OX</option>
              </select>
            </label>
            <label>
              문제
              <textarea rows={2} maxLength={500} required value={q.text} onChange={(e) => change(i, { text: e.target.value })} />
            </label>
            <p className="study-hint">정답에 표시해 주세요.</p>
            {options.map((option, n) => (
              <div className="study-actions" key={n}>
                <label className="study-check">
                  <input type="radio" name={`answer-${i}`} required checked={q.answer === n} onChange={() => change(i, { answer: n })} />
                  {q.type === 'ox' ? option : `정답 ${n + 1}`}
                </label>
                {q.type === 'choice' && (
                  <input type="text" aria-label={`${i + 1}번 문제의 보기 ${n + 1}`} maxLength={200} required value={option}
                    onChange={(e) => change(i, { options: q.options.map((o, k) => (k === n ? e.target.value : o)) })} />
                )}
              </div>
            ))}
            {questions.length > 1 && (
              <button type="button" className="study-link" onClick={() => setQuestions((list) => list.filter((_, k) => k !== i))}>{i + 1}번 문제 빼기</button>
            )}
          </fieldset>
        );
      })}
      <p role="status">{notice}</p>
      {error && <p className="study-error" role="alert">{error}</p>}
      <div className="study-actions">
        <button type="button" className="study-btn study-btn--ghost" disabled={questions.length >= QUIZ_MAX}
          onClick={() => setQuestions((list) => [...list, emptyQuestion()])}>문제 추가</button>
        <button type="submit" className="study-btn" disabled={busy}>퀴즈 저장</button>
        {saved && <button type="button" className="study-btn study-btn--ghost" disabled={busy} onClick={() => setConfirming(true)}>퀴즈 삭제</button>}
      </div>
      {confirming && (
        <ConfirmDialog title="퀴즈를 삭제할까요?" message="강의를 다 본 수강생은 바로 완료됩니다." confirmLabel="삭제"
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            run(async () => {
              await studyStore.deleteQuiz(role, lecture.id);
              setQuestions([emptyQuestion()]);
              setSaved(false);
              setReview(false);
            }, '퀴즈를 삭제했습니다.');
          }} />
      )}
    </form>
  );
}
