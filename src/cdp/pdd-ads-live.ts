export const liveMetricKey = /^[A-Za-z][A-Za-z0-9_.]{0,79}$/;

// Evaluated alongside the existing Pinduoduo advertiser and Cookie scope checks.
export const pddAdsLiveBrowser = String.raw`
    const liveMetricKey = ${liveMetricKey};
    function liveColumns(scope, dimensionType, blockType) {
      const config = scope.visited.includes('ReportConfigStore') ? scope.store.getModel('ReportConfigStore') : null;
      const rawColumns = config?.fetchReportConfigLoaded === true && config.fetchReportConfigError !== true ?
        config.getConfig?.({businessType:5, dimensionType, blockType}) : null;
      if (!Array.isArray(rawColumns) || !rawColumns.length || rawColumns.length > 200 ||
          !rawColumns.every(column => typeof column?.key === 'string' && liveMetricKey.test(column.key))) return null;
      const units = ['ratio','CNY','percent','number','ratio'];
      const columns = rawColumns.map(column => ({ key:column.key, label:visible(column.showName),
        unit:[0,1,2,3,4].includes(column.itemType) ? units[column.itemType] : 'number',
        hourly_available:!column.disableHourlyReport }));
      return new Set(columns.map(column => column.key)).size === columns.length ? columns : null;
    }
    function liveSelection(scope) {
      const models = [...new Set(scope.visited.map(name => scope.store.getModel(name)).filter(model =>
        model?.commonApi === scope.api && typeof model.getTableData === 'function' &&
        typeof model.getReportLastUpdateTime === 'function' && typeof model.downLoadReport === 'function' && Array.isArray(model.roomList)))];
      if (models.length !== 1 || models[0].reportType !== 'mall') return { state:'unverified' };
      const report = models[0];
      if (identifier(report.entityId) !== scope.shop) return { state:report.entityId ? 'mismatch' : 'unverified' };
      const dates = reportDates(scope, { startDate:report.beginDate, endDate:report.endDate });
      if (dates.state !== 'ready') return dates;
      const { startDate, endDate } = dates;
      const overview = operation === 'liveOverview';
      const sessions = operation === 'liveSessions';
      if (!overview) {
        const tabName = sessions ? '直播场次' : '推广直播间';
        const currentTabs = [...document.querySelectorAll('[class*="ReportCommonTableNew_tabWrap__"] [role="tab"][aria-selected="true"]')]
          .filter(tab => tab.getClientRects().length && [...tab.closest('[class*="ReportCommonTableNew_tabWrap__"]').classList]
            .some(name => name.startsWith('ReportCommonTableNew_tabWrap__')));
        if (currentTabs.length !== 1 || currentTabs[0].textContent.trim() !== tabName) return { state:'unsupported' };
      }
      const blockType = overview ? 5 : 6;
      const dimensionType = overview ? 0 : sessions ? 13 : 2;
      const columns = liveColumns(scope,dimensionType,blockType);
      if (!columns) return { state:'failure' };
      const body = { clientType:1, entityId:report.entityId, queryDimensionType:dimensionType,
        reportPromotionType:5, blockTypes:[blockType], startDate, endDate };
      if (overview) return { state:'ready', columns, body: { ...body,
        endDayHour:endDate === today ? now.getUTCHours() : 23, ...(endDate === today ? {returnLastUpdateTime:true} : {}) } };
      const pageNumber = options.page ?? report.pageNumber;
      const pageSize = options.page_size ?? report.pageSize;
      const group = report.groupId;
      const group_id = group === 0 || group === '0' ? '0' : identifier(group);
      const deleted = group === -2 ? true : group === -3 || group_id ? false : null;
      const search = report.searchValue === undefined ? '' : report.searchValue;
      const { key:orderBy, sortBy:orderType } = report.sort ?? {};
      const hasSort = [0,1].includes(orderType);
      if (!validPaging(pageNumber,pageSize) || (!group_id && ![undefined,-1,-2,-3].includes(group)) ||
          typeof search !== 'string' || search.length > 1000 || optionalCode(orderBy) === null ||
          (!hasSort && (orderType !== 9999 || orderBy !== 9999))) return { state:'invalid' };
      return { state:'ready', columns, body:{ ...body, entityDimensionType:0,
        orderBy, orderType, queryRange:{pageNumber,pageSize}, returnTotalSumReport:true,
        ...(search ? {search} : {}), ...(group_id ? {groupId:group} : {}),
        ...(deleted !== null ? {isDeleted:Number(deleted)} : {}) },
        filters:{ search:search || null, group_id, deleted, sort_code:hasSort ? optionalCode(orderBy) : null,
          sort_direction:hasSort ? orderType === 1 ? 'asc' : 'desc' : null } };
    }
    function liveManagementModel(scope) {
      const controls = [...document.querySelectorAll('#LiveTabOptions')].filter(node => node.getClientRects().length);
      if (controls.length !== 1 || controls[0].textContent.trim() !== '推广直播间') return { state:'unsupported' };
      const models = [...new Set(scope.visited.map(name => scope.store.getModel(name)).filter(model =>
        typeof model?.liveApi?.queryPromotePageResult === 'function' && typeof model.getUnitList === 'function' &&
        typeof model.getReportLastUpdateTime === 'function' && typeof model.handleUnitStatusUpdate === 'function'))];
      if (models.length !== 1 || models[0].tableActiveKey !== 0) return { state:'unverified' };
      return {state:'ready',model:models[0]};
    }
    function liveManagementQuery(scope, model, input = options) {
      const dates = reportDates(scope,{startDate:model.beginDate,endDate:model.endDate},input);
      if (dates.state !== 'ready') return dates;
      const pageNumber = input.page ?? model.unitListPage;
      const pageSize = input.page_size ?? model.unitListPageSize;
      const searchName = model.searchUnitName;
      const { adStatusList:statuses, planStrategy } = model.unitFilter ?? {};
      const strategies = Array.isArray(planStrategy) ? planStrategy : planStrategy ? [planStrategy] : [];
      const { unitSortKey, unitSortBy } = model;
      const orderBy = unitSortKey == null || unitSortBy == null ? 9999 : unitSortKey;
      const sortBy = unitSortKey == null || unitSortBy == null ? 9999 : unitSortBy;
      const direction = sortBy === 1 ? 'asc' : sortBy === 0 ? 'desc' : null;
      const validCodes = codes => Array.isArray(codes) && codes.length <= 50 && codes.every(code => Number.isSafeInteger(code) && code >= 0);
      if (!validPaging(pageNumber,pageSize) || ![10,20,50].includes(pageSize) || typeof searchName !== 'string' || searchName.length > 1000 ||
          !validCodes(statuses) || !validCodes(strategies) || !Number.isSafeInteger(orderBy) || orderBy < 0 ||
          (!direction && sortBy !== 9999)) return { state:'invalid' };
      const promotion_status_codes = statuses.slice();
      const plan_strategy_codes = strategies.slice();
      return { state:'ready', body:{clientType:1,blockType:3,pageNumber,pageSize,
        beginDate:dates.startDate,endDate:dates.endDate,orderBy,sortBy,...(searchName ? {searchName} : {}),
        ...(statuses.length ? {possibleStatuses:promotion_status_codes} : {}),
        ...(planStrategy ? {possiblePlanStrategies:plan_strategy_codes} : {}) },
        filters:{search:searchName || null,promotion_status_codes,plan_strategy_codes,
          sort_code:direction ? orderBy : null,sort_direction:direction} };
    }
    function liveManagementSelection(scope) {
      const {state,model} = liveManagementModel(scope);
      if (state !== 'ready') return {state};
      const query = liveManagementQuery(scope,model);
      if (query.state !== 'ready') return query;
      const columns = liveColumns(scope,2,3);
      return columns ? {...query,api:model.liveApi,columns} : {state:'failure'};
    }
    function liveManagementDetailSelection(scope) {
      const {state,model} = liveManagementModel(scope);
      if (state !== 'ready') return {state};
      const headers = [...document.querySelectorAll('[class*="UnitDrawer_drawerHeader__"]')]
        .filter(node => node.getClientRects().length && [...node.classList].some(name => name.startsWith('UnitDrawer_drawerHeader__')));
      if (headers.length !== 1) return {state:'unsupported'};
      const models = [...new Set(scope.visited.map(name => scope.store.getModel(name)).filter(drawer =>
        drawer?.liveApi === model.liveApi && typeof drawer.queryUnitInfo === 'function' && typeof drawer.openDrawer === 'function' &&
        typeof drawer.liveApi.queryPromotionDetail === 'function'))];
      if (models.length !== 1) return {state:'unverified'};
      const drawer = models[0];
      const sessions = operation === 'liveManagementSessions';
      const diagnosis = operation === 'liveManagementDiagnosis';
      const logs = operation === 'liveManagementLogs';
      const menu = logs ? 'log' : diagnosis ? 'diagnosis' : sessions ? 'live' : 'unit';
      if (drawer.drawerVisible !== true || drawer.drawerActiveMenu !== menu) return {state:'unsupported'};
      if (drawer.isLoadingInfo !== false) return {state:'unverified'};
      const ad = identifier(drawer.adId);
      const candidates = [drawer.unitInfo,drawer.adInfo];
      if (!ad || !candidates.every(info => record(info) && identifier(info.adId))) return {state:'unverified'};
      const room = identifier(drawer.unitInfo.roomId ?? drawer.adInfo.roomId);
      const query = new URL(href).searchParams;
      const urlIds = query.getAll('unitId');
      const urlRooms = query.getAll('roomId');
      if (urlIds.length && (urlIds.length !== 1 || identifier(urlIds[0]) !== ad)) return {state:'mismatch'};
      if (urlRooms.length && (urlRooms.length !== 1 || !room || identifier(urlRooms[0]) !== room)) return {state:'mismatch'};
      if (candidates.some(info => identifier(info.adId) !== ad ||
          !matchesShop(info,scope.shop) ||
          (info.roomId != null && (!room || identifier(info.roomId) !== room)))) return {state:'mismatch'};
      const {body:listBody = null} = liveManagementQuery(scope,model,{});
      const proof = {state:'ready',api:drawer.liveApi,body:{adId:drawer.adId},ad,room,listBody};
      if (diagnosis) {
        const titles = [...document.querySelectorAll('#drawer-detail-content [class*="LivePromoteDiagnosisDetail_title__"]')]
          .filter(node => node.getClientRects().length && [...node.classList].some(name => name.startsWith('LivePromoteDiagnosisDetail_title__')));
        if (titles.length !== 1 || titles[0].textContent.trim() !== '推广诊断') return {state:'unsupported'};
        const diagnosisDate = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0,10);
        return {...proof,diagnosisDate,diagnosisBody:{adId:drawer.adId,platform:1}};
      }
      if (sessions) return liveManagementSessionsSelection(scope,drawer,proof);
      if (logs) return liveManagementLogsSelection(scope,proof);
      return operation === 'liveManagementPerformance' ? liveManagementPerformanceSelection(scope,drawer,proof) : proof;
    }
    function liveManagementLogsSelection(scope, proof) {
      const panels = [...document.querySelectorAll('#drawer-detail-content [data-testid="logContent"]')]
        .filter(node => node.getClientRects().length);
      if (panels.length !== 1) return {state:'unsupported'};
      const models = [...new Set(scope.visited.map(name => scope.store.getModel(name)).filter(model =>
        model?.commonApi === scope.api && model.init === true && typeof model.generateParams === 'function' &&
        typeof model.fetchLog === 'function' && typeof model.reset === 'function'))];
      if (models.length !== 1 || !record(models[0].query)) return {state:'unverified'};
      const logModel = models[0];
      const {adId,scene,planId,moduleType,operator,operateType,pageNumber,pageSize,rangeDate} = logModel.query;
      if (scene !== 5 || planId !== 0 || moduleType !== 0 || !identifier(adId)) return {state:'unverified'};
      if (identifier(adId) !== proof.ad) return {state:'mismatch'};
      const sizes = [10,20,50,100,200,300];
      if (!validPaging(pageNumber,1) || !sizes.includes(pageSize) || ![0,1,3].includes(operator) ||
          ![0,1,2,3].includes(operateType) || !Array.isArray(rangeDate) || rangeDate.length !== 2 ||
          !rangeDate.every(dateOnly) || rangeDate[0] > rangeDate[1]) return {state:'unverified'};
      const [beginDate,endDate] = [options.start_date ?? rangeDate[0],options.end_date ?? rangeDate[1]];
      if ((options.start_date == null) !== (options.end_date == null) || !dateOnly(beginDate) || !dateOnly(endDate) ||
          beginDate > endDate || !validPaging(options.page ?? pageNumber,1) || !sizes.includes(options.page_size ?? pageSize)) {
        return {state:'invalid'};
      }
      const logToday = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0,10);
      if (endDate > logToday) return {state:'future'};
      return {...proof,logModel,logToday,logView:{rangeDate:rangeDate.slice(),pageNumber,pageSize},
        logBody:{plateType:6,moduleType,operatorType:operator,operateType,fieldToValue:{adId},beginDate,endDate,
          pageSize:options.page_size ?? pageSize,fromListPageInfo:true,pageNumber:options.page ?? pageNumber,lookaheadPages:5}};
    }
    // The native pager shows the last page when fewer than four pages remain in its lookahead.
    const liveLogOpenEndedLookahead = 4;
    function operationLogDay(value) {
      const stamped = typeof value === 'number' || (typeof value === 'string' && /^\d{13}$/.test(value));
      const parts = typeof value === 'string' ?
        /^(\d{4}[-/]\d{2}[-/]\d{2})(?:[T ]((?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(value) : null;
      const date = parts?.[1].replaceAll('/','-');
      if (!stamped && !dateOnly(date)) return null;
      if (!stamped && !parts[3]) return date;
      const time = stamped ? Number(value) : Date.parse(date + 'T' + parts[2] + parts[3].toUpperCase());
      const shifted = new Date(time + 8 * 3600_000);
      return Number.isFinite(shifted.getTime()) ? shifted.toISOString().slice(0,10) : null;
    }
    function liveManagementLogsResult(data, body, before, scope, roomId) {
      if (!record(data) || (data.totalOverThreshold != null && typeof data.totalOverThreshold !== 'boolean')) {
        return {state:'failure'};
      }
      const {pageNumber,pageSize,beginDate,endDate,operatorType,operateType} = body;
      const total = optionalCode(data.total);
      const capped = data.totalOverThreshold === true;
      const remaining = optionalCode(data.lookaheadAvailablePages);
      if ((data.total != null && total === null) || (data.lookaheadAvailablePages != null && remaining === null) ||
          (capped && (total === null || remaining === null ||
            (remaining < liveLogOpenEndedLookahead && (pageNumber + remaining) * pageSize <= total)))) {
        return {state:'failure'};
      }
      const offset = (pageNumber-1)*pageSize;
      const expected = !capped && total !== null ? Math.min(pageSize,Math.max(0,total-offset)) : null;
      const entries = Object.hasOwn(data,'logList') ? data.logList : expected === 0 ? [] : null;
      if (!Array.isArray(entries) || entries.length > pageSize || !entries.every(record) ||
          (expected !== null && expected !== entries.length) ||
          (capped && (!entries.length || (remaining === 0 ? offset + entries.length <= total : entries.length !== pageSize)))) {
        return {state:'failure'};
      }
      const scoped = [data,...entries].flatMap(entry => [entry,entry.fieldToValue].filter(record));
      if (!livePromotionScopeMatches(scoped,scope,before.ad,roomId)) return {state:'mismatch'};
      if (entries.some(entry => {
        const day = operationLogDay(entry.operateTime);
        const operator = optionalCode(entry.operatorType);
        const kind = optionalCode(entry.operationType);
        return (entry.operateTime != null && entry.operateTime !== '' && (day === null || day < beginDate || day > endDate)) ||
          (entry.operatorType != null && (operator === null || (operatorType !== 0 && operator !== operatorType))) ||
          (entry.operationType != null && (kind === null || (operateType !== 0 && kind !== operateType)));
      })) return {state:'failure'};
      const rows = entries.map(entry => ({
        operated_at:liveTimestamp(entry.operateTime),operator_name:visible(entry.operatorName),
        module_type_code:optionalCode(entry.moduleType),operation_type_code:optionalCode(entry.operationType),
        content:visible(entry.content),
      }));
      return {state:'ok',page:pageNumber,page_size:pageSize,total_rows:capped ? null : total,total_threshold:capped ? total : null,
        lookahead_available_pages:remaining,total_over_threshold:data.totalOverThreshold ?? null,
        has_next:capped ? remaining > 0 : total === null ? null : pageNumber * pageSize < total,rows};
    }
    async function readLiveManagementLogs(scope,before,roomId,readback) {
      if (typeof scope.api.queryAdOperationLogTimeRange !== 'function' ||
          typeof scope.api.queryOperationLogWithCount !== 'function') return {state:'unverified'};
      const limits = await call(scope.api,'queryAdOperationLogTimeRange',undefined);
      const confirmed = readback();
      if (confirmed.state !== 'ready') return confirmed;
      if (limits != null && !record(limits)) return {state:'failure'};
      if (limits && !livePromotionScopeMatches([limits],scope,before.ad,roomId)) return {state:'mismatch'};
      const {logBody:body,logToday} = before;
      const available_start_date = limits?.availableStartDate ??
        new Date(Date.parse(logToday + 'T00:00:00Z') - 30 * 86_400_000).toISOString().slice(0,10);
      if (!dateOnly(available_start_date) || available_start_date > logToday) return {state:'failure'};
      if (body.beginDate < available_start_date) return {state:'invalid'};
      const targetPage = body.pageNumber;
      let pageNumber = 1;
      let queryId = null;
      let minimumRows = 0;
      let maximumRows = Infinity;
      // Start a query for the selected filters. Capped pagination advances within the page window published by the server.
      while (performance.now() < requestDeadline) {
        const pageBody = {...body,pageNumber,queryId};
        const payload = await call(scope.api,'queryOperationLogWithCount',pageBody);
        const unchanged = readback();
        if (unchanged.state !== 'ready') return unchanged;
        const result = liveManagementLogsResult(payload,pageBody,before,scope,roomId);
        if (result.state !== 'ok') return result;
        const rowStart = (pageNumber - 1) * body.pageSize;
        const rowEnd = rowStart + result.rows.length;
        const remaining = result.lookahead_available_pages;
        if (result.rows.length) minimumRows = Math.max(minimumRows,rowEnd);
        if (result.total_rows !== null) {
          minimumRows = Math.max(minimumRows,result.total_rows);
          maximumRows = Math.min(maximumRows,result.total_rows);
        }
        if (result.total_over_threshold) {
          const lastKnownPage = pageNumber + remaining;
          const minimumVisibleRows = remaining ? (lastKnownPage - 1) * body.pageSize + 1 : rowEnd;
          minimumRows = Math.max(minimumRows,result.total_threshold + 1,minimumVisibleRows);
          if (remaining < liveLogOpenEndedLookahead) {
            maximumRows = Math.min(maximumRows,remaining ? lastKnownPage * body.pageSize : rowEnd);
          }
        }
        if (minimumRows > maximumRows || (result.rows.length && rowEnd > maximumRows) ||
            (rowStart < minimumRows && rowEnd < Math.min(rowStart + body.pageSize,minimumRows))) return {state:'failure'};
        const cursor = payload.queryId;
        queryId = (typeof cursor === 'string' && cursor.trim().length > 0 && cursor.length <= 2000) || Number.isSafeInteger(cursor) ? cursor : null;
        if (result.total_over_threshold && result.has_next && queryId === null) return {state:'failure'};
        if (pageNumber === targetPage) return {...result,available_start_date,start_date:body.beginDate,end_date:body.endDate,
          filters:{operator_type_code:body.operatorType,operation_type_code:body.operateType}};
        if (result.total_over_threshold) {
          if (!result.has_next || (remaining < liveLogOpenEndedLookahead && targetPage > pageNumber + remaining)) return {state:'invalid'};
          pageNumber = Math.min(targetPage,pageNumber + Math.min(body.lookaheadPages,remaining));
        } else {
          pageNumber = targetPage;
        }
      }
      return {state:'failure'};
    }
    function liveManagementSessionsSelection(scope, drawer, proof) {
      const tables = [...document.querySelectorAll('#drawer-detail-content [class*="LiveTable_paginationWrap__"]')]
        .filter(node => node.getClientRects().length && [...node.classList].some(name => name.startsWith('LiveTable_paginationWrap__')));
      if (tables.length !== 1) return {state:'unsupported'};
      const selected = drawer.dateRange;
      if (!Array.isArray(selected) || selected.length !== 2 || !selected.every(dateOnly)) return {state:'unverified'};
      const dates = reportDates(scope,{startDate:selected[0],endDate:selected[1]});
      if (dates.state !== 'ready') return dates;
      const columns = liveColumns(scope,13,4);
      if (!columns) return {state:'failure'};
      const pageNumber = options.page ?? 1;
      const queryTitle = options.query_title ?? '';
      if (!validPaging(pageNumber,50) || typeof queryTitle !== 'string' || queryTitle.length > 1000) return {state:'invalid'};
      return {...proof,columns,selectedDates:selected.slice(),sessionsBody:{clientType:1,blockType:4,pageSize:50,adId:drawer.adId,
        beginDate:dates.startDate,endDate:dates.endDate,queryTitle,pageNumber,sortBy:9999,orderBy:9999}};
    }
    function liveManagementPerformanceSelection(scope, drawer, proof) {
      const report = scope.visited.includes('UnitDashboardStoreV2') ? scope.store.getModel('UnitDashboardStoreV2') : null;
      if (report?.commonApi !== scope.api || typeof report.fetchReportData !== 'function' || typeof report.getParams !== 'function' ||
          report.reportPromotionType !== 5 || report.scenesType !== 6 || typeof report.isDiff !== 'boolean') return {state:'unverified'};
      const reportAd = identifier(report.unitId);
      if (!reportAd) return {state:'unverified'};
      if (reportAd !== proof.ad) return {state:'mismatch'};
      const entityId = Number(reportAd);
      if (!Number.isSafeInteger(entityId)) return {state:'unverified'};
      const selected = drawer.dateRange;
      if (!Array.isArray(selected) || selected.length !== 2 || !selected.every(dateOnly) ||
          !Array.isArray(report.statisticsDates) || report.statisticsDates.length !== 2 ||
          !selected.every((date,index) => date === report.statisticsDates[index])) return {state:'unverified'};
      const dates = reportDates(scope,{startDate:selected[0],endDate:selected[1]});
      if (dates.state !== 'ready') return dates;
      const {startDate,endDate} = dates;
      const columns = liveColumns(scope,2,4);
      if (!columns) return {state:'failure'};
      const shift = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0,10);
      const limits = reportDateRange(scope);
      const configured = dateOnly(limits?.availableStartDate) && dateOnly(limits?.availableEndDate);
      const firstDay = configured ? limits.availableStartDate : defaultFirstDate;
      const lastDay = configured ? limits.availableEndDate : today;
      let compare = null;
      if (report.isDiff) {
        if (options.start_date !== undefined && (startDate !== selected[0] || endDate !== selected[1])) {
          const duration = (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000 + 1;
          const previousStart = shift(startDate,-duration);
          // The platform's default lower bound retains the current time of day.
          const boundary = configured ? Date.parse(firstDay) : now.getTime() - 91 * 86_400_000;
          const compareStart = Date.parse(previousStart) < boundary ? configured ? firstDay : shift(today,-90) : previousStart;
          compare = [compareStart,shift(compareStart,duration-1)];
        } else {
          compare = report.compareDates;
        }
        if (!Array.isArray(compare) || compare.length !== 2 || !compare.every(dateOnly) ||
            compare[0] > compare[1] || compare[0] < firstDay || compare[1] > lastDay || compare[1] > today) return {state:'unverified'};
      }
      const recentDay = ([start,end]) => start === end && start > shift(today,-31);
      const hourly = recentDay([startDate,endDate]) && (!compare || recentDay(compare));
      const endDayHour = endDate === today ? now.getUTCHours() : 23;
      const period = ([start,end]) => ({clientType:1,entityId,queryDimensionType:2,reportPromotionType:5,blockTypes:[4],
        startDate:start,endDate:end,endDayHour,returnAnchorPoints:true,showGoodsPromotionHistoryReport:false,
        ...(end === today ? {returnLastUpdateTime:true} : {})});
      return {...proof,selectedDates:selected.slice(),hourly,columns,currentBody:period([startDate,endDate]),compareBody:compare ? period(compare) : null};
    }
    function liveMetrics(row, columns, hourly = false, external = null) {
      if (!record(row)) return null;
      return Object.fromEntries(columns.map(({key,unit,hourly_available}) => [key,
        hourly && !hourly_available ? null : normalizedMetricValue(external && Object.hasOwn(external,key) ? external[key] : row[key], unit)]));
    }
    const liveTimestamp = value => Number.isSafeInteger(value) && value > 0 ? String(value) : visible(value);
    function livePromotionMatches(item, scope, ad, roomId) {
      return matchesShop(item,scope.shop) &&
        (item.adId == null || identifier(item.adId) === ad) &&
        (!roomId || item.roomId == null || identifier(item.roomId) === roomId);
    }
    function livePromotionScopeMatches(scoped, scope, ad, roomId) {
      const rooms = new Set(scoped.filter(item => item.roomId != null).map(item => identifier(item.roomId)));
      return !rooms.has(null) && rooms.size <= 1 && scoped.every(item => livePromotionMatches(item,scope,ad,roomId));
    }
    function liveManagementDiagnosisResult(payload, before, scope, roomId) {
      const data = payload ?? {};
      if (!record(data)) return {state:'failure'};
      const entries = data.competitionDiagnosisList ?? [];
      if (!Array.isArray(entries) || entries.length > 50 || !entries.every(record)) return {state:'failure'};
      const notices = entries.map(entry => entry.chargeInfo).filter(record);
      if (!livePromotionScopeMatches([data,...entries,...notices],scope,before.ad,roomId)) return {state:'mismatch'};
      const modules = entries.map(entry => {
        const module_code = optionalCode(entry.moduleType);
        const level = optionalCode(entry.competitionLevel);
        const score = level ?? 0;
        const rating = score >= 9 ? 'great' : score >= 3 ? 'normal' : score >= 1 ? 'bad' : 'unknown';
        const suggestion_code = optionalCode(entry.suggestionType);
        const showRank = rating !== 'unknown' && !(module_code === 2 && level === 10);
        const balance_notice = suggestion_code === 1 && [2,3].includes(module_code)
          ? [visible(entry.chargeInfo?.displayText),visible(entry.chargeInfo?.actionText)].map(part => part?.trim() ?? '').join('') || null
          : null;
        return {module_code,module:[null,'bid','budget','impression'][module_code] ?? null,level,rating,
          lower_than_peer_percent:showRank ? normalizedMetricValue(entry.rank,'percent') : null,updated_at:liveTimestamp(entry.updatedTime),
          suggestion_code,suggested_level:module_code === 3 ? optionalCode(entry.suggestLevel) : null,
          estimated_competitiveness_gain_percent:module_code === 3 ? normalizedMetricValue(entry.competitionDiff,'percent') : null,
          balance_notice};
      });
      return {state:'ok',diagnosis_date:before.diagnosisDate,status:modules.length ? 'results' : 'empty',modules};
    }
    function liveManagementSessionsResult(data, before, scope, roomId) {
      if (!record(data) || (data.sumReportInfo != null && !record(data.sumReportInfo))) return {state:'failure'};
      const {pageNumber,pageSize,queryTitle,beginDate,endDate} = before.sessionsBody;
      const total_rows = optionalCode(data.total);
      const expectedRows = total_rows === null ? null : Math.min(pageSize,Math.max(0,total_rows-(pageNumber-1)*pageSize));
      const canOmitRows = record(data.sumReportInfo) || expectedRows === 0;
      const entries = Object.hasOwn(data,'itemList') ? data.itemList : (canOmitRows ? [] : null);
      if ((data.total != null && total_rows === null) || !Array.isArray(entries) || entries.length > pageSize ||
          !entries.every(record) || (expectedRows !== null && entries.length !== expectedRows)) {
        return {state:'failure'};
      }
      const scoped = [data,...(data.sumReportInfo ? [data.sumReportInfo] : []),...entries]
        .flatMap(entry => [entry,entry.reportInfo].filter(record));
      if (!livePromotionScopeMatches(scoped,scope,before.ad,roomId)) {
        return {state:'mismatch'};
      }
      const rows = entries.map(entry => {
        const report = record(entry.reportInfo) ? entry.reportInfo : null;
        const {bidId,title,beginDate,endDate,status} = {...entry,...report};
        const deleted = !title && !beginDate && !endDate;
        return {
          report_row_id:Number.isSafeInteger(bidId) ? String(bidId) : visible(bidId),session_title:visible(title),
          started_at:liveTimestamp(beginDate),ended_at:liveTimestamp(endDate),
          status:deleted ? 'deleted' : ['not_started','live','ended'][optionalCode(status)] ?? null,
          metrics:liveMetrics(entry,before.columns,false,report),
        };
      });
      return {state:'ok',rows,metric_columns:before.columns,totals:liveMetrics(data.sumReportInfo,before.columns),
        start_date:beginDate,end_date:endDate,query_title:queryTitle || null,page:pageNumber,page_size:pageSize,total_rows,
        has_next:total_rows === null ? null : pageNumber * pageSize < total_rows};
    }
    function liveManagementPerformancePeriod(data, body, before, scope, roomId) {
      if (!record(data)) return {state:'failure'};
      const field = before.hourly ? 'hourlyReportList' : 'dailyReportList';
      if (!Object.hasOwn(data,'sumReport') && !Object.hasOwn(data,field)) return {state:'failure'};
      if (data.sumReport != null && !record(data.sumReport)) return {state:'failure'};
      const {startDate,endDate,endDayHour} = body;
      const matches = entry => [entry,entry.externalFieldValues].filter(record).every(item =>
        livePromotionMatches(item,scope,before.ad,roomId) && (item.entityId == null || identifier(item.entityId) === before.ad));
      if (!matches(data) || (record(data.sumReport) && !matches(data.sumReport)) ||
          (Array.isArray(data[field]) && data[field].some(row => record(row) && !matches(row)))) return {state:'mismatch'};
      const rows = rangeRows(data[field],before.hourly,startDate,endDate,row => liveMetrics(row,before.columns,before.hourly));
      return {state:'ok',period:{start_date:startDate,end_date:endDate,end_hour:endDayHour,
        report_updated_at:liveTimestamp(data.reportLatestUpdateTime),totals:liveMetrics(data.sumReport,before.columns),
        daily:before.hourly ? [] : rows,hourly:before.hourly ? rows : []}};
    }
    function liveManagementPage(data, body, scope) {
      if (!record(data)) return {state:'failure'};
      const {pageNumber,pageSize} = body;
      const total_rows = optionalCode(data.total);
      const entries = data.result ?? (total_rows === 0 ? [] : null);
      if (!matchesShop(data,scope.shop) || !matchesShop(data.sumReportInfo,scope.shop)) return {state:'mismatch'};
      if ((data.total != null && total_rows === null) || !Array.isArray(entries) || entries.length > pageSize || !entries.every(record) ||
          (total_rows !== null && entries.length !== Math.min(pageSize,Math.max(0,total_rows - (pageNumber - 1) * pageSize)))) return { state:'failure' };
      for (const entry of entries) {
        const report = record(entry.reportInfo) ? entry.reportInfo : {};
        const promotion_id = identifier(entry.adId);
        if (!matchesShop(entry,scope.shop) || !matchesShop(report,scope.shop) ||
            (report.adId != null && identifier(report.adId) !== promotion_id)) return { state:'mismatch' };
        if (!promotion_id) return { state:'failure' };
      }
      return {state:'ready',entries,total_rows};
    }
    function liveSupplementalBid(displayed, goal) {
      const list = displayed.optimizationMessage?.optionalOptimizationMessageList;
      return Array.isArray(list) ? list.find(item => item?.optimizationGoal === goal) : undefined;
    }
    function liveManagementSettings(displayed, promotion_id) {
      const bid = displayed.optimizationMessage;
      const roiStrategy = displayed.planStrategy === 5;
      const daily_budget_limit = normalizedMetricValue(displayed.maxCost,'CNY');
      const netStatus = displayed.excludeRefundStatus;
      return {promotion_id,promotion_name:visible(displayed.adName),room_id:identifier(displayed.roomId),
        room_title:visible(displayed.roomTitle),promotion_status_code:optionalCode(displayed.promoteStatus),
        operation_status_code:optionalCode(displayed.dataOperateStatus),plan_strategy:optionalCode(displayed.planStrategy),
        daily_budget_limit,daily_budget_unlimited:daily_budget_limit === null ? null : Number(daily_budget_limit) === 1_000_000,
        daily_spend:normalizedMetricValue(displayed.dailyCost,'CNY'),
        net_conversion_enabled:[1,2,3].includes(netStatus) ? netStatus === 2 : null,
        conversion_bid:roiStrategy ? null : normalizedMetricValue(bid?.optimizationBid,'CNY'),
        target_roi:roiStrategy ? normalizedMetricValue(bid?.optimizationRoiBid,'ratio') : null,
        focus_bid:normalizedMetricValue(liveSupplementalBid(displayed,12)?.optimizationBid,'CNY'),
        deep_watch_bid:normalizedMetricValue(liveSupplementalBid(displayed,13)?.optimizationBid,'CNY')};
    }
    function liveManagementDetailResult(data, before, scope) {
      const ad = identifier(data.adId);
      if (!ad) return {state:'failure'};
      const promotion = liveManagementSettings(data,ad);
      if (ad !== before.ad || !matchesShop(data,scope.shop) ||
          (data.roomId != null && (!promotion.room_id || (before.room && promotion.room_id !== before.room)))) return {state:'mismatch'};
      const hasBidOptions = Array.isArray(data.optimizationMessage?.optionalOptimizationMessageList);
      const bidEnabled = goal => hasBidOptions ? Boolean(liveSupplementalBid(data,goal)) : null;
      return {state:'ok',shop:scope.shop,account:scope.operator,shop_name:scope.shopName,
        promotion:{...promotion,room_id:promotion.room_id ?? before.room,plan_id:identifier(data.planId),plan_name:visible(data.planName),
          created_at:liveTimestamp(data.createTime),history_created_at:liveTimestamp(data.virtualCreateTime),
          budget_changes_today:optionalCode(data.budgetChangedNumberToday),
          budget_changes_remaining_today:optionalCode(data.availableBudgetChangeNumberToday),
          focus_bid_enabled:bidEnabled(12),deep_watch_bid_enabled:bidEnabled(13),
          traffic_assist_enabled:typeof data.enableTrafficAssist === 'boolean' ? data.enableTrafficAssist : null,
          traffic_assist_status_code:optionalCode(data.trafficAssistStatus)}};
    }
    function liveManagementOwnership(data, before, scope, detail) {
      const page = liveManagementPage(data,before.listBody,scope);
      if (page.state !== 'ready') return page;
      const entries = page.entries.filter(entry => identifier(entry.adId) === before.ad);
      if (entries.length !== 1) return {state:'unverified'};
      const entry = entries[0];
      const rooms = [entry.roomId,entry.reportInfo?.roomId].filter(value => value != null).map(identifier);
      if (rooms.some(room => !room || (detail.room_id && room !== detail.room_id)) || new Set(rooms).size > 1) return {state:'mismatch'};
      return {state:'ready',roomId:rooms[0] ?? null};
    }
    function liveManagementResult(data, before, scope) {
      const {body,columns} = before;
      const {beginDate,endDate,pageNumber,pageSize} = body;
      const page = liveManagementPage(data,body,scope);
      if (page.state !== 'ready') return page;
      const {entries,total_rows} = page;
      const rows = entries.map(entry => {
        const report = record(entry.reportInfo) ? entry.reportInfo : {};
        return {...liveManagementSettings({...entry,...report},identifier(entry.adId)),metrics:liveMetrics(entry,columns,false,report)};
      });
      return {state:'ok',shop:scope.shop,account:scope.operator,shop_name:scope.shopName,start_date:beginDate,end_date:endDate,
        report_updated_at:liveTimestamp(data.reportLatestUpdateTime),metric_columns:columns,totals:liveMetrics(data.sumReportInfo,columns),
        page:pageNumber,page_size:pageSize,total_rows,has_next:total_rows === null ? null : pageNumber * pageSize < total_rows,
        rows,filters:before.filters};
    }
    function liveResult(data, before, scope) {
      const {body, columns} = before;
      const {startDate,endDate} = body;
      const report_updated_at = Number.isSafeInteger(data.reportLatestUpdateTime) ? String(data.reportLatestUpdateTime) : visible(data.reportLatestUpdateTime);
      const common = { state:'ok', shop:scope.shop, account:scope.operator, shop_name:scope.shopName,
        start_date:startDate, end_date:endDate, report_updated_at, metric_columns:columns };
      if (!matchesShop(data,scope.shop)) return {state:'mismatch'};
      if (operation === 'liveOverview') {
        if (!['sumReport','dailyReportList','hourlyReportList'].some(key => Object.hasOwn(data,key))) return { state:'failure' };
        // This board uses the native empty smart-column list when the platform masks mixed costs.
        const mask = Boolean(data.hasStableCostSmartAd);
        const metrics = (row,hourly = false) => mask ? Object.fromEntries(columns.map(({key})=>[key,null])) : liveMetrics(row,columns,hourly);
        return { ...common, end_hour:body.endDayHour, has_stable_cost_smart_ad:data.hasStableCostSmartAd == null ? null : mask,
          totals:record(data.sumReport) ? metrics(data.sumReport) : null,
          daily:rangeRows(data.dailyReportList,false,startDate,endDate,row=>metrics(row)),
          hourly:rangeRows(data.hourlyReportList,true,startDate,endDate,row=>metrics(row,true)) };
      }
      const {pageNumber,pageSize} = body.queryRange;
      const total_rows = optionalCode(data.total);
      const rows = data.entityReportList ?? (total_rows === 0 ? [] : null);
      if ((data.total != null && total_rows === null) || !Array.isArray(rows) || rows.length > pageSize || !rows.every(record) ||
          (total_rows !== null && rows.length !== Math.min(pageSize,Math.max(0,total_rows - (pageNumber - 1) * pageSize)))) return { state:'failure' };
      const results = [];
      const sessions = operation === 'liveSessions';
      for (const row of rows) {
        const external = record(row.externalFieldValues) ? row.externalFieldValues : {};
        const field = sessions
          ? key => Object.hasOwn(external,key) ? external[key] : row[key]
          : key => external[key] ?? row[key];
        const promotion_id = identifier(field('adId'));
        if (!matchesShop(row,scope.shop) || !matchesShop(external,scope.shop) ||
            (row.adId != null && promotion_id && identifier(row.adId) !== promotion_id)) return { state:'mismatch' };
        if (!promotion_id) return { state:'failure' };
        const flag = value => [1,'1',true].includes(value) ? true : [0,'0',false].includes(value) ? false : null;
        const promotion = { promotion_id, promotion_name:visible(field('adName')),
          room_id:identifier(field('roomId')), room_title:visible(field('roomTitle')),
          deleted:flag(field('adDeleted')), plan_deleted:flag(field('planDeleted')),
          metrics:liveMetrics(row,columns,false,external) };
        if (sessions) {
          const reportRowId = field('id');
          results.push({ ...promotion, report_row_id:Number.isSafeInteger(reportRowId) ? String(reportRowId) : visible(reportRowId),
            session_title:visible(field('showName')),
            started_at:liveTimestamp(external.liveStartTime), ended_at:liveTimestamp(external.liveEndTime) });
          continue;
        }
        results.push({ ...promotion,
          plan_strategy:optionalCode(external.planStrategy ?? row.planStrategy),
          bid:normalizedMetricValue(external.bid ?? row.bid,'CNY'), target_roi:normalizedMetricValue(external.targetRoi ?? row.targetRoi,'ratio') });
      }
      return { ...common, page:pageNumber,page_size:pageSize,total_rows,has_next:total_rows === null ? null : pageNumber * pageSize < total_rows,
        rows:results, filters:before.filters, totals:liveMetrics(data.totalSumReport,columns) };
    }
`;
