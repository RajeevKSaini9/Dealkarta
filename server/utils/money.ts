/**
 * Exact fixed-point decimal math using BigInt (scale = 4 decimals internally).
 * Avoids IEEE-754 floating-point drift for all currency, rates, taxes, and splits.
 */
const SCALE = 4;
const FACTOR = 10_000n;

export function parseDecimal(value: string | number | null | undefined): bigint {
  if (value === null || value === undefined || value === '') return 0n;
  const raw = String(value).trim();
  const match = raw.match(/^(-)?(\d+)(?:\.(\d+))?$/);
  if (!match) {
    throw new Error(`Invalid decimal value: "${raw}"`);
  }
  const sign = match[1] === '-' ? -1n : 1n;
  const whole = BigInt(match[2]);
  const fracRaw = (match[3] || '').padEnd(SCALE + 1, '0');
  const fracScaled = BigInt(fracRaw.slice(0, SCALE));
  const roundDigit = Number(fracRaw[SCALE] || '0');
  const adjusted = roundDigit >= 5 ? fracScaled + 1n : fracScaled;
  return sign * (whole * FACTOR + adjusted);
}

export function formatDecimal(scaled: bigint, decimals = 2): string {
  const isNeg = scaled < 0n;
  const abs = isNeg ? -scaled : scaled;
  const shift = BigInt(10 ** (SCALE - decimals));
  const half = shift / 2n;
  const rounded = decimals < SCALE ? (abs + half) / shift : abs;
  const str = rounded.toString().padStart(decimals + 1, '0');
  const intPart = str.slice(0, str.length - decimals);
  const fracPart = str.slice(str.length - decimals);
  const formatted = decimals > 0 ? `${intPart}.${fracPart}` : intPart;
  return isNeg && rounded > 0n ? `-${formatted}` : formatted;
}

export function addDec(a: string | number, b: string | number): string {
  return formatDecimal(parseDecimal(a) + parseDecimal(b));
}

export function subDec(a: string | number, b: string | number): string {
  return formatDecimal(parseDecimal(a) - parseDecimal(b));
}

export function mulDec(a: string | number, b: string | number): string {
  const prod = parseDecimal(a) * parseDecimal(b);
  const rounded = prod >= 0n ? (prod + FACTOR / 2n) / FACTOR : (prod - FACTOR / 2n) / FACTOR;
  return formatDecimal(rounded);
}

export function pctOf(base: string | number, pct: string | number): string {
  const b = parseDecimal(base);
  const p = parseDecimal(pct);
  // (base * pct) / 100
  const denom = FACTOR * 100n;
  const prod = b * p;
  const rounded = prod >= 0n ? (prod + denom / 2n) / denom : (prod - denom / 2n) / denom;
  return formatDecimal(rounded);
}

export interface CommissionCalcInput {
  rate_type: 'PERCENTAGE' | 'FIXED' | 'PER_SQYD' | 'PER_UNIT';
  rate_value: string;
  calculation_basis: 'BOOKING_VALUE' | 'AMOUNT_COLLECTED' | 'REGISTERED_VALUE' | 'AREA' | 'UNIT';
  partner_share_pct: string;
  platform_fee_pct: string;
  eligible_base: string;
  area_sqyd?: string;
  units?: string;
  tds_pct?: string;
}

export interface CommissionCalcOutput {
  eligible_base: string;
  gross_commission: string;
  partner_amount: string;
  platform_amount: string;
  tds_withheld: string;
  net_partner_payable: string;
  rounding_rule: string;
}

export function calculateCommissionSnapshot(input: CommissionCalcInput): CommissionCalcOutput {
  let grossScaled = 0n;
  let eligibleBaseStr = formatDecimal(parseDecimal(input.eligible_base));

  if (input.rate_type === 'PERCENTAGE') {
    grossScaled = parseDecimal(pctOf(input.eligible_base, input.rate_value));
  } else if (input.rate_type === 'FIXED') {
    grossScaled = parseDecimal(input.rate_value);
  } else if (input.rate_type === 'PER_SQYD') {
    const area = input.area_sqyd || '1';
    eligibleBaseStr = formatDecimal(parseDecimal(area));
    grossScaled = parseDecimal(mulDec(area, input.rate_value));
  } else if (input.rate_type === 'PER_UNIT') {
    const units = input.units || '1';
    eligibleBaseStr = formatDecimal(parseDecimal(units));
    grossScaled = parseDecimal(mulDec(units, input.rate_value));
  }

  const grossStr = formatDecimal(grossScaled);
  const partnerAmountStr = pctOf(grossStr, input.partner_share_pct);
  const platformAmountStr = subDec(grossStr, partnerAmountStr);
  const tdsPct = input.tds_pct ?? '5.00';
  const tdsWithheldStr = pctOf(partnerAmountStr, tdsPct);
  const netPartnerStr = subDec(partnerAmountStr, tdsWithheldStr);

  return {
    eligible_base: eligibleBaseStr,
    gross_commission: grossStr,
    partner_amount: partnerAmountStr,
    platform_amount: platformAmountStr,
    tds_withheld: tdsWithheldStr,
    net_partner_payable: netPartnerStr,
    rounding_rule: 'HALF_UP_2DP_BIGINT',
  };
}

export function compareDec(a: string | number, b: string | number): number {
  const x = parseDecimal(a);
  const y = parseDecimal(b);
  if (x < y) return -1;
  if (x > y) return 1;
  return 0;
}

export function sumDec(values: Array<string | number>): string {
  let acc = 0n;
  for (const v of values) {
    acc += parseDecimal(v);
  }
  return formatDecimal(acc);
}
