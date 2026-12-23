import { evaluateAuthAccessState } from '@shared/auth/accessState';
import {
  AuthAccessPolicy,
  type AuthAccessState,
  type AuthSessionChangedEvent,
  AuthSessionChangeReason,
  AuthSessionStatus,
} from '@shared/auth/constants';

import { channel } from './native';

export function createAccessController(readConsent: () => Promise<boolean | null>) {
  const changes = channel<AuthAccessState>();
  const sessions = channel<AuthSessionChangedEvent>();
  let authenticated = false;
  let reason: AuthSessionChangeReason | null = null;
  let privacyAgreed = false;

  const current = () => evaluateAuthAccessState({
    policy: AuthAccessPolicy.LoginRequired,
    enterpriseLoginHidden: false,
    hasCredentials: authenticated,
    lastSessionChangeReason: reason,
    privacyAgreed,
  });

  function update(signedIn: boolean, change: AuthSessionChangeReason | null) {
    authenticated = signedIn;
    reason = change;
    changes.emit(current());
  }

  return {
    async read() {
      privacyAgreed = await readConsent() === true;
      return current();
    },
    onChange: changes.subscribe,
    onSessionChanged: sessions.subscribe,
    setAuthenticated(signedIn: boolean) {
      update(signedIn, signedIn ? null : reason);
    },
    logout() {
      update(false, AuthSessionChangeReason.UserLogout);
    },
    expire() {
      update(false, AuthSessionChangeReason.RefreshRejected);
      sessions.emit({ status: AuthSessionStatus.Expired, reason: AuthSessionChangeReason.RefreshRejected });
    },
  };
}
