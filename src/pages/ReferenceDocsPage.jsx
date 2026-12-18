import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ChevronRight, Download, Menu, Search } from 'lucide-react';
import MarkdownDocViewer from '../components/MarkdownDocViewer';
import DocTableOfContents from '../components/DocTableOfContents';
import LectureGuideFrame from '../components/LectureGuideFrame';
import LectureGuideEditor from '../components/LectureGuideEditor';
import LectureGuideSubmissions from '../components/LectureGuideSubmissions';
import LectureGuideUploadPanel from '../components/LectureGuideUploadPanel';
import {
  DEFAULT_REFERENCE_DOC_ID,
  REF_DOC_CATEGORIES,
  LECTURE_PRODUCT_COLORS,
  LECTURE_GROUP_EMOJI,
  LECTURE_RESEARCH_LABEL,
  LECTURE_GUIDE_GROUPS,
  LECTURE_HOME_ID,
  REFERENCE_DOCS_NAV,
  findReferenceDoc,
  isLectureGuideDocId,
  referenceDocPublicUrl,
} from '../constants/referenceDocs';
import {
  fetchUploadedGuideForEdit,
  fetchUploadedGuideHtml,
  hideReferenceDoc,
  listHiddenReferenceDocIds,
  listUploadedGuides,
  purgeUploadedGuide,
  restoreReferenceDoc,
  revertUploadedGuide,
  updateUploadedGuide,
  uploadLectureGuide,
} from '../utils/referenceDocsHidden';
import { LECTURE_PRODUCT_ICONS } from '../constants/lectureProductIcons';
import { buildProductTree, productColor } from '../utils/lectureGuideTree';
import { RESEARCH_GROUP, filterDocsByQuery } from '../utils/referenceDocSearch';
import { downloadHtmlFile, guideFileName } from '../utils/downloadHtml';
import { buildGuideZip, downloadBlob } from '../utils/guideZip';
import heroBg from '../assets/okestro/Cover_bg.jpg';
import wordmark from '../assets/okestro/logo-wordmark.svg';
import './ReferenceDocsPage.css';

const DEFAULT_GROUP_COLOR = '#1038ed';

/** 이모지가 정해진 대분류는 제목 앞에 붙여 표시한다. */
const groupLabel = (name) => (LECTURE_GROUP_EMOJI[name] ? `${LECTURE_GROUP_EMOJI[name]} ${name}` : name);

/** 참고문서(reference)와 강의 가이드(guide)는 메뉴가 갈려 있어, 각 화면에는 자기 쪽 문서만 연다. */
function defaultDocIdFor(section) {
  return section === 'guide' ? LECTURE_HOME_ID : DEFAULT_REFERENCE_DOC_ID;
}

/** 문서 id 가 이 화면(section)에 속하는지. 업로드본은 목록을 불러온 뒤에야 존재 여부를 알 수 있어 접두사만 본다. */
function isDocInSection(id, section) {
  if (section === 'guide') return isLectureGuideDocId(id);
  return Boolean(findReferenceDoc(id)) && !isLectureGuideDocId(id);
}

function readDocIdFromUrl(section) {
  const id = new URLSearchParams(window.location.search).get('doc') || defaultDocIdFor(section);
  return isDocInSection(id, section) ? id : defaultDocIdFor(section);
}

