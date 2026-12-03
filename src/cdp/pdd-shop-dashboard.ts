import { z } from 'zod';
import { readPlatformVerifiedMerchantContent } from './merchant-page.js';
import type { PageIdentity, PageProbe } from './page-session.js';
import { browserPddShopScope } from './pdd-shop-dom.js';
import type { CleanPddText } from './pdd-shop-values.js';

type VisibleBlock = { values: Record<string, string>; context: Record<string, string> };
type VisibleDashboard = { realtime: VisibleBlock | null; history: VisibleBlock | null };

type DashboardBlock = {
  heading: string;
  labels: Readonly<Record<string, readonly string[]>>;
  context: readonly string[];
};
type Dashboard = {
  heading: string;
  activeTab: string;
  realtime: DashboardBlock;
  history: DashboardBlock;
  descriptionActions?: readonly string[];
};

export function readPddDashboardCount(display: string | undefined, unit: 'people' | 'views' | 'orders' = 'people') {
  const count = /^(\d+|\d{1,3}(?:,\d{3})+)\s*([人次单笔])?$/.exec(display ?? '');
  const suffix = {people:'人',views:'次',orders:'单笔'}[unit];
  if (!count || (count[2] && !suffix.includes(count[2]))) return null;
  const number = Number(count[1].replaceAll(',', ''));
  return Number.isSafeInteger(number) ? number : null;
}

export function readPddDashboardRate(display: string | undefined) {
  const percent = /^(\d{1,3}(?:\.\d{1,8})?)\s*[%％]$/.exec(display ?? '');
  const ratio = percent ? Number(`${percent[1]}e-2`) : NaN;
  return Number.isFinite(ratio) && ratio <= 1 ? ratio : null;
}

