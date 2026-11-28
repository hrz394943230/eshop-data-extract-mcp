/**
 * 淘宝「问大家」API
 *
 * 接口：mtop.taobao.wdj.list.merge.search v1.0
 * 返回问题列表 + 每个问题的置顶回答（最热门的 1 条）。
 * answer_count 字段表示该问题的总回答数。
 */

import { openMtopBuyerSession } from './mtop.js';
import { verifyItemId } from './detail.js';

export interface QaParams {
  item_id: string;
  max_count?: number;
  page?: number;
  /** 是否获取每个问题的全部回答（默认 false，只返回置顶回答） */
  include_all_answers?: boolean;
  answer_page?: number;
  answer_question_id?: string;
}

export interface QaAnswer {
  /** 回答 ID */
  answer_id: string;
  /** 回答内容 */
  content: string;
  /** 回答者昵称 */
  user_nick: string;
  /** 回答者头像 */
  user_logo: string;
  /** 购买的 SKU */
  sku: string;
  /** 发布时间描述 */
  publish_time: string;
}

export interface QaItem {
  /** 问题 ID */
  question_id: string;
  /** 问题内容 */
  question: string;
  /** 提问时间 */
  question_date: string;
  /** 置顶回答（最热门的 1 条） */
  answers: QaAnswer[];
  /** 该问题的总回答数（可能大于 answers.length） */
  answer_count: number;
  answer_coverage: 'preview' | 'complete' | 'partial' | 'unavailable';
  answer_next_page: number | null;
}

export interface QaResult {
  /** 问答列表 */
  questions: QaItem[];
  /** 总数 */
  total: number;
  /** 实际获取条数 */
  fetched_count: number;
  /** 是否有更多 */
  has_next: boolean;
  stop_reason: 'limit' | 'end' | 'empty_page' | 'page_error' | 'repeated_page' | 'time_limit';
}

type ParsedQaItem = QaItem & { answerCountKnown: boolean };

export const QA_PAGE_SIZE = 10;
export const MAX_QA_HARD_LIMIT = 50;
const PAGE_SIZE = QA_PAGE_SIZE;
const MAX_HARD_LIMIT = MAX_QA_HARD_LIMIT;
const ANSWER_PAGE_SIZE = 20;
const MAX_ANSWER_PAGES = 10;
const QA_TIME_BUDGET_MS = 38_000;
const REQUEST_DELAY_MIN = 1000;
const REQUEST_DELAY_MAX = 2000;

/** 构造 QA mtop 请求的 data（供 Node 直连 / CDP backend 共用） */
export function buildQaRequestData(itemId: string, page: number): Record<string, unknown> {
  return {
    itemId,
    pageSize: PAGE_SIZE,
    page,
    type: 'mix_group',
    tagId: '',
    extraInfo: JSON.stringify({ searchText: '' }),
    ecode: 0,
    biz: 'pc',
  };
}

/** 构造"某个问题的全部回答" mtop 请求的 data */
export function buildQaAnswersRequestData(
  questionId: string,
  firstAnswerId: string,
  userId: string,
  pageNum: number,
  pageSize: number = 20,
): Record<string, unknown> {
  return {
    id: questionId,
    userId: Number(userId),
    params: JSON.stringify({
      pageNum,
      pageSize,
      firstAnswerId,
      from: 'answer',
      searchFoldingList: false,
      pageVersion: 'v2',
      channel: 0,
    }),
    ecode: 0,
    biz: 'pc',
  };
}

/**
 * 从 wdj.list.merge.search 响应的 data 字段解析出标准化 QA 结构。
 * 输入已是 SUCCESS。
 */