export default function ReferenceDocsPage({ isAdminShell = false, section = 'reference' }) {
  const isGuide = section === 'guide';
  const defaultDocId = defaultDocIdFor(section);
  const [docId, setDocId] = useState(() => readDocIdFromUrl(section));
  const [headings, setHeadings] = useState([]);
  const [guideHeadings, setGuideHeadings] = useState([]);
  const [guideActiveId, setGuideActiveId] = useState('');
  const guideJumpRef = useRef(null);
  const [navOpen, setNavOpen] = useState(false);
  const [hiddenIds, setHiddenIds] = useState([]);
  const [uploadedDocs, setUploadedDocs] = useState([]);
  const [zipBusy, setZipBusy] = useState(false);
  // 업로드본은 강의 가이드 화면에서만 쓴다. 참고문서 화면은 불러올 것이 없으니 처음부터 불러온 것으로 본다.
  const [uploadsLoaded, setUploadsLoaded] = useState(!isGuide);
  const [uploadedHtml, setUploadedHtml] = useState({ id: '', html: '', error: '' });
  /** 편집기 상태: 열려 있을 때만 값이 있다. rev 는 저장 뒤 편집기를 새 본문으로 다시 여는 용도. */
  const [editing, setEditing] = useState(null);
  const [uploadedHtmlRev, setUploadedHtmlRev] = useState(0);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const articleScrollRef = useRef(null);
  const [articleScrollEl, setArticleScrollEl] = useState(null);

  useEffect(() => {
    const onPop = () => setDocId(readDocIdFromUrl(section));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [section]);

  const selectDoc = useCallback((id) => {
    const url = new URL(window.location.href);
    url.searchParams.set('doc', id);
    window.history.pushState({}, '', url);
    setDocId(id);
    setNavOpen(false);
    articleScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const onHeadingsChange = useCallback((next) => {
    setHeadings(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    listHiddenReferenceDocIds().then((ids) => {
      if (!cancelled) setHiddenIds(ids);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const reloadUploads = useCallback(async () => {
    if (!isGuide) return;
    const list = await listUploadedGuides();
    setUploadedDocs(list);
    setUploadsLoaded(true);
  }, [isGuide]);

  useEffect(() => {
    reloadUploads();
  }, [reloadUploads]);

  const findDoc = useCallback(
    (id) => findReferenceDoc(id) || uploadedDocs.find((d) => d.id === id) || null,
    [uploadedDocs]
  );

  /** 저장소 가이드 + 업로드본을 그룹별로 묶는다 (저장소 그룹이 먼저). */
  const guideGroups = useMemo(() => {
    const groups = LECTURE_GUIDE_GROUPS.map((g) => ({ name: g.name, docs: [...g.docs] }));
    for (const d of uploadedDocs) {
      if (d.category === 'research') continue;
      let g = groups.find((x) => x.name === d.group);
      if (!g) {
        g = { name: d.group, docs: [] };
        groups.push(g);
      }
      g.docs.push(d);
    }
    return groups;
  }, [uploadedDocs]);

  const isHidden = useCallback((id) => hiddenIds.includes(id), [hiddenIds]);

  /** 제품(대분류) → 버전(중분류) 트리. 일반 사용자에게는 숨김 문서를 뺀다. */
  const buildTree = useCallback(
    (q) =>
      buildProductTree(
        guideGroups
          .map((g) => ({
            ...g,
            docs: filterDocsByQuery(
              g.docs.filter((d) => isAdminShell || !hiddenIds.includes(d.id)),
              q
            ),
          }))
          .filter((g) => g.docs.length > 0)
      ),
    [guideGroups, hiddenIds, isAdminShell]
  );
  /** 목차(왼쪽)는 항상 전체, 첫 화면(오른쪽)만 검색어로 좁힌다. */
  const visibleTree = useMemo(() => buildTree(''), [buildTree]);
  const filteredTree = useMemo(() => buildTree(query), [buildTree, query]);

  /** 리서치 자료: 최신순. 숨김은 관리자에게만 보인다. */
  const researchDocs = useMemo(
    () =>
      uploadedDocs
        .filter((d) => d.category === 'research' && (isAdminShell || !hiddenIds.includes(d.id)))
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
    [uploadedDocs, hiddenIds, isAdminShell]
  );
  const filteredResearch = useMemo(() => filterDocsByQuery(researchDocs, query), [researchDocs, query]);

  const toggleHidden = useCallback(
    async (id, hide) => {
      setBusy(true);
      setActionError('');
      const res = hide ? await hideReferenceDoc(id) : await restoreReferenceDoc(id);
      setBusy(false);
      if (!res.ok) {
        setActionError(res.message);
        return;
      }
      setHiddenIds((prev) => (hide ? [...new Set([...prev, id])] : prev.filter((x) => x !== id)));
    },
    [],
  );

  const active = findDoc(docId) || (uploadsLoaded ? findReferenceDoc(defaultDocId) : null);
  const activeHiddenForViewer = Boolean(active && !isAdminShell && isHidden(active.id));
  const src = active && !activeHiddenForViewer && active.file ? referenceDocPublicUrl(active.file) : '';
  const isUploadedActive = Boolean(active?.uploaded);
  const isHtml = active?.format === 'html' && !activeHiddenForViewer;
  const isIndex = active?.format === 'index';
  const wide = isHtml || isIndex;

  useEffect(() => {
    setGuideHeadings([]);
    setGuideActiveId('');
  }, [docId]);

  useEffect(() => {
    const urlId = new URLSearchParams(window.location.search).get('doc');
    if (uploadsLoaded && urlId && (!findDoc(urlId) || !isDocInSection(urlId, section))) {
      selectDoc(defaultDocId);
    }
  }, [selectDoc, uploadsLoaded, findDoc, section, defaultDocId]);

  // 업로드본은 본문을 따로 불러와 srcDoc 으로 보여 준다.
  useEffect(() => {
    if (!isUploadedActive || activeHiddenForViewer) return undefined;
    let cancelled = false;
    setUploadedHtml({ id: '', html: '', error: '' });
    fetchUploadedGuideHtml(active.id).then((res) => {
      if (cancelled) return;
      setUploadedHtml(
        res.ok ? { id: active.id, html: res.html, error: '' } : { id: active.id, html: '', error: res.message }
      );
    });
    return () => {
      cancelled = true;
    };
  }, [isUploadedActive, activeHiddenForViewer, active?.id, uploadedHtmlRev]);

  // 다른 문서로 이동하면 편집기를 닫는다.
  useEffect(() => {
    setEditing(null);
  }, [docId]);

  /** 강의가이드 전체(저장소 + 업로드, 보이는 것만)를 ZIP 하나로 내려받는다. */
  const downloadAllGuides = useCallback(async () => {
    setZipBusy(true);
    setActionError('');
    try {
      const items = [];
      for (const g of guideGroups) {
        for (const d of g.docs) {
          if (!isAdminShell && hiddenIds.includes(d.id)) continue;
          items.push({
            folder: g.name,
            title: d.title,
            load: async () => {
              if (d.uploaded) {
                const res = await fetchUploadedGuideHtml(d.id);
                return res.ok ? res.html : '';
              }
              const res = await fetch(referenceDocPublicUrl(d.file));
              return res.ok ? res.text() : '';
            },
          });
        }
      }
      const { blob, count, failed } = await buildGuideZip(items);
      if (count === 0) {
        setActionError('내려받을 가이드가 없습니다.');
      } else {
        const d = new Date();
        const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
        downloadBlob(`강의가이드-전체-${ymd}.zip`, blob);
        if (failed.length) setActionError(`${failed.length}개는 불러오지 못해 제외했습니다: ${failed.join(', ')}`);
      }
    } catch {
      setActionError('ZIP 파일을 만들지 못했습니다.');
    }
    setZipBusy(false);
  }, [guideGroups, hiddenIds, isAdminShell]);

  const downloadActive = useCallback(async () => {
    if (!active) return;
    setBusy(true);
    setActionError('');
    let html = '';
    if (active.uploaded) {
      if (uploadedHtml.id === active.id && uploadedHtml.html) {
        html = uploadedHtml.html;
      } else {
        const res = await fetchUploadedGuideHtml(active.id);
        if (res.ok) html = res.html;
        else setActionError(res.message);
      }
    } else {
      try {
        const res = await fetch(referenceDocPublicUrl(active.file));
        if (!res.ok) throw new Error(String(res.status));
        html = await res.text();
      } catch {
        setActionError('파일을 불러오지 못했습니다.');
      }
    }
    setBusy(false);
    if (html) downloadHtmlFile(guideFileName(active.title), html);
  }, [active, uploadedHtml]);

  const openEditor = useCallback(async () => {
    if (!active?.uploaded) return;
    setBusy(true);
    setActionError('');
    const res = await fetchUploadedGuideForEdit(active.id);
    setBusy(false);
    if (!res.ok) {
      setActionError(res.message);
      return;
    }
    setEditing({ id: active.id, html: res.html, hasPrevious: res.hasPrevious, rev: 0 });
  }, [active]);

  /** 저장·되돌리기 뒤 서버에 실제로 저장된 본문으로 편집기를 다시 연다. */
  const reloadEditor = useCallback(
    async (id) => {
      const fresh = await fetchUploadedGuideForEdit(id);
      if (fresh.ok) {
        setEditing((cur) => (cur ? { id, html: fresh.html, hasPrevious: fresh.hasPrevious, rev: cur.rev + 1 } : cur));
      }
      await reloadUploads();
      setUploadedHtmlRev((n) => n + 1);
    },
    [reloadUploads]
  );

  const saveEdit = useCallback(
    async (fields) => {
      const res = await updateUploadedGuide(active.id, fields);
      if (res.ok) await reloadEditor(active.id);
      return res;
    },
    [active, reloadEditor]
  );

  const revertEdit = useCallback(async () => {
    const res = await revertUploadedGuide(active.id);
    if (res.ok) await reloadEditor(active.id);
    return res;
  }, [active, reloadEditor]);

  /** 저장소 가이드는 파일이라 앱에서 못 고친다 → 업로드본 사본을 만들어 그쪽을 편집한다. */
  const copyForEdit = useCallback(async () => {
    if (!active || active.uploaded) return;
    if (!window.confirm(`'${active.title}' 가이드의 편집용 사본을 만들까요? 원본은 그대로 두고, 사본이 같은 그룹에 추가됩니다.`)) return;
    setBusy(true);
    setActionError('');
    try {
      const fileRes = await fetch(referenceDocPublicUrl(active.file));
      if (!fileRes.ok) throw new Error('파일을 불러오지 못했습니다.');
      const html = await fileRes.text();
      const res = await uploadLectureGuide({
        title: `${active.title} (사본)`.slice(0, 120),
        group: active.group,
        summary: active.summary || '',
        html,
      });
      if (!res.ok) throw new Error(res.message);
      await reloadUploads();
      selectDoc(res.data.id);
    } catch (error) {
      setActionError(error?.message || '사본을 만들지 못했습니다.');
    }
    setBusy(false);
  }, [active, reloadUploads, selectDoc]);

  const purgeActive = useCallback(async () => {
    if (!active?.uploaded) return;
    if (!window.confirm(`'${active.title}' 가이드를 완전히 삭제할까요? 되돌릴 수 없습니다.`)) return;
    setBusy(true);
    setActionError('');
    const res = await purgeUploadedGuide(active.id);
    setBusy(false);
    if (!res.ok) {
      setActionError(res.message);
      return;
    }
    await reloadUploads();
    selectDoc(LECTURE_HOME_ID);
  }, [active, reloadUploads, selectDoc]);

  const onUploaded = useCallback(
    async (id) => {
      await reloadUploads();
      selectDoc(id);
    },
    [reloadUploads, selectDoc]
  );

  return (
    <main className="ref-docs-shell">
      <div className="ref-docs-toolbar">
        <button
          type="button"
          className="ref-docs-toolbar__menu btn btn-secondary"
          onClick={() => setNavOpen((v) => !v)}
          aria-expanded={navOpen}
          aria-controls="ref-docs-nav"
        >
          <Menu size={18} aria-hidden />
          문서
        </button>
        <nav className="ref-docs-breadcrumb" aria-label="경로">
          <span className="ref-docs-breadcrumb__root">{isGuide ? '강의 가이드' : '참고문서'}</span>
          <ChevronRight size={14} className="ref-docs-breadcrumb__sep" aria-hidden />
          <span className="ref-docs-breadcrumb__current">{active?.title}</span>
        </nav>
      </div>

      <div className={`ref-docs-body${navOpen ? ' is-nav-open' : ''}${isIndex ? ' is-html' : ''}`}>
        <aside id="ref-docs-nav" className="ref-docs-nav" aria-label="문서 목록">
          <div className="ref-docs-nav__inner">
            {!isGuide && (
              <>
                <p className="ref-docs-nav__title">문서</p>
                <ul className="ref-docs-nav__list">
                  {REFERENCE_DOCS_NAV.map((d) => (
                    <li key={d.id}>
                      <button
                        type="button"
                        className={`ref-docs-nav__link${active?.id === d.id ? ' is-active' : ''}`}
                        onClick={() => selectDoc(d.id)}
                      >
                        {d.title}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {isGuide && (
              <>
                <p className="ref-docs-nav__title">강의 가이드</p>
                <ul className="ref-docs-nav__list">
                  <li>
                    <button
                      type="button"
                      className={`ref-docs-nav__link${isIndex ? ' is-active' : ''}`}
                      onClick={() => selectDoc(LECTURE_HOME_ID)}
                    >
                      전체 문서 모음
                    </button>
                  </li>
                </ul>
              </>
            )}
            {(isGuide ? visibleTree : []).map((p) => (
              <div
                key={p.product}
                className="ref-docs-nav__group"
                style={{ '--okd-product': productColor(p.product, LECTURE_PRODUCT_COLORS, DEFAULT_GROUP_COLOR) }}
              >
                <p className="ref-docs-nav__group-name">
                  <span className="ref-docs-nav__group-label">{groupLabel(p.product)}</span>
                  <span className="ref-docs-nav__group-count">{p.docCount}</span>
                </p>
                {p.versions.map((v) => (
                  <div key={v.name} className="ref-docs-nav__version">
                    {v.version && (
                      <p className="ref-docs-nav__version-name">
                        {v.version}
                        <span className="ref-docs-nav__version-count">{v.docs.length}</span>
                      </p>
                    )}
                    <ul className="ref-docs-nav__list ref-docs-nav__list--guides">
                      {v.docs.map((d) => (
                        <li key={d.id}>
                          <button
                            type="button"
                            className={`ref-docs-nav__link${active?.id === d.id ? ' is-active' : ''}`}
                            onClick={() => selectDoc(d.id)}
                          >
                            {d.title}
                            {isHidden(d.id) && <span className="ref-docs-nav__badge">숨김</span>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ))}
            {isGuide && researchDocs.length > 0 && (
              <div className="ref-docs-nav__group" style={{ '--okd-product': DEFAULT_GROUP_COLOR }}>
                <p className="ref-docs-nav__group-name">
                  <span className="ref-docs-nav__group-label">{groupLabel(LECTURE_RESEARCH_LABEL)}</span>
                  <span className="ref-docs-nav__group-count">{researchDocs.length}</span>
                </p>
                <div className="ref-docs-nav__version">
                  <ul className="ref-docs-nav__list ref-docs-nav__list--guides">
                    {researchDocs.map((d) => (
                      <li key={d.id}>
                        <button
                          type="button"
                          className={`ref-docs-nav__link${active?.id === d.id ? ' is-active' : ''}`}
                          onClick={() => selectDoc(d.id)}
                        >
                          {d.title}
                          {isHidden(d.id) && <span className="ref-docs-nav__badge">숨김</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
        </aside>

        {navOpen && (
          <button
            type="button"
            className="ref-docs-nav-backdrop"
            aria-label="문서 목록 닫기"
            onClick={() => setNavOpen(false)}
          />
        )}

        <div
          ref={(el) => {
            articleScrollRef.current = el;
            setArticleScrollEl(el);
          }}
          className="ref-docs-article-scroll"
        >
          <div className={`ref-docs-article-panel${wide ? ' ref-docs-article-panel--wide' : ''}${isIndex ? ' ref-docs-article-panel--home' : ''}`}>
            {activeHiddenForViewer ? (
              <p className="ref-docs-hidden-notice">이 가이드는 목록에서 숨겨졌습니다.</p>
            ) : null}
            {active && !activeHiddenForViewer && !isIndex && (
              <header className="ref-docs-article-header">
                <p className="ref-docs-article-eyebrow">{REF_DOC_CATEGORIES[active.category]}</p>
                <h1 className="ref-docs-article-title">{active.title}</h1>
                {active.summary && <p className="ref-docs-article-summary">{active.summary}</p>}
                {isAdminShell && active.format === 'html' && (
                  <div className="ref-docs-admin-bar">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={busy}
                      onClick={() => toggleHidden(active.id, !isHidden(active.id))}
                    >
                      {isHidden(active.id) ? '숨김 해제(복구)' : '목록에서 숨기기'}
                    </button>
                    {isUploadedActive ? (
                      <button type="button" className="btn btn-secondary" disabled={busy || Boolean(editing)} onClick={openEditor}>
                        편집
                      </button>
                    ) : (
                      <button type="button" className="btn btn-secondary" disabled={busy} onClick={copyForEdit}>
                        편집용 사본 만들기
                      </button>
                    )}
                    {isUploadedActive && (
                      <button type="button" className="btn btn-secondary" disabled={busy} onClick={purgeActive}>
                        완전 삭제
                      </button>
                    )}
                    {isHidden(active.id) && (
                      <span className="ref-docs-admin-bar__note">구성원에게는 보이지 않습니다.</span>
                    )}
                    {actionError && <span className="ref-docs-admin-bar__error">{actionError}</span>}
                  </div>
                )}
              </header>
            )}
            {isIndex ? (
              <>
                <section className="ref-docs-hero" style={{ backgroundImage: `url(${heroBg})` }}>
                  <img className="ref-docs-hero__logo" src={wordmark} alt="OKESTRO" />
                  <h1 className="ref-docs-hero__title">{active.title}</h1>
                  <p className="ref-docs-hero__desc">{active.summary}</p>
                  <button
                    type="button"
                    className="ref-docs-hero__cta"
                    onClick={() =>
                      document.getElementById('lecture-guide-list')?.scrollIntoView({ behavior: 'smooth' })
                    }
                  >
                    가이드 둘러보기
                    <ArrowDown size={16} aria-hidden />
                  </button>
                </section>
                <div className="ref-docs-index" id="lecture-guide-list">
                <LectureGuideUploadPanel
                  mode={isAdminShell ? 'admin' : 'member'}
                  groups={guideGroups.map((g) => g.name)}
                  existing={uploadedDocs.map((d) => ({
                    title: d.title,
                    group: d.category === 'research' ? RESEARCH_GROUP : d.group,
                  }))}
                  onUploaded={onUploaded}
                />
                {isAdminShell && <LectureGuideSubmissions onApproved={onUploaded} />}
                <div className="ref-docs-zip">
                  <button type="button" className="ref-docs-html-actions__btn" disabled={zipBusy} onClick={downloadAllGuides}>
                    <Download size={14} aria-hidden /> {zipBusy ? 'ZIP 만드는 중…' : '전체 다운로드 (ZIP)'}
                  </button>
                  {actionError && <p className="ref-docs-admin-bar__error">{actionError}</p>}
                </div>
                <div className="ref-docs-search">
                  <Search size={16} aria-hidden />
                  <input
                    type="search"
                    className="form-input"
                    aria-label="문서 검색"
                    placeholder="제목·요약·태그로 검색"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
                {query.trim() && filteredTree.length === 0 && filteredResearch.length === 0 && (
                  <p className="ref-docs-hidden-notice">'{query.trim()}'에 해당하는 문서가 없습니다.</p>
                )}
                {filteredTree.map((p) => {
                  const icon = productColor(p.product, LECTURE_PRODUCT_ICONS, '');
                  return (
                    <section
                      key={p.product}
                      className="ref-docs-product"
                      style={{ '--okd-product': productColor(p.product, LECTURE_PRODUCT_COLORS, DEFAULT_GROUP_COLOR) }}
                    >
                      <header className="ref-docs-product__head">
                        {icon ? (
                          <img className="ref-docs-product__icon" src={icon} alt="" width="72" height="72" />
                        ) : LECTURE_GROUP_EMOJI[p.product] ? (
                          <span className="ref-docs-product__icon ref-docs-product__emoji" aria-hidden>
                            {LECTURE_GROUP_EMOJI[p.product]}
                          </span>
                        ) : (
                          <span className="ref-docs-product__icon ref-docs-product__icon--fallback" aria-hidden>
                            {p.product.slice(0, 1)}
                          </span>
                        )}
                        <div className="ref-docs-product__title">
                          <h2 className="ref-docs-product__name">{p.product}</h2>
                          <p className="ref-docs-product__meta">
                            가이드 {p.docCount}개
                            {p.versions.some((v) => v.version) &&
                              ` · 버전 ${p.versions
                                .map((v) => v.version)
                                .filter(Boolean)
                                .join(', ')}`}
                          </p>
                        </div>
                      </header>
                      {p.versions.map((v) => (
                        <div key={v.name} className="ref-docs-index__group">
                          {v.version && (
                            <div className="ref-docs-index__group-head">
                              <span className="ref-docs-index__badge">{v.version}</span>
                              <h3 className="ref-docs-index__group-name">시연·구성 가이드</h3>
                              <span className="ref-docs-index__count">{v.docs.length}개</span>
                            </div>
                          )}
                          <div className="ref-docs-index__grid">
                            {v.docs.map((d) => (
                              <button
                                key={d.id}
                                type="button"
                                className={`ref-docs-card${isHidden(d.id) ? ' is-hidden' : ''}`}
                                onClick={() => selectDoc(d.id)}
                              >
                                <span className="ref-docs-card__title">{d.title}</span>
                                {d.summary && <span className="ref-docs-card__summary">{d.summary}</span>}
                                <span
                                  className={`ref-docs-card__meta${isHidden(d.id) ? ' ref-docs-card__meta--hidden' : ''}`}
                                >
                                  {isHidden(d.id) ? '숨김 · 관리자에게만 보임' : '가이드 열기'}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </section>
                  );
                })}
                {filteredResearch.length > 0 && (
                  <section className="ref-docs-product ref-docs-research" style={{ '--okd-product': DEFAULT_GROUP_COLOR }}>
                    <header className="ref-docs-product__head">
                      <span className="ref-docs-product__icon ref-docs-product__emoji" aria-hidden>
                        {LECTURE_GROUP_EMOJI[LECTURE_RESEARCH_LABEL]}
                      </span>
                      <div className="ref-docs-product__title">
                        <h2 className="ref-docs-product__name">{LECTURE_RESEARCH_LABEL}</h2>
                        <p className="ref-docs-product__meta">문서 {filteredResearch.length}개 · 최신순</p>
                      </div>
                    </header>
                    <div className="ref-docs-index__grid">
                      {filteredResearch.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className={`ref-docs-card${isHidden(d.id) ? ' is-hidden' : ''}`}
                          onClick={() => selectDoc(d.id)}
                        >
                          <span className="ref-docs-card__title">{d.title}</span>
                          {d.summary && <span className="ref-docs-card__summary">{d.summary}</span>}
                          {d.tags?.length > 0 && (
                            <span className="ref-docs-card__tags">
                              {d.tags.map((t) => (
                                <span key={t} className="ref-docs-card__tag">
                                  #{t}
                                </span>
                              ))}
                            </span>
                          )}
                          <span
                            className={`ref-docs-card__meta${isHidden(d.id) ? ' ref-docs-card__meta--hidden' : ''}`}
                          >
                            {isHidden(d.id) ? '숨김 · 관리자에게만 보임' : `${String(d.createdAt || '').slice(0, 10)} · 문서 열기`}
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
                </div>
              </>
            ) : !active ? (
              <p className="ref-docs-hidden-notice">문서를 불러오는 중입니다.</p>
            ) : activeHiddenForViewer ? null : isHtml ? (
              <>
                <p className="ref-docs-html-actions">
                  {!isUploadedActive && (
                    <a href={src} target="_blank" rel="noopener noreferrer">
                      새 탭에서 열기
                    </a>
                  )}
                  <button type="button" className="ref-docs-html-actions__btn" disabled={busy} onClick={downloadActive}>
                    HTML 다운로드
                  </button>
                  {!isAdminShell && actionError && <span className="ref-docs-admin-bar__error">{actionError}</span>}
                </p>
                {isUploadedActive && uploadedHtml.error && (
                  <p className="ref-docs-admin-bar__error">{uploadedHtml.error}</p>
                )}
                {isAdminShell && isUploadedActive && editing?.id === active.id ? (
                  <LectureGuideEditor
                    key={`${editing.id}-${editing.rev}`}
                    doc={active}
                    initialHtml={editing.html}
                    hasPrevious={editing.hasPrevious}
                    groups={guideGroups.map((g) => g.name)}
                    onSave={saveEdit}
                    onRevert={revertEdit}
                    onClose={() => {
                      setEditing(null);
                      setUploadedHtmlRev((n) => n + 1);
                    }}
                  />
                ) : isUploadedActive && uploadedHtml.id !== active.id ? (
                  !uploadedHtml.error && <p className="ref-docs-hidden-notice">가이드를 불러오는 중입니다.</p>
                ) : (
                <LectureGuideFrame
                  {...(isUploadedActive ? { srcDoc: uploadedHtml.html } : { src })}
                  title={active.title}
                  scrollEl={articleScrollEl}
                  onHeadings={setGuideHeadings}
                  onActiveChange={setGuideActiveId}
                  jumpRef={guideJumpRef}
                />
                )}
              </>
            ) : (
              <MarkdownDocViewer key={src} src={src} onHeadingsChange={onHeadingsChange} onDocSelect={selectDoc} />
            )}
          </div>
        </div>

        {!isIndex && (
          <aside className="ref-docs-toc-rail" aria-label="이 페이지 목차">
            <div className="ref-docs-toc-rail__inner">
              <p className="ref-docs-toc-rail__title">On this page</p>
              {isHtml ? (
                guideHeadings.length ? (
                  <nav className="doc-toc" aria-label="목차">
                    <ul className="doc-toc__list">
                      {guideHeadings.map((h) => (
                        <li
                          key={h.id}
                          className={`doc-toc__item doc-toc__item--h${h.level}${guideActiveId === h.id ? ' is-active' : ''}`}
                        >
                          <a
                            href={`#${h.id}`}
                            className="doc-toc__link"
                            onClick={(e) => {
                              e.preventDefault();
                              guideJumpRef.current?.(h.id);
                            }}
                          >
                            {h.text}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </nav>
                ) : (
                  <p className="doc-toc__empty">목차를 불러오는 중입니다.</p>
                )
              ) : (
                <DocTableOfContents headings={headings} scrollRoot={articleScrollEl} />
              )}
            </div>
          </aside>
        )}
      </div>
    </main>
  );
}
