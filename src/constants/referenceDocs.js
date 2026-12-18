/** @typedef {'definition' | 'ops' | 'release' | 'source' | 'lecture' | 'research'} RefDocCategory */

/** @typedef {{ id: string, category: RefDocCategory, title: string, file: string, summary?: string, pinned?: boolean, format?: 'md' | 'html' | 'index', group?: string }} ReferenceDocMeta */

export const REF_DOC_CATEGORIES = {
  definition: 'KPI 정의',
  ops: 'TMS 운영',
  release: '릴리즈 노트',
  source: 'v5 원문 발췌',
  lecture: '강의 가이드',
  research: '리서치 자료',
};

/** '강의 가이드 모음' 인덱스 화면(파일 없음) */
export const LECTURE_HOME_ID = 'lecture-guides';

/** 특정 제품에 속하지 않는 가이드(영상 콘텐츠 제작 가이드라인 등)를 모으는 대분류 */
export const LECTURE_ETC_PRODUCT = '기타 가이드';

/** 리서치 자료 묶음 이름 (왼쪽 메뉴·본문 제목) */
export const LECTURE_RESEARCH_LABEL = '리서치 자료';

/** 제품 아이콘이 없는 대분류의 제목 앞 이모지 (표시 전용, 분류 키는 그대로) */
export const LECTURE_GROUP_EMOJI = {
  [LECTURE_ETC_PRODUCT]: '📎',
  [LECTURE_RESEARCH_LABEL]: '🔬',
};

/** 강의 가이드 제품(대분류) 표시 순서. 목록에 없는 제품은 그 뒤에 이름순으로 붙는다. */
export const LECTURE_PRODUCT_ORDER = ['CONTRABASS', 'VIOLA', 'OKESTRO CMP', 'TROMBONE', LECTURE_ETC_PRODUCT];

/** 제품별 색 (제품 패키지 아이콘의 대표색을 글자 대비를 위해 조금 어둡게 맞춘 값) */
export const LECTURE_PRODUCT_COLORS = {
  CONTRABASS: '#E25A00',
  VIOLA: '#2FA52D',
  'OKESTRO CMP': '#1046C0',
  TROMBONE: '#00988A',
  [LECTURE_ETC_PRODUCT]: '#5B6475',
};

