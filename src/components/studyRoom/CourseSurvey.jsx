import React, { useState } from 'react';
import { COMMENT_MAX, SURVEY_QUESTIONS, SURVEY_SCALE } from '../../utils/studySurvey.js';

/** 과정 만족도 조사. 낸 뒤(answer)에는 내 점수만 보인다. onSubmit(점수들, 의견) */
export default function CourseSurvey({ course, answer, busy = false, onSubmit }) {
  const [scores, setScores] = useState(() => SURVEY_QUESTIONS.map(() => 0));
  const [comment, setComment] = useState('');

  if (answer) {
    return (
      <div className="study-survey">
        <h4>만족도 조사</h4>
        <p role="status">응답했습니다.</p>
        <ul className="study-order">
          {SURVEY_QUESTIONS.map((q, i) => <li key={q}>{q} <strong>{answer.scores[i]}점</strong></li>)}
        </ul>
        {answer.comment && <p className="study-post__body">{answer.comment}</p>}
      </div>
    );
  }

  const submit = (e) => {
    e.preventDefault();
    onSubmit(scores, comment);
  };

  return (
    <form className="study-form study-survey" onSubmit={submit} aria-label={`${course.name} 만족도 조사`}>
      <h4>만족도 조사</h4>
      {SURVEY_QUESTIONS.map((q, i) => (
        <fieldset className="study-fieldset" key={q}>
          <legend>{q}</legend>
          <div className="study-scale">
            {SURVEY_SCALE.map((label, n) => (
              <label className="study-check" key={label}>
                <input type="radio" name={`${course.id}-${i}`} checked={scores[i] === n + 1}
                  onChange={() => setScores((list) => list.map((v, k) => (k === i ? n + 1 : v)))} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <label>
        의견(선택)
        <textarea rows={3} maxLength={COMMENT_MAX} value={comment} onChange={(e) => setComment(e.target.value)} />
      </label>
      <div className="study-actions">
        <button type="submit" className="study-btn" disabled={busy || scores.includes(0)}>응답 보내기</button>
      </div>
    </form>
  );
}
