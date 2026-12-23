import { AuthAccessPolicy, type AuthAccessState, AuthGateReason, AuthSessionChangeReason } from './constants';

export interface EvaluateAuthAccessStateInput {
  policy: AuthAccessPolicy;
  enterpriseLoginHidden: boolean;
  hasCredentials: boolean;
  lastSessionChangeReason: AuthSessionChangeReason | null;
  privacyAgreed: boolean;
}

/**
 * Evaluate the live access state combining the durable installation policy,
 * enterprise deployment override (`ui.login === 'hide'`), and current auth
 * credentials.
 */
export function evaluateAuthAccessState(
  input: EvaluateAuthAccessStateInput,
): AuthAccessState {
  const loginRequired = (
    input.policy === AuthAccessPolicy.LoginRequired
    && !input.enterpriseLoginHidden
  );
  const blocked = loginRequired && !input.hasCredentials;
  if (!blocked) {
    return {
      policy: input.policy,
      loginRequired,
      blocked: false,
      reason: null,
    };
  }

  let reason: AuthGateReason;
  if (
    input.lastSessionChangeReason === AuthSessionChangeReason.RefreshRejected
    || input.lastSessionChangeReason === AuthSessionChangeReason.EnterpriseMembershipRevoked
  ) {
    reason = AuthGateReason.SessionExpired;
  } else if (
    input.lastSessionChangeReason === AuthSessionChangeReason.UserLogout
    || input.privacyAgreed
  ) {
    reason = AuthGateReason.LoggedOut;
  } else {
    reason = AuthGateReason.FirstRun;
  }

  return {
    policy: input.policy,
    loginRequired,
    blocked: true,
    reason,
  };
}