/** public/docs/reference/ 기준 파일명 */
export const REFERENCE_DOCS = /** @type {ReferenceDocMeta[]} */ ([
  {
    id: 'kpi-definition',
    category: 'definition',
    title: '교육팀 KPI 정의서',
    file: '교육팀_KPI_정의서.md',
    summary: '교육팀_KPI_정의서_최종v5.docx 추출 · KPI1~3',
    pinned: true,
  },
  {
    id: 'kpi-v5-kpi1',
    category: 'source',
    title: 'KPI 정의서 v5 — KPI1',
    file: 'sources/교육팀_KPI_정의서_v5_KPI1.md',
    summary: '가동률 발췌',
  },
  {
    id: 'kpi-v5-kpi2',
    category: 'source',
    title: 'KPI 정의서 v5 — KPI2',
    file: 'sources/교육팀_KPI_정의서_v5_KPI2.md',
    summary: '생산성 발췌',
  },
  {
    id: 'tms-ops-v2',
    category: 'ops',
    title: 'TMS KPI 운영 모델 v2',
    file: 'KPI-TMS-운영모델-v2.md',
    summary: 'SoT·역할·엑셀 관계',
  },
  {
    id: 'tms-bookmarks',
    category: 'ops',
    title: 'TMS 접속 URL · 북마크',
    file: 'TMS-접속URL-북마크.md',
    summary: '팀장·팀원별 운영 URL · 북마크 표',
    pinned: true,
  },
  {
    id: 'tms-url-migration',
    category: 'ops',
    title: '운영 URL 이전 가이드',
    file: 'TMS-운영URL-이전-가이드.md',
    summary: 'ten 전환 · localStorage·Blob · 파일럿·B/C 이전',
    pinned: true,
  },
  {
    id: 'tms-blob-fallback-ops',
    category: 'ops',
    title: 'Blob 중단 — 장부·일지 운영',
    file: 'TMS-Blob중단-장부일지-운영가이드.md',
    summary: 'Blob suspend 기간 팀장·팀원 할 일 (JSON·배포)',
    pinned: true,
  },
  {
    id: 'tms-kpi-menu',
    category: 'ops',
    title: '팀 KPI 메뉴·URL',
    file: 'KPI-TMS-팀KPI메뉴.md',
  },
  {
    id: 'tms-journal-link',
    category: 'ops',
    title: '일지 ↔ TMS 연계 가이드',
    file: 'KPI-일지-TMS-연계-가이드.md',
  },
  {
    id: 'tms-academizer',
    category: 'ops',
    title: 'Academizer 시나리오 예시',
    file: 'KPI-Academizer-TMS-시나리오예시.md',
  },
  {
    id: 'tms-pilot',
    category: 'ops',
    title: '파일럿 체크리스트 v2',
    file: 'pilot-checklist-v2-tms.md',
  },
  {
    id: 'tms-trace',
    category: 'ops',
    title: 'TMS ↔ 엑셀 매핑',
    file: 'KPI-TMS-traceability-tms.md',
  },
  {
    id: 'tms-competency-design',
    category: 'ops',
    title: '역량평가 설계노트',
    file: '교육팀_역량평가_설계노트.md',
    summary: 'KPI3 레벨·5차원 평가·0.2 누적·40:60',
  },
  {
    id: LECTURE_HOME_ID,
    category: 'lecture',
    format: 'index',
    title: '강의 가이드 · 리서치 자료 모음',
    file: '',
    summary: '강의 준비 중 만든 시연·구성 가이드를 제품과 버전별로 모으고, 팀에서 조사한 리서치 자료를 함께 둡니다.',
  },
  {
    id: 'lecture-deploy-capacity',
    category: 'lecture',
    format: 'html',
    group: 'VIOLA 3.0.6',
    title: 'Deployment 기본 용량 설정 가이드',
    file: 'lecture-guides/viola-3.0.6/Deployment-기본-용량-설정-가이드.html',
    summary: 'requests·limits 기본 용량 설정',
  },
  {
    id: 'lecture-hpa-306',
    category: 'lecture',
    format: 'html',
    group: 'VIOLA 3.0.6',
    title: 'HPA 시연 가이드 (v2)',
    file: 'lecture-guides/viola-3.0.6/VIOLA-3.0.6-HPA-시연-가이드-v2.html',
    summary: 'Horizontal Pod Autoscaler 시연',
  },
  {
    id: 'lecture-vpa-306',
    category: 'lecture',
    format: 'html',
    group: 'VIOLA 3.0.6',
    title: 'VPA 시연 가이드 (v3)',
    file: 'lecture-guides/viola-3.0.6/VIOLA-3.0.6-VPA-시연-가이드-v3.html',
    summary: 'Vertical Pod Autoscaler 시연',
  },
  {
    id: 'lecture-ingress-306',
    category: 'lecture',
    format: 'html',
    group: 'VIOLA 3.0.6',
    title: 'Ingress 80/443 접속 구성 가이드',
    file: 'lecture-guides/viola-3.0.6/VIOLA-3.0.6-Ingress-80-443-접속-구성-가이드.html',
    summary: '80/443 포트 접속 구성',
  },
  {
    id: 'lecture-cicd-306',
    category: 'lecture',
    format: 'html',
    group: 'VIOLA 3.0.6',
    title: 'CI/CD 시연 구성 및 절차 가이드 (v2)',
    file: 'lecture-guides/viola-3.0.6/VIOLA-CICD-시연-구성-및-절차-가이드-v2.html',
    summary: 'CI/CD 시연 환경 구성과 절차',
  },
  {
    id: 'lecture-harbor-ingress-306',
    category: 'lecture',
    format: 'html',
    group: 'VIOLA 3.0.6',
    title: '이미지 업로드 · Ingress 배포 가이드',
    file: 'lecture-guides/viola-3.0.6/httpd-Harbor-업로드-Ingress-배포-가이드.html',
    summary: 'httpd 이미지를 Harbor에 올리고 Ingress로 배포',
  },
  {
    id: 'lecture-kiali-306',
    category: 'lecture',
    format: 'html',
    group: 'VIOLA 3.0.6',
    title: 'Kiali MSA 트래픽 모니터링 가이드',
    file: 'lecture-guides/viola-3.0.6/VIOLA-3.0.6-Kiali-MSA-트래픽-모니터링-구성-가이드.html',
    summary: 'MSA 네트워크 트래픽 모니터링 구성',
  },
  {
    id: 'lecture-hpa-305',
    category: 'lecture',
    format: 'html',
    group: 'VIOLA 3.0.5',
    title: 'HPA 시연 가이드',
    file: 'lecture-guides/viola-3.0.5/VIOLA-3.0.5-HPA-시연-가이드.html',
    summary: 'Horizontal Pod Autoscaler 시연',
  },
  {
    id: 'lecture-vpa-305',
    category: 'lecture',
    format: 'html',
    group: 'VIOLA 3.0.5',
    title: 'VPA 시연 가이드',
    file: 'lecture-guides/viola-3.0.5/VIOLA-3.0.5-VPA-시연-가이드.html',
    summary: 'Vertical Pod Autoscaler 시연',
  },
  {
    id: 'lecture-kiali-305',
    category: 'lecture',
    format: 'html',
    group: 'VIOLA 3.0.5',
    title: 'Kiali MSA 트래픽 모니터링 가이드',
    file: 'lecture-guides/viola-3.0.5/VIOLA-3.0.5-Kiali-MSA-트래픽-모니터링-구성-가이드.html',
    summary: 'MSA 트래픽 모니터링 구성',
  },
  {
    id: 'lecture-cb-loadbalancer',
    category: 'lecture',
    format: 'html',
    group: 'CONTRABASS 3.0.6',
    title: '로드밸런서 장애·생성 가이드',
    file: 'lecture-guides/contrabass/CONTRABASS-로드밸런서-장애-생성-가이드.html',
    summary: 'Octavia 로드밸런서 장애 재현·생성 절차',
  },
  {
    id: 'lecture-cb-nova-down',
    category: 'lecture',
    format: 'html',
    group: 'CONTRABASS 3.0.6',
    title: 'nova-compute DOWN 조치 매뉴얼',
    file: 'lecture-guides/contrabass/CONTRABASS-nova-compute-DOWN-조치-매뉴얼.html',
    summary: 'nova-compute 서비스 DOWN 시 점검·조치',
  },
  {
    id: 'tms-release',
    category: 'release',
    title: 'TMS · KPI 릴리즈 노트',
    file: 'TMS-릴리즈노트.md',
    summary: 'TMS·KPI 기능 변경 이력',
    pinned: true,
  },
]);

