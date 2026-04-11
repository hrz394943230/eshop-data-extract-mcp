import { describe, it, expect } from 'vitest';
import { diagnose } from '../diagnosis/diagnose.js';
import type { PlanItem } from '../api/types.js';

function makePlan(overrides: Partial<PlanItem> = {}): PlanItem {
  return {
    name: '测试计划',
    spend: '100.00',
    roi: '2.00',
    totalGmv: '200.00',
    clicks: '50',
    impressions: '1000',
    convRate: '5.00%',
    ctr: '5.00%',
    cpc: '2.00',
    cart: '10',
    orders: '5',
    itemId: '',
    planId: '1001',
    spendVal: 100,
    roiVal: 2,
    gmvVal: 200,
    parsed: { product: '测试计划', plan: '测试计划', group: '' },
    ...overrides,
  };
}

describe('diagnose', () => {
  it('ROI 高于基准归入 above', () => {
    const plans = [makePlan({ roi: '5.00', spend: '100.00' })];
    const result = diagnose(plans, 3.0);
    expect(result.above).toHaveLength(1);
    expect(result.below).toHaveLength(0);
    expect(result.noReturn).toHaveLength(0);
    expect(result.zeroSpend).toHaveLength(0);
  });

  it('0 < ROI <= 基准归入 below', () => {
    const plans = [makePlan({ roi: '2.00', spend: '100.00' })];
    const result = diagnose(plans, 3.0);
    expect(result.below).toHaveLength(1);
    expect(result.above).toHaveLength(0);
  });

  it('ROI 等于基准归入 below（不是 above）', () => {
    const plans = [makePlan({ roi: '3.00', spend: '100.00' })];
    const result = diagnose(plans, 3.0);
    expect(result.below).toHaveLength(1);
    expect(result.above).toHaveLength(0);
  });

  it('ROI=0 且有花费归入 noReturn', () => {
    const plans = [makePlan({ roi: '0.00', spend: '50.00' })];
    const result = diagnose(plans, 3.0);
    expect(result.noReturn).toHaveLength(1);
    expect(result.above).toHaveLength(0);
    expect(result.below).toHaveLength(0);
  });

  it('花费=0 归入 zeroSpend', () => {
    const plans = [makePlan({ spend: '0.00', roi: '0.00' })];
    const result = diagnose(plans, 3.0);
    expect(result.zeroSpend).toHaveLength(1);
    expect(result.noReturn).toHaveLength(0);
  });

  it('above 按 ROI 降序排列', () => {
    const plans = [
      makePlan({ roi: '5.00', spend: '10.00', planId: 'a' }),
      makePlan({ roi: '8.00', spend: '10.00', planId: 'b' }),
      makePlan({ roi: '6.00', spend: '10.00', planId: 'c' }),
    ];
    const result = diagnose(plans, 3.0);
    expect(result.above.map((p) => p.roiVal)).toEqual([8, 6, 5]);
  });

  it('below 按 ROI 升序排列', () => {
    const plans = [
      makePlan({ roi: '2.50', spend: '10.00', planId: 'a' }),
      makePlan({ roi: '1.00', spend: '10.00', planId: 'b' }),
      makePlan({ roi: '2.00', spend: '10.00', planId: 'c' }),
    ];
    const result = diagnose(plans, 3.0);
    expect(result.below.map((p) => p.roiVal)).toEqual([1, 2, 2.5]);
  });

  it('noReturn 按花费降序排列', () => {
    const plans = [
      makePlan({ roi: '0', spend: '30.00', planId: 'a' }),
      makePlan({ roi: '0', spend: '100.00', planId: 'b' }),
      makePlan({ roi: '0', spend: '50.00', planId: 'c' }),
    ];
    const result = diagnose(plans, 3.0);
    expect(result.noReturn.map((p) => p.spendVal)).toEqual([100, 50, 30]);
  });

  it('totalSpend 只统计有花费的计划（不含 zeroSpend）', () => {
    const plans = [
      makePlan({ roi: '5.00', spend: '100.00' }),
      makePlan({ roi: '1.00', spend: '50.00' }),
      makePlan({ roi: '0', spend: '30.00' }),
      makePlan({ spend: '0.00', roi: '0.00' }),
    ];
    const result = diagnose(plans, 3.0);
    expect(result.totalSpend).toBe(180); // 100 + 50 + 30
  });

  it('benchmarkRoi 被正确传递', () => {
    const result = diagnose([], 4.5);
    expect(result.benchmarkRoi).toBe(4.5);
  });

  it('空计划列表', () => {
    const result = diagnose([], 3.0);
    expect(result.above).toHaveLength(0);
    expect(result.below).toHaveLength(0);
    expect(result.noReturn).toHaveLength(0);
    expect(result.zeroSpend).toHaveLength(0);
    expect(result.totalSpend).toBe(0);
  });

  it('混合场景完整分类', () => {
    const plans = [
      makePlan({ roi: '10.00', spend: '200.00', planId: '1' }),  // above
      makePlan({ roi: '5.50', spend: '100.00', planId: '2' }),   // above
      makePlan({ roi: '3.00', spend: '80.00', planId: '3' }),    // below
      makePlan({ roi: '1.00', spend: '50.00', planId: '4' }),    // below
      makePlan({ roi: '0', spend: '120.00', planId: '5' }),      // noReturn
      makePlan({ spend: '0.00', roi: '0.00', planId: '6' }),     // zeroSpend
    ];
    const result = diagnose(plans, 5.0);
    expect(result.above).toHaveLength(2);
    expect(result.below).toHaveLength(2);
    expect(result.noReturn).toHaveLength(1);
    expect(result.zeroSpend).toHaveLength(1);
    expect(result.totalSpend).toBe(550); // 200+100+80+50+120
  });
});
