import { describe, it, expect } from 'vitest';
import {
  bucketByOnlineDays,
  BUCKET_DISPLAY_NAMES,
  KEY_METRICS_FIELD_MAP,
  KEY_METRICS_DISPLAY_NAMES,
  PROMO_SCENE_FIELD_MAP,
  PROMO_SCENE_DISPLAY_NAMES,
  CROWD_FIELD_MAP,
  CROWD_DISPLAY_NAMES,
} from './types.js';
import { parseStrategyDiagnose } from './client.js';

describe('bucketByOnlineDays', () => {
  it('0-30 天为新品期', () => {
    expect(bucketByOnlineDays(0)).toBe('new_30d');
    expect(bucketByOnlineDays(1)).toBe('new_30d');
    expect(bucketByOnlineDays(30)).toBe('new_30d');
  });

  it('31-60 天为成长期', () => {
    expect(bucketByOnlineDays(31)).toBe('growth_30_60d');
    expect(bucketByOnlineDays(45)).toBe('growth_30_60d');
    expect(bucketByOnlineDays(60)).toBe('growth_30_60d');
  });

  it('61+ 天为成熟期', () => {
    expect(bucketByOnlineDays(61)).toBe('mature_60d_plus');
    expect(bucketByOnlineDays(365)).toBe('mature_60d_plus');
    expect(bucketByOnlineDays(2000)).toBe('mature_60d_plus');
  });
});

describe('BUCKET_DISPLAY_NAMES', () => {
  it('每个分桶都有中文显示名', () => {
    expect(BUCKET_DISPLAY_NAMES.new_30d).toContain('新品期');
    expect(BUCKET_DISPLAY_NAMES.growth_30_60d).toContain('成长期');
    expect(BUCKET_DISPLAY_NAMES.mature_60d_plus).toContain('成熟期');
  });
});

describe('KEY_METRICS_FIELD_MAP', () => {
  it('包含 7 个关键指标字段 ID', () => {
    const ids = Object.keys(KEY_METRICS_FIELD_MAP).map(Number);
    expect(ids).toHaveLength(7);
    expect(ids).toContain(6813); // IPV
    expect(ids).toContain(6894); // 推广IPV
    expect(ids).toContain(6893); // 非推广IPV
    expect(ids).toContain(6986); // 成交笔数
    expect(ids).toContain(6896); // 支付转化率
    expect(ids).toContain(6895); // 笔单价
    expect(ids).toContain(6897); // 加购率
  });

  it('英文名不含中文', () => {
    for (const name of Object.values(KEY_METRICS_FIELD_MAP)) {
      expect(/[\u4e00-\u9fff]/.test(name)).toBe(false);
    }
  });
});

describe('PROMO_SCENE_FIELD_MAP', () => {
  it('包含 6 个推广场景字段 ID', () => {
    const ids = Object.keys(PROMO_SCENE_FIELD_MAP).map(Number);
    expect(ids).toHaveLength(6);
    expect(ids).toContain(6911); // 展现量 → impressions
    expect(ids).toContain(6985); // 点击量 → clicks
    expect(ids).toContain(6910); // 点击率 → ctr
    expect(ids).toContain(6909); // 点击成本 → cpc
    expect(ids).toContain(6984); // 直接引导成交金额 → direct_gmv
    expect(ids).toContain(6908); // 直接ROI → direct_roi
  });

  it('DISPLAY_NAMES 与 FIELD_MAP 值一一对应', () => {
    for (const engName of Object.values(PROMO_SCENE_FIELD_MAP)) {
      expect(PROMO_SCENE_DISPLAY_NAMES[engName]).toBeTruthy();
    }
  });
});

describe('CROWD_FIELD_MAP', () => {
  it('包含 4 个人群对比字段 ID', () => {
    const ids = Object.keys(CROWD_FIELD_MAP).map(Number);
    expect(ids).toHaveLength(4);
    expect(ids).toContain(7469); // 人群数
    expect(ids).toContain(7468); // 成交笔数
    expect(ids).toContain(7465); // 支付转化率
    expect(ids).toContain(7464); // 收加率
  });

  it('DISPLAY_NAMES 与 FIELD_MAP 值一一对应', () => {
    for (const engName of Object.values(CROWD_FIELD_MAP)) {
      expect(CROWD_DISPLAY_NAMES[engName]).toBeTruthy();
    }
  });
});

// ═══════════════════════════════════════════════════════
// parseStrategyDiagnose
// ═══════════════════════════════════════════════════════

describe('parseStrategyDiagnose', () => {
  it('解析嵌套 JSON 提取 bidType / promoScene / strategyText', () => {
    const raw = {
      result: [{
        deliverId: 163,
        moduleId: 20,
        strategyCenterId: 500,
        actionData: {
          moduleValues: JSON.stringify({
            view: 'xxx',
            data: {
              strategys: [{
                list: [{ text: '建议增加关键词推广出价' }],
                suggestions: [
                  { title: '建议投放场景', suggestion: '关键词推广' },
                  { title: '优化目标&出价方式', suggestion: '-智能出价' },
                ],
              }],
            },
          }),
        },
      }],
    };

    const parsed = parseStrategyDiagnose(raw as any);
    expect(parsed).not.toBeNull();
    expect(parsed!.deliverId).toBe(163);
    expect(parsed!.promoScene).toBe('关键词推广');
    expect(parsed!.bidType).toBe('-智能出价');
    expect(parsed!.strategyText).toBe('建议增加关键词推广出价');
    expect(parsed!.suggestions).toHaveLength(2);
  });

  it('使用 pidLogDTO.valueMap.moduleValues 作为 fallback', () => {
    const raw = {
      result: [{
        deliverId: 200,
        moduleId: 21,
        strategyCenterId: 600,
        pidLogDTO: {
          valueMap: {
            moduleValues: JSON.stringify({
              data: {
                strategys: [{
                  list: [{ text: 'fallback text' }],
                  suggestions: [
                    { title: '建议投放场景', suggestion: '全站推广' },
                  ],
                }],
              },
            }),
          },
        },
      }],
    };

    const parsed = parseStrategyDiagnose(raw as any);
    expect(parsed).not.toBeNull();
    expect(parsed!.strategyText).toBe('fallback text');
    expect(parsed!.promoScene).toBe('全站推广');
  });

  it('空 result 返回 null', () => {
    const parsed = parseStrategyDiagnose({ result: [] });
    expect(parsed).toBeNull();
  });

  it('无效 JSON 返回 null', () => {
    const raw = {
      result: [{
        deliverId: 1,
        moduleId: 1,
        strategyCenterId: 1,
        actionData: { moduleValues: 'not-json' },
      }],
    };
    const parsed = parseStrategyDiagnose(raw as any);
    expect(parsed).toBeNull();
  });

  it('无 strategys 返回 null', () => {
    const raw = {
      result: [{
        deliverId: 1,
        moduleId: 1,
        strategyCenterId: 1,
        actionData: {
          moduleValues: JSON.stringify({ data: {} }),
        },
      }],
    };
    const parsed = parseStrategyDiagnose(raw as any);
    expect(parsed).toBeNull();
  });
});
