/**
 * 淘宝「问大家」API
 *
 * 接口：mtop.taobao.wdj.list.merge.search v1.0
 * 返回问题列表 + 每个问题的置顶回答（最热门的 1 条）。
 * answer_count 字段表示该问题的总回答数。
 */

import { mtopRequest } from './mtop.js';
import { verifyItemId } from './detail.js';
import { getValidCookie } from '../../cookie/manager.js';

export interface QaParams {
  item_id: string;
  max_count?: number;
  page?: number;
  /** 是否获取每个问题的全部回答（默认 false，只返回置顶回答） */
  include_all_answers?: boolean;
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
}

export const QA_PAGE_SIZE = 10;
export const MAX_QA_HARD_LIMIT = 50;
const PAGE_SIZE = QA_PAGE_SIZE;
const MAX_HARD_LIMIT = MAX_QA_HARD_LIMIT;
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
export function parseQaPageData(data: Record<string, unknown>): {
  questions: QaItem[];
  total: number;
  hasNext: boolean;
} {
  const rawList = Array.isArray(data.questionList) ? data.questionList : [];
  const total = Number(data.total) || Number(data.questionTotal) || 0;
  const hasNext = data.hasNext === 'true' || data.hasNext === true;

  const questions: QaItem[] = rawList.map((raw: Record<string, unknown>) => {
    const topAnswers = Array.isArray(raw.topAnswerList) ? raw.topAnswerList : [];
    return {
      question_id: String(raw.questionId || ''),
      question: String(raw.questionTitle || ''),
      question_date: String(raw.gmtCreate || ''),
      answers: topAnswers.map((a: Record<string, unknown>) => ({
        answer_id: String(a.answerId || ''),
        content: String(a.answerTitle || ''),
        user_nick: String((a.answerUserInfo as Record<string, unknown>)?.userNick || ''),
        user_logo: String((a.answerUserInfo as Record<string, unknown>)?.userLogo || ''),
        sku: String(a.sku || ''),
        publish_time: String(a.gmtCreateStr || ''),
      })),
      answer_count: Number(raw.answerCount) || topAnswers.length,
    };
  });

  return { questions, total, hasNext };
}

export async function getItemQa(params: QaParams): Promise<QaResult> {
  const { item_id, max_count = 20, page = 1, include_all_answers = false } = params;
  const effectiveMax = Math.min(max_count, MAX_HARD_LIMIT);

  const allQuestions: QaItem[] = [];
  let total = 0;
  let hasNext = false;
  let currentPage = page;

  while (allQuestions.length < effectiveMax) {
    let pageData;
    try {
      pageData = await fetchQaPage(item_id, currentPage);
    } catch (e) {
      // 首页失败冒泡（ITEM_NOT_FOUND / AUTH_EXPIRED 等），
      // 后续页失败保留已获取的数据并停止翻页。
      if (allQuestions.length === 0) throw e;
      break;
    }

    if (currentPage === page) {
      total = pageData.total;
    }
    hasNext = pageData.hasNext;

    if (pageData.questions.length === 0) break;

    for (const q of pageData.questions) {
      if (allQuestions.length >= effectiveMax) break;
      allQuestions.push(q);
    }

    if (!hasNext) break;
    currentPage++;

    await randomDelay();
  }

  // 兜底：mtop 可能对无效 ID 返回 SUCCESS + 空 questionList（而非 FAIL_BIZ_*），
  // 此时无法从响应区分"ID 非法"vs"商品无问答"。走一次 getdetail 做存在性校验。
  // 商品不存在 → 抛 ITEM_NOT_FOUND；商品存在 → 继续返回空数组。
  if (allQuestions.length === 0) {
    await verifyItemId(item_id);
  }

  // 获取每个问题的全部回答
  if (include_all_answers) {
    let userId = '';
    try {
      const cookie = await getValidCookie('taobao');
      // 从 cookieString 提取 unb（用户ID）
      const unbMatch = cookie.cookieString.match(/(?:^|;\s*)unb=(\d+)/);
      userId = unbMatch?.[1] ?? '';
    } catch {
      // 无法获取 userId，跳过全部回答获取
    }

    if (userId) {
      for (const q of allQuestions) {
        if (q.answer_count <= 1) continue;

        const firstAnswerId = q.answers[0]?.answer_id ?? '';
        if (!firstAnswerId) continue;

        await randomDelay();

        try {
          const fullAnswers = await fetchQuestionAnswers(q.question_id, firstAnswerId, userId);
          if (fullAnswers.length > 0) {
            q.answers = fullAnswers;
          }
        } catch {
          // 单个问题获取失败不影响整体
        }
      }
    }
  }

  return {
    questions: allQuestions,
    total,
    fetched_count: allQuestions.length,
    has_next: hasNext,
  };
}

async function fetchQaPage(
  itemId: string,
  page: number,
): Promise<{ questions: QaItem[]; total: number; hasNext: boolean }> {
  const response = await mtopRequest<Record<string, unknown>>(
    'mtop.taobao.wdj.list.merge.search',
    '1.0',
    buildQaRequestData(itemId, page),
  );
  return parseQaPageData(response?.data ?? {});
}

/**
 * 获取某个问题的全部回答
 * 接口：mtop.taobao.social.ugc.post.detail v2.0
 */
async function fetchQuestionAnswers(
  questionId: string,
  firstAnswerId: string,
  userId: string,
): Promise<QaAnswer[]> {
  const allAnswers: QaAnswer[] = [];
  let pageNum = 1;
  const pageSize = 20;

  while (true) {
    const response = await mtopRequest<Record<string, unknown>>(
      'mtop.taobao.social.ugc.post.detail',
      '2.0',
      buildQaAnswersRequestData(questionId, firstAnswerId, userId, pageNum, pageSize),
    );

    const data = response?.data ?? {};
    const listWrapper = (data as Record<string, unknown>).list as Record<string, unknown> | undefined;
    const rawList = Array.isArray(listWrapper?.list) ? listWrapper!.list : [];
    const answerList = parseAnswerList(rawList);

    if (answerList.length === 0) break;
    for (const a of answerList) allAnswers.push(a);

    // 检查是否有更多：isEnd === "y" 表示已到末尾
    const isEnd = listWrapper?.isEnd === 'y';
    if (isEnd || answerList.length < pageSize) break;

    pageNum++;
    await randomDelay();
  }

  return allAnswers;
}

/**
 * 解析 social.ugc.post.detail 返回的回答列表
 * 响应结构: data.list.list[{ id, title, userNick, userLogo, sku, gmtCreateStr, interact, ... }]
 */
export function parseAnswerList(rawList: unknown[]): QaAnswer[] {
  return rawList.map((raw: unknown) => {
    const a = raw as Record<string, unknown>;
    const interact = (a.interact || {}) as Record<string, unknown>;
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
