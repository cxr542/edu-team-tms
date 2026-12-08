/** 조회(/) 화면에 노출 가능한 메뉴 */

export const VIEWER_MENU_STORAGE_KEY = 'tms-viewer-menu-v1';

/** @typedef {'ledger' | 'lunch' | 'csr' | 'lecture-guide' | 'lecture-journal' | 'meeting-minutes' | 'kpi-report' | 'kpi-approve' | 'docs' | 'glossary'} ViewerMenuModuleId */

/** @type {ViewerMenuModuleId[]} */
export const VIEWER_MENU_MODULE_IDS = [
  'ledger',
  'lunch',
  'csr',
  'lecture-guide',
  'lecture-journal',
  'meeting-minutes',
  'kpi-report',
  'kpi-approve',
  'docs',
  'glossary',
];

/** @type {Record<ViewerMenuModuleId, boolean>} */
export const DEFAULT_VIEWER_MENU_VISIBILITY = {
  ledger: true,
  lunch: false,
  csr: false,
  'lecture-guide': false,
  'lecture-journal': false,
  'meeting-minutes': false,
  'kpi-report': false,
  'kpi-approve': false,
  docs: false,
  glossary: false,
};

/** @type {{ id: ViewerMenuModuleId, required: boolean, description: string }[]} */
export const VIEWER_MENU_OPTIONS = [
  {
    id: 'ledger',
    required: true,
    description: '팀 빌딩비 장부 (조회 URL 기본 화면, 항상 표시)',
  },
  {
    id: 'lunch',
    required: false,
    description: '오늘 뭐 먹지 · 팀원 조회용',
  },
  {
    id: 'csr',
    required: false,
    description: '이것도(CSR) · 팀원 조회용',
  },
  {
    id: 'lecture-guide',
    required: false,
    description: '강의 가이드 · 팀원 조회용',
  },
  {
    id: 'lecture-journal',
    required: false,
    description: '강의일지 (Confluence) · 팀원 조회용',
  },
  {
    id: 'meeting-minutes',
    required: false,
    description: '회의록 (Confluence) · 팀원 조회용',
  },
  {
    id: 'kpi-report',
    required: false,
    description: 'KPI 리포트 · 팀원 조회용',
  },
  {
    id: 'kpi-approve',
    required: false,
    description: 'KPI 승인 · 팀원 조회용',
  },
  {
    id: 'docs',
    required: false,
    description: '참고문서 (KPI 정의서·릴리즈 노트 등)',
  },
  {
    id: 'glossary',
    required: false,
    description: '용어사전 (AI-Synapse Wiki) · 팀원/조회용',
  },
];

/** @param {Record<string, boolean> | null | undefined} raw */
export function normalizeViewerMenuVisibility(raw) {
  const next = { ...DEFAULT_VIEWER_MENU_VISIBILITY };
  if (!raw || typeof raw !== 'object') return next;
  // legacy key from module=idea-bank era
  if (typeof raw['idea-bank'] === 'boolean' && typeof raw.csr !== 'boolean') {
    next.csr = raw['idea-bank'];
  }
  // 강의 가이드는 예전에 참고문서 안에 있었으므로, 따로 정한 적 없으면 참고문서 설정을 이어받는다.
  if (typeof raw['lecture-guide'] !== 'boolean' && typeof raw.docs === 'boolean') {
    next['lecture-guide'] = raw.docs;
  }
  for (const id of VIEWER_MENU_MODULE_IDS) {
    if (typeof raw[id] === 'boolean') next[id] = raw[id];
  }
  next.ledger = true;
  return next;
}

/** @param {string} moduleId */
export function isViewerMenuModule(moduleId) {
  return VIEWER_MENU_MODULE_IDS.includes(moduleId);
}

/**
 * @param {string} moduleId
 * @param {Record<ViewerMenuModuleId, boolean>} visibility
 */
export function isModuleVisibleInViewer(moduleId, visibility) {
  if (moduleId === 'ledger') return true;
  if (!isViewerMenuModule(moduleId)) return false;
  return Boolean(visibility[moduleId]);
}

/**
 * @param {string} moduleId
 * @param {Record<ViewerMenuModuleId, boolean>} visibility
 */
export function resolveViewerModule(moduleId, visibility) {
  return isModuleVisibleInViewer(moduleId, visibility) ? moduleId : 'ledger';
}
