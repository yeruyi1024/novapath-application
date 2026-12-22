import { expect, test } from 'vitest';

import { formatWalletAmount } from './walletDisplay';

test('uses the configured wallet currency and precision without converting amounts', () => {
  expect(formatWalletAmount(99.98, { currency: 'CNY' }, '')).toBe('¥99.98');
  expect(formatWalletAmount(0.0012, { currency: 'USD', precision: 4 }, '')).toBe('$0.0012');
  expect(formatWalletAmount(0, { precision: 3 }, '')).toBe('0.000');
  expect(formatWalletAmount(0.001, { currency: 'USD' }, '')).toBe('<$0.01');
});

test('does not guess the unit when wallet settings are absent or invalid', () => {
  expect(formatWalletAmount(99.98, null, '99.98')).toBe('99.98');
  expect(formatWalletAmount(12, { currency: '??', precision: -1 }, '12')).toBe('12');
  expect(formatWalletAmount(Number.NaN, { currency: 'USD' }, '')).toBe('--');
});
