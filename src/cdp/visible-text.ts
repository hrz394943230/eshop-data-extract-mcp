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
    return style.display === 'none' || Number(style.opacity) === 0 ||
      style.contentVisibility === 'hidden' || hasEmptyClip(element, style);
  }
  function hasVisibleArea(rect, element, requireComplete = false) {
    let { left, top, right, bottom } = rect;
    let positionedWithin;
    for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
      const style = styleFor(ancestor);
      if (ancestor === positionedWithin) positionedWithin = undefined;
      if (!positionedWithin) {
        const clipScrollable = requireComplete && ancestor !== document.body && ancestor !== document.documentElement;
        const clipsX = /^(hidden|clip)$/.test(style.overflowX) || (clipScrollable && /^(auto|scroll)$/.test(style.overflowX));
        const clipsY = /^(hidden|clip)$/.test(style.overflowY) || (clipScrollable && /^(auto|scroll)$/.test(style.overflowY));
        if (clipsX || clipsY) {
          const bounds = ancestor.getBoundingClientRect();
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
