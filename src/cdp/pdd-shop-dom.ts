import { explicitReportStoreAttributes, reportStoreAttributes } from './merchant-page.js';

// Shared browser helpers for verified store-owned PDD report regions.
export const browserPddShopScope = String.raw`
    const find = (root,selector) => [...root.querySelectorAll(selector)].filter(visible);
    const single = nodes => nodes.length === 1 ? nodes[0] : null;
    const storeKeys = ${JSON.stringify([...reportStoreAttributes,...explicitReportStoreAttributes])};
    const storeClaimSelector = storeKeys.map(key => '[' + key + ']').join(',');
    const storesOf = node => storeKeys.filter(key => node.hasAttribute(key)).map(key => node.getAttribute(key).trim());
    const loading = '[aria-busy="true"],[data-testid="beast-core-spin"],[data-testid="beast-core-loading"],[class*="table_spin_wrap"]';

    function pddMetadata(region,recognizes,excluded = null,{observePair,acceptGroup,acceptScalar,ownsRegion,preserveInlineGaps = false} = {}) {
      const owns = ownsRegion ?? reportOwnership(region);
      const foreign = nestedReportContent + ',dialog,[role="dialog"],[aria-modal="true"],form,button,[role="button"],input,select,textarea,a[href]';
      const scalar = node => !node.matches(foreign) && !node.querySelector(foreign) && owns(node);
      const pairs = [];
      const terms = ':scope > dl > dt' + (acceptGroup ? ',:scope > dl > div > dt' : '');
      for (const term of find(region,terms)) {
        if ((excluded && term.closest(excluded)) || term.parentElement.matches(foreign) || !scalar(term)) continue;
        if (acceptGroup && (!acceptGroup(term.parentElement) || !acceptGroup(term.closest('dl')))) continue;
        const label = visibleText(term,48);
        if (!recognizes(label)) continue;
        const sibling = term.nextElementSibling;
        if (acceptScalar && (!acceptScalar(term) || (sibling?.matches('dd') && !acceptScalar(sibling)))) continue;
        const definition = sibling?.matches('dd') && scalar(sibling) ? sibling : null;
        observePair?.(term,definition);
        pairs.push({label,value:definition ? visibleText(definition,48,true,preserveInlineGaps) : ''});
      }
      return pairs;
    }

    function storeBinding(root,positiveRegions,excluded = null,readMetadata = pddMetadata,
      {belongs = () => true, loadingScope = belongs, observeLoading = true, ownsMetadata} = {}) {
      const storeLabels = new Set(['店铺ID','店铺 ID','店铺编号']);
      const local = [];
      let repeatedLabel = false;
      for (const region of new Set(positiveRegions)) {
        local.push(...storesOf(region));
        // A declared child report or record cannot attest to the rest of the content.
        const pairs = readMetadata(region,label => storeLabels.has(label),excluded,{ownsRegion:ownsMetadata});
        if (new Set(pairs.map(pair => pair.label)).size !== pairs.length) repeatedLabel = true;
        local.push(...pairs.map(pair => pair.value));
      }
      const scopes = [root,...find(root,storeClaimSelector).filter(belongs)];
      for (let current = root.parentElement; current; current = current.parentElement) scopes.push(current);
      const claims = [...local,...scopes.flatMap(storesOf)];
      if (claims.some(value => value && value !== identity.storeId)) return 'mismatch';
      if (repeatedLabel || claims.includes('') ||
          (observeLoading && (root.closest('[aria-busy="true"]') || find(root,loading).some(loadingScope)))) return 'ambiguous';
      return local.length ? 'matched' : 'unknown';
    }

    function pagerStoreBinding(pager,owns) {
      return storeBinding(pager,[pager],null,pddMetadata,{belongs:owns,ownsMetadata:owns,observeLoading:false});
    }
`;
