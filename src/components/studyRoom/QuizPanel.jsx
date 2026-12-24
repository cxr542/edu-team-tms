import React, { useCallback, useEffect, useState } from 'react';
import { studyStore } from '../../hooks/useStudyRoom.js';
import { neededCorrect } from '../../utils/studyQuiz.js';

/** 수강생의 퀴즈 화면. 채점은 서버가 하므로 여기에는 정답이 없다. */
export function QuizView({ unlocked, passed, quiz, answers, result, busy = false, onPick, onSubmit, onRetry }) {
  if (!unlocked) return <p className="study-card">슬라이드나 영상을 80% 이상 보면 퀴즈를 풀 수 있습니다.</p>;
  if (!quiz) return <p className="study-hint">문제를 불러오는 중입니다.</p>;
  const total = quiz.questions.length;
  return (
    <form className="study-form" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      {passed && <p className="study-status study-status--done">통과했습니다</p>}
      <p className="study-hint">{`${total}문제 중 ${neededCorrect(total)}개 이상 맞히면 통과합니다.`}</p>
      {quiz.questions.map((q, i) => (
        <fieldset className="study-fieldset" key={`${quiz.version}:${i}`}>
          <legend>{`${i + 1}. ${q.text}`}</legend>
          {result?.wrong.includes(i) && <p className="study-error">틀렸습니다</p>}
          {q.options.map((option, n) => (
            <label className="study-check" key={n}>
              <input type="radio" name={`quiz-${i}`} checked={answers[i] === n} disabled={Boolean(result)} onChange={() => onPick(i, n)} />
              {option}
            </label>
          ))}
        </fieldset>
      ))}
      {/* 결과는 버튼 옆에 둔다. 읽어 주는 영역은 내용이 생기기 전부터 있어야 한다. */}
      <p role="status"><strong>{result ? `${total}문제 중 ${result.score}개 정답. 통과하려면 ${result.needed}개` : ''}</strong></p>
      <div className="study-actions">
        {result ? (
          <button type="button" className="study-btn study-btn--ghost" onClick={onRetry}>다시 풀기</button>
        ) : (
          <button type="submit" className="study-btn" disabled={busy || answers.some((a) => a === null)}>제출</button>
        )}
      </div>
    </form>
  );
}

const blank = (quiz) => Array(quiz?.questions.length || 0).fill(null);

export default function QuizPanel({ role, lecture, unlocked, passed, onProgress, onChanged }) {
  const [quiz, setQuiz] = useState(null);
  const [answers, setAnswers] = useState([]);
  const [result, setResult] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const next = await studyStore.getQuiz(lecture.id);
    if (!next) {
      // 그사이 퀴즈가 없어졌다. 강의 정보를 다시 읽으면 탭이 사라진다.
      await onChanged();
      return;
    }
    setQuiz(next);
    setAnswers(blank(next));
    setResult(null);
  }, [lecture.id, onChanged]);

  useEffect(() => {
    if (unlocked) load().catch((err) => setError(err.message));
    // 처음 열 때와 잠금이 풀릴 때만 읽는다. 푸는 중에 다시 읽으면 고른 답이 사라진다.
  }, [unlocked, lecture.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await studyStore.submitQuiz(role, lecture.id, quiz.version, answers);
      if (res.stale) {
        await load();
        setNotice('퀴즈가 바뀌어 새로 불러왔습니다.');
      } else {
        setResult(res.result);
        await onProgress(res.progress);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {notice && <p role="status">{notice}</p>}
      {error && <p className="study-error" role="alert">{error}</p>}
      <QuizView unlocked={unlocked} passed={passed} quiz={quiz} answers={answers} result={result} busy={busy} onSubmit={submit}
        onPick={(i, n) => setAnswers((a) => a.map((v, k) => (k === i ? n : v)))}
        onRetry={() => { setAnswers(blank(quiz)); setResult(null); }} />
    </>
  );
}
