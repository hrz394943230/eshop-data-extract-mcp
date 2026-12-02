export const visibleTextFunctions = String.raw`
  const styles = new WeakMap();
  function styleFor(element) {
    if (!styles.has(element)) styles.set(element, getComputedStyle(element));
    return styles.get(element);
  }
  function hasEmptyClip(element, style) {
    const clip = /^rect\(([^)]+)\)$/.exec(style.clip);
    if (clip && (style.position === 'absolute' || style.position === 'fixed')) {
      const [top, right, bottom, left] = clip[1].split(',').map(value => Number.parseFloat(value));
      if (right <= left || bottom <= top) return true;
    }
    const inset = /^inset\(([^()]+)\)$/.exec(style.clipPath);
    if (!inset) return false;
    const [top, right = top, bottom = top, left = right] = inset[1].split(' round ')[0].split(/\s+/);
    const { width, height } = element.getBoundingClientRect();
    function pixels(value, size) {
      return value.endsWith('%') ? Number.parseFloat(value) * size / 100 : Number.parseFloat(value);
    }
    return pixels(left, width) + pixels(right, width) >= width ||
      pixels(top, height) + pixels(bottom, height) >= height;
  }
  function hidesContents(element) {
    const style = styleFor(element);
    return style.display === 'none' || Number(style.opacity) === 0 || /opacity\(0(?:%|\.0+)?\)/.test(style.filter) ||
      style.contentVisibility === 'hidden' || hasEmptyClip(element, style);
  }
  function hidesText(style) {
    const transparent = /^(?:transparent|rgba\([^)]*,\s*0(?:\.0+)?\)|[\w-]+\([^)]*\/\s*0(?:\.0+)?%?\))$/i;
    return transparent.test(style.color) || transparent.test(style.webkitTextFillColor);
  }
  function clipsOverflow(style, overflow, clipScroll) {
    if (/^(hidden|clip)$/.test(overflow) || (clipScroll && /^(auto|scroll)$/.test(overflow))) return true;
    return overflow === 'visible' && style.display !== 'contents' && style.display !== 'inline' &&
      (/(?:^|\s)(?:paint|strict|content)(?:\s|$)/.test(style.contain) || style.contentVisibility === 'auto');
  }
  function hasUnmodelledClip(node, clipScrollAreas = true) {
    let hasClippingAncestor = false;
    for (let current = node; current; current = current.parentElement) {
      const style = styleFor(current);
      if (style.clipPath !== 'none' || style.clip !== 'auto' || (style.maskImage && style.maskImage !== 'none')) return true;
      const canClipScroll = clipScrollAreas && current !== document.body && current !== document.documentElement;
      hasClippingAncestor ||= clipsOverflow(style, style.overflowX, canClipScroll) || clipsOverflow(style, style.overflowY, canClipScroll);
      if (!hasClippingAncestor) continue;
      if ((style.zoom && style.zoom !== 'normal' && Number(style.zoom) !== 1) ||
          (style.scale && style.scale !== 'none' && style.scale.split(/\s+/).some(value => Number(value) !== 1)) ||
          (style.rotate && style.rotate !== 'none') || style.perspective !== 'none') return true;
      if (style.transform !== 'none') {
        // Translation preserves the clip box dimensions. A scaled or rotated box needs a different coordinate model.
        const matrix = new DOMMatrixReadOnly(style.transform);
        if (!matrix.is2D || matrix.a !== 1 || matrix.b !== 0 || matrix.c !== 0 || matrix.d !== 1) return true;
      }
    }
    return false;
  }
  function hasUnmodelledTextOverflow(node) {
    for (let current = node; current; current = current.parentElement) {
      const style = styleFor(current);
      const verticalWriting = /^(?:vertical|sideways)-/.test(style.writingMode);
      const inlineOverflow = verticalWriting ? current.scrollHeight > current.clientHeight : current.scrollWidth > current.clientWidth;
      const blockOverflow = verticalWriting ? current.scrollWidth > current.clientWidth : current.scrollHeight > current.clientHeight;
      if (inlineOverflow && /(?:^|\s)ellipsis(?:\s|$)/.test(style.textOverflow)) return true;
      if (blockOverflow && (Number(style.webkitLineClamp) > 0 || Number.parseInt(style.lineClamp, 10) > 0)) return true;
    }
    return false;
  }
  function insideRoundedClip(rect, left, top, width, height, outer, style) {
    function radius(value, size) {
      if (!/^\d+(?:\.\d+)?(?:px|%)$/.test(value)) return NaN;
      return Number.parseFloat(value) * (value.endsWith('%') ? size / 100 : 1);
    }
    function inside(dx, dy, radiusText) {
      const [horizontal, vertical = horizontal] = radiusText.split(/\s+/);
      const rx = radius(horizontal, outer.width);
      const ry = radius(vertical, outer.height);
      if (!Number.isFinite(rx) || !Number.isFinite(ry)) return false;
      if (rx === 0 || ry === 0 || dx >= rx || dy >= ry) return true;
      return ((rx - dx) / rx) ** 2 + ((ry - dy) / ry) ** 2 <= 1;
    }
    const fromLeft = rect.left - left;
    const fromRight = left + width - rect.right;
    const fromTop = rect.top - top;
    const fromBottom = top + height - rect.bottom;
    return inside(fromLeft, fromTop, style.borderTopLeftRadius) && inside(fromRight, fromTop, style.borderTopRightRadius) &&
      inside(fromLeft, fromBottom, style.borderBottomLeftRadius) && inside(fromRight, fromBottom, style.borderBottomRightRadius);
  }
  function hasVisibleArea(rect, element, requireComplete = false, clipScrollAreas = requireComplete) {
    let { left, top, right, bottom } = rect;
    let positionedWithin;
    for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
      const style = styleFor(ancestor);
      if (ancestor === positionedWithin) positionedWithin = undefined;
      if (!positionedWithin) {
        const clipScrollable = clipScrollAreas && ancestor !== document.body && ancestor !== document.documentElement;
        const clipsX = clipsOverflow(style, style.overflowX, clipScrollable);
        const clipsY = clipsOverflow(style, style.overflowY, clipScrollable);
        if (clipsX || clipsY) {
          const bounds = ancestor.getBoundingClientRect();
          if (requireComplete && clipsX && clipsY && !insideRoundedClip(rect, bounds.left + ancestor.clientLeft,
            bounds.top + ancestor.clientTop, ancestor.clientWidth, ancestor.clientHeight, bounds, style)) return false;
          if (clipsX) {
            const edge = bounds.left + ancestor.clientLeft;
            left = Math.max(left, edge);
            right = Math.min(right, edge + ancestor.clientWidth);
          }
          if (clipsY) {
            const edge = bounds.top + ancestor.clientTop;
            top = Math.max(top, edge);
            bottom = Math.min(bottom, edge + ancestor.clientHeight);
          }
        }
      }
      if (!positionedWithin && (style.position === 'absolute' || style.position === 'fixed')) {
        positionedWithin = ancestor.offsetParent ?? document.documentElement;
      }
    }
    return right > left && bottom > top && (!requireComplete ||
      (left === rect.left && right === rect.right && top === rect.top && bottom === rect.bottom));
  }
`;
