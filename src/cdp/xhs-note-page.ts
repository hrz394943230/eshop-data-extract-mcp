import { browserHasVerificationNotice, CdpPageError, isBrowserVerificationResult } from './page-errors.js';
import { readCurrentPage, readWithPageCookieSanitizer, resolvePlatformTab, type PageClassifier } from './page-session.js';
import type { ClippedReportText } from './report-sanitizer.js';
import { visibleTextFunctions } from './visible-text.js';

const noteOrigins = new Set(['https://www.xiaohongshu.com', 'https://www.rednote.com']);
export const xhsCredentialFields = ['xsec_token', 'xsecToken', 'share_token', 'shareToken', 'share_id', 'shareId', 'shareRedId',
  'web_session', 'a1', 'verifyuuid', 'verifytype', 'x-s', 'x-s-common'];
const credentialQueryKeys = new Set(xhsCredentialFields.map(key => key.toLowerCase()));
export const xhsNoteId = /^[a-f0-9]{24}$/;
const notePath = /^\/(?:explore|discovery\/item)\/([a-f0-9]{24})\/?$/;

function noteIdFor(url: URL) {
  const pathId = notePath.exec(url.pathname)?.[1];
  const targets = url.searchParams.getAll('target_note_id');
  if (!targets.length) return pathId;
  const target = targets[0];
  if (targets.length !== 1 || !xhsNoteId.test(target)) return;
  if (pathId) return pathId === target ? target : undefined;
  return /^\/explore\/?$/.test(url.pathname) ? target : undefined;
}

export function xhsNoteUrl(url: URL) {
  const id = noteOrigins.has(url.origin) && !url.username && !url.password ? noteIdFor(url) : undefined;
  return id ? url.origin + (notePath.test(url.pathname) ? url.pathname : `/explore/${id}`) : undefined;
}

export const xhsNotePage: PageClassifier = {
  classify(url) {
    if (!noteOrigins.has(url.origin) || url.username || url.password) return;
    if (/^\/login\/?$/.test(url.pathname)) return 'login';
    if (/^\/website-login\/captcha(?:\/|$)/.test(url.pathname)) return 'verification';
    if (noteIdFor(url)) return 'supported';
  },
};

const maxNoteBody = 12_000;
const maxCommentBody = 2_000;
const maxImages = 30;

