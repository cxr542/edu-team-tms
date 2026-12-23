/** 한국어(기본) 외에 올릴 수 있는 언어. name 은 관리자 화면, native 는 수강생의 언어 선택에 쓴다. */
export const STUDY_LANGS = [
  { code: 'en', name: '영어', native: 'English' },
  { code: 'ja', name: '일본어', native: '日本語' },
  { code: 'zh', name: '중국어', native: '中文' },
];

/** 강의 한 건에 딸린 모든 파일 ID. */
export const lectureFileIds = (row) =>
  [row, ...Object.values(row.langs || {})].flatMap((set) => [set.slidesId, set.videoId, set.pptxId]).filter(Boolean);
