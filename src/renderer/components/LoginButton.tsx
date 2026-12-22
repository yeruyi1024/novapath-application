import { ArrowPathIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useSelector } from 'react-redux';

import logoutIconUrl from '../assets/icons/logout.svg';
import rechargeIconUrl from '../assets/icons/recharge.svg';
import usageOverviewIconUrl from '../assets/icons/usage-overview.svg';
import { EnterpriseAccountMenu } from '../features/enterpriseAccount/components/EnterpriseAccountMenu';
import { selectEnterpriseAccountContext } from '../features/enterpriseAccount/selectors';
import { authService } from '../services/auth';
import { BrowserLoginStatus } from '../services/browserLoginSession';
import {
  getPortalCreditsDetailUrl,
  getPortalProfileUrl,
  getPortalRechargeUrl,
} from '../services/endpoints';
import { i18nService } from '../services/i18n';
import { LogReporterAction, reportYdAnalyzer } from '../services/logReporter';
import { openAccountPage } from '../services/openAccountPage';
import { RootState } from '../store';
import { AccountConnectionNotice } from './AccountConnectionNotice';
import { AccountConnectionState, getAccountConnectionState } from './accountConnectionState';
import { getAccountMenuDisplayName } from './accountMenuState';
import { formatExactCredits } from './homeCreditsBadgeState';
import UserAvatarIcon from './icons/UserAvatarIcon';
import BrowserLoginStatusCard from './login/BrowserLoginStatusCard';
import { useBrowserLoginSession } from './login/useBrowserLoginSession';
import LogoutConfirmDialog from './LogoutConfirmDialog';

const ACCOUNT_MENU_ANALYTICS_SOURCE = 'home_account_menu';
const reportAccountMenuAction = (
  actionType: string,
  options: { isLoggedIn: boolean; result: 'success' | 'failed'; errorCode?: string },
): void => {
  void reportYdAnalyzer({
    action: LogReporterAction.AccountMenuAction,
    source: ACCOUNT_MENU_ANALYTICS_SOURCE,
    actionType,
    ...options,
  });
};

const writeAccountMenuRendererLog = (
  level: 'debug' | 'warn',
  message: string,
): void => {
  try {
    window.electron?.log?.fromRenderer?.(level, 'LoginButton', message);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.debug(`[LoginButton] renderer log unavailable: ${errorMessage}`);
  }
};

interface AccountMenuActionProps {
  icon: React.ReactNode;
  label: string;
  onClick: () => void | Promise<void>;
  trailing?: React.ReactNode;
  expanded?: boolean;
}

const AccountMenuAction: React.FC<AccountMenuActionProps> = ({
  icon,
  label,
  onClick,
  trailing,
  expanded,
}) => (
  <button
    type="button"
    aria-expanded={expanded}
    onClick={() => void onClick()}
    className="mx-2 flex w-[calc(100%-1rem)] cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-left text-[13px] transition-colors hover:bg-surface-raised text-foreground"
  >
    {icon}
    <span className="min-w-0 flex-1 truncate">{label}</span>
    {trailing}
  </button>
);

const AccountMenuSeparator: React.FC = () => (
  <div role="separator" className="mx-4 h-px bg-border" />
);

const PortalMenuIcon: React.FC<{ src: string; darkInvert?: boolean }> = ({
  src,
  darkInvert = false,
}) => (
  <img
    src={src}
    alt=""
    className={`h-4 w-4 shrink-0 ${darkInvert ? 'dark:invert' : ''}`}
    aria-hidden="true"
  />
);

const PointsStackIcon: React.FC = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="3 3 18 18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.4"
    className="h-4 w-4 shrink-0 text-[#111111] dark:text-white"
    aria-hidden="true"
  >
    <ellipse cx="12" cy="7.75" rx="5.75" ry="2.5" />
    <path d="M6.25 7.75V12.25C6.25 13.63 8.82 14.75 12 14.75C15.18 14.75 17.75 13.63 17.75 12.25V7.75" />
    <path d="M6.25 12.25V16.25C6.25 17.63 8.82 18.75 12 18.75C15.18 18.75 17.75 17.63 17.75 16.25V12.25" />
  </svg>
);