function snapshot(noteId: string, maxComments: number | undefined) {
  return `(() => {
    if (${browserHasVerificationNotice}) return { verification: true };
    const noteId = ${JSON.stringify(noteId)};
    const maxComments = ${JSON.stringify(maxComments ?? null)};
    const notePath = ${notePath};
    const xhsNoteId = ${xhsNoteId};
    const noteIdFor = ${noteIdFor.toString()};
    const allowedOrigins = ${JSON.stringify([...noteOrigins])};
    ${visibleTextFunctions}
    const clippedText = [];
    const excluded = node => node.hidden || node.inert || node.getAttribute('aria-hidden') === 'true' || hidesContents(node);
    function visible(node) {
      if (!node || styleFor(node).visibility !== 'visible' || hasUnmodelledClip(node, false)) return false;
      for (let element = node; element; element = element.parentElement) {
        if (excluded(element)) return false;
      }
      return Array.from(node.getClientRects()).some(rect => hasVisibleArea(rect, node));
    }
    const first = (root, selector) => Array.from(root?.querySelectorAll(selector) ?? []).find(visible);
    function mountedComponents(tree, elements) {
      const wanted = new Set(elements);
      const mounted = new Map();
      const seen = new Set();
      const pending = [tree];
      while (pending.length && wanted.size && seen.size < 20_000) {
        const vnode = pending.pop();
        if (!vnode || typeof vnode !== 'object' || seen.has(vnode)) continue;
        seen.add(vnode);
        const component = vnode.component;
        const name = component?.type?.__name;
        const subtree = component?.subTree;
        const element = name === 'CommentItem' && Array.isArray(subtree?.children)
          ? subtree.children.find(child => child?.el?.matches?.('.comment-item'))?.el ?? subtree.el
          : subtree?.el;
        if ((name === 'NoteDetail' || name === 'CommentItem' || (name === 'Index' && element?.classList?.contains('comments-el'))) && wanted.delete(element)) {
          mounted.set(element, component.props);
        }
        if (component?.subTree) pending.push(component.subTree);
        else if (vnode.suspense?.activeBranch) pending.push(vnode.suspense.activeBranch);
        else if (Array.isArray(vnode.children)) for (const child of vnode.children) pending.push(child);
      }
      return mounted;
    }
    function visibleTextRange(node, range, start, end) {
      const element = node.parentElement;
      range.setStart(node, start);
      range.setEnd(node, end);
      const rects = [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0);
      if (!rects.some(rect => hasVisibleArea(rect, element))) return '';
      if (rects.every(rect => hasVisibleArea(rect, element, true, false))) return node.data.slice(start, end);
      if (end - start < 2) return '';
      let middle = start + Math.floor((end - start) / 2);
      const unit = node.data.charCodeAt(middle);
      if (unit >= 0xdc00 && unit <= 0xdfff) middle++;
      if (middle === end) return '';
      return visibleTextRange(node, range, start, middle) + visibleTextRange(node, range, middle, end);
    }
    function value(root, includeClippedText = false) {
      if (!root) return null;
      let clipped = false;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
          if (node.matches('script, style, template, noscript')) return NodeFilter.FILTER_REJECT;
          if (excluded(node)) {
            clipped = true;
            return NodeFilter.FILTER_REJECT;
          }
          return node.localName === 'br' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        }
      });
      const range = document.createRange();
      let result = '';
      let previousBlock;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
        const style = styleFor(element);
        if (style.visibility !== 'visible' || hidesText(style) || hasUnmodelledClip(element, false)) {
          clipped = true;
          continue;
        }
        if (!includeClippedText && hasUnmodelledTextOverflow(element)) {
          clipped = true;
          continue;
        }
        if (node.nodeType === Node.ELEMENT_NODE) {
          if (node.getClientRects().length) result += '\\n';
          continue;
        }
        const shown = includeClippedText ? node.data : visibleTextRange(node, range, 0, node.length);
        if (shown !== node.data) clipped = true;
        if (!shown) continue;
        let block = element;
        while (block !== root && /^(inline|contents|ruby)/.test(styleFor(block).display)) block = block.parentElement;
        if (result && block !== previousBlock && !result.endsWith('\\n')) result += '\\n';
        result += style.whiteSpaceCollapse === 'preserve' ? shown : shown.replace(/[ \\t\\r\\n\\f]+/g, ' ');
        previousBlock = block;
      }
      const visible = result.trim() || null;
      if (!includeClippedText && clipped && visible) {
        for (const full of new Set([root.textContent, value(root, true)])) {
          if (full && full !== visible) clippedText.push({ visible, full });
        }
      }
      return visible;
    }
    const canonical = Array.from(document.querySelectorAll('meta[property="og:url"], link[rel="canonical"]')).flatMap(node => {
      const raw = node.content || node.getAttribute('href');
      if (!raw) return [];
      try {
        const url = new URL(raw, location.href);
        const id = allowedOrigins.includes(url.origin) && !url.username && !url.password && noteIdFor(url);
        return id ? [id] : [];
      } catch { return []; }
    });
    if (canonical.some(id => id !== noteId)) return { state: 'mismatch' };
    const roots = Array.from(document.querySelectorAll('#noteContainer')).filter(visible);
    if (roots.length > 1) return { state: 'mismatch' };
    const root = roots[0];
    if (!root) return { state: 'unavailable' };
    const tree = document.getElementById('app')?._vnode;
    let raw;
    if (tree) {
      const props = mountedComponents(tree, [root]).get(root);
      if (!props?.note?.noteId) return { state: 'unavailable' };
      if (props.note.noteId !== noteId || (props.noteId && props.noteId !== noteId)) return { state: 'mismatch' };
      raw = props.note;
    } else {
      const initial = performance.getEntriesByType('navigation')[0]?.name;
      const documentUrl = initial && new URL(initial);
      if (!documentUrl || !allowedOrigins.includes(documentUrl.origin) || noteIdFor(documentUrl) !== noteId) {
        return { state: 'mismatch' };
      }
      raw = window.__INITIAL_STATE__?.note?.noteDetailMap?.[noteId]?.note;
      if (raw?.noteId && raw.noteId !== noteId) return { state: 'mismatch' };
      if (!canonical.length && raw?.noteId !== noteId) return { state: 'unavailable' };
    }
    const titleElement = first(root, '#detail-title');
    const title = value(titleElement);
    const titleForIdentity = value(titleElement, true);
    const normalize = value => value?.trim().replace(/\\s+/g, ' ');
    if (titleForIdentity && typeof raw?.title === 'string' && normalize(raw.title) !== normalize(titleForIdentity)) return { state: 'mismatch' };
    if (titleForIdentity && typeof raw?.title !== 'string' && canonical.length) {
      const ogTitle = document.querySelector('meta[property="og:title"]')?.content?.replace(/\\s*[-–|]\\s*(小红书|rednote)$/i, '');
      if (ogTitle) {
        const entities = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&amp;': '&' };
        const published = normalize(ogTitle.replace(/&(?:lt|gt|quot|amp);/g, match => entities[match]));
        const seoTitle = normalize(titleForIdentity.replace(/[\\r\\n]/g, ' ').replace(/(#[^#]+)\\[[^#]+\\]#/g, '$1').replace(/\\[.{1,5}\\]/g, ''));
        if (published !== seoTitle && normalize(ogTitle) !== seoTitle) return { state: 'mismatch' };
      }
    }
    const desc = first(root, '#detail-desc');
    const body = value(first(desc, '.note-text') ?? desc);
    const author = first(root, '.author-container .username, :scope > .author .username');
    const date = first(root, '.bottom-container .date');
    const media = first(root, ':scope > .media-container');
    if (!title && !body && !media) return { state: 'unavailable' };
    const identity = node => node?.closest('a[href]')?.href?.split(/[?#]/, 1)[0] ?? null;
    if (maxComments === null) {
      const images = Array.from(media?.querySelectorAll('.note-slider img, img.ssr-first-image') ?? []).filter(visible)
        .map(node => (node.currentSrc || node.src || '').split(/[?#]/, 1)[0]).filter(Boolean);
      const count = name => value(first(root, name + ' .count'));
      return { state: 'ok', title, body, type: root.dataset.type, author: value(author), authorUrl: identity(author), clippedText,
        date: value(date), images: [...new Set(images)].slice(0, ${maxImages + 1}),
        likes: count('.like-wrapper'), collects: count('.collect-wrapper'), comments: count('.chat-wrapper') };
    }

    clippedText.length = 0;
    const panel = first(root, '.comments-el');
    if (!panel) return { state: 'unavailable' };
    const comments = Array.from(panel.querySelectorAll('.comment-item[id^="comment-"]')).filter(visible)
      .map(node => ({ node, own: first(node, ':scope > .comment-inner-container') })).filter(({ own }) => own);
    const commentId = node => node?.id?.slice('comment-'.length) ?? null;
    const selected = comments.slice(0, maxComments);
    const selectedNodes = selected.map(({ node }) => node);
    const replyParents = new Map();
    for (const reply of selectedNodes.filter(node => node.classList.contains('comment-item-sub'))) {
      const group = reply.closest('.parent-comment');
      const parents = group?.querySelectorAll(':scope > .comment-item[id^="comment-"]:not(.comment-item-sub)');
      const parent = parents?.length === 1 ? parents[0] : null;
      if (!panel.contains(parent) || !xhsNoteId.test(commentId(parent)) ||
          document.querySelectorAll('#' + CSS.escape(parent.id)).length !== 1) return { state: 'unavailable' };
      replyParents.set(reply, parent);
    }
    if (tree) {
      const commentNodes = new Set([...selectedNodes, ...replyParents.values()]);
      const mounted = mountedComponents(tree, [panel, ...commentNodes]);
      const panelNoteId = mounted.get(panel)?.note?.noteId;
      if (!panelNoteId) return { state: 'unavailable' };
      if (panelNoteId !== noteId) return { state: 'mismatch' };
      for (const node of commentNodes) {
        const props = mounted.get(node);
        if (!props?.nodeId || !props.comment?.id) return { state: 'unavailable' };
        if (props.nodeId !== noteId || props.comment.id !== commentId(node)) return { state: 'mismatch' };
      }
    }
    const rows = selected.map(({ node, own }) => {
      const content = first(own, '.content');
      const author = first(own, '.author .name');
      const parent = replyParents.get(node);
      return { id: commentId(node), parent: commentId(parent), isReply: replyParents.has(node),
        body: value(first(content, '.note-text') ?? content), author: value(author), authorUrl: identity(author),
        date: value(first(own, '.info .date > span:first-child')), likes: value(first(own, '.interactions .like .count')) };
    });
    return { state: 'ok', rows, clippedText, truncated: comments.length > maxComments,
      login: Boolean(first(panel, '.comments-login')), empty: Boolean(first(panel, '.no-comments')),
      loading: Boolean(first(panel, '.loading')), ended: Boolean(first(panel, '.end-container')),
      moreReplies: Boolean(first(panel, '.show-more')) };
  })()`;
}

