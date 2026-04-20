/**
 * 淘宝「问大家」API
 *
 * 接口：mtop.taobao.wdj.list.merge.search v1.0
 * 返回问题列表 + 每个问题的置顶回答（最热门的 1 条）。
 * answer_count 字段表示该问题的总回答数。
 */

import { mtopRequest } from './mtop.js';

export interface QaParams {
  item_id: string;
  max_count?: number;
  page?: number;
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

const PAGE_SIZE = 10;
const MAX_HARD_LIMIT = 50;
const REQUEST_DELAY_MIN = 1000;
const REQUEST_DELAY_MAX = 2000;

export async function getItemQa(params: QaParams): Promise<QaResult> {
  const { item_id, max_count = 20, page = 1 } = params;
  const effectiveMax = Math.min(max_count, MAX_HARD_LIMIT);

  const allQuestions: QaItem[] = [];
  let total = 0;
  let hasNext = false;
  let currentPage = page;

  while (allQuestions.length < effectiveMax) {
    let pageData;
    try {
      pageData = await fetchQaPage(item_id, currentPage);
    } catch {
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
    {
      itemId,
      pageSize: PAGE_SIZE,
      page,
      type: 'mix_group',
      tagId: '',
      extraInfo: JSON.stringify({ searchText: '' }),
      ecode: 0,
      biz: 'pc',
    },
  );

  const retValue = response?.ret?.[0] ?? '';
  if (!retValue.startsWith('SUCCESS')) {
    throw new Error(`问大家请求失败: ${retValue || '未知错误'}`);
  }

  const data = response?.data ?? {};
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

function randomDelay(): Promise<void> {
  const ms = REQUEST_DELAY_MIN + Math.random() * (REQUEST_DELAY_MAX - REQUEST_DELAY_MIN);
  return new Promise((r) => setTimeout(r, ms));
}