export function readPddDashboardUpdatedAt(display: string | undefined) {
  const time = /^(今天|今日|昨天|昨日|\d{4}-\d{2}-\d{2})\s*([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.exec(display ?? '');
  if (!time || (time[1].includes('-') && !z.iso.date().safeParse(time[1]).success)) return null;
  return time[0];
}

export async function readCurrentPddDashboard(page: PageProbe, identity: PageIdentity, clean: CleanPddText, definition: Dashboard): Promise<VisibleDashboard> {
  const raw = await readPlatformVerifiedMerchantContent<VisibleDashboard>(page, identity, String.raw`
    ${browserPddShopScope}
    const spec = ${JSON.stringify(definition)};
    const unread = {realtime:null,history:null};
    const charts = 'figure,[role="figure"],[role="img"],[data-chart],.chart-tooltip,.echarts-tooltip,.legend,.chart-legend';
    const outside = 'aside,nav,dialog,[role="complementary"],[role="navigation"],[role="dialog"],[role="tooltip"],[aria-modal="true"],' + charts;
    const containers = 'main,article,section,[role="main"],[role="region"],div';
    const semanticHeadings = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
    const headings = semanticHeadings + ',p,span,div';
    const valueActions = 'button,[role="button"],a[href]';
    const foreignField = outside + ',table,[role="table"],[role="grid"],svg,canvas,form,input,select,textarea,' + valueActions;
    const regionBoundary = 'main,article,section,[role="main"],[role="region"]';
    const incompatible = '[data-field],[data-label],[aria-labelledby]';
    const blocks = [spec.realtime.heading,spec.history.heading];
    function fieldText(text, title) {
      if (title === spec.realtime.heading && text.startsWith(title)) {
        const suffix = text.slice(title.length);
        const wrappedTime = /^\s*[（(]\s*(更新时间\s*[:：][^）)]+)[）)]$/.exec(suffix) ?? /^\s+(更新时间\s*[:：].+)$/.exec(suffix);
        if (wrappedTime) return wrappedTime[1];
      }
      if (title === spec.history.heading && text.startsWith(title)) {
        const period = /^\s+(统计时间\s*[:：].+)$/.exec(text.slice(title.length));
        if (period) return period[1];
      }
      return text;
    }
    function matchesTitle(text,title) {
      return text === title || fieldText(text,title) !== text ||
        (title === spec.history.heading && title === '统计时间' &&
          /^统计时间(?:\s*[:：]\s*|\s+)\d{4}-\d{2}-\d{2}(?:\s*(?:至|~|～|—)\s*\d{4}-\d{2}-\d{2})?$/.test(text));
    }
    function titleNodes(node) {
      return [...node.children].flatMap(child => child.matches('header') ? [...child.children] : [child])
        .filter(label => label.matches(headings) && !label.closest(foreignField) && visible(label));
    }
    function declaredTitles(node, labels) {
      return [node.getAttribute('aria-label')?.trim(), ...labels.filter(label => label.matches(semanticHeadings))
        .map(label => visibleText(label,70,true,true))].filter(Boolean);
    }
    function heading(node, title) {
      const labels = titleNodes(node);
      const explicit = declaredTitles(node,labels);
      if (explicit.length) return explicit.every(text => matchesTitle(text,title));
      return labels.some(label => matchesTitle(visibleText(label,70,true,true),title));
    }
    const reports = find(document,containers).filter(node => !node.closest(outside) && !node.matches(incompatible) && heading(node,spec.heading) &&
      find(node,containers).some(child => !child.closest(outside) && blocks.some(title => heading(child,title))));
    const root = single(reports);
    if (!root) return unread;
    function isMainControl(node) {
      if (node.closest('aside,dialog,[role="complementary"],[role="dialog"],[role="tooltip"],[aria-modal="true"],[role="tabpanel"]')) return false;
      for (let parent = node.parentElement; parent !== root; parent = parent.parentElement) {
        if (!parent || blocks.some(title => heading(parent,title))) return false;
      }
      return true;
    }
    const navigationSelector = 'nav,[role="navigation"]';
    const activeSelector = '[aria-selected="true"],[aria-current="true"],[aria-current="page"]';
    const navigationControls = 'a[href],button,[role="button"]';
    const reportNavigation = new Set(find(root,navigationSelector).filter(node => isMainControl(node) &&
      (/^(?:报表分类|报表导航)$/.test(node.getAttribute('aria-label')?.trim() ?? '') ||
        [...node.querySelectorAll(navigationControls)].some(link => link.closest(navigationSelector) === node &&
          (visible(link) ? visibleText(link,24,true,true) : clean(link.textContent,24)) === spec.activeTab))));
    const tabSelectors = '[role="tab"],[role="tablist"] :is(button,[role="button"],a[href]),' +
      ':is(' + navigationSelector + ') :is(' + navigationControls + ',' + activeSelector + ')';
    const visibleTabs = find(root,tabSelectors).filter(node => {
      if (!isMainControl(node)) return false;
      const navigation = node.closest(navigationSelector);
      return !navigation || navigation.contains(node.closest('[role="tablist"]')) || reportNavigation.has(navigation);
    });
    if (visibleTabs.some(node => node.matches('[aria-selected="false"]:is([aria-current="true"],[aria-current="page"])'))) return unread;
    const selectedTab = single(visibleTabs.filter(node => node.matches(activeSelector)));
    if ((visibleTabs.length || reportNavigation.size) && visibleText(selectedTab,24,true,true) !== spec.activeTab) return unread;

    function belongsToTab(panel) {
      if (!selectedTab) return false;
      function uniqueId(node) {
        return node.id && document.querySelectorAll('#' + CSS.escape(node.id)).length === 1 ? node.id : '';
      }
      const control = selectedTab.getAttribute('aria-controls')?.trim();
      const labelledBy = panel.getAttribute('aria-labelledby')?.trim();
      const titles = declaredTitles(panel,titleNodes(panel));
      if (titles.some(title => title !== spec.activeTab)) return false;
      if (control && control !== uniqueId(panel)) return false;
      if (labelledBy && labelledBy !== uniqueId(selectedTab)) return false;
      return Boolean(control || labelledBy || titles.length);
    }
    const visiblePanels = find(root,'[role="tabpanel"]').filter(panel => {
      if (panel.closest(outside)) return false;
      for (let parent = panel.parentElement; parent !== root; parent = parent.parentElement) {
        if (!parent || parent.matches('[role="tabpanel"]') || blocks.some(title => heading(parent,title))) return false;
      }
      return true;
    });
    const activePanel = single(visiblePanels.filter(belongsToTab));
    if ((selectedTab?.hasAttribute('aria-controls') || visiblePanels.length) && !activePanel) return unread;
    function inActiveView(node) {
      if (node.closest(outside) || node.matches(incompatible + ',[role="tabpanel"]') || (activePanel && !activePanel.contains(node))) return false;
      for (let parent = node.parentElement; parent !== root; parent = parent.parentElement) {
        if (!parent) return false;
        if (parent.matches('[role="tabpanel"]')) {
          if (parent !== activePanel) return false;
          continue;
        }
        if (parent.matches(incompatible) || (parent.hasAttribute('aria-label') && parent.getAttribute('aria-label').trim() !== spec.activeTab)) return false;
        if (blocks.some(title => heading(parent,title)) ||
            declaredTitles(parent,titleNodes(parent)).some(title => title !== spec.activeTab)) return false;
      }
      return true;
    }

    const explanationLabels = new Set(spec.descriptionActions ?? []);
    function isExplanation(node) {
      return node.matches(valueActions) && explanationLabels.has(visibleText(node,32,true,true));
    }
    function insideExplanation(node) {
      const action = node.closest(valueActions);
      return action !== null && isExplanation(action);
    }
    function readFields(region, recognizes, title) {
      const owned = reportOwnership(region,null,[root.id],isExplanation);
      const scalarSelector = 'dt,dd,div,span,p,label,[role="term"],[role="definition"],' + semanticHeadings;
      const nestedField = outside + ',' + nestedReportContent + ',' + regionBoundary +
        ',[role="tabpanel"],svg,canvas,form,input,select,textarea,' + incompatible;
      function belongs(node, allowActions = false) {
        if (!node?.matches(scalarSelector) || !visible(node) || !owned(node) || node.querySelector(nestedField) ||
            (!allowActions && node.querySelector(valueActions))) return false;
        if (find(node,'[aria-label]').some(child => !insideExplanation(child) && child.getAttribute('aria-label').trim() !== title)) return false;
        for (let current = node; current !== region; current = current.parentElement) {
          if (current?.matches('[role="tabpanel"]')) {
            if (region !== root || current !== activePanel) return false;
            continue;
          }
          if (!current || current.matches(foreignField + ',' + regionBoundary + ',' + incompatible)) return false;
          if (current.hasAttribute('aria-label') && current.getAttribute('aria-label').trim() !== title) return false;
          if (blocks.some(other => other !== title && heading(current,other))) return false;
          if (declaredTitles(current,titleNodes(current)).some(name => !matchesTitle(name,title))) return false;
        }
        return true;
      }
      function primaryValue(node) {
        if (!belongs(node,true) || find(node,valueActions).some(action => !isExplanation(action))) return '';
        return visibleText(node,48,true,true,insideExplanation);
      }
      const pairs = [];
      const labels = find(region,scalarSelector).filter(node => !node.closest('dd,[role="definition"]') && belongs(node))
        .map(node => ({node, text:visibleText(node,48,true,true)}));
      for (const {node,text} of labels) {
        if (!text || text.length > 48) continue;
        const field = fieldText(text,title);
        const dated = /^(统计时间)\s+(\d{4}-\d{2}-\d{2}.*)$/.exec(field);
        const inline = dated ?? /^([^:：]+?)\s*[:：]\s*(.*)$/.exec(field);
        const label = inline?.[1] ?? field;
        if (!recognizes(label)) continue;
        if (labels.some(label => label.node !== node && node.contains(label.node) && label.text === text)) continue;
        const term = node.closest('dt,[role="term"]');
        let sibling = term ? term.nextElementSibling : node.nextElementSibling ??
          (node.parentElement !== region && node.parentElement.childElementCount === 1 ? node.parentElement.nextElementSibling : null);
        if (!term && /^[:：]$/.test(primaryValue(sibling))) sibling = sibling?.nextElementSibling ?? null;
        const value = term && !sibling?.matches('dd,[role="definition"]') ? null : sibling;
        const display = inline?.[2] || primaryValue(value);
        pairs.push({node,label,value:display.length <= 48 ? display : '',explicit:Boolean(inline || term),paired:Boolean(value?.matches(scalarSelector))});
      }
      return pairs.filter(pair => !pairs.some(other => other !== pair && pair.node.contains(other.node) &&
        pair.label === other.label && pair.value === other.value && (other.value || other.paired)));
    }
    const selectedScope = node => !node.closest(outside) && (!activePanel || activePanel.contains(node) || node.contains(activePanel));
    const regions = new Map(blocks.map(title => [title,find(root,containers).filter(node => heading(node,title) && inActiveView(node) &&
      !blocks.some(other => other !== title && heading(node,other)))]));
    const blockRegions = [...regions.values()].flat();
    const rootScope = storeBinding(root,activePanel ? [root,activePanel] : [root],outside,
      (region,recognizes) => readFields(region,recognizes,spec.heading),
      {belongs:selectedScope,loadingScope:node => selectedScope(node) && !blockRegions.some(region => region.contains(node))});
    if (rootScope === 'mismatch') return {changed:true};
    if (rootScope === 'ambiguous') return unread;

    function readBlock({heading:title, labels:metricLabels, context:contextLabels}) {
      const region = single(regions.get(title) ?? []);
      if (!region) return null;
      const localScope = storeBinding(region,[region],outside,(region,recognizes) => readFields(region,recognizes,title),{belongs:selectedScope});
      if (localScope === 'mismatch') return {changed:true};
      if (localScope === 'ambiguous' || (rootScope !== 'matched' && localScope !== 'matched')) return null;
      const normalize = value => value.replace(/\s+/g,'').replace(/（/g,'(').replace(/）/g,')').replace(/\(人\)$/,'');
      const metricKeys = new Map(Object.entries(metricLabels).flatMap(([key,names]) => names.map(name => [normalize(name),key])));
      const contexts = new Set(contextLabels);
      const values = Object.create(null);
      const context = Object.create(null);
      const pairs = readFields(region,label => metricKeys.has(normalize(label)) || contexts.has(label),title);
      for (const {label,value,explicit,paired} of pairs) {
        const metric = metricKeys.get(normalize(label));
        if (metric && !explicit && !((paired && !value) || /^(?:[\d¥￥]|[-–—]+$|暂无(?:数据|权限)$)/.test(value))) continue;
        const target = metric ? values : context;
        const key = metric ?? label;
        target[key] = Object.hasOwn(target,key) ? '' : value;
      }
      return Object.keys(values).length ? {values,context} : null;
    }
    const realtime = readBlock(spec.realtime);
    const history = readBlock(spec.history);
    if (realtime?.changed || history?.changed) return {changed:true};
    return {realtime,history};
  `, 10_000, true);

  const safe = (data: Record<string, string>) => Object.fromEntries(Object.entries(data).map(([key, value]) => [key, clean(value) === value ? value : '']));

  function safeBlock(block: VisibleBlock | null) {
    return block && {values:safe(block.values),context:safe(block.context)};
  }
  return {realtime:safeBlock(raw.realtime),history:safeBlock(raw.history)};
}