type NoteSnapshot = { state?: string; title?: unknown; body?: unknown; type?: unknown; author?: unknown; authorUrl?: unknown; date?: unknown;
  images?: unknown; likes?: unknown; collects?: unknown; comments?: unknown; clippedText?: ClippedReportText[] };
type CommentSnapshot = { state?: string; rows?: { id?: unknown; parent?: unknown; isReply: boolean; body?: unknown; author?: unknown;
  authorUrl?: unknown; date?: unknown; likes?: unknown }[]; truncated?: boolean; login?: boolean; empty?: boolean; loading?: boolean;
  ended?: boolean; moreReplies?: boolean };

function limitText(value: string, max: number) {
  if (value.length <= max) return value;
  const boundary = value.charCodeAt(max - 1);
  return value.slice(0, boundary >= 0xd800 && boundary <= 0xdbff ? max - 1 : max);
}

export async function readXhsNote<T>(tab: string | undefined, maxComments: number | undefined,
  map: (raw: NoteSnapshot & CommentSnapshot, clean: Clean) => T) {
  const resolvedTab = await resolvePlatformTab(xhsNotePage, tab);
  return readCurrentPage(xhsNotePage, resolvedTab, async (page, tab_id, url) => {
    const note_id = noteIdFor(url);
    const note_url = xhsNoteUrl(url);
    if (!note_id || !note_url) throw new CdpPageError('PAGE_UNSUPPORTED');
    const secrets = [...url.searchParams].filter(([key]) => credentialQueryKeys.has(key.toLowerCase()) ||
      /token|session|shareid|share_id|shareredid/i.test(key)).map(([, value]) => value);
    const { value, sanitizer } = await readWithPageCookieSanitizer(page,
      () => page.evaluate(snapshot(note_id, maxComments), 'main', 1_500_000, isBrowserVerificationResult), secrets, xhsCredentialFields);
    const raw = value as NoteSnapshot & CommentSnapshot | null;
    if (raw?.state === 'mismatch') throw new CdpPageError('PAGE_CHANGED');
    if (raw?.state !== 'ok') throw new CdpPageError('PAGE_READ_FAILED');
    // A CSS-clipped credential may only be identifiable in the complete field.
    const redact = sanitizer.forClippedText(raw.clippedText);
    const clean = (value: unknown, max: number) => typeof value === 'string' ? limitText(redact(value), max).trim() || null : null;
    if (clean(note_id, 24) !== note_id || clean(note_url, 512) !== note_url) throw new CdpPageError('PAGE_READ_FAILED');
    return { tab_id, note_id, note_url, ...map(raw, clean) };
  });
}