export const DEFAULT_REFERENCE_DOC_ID = 'kpi-definition';

/** 왼쪽 문서 메뉴에 표시할 항목 */
export const REFERENCE_DOCS_NAV_IDS = [
  'tms-bookmarks',
  'tms-blob-fallback-ops',
  'kpi-definition',
  'tms-release',
];

export const REFERENCE_DOCS_NAV = REFERENCE_DOCS_NAV_IDS.map(
  (id) => REFERENCE_DOCS.find((d) => d.id === id)
).filter(Boolean);

/** 왼쪽 메뉴의 '강의 가이드' 그룹 (group 값별로 묶음, 정의 순서 유지) */
export const LECTURE_GUIDE_GROUPS = REFERENCE_DOCS.filter((d) => d.category === 'lecture' && d.format === 'html').reduce(
  (acc, d) => {
    let g = acc.find((x) => x.name === d.group);
    if (!g) {
      g = { name: d.group, docs: [] };
      acc.push(g);
    }
    g.docs.push(d);
    return acc;
  },
  /** @type {{ name: string, docs: ReferenceDocMeta[] }[]} */ ([])
);

/** 직접 올린 강의 가이드·리서치 자료의 id 접두사 */
export const LECTURE_UPLOAD_ID_PREFIX = 'lecture-u-';

/** 강의 가이드 메뉴(module=lecture-guide)에 속하는 문서 id 인가 (모음·저장소 가이드·업로드본) */
export function isLectureGuideDocId(id) {
  if (!id) return false;
  if (id === LECTURE_HOME_ID || String(id).startsWith(LECTURE_UPLOAD_ID_PREFIX)) return true;
  const doc = REFERENCE_DOCS.find((d) => d.id === id);
  return Boolean(doc && (doc.category === 'lecture' || doc.category === 'research'));
}

export function isReferenceDocInNav(id) {
  return REFERENCE_DOCS_NAV_IDS.includes(id);
}

export function findReferenceDoc(id) {
  return REFERENCE_DOCS.find((d) => d.id === id) || null;
}

/** 마크다운 상대 링크(./foo.md) → 참고문서 id */
export function resolveReferenceDocIdFromHref(href) {
  if (!href || href.startsWith('http') || href.startsWith('#') || href.startsWith('mailto:')) {
    return null;
  }
  const normalized = decodeURIComponent(String(href).replace(/^\.\//, '').split('#')[0].split('?')[0]);
  if (!normalized.endsWith('.md')) return null;
  const baseName = normalized.split('/').pop();
  const doc =
    REFERENCE_DOCS.find((d) => d.file === normalized) ||
    REFERENCE_DOCS.find((d) => d.file === baseName) ||
    REFERENCE_DOCS.find((d) => d.file.split('/').pop() === baseName);
  return doc?.id || null;
}

export function referenceDocPublicUrl(file) {
  const base = import.meta.env.BASE_URL || '/';
  return `${base}docs/reference/${encodeURI(file)}`;
}

export function buildDocsModuleUrl(docId, { mode = 'edit', year, month } = {}) {
  const url = new URL(window.location.href);
  url.searchParams.set('mode', mode);
  url.searchParams.set('module', 'docs');
  if (docId) url.searchParams.set('doc', docId);
  else url.searchParams.delete('doc');
  if (year != null) url.searchParams.set('year', String(year));
  if (month != null) url.searchParams.set('month', String(month));
  return `${url.pathname}${url.search}`;
}

/** 참고문서 직링크 (현재 origin·mode 유지, module=docs 고정) */
export function buildReferenceDocHref(docId, { mode = 'edit' } = {}) {
  const url = new URL(window.location.href);
  if (mode) url.searchParams.set('mode', mode);
  url.searchParams.set('module', 'docs');
  if (docId) url.searchParams.set('doc', docId);
  return `${url.pathname}${url.search}`;
}

/** 참고문서로 추가 검토한 항목 (아직 미포함) */
export const REFERENCE_DOCS_CANDIDATES = [
  { title: '교육팀 KPI 운영 엑셀 설계안', path: 'kpi-app-new/docs/교육팀_KPI_운영_엑셀_설계안.md' },
  { title: 'KPI 시뮬레이터 가이드', path: 'kpi-app-new/docs/simulator-guide.md' },
  { title: '강사 데모 매뉴얼', path: 'kpi-app-new/docs/강사-데모-매뉴얼-20260531-143644.md' },
];
