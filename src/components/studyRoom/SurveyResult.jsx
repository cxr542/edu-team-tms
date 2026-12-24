import React from 'react';
import { SURVEY_QUESTIONS } from '../../utils/studySurvey.js';

/** 관리자 과정 상세의 조사 결과. completed 는 지금 과정을 완료한 수강생 수다. */
export default function SurveyResult({ result, completed }) {
  return (
    <div className="study-card">
      <h3>만족도 조사</h3>
      {!result?.count ? <p className="study-hint">아직 응답이 없습니다.</p> : (
        <>
          <p>응답 {result.count}명 / 수료 {completed}명</p>
          <ul className="study-order">
            {SURVEY_QUESTIONS.map((q, i) => <li key={q}>{q} <strong>{result.averages[i].toFixed(1)}점</strong></li>)}
          </ul>
          {result.comments.length > 0 && (
            <>
              <h4>의견</h4>
              <ul>
                {result.comments.map((text, i) => <li key={i}><span className="study-post__body">{text}</span></li>)}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  );
}
