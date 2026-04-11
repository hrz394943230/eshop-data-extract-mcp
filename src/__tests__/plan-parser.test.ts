import { describe, it, expect } from 'vitest';
import { cleanPlanName, parsePlanName } from '../diagnosis/plan-parser.js';

describe('cleanPlanName', () => {
  it('去除单个状态后缀', () => {
    expect(cleanPlanName('我的计划学习期')).toBe('我的计划');
    expect(cleanPlanName('测试计划审核中')).toBe('测试计划');
    expect(cleanPlanName('推广计划已删除')).toBe('推广计划');
  });

  it('去除多个状态后缀', () => {
    expect(cleanPlanName('我的计划学习期出价探索中')).toBe('我的计划');
  });

  it('去除预算撞线相关后缀', () => {
    expect(cleanPlanName('爆款推广预算撞线')).toBe('爆款推广');
    expect(cleanPlanName('新品推广频繁撞线预警')).toBe('新品推广');
  });

  it('去除效果波动期和数据稳定期', () => {
    expect(cleanPlanName('计划A效果波动期')).toBe('计划A');
    expect(cleanPlanName('计划B数据稳定期')).toBe('计划B');
  });

  it('无后缀时原样返回', () => {
    expect(cleanPlanName('正常计划名称')).toBe('正常计划名称');
  });

  it('空字符串', () => {
    expect(cleanPlanName('')).toBe('');
  });

  it('后缀在中间不影响', () => {
    // 后缀在中间会被去除（replace 不限位置）
    expect(cleanPlanName('学习期计划')).toBe('计划');
  });
});

describe('parsePlanName', () => {
  it('解析标准格式：计划 + 计划组', () => {
    const result = parsePlanName('平台推荐 计划：我的商品 计划组：高价值人群');
    expect(result.product).toBe('我的商品');
    expect(result.plan).toBe('我的商品_高价值人群');
    expect(result.group).toBe('高价值人群');
  });

  it('只有计划没有计划组', () => {
    const result = parsePlanName('平台推荐 计划：我的商品');
    expect(result.product).toBe('我的商品');
    expect(result.plan).toBe('我的商品');
    expect(result.group).toBe('');
  });

  it('使用冒号(:)而非中文冒号', () => {
    const result = parsePlanName('平台推荐 计划:商品A 计划组:人群B');
    expect(result.product).toBe('商品A');
    expect(result.plan).toBe('商品A_人群B');
    expect(result.group).toBe('人群B');
  });

  it('无法解析时使用原名', () => {
    const result = parsePlanName('简单计划名');
    expect(result.product).toBe('简单计划名');
    expect(result.plan).toBe('简单计划名');
    expect(result.group).toBe('');
  });

  it('空字符串', () => {
    const result = parsePlanName('');
    expect(result.product).toBe('');
    expect(result.plan).toBe('');
    expect(result.group).toBe('');
  });
});