const UserMenu: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [expanded, setExpanded] = useState(false);
  const snapshot = useSelector((state: RootState) => state.auth.creditQuotaSnapshot);
  const user = useSelector((state: RootState) => state.auth.user);
  const profileSummary = useSelector((state: RootState) => state.auth.profileSummary);
  const accessState = useSelector((state: RootState) => state.auth.accessState);
  const connectionState = useSelector((state: RootState) => getAccountConnectionState(state.auth));
  // The menu fetches on mount, so start in the loading state to avoid a
  // one-frame "--" flash before the mount effect runs.
  const [summaryLoading, setSummaryLoading] = useState(!connectionState);

  const refreshProfileSummary = useCallback(async () => {
    setSummaryLoading(true);
    try {
      await authService.recoverAccount();
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!connectionState) void refreshProfileSummary();
  }, [connectionState, refreshProfileSummary]);

  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await authService.logout();
      onClose();
    } finally {
      setLoggingOut(false);
      setLogoutConfirmOpen(false);
    }
  };

  const balance = profileSummary?.totalCreditsRemaining ?? snapshot?.creditsRemaining;
  const hasBalance = typeof balance === 'number' && Number.isFinite(balance);
  const accountName = getAccountMenuDisplayName({
    fallback: i18nService.t('myAccount'),
    profileNickname: profileSummary?.nickname,
    userNickname: user?.nickname,
    userPhone: user?.phone,
  });
  return (
    <div className="absolute bottom-full left-[-0.5rem] z-50 mb-1 max-h-[calc(100vh-4rem)] w-[14.5rem] overflow-x-hidden overflow-y-auto rounded-xl border border-border bg-surface shadow-popover popover-enter">
      {/* Account info */}
      <div className="border-b border-border px-4 py-3">
        <div className="truncate text-sm font-medium text-foreground">
          {accountName}
        </div>
        {connectionState && (
          <AccountConnectionNotice state={connectionState} className="mt-2 w-full text-xs" />
        )}
      </div>

      {/* Account destinations */}
      <div className="py-1">
        <AccountMenuAction
          icon={<PointsStackIcon />}
          label={i18nService.t('walletBalance')}
          expanded={expanded}
          trailing={(
            <span className="flex items-center gap-1 text-xs font-medium tabular-nums">
              {hasBalance ? formatExactCredits(balance) : '--'}
              <ChevronRightIcon className={`h-3.5 w-3.5 ${expanded ? 'rotate-90' : ''}`} />
            </span>
          )}
          onClick={() => setExpanded(value => !value)}
        />
        {expanded && (
          <div className="ml-6">
            <AccountMenuAction
              icon={<ArrowPathIcon className={`h-4 w-4 ${summaryLoading ? 'animate-spin' : ''}`} />}
              label={i18nService.t(hasBalance || summaryLoading ? 'walletRefresh' : 'walletUnavailableRetry')}
              onClick={() => { if (!summaryLoading) void refreshProfileSummary(); }}
            />
            <AccountMenuAction
              icon={<ChevronRightIcon className="h-4 w-4" />}
              label={i18nService.t('homeCreditsViewDetails')}
              onClick={() => openAccountPage(getPortalCreditsDetailUrl(), onClose)}
            />
          </div>
        )}
        <AccountMenuAction
          icon={<PortalMenuIcon src={usageOverviewIconUrl} darkInvert />}
          label={i18nService.t('authUsageOverview')}
          onClick={() => openAccountPage(getPortalProfileUrl(), onClose)}
        />
        <AccountMenuAction
          icon={<PortalMenuIcon src={rechargeIconUrl} darkInvert />}
          label={i18nService.t('authGoRecharge')}
          onClick={() => openAccountPage(getPortalRechargeUrl(), onClose)}
        />
      </div>

      <AccountMenuSeparator />

      {/* Session actions */}
      <div className="py-1">
        <AccountMenuAction
          icon={<PortalMenuIcon src={logoutIconUrl} darkInvert />}
          label={i18nService.t('authLogout')}
          onClick={() => setLogoutConfirmOpen(true)}
        />
      </div>
      {logoutConfirmOpen && (
        <LogoutConfirmDialog
          isLoggingOut={loggingOut}
          loginRequired={Boolean(accessState?.loginRequired)}
          onCancel={() => setLogoutConfirmOpen(false)}
          onConfirm={() => void handleLogout()}
        />
      )}
    </div>
  );
};

