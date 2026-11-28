import { beforeEach, describe, expect, it, vi } from 'vitest';

const mtopRequest = vi.fn();
const verifyItemId = vi.fn();

vi.mock('./mtop.js', () => ({ openMtopBuyerSession: async () => ({ request: mtopRequest }) }));
vi.mock('./detail.js', () => ({ verifyItemId }));

const { getItemReviews } = await import('./reviews.js');

beforeEach(() => {
  mtopRequest.mockReset();
  verifyItemId.mockReset();
});

describe('Node 商品评价', () => {
  it('用 ecode=1 调用 PC 评价 MTop v6', async () => {
    mtopRequest.mockResolvedValue({
      ret: ['SUCCESS::调用成功'],
      data: {
        total: 1,
        totalFuzzy: '1',
        totalPage: 1,
        rateList: [{ id: 'r1', feedback: '评价内容' }],
      },
    });

    const result = await getItemReviews({
      item_id: '563068200649',
      max_count: 1,
      filter: 'bad',
    });

    expect(mtopRequest).toHaveBeenCalledWith(
      'mtop.taobao.rate.detaillist.get',
      '6.0',
      expect.objectContaining({
        auctionNumId: '563068200649',
        pageNo: 1,
        rateType: '-1',
      }),
      { extraParams: { ecode: '1' } },
    );
    expect(result.fetched_count).toBe(1);
  });
});
