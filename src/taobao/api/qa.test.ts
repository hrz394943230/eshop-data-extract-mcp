import { describe, expect, it, vi } from 'vitest';
import { collectItemQa } from './qa.js';
import { CdpPageError } from '../../cdp/page-errors.js';

const question = {
  questionId: 'q1',
  questionTitle: '尺寸标准吗？',
  answerCount: 22,
  topAnswerList: [{ answerId: '1', answerTitle: '标准' }],
};

function source() {
  return {
    request: vi.fn(),
    verifyItem: vi.fn(async () => {}),
    getUserId: vi.fn(async () => '100'),
    delay: vi.fn(async () => {}),
  };
}

describe('collectItemQa', () => {
  it.each(['questions','answers'] as const)('在 %s 后续请求发现验证时终止整次读取', async stage => {
    const api = source();
    api.request
      .mockResolvedValueOnce({data:{questionList:[question,{...question,questionId:'q2'}],total:3,hasNext:stage === 'questions'}})
      .mockRejectedValueOnce(new CdpPageError('PLATFORM_VERIFICATION'));
    await expect(collectItemQa({item_id:'123',include_all_answers:true},api))
      .rejects.toMatchObject({code:'PLATFORM_VERIFICATION'});
    expect(api.request).toHaveBeenCalledTimes(2);
    expect(api.getUserId).toHaveBeenCalledTimes(stage === 'questions' ? 0 : 1);
  });

  it('保留置顶回答与已完成的回答页，区分后续页失败', async () => {
    const api = source();
    api.request
      .mockResolvedValueOnce({ data: { questionList: [question], total: 1, hasNext: false } })
      .mockResolvedValueOnce({ data: { list: {
        list: Array.from({ length: 20 }, (_, index) => ({ id: String(index + 1), title: '回答' })),
      } } })
      .mockRejectedValueOnce(new Error('second answer page failed'));
    const result = await collectItemQa({ item_id: '123', include_all_answers: true }, api);
    expect(result.stop_reason).toBe('end');
    expect(result.questions[0]).toMatchObject({ answer_coverage: 'partial', answer_count: 22 });
    expect(result.questions[0].answers).toHaveLength(20);
    expect(result.questions[0].answers[0].answer_id).toBe('1');
    expect(api.request).toHaveBeenCalledTimes(3);
  });

  it('合并完整回答，检测重复的问题页并停止', async () => {
    const api = source();
    const raw = { ...question, answerCount: 2, topAnswerList: [question.topAnswerList[0], question.topAnswerList[0]] };
    api.request
      .mockResolvedValueOnce({ data: { questionList: [raw], total: 1, hasNext: true } })
      .mockResolvedValueOnce({ data: { questionList: [raw], total: 1, hasNext: true } })
      .mockResolvedValueOnce({ data: { list: { isEnd: 'y', list: [{ id: '2', title: '偏小' }] } } });
    const result = await collectItemQa({ item_id: '123', include_all_answers: true }, api);
    expect(result.stop_reason).toBe('repeated_page');
    expect(result.questions[0]).toMatchObject({ answer_coverage: 'complete' });
    expect(result.questions[0].answers.map(answer => answer.answer_id)).toEqual(['1', '2']);
  });

  it('缺少会话身份时保留预览，明确标记全量回答不可用', async () => {
    const api = source();
    api.getUserId.mockResolvedValue('');
    api.request.mockResolvedValue({ data: { questionList: [question], total: 1, hasNext: false } });
    const result = await collectItemQa({ item_id: '123', include_all_answers: true }, api);
    expect(result.questions[0]).toMatchObject({
      answer_coverage: 'unavailable',
      answers: [{ answer_id: '1' }],
    });
    expect(api.request).toHaveBeenCalledOnce();
  });

  it('明确声明还有回答时，继续读取条数不足的页面', async () => {
    const api = source();
    api.request
      .mockResolvedValueOnce({ data: { questionList: [{ ...question, answerCount: 3 }] } })
      .mockResolvedValueOnce({ data: { list: { isEnd: 'n', list: [{ id: '1', title: '标准' }] } } })
      .mockResolvedValueOnce({ data: { list: { isEnd: 'y', list: [
        { id: '2', title: '偏小' }, { id: '3', title: '正常' },
      ] } } });
    const result = await collectItemQa({ item_id: '123', include_all_answers: true }, api);
    expect(result.questions[0].answer_coverage).toBe('complete');
    expect(result.questions[0].answers.map(answer => answer.answer_id)).toEqual(['1', '2', '3']);
  });

  it('分页标记缺失时使用已知总数继续读取问题和回答', async () => {
    const api = source();
    api.request
      .mockResolvedValueOnce({ data: { total: 11, questionList: Array.from({ length: 10 }, (_, index) => ({
        ...question, questionId: String(index + 1), answerCount: 0, topAnswerList: [],
      })) } })
      .mockResolvedValueOnce({ data: { total: 11, questionList: [{ ...question, questionId: '11', answerCount: 3 }] } })
      .mockResolvedValueOnce({ data: { list: { list: [{ id: '2', title: '偏小' }] } } })
      .mockResolvedValueOnce({ data: { list: { list: [{ id: '3', title: '正常' }] } } });
    const result = await collectItemQa({ item_id: '123', include_all_answers: true }, api);
    expect(result).toMatchObject({ fetched_count: 11, has_next: false, stop_reason: 'end' });
    expect(result.questions[10]).toMatchObject({ answer_coverage: 'complete' });
  });

  it('将无 ID 的置顶回答与后续同一回答归并，保留部分状态', async () => {
    const api = source();
    api.request
      .mockResolvedValueOnce({ data: { questionList: [{ ...question, answerCount: 3,
        topAnswerList: [...question.topAnswerList, { answerTitle: '偏小' }],
      }] } })
      .mockResolvedValueOnce({ data: { list: { isEnd: 'y', list: [{ id: '2', title: '偏小' }] } } });
    const result = await collectItemQa({ item_id: '123', include_all_answers: true }, api);
    expect(result.questions[0].answer_coverage).toBe('partial');
    expect(result.questions[0].answers.map(answer => answer.answer_id)).toEqual(['1', '2']);
  });

  it('缺少平台回答总数时不把短页误报为已覆盖全部回答', async () => {
    const api = source();
    api.request
      .mockResolvedValueOnce({ data: { questionList: [{ ...question, answerCount: undefined }] } })
      .mockResolvedValueOnce({ data: { list: { list: [{ id: '2', title: '偏小' }] } } });
    const result = await collectItemQa({ item_id: '123', include_all_answers: true }, api);
    expect(result.questions[0].answer_coverage).toBe('partial');
    expect(result.questions[0].answers).toHaveLength(2);
    expect(result.questions[0]).not.toHaveProperty('answerCountKnown');
  });

  it('展开回答时保留置顶字段和平台原报条数', async () => {
    const api = source();
    api.request.mockResolvedValueOnce({ data: { questionList: [{ ...question, answerCount: 1, topAnswerList: [
      { ...question.topAnswerList[0], answerUserInfo: { userNick: '测试', userLogo: 'avatar' }, sku: '蓝', gmtCreateStr: '昨天' },
      { answerId: '2', answerTitle: '偏小' },
    ] }] } });
    api.request.mockResolvedValueOnce({ data: { list: { isEnd: 'y', list: [{ id: '1', title: '标准' }] } } });
    const result = await collectItemQa({ item_id: '123', include_all_answers: true }, api);
    expect(result.questions[0]).toMatchObject({ answer_count: 1, answer_coverage: 'partial' });
    expect(result.questions[0].answers[0]).toMatchObject({ user_nick: '测试', user_logo: 'avatar', sku: '蓝', publish_time: '昨天' });
  });

  it('十页限额后返回可续读页码，使第十一页也能取得', async () => {
    const api = source();
    const preview = { data: { questionList: [{ ...question, answerCount: 201 }] } };
    api.request.mockResolvedValueOnce(preview);
    for (let page = 0; page < 10; page++) {
      api.request.mockResolvedValueOnce({ data: { list: { isEnd: 'n', list: Array.from({ length: 20 }, (_, index) => ({
        id: String(page * 20 + index + 1), title: '回答',
      })) } } });
    }
    const params = { item_id: '123', include_all_answers: true };
    const first = await collectItemQa(params, api);
    expect(first.questions[0]).toMatchObject({ answer_coverage: 'partial', answer_next_page: 11 });
    expect(first.questions[0].answers).toHaveLength(200);
    api.request.mockResolvedValueOnce(preview)
      .mockResolvedValueOnce({ data: { list: { isEnd: 'y', list: [{ id: '201', title: '最后一条' }] } } });
    const next = await collectItemQa({ ...params, answer_page: 11 }, api);
    expect(next.questions[0].answer_next_page).toBeNull();
    expect(next.questions[0].answers.map(answer => answer.answer_id)).toContain('201');
    expect(JSON.parse(api.request.mock.calls.at(-1)?.[2].params).pageNum).toBe(11);
  });

  it('答复预算耗尽时保留已得数据并标记尚未开始的回答页', async () => {
    const api = source();
    let elapsed = 0;
    api.delay.mockImplementation(async () => { elapsed += 20_000; });
    api.request.mockResolvedValueOnce({ data: { questionList: [
      { ...question, answerCount: 2 }, { ...question, questionId: 'q2', answerCount: 2 },
    ] } }).mockResolvedValueOnce({ data: { list: { isEnd: 'y', list: [{ id: '2', title: '偏小' }] } } });
    const result = await collectItemQa({ item_id: '123', include_all_answers: true }, { ...api, now: () => elapsed });
    expect(result.questions[0]).toMatchObject({ answer_coverage: 'complete', answer_next_page: null });
    expect(result.questions[1]).toMatchObject({ answer_coverage: 'partial', answer_next_page: 1 });
    expect(api.request).toHaveBeenCalledTimes(2);
    api.request.mockResolvedValueOnce({ data: { questionList: [
      { ...question, answerCount: 2 }, { ...question, questionId: 'q2', answerCount: 2 },
    ] } }).mockResolvedValueOnce({ data: { list: { isEnd: 'y', list: [{ id: '2', title: '正常' }] } } });
    const resumed = await collectItemQa({ item_id: '123', include_all_answers: true, answer_question_id: 'q2', answer_page: 1 },
      { ...api, now: () => elapsed });
    expect(resumed.questions[0].answer_coverage).toBe('preview');
    expect(resumed.questions[1]).toMatchObject({ answer_coverage: 'complete', answer_next_page: null });
    expect(api.request.mock.calls.at(-1)?.[2].id).toBe('q2');
  });

  it('空列表前校验商品存在', async () => {
    const api = source();
    api.request.mockResolvedValue({ data: { questionList: [], total: 0, hasNext: false } });
    await expect(collectItemQa({ item_id: '123' }, api)).resolves.toMatchObject({
      questions: [], stop_reason: 'empty_page',
    });
    expect(api.verifyItem).toHaveBeenCalledWith('123');
    expect(api.getUserId).not.toHaveBeenCalled();
  });
});