interface LoginButtonProps {
  onActivate?: () => void;
  dismissMenu?: boolean;
  contentLeftOffset?: number;
  loggedOutVariant?: 'default' | 'sidebarPromo';
}

const LoginButton: React.FC<LoginButtonProps> = ({
  onActivate,
  dismissMenu = false,
  loggedOutVariant = 'default',
}) => {
  const {
    accountGeneration,
    isLoggedIn,
    isLoading,
    sessionStatus,
    ownerAccountKey,
    user,
  } = useSelector((state: RootState) => state.auth);
  const connectionState = getAccountConnectionState({ isLoading, isLoggedIn, sessionStatus });
  const enterpriseAccountContext = useSelector(selectEnterpriseAccountContext);
  const [showMenu, setShowMenu] = useState(false);
  const [loginStarting, setLoginStarting] = useState(false);
  const loginStartingRef = useRef(false);
  const loginSession = useBrowserLoginSession();
  const containerRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);

  useLayoutEffect(() => {
    if (dismissMenu) setShowMenu(false);
  }, [dismissMenu]);

  useEffect(() => {
    setShowMenu(false);
  }, [ownerAccountKey, accountGeneration, isLoggedIn]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target;
      const isEnterpriseAccountFlyout = target instanceof Element
        && target.closest('[data-enterprise-account-flyout="true"]') !== null;
      const isAccountMenuFlyout = target instanceof Element
        && target.closest('[data-account-menu-flyout="true"]') !== null;
      // Dialogs opened from the menu (e.g. the logout confirmation) are portaled
      // to <body>; clicks inside them must not dismiss the menu that owns them.
      const isInsideModal = target instanceof Element
        && target.closest('[data-app-modal]') !== null;
      if (
        containerRef.current
        && !containerRef.current.contains(target as Node)
        && !isEnterpriseAccountFlyout
        && !isAccountMenuFlyout
        && !isInsideModal
      ) {
        setShowMenu(false);
      }
    };
    if (showMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showMenu]);

  const handleClick = async () => {
    if (isLoading) return;
    onActivate?.();
    if (connectionState || isLoggedIn) {
      setShowMenu(current => !current);
      return;
    }
    setShowMenu(false);
    await handleLogin();
  };

  const handleLogin = async () => {
    // The browser handoff can take a few seconds; repeat clicks would only
    // open extra login tabs.
    // The ref also catches clicks that land before the disabled state renders.
    if (loginStartingRef.current) return;
    loginStartingRef.current = true;
    const loginVariant = useSidebarPromoLogin ? 'sidebar_promo' : 'default';
    writeAccountMenuRendererLog('debug', `login requested variant=${loginVariant}`);
    setLoginStarting(true);
    try {
      const result = await authService.login();
      if (!result.success) {
        writeAccountMenuRendererLog(
          'warn',
          `login browser handoff failed variant=${loginVariant} reason=${result.reason ?? 'unknown'}`,
        );
      }
      reportAccountMenuAction('login', {
        isLoggedIn: false,
        result: result.success ? 'success' : 'failed',
        errorCode: result.success ? undefined : (result.reason ?? 'unknown'),
      });
    } catch (error) {
      writeAccountMenuRendererLog('warn', `login request failed variant=${loginVariant}`);
      reportAccountMenuAction('login', {
        isLoggedIn: false,
        result: 'failed',
      });
      throw error;
    } finally {
      loginStartingRef.current = false;
      if (mountedRef.current) setLoginStarting(false);
    }
  };

  const useSidebarPromoLogin = !isLoggedIn && !connectionState && loggedOutVariant === 'sidebarPromo';
  // The session also reflects logins started from other entry points.
  const loginSessionActive = !isLoggedIn && !connectionState && loginSession !== null;
  const loginOpening = loginStarting || (loginSessionActive && (
    loginSession.status === BrowserLoginStatus.Opening || loginSession.status === BrowserLoginStatus.Verifying
  ));
  const loginInProgress = loginOpening || (loginSessionActive && loginSession.status === BrowserLoginStatus.Waiting);
  const loginStatusCardVisible = loginSessionActive
    && (loginSession.status !== BrowserLoginStatus.Opening || loginSession.url !== null);
  const loginButtonTitle = (() => {
    if (connectionState) return i18nService.t(isLoading ? 'authRestoringSession' : 'authConnectionUnavailable');
    if (loginOpening) return i18nService.t('loginStarting');
    if (loginInProgress) return i18nService.t('browserLoginWaitingTitle');
    return undefined;
  })();

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={handleClick}
        // Only the handoff itself blocks clicks; while waiting, a click reopens the page.
        disabled={isLoading || loginOpening}
        aria-busy={isLoading || loginInProgress}
        title={loginButtonTitle}
        className={
          useSidebarPromoLogin
            ? `peer sidebar-login-rainbow inline-flex h-7 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] font-medium leading-none transition-[filter,transform] ${loginInProgress ? 'min-w-[5.75rem]' : 'w-[5.75rem]'}`
            : 'inline-flex h-8 min-w-0 items-center justify-start gap-2 rounded-[10px] px-2 text-[length:var(--lobster-text-sidebarCompact)] font-medium text-foreground/90 transition-colors hover:bg-[var(--lobster-sidebar-item-hover)] hover:text-foreground cursor-pointer'
        }
      >
        {isLoggedIn || connectionState ? (
          <>
            {user?.avatarUrl ? (
              <img src={user.avatarUrl} alt="" className="h-5 w-5 shrink-0 rounded-full" />
            ) : (
              <UserAvatarIcon className="h-5 w-5 shrink-0" />
            )}
            <span className="truncate max-w-[120px]">{i18nService.t('myAccount')}</span>
            {connectionState === AccountConnectionState.Restoring && (
              <ArrowPathIcon className="h-3.5 w-3.5 shrink-0 animate-spin text-secondary" />
            )}
          </>
        ) : (
          useSidebarPromoLogin ? (
            loginInProgress ? (
              <>
                <ArrowPathIcon className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                {i18nService.t('browserLoginWaitingLabel')}
              </>
            ) : (
              i18nService.t('sidebarLoginNow')
            )
          ) : (
            <>
              {loginInProgress ? (
                <ArrowPathIcon className="h-4 w-4 shrink-0 animate-spin text-secondary" aria-hidden="true" />
              ) : (
                <UserAvatarIcon className="h-4 w-4 shrink-0" />
              )}
              {i18nService.t(loginInProgress ? 'browserLoginWaitingLabel' : 'login')}
            </>
          )
        )}
      </button>
      {loginStatusCardVisible && (
        <BrowserLoginStatusCard
          session={loginSession}
          onRetry={() => void handleLogin()}
          onDismiss={() => { void authService.cancelLogin(); }}
        />
      )}
      {showMenu && !isLoggedIn && connectionState && (
        <div className="absolute bottom-full left-0 z-50 mb-1 w-64 rounded-xl border border-border bg-surface p-3 shadow-popover">
          <AccountConnectionNotice state={connectionState} className="w-full text-xs" />
        </div>
      )}
      {showMenu && isLoggedIn && (
        enterpriseAccountContext
          ? (
            <EnterpriseAccountMenu
              context={enterpriseAccountContext}
              onClose={() => setShowMenu(false)}
            />
          )
          : (
            <UserMenu onClose={() => setShowMenu(false)} />
          )
      )}
    </div>
  );
};

export default LoginButton;
