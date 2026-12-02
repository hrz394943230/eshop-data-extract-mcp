import { describe, expect, it, vi } from 'vitest';
import {
  collectItemReviews,
  buildPcReviewRequestData,
  parsePcReviewItem,
  parsePcReviewPage,
  PC_REVIEW_API,
  PC_REVIEW_VERSION,
} from './reviews.js';
import { TaobaoError } from './errors.js';
import { CdpPageError } from '../../cdp/page-errors.js';

describe('淘宝 PC 评价 MTop v6', () => {
  it('后续评价页要求验证时返回人工处理状态', async () => {
    const fetchPage = vi.fn()
      .mockResolvedValueOnce({total:2,maxPage:2,reviews:[parsePcReviewItem({ id:'r1',feedback:'已读第一页' })]})
      .mockRejectedValueOnce(new CdpPageError('PLATFORM_VERIFICATION'));
    await expect(collectItemReviews({item_id:'123'},fetchPage,async () => {}))
      .rejects.toMatchObject({code:'PLATFORM_VERIFICATION'});
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['all', ''],
    ['good', '1'],
    ['neutral', '0'],
    ['bad', '-1'],
    ['with_pic', '7'],
  ])('把 %s 筛选映射为 rateType=%s', (filter, expectedRateType) => {
    expect(buildPcReviewRequestData('563068200649', 2, filter)).toEqual({
      auctionNumId: '563068200649',
      expression: '',
      foldFlag: '0',
      orderType: '',
      pageNo: 2,
      pageSize: 20,
      rateSrc: 'pc_rate_list',
      rateType: expectedRateType,
      searchImpr: '-8',
      showTrueCount: false,
      skuVids: '',
    });
  });

  it('使用页面当前实际调用的 API 和版本', () => {
    expect(PC_REVIEW_API).toBe('mtop.taobao.rate.detaillist.get');
    expect(PC_REVIEW_VERSION).toBe('6.0');
  });

  it('解析 rateList，并保留脱敏昵称、SKU、主评和追评图片', () => {
    const page = parsePcReviewPage({
      total: 43,
      totalFuzzy: '40+',
      totalPage: 3,
      rateList: [{
        id: 987,
        feedback: '很好用',
        feedbackDate: '2026-07-30',
        reduceUserNick: '买***家',
        userNick: '不应优先暴露',
        skuValueStr: '颜色: 黑色',
        feedPicList: [
          { cover: 'false', thumbnail: '//img.alicdn.com/a.jpg' },
          { cover: false, thumbnail: 'https://img.alicdn.com/b.jpg' },
        ],
        feedPicPathList: ['//img.alicdn.com/a.jpg'],
        appendedFeed: {
          appendedFeedback: '追评也很好',
          intervalDay: 7,
          appendFeedPicList: [{ cover: 'false', thumbnail: '//img.alicdn.com/c.jpg' }],
        },
      }],
    });

    expect(page.total).toBe(43);
    expect(page.totalFuzzy).toBe('40+');
    expect(page.maxPage).toBe(3);
    expect(page.reviews[0].photos).not.toContain('false');
    expect(page.reviews[0].append_photos).not.toContain('false');
    expect(page.reviews).toEqual([{
      rate_id: '987',
      content: '很好用',
      date: '2026-07-30',
      user_nick: '买***家',
      photos: [
        'https://img.alicdn.com/a.jpg',
        'https://img.alicdn.com/b.jpg',
      ],
      sku: '颜色: 黑色',
      append_content: '追评也很好',
      append_photos: ['https://img.alicdn.com/c.jpg'],
      days_after_confirm: 7,
    }]);
  });

  it('SUCCESS 响应缺失全部核心字段时报告协议异常，而不是伪装成无评价', () => {
    try {
      parsePcReviewPage({ unrelated: true });
      expect.fail('should throw');
    } catch (error) {
      expect(error).toBeInstanceOf(TaobaoError);
      expect((error as TaobaoError).code).toBe('API_ERROR');
    }
  });

  it('只给模糊计数时依据每页条数继续取数，也接受指定起始页', async () => {
    const first = parsePcReviewPage({ total: 20, totalFuzzy: '100+', rateList: Array.from({ length: 20 }, (_, id) => ({ id })) });
    const second = parsePcReviewPage({ totalFuzzy: '100+', rateList: [{ id: 20 }] });
    const fetchPage = vi.fn(async (_item: string, page: number) => page === 1 ? first : second);
    const all = await collectItemReviews({ item_id: '123' }, fetchPage, async () => {});
    expect(all).toMatchObject({ fetched_count: 21, max_page: 2, max_page_known: false, stop_reason: 'end' });
    const fromSecond = await collectItemReviews({ item_id: '123', page: 2 }, fetchPage, async () => {});
    expect(fromSecond).toMatchObject({ fetched_count: 1, current_page: 2, max_page_known: false });
  });

  it('小数条数向下取整后不会发起多余分页', async () => {
    const fetchPage = vi.fn(async () => parsePcReviewPage({
      totalPage: 5000, rateList: Array.from({ length: 20 }, (_, id) => ({ id })),
    }));
    const result = await collectItemReviews({ item_id: '123', max_count: 0.5 }, fetchPage, async () => {});
    expect(result).toMatchObject({ fetched_count: 0, stop_reason: 'limit' });
    expect(fetchPage).toHaveBeenCalledOnce();
  });

  it('翻页时固定使用第一页统计，后续页失败则返回已获取数据', async () => {
    const fetchPage = vi.fn()
      .mockResolvedValueOnce({
        total: 43,
        totalFuzzy: '40+',
        maxPage: 3,
        reviews: [{
          rate_id: '1',
          content: '第一页',
          date: '',
          user_nick: '',
          photos: [],
          sku: '',
          append_content: '',
          append_photos: [],
          days_after_confirm: 0,
        }],
      })
      .mockRejectedValueOnce(new Error('second page failed'));

    const result = await collectItemReviews(
      { item_id: '563068200649', max_count: 50, page: 1 },
      fetchPage,
      async () => {},
    );

    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({
      total: 43,
      total_fuzzy: '40+',
      current_page: 1,
      max_page: 3,
      fetched_count: 1,
    });
  });

  it('从 page=2 开始时仍用协议第一页统计，内容从请求页开始', async () => {
    const makeReview = (id: string, content: string) => ({
      rate_id: id,
      content,
      date: '',
      user_nick: '',
      photos: [],
      sku: '',
      append_content: '',
      append_photos: [],
      days_after_confirm: 0,
    });
    const fetchPage = vi.fn()
      .mockResolvedValueOnce({
        total: 43,
        totalFuzzy: '43',
        maxPage: 3,
        reviews: [makeReview('page-1', '不应返回')],
      })
      .mockResolvedValueOnce({
        total: 400,
        totalFuzzy: '400+',
        maxPage: 3,
        reviews: [makeReview('page-2', '第二页')],
      })
      .mockResolvedValueOnce({
        total: 400,
        totalFuzzy: '400+',
        maxPage: 3,
        reviews: [makeReview('page-3', '第三页')],
      });

    const result = await collectItemReviews(
      { item_id: '563068200649', max_count: 2, page: 2 },
      fetchPage,
      async () => {},
    );

    expect(fetchPage.mock.calls.map(([, page]) => page)).toEqual([1, 2, 3]);
    expect(result).toMatchObject({
      total: 43,
      total_fuzzy: '43',
      current_page: 2,
      max_page: 3,
      fetched_count: 2,
      stop_reason: 'end',
    });
    expect(result.reviews.map((review) => review.rate_id)).toEqual(['page-2', 'page-3']);
  });

  it('起始页为空但平台还有后续页时保留后续评价', async () => {
    const fetchPage = vi.fn()
      .mockResolvedValueOnce({ total: 1, totalFuzzy: '1', maxPage: 2, reviews: [] })
      .mockResolvedValueOnce({ total: 1, totalFuzzy: '1', maxPage: 2, reviews: [parsePcReviewItem({
        id: 'page-2', feedback: '第二页的评价',
      })] });
    const result = await collectItemReviews({ item_id: '123' }, fetchPage, async () => {});
    expect(fetchPage.mock.calls.map(([, page]) => page)).toEqual([1, 2]);
    expect(result).toMatchObject({ fetched_count: 1, stop_reason: 'end', reviews: [{ rate_id: 'page-2' }] });
  });
});