export function parseQaPageData(data: Record<string, unknown>, page = 1): {
  questions: ParsedQaItem[];
  total: number;
  hasNext: boolean;
} {
  const rawList = Array.isArray(data.questionList) ? data.questionList : [];
  const total = Number(data.total) || Number(data.questionTotal) || 0;
  const hasNext = data.hasNext === 'true' || data.hasNext === true ||
    (data.hasNext == null && (total > 0 ? total > page * PAGE_SIZE : rawList.length >= PAGE_SIZE));

  const questions: ParsedQaItem[] = rawList
    .filter(raw => raw !== null && typeof raw === 'object')
    .map((raw: Record<string, unknown>) => {
      const topAnswers = Array.isArray(raw.topAnswerList)
        ? raw.topAnswerList.filter(answer => answer !== null && typeof answer === 'object') : [];
      const preview = topAnswers.map((a: Record<string, unknown>) => ({
        answer_id: String(a.answerId || ''),
        content: String(a.answerTitle || ''),
        user_nick: String((a.answerUserInfo as Record<string, unknown>)?.userNick || ''),
        user_logo: String((a.answerUserInfo as Record<string, unknown>)?.userLogo || ''),
        sku: String(a.sku || ''),
        publish_time: String(a.gmtCreateStr || ''),
      })).filter(answer => answer.answer_id || answer.content);
      const answers = [...mergeAnswers(new Map(), preview).values()];
      const rawCount = raw.answerCount;
      const count = typeof rawCount === 'number' || (typeof rawCount === 'string' && rawCount.trim())
        ? Number(rawCount) : NaN;
      const knownCount = Number.isInteger(count) && count >= 0;
      const answerCount = knownCount ? count : answers.length;
      return {
        question_id: String(raw.questionId || ''),
        question: String(raw.questionTitle || ''),
        question_date: String(raw.gmtCreate || ''),
        answers,
        answer_count: answerCount,
        answerCountKnown: knownCount,
        answer_coverage: knownCount && answerCount === answers.length && answers.every(answer => answer.answer_id)
          ? 'complete' : 'preview',
        answer_next_page: null,
      };
    });

  return { questions, total, hasNext };
}

type QaPage = ReturnType<typeof parseQaPageData>;
type MtopCall = (
  api: string, version: string, data: Record<string, unknown>,
) => Promise<{ data?: Record<string, unknown> }>;

interface QaSource {
  request: MtopCall;
  verifyItem(id: string): Promise<void>;
  getUserId(): Promise<string>;
  delay?(): Promise<void>;
  now?(): number;
  startTime?: number;
}

export async function collectItemQa(params: QaParams, source: QaSource): Promise<QaResult> {
  const { item_id, max_count = 20, page = 1, include_all_answers = false, answer_page = 1, answer_question_id } = params;
  const effectiveMax = Math.max(0, Math.min(MAX_HARD_LIMIT, Math.ceil(max_count)));
  const delay = source.delay ?? randomDelay;
  const now = source.now ?? Date.now;
  const deadline = (source.startTime ?? now()) + QA_TIME_BUDGET_MS;
  const hasTime = () => now() < deadline;

  const allQuestions: ParsedQaItem[] = [];
  const seenQuestions = new Set<string>();
  let total = 0;
  let hasNext = false;
  let currentPage = page;
  let stopReason: QaResult['stop_reason'] = 'limit';
  while (allQuestions.length < effectiveMax) {
    if (allQuestions.length && !hasTime()) {
      stopReason = 'time_limit';
      break;
    }
    let pageData: QaPage;
    try {
      const response = await source.request(
        'mtop.taobao.wdj.list.merge.search', '1.0', buildQaRequestData(item_id, currentPage),
      );
      pageData = parseQaPageData(response.data ?? {}, currentPage);
    } catch (e) {
      if (allQuestions.length === 0) throw e;
      stopReason = 'page_error';
      break;
    }
    if (currentPage === page) total = pageData.total;
    hasNext = pageData.hasNext;
    const fresh = pageData.questions.filter(question => {
      if (!question.question_id) return true;
      if (seenQuestions.has(question.question_id)) return false;
      seenQuestions.add(question.question_id);
      return true;
    });
    if (!fresh.length) {
      stopReason = pageData.questions.length ? 'repeated_page' : 'empty_page';
      break;
    }
    const remaining = effectiveMax - allQuestions.length;
    allQuestions.push(...fresh.slice(0, remaining));
    if (fresh.length > remaining) break;
    if (!hasNext) {
      stopReason = 'end';
      break;
    }
    if (allQuestions.length >= effectiveMax) break;
    currentPage++;
    await delay();
  }

  if (!allQuestions.length) await source.verifyItem(item_id);
  const previewQuestions = allQuestions.filter(question => question.answer_coverage === 'preview' &&
    (answer_question_id === undefined || question.question_id === answer_question_id));
  if (include_all_answers && previewQuestions.length) {
    const userId = hasTime() ? await source.getUserId().catch(() => '') : '';
    for (const question of previewQuestions) {
      if (!hasTime()) {
        question.answer_next_page = answer_page;
        continue;
      }
      await expandAnswers(question, userId, source.request, delay, answer_page, hasTime);
    }
  }
  return {
    questions: allQuestions.map(({ answerCountKnown, ...question }) => question),
    total,
    fetched_count: allQuestions.length,
    has_next: hasNext,
    stop_reason: stopReason,
  };
}

export async function getItemQa(params: QaParams): Promise<QaResult> {
  const startTime = Date.now();
  const { request, userId } = await openMtopBuyerSession();
  return collectItemQa(params, {
    startTime,
    request: request<Record<string, unknown>>,
    verifyItem: id => verifyItemId(id, request),
    getUserId: async () => userId,
  });
}

