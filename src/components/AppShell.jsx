import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  BookMarked,
  BookOpen,
  BookOpenText,
  Calendar,
  ChevronDown,
  ExternalLink,
  Presentation,
  BookOpenCheck,
  CheckCircle,
  Eye,
  FileSpreadsheet,
  GraduationCap,
  ClipboardList,
  Pencil,
  PieChart,
  Settings,
  Smartphone,
  Type,
  KeyRound,
  Lightbulb,
  LogOut,
  UtensilsCrossed,
  MessageCircle,
  Megaphone,
  Shield,
  Sparkles,
  User,
  Trello,
  Crown,
  Zap,
  Clapperboard,
  Menu,
} from 'lucide-react';
import LeaderKpiApprovalBell from './LeaderKpiApprovalBell';
import { useGuideSubmissionsBadge } from '../hooks/useGuideSubmissionsBadge';
import { useLeaderKpiPendingBadge } from '../hooks/useLeaderKpiPendingBadge';
import { useAnnouncementsUnreadBadge } from '../hooks/useAnnouncementsUnreadBadge';
import { useCsrRequestsUnreadBadge } from '../hooks/useCsrRequestsUnreadBadge';
import { formatKpiMemberLabel, findKpiMember } from '../constants/kpiMembers';
import {
  NAV_GROUP_COMMON,
  NAV_GROUP_EXPERIMENTAL,
  NAV_GROUP_LEADER_WORK,
  NAV_GROUP_MEMBER_WORK,
  NAV_GROUP_TEAM_COMMON,
  NAV_GROUP_VIEWER,
  NAV_GROUP_VIEWER_KPI,
  URL_ACCESS_ADMIN,
} from '../constants/teamAccess';
import { isModuleVisibleInViewer } from '../constants/viewerMenu';
import {
  formatAppVersion,
  getDevelopmentAppUrl,
  getEnvironmentBannerMeta,
  getEnvironmentLabel,
  getProductionAppUrl,
  canShowLeaderDevUrlLink,
  isProductionEnvironment,
} from '../constants/appEnv';
import { isEditorMode } from '../utils/appMode';
import { logoutAdminGate } from '../constants/adminGate';
import { useFontSizePreference } from '../hooks/useFontSizePreference';
import { useProjectSidebar } from '../hooks/useProjectSidebar';
import { canUseCompetencyPilot } from '../hooks/useTeamAccess';
import { uiTooltip } from '../utils/uiTooltip';
import NavLabelsModal from './NavLabelsModal';
import { useNavOrder } from '../hooks/useNavOrder';
import { useSharedNavSettings } from '../hooks/useSharedNavSettings';
import MobileHomeGuideModal from './MobileHomeGuideModal';
import AppModuleNavItem from './AppModuleNavItem';
import { OKSS_MODULE_LINKS } from '../constants/okssLinks';
import { buildAppModuleUrl } from '../hooks/useAppModule';
import { openAppModuleInNewTab } from '../utils/appModuleNavigation';
import {
  buildAdminShortcutHref,
  buildLeaderMemberShortcutHref,
  withAppBase,
} from '../utils/appRoute';
import { checkSupabaseHealth, SUPABASE_HEALTH_STATUS } from '../utils/supabaseHealth';
import okestroWordmark from '../assets/okestro/logo-wordmark.svg';

