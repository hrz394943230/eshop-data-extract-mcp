import type { PageIdentity } from './page-session.js';

export const reportCredentialFieldPattern = /^(?:_tb_token_|tbToken|_m_h5_tk(?:_enc)?|sgcookie|cookie2|__tk|__udToken|__dtk|_csrf|csrfid|csrftoken|x-csrf-token|xsrf-?token|x-xsrf-token|cookies?|cookiestring|set-cookie|authorization|auth_?token|access_?token|refresh_?token|verify_?auth_?token|pass[_-]?id)$/i;
const credentialCookieName = /auth|token|csrf|session|credential/i;
const numericValue = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
const numericPrefix = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i;
const plainInteger = /^-?(?:0|[1-9]\d*)$/;
const redacted = '[redacted]';

export type ClippedReportText = { visible: string; full: string };

export function decodeReportValue(value: string): string {
  try { return decodeURIComponent(value); } catch {
    const decoder = new TextDecoder();
    return value.replace(/(?:%[0-9a-f]{2})+/gi, segment => decoder.decode(
      Uint8Array.from(segment.match(/%[0-9a-f]{2}/gi) ?? [], part => Number.parseInt(part.slice(1), 16))));
  }
}

export function decodeReportTextEscapes(value: string): string {
  return decodeReportValue(value).replace(/(\\(?:u[0-9a-fA-F]{4}|["\\/bfnrt]))|&#(x[0-9a-fA-F]+|[0-9]+);|&(quot|apos|amp);/g,
    (escape, json, html, entity) => {
      if (json) return JSON.parse('"' + json + '"') as string;
      if (entity) return {quot:'"',apos:"'",amp:'&'}[entity as 'quot' | 'apos' | 'amp'];
      const code = html[0] === 'x' ? parseInt(html.slice(1),16) : Number(html);
      return code <= 0x10ffff ? String.fromCodePoint(code) : escape;
    });
}

function encode(value: string): string {
  try { return encodeURIComponent(value); } catch { return value; }
}

function numericTextKey(value: string): string | null {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d{1,6}))?$/i.exec(value.trim());
  if (!match || !(match[2] || match[3])) return null;
  const fraction = match[3] ?? '';
  const digits = (match[2] + fraction).replace(/^0+/, '');
  const significant = digits.replace(/0+$/, '');
  if (!significant) return '0';
  const exponent = Number(match[4] ?? 0) + digits.length - significant.length - fraction.length;
  return `${match[1] === '-' ? '-' : ''}${significant}e${exponent}`;
}

/** Ignore exact, already-verified identity aliases for identity checks only. */
export function reportIdentityCookies<T extends { name: string; value: string }>(
  cookies: readonly T[], identity: PageIdentity, aliasNames: readonly string[] = [],
): T[] {
  const identities = [identity.accountId, identity.masterAccountId, identity.storeId];
  return cookies.filter(({ name, value }) => {
    if (!aliasNames.includes(name)) return true;
    try { return !identities.includes(decodeURIComponent(value)); }
    catch { return true; }
  });
}

export function isReportCredentialField(key: string): boolean {
  return reportCredentialFieldPattern.test(key);
}

export function sanitizeReportPagination(pagination: { page: number | null; has_next: boolean | null } | null,
  safeText: (value: string) => string) {
  if (pagination?.page == null || safeText(String(pagination.page)) === String(pagination.page)) return pagination;
  return pagination.has_next == null ? null : { page: null, has_next: pagination.has_next };
}

export function createReportSanitizer(
  cookies: readonly { name: string; value: string }[], extraSecrets: readonly string[] = [],
  extraCredentialFields: readonly string[] = [],
) {
  const names = new Set(cookies.map(({ name }) => name.toLowerCase()));
  const extraFields = new Set(extraCredentialFields.map(name => name.toLowerCase()));
  const isCredential = (key: string) => isReportCredentialField(key) || names.has(key.toLowerCase()) || extraFields.has(key.toLowerCase());
  // Short preferences and numeric cookies can equal legitimate report cells or row indexes.
  const cookieSecrets = cookies.filter(({ name, value }) => {
    const decoded = decodeReportValue(value);
    return isReportCredentialField(name) || extraFields.has(name.toLowerCase()) || credentialCookieName.test(name) ||
      (decoded.length >= 6 && !numericValue.test(decoded));
  }).map(({ value }) => value);
  const values = new Set([...extraSecrets, ...cookieSecrets]
    .filter(Boolean).flatMap(value => [value, decodeReportValue(value), encode(value), encode(decodeReportValue(value))]));
  const numericSecrets = new Set([...values].filter(value => plainInteger.test(value) || String(Number(value)) === value)
    .map(numericTextKey).filter(key => key !== null));
  const substrings = [...values].sort((left, right) => right.length - left.length);
  // Match both spellings of URL escapes without relaxing case matching elsewhere in a credential.
  const secretPattern = substrings.length ? new RegExp(substrings.map(value =>
    value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/%[0-9a-f]{2}/gi, escape => escape.replace(/[a-f]/gi, digit => '[' + digit.toLowerCase() + digit.toUpperCase() + ']')))
    .join('|'), 'g') : undefined;

  function hasEncodedSecret(value: string): boolean {
    if (!secretPattern || !value.includes('%')) return false;
    const decoded = decodeReportValue(value);
    return decoded !== value && decoded.search(secretPattern) !== -1;
  }

  function text(value: string): string {
    if (values.has(value)) return redacted;
    // Match equivalent decimal spellings without rounding identifiers to a JavaScript number.
    const token = numericSecrets.size ? numericPrefix.exec(value.trimStart())?.[0] : undefined;
    const numeric = token ? numericTextKey(token) : null;
    if (numeric !== null && numericSecrets.has(numeric)) return redacted;
    let clean = value.replace(/\?[^\s"'<>#]+/g, query => {
      const segments = query.slice(1).split('&');
      const allowed = segments.filter(segment => !isCredential(decodeReportValue(segment.split('=', 1)[0])));
      return allowed.length === segments.length ? query : allowed.length ? '?' + allowed.join('&') : '';
    });
    clean = clean.replace(/(^|[\s;,])([^\s;=,?&:]+)=[^\s;,]+/g, (pair, prefix: string, name: string) =>
      isCredential(decodeReportValue(name)) ? prefix + redacted : pair);
    if (secretPattern) clean = clean.replace(secretPattern, redacted);
    return values.has(clean) || hasEncodedSecret(clean) ? redacted : clean;
  }

  function scrubJsonText(value: string): string | undefined {
    if (/^\s*[{[]/.test(value)) {
      try {
        const parsed: unknown = JSON.parse(value);
        const nested = JSON.stringify(parsed, strip);
        if (typeof nested === 'string' && nested !== JSON.stringify(parsed)) return nested;
      } catch { /* A report string can start with punctuation without containing JSON. */ }
    }
    const labels = /("(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|(?:^|[^\w-])([\w-]+)|'([\w-]+)')\s*[:：]/g;
    for (const [, quoted, plain, singleQuoted] of value.matchAll(labels)) {
      const key = plain ?? singleQuoted ?? JSON.parse(quoted) as string;
      if (isCredential(key)) return redacted;
    }
    return undefined;
  }

  function textWithJson(value: string): string {
    const scrubbed = scrubJsonText(value);
    if (scrubbed !== undefined) return scrubbed;
    const safe = text(value);
    let encoded = safe;
    while (true) {
      const decoded = decodeReportTextEscapes(encoded);
      if (decoded === encoded) break;
      if (scrubJsonText(decoded) !== undefined || text(decoded) !== decoded) return redacted;
      encoded = decoded;
    }
    return safe;
  }

  function strip(this: unknown, key: string, value: unknown): unknown {
    if (!Array.isArray(this)) {
      const name = key.toLowerCase();
      const sameCookie = names.has(name) && (credentialCookieName.test(name) ||
        ((typeof value === 'string' || typeof value === 'number') && cookies.some(cookie =>
          cookie.name.toLowerCase() === name && decodeReportValue(cookie.value) === decodeReportValue(String(value)))));
      // A preference cookie can share the name of a business column or array.
      if (isReportCredentialField(key) || extraFields.has(name) || sameCookie || (secretPattern && key.search(secretPattern) !== -1) ||
          hasEncodedSecret(key)) return undefined;
    }
    if (typeof value === 'number' && values.has(String(value))) return null;
    return typeof value === 'string' ? textWithJson(value) : value;
  }

  return {
    text,
    textWithJson,
    forClippedText(parts?: readonly ClippedReportText[]) {
      const unsafe = new Set(parts?.filter(({ full }) => textWithJson(full) !== full).map(({ visible }) => visible));
      return (value: string) => unsafe.has(value) ? redacted : textWithJson(value);
    },
    acceptsIdentity({ accountId, masterAccountId, businessId, storeId, brandId }: PageIdentity): boolean {
      return [accountId, masterAccountId, businessId, storeId, brandId].every(value => value === undefined || text(value) === value);
    },
    json(data: unknown): unknown {
      return JSON.parse(JSON.stringify(data, strip));
    },
  };
}
