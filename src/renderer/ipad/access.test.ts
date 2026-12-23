import { AuthAccessPolicy, AuthGateReason, AuthSessionStatus } from '@shared/auth/constants';
import { describe, expect, test, vi } from 'vitest';

import { RendererAuthGateMode, resolveRendererAuthGateState } from '../services/authGate';
import { createAccessController } from './access';

describe('iPad access to the desktop workspace', () => {
  test.each([null, false, true])('never treats saved consent (%s) as a login', async privacyAgreed => {
    const access = createAccessController(async () => privacyAgreed);
    const accessState = await access.read();
    expect(accessState).toMatchObject({ policy: AuthAccessPolicy.LoginRequired, loginRequired: true, blocked: true });
    expect(resolveRendererAuthGateState({
      accessState, privacyAgreed, authIsLoading: false, authIsLoggedIn: false, authHasUser: false,
      authSessionStatus: AuthSessionStatus.Unauthenticated, enterpriseLoginHidden: false,
      isNewUserOnboardingDismissed: true, isUpdateInteractionBlocked: false,
    }).mode).toBe(RendererAuthGateMode.ForcedLogin);
  });

  test('publishes access changes after restore, logout and expiration', async () => {
    const access = createAccessController(async () => false);
    const changed = vi.fn();
    const expired = vi.fn();
    const unsubscribe = access.onChange(changed);
    access.onSessionChanged(expired);
    access.setAuthenticated(true);
    expect((await access.read()).blocked).toBe(false);
    access.logout();
    expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ blocked: true, reason: AuthGateReason.LoggedOut }));
    access.setAuthenticated(true);
    access.expire();
    expect(expired).toHaveBeenCalledWith(expect.objectContaining({ status: AuthSessionStatus.Expired }));
    expect((await access.read()).reason).toBe(AuthGateReason.SessionExpired);
    unsubscribe();
    access.setAuthenticated(true);
    expect(changed).toHaveBeenCalledTimes(4);
  });
});
