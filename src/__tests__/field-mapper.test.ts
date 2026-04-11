import { describe, it, expect } from 'vitest';
import { mapCampaignToPlanItem } from '../diagnosis/field-mapper.js';
import type { CampaignItem } from '../api/types.js';

describe('mapCampaignToPlanItem', () => {
  it('正确映射所有字段', () => {
    const campaign: CampaignItem = {
      campaignId: '12345',
      campaignName: '平台推荐 计划：爆款商品 计划组：高价值人群',
      reportInfoList: [
        {
          charge: '150.50',
          roi: '3.25',
          alipayInshopAmt: '489.13',
          click: '200',
          adPv: '5000',
          ctr: '0.04',
          cvr: '0.025',
          ecpc: '0.75',
          cartInshopNum: '30',
          alipayInshopNum: '8',
        },
      ],
    };

    const result = mapCampaignToPlanItem(campaign);

    expect(result.planId).toBe('12345');
    expect(result.name).toBe('平台推荐 计划：爆款商品 计划组：高价值人群');
    expect(result.spend).toBe('150.50');
    expect(result.roi).toBe('3.25');
    expect(result.totalGmv).toBe('489.13');
    expect(result.clicks).toBe('200');
    expect(result.impressions).toBe('5000');
    expect(result.ctr).toBe('4.00%');
    expect(result.convRate).toBe('2.50%');
    expect(result.cpc).toBe('0.75');
    expect(result.cart).toBe('30');
    expect(result.orders).toBe('8');
    expect(result.parsed.product).toBe('爆款商品');
    expect(result.parsed.group).toBe('高价值人群');
  });

  it('无 reportInfoList 时使用默认值', () => {
    const campaign: CampaignItem = {
      campaignId: '99',
      campaignName: '空数据计划',
    };

    const result = mapCampaignToPlanItem(campaign);

    expect(result.spend).toBe('0.00');
    expect(result.roi).toBe('0.00');
    expect(result.totalGmv).toBe('0.00');
    expect(result.clicks).toBe('0');
    expect(result.impressions).toBe('0');
    expect(result.ctr).toBe('0.00%');
    expect(result.convRate).toBe('0.00%');
    expect(result.cpc).toBe('0.00');
    expect(result.cart).toBe('0');
    expect(result.orders).toBe('0');
  });

  it('清洗带状态后缀的计划名', () => {
    const campaign: CampaignItem = {
      campaignId: '100',
      campaignName: '我的推广计划学习期',
      reportInfoList: [{ charge: '10' }],
    };

    const result = mapCampaignToPlanItem(campaign);
    expect(result.name).toBe('我的推广计划');
  });

  it('百分比字段正确转换 (×100 + %)', () => {
    const campaign: CampaignItem = {
      campaignId: '101',
      campaignName: '测试',
      reportInfoList: [{ ctr: '0.1234', cvr: '0.0567' }],
    };

    const result = mapCampaignToPlanItem(campaign);
    expect(result.ctr).toBe('12.34%');
    expect(result.convRate).toBe('5.67%');
  });

  it('campaignId 为数字类型时转为字符串', () => {
    const campaign: CampaignItem = {
      campaignId: 77788 as any,
      campaignName: '数字ID',
    };

    const result = mapCampaignToPlanItem(campaign);
    expect(result.planId).toBe('77788');
  });

  it('spendVal / roiVal / gmvVal 计算正确', () => {
    const campaign: CampaignItem = {
      campaignId: '200',
      campaignName: '测试',
      reportInfoList: [{ charge: '55.55', roi: '2.33', alipayInshopAmt: '129.43' }],
    };

    const result = mapCampaignToPlanItem(campaign);
    expect(result.spendVal).toBe(55.55);
    expect(result.roiVal).toBe(2.33);
    expect(result.gmvVal).toBe(129.43);
  });
});
