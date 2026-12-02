// These functions run in the same page probe as the common advertiser check and request wrapper.
export const pddAdsAdditionalBrowser = String.raw`
    const declaresShop = value => record(value) && (value.mallId != null || value.shopId != null);
    function goodsPromotionFields(detail) {
      const deleted = detail?.isDeleted;
      return {promotion_name:visible(detail?.adName),goods_id:identifier(detail?.goodsId),goods_name:visible(detail?.goodsName),
        group_price:money(detail?.minOnSaleGroupPrice),
        deleted:[1,'1'].includes(deleted) ? true : [0,'0'].includes(deleted) ? false : null};
    }
    function freshGoodsPromotionFields(data, ad) {
      const detail = data?.externalFieldValues;
      if (!record(detail) || (!declaresShop(data) && !declaresShop(detail)) || identifier(detail.adId ?? data.adId) !== ad) return {};
      return Object.fromEntries(Object.entries(goodsPromotionFields(detail)).filter(([,value]) => value !== null));
    }
    function detailSelection(scope) {
      const query = new URL(href).searchParams;
      const ids = query.getAll('adId');
      const promotionId = ids.length === 1 ? identifier(ids[0]) : null;
      if (!promotionId) return { state: 'invalid' };
      const models = [...new Set(scope.visited.map(name => scope.store.getModel(name)).filter(model =>
        model?.commonApi === scope.api && typeof model.getUnit === 'function' && typeof model.downLoadReport === 'function'))];
      if (models.length !== 1) return { state: 'unverified' };
      const report = models[0];
      if (!matchesShop(report,scope.shop) || !matchesShop(report.adInfo,scope.shop)) return {state:'mismatch'};
      const loadedId = identifier(report.adInfo?.adId);
      if ((identifier(report.adId) && identifier(report.adId) !== promotionId) || (loadedId && loadedId !== promotionId)) {
        return { state: 'mismatch' };
      }
      if (identifier(report.adId) !== promotionId || loadedId !== promotionId) return { state: 'unverified' };
      const { state, startDate, endDate } = reportDates(scope, report);
      if (state !== 'ready') return { state };
      const scenesMode = report.scenesMode;
      const routeScene = query.getAll('scenesMode');
      if (![1,3].includes(scenesMode) || routeScene.length !== 1 || optionalCode(routeScene[0]) !== scenesMode) return { state: 'invalid' };
      const config = scope.visited.includes('ReportConfigStore') ? scope.store.getModel('ReportConfigStore') : null;
      if (config?.fetchReportConfigLoaded !== true || config.fetchReportConfigError === true) return { state: 'failure' };
      const detailColumns = config.getConfig?.({businessType:9, dimensionType:2, blockType:7, scenesMode});
      if (!Array.isArray(detailColumns) || !detailColumns.length ||
          !detailColumns.every(column => typeof column?.key === 'string' && column.key)) return { state: 'failure' };
      return { state: 'ready', body: { clientType: 1, entityId: report.adId, queryDimensionType: 2,
        reportPromotionType: 9, blockTypes: [7], startDate, endDate, endDayHour: endDate === today ? now.getUTCHours() : 23,
        ...(scenesMode ? {scenesModes:[scenesMode]} : {}), ...(endDate === today ? {returnLastUpdateTime:true} : {}) },
        filters: { scenes_mode: scenesMode }, columns: detailColumns.map(column => column.key),
        hourlyColumns: detailColumns.filter(column => !column.disableHourlyReport).map(column => column.key),
        promotion: { promotion_id:loadedId, ...goodsPromotionFields(declaresShop(report.adInfo) ? report.adInfo : null) } };
    }
    function money(value) {
      const raw = record(value) ? value.value : value;
      const formatted = typeof raw === 'string' ? raw : Number.isFinite(raw) && Math.abs(raw) <= Number.MAX_SAFE_INTEGER ? String(raw) : '';
      return decimal.test(formatted) ? formatted : null;
    }
    function amountFilter(value) {
      if (value == null || value === '') return null;
      const exact = money(value);
      if (!exact || !/^\d{1,20}(?:\.\d{1,20})?$/.test(exact)) throw new Error('Invalid amount filter');
      const [whole, fraction = ''] = exact.split('.');
      return { value: whole + '.' + fraction.padEnd(2, '0'), unitCode: 1 };
    }
    function accountReportModel(scope, viewClass, loader, mallFilter) {
      const roots = [...document.querySelectorAll('[data-testid="ReportTabPanel"] [class*="' + viewClass + '"]')]
        .filter(node => node.getClientRects().length && [...node.classList].some(name => name.startsWith(viewClass)));
      if (roots.length !== 1) return { state: 'unsupported' };
      if (!scope.visited.includes('PageAccountReport')) return { state: 'unverified' };
      const model = scope.store.getModel('PageAccountReport');
      if (model?.commonApi !== scope.api || typeof model[loader] !== 'function') return { state: 'unverified' };
      if (!Array.isArray(model[mallFilter]) || model[mallFilter].length) return { state: 'mismatch' };
      return { state: 'ready', model };
    }
    function dailyLedgerSelection(scope) {
      const { state, model } = accountReportModel(scope, 'DailyNormalFilter_filterWrapper__', 'getDailyList', 'entrustedMallIds');
      if (state !== 'ready') return { state };
      if (!Array.isArray(model.dailyReportDateArrs) || model.dailyReportDateArrs.length !== 2) return { state: 'invalid' };
      const [startDate, endDate] = model.dailyReportDateArrs.map(value => value?.format?.('YYYY-MM-DD'));
      if (!dateOnly(startDate) || !dateOnly(endDate) || startDate < '2024-01-01' || startDate > endDate) return { state: 'invalid' };
      if (endDate > today) return { state: 'future' };
      const pageNumber = options.page ?? model.dailyPageNumber;
      const pageSize = options.page_size ?? model.dailyPageSize;
      const sortBy = model.createTimeSortBy;
      const flowType = model.flowType ?? 3;
      const fundType = model.fundType ?? undefined;
      if (!validPaging(pageNumber, pageSize) || ![0,1].includes(sortBy) || ![1,2,3,4,5,6,7,8,9].includes(flowType) ||
          (fundType !== undefined && optionalCode(fundType) === null)) return { state: 'invalid' };
      let amountMin, amountMax;
      try { amountMin = amountFilter(model.amountMin); amountMax = amountFilter(model.amountMax); }
      catch { return { state: 'invalid' }; }
      if (amountMin && amountMax && Number(amountMax.value) < Number(amountMin.value)) [amountMin, amountMax] = [amountMax, amountMin];
      return { state: 'ready', body: { startDate, endDate, sortBy, flowType, fundType, pageSize, pageNumber,
        ...(amountMin ? {amountMin} : {}), ...(amountMax ? {amountMax} : {}) }, filters: {
        flow_type: flowType, fund_type: optionalCode(fundType), amount_min: amountMin?.value ?? null,
        amount_max: amountMax?.value ?? null, sort_direction: sortBy === 1 ? 'asc' : 'desc' } };
    }
    function ledgerPage(data, { pageNumber, pageSize }, scope) {
      const total = optionalCode(data.total);
      if (total === null) return { state: 'failure' };
      const expectedRows = Math.min(pageSize, Math.max(0, total - (pageNumber - 1) * pageSize));
      const entries = data.result ?? (expectedRows === 0 ? [] : null);
      if (!Array.isArray(entries) || entries.length !== expectedRows || !entries.every(record)) return { state: 'failure' };
      if (entries.some(row => !matchesShop(row,scope.shop) ||
          (row.entrustedInvoices != null && (!Array.isArray(row.entrustedInvoices) || row.entrustedInvoices.length)))) return { state: 'mismatch' };
      const pagination = { page:pageNumber, page_size:pageSize, total_rows:total, has_next:pageNumber * pageSize < total };
      return { state: 'ready', entries, pagination };
    }
    function dailyLedgerResult(data, before, scope) {
      const { state, entries, pagination } = ledgerPage(data, before.body, scope);
      if (state !== 'ready') return { state };
      const rows = entries.map(row => {
        const flowType = optionalCode(row.flowType);
        const magnitude = money(row.amountForHttp)?.replace(/^-/, '') ?? null;
        // The daily table applies the direction from the flow type to the amount.
        const sign = [1,4,9].includes(flowType) ? '' : '-';
        return {
          transaction_id: identifier(row.transactionId) ?? (typeof row.transactionId === 'string' &&
            /^[A-Za-z0-9_-]{1,128}$/.test(row.transactionId) ? row.transactionId : null),
          created_at: Number.isSafeInteger(row.createTime) ? String(row.createTime) : visible(row.createTime),
          flow_type: flowType, fund_type: optionalCode(row.toAdvertiserFundType),
          included: typeof row.included === 'boolean' ? row.included : null,
          amount: flowType === null || magnitude === null ? null : sign + magnitude,
          balance: money(row.balanceForHttp), description: visible(row.summary),
        };
      });
      const summary = record(data.summary) ? {
        income_amount: money(data.summary.incomeAmount), income_count: optionalCode(data.summary.incomeCount),
        spend_amount: money(data.summary.spendAmount), spend_count: optionalCode(data.summary.spendCount),
        refund_amount: money(data.summary.refundAmount), refund_count: optionalCode(data.summary.refundCount),
        refund_recharge_amount: money(data.summary.refundRechargeAmount), refund_recharge_count: optionalCode(data.summary.refundRechargeCount),
      } : null;
      return { state: 'ok', shop: scope.shop, account: scope.operator, shop_name: scope.shopName,
        start_date:before.body.startDate, end_date:before.body.endDate, ...pagination,
        filters: before.filters, rows, summary };
    }
    function monthlyLedgerSelection(scope) {
      const { state, model } = accountReportModel(scope, 'MonthNormalTable_wrapper__', 'getMonthList', 'monthEntrustedMallIds');
      if (state !== 'ready') return { state };
      const pageNumber = options.page ?? model.monthPageNumber;
      const pageSize = options.page_size ?? model.monthPageSize;
      return validPaging(pageNumber, pageSize) ? { state: 'ready', body: { pageNumber, pageSize } } : { state: 'invalid' };
    }
    function billingMonth(value) {
      const zoned = typeof value === 'string' &&
        /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d(?:\.\d{1,9})?)?(?:Z|[+-]\d\d:?\d\d)$/i.test(value);
      const stamp = Number.isSafeInteger(value) && value >= 1e11 ? value : zoned && dateOnly(value.slice(0,10)) ? Date.parse(value) : null;
      if (Number.isFinite(stamp)) {
        const local = new Date(stamp + 8 * 3600_000);
        return Number.isFinite(local.getTime()) ? local.toISOString().slice(0,7) : null;
      }
      const parts = typeof value === 'string' ? /^([1-9]\d{3})([-/]?)(0[1-9]|1[0-2])(?:\2(\d\d)(?:[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?)?)?$/.exec(value) : null;
      if (!parts) return null;
      const month = parts[1] + '-' + parts[3];
      return !parts[4] || dateOnly(month + '-' + parts[4]) ? month : null;
    }
    function monthlyLedgerResult(data, before, scope) {
      const { state, entries, pagination } = ledgerPage(data, before.body, scope);
      if (state !== 'ready') return { state };
      const months = entries.map(row => billingMonth(row.date));
      if (months.some(month => !month || month > today.slice(0,7)) || new Set(months).size !== months.length) return { state: 'failure' };
      const funds = [
        ['cash','cashBalance','lastMonthCashBalance','cashIncome','cashSpend'],
        ['red_packet','redPacketBalance','lastMonthRedPacketBalance','redPacketIncome','redPacketSpend'],
        ['token','tokenBalance','lastMonthTokenBalance','tokenIncome','tokenSpend'],
        ['brand_red_packet','brandRedPacketBalance','lastMonthBrandRedPacketBalance','brandRedPacketIncome','brandRedPacketSpend'],
      ];
      const rows = entries.map((row, index) => {
        const fundRows = funds.flatMap(([fund_type, balance, opening, income, spend]) => {
          const amounts = { closing_balance:money(row[balance]), opening_balance:money(row[opening]),
            income:money(row[income]), spend:money(row[spend]),
            expired_red_packet_amount:fund_type === 'red_packet' ? money(row.redPacketExpiredAmount) : null };
          return Object.values(amounts).some(amount => amount !== null) ? [{ fund_type, ...amounts }] : [];
        });
        return { month:months[index], closing_balance:money(row.balance), opening_balance:money(row.lastMonthBalance),
          income:money(row.income), spend:money(row.sumSpend), refund_marked:row.refund == null ? null : Boolean(row.refund),
          funds:fundRows };
      });
      return { state: 'ok', shop: scope.shop, account: scope.operator, shop_name: scope.shopName, ...pagination, rows };
    }
`;
