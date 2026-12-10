import { isReportCredentialField } from './report-sanitizer.js';

type CleanLinkText = (value: string) => string | null;
const contentCredentialField = /token|cookie|secret|pass(?:word|wd)|csrf|credential|session|authorization|^(?:auth|sid|ticket|signature|sign|api[-_]?key)$/i;

function decodeLinkSyntax(value: string): string {
  // Decode ASCII URL syntax even when opaque values contain non-UTF-8 octets.
  return value.replace(/%([0-7][0-9a-f])/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

function credentialLinkKey(name: string): boolean {
  for (let layer = 0; ; layer++) {
    if (isReportCredentialField(name) || contentCredentialField.test(name)) return true;
    const decoded = decodeLinkSyntax(name);
    if (decoded === name) return false;
    if (layer === 4) return true;
    name = decoded;
  }
}

function parseLinkTarget(target: string, base: URL): URL | null {
  // A redirect may parse an explicit scheme independently of the outer URL.
  try { return new URL(target); } catch {
    try { return new URL(target, base); } catch { return null; }
  }
}

function hasEmbeddedLinkCredential(target: string, base: URL): boolean {
  let candidates = 0;
  for (const match of target.matchAll(/https?:|[\\/]{2}/gi)) {
    if (match.index === 0) continue;
    if (++candidates > 32) return true;
    const candidate = target.slice(match.index).split(/[\s"'<>[\]{}]/u, 1)[0];
    const address = parseLinkTarget(candidate, base);
    if (address && (address.username || address.password || [...address.searchParams.keys()].some(credentialLinkKey))) return true;
  }
  return false;
}

function contentLinkHasCredential(target: string, base: URL, inspected: Set<string>, clean: CleanLinkText, depth = 0): boolean {
  for (let layer = 0; ; layer++) {
    if (clean(target) === null || hasEmbeddedLinkCredential(target, base)) return true;
    const url = target ? parseLinkTarget(target, base) : null;
    if (url) {
      if (url.username || url.password || /^(?:javascript|vbscript|file):$/.test(url.protocol)) return true;
      if ((url.search || url.hash || url.pathname.includes(';')) && !inspected.has(url.href)) {
        if (depth > 4 || inspected.size >= 96) return true;
        inspected.add(url.href);
        const fragment = url.hash.slice(1);
        const fragmentQuery = fragment.indexOf('?');
        const fields = [...url.searchParams, ...new URLSearchParams(fragment)];
        if (fragmentQuery !== -1) fields.push(...new URLSearchParams(fragment.slice(fragmentQuery + 1)));
        for (const path of [url.pathname, fragment]) {
          for (const [, key, value] of path.matchAll(/;([^;/?#=]+)=([^;?#]*)/g)) fields.push([key, value]);
        }
        url.search = '';
        url.hash = '';
        if (fields.some(([key, value]) => credentialLinkKey(key) ||
            [key, value].some(part => contentLinkHasCredential(part.trim(), url, inspected, clean, depth + 1)))) return true;
      }
    }
    // A parseable target can still hide URL delimiters in a partially encoded path.
    const decoded = decodeLinkSyntax(target);
    if (decoded === target) return false;
    if (layer === 4) return true;
    target = decoded;
  }
}

export function sanitizeStarContentLink(value: string | null, clean: CleanLinkText): string | null {
  if (value === null || value.length > 2048 || !/^(?:https?:)?\/\//i.test(value) ||
      /[\u0000-\u0020\u007f\\]/.test(value)) return null;
  try {
    const url = new URL(value.startsWith('//') ? 'https:' + value : value);
    url.hash = '';
    return url.href.length <= 2048 && !contentLinkHasCredential(url.href, url, new Set(), clean) ? url.href : null;
  } catch { return null; }
}
