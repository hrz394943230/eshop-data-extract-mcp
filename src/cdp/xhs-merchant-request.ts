import type { PageRequestGuard } from './page-request-guard.js';

// Some merchant reads cross to Edith. This header can be stripped without adding a CORS preflight requirement.
export const xhsReadMarkerHeader = 'Content-Language';

function code(value: unknown) {
  if (value === null || typeof value !== 'object' || !('code' in value)) return '';
  return typeof value.code === 'string' || typeof value.code === 'number' ? String(value.code) : '';
}

function classifyResponse(body: unknown) {
  const result = code(body);
  if (['-100', '-101', '90180103'].includes(result)) return 'AUTH_EXPIRED';
  if (result === '90180105') return 'PERMISSION_DENIED';
}

const classifyStatus: NonNullable<PageRequestGuard['classifyStatus']> = (status, headers) => {
  const type = headers.find(header => header.name.toLowerCase() === 'verifytype')?.value;
  if (type === '301' || status === 465) return 'AUTH_EXPIRED';
  if (type === '302') return 'AUTH_UNVERIFIED';
  if ([406, 461, 462, 471].includes(status)) return 'PLATFORM_VERIFICATION';
};

const classifyRedirect: PageRequestGuard['classifyRedirect'] = url => {
  if (url.username || url.password) return;
  if (url.origin === 'https://www.xiaohongshu.com' && /^\/web-login\/captcha\/?$/.test(url.pathname)) return 'verification';
};

export function xhsMerchantRequestGuard(url: string, method: 'GET' | 'POST', marker: string,
  params: Record<string, unknown> = {},
) {
  return {
    urls: [url],
    method,
    marker,
    markerHeader: xhsReadMarkerHeader,
    checkInitiator: true,
    query: method === 'GET' ? Object.fromEntries(Object.entries(params).map(([name, value]) => [name, String(value)])) : undefined,
    body: method === 'POST' ? params : undefined,
    classifyResponse,
    classifyStatus,
    classifyRedirect,
    expectedResponses(value: unknown) {
      return value !== null && typeof value === 'object' && 'state' in value && value.state === 'response' ? 1 : undefined;
    },
  } satisfies PageRequestGuard & { expectedResponses(value: unknown): number | undefined };
}