export default function AppShell({
  activeModule,
  onModuleChange,
  navLabels,
  navDefaults,
  onNavLabelSave,
  onNavLabelsReset,
  onNavLabelsReplace,
  isViewer,
  isPublicViewerScope = false,
  viewerMenuVisibility = null,
  onOpenViewerMenuSettings,
  onOpenAdminGateHint,
  sidebarFooter = null,
  teamAccess = null,
  children,
}) {
  const [navLabelsOpen, setNavLabelsOpen] = useState(false);
  const {
    orderOf,
    moveItem: moveNavItem,
    moveItemToEdge: moveNavItemToEdge,
    resetOrder: resetNavOrder,
    replaceOrder: replaceNavOrder,
    saved: savedNavOrder,
  } = useNavOrder();
  const [mobileGuideOpen, setMobileGuideOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [supabaseHealth, setSupabaseHealth] = useState(null);
  const [supabaseHealthChecking, setSupabaseHealthChecking] = useState(false);
  const { fontSizeId, setFontSizeId, options: fontSizeOptions } = useFontSizePreference();
  const canEditNav = isEditorMode();
  const { collapsed, drawerOpen, toggleSidebar, closeDrawer, onNavSelect } = useProjectSidebar();

  const isProd = isProductionEnvironment();
  const showLeaderDevUrlLink = canShowLeaderDevUrlLink({
    isViewer,
    isPublicViewerScope,
    teamAccess,
  });
  const devUrlTooltip = isProd
    ? '로컬 개발 URL 새 탭 (localhost:3000)'
    : '팀장 dev URL (배포 후 운영 화면 툴바에도 표시)';
  const envLabel = getEnvironmentLabel();
  const versionLabel = formatAppVersion();
  const banner = useMemo(() => getEnvironmentBannerMeta({ isViewer }), [isViewer]);

  useEffect(() => {
    document.title = `교육팀 TMS ${versionLabel} · ${envLabel}`;
    document.documentElement.dataset.tmsEnv = isProd ? 'production' : 'development';
    document.documentElement.dataset.tmsVersion = versionLabel.replace(/^v/, '');
  }, [envLabel, isProd, versionLabel]);

  const navTooltipProps = (label) =>
    collapsed
      ? { 'data-nav-tooltip': label, title: label, 'aria-label': label }
      : uiTooltip(label);

  const showInViewer = (module) =>
    !isViewer || (viewerMenuVisibility && isModuleVisibleInViewer(module, viewerMenuVisibility));

  const canShowEditModule = (module) => {
    if (isViewer) return showInViewer(module);
    if (!teamAccess) return false;
    return teamAccess.canAccessModule(module);
  };

  const isAdminShell = Boolean(teamAccess?.isAdmin && !teamAccess?.isMemberScope);

  // 메뉴 이름·순서는 팀 공유 저장소가 정본이다. 관리자 사이드바에서만 읽고 쓴다.
  const sharedNav = useSharedNavSettings({
    enabled: canEditNav && isAdminShell && !isPublicViewerScope,
    labels: navLabels,
    defaults: navDefaults,
    order: savedNavOrder,
    onRemote: ({ labels, order }) => {
      onNavLabelsReplace?.(labels);
      replaceNavOrder(order);
    },
  });
  const handleNavMove = (group, id, delta) => {
    moveNavItem(group, id, delta);
    sharedNav.markChanged();
  };
  const handleNavMoveEdge = (group, id, edge) => {
    moveNavItemToEdge(group, id, edge);
    sharedNav.markChanged();
  };
  const handleNavLabelSave = (id, value) => {
    if (navLabels[id] === value) return;
    onNavLabelSave(id, value);
    sharedNav.markChanged();
  };
  const isMemberShell = Boolean(teamAccess?.isMemberScope);

  const showMemberWorkNav = !isViewer && (isMemberShell || isAdminShell);
  const showTeamCommonNav = !isViewer && isMemberShell;
  const showLeaderNav = !isViewer && isAdminShell;
  const showGeneralNav = !isViewer && isAdminShell;
  const showExperimentalNav = !isViewer && isAdminShell;
  const showLeaderApprovalBadge = showLeaderNav && teamAccess?.isAdmin && !teamAccess?.isMemberScope;
  const leaderPending = useLeaderKpiPendingBadge(showLeaderApprovalBadge);
  const showAnnouncementsBadge = showGeneralNav || showTeamCommonNav;
  const announcementsUnread = useAnnouncementsUnreadBadge(showAnnouncementsBadge);
  const showCsrRequestsBadge = showGeneralNav;
  const csrRequestsUnread = useCsrRequestsUnreadBadge(showCsrRequestsBadge);
  const guideSubmissions = useGuideSubmissionsBadge(showLeaderApprovalBadge);
  const canUseCompetencyPilotNav = canUseCompetencyPilot(teamAccess);
  const competencyPreviewMessage =
    '역량 평가는 기능 개선 중이라 아직 공개 전입니다. 먼저 A 구성원과 팀장/관리자 화면에서 테스트 후 순차 공개할 예정입니다.';

  const supabaseHealthLabel =
    supabaseHealth?.status === SUPABASE_HEALTH_STATUS.OK
      ? 'Supabase 정상'
      : supabaseHealth?.status === SUPABASE_HEALTH_STATUS.ERROR
        ? 'Supabase 오류'
        : supabaseHealth?.status === SUPABASE_HEALTH_STATUS.DISABLED
          ? 'Supabase 비활성'
          : 'Supabase 점검';

  const handleSupabaseHealthCheck = async () => {
    setSupabaseHealthChecking(true);
    const result = await checkSupabaseHealth();
    setSupabaseHealth(result);
    setSupabaseHealthChecking(false);
  };

  const navBtn = (module, Icon, { viewer = false, badgeCount = 0 } = {}) => {
    const visible = viewer ? showInViewer(module) : canShowEditModule(module);
    if (!visible) return null;
    const label = navLabels[module];
    const itemViewer = viewer || isViewer;
    return (
      <AppModuleNavItem
        key={module}
        module={module}
        label={label}
        icon={Icon}
        isActive={activeModule === module}
        isViewer={itemViewer}
        badgeCount={badgeCount}
        tooltipProps={navTooltipProps(label)}
        externalHref={OKSS_MODULE_LINKS[module] || ''}
        onNavigate={(mod) => {
          onModuleChange(mod);
          onNavSelect();
        }}
      />
    );
  };

  const currentScreenHref = buildAppModuleUrl(activeModule, {
    mode: isViewer ? 'view' : undefined,
  });

  /** 그룹의 저장된 순서대로 메뉴를 그린다. 순서 변경은 관리자 사이드바 그룹에만 적용된다. */
  const NAV_ITEM_ICONS = {
    ledger: FileSpreadsheet,
    announcements: Megaphone,
    csr: Lightbulb,
    lunch: UtensilsCrossed,
    'lecture-guide': BookOpenText,
    'lecture-journal': GraduationCap,
    'meeting-minutes': ClipboardList,
    kanban: Trello,
    'ai-office': Crown,
    journal: Calendar,
    competency: Award,
    academizer: Presentation,
    'study-room': BookOpenCheck,
    'cloud-chatbot': MessageCircle,
    kpi: BarChart3,
    'kpi-report': PieChart,
    'kpi-approve': CheckCircle,
    automation: Zap,
    studio: Clapperboard,
  };
  const renderOrdered = (group, badges = {}) =>
    orderOf(group).map((id) => {
      if (id === 'competency' && !canUseCompetencyPilotNav) {
        return (
          <button
            key={id}
            type="button"
            className="project-nav-item project-nav-item--disabled-preview"
            aria-disabled="true"
            title={competencyPreviewMessage}
            onClick={() => {
              window.alert(competencyPreviewMessage);
              onNavSelect();
            }}
          >
            <Award size={18} aria-hidden />
            <span>{navLabels.competency || '역량 평가'}</span>
          </button>
        );
      }
      return navBtn(id, NAV_ITEM_ICONS[id], badges[id] ? { badgeCount: badges[id] } : undefined);
    });

  const NavGroup = ({ title, children, className = '' }) => {
    const items = React.Children.toArray(children).filter(Boolean);
    if (!items.length) return null;
    return (
      <div className={`project-nav-group${className ? ` ${className}` : ''}`}>
        <p className="project-nav-group__title" aria-hidden={collapsed}>
          {title}
        </p>
        <div className="project-nav-group__items">{items}</div>
      </div>
    );
  };

  const viewerLedgerOnly =
    isViewer &&
    !isPublicViewerScope &&
    viewerMenuVisibility &&
    !viewerMenuVisibility.lunch &&
    !viewerMenuVisibility.csr &&
    !viewerMenuVisibility['lecture-guide'] &&
    !viewerMenuVisibility['lecture-journal'] &&
    !viewerMenuVisibility['meeting-minutes'] &&
    !viewerMenuVisibility['kpi-report'] &&
    !viewerMenuVisibility['kpi-approve'] &&
    !viewerMenuVisibility.docs;

  const railLabel = collapsed ? '펼침' : '접기';
  const railTitle = collapsed ? '메뉴 펼치기' : '메뉴 접기';
  return (
    <div
      className={`project-app theme-tms${isProd ? ' is-prod-env' : ' is-dev-env'}${viewerLedgerOnly ? ' is-viewer-ledger-only' : ''}${isPublicViewerScope ? ' is-public-viewer-guide' : ''}`}
    >
      <p className="app-banner">
        <span className="app-banner__brand">
          교육팀 TMS
          <span className="app-version-badge">{versionLabel}</span>
          <span className={`app-env-badge app-env-badge--${isProd ? 'prod' : 'dev'}`}>{envLabel}</span>
        </span>
        <span className="app-banner__tagline">
          {isPublicViewerScope
            ? '역할별 접속 URL 안내'
            : isViewer
              ? '교육팀 팀 빌딩비 장부'
              : '팀 빌딩비·주간 업무 일지'}
        </span>
        <span className="app-banner__meta">{banner.meta}</span>
      </p>

      <div
        className="project-nav-backdrop"
        hidden={!drawerOpen}
        aria-hidden={!drawerOpen}
        onClick={closeDrawer}
      />

      <div
        className={`app-shell project-shell${collapsed ? ' is-sidebar-collapsed' : ''}`}
        id="app-shell"
      >
        <aside className="project-sidebar" id="sidebar" aria-label="서비스 메뉴">
          <div className="project-sidebar__head">
            <div className="project-sidebar__top">
              <span
                className="project-sidebar__wordmark"
                role="img"
                aria-label="OKESTRO"
                style={{ '--wordmark-url': `url(${okestroWordmark})` }}
              />
              <button
                type="button"
                className="project-sidebar-rail"
                id="sidebar-toggle"
                aria-expanded={!collapsed}
                aria-controls="sidebar"
                aria-label={railTitle}
                data-ui-tooltip={railTitle}
                title={railTitle}
                onClick={toggleSidebar}
              >
                <span className="project-sidebar-rail__icon" aria-hidden="true">
                  ‹
                </span>
                <span className="project-sidebar-rail__label">{railLabel}</span>
              </button>
            </div>
            <div className="logo-block project-logo">
              <h1>
                <span className="logo-block__icon project-logo__mark" aria-hidden="true">
                  <img src="/okestro-logo-white.png" alt="" />
                </span>
                <span className="logo-block__text project-logo__text">EDU TMS</span>
              </h1>
              <p className="logo-block__sub project-logo__sub">
                교육팀 관리 · {versionLabel}
              </p>
            </div>
          </div>

          {!viewerLedgerOnly && !isPublicViewerScope && (
            <nav className="project-sidebar-nav" aria-label="주 메뉴">
              {isViewer ? (
                <>
                  <NavGroup title={NAV_GROUP_VIEWER}>
                    {navBtn('ledger', FileSpreadsheet, { viewer: true })}
                    {navBtn('lunch', UtensilsCrossed, { viewer: true })}
                    {navBtn('csr', Lightbulb, { viewer: true })}
                    {navBtn('lecture-guide', BookOpenText, { viewer: true })}
                    {navBtn('lecture-journal', GraduationCap, { viewer: true })}
                    {navBtn('meeting-minutes', ClipboardList, { viewer: true })}
                  </NavGroup>
                  <NavGroup title={NAV_GROUP_VIEWER_KPI} className="project-nav-group--leader">
                    {navBtn('kpi-report', PieChart, { viewer: true })}
                    {navBtn('kpi-approve', CheckCircle, { viewer: true })}
                  </NavGroup>
                </>
              ) : (
                <>
                  {showGeneralNav && (
                    <NavGroup title={NAV_GROUP_COMMON}>
                      {renderOrdered('common', {
                        announcements: announcementsUnread.count,
                        csr: csrRequestsUnread.count,
                      })}
                    </NavGroup>
                  )}
                  {showTeamCommonNav && (
                    <NavGroup title={NAV_GROUP_TEAM_COMMON}>
                      {navBtn('ledger', FileSpreadsheet)}
                      {navBtn('announcements', Megaphone, {
                        badgeCount: announcementsUnread.count,
                      })}
                      {navBtn('lunch', UtensilsCrossed)}
                      {navBtn('csr', Lightbulb)}
                      {navBtn('meeting-minutes', ClipboardList)}
                      {navBtn('kanban', Trello)}
                      {navBtn('academizer', Presentation)}
                      {navBtn('study-room', BookOpenCheck)}
                    </NavGroup>
                  )}
                  {showMemberWorkNav && (
                    <NavGroup title={NAV_GROUP_MEMBER_WORK}>{renderOrdered('memberWork')}</NavGroup>
                  )}
                  {showExperimentalNav && (
                    <NavGroup title={NAV_GROUP_EXPERIMENTAL} className="project-nav-group--experimental">
                      {renderOrdered('experimental')}
                    </NavGroup>
                  )}
                  {showLeaderNav && (
                    <NavGroup title={NAV_GROUP_LEADER_WORK} className="project-nav-group--leader">
                      {renderOrdered('leader', { 'kpi-approve': leaderPending.count })}
                    </NavGroup>
                  )}
                </>
              )}
            </nav>
          )}

          {!viewerLedgerOnly && !isPublicViewerScope && (showGeneralNav || showTeamCommonNav || isMemberShell || isViewer) && (
            <nav className="project-sidebar-nav-footer" aria-label="도구·참고">
              {isAdminShell && (
                <a
                  className="nav-item project-nav-item project-nav-item--hub"
                  href={withAppBase('/')}
                  onClick={onNavSelect}
                  {...navTooltipProps('접속 안내')}
                >
                  <Sparkles size={16} className="nav-item__icon project-nav-item__icon" aria-hidden />
                  <span className="nav-item__label project-nav-item__label">접속 안내</span>
                </a>
              )}
              {(canShowEditModule('glossary') || (isViewer && showInViewer('glossary'))) &&
                navBtn('glossary', BookMarked, isViewer ? { viewer: true } : undefined)}
              {(canShowEditModule('docs') || (isViewer && showInViewer('docs'))) &&
                navBtn('docs', BookOpen, isViewer ? { viewer: true } : undefined)}
            </nav>
          )}

          <div className="project-sidebar-bottom">
            <div className="project-settings-menu">
              <button
                type="button"
                className={`nav-item project-nav-item project-nav-item--utility project-settings-trigger${settingsOpen ? ' is-open' : ''}`}
                onClick={() => setSettingsOpen((open) => !open)}
                {...navTooltipProps('설정')}
                aria-expanded={settingsOpen}
                aria-haspopup="menu"
              >
                <Settings size={16} className="nav-item__icon project-nav-item__icon" aria-hidden />
                <span className="nav-item__label project-nav-item__label">설정</span>
                <ChevronDown
                  size={14}
                  className="project-settings-trigger__caret"
                  aria-hidden
                />
              </button>
              {settingsOpen && (
                <div className="project-settings-popover" role="menu" aria-label="설정 메뉴">
                  {canEditNav && isAdminShell && !isPublicViewerScope && (
                    <>
                      <button
                        type="button"
                        className="project-settings-popover__item"
                        onClick={() => {
                          setSettingsOpen(false);
                          setTimeout(() => onOpenViewerMenuSettings?.(), 0);
                          onNavSelect();
                        }}
                      >
                        <Eye size={14} aria-hidden />
                        조회 화면 메뉴
                      </button>
                      <button
                        type="button"
                        className="project-settings-popover__item"
                        onClick={() => {
                          setSettingsOpen(false);
                          setTimeout(() => onOpenAdminGateHint?.(), 0);
                          onNavSelect();
                        }}
                      >
                        <KeyRound size={14} aria-hidden />
                        로그인 비밀번호 힌트
                      </button>
                      <button
                        type="button"
                        className="project-settings-popover__item"
                        onClick={() => {
                          setSettingsOpen(false);
                          setNavLabelsOpen(true);
                          onNavSelect();
                        }}
                      >
                        <Pencil size={14} aria-hidden />
                        메뉴 이름·순서 변경
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="project-settings-popover__item"
                    onClick={() => {
                      setSettingsOpen(false);
                      openAppModuleInNewTab(currentScreenHref);
                      onNavSelect();
                    }}
                  >
                    <ExternalLink size={14} aria-hidden />
                    현재 화면 새 탭에서 열기
                  </button>
                  <button
                    type="button"
                    className="project-settings-popover__item"
                    onClick={() => {
                      setSettingsOpen(false);
                      setMobileGuideOpen(true);
                      onNavSelect();
                    }}
                  >
                    <Smartphone size={14} aria-hidden />
                    홈 화면에 추가
                  </button>
                  <div className="project-settings-popover__section" role="group" aria-label="글자 크기">
                    <p className="project-settings-popover__section-title">
                      <Type size={14} aria-hidden />
                      글자 크기
                    </p>
                    <div className="project-font-size-options">
                      {fontSizeOptions.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`project-font-size-option${fontSizeId === opt.id ? ' is-active' : ''}`}
                          aria-pressed={fontSizeId === opt.id}
                          onClick={() => setFontSizeId(opt.id)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <p className="sidebar-note project-sidebar-note">
              {isPublicViewerScope ? (
                <>역할별 접속 안내 · 북마크 URL 선택</>
              ) : isViewer ? (
                <>교육팀 조회 · 팀 빌딩비 장부</>
              ) : teamAccess?.isMemberScope ? (
                <>사용자 · 일지·역량·팀 공통·참고문서</>
              ) : (
                <>관리자 · 장부·KPI·팀 일지</>
              )}
              {!isProd && (
                <>
                  <br />
                  <span className="sidebar-note__dev">{banner.devWarning}</span>
                </>
              )}
            </p>

            {sidebarFooter}
          </div>
        </aside>

        <div className="main project-main">
          <div className="toolbar project-toolbar">
            <button
              type="button"
              className="btn btn-secondary project-nav-toggle"
              id="sidebar-toggle-toolbar"
              aria-label="사이드바 메뉴 열기·닫기"
              aria-expanded={drawerOpen}
              aria-controls="sidebar"
              {...uiTooltip('사이드바 메뉴 열기·닫기', 'below')}
              onClick={toggleSidebar}
            >
              <Menu size={18} aria-hidden />
            </button>
            {!isProd && (
              <a
                className="btn btn--prod-link"
                href={getProductionAppUrl(
                  isViewer ? 'view' : 'edit',
                  typeof window !== 'undefined' ? window.location.href : undefined
                )}
                {...uiTooltip('운영 URL 새 탭', 'below')}
              >
                운영 URL
              </a>
            )}
            {showLeaderDevUrlLink && (
              <a
                className="btn btn--dev-link"
                href={getDevelopmentAppUrl()}
                target="_blank"
                rel="noopener noreferrer"
                {...uiTooltip(devUrlTooltip, 'below')}
              >
                개발 URL
              </a>
            )}
            <p className="project-toolbar__title">
              {isPublicViewerScope ? '접속 안내' : navLabels[activeModule]}
              <span className="project-toolbar__env">{envLabel}</span>
              {teamAccess?.isMemberScope && teamAccess.scopedMember && (
                <span className="project-toolbar__scope">
                  {formatKpiMemberLabel(findKpiMember(teamAccess.scopedMember))}
                </span>
              )}
              {teamAccess?.isAdmin && !teamAccess.isMemberScope && (
                <span className="project-toolbar__scope project-toolbar__scope--leader">관리자</span>
              )}
              {isAdminShell && (
                <span className="project-toolbar__supabase-health">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleSupabaseHealthCheck}
                    disabled={supabaseHealthChecking}
                    {...uiTooltip('Supabase 연결 상태 점검', 'below')}
                  >
                    {supabaseHealthChecking ? 'Supabase 점검 중…' : supabaseHealthLabel}
                  </button>
                  {supabaseHealth?.message && (
                    <span
                      className={`project-toolbar__supabase-health-message project-toolbar__supabase-health-message--${supabaseHealth.status}`}
                      title={supabaseHealth.message}
                    >
                      {supabaseHealth.message}
                    </span>
                  )}
                </span>
              )}
            </p>
            {(showLeaderApprovalBadge ||
              (isAdminShell && !isViewer) ||
              (isMemberShell && !isViewer)) && (
              <div className="project-toolbar__actions">
                {showLeaderApprovalBadge && (
                  <LeaderKpiApprovalBell
                    count={(leaderPending?.count || 0) + (csrRequestsUnread?.count || 0) + guideSubmissions.count}
                    summary={{ ...(leaderPending?.summary || {}), csr: csrRequestsUnread?.count || 0, guide: guideSubmissions.count }}
                    period={leaderPending?.period}
                    items={[
                      ...(leaderPending?.items || []),
                      ...(csrRequestsUnread?.items?.map(req => ({
                        type: 'CSR',
                        label: `새로운 이것도(CSR) 제안: ${req.title}`,
                        submittedAt: req.createdAt,
                        member: { code: 'N/A', displayName: req.requester || '알 수 없음' },
                        href: buildAppModuleUrl('csr', { access: URL_ACCESS_ADMIN }),
                        id: req.id,
                      })) || []),
                      ...guideSubmissions.items.map((g) => ({
                        type: '가이드',
                        label: `구성원 가이드 제출: ${g.title}${g.submitter ? ` (${g.submitter})` : ''}`,
                        submittedAt: g.createdAt,
                        member: { code: 'N/A', displayName: g.submitter || '' },
                        href: buildAppModuleUrl('lecture-guide', { access: URL_ACCESS_ADMIN }),
                        id: g.id,
                      })),
                    ].sort((a, b) => {
                      const timeA = a.submittedAt ? new Date(a.submittedAt).getTime() : 0;
                      const timeB = b.submittedAt ? new Date(b.submittedAt).getTime() : 0;
                      return timeB - timeA;
                    })}
                  />
                )}
                {isAdminShell && !isViewer && (
                  <a
                    className="btn btn--hub project-toolbar__scope-link"
                    href={buildLeaderMemberShortcutHref()}
                    {...uiTooltip('구성원 A(/yhkim) 일지·업무 화면으로 이동', 'below')}
                  >
                    <User size={14} aria-hidden />
                    구성원 A
                  </a>
                )}
                {isAdminShell && !isViewer && (
                  <button
                    type="button"
                    className="btn btn--hub project-toolbar__scope-link"
                    onClick={async () => {
                      await logoutAdminGate();
                      window.location.reload();
                    }}
                    {...uiTooltip('관리자 화면에서 로그아웃 (다시 비밀번호 필요)', 'below')}
                  >
                    <LogOut size={14} aria-hidden />
                    로그아웃
                  </button>
                )}
                {isMemberShell && !isViewer && teamAccess?.scopedMember === 'A' && (
                  <a
                    className="btn btn--hub project-toolbar__scope-link"
                    href={buildAdminShortcutHref()}
                    {...uiTooltip('관리자 화면으로 이동 (비밀번호 필요)', 'below')}
                  >
                    <Shield size={14} aria-hidden />
                    관리자
                  </a>
                )}
              </div>
            )}
          </div>
          <div className="content project-content">{children}</div>
        </div>
      </div>

      <NavLabelsModal
        isOpen={navLabelsOpen}
        onClose={() => setNavLabelsOpen(false)}
        labels={navLabels}
        defaults={navDefaults}
        onSave={handleNavLabelSave}
        onReset={() => {
          onNavLabelsReset();
          resetNavOrder();
          sharedNav.markChanged();
          setNavLabelsOpen(false);
        }}
        orderOf={orderOf}
        onMove={handleNavMove}
        onMoveEdge={handleNavMoveEdge}
        shared={sharedNav}
      />

      <MobileHomeGuideModal
        isOpen={mobileGuideOpen}
        onClose={() => setMobileGuideOpen(false)}
        isViewer={isViewer}
      />
    </div>
  );
}
