export type SycmMetricUnit = 'CNY' | 'people' | 'views' | 'orders' | 'items' | 'ratio';

const commaNumber = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;

function removeUnit(display: string, unit: SycmMetricUnit): string | undefined {
  if (unit === 'CNY') return display.replace(/^[¥￥]\s*|\s*元$/g, '');
  if (unit === 'ratio') return /[%％]$/.test(display) ? display.slice(0, -1).trimEnd() : undefined;
  const suffix = { people: /\s*人$/, views: /\s*次$/, orders: /\s*[单笔]$/, items: /\s*件$/ }[unit];
  return display.replace(suffix, '');
}

function canonicalDecimal(value: string, shift = 0): string {
  const [mantissa, exponent = '0'] = value.split('e');
  const [integer, fraction = ''] = mantissa.split('.');
  const digits = (integer + fraction).replace(/^0+/, '');
  if (!digits) return '0';
  const significant = digits.replace(/0+$/, '');
  const power = Number(exponent) + shift - fraction.length + digits.length - significant.length;
  return `${significant}e${power}`;
}

function exactMetricValue(decimal: string, unit: SycmMetricUnit): number | null {
  const number = Number(decimal);
  if (!Number.isFinite(number) || canonicalDecimal(String(number)) !== decimal) return null;
  if (unit === 'ratio') return number <= 1 ? number : null;
  if (unit === 'CNY') return number <= Number.MAX_SAFE_INTEGER / 100 ? number : null;
  return Number.isSafeInteger(number) ? number : null;
}

function validMetricQuantity(decimal: string, unit: SycmMetricUnit): boolean {
  if (unit === 'CNY' || decimal === '0') return true;
  const [digits, exponent] = decimal.split('e');
  if (unit === 'ratio') return decimal === '1e0' || digits.length + Number(exponent) <= 0;
  return Number(exponent) >= 0;
}

export function readSycmMetricQuantity(display: string, unit: SycmMetricUnit) {
  const quantity = removeUnit(display, unit);
  if (!quantity) return null;
  const scale = /\s*([万亿])$/.exec(quantity);
  const mantissa = scale ? quantity.slice(0, scale.index) : quantity;
  if (!commaNumber.test(mantissa)) return null;
  const source = mantissa.replaceAll(',', '');
  const scalePower = scale?.[1] === '亿' ? 8 : scale ? 4 : 0;
  const decimal = canonicalDecimal(source, scalePower + (unit === 'ratio' ? -2 : 0));
  if (!validMetricQuantity(decimal, unit)) return null;
  return { source, decimal, value: scale ? null : exactMetricValue(decimal, unit) };
}

export function parseSycmMetric(display: string, unit: SycmMetricUnit): number | null {
  return readSycmMetricQuantity(display, unit)?.value ?? null;
}

export function safeSycmMetricQuantity(quantity: NonNullable<ReturnType<typeof readSycmMetricQuantity>>, clean: (value: string) => string) {
  return clean(quantity.source) === quantity.source && clean(quantity.decimal) === quantity.decimal;
}

export function readSycmTableMetric(display: string | undefined, unit: SycmMetricUnit,
  clean?: (value: string) => string): number | string | null {
  if (!display) return null;
  const quantity = readSycmMetricQuantity(display, unit);
  if (clean && (!quantity || !safeSycmMetricQuantity(quantity, clean))) return null;
  const value = quantity?.value ?? null;
  if (value !== null || unit === 'ratio') return value;
  const scale = /^(.*?)\s*[万亿]$/.exec(removeUnit(display, unit) ?? '');
  return scale && commaNumber.test(scale[1]) ? display : null;
}