function publicUrl(raw: unknown, clean: (raw: unknown, max: number) => string | null) {
  if (typeof raw !== 'string' || raw.length > 1024 || clean(raw, 1024) !== raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && !url.port ? url : null;
  } catch { return null; }
}

type Clean = (raw: unknown, max: number) => string | null;

function countText(raw: unknown, clean: Clean) {
  const value = clean(raw, 40);
  return value && /^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s*(?:万|亿|[kKmMbB])?\+?$/.test(value) ? value : null;
}

function author(name: unknown, href: unknown, clean: Clean) {
  const url = publicUrl(href, clean);
  const id = url && noteOrigins.has(url.origin) ? /^\/user\/profile\/([a-f0-9]{24})\/?$/.exec(url.pathname)?.[1] : undefined;
  return { name: clean(name, 120), user_id: id ?? null };
}

export function mapXhsNote(raw: NoteSnapshot, clean: Clean) {
  const candidates = Array.isArray(raw.images) ? raw.images : [];
  const images = candidates.flatMap(raw => {
    const url = publicUrl(raw, clean);
    return url && (/^(?:sns-webpic|sns-img)[\w-]*\.xhscdn\.com$/.test(url.hostname) ||
      ['sns-web-i10.rednotecdn.com', 'sns-i8.rednotecdn.com'].includes(url.hostname)) ? [url.href] : [];
  });
  return { title: clean(raw.title, 512), body: clean(raw.body, maxNoteBody), body_truncated: typeof raw.body === 'string' && raw.body.length > maxNoteBody,
    note_type: raw.type === 'normal' ? 'image' as const : raw.type === 'video' ? 'video' as const : null,
    author: author(raw.author, raw.authorUrl, clean), published_at_text: clean(raw.date, 100), image_urls: images.slice(0, maxImages),
    images_truncated: candidates.length > maxImages, like_count_text: countText(raw.likes, clean), collect_count_text: countText(raw.collects, clean),
    comment_count_text: countText(raw.comments, clean) };
}

