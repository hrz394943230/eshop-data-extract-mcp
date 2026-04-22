/**
 * 问大家（CDP backend）：
 * - wdj.list.merge.search 走 callMtop（页面内 lib.mtop）
 * - include_all_answers 时从 StoredCookie 取 unb 作为 userId，
 *   再调 social.ugc.post.detail 拉全量回答。unb 与 Node 直连版一样走
 *   getValidCookie('taobao')——浏览器 cookie 已由 tb_login 同步到磁盘。
 */

import {
  buildQaRequestData,
  buildQaAnswersRequestData,
  parseQaPageData,
  parseAnswerList,
  MAX_QA_HARD_LIMIT,
  type QaParams,
  type QaResult,
  type QaItem,
  type QaAnswer,
} from '../../taobao/api/qa.js';
import { callMtop } from '../evaluate.js';
import { verifyItemId } from './detail.js';
import { getValidCookie } from '../../cookie/manager.js';

const REQUEST_DELAY_MIN = 1000;
const REQUEST_DELAY_MAX = 2000;

export async function getItemQa(params: QaParams): Promise<QaResult> {
  const { item_id, max_count = 20, page = 1, include_all_answers = false } = params;
  const effectiveMax = Math.min(max_count, MAX_QA_HARD_LIMIT);

  const allQuestions: QaItem[] = [];
  let total = 0;
  let hasNext = false;
  let currentPage = page;

  while (allQuestions.length < effectiveMax) {
    let pageData;
    try {
      pageData = await fetchQaPage(item_id, currentPage);
    } catch (e) {
      if (allQuestions.length === 0) throw e;
      break;
    }

    if (currentPage === page) total = pageData.total;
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

  // 兜底：空结果可能是"无效 ID"也可能是"真没回答"。用 getdetail 判断
  if (allQuestions.length === 0) {
    await verifyItemId(item_id);
  }

  if (include_all_answers) {
    let userId = '';
    try {
      const cookie = await getValidCookie('taobao');
      const unbMatch = cookie.cookieString.match(/(?:^|;\s*)unb=(\d+)/);
      userId = unbMatch?.[1] ?? '';
    } catch {
      /* 无 cookie，跳过全量回答 */
    }

    if (userId) {
      for (const q of allQuestions) {
        if (q.answer_count <= 1) continue;
        const firstAnswerId = q.answers[0]?.answer_id ?? '';
        if (!firstAnswerId) continue;

        await randomDelay();
        try {
          const fullAnswers = await fetchQuestionAnswers(q.question_id, firstAnswerId, userId);
          if (fullAnswers.length > 0) q.answers = fullAnswers;
        } catch {
          /* 单题失败不影响整体 */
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

async function fetchQaPage(itemId: string, page: number) {
  const response = await callMtop<Record<string, unknown>>(
    'mtop.taobao.wdj.list.merge.search',
    '1.0',
    buildQaRequestData(itemId, page),
  );
  return parseQaPageData(response?.data ?? {});
}

async function fetchQuestionAnswers(
  questionId: string,
  firstAnswerId: string,
  userId: string,
): Promise<QaAnswer[]> {
  const allAnswers: QaAnswer[] = [];
  let pageNum = 1;
  const pageSize = 20;

  while (true) {
    const response = await callMtop<Record<string, unknown>>(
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

    const isEnd = listWrapper?.isEnd === 'y';
    if (isEnd || answerList.length < pageSize) break;

    pageNum++;
    await randomDelay();
  }

  return allAnswers;
}

function randomDelay(): Promise<void> {
  const ms = REQUEST_DELAY_MIN + Math.random() * (REQUEST_DELAY_MAX - REQUEST_DELAY_MIN);
  return new Promise((r) => setTimeout(r, ms));
}
