export const browserReactHostFunctions = String.raw`
  function own(object, key) {
    return object == null ? undefined : Object.getOwnPropertyDescriptor(object, key)?.value;
  }
  function componentFiber(node) {
    const keys = Object.getOwnPropertyNames(node).filter(key => /^__react(?:InternalInstance|Fiber)\$[a-z0-9]+$/.test(key));
    if (keys.length !== 1) return null;
    const host = own(node, keys[0]);
    return host?.stateNode === node ? host : null;
  }
`;

// A DOM node may retain a fiber from the alternate tree after React commits.
// Find the node from the current root before using its inherited providers.
export const browserCommittedReactContextFunction = String.raw`
  function committedContext(element, matches, scopeRoot, resolveScope) {
    let root = componentFiber(element);
    if (!root) return null;
    for (let depth = 0; root.return && depth < 80; depth++) root = root.return;
    const current = root.stateNode?.current;
    if (!current) return null;
    const pending = [[current, null, null, null, null]];
    for (let walked = 0; pending.length && walked < 4096; walked++) {
      const [fiber, parent, inherited, inheritedProps, inheritedScope] = pending.pop();
      if (fiber.sibling) pending.push([fiber.sibling, parent, inherited, inheritedProps, inheritedScope]);
      const node = fiber.stateNode;
      if (node instanceof Element && !node.contains(element)) continue;
      const scopeProps = scopeRoot && node === scopeRoot ? own(parent, 'memoizedProps') : inheritedProps;
      if (node === element) return { host: fiber, state: inherited, scopeProps, hostProps: own(fiber, 'memoizedProps'),
        scopeState: scopeRoot === element ? own(parent, 'memoizedState') : undefined, scope: inheritedScope };
      const provided = fiber.tag === 10 ? own(own(fiber, 'memoizedProps'), 'value') : null;
      const state = own(provided, 'state');
      const scoped = typeof own(provided, 'dispatch') === 'function' && matches(state) ? state : inherited;
      if (fiber.child) pending.push([fiber.child, fiber, scoped, scopeProps,
        resolveScope?.(fiber, parent, inheritedScope) ?? inheritedScope]);
    }
    return null;
  }
`;