export function mapXhsComments(raw: CommentSnapshot, clean: Clean) {
  if (!Array.isArray(raw.rows)) throw new CdpPageError('PAGE_READ_FAILED');
  const seen = new Set<string>();
  const comments = raw.rows.map(row => {
    const id = clean(row.id, 24);
    const parent = clean(row.parent, 24);
    if (!id || id !== row.id || !xhsNoteId.test(id) || seen.has(id) ||
        (row.isReply && (!parent || parent !== row.parent || !xhsNoteId.test(parent) || parent === id))) {
      throw new CdpPageError('PAGE_READ_FAILED');
    }
    seen.add(id);
    return { comment_id: id, parent_comment_id: row.isReply ? parent : null, author: author(row.author, row.authorUrl, clean),
      body: clean(row.body, maxCommentBody), body_truncated: typeof row.body === 'string' && row.body.length > maxCommentBody,
      published_at_text: clean(row.date, 100), like_count_text: countText(row.likes, clean) };
  });
  const status = comments.length ? 'results' as const : raw.login ? 'login_required' as const : raw.empty ? 'empty' as const : 'loading' as const;
  if (!comments.length && !raw.login && !raw.empty && !raw.loading) throw new CdpPageError('PAGE_READ_FAILED');
  return { status, comments, login_required: raw.login === true, truncated: raw.truncated === true,
    has_more: raw.login || raw.truncated || raw.moreReplies ? true : raw.ended || raw.empty ? false : null };
}
