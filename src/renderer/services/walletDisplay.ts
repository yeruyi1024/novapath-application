// 账号摘要中的金额均为主币单位，展示时不换算，也不根据界面语言推断币种。
export interface WalletDisplay {
  currency?: string;
  precision?: number;
  todayCost?: number;
  monthCost?: number;
}

export function formatWalletAmount(value: number, wallet: WalletDisplay | null | undefined, fallback: string): string {
  if (!Number.isFinite(value)) return '--';
  const currency = typeof wallet?.currency === 'string' ? wallet.currency.trim().toUpperCase() : '';
  const precision = wallet?.precision;
  const digits = typeof precision === 'number' && Number.isInteger(precision) && precision >= 0 && precision <= 12
    ? precision : undefined;
  const hasCurrency = /^[A-Z]{3}$/.test(currency);
  if (!hasCurrency && digits === undefined) return fallback;
  const formatter = new Intl.NumberFormat('en-US', {
    ...(hasCurrency ? { style: 'currency', currency, currencyDisplay: 'narrowSymbol' } : {}),
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  const minimum = 10 ** -(formatter.resolvedOptions().maximumFractionDigits ?? 2);
  if (value > 0 && value < minimum) return `<${formatter.format(minimum)}`;
  return formatter.format(value);
}
