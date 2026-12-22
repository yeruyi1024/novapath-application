import { describe, expect, test } from 'vitest';

import { SERVER_CONFIG } from '../../shared/config/server';
import {
  appendCallbackReturnTo,
  appendLoginParams,
  startAuthLocalCallback,
  stopAuthLocalCallback,
} from './authLocalCallbackServer';

describe('appendLoginParams', () => {
  test('appends params inside hash route query for portal URLs', () => {
    const result = appendLoginParams(
      'https://ai.shilijia.xyz/portal#/login',
      {
        source: 'electron',
        redirect_uri: 'http://127.0.0.1:43210/auth/callback',
        state: 'test-state',
      },
    );

    expect(result).toBe(
      'https://ai.shilijia.xyz/portal#/login?source=electron&redirect_uri=http%3A%2F%2F127.0.0.1%3A43210%2Fauth%2Fcallback&state=test-state',
    );
  });

  test('preserves existing hash route params', () => {
    const result = appendLoginParams(
      'https://ai.shilijia.xyz/portal#/login?invitationCode=ABC123',
      { source: 'electron' },
    );

    expect(result).toBe(
      'https://ai.shilijia.xyz/portal#/login?invitationCode=ABC123&source=electron',
    );
  });

  test('appends params to normal URL query when there is no hash route', () => {
    const result = appendLoginParams('https://example.com/login?foo=bar', {
      source: 'electron',
    });

    expect(result).toBe('https://example.com/login?foo=bar&source=electron');
  });
});

describe('appendCallbackReturnTo', () => {
  test('adds portal return URL to the local callback redirect URI', () => {
    const result = appendCallbackReturnTo(
      'http://127.0.0.1:43210/auth/callback',
      'https://ai.shilijia.xyz/portal#/login?source=electron&electronLogin=success',
    );

    expect(result).toBe(
      'http://127.0.0.1:43210/auth/callback?return_to=https%3A%2F%2Fai.shilijia.xyz%2Fportal%23%2Flogin%3Fsource%3Delectron%26electronLogin%3Dsuccess',
    );
  });
});

describe('startAuthLocalCallback', () => {
  test('cancel closes a server that is still starting and a retry receives a fresh link', async () => {
    const codes: string[] = [];
    const starting = startAuthLocalCallback({ onCode: code => codes.push(code) });
    const cancelling = stopAuthLocalCallback();
    const original = await starting;
    await cancelling;
    await expect(fetch(`${original.redirectUri}?code=late&state=${original.state}`)).rejects.toThrow();
    const retry = await startAuthLocalCallback({ onCode: code => codes.push(code) });
    try {
      expect(retry.state).not.toBe(original.state);
      const response = await fetch(`${retry.redirectUri}?code=new&state=${retry.state}`);
      expect(response.status).toBe(200);
      expect(codes).toEqual(['new']);
    } finally {
      await retry.close();
    }
  });

  test('starts on 127.0.0.1 with a dynamic callback port', async () => {
    const callback = await startAuthLocalCallback({ onCode: () => {} });

    try {
      expect(callback.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/);
      expect(callback.state).toHaveLength(32);
    } finally {
      await callback.close();
    }
  });

  test('reuses the active callback so a repeated login does not invalidate the first page', async () => {
    const codes: string[] = [];
    const firstCallback = await startAuthLocalCallback({
      onCode: code => codes.push(code),
    });
    const secondCallback = await startAuthLocalCallback({ onCode: () => {} });

    expect(secondCallback.redirectUri).toBe(firstCallback.redirectUri);
    expect(secondCallback.state).toBe(firstCallback.state);

    const response = await fetch(
      `${firstCallback.redirectUri}?code=first-page-code&state=${firstCallback.state}`,
    );

    expect(response.status).toBe(200);
    expect(codes).toEqual(['first-page-code']);
  });

  test('coalesces callback servers that start concurrently', async () => {
    const codes: string[] = [];
    const [firstCallback, secondCallback] = await Promise.all([
      startAuthLocalCallback({ onCode: code => codes.push(code) }),
      startAuthLocalCallback({ onCode: () => {} }),
    ]);

    try {
      expect(secondCallback.redirectUri).toBe(firstCallback.redirectUri);
      expect(secondCallback.state).toBe(firstCallback.state);
    } finally {
      await firstCallback.close();
    }
  });

  test('delivers code when callback path and state are valid', async () => {
    const codes: string[] = [];
    const callback = await startAuthLocalCallback({
      onCode: code => codes.push(code),
    });

    const response = await fetch(`${callback.redirectUri}?code=abc123&state=${callback.state}`);
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).toContain('登录成功');
    expect(codes).toEqual(['abc123']);
  });

  test.each(Object.values(SERVER_CONFIG))('returns to the configured login origin $loginUrl', async ({ loginUrl }) => {
    const callback = await startAuthLocalCallback({ onCode: () => {} });
    const returnTo = encodeURIComponent(appendLoginParams(loginUrl, { source: 'electron', electronLogin: 'success' }));

    const response = await fetch(
      `${callback.redirectUri}?return_to=${returnTo}&code=abc123&state=${callback.state}`,
    );
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).toContain('window.location.replace');
    expect(body).toContain('electronLogin=success');
  });

  test('allows loopback return_to URLs for local portal development', async () => {
    const callback = await startAuthLocalCallback({ onCode: () => {} });
    const returnTo = encodeURIComponent(
      'http://127.0.0.1:5180/login?source=electron&electronLogin=success',
    );

    const response = await fetch(
      `${callback.redirectUri}?return_to=${returnTo}&code=abc123&state=${callback.state}`,
    );
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).toContain('window.location.replace');
    expect(body).toContain('127.0.0.1:5180');
  });

  test.each(['https://example.invalid', 'https://unrelated.youdao.com'])('does not redirect to %s', async origin => {
    const callback = await startAuthLocalCallback({ onCode: () => {} });
    const returnTo = encodeURIComponent(
      `${origin}/login?source=electron&electronLogin=success`,
    );

    const response = await fetch(
      `${callback.redirectUri}?return_to=${returnTo}&code=abc123&state=${callback.state}`,
    );
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).not.toContain('window.location.replace');
    expect(body).not.toContain(origin);
  });

  test('rejects callback when state does not match', async () => {
    const codes: string[] = [];
    const callback = await startAuthLocalCallback({
      onCode: code => codes.push(code),
    });

    const response = await fetch(`${callback.redirectUri}?code=abc123&state=wrong-state`);
    const body = await response.text();

    expect(response.status).toBe(400);
    expect(body).toContain('登录失败');
    expect(codes).toEqual([]);
  });

  test('returns 404 for non-callback paths', async () => {
    const callback = await startAuthLocalCallback({ onCode: () => {} });

    try {
      const response = await fetch(callback.redirectUri.replace('/auth/callback', '/other'));

      expect(response.status).toBe(404);
    } finally {
      await callback.close();
    }
  });
});
