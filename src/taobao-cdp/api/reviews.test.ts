import { beforeEach, describe, expect, it, vi } from 'vitest';

const callMtop = vi.fn();
const verifyItemId = vi.fn();

vi.mock('../evaluate.js', () => ({ openWorkerMtopSession: async () => ({ request: callMtop }) }));
vi.mock('./detail.js', () => ({ verifyItemId }));

const { getItemReviews } = await import('./reviews.js');

beforeEach(() => {
  callMtop.mockReset();
  verifyItemId.mockReset();
});

describe('CDP 商品评价', () => {
  it('通过页面 lib.mtop 调用 PC 评价 v6，不再请求旧 JSONP 端点', async () => {
    callMtop.mockResolvedValue({
      ret: ['SUCCESS::调用成功'],
      data: {
        total: 43,
        totalFuzzy: '40+',
        totalPage: 3,
        rateList: [{
          id: 'r1',
          feedback: '评价内容',
          reduceUserNick: '用***户',
        }],
      },
    });

    const result = await getItemReviews({
      item_id: '563068200649',
      max_count: 1,
      filter: 'with_pic',
    });

    expect(callMtop).toHaveBeenCalledOnce();
    expect(callMtop).toHaveBeenCalledWith(
      'mtop.taobao.rate.detaillist.get',
      '6.0',
      expect.objectContaining({
        auctionNumId: '563068200649',
        pageNo: 1,
        rateType: '7',
      }),
    );
    expect(result).toMatchObject({
      total: 43,
      total_fuzzy: '40+',
      max_page: 3,
      fetched_count: 1,
    });
    expect(verifyItemId).not.toHaveBeenCalled();
  });

  it('空评价时校验商品存在性', async () => {
    callMtop.mockResolvedValue({
      ret: ['SUCCESS::调用成功'],
      data: { total: 0, totalPage: 0, rateList: [] },
    });

    const result = await getItemReviews({
      item_id: '1056610191762',
      max_count: 1,
    });

    expect(verifyItemId).toHaveBeenCalledWith('1056610191762', callMtop);
    expect(result.reviews).toEqual([]);
    expect(result.total).toBe(0);
  });
});