async function expandAnswers(
  question: ParsedQaItem,
  userId: string,
  request: MtopCall,
  delay: () => Promise<void>,
  startPage: number,
  hasTime: () => boolean,
): Promise<void> {
  const firstAnswerId = question.answers.find(answer => answer.answer_id)?.answer_id;
  if (!userId || !firstAnswerId || !question.question_id) {
    question.answer_coverage = 'unavailable';
    return;
  }
  const byAnswer = mergeAnswers(new Map(), question.answers);
  const seenPages = new Set<string>();
  question.answer_coverage = 'partial';
  for (let offset = 0; offset < MAX_ANSWER_PAGES; offset++) {
    const page = startPage + offset;
    question.answer_next_page = page;
    await delay();
    if (!hasTime()) break;
    let list: Record<string, unknown> | undefined;
    try {
      const response = await request(
        'mtop.taobao.social.ugc.post.detail', '2.0',
        buildQaAnswersRequestData(question.question_id, firstAnswerId, userId, page, ANSWER_PAGE_SIZE),
      );
      list = response.data?.list as Record<string, unknown> | undefined;
    } catch {
      break;
    }
    if (!Array.isArray(list?.list)) break;
    const answers = parseAnswerList(list.list);
    mergeAnswers(byAnswer, answers);
    const hasMore = list.isEnd === 'n';
    const coversReportedCount = question.answerCountKnown && byAnswer.size === question.answer_count &&
      [...byAnswer.values()].every(answer => answer.answer_id);
    if (list.isEnd === 'y' || (!hasMore && (list.list.length === 0 ||
        (list.list.length < ANSWER_PAGE_SIZE && (coversReportedCount || !question.answerCountKnown))))) {
      if (coversReportedCount) question.answer_coverage = 'complete';
      question.answer_next_page = null;
      break;
    }
    const signature = JSON.stringify(answers.map(answerKey).sort());
    if (seenPages.has(signature) || answers.length === 0) {
      question.answer_next_page = null;
      break;
    }
    seenPages.add(signature);
    question.answer_next_page = page + 1;
  }
  question.answers = [...byAnswer.values()];
}

function answerKey(answer: QaAnswer): string {
  return answer.answer_id ? 'id:' + answer.answer_id : answerFingerprint(answer);
}

function answerFingerprint(answer: QaAnswer): string {
  return JSON.stringify([answer.content, answer.user_nick, answer.publish_time, answer.sku]);
}

function mergeAnswers(byAnswer: Map<string, QaAnswer>, answers: QaAnswer[]): Map<string, QaAnswer> {
  const known = new Set([...byAnswer.values()].filter(answer => answer.answer_id).map(answerFingerprint));
  for (const answer of answers) {
    const key = answerKey(answer);
    const fingerprint = answerFingerprint(answer);
    const previous = byAnswer.get(key) ?? (answer.answer_id ? byAnswer.get(fingerprint) : undefined);
    if (answer.answer_id) {
      byAnswer.delete(fingerprint);
    } else if (known.has(fingerprint)) {
      continue;
    }
    const merged = previous ? {
      ...answer,
      content: answer.content || previous.content,
      user_nick: answer.user_nick || previous.user_nick,
      user_logo: answer.user_logo || previous.user_logo,
      sku: answer.sku || previous.sku,
      publish_time: answer.publish_time || previous.publish_time,
    } : answer;
    if (answer.answer_id) known.add(answerFingerprint(merged));
    byAnswer.set(key, merged);
  }
  return byAnswer;
}

/**
 * 解析 social.ugc.post.detail 返回的回答列表
 * 响应结构: data.list.list[{ id, title, userNick, userLogo, sku, gmtCreateStr, interact, ... }]
 */
export function parseAnswerList(rawList: unknown[]): QaAnswer[] {
  return rawList.filter(raw => raw !== null && typeof raw === 'object').map((raw: unknown) => {
    const a = raw as Record<string, unknown>;
    return {
      answer_id: String(a.id || ''),
      content: String(a.title || ''),
      user_nick: String(a.userNick || ''),
      user_logo: String(a.userLogo || ''),
      sku: String(a.sku || ''),
      publish_time: String(a.gmtCreateStr || ''),
    };
  }).filter(a => a.content);
}

function randomDelay(): Promise<void> {
  const ms = REQUEST_DELAY_MIN + Math.random() * (REQUEST_DELAY_MAX - REQUEST_DELAY_MIN);
  return new Promise((r) => setTimeout(r, ms));
}
