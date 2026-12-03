export const detailSourceFields = {
  page: 'jdr_sch_page_last_field_src_rmad',
  id: 'jdr_sch_traffic_cha_detail_value_id',
  keyword: 'jdr_sch_traffic_cha_detail_value_name',
} as const;

export const shangzhiDetailSelection = String.raw`
function selectFlowDetail(state, common, catalog, detail, params, realtime) {
  const sourceFields = ${JSON.stringify(detailSourceFields)};
  const url = new URL(location.href);
  const types = url.searchParams.getAll('flowType');
  const referrals = url.searchParams.getAll('referMenu');
  if (types.length > 1 || referrals.length > 1 || (types[0] != null && !['lastField', 'material'].includes(types[0])) ||
      (referrals[0] != null && referrals[0] !== 'singleProductAnalysis')) return { invalid: true };
  const view = types[0] === 'material' ? 'material' : 'last_field';
  if (detail.view !== view) return { invalid: true };
  const source = common.sourceInfo;
  if (!Array.isArray(source?.SourcePath) || !source.SourcePath.length || source.SourcePath.length > 4 ||
      String(source.SourceLevel) !== String(source.SourcePath.length)) return null;
  const ids = source.SourcePath.map(node => value(node?.value));
  if (ids.some(id => !id) || (view === 'material' && ids.length !== 1)) return { invalid: true };
  const scope = view === 'material' ? { flowMaterialIds: ids } :
    Object.fromEntries(ids.map((id, index) => ['flowSrcId' + (index + 1), id]));
  if (!record(common.sourceParams) || Object.keys(common.sourceParams).length !== Object.keys(scope).length ||
      Object.entries(scope).some(([key, expected]) => JSON.stringify(common.sourceParams[key]) !== JSON.stringify(expected))) {
    return { invalid: true };
  }
  const find = path => catalog.find(node => JSON.stringify(node.path) === JSON.stringify(path));
  const match = view === 'last_field' ? find(ids) : null;
  const otherHome = JSON.stringify(ids) === '["2","2007","0"]' && find(ids.slice(0, -1));
  if (view === 'last_field' && !match && !otherHome) return { invalid: true };
  const referral = referrals[0] === 'singleProductAnalysis';
  const sourceAvailable = view === 'last_field' && (referral || (ids.length > 1 && !ids.includes('2010')));
  const productsAvailable = !referral;
  const isRecommendation = sourceAvailable && ids.includes('2009');
  const recommendation = isRecommendation ? common.subDetailTab : null;
  if (isRecommendation && !['7-1', '7-2', '7-3'].includes(recommendation)) return null;
  const dimension = !sourceAvailable ? null : ids.some(id => ['2001', '2002', '2004', '2006'].includes(id)) ? sourceFields.id :
    ids.includes('2008') ? sourceFields.keyword : recommendation ? (recommendation === '7-3' ? sourceFields.id : 'sku_id') : sourceFields.page;
  const productGroup = state.detailProduct?.productGroupType;
  const context = {
    view, source_path: ids, source_name: match?.name ?? (otherHome ? '首页-其他' : value(source.SourceName)),
    source_available: sourceAvailable, products_available: productsAvailable,
    detail_dimension: dimension, recommendation_mode: recommendation,
    product_group: productsAvailable && ['sku', 'spu'].includes(productGroup) ? productGroup : null,
  };
  if (detail.operation === 'context') return { context, catalog };
  if (detail.operation === 'source' ? !sourceAvailable : !productsAvailable) return { denied: true };
  if (Object.keys(params).some(key => /^(?:flowSrcId\d+|flowMaterialIds|groups|attributes|indicators|pageIndex|pageSize|limit|sortField|sortType|recommendType)$/.test(key))) {
    return { invalid: true };
  }
  const products = detail.operation === 'products';
  const searchOrRecommendation = ids.some(id => id === '2008' || id === '2009');
  const available = detail.metrics.filter(metric => metric.code !== 'visitor_share' &&
    (!realtime || !metric.historical) && (!searchOrRecommendation || metric.code !== 'introduced_units'));
  const sortState = products ? state.detailProduct?.detailTableSort : state.detailSource?.detailTableSort;
  const sortMetric = available.find(metric => metric.field === sortState?.sortField);
  const sort = sortMetric && ['ascend', 'descend'].includes(sortState?.sortOrder)
    ? { field: sortMetric.field, code: sortMetric.code, direction: sortState.sortOrder === 'ascend' ? 'asc' : 'desc' } : null;
  const search = products ? '' : state.detailSource?.filterStringValue;
  if (typeof search !== 'string' || search.length > 12000) return null;
  const chosenGroup = products ? (detail.group ?? context.product_group) : null;
  if (products && !['sku', 'spu'].includes(chosenGroup)) return null;
  const parent = products ? detail.spuId : null;
  const responseFields = ['name', 'sku_id', 'spu_id', 'pro_url', ...Object.values(sourceFields), ...hierarchy, material];
  const groupField = products ? (parent || chosenGroup === 'sku' ? 'sku_id' : 'spu_id') : dimension;
  let size = 1000;
  // The detail page puts view conversion before visitor conversion in both table requests.
  const indicatorOrder = [...available.filter(metric => metric.code !== 'visitor_conversion'),
    ...available.filter(metric => metric.code === 'visitor_conversion')];
  const indicators = indicatorOrder.flatMap(metric => [metric.field, metric.compare, metric.compareValue]);
  const nativeScope = { ...params, ...scope, ...(detail.operation === 'source' && recommendation ? { recommendType: recommendation } : {}) };
  const body = { ...nativeScope, groups: [groupField], attributes: [groupField], indicators,
    sortField: detail.metrics[0].field, sortType: 'desc', pageIndex: 1, pageSize: size, limit: 1000 };
  if (parent) {
    const visible = state.detailProduct;
    const equal = (before, after) => JSON.stringify(before) === JSON.stringify(after);
    // The UI expands a loaded SPU row under the same source, period and filters.
    const previous = record(visible?.params) ? JSON.parse(JSON.stringify(visible.params)) : null;
    const top = JSON.parse(JSON.stringify({ ...body, groups: ['spu_id'], attributes: ['spu_id'] }));
    if (chosenGroup !== 'spu' || visible?.productGroupType !== 'spu' || visible.status !== 'succeeded' || !record(previous) ||
        Object.keys(previous).length !== Object.keys(top).length || Object.entries(top).some(([key, val]) => !equal(previous[key], val)) ||
        !Array.isArray(visible.data) || visible.data.filter(row => value(row?.spu_id) === parent).length !== 1) return { invalid: true };
    size = 100;
    Object.assign(body, { spuIds: [parent], pageSize: size, sortField: sort?.field ?? body.sortField, sortType: sort?.direction ?? body.sortType });
  }
  return { body, context, responseFields, detailResult: { group_field: groupField, parent_spu_id: parent ?? null,
    upstream_limit: size, search, sort, metric_fields: available.map(metric => metric.field) } };
}
`;
