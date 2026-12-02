import { z } from 'zod';
import { readCurrentPddDashboard, readPddDashboardCount, readPddDashboardRate, readPddDashboardUpdatedAt } from './pdd-shop-dashboard.js';
import { pddMoneyFen, type CleanPddText } from './pdd-shop-values.js';
import { readReportPeriod, reportPeriodLabels } from './report-period.js';
import type { PageIdentity, PageProbe } from './page-session.js';

const realtimeLabels = {
  shop_visitors: ['店铺访客数'],
  shop_views: ['店铺浏览量'],
  product_visitors: ['商品访客数'],
  product_views: ['商品浏览量'],
};
const historyLabels = {
  shop_visitors: ['访客数','店铺访客数'],
  shop_views: ['浏览量','店铺浏览量'],
  product_visitors: ['商品访客数'],
  product_views: ['商品浏览量'],
  formed_buyers: ['成团买家数'],
  formed_orders: ['成团订单数'],
  formed_amount_fen: ['成团金额'],
  payment_conversion_rate: ['支付转化率'],
  payment_per_buyer_fen: ['支付客单价'],
  formed_value_per_visitor_fen: ['成团UV价值'],
};

const nonnegative = z.int().nonnegative().nullable();
const counts = {
  shop_visitors: nonnegative,
  shop_views: nonnegative,
  product_visitors: nonnegative,
  product_views: nonnegative,
};
export const pddShopTrafficOutput = z.strictObject({
  status: z.enum(['results','unrecognized']),
  realtime: z.strictObject({...counts,updated_at_text:z.string().nullable()}).nullable(),
  history: z.strictObject({
    ...counts,
    period_text: z.string().nullable(),
    start_date: z.iso.date().nullable(),
    end_date: z.iso.date().nullable(),
    formed_buyers: nonnegative,
    formed_orders: nonnegative,
    formed_amount_fen: nonnegative,
    payment_conversion_rate: z.number().min(0).max(1).nullable(),
    payment_per_buyer_fen: nonnegative,
    formed_value_per_visitor_fen: nonnegative,
  }).nullable(),
});

function trafficCounts(values: Record<string,string>) {
  return {
    shop_visitors: readPddDashboardCount(values.shop_visitors),
    shop_views: readPddDashboardCount(values.shop_views,'views'),
    product_visitors: readPddDashboardCount(values.product_visitors),
    product_views: readPddDashboardCount(values.product_views,'views'),
  };
}

export async function readPddShopCurrentTraffic(page: PageProbe, identity: PageIdentity, clean: CleanPddText) {
  const {realtime,history} = await readCurrentPddDashboard(page,identity,clean,{
    heading:'流量数据',
    activeTab:'流量看板',
    realtime:{heading:'实时数据',labels:realtimeLabels,context:['更新时间']},
    history:{heading:'统计时间',labels:historyLabels,context:reportPeriodLabels},
  });
  function money(display: string | undefined) {
    const cents = pddMoneyFen(display ?? '',clean);
    return cents !== null && cents >= 0 ? cents : null;
  }
  return pddShopTrafficOutput.parse({
    status: realtime || history ? 'results' : 'unrecognized',
    realtime: realtime && {...trafficCounts(realtime.values),updated_at_text:readPddDashboardUpdatedAt(realtime.context['更新时间'])},
    history: history && {
      ...trafficCounts(history.values),
      ...readReportPeriod(history.context),
      formed_buyers: readPddDashboardCount(history.values.formed_buyers),
      formed_orders: readPddDashboardCount(history.values.formed_orders,'orders'),
      formed_amount_fen: money(history.values.formed_amount_fen),
      payment_conversion_rate: readPddDashboardRate(history.values.payment_conversion_rate),
      payment_per_buyer_fen: money(history.values.payment_per_buyer_fen),
      formed_value_per_visitor_fen: money(history.values.formed_value_per_visitor_fen),
    },
  });
}
