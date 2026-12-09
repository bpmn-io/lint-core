/**
 * @typedef { import('./types.js').ModdleElement } ModdleElement
 *
 * @typedef { (element: ModdleElement) => boolean | void } EnterFn
 * @typedef { (element: ModdleElement) => void } LeaveFn
 */

/**
 * Check if a type is simple, primitive.
 *
 * @param {string} type
 * @return {boolean}
 */
function isSimpleType(type) {
  return [ 'String', 'Boolean', 'Integer', 'Real' ].includes(type);
}

/**
 * @param { ModdleElement } element
 *
 * @return { ModdleElement[] }
 */
function getChildren(element) {

  const children = [];

  const containedProperties = element.$descriptor.properties.filter(p => {
    return !p.isAttr && !p.isReference && !isSimpleType(p.type);
  });

  containedProperties.forEach(p => {
    if (p.name in element) {
      const propertyValue = element[p.name];

      if (p.isMany) {
        children.push(...propertyValue);
      } else {
        children.push(propertyValue);
      }
    }
  });

  return children;
}

/**
 * Traverse a moddle tree like `traverse`, depth first from top to bottom,
 * pausing after every visitor call.
 *
 * Visits elements in the same order and with the same semantics as
 * `traverse`, but returns an iterator that the caller advances, so the
 * traversal can be spread over several tasks or stopped early.
 *
 * @param { ModdleElement } root
 * @param { { enter?: EnterFn; leave?: LeaveFn } } options
 *
 * @return { Generator<void, void, void> }
 */
module.exports = function* traverseSteps(root, options) {

  const enter = options.enter;
  const leave = options.leave;

  /**
   * @type { { element: ModdleElement, children: ModdleElement[] | null, index: number }[] }
   */
  const stack = [ { element: root, children: null, index: 0 } ];

  while (stack.length) {
    const frame = stack[stack.length - 1];

    const {
      element
    } = frame;

    if (!frame.children) {
      const enterSubTree = enter && enter(element);

      frame.children = (enterSubTree !== false && !element.$descriptor.isGeneric)
        ? getChildren(element)
        : [];

      if (enter) {
        yield;
      }

      continue;
    }

    if (frame.index < frame.children.length) {
      stack.push({ element: frame.children[frame.index++], children: null, index: 0 });

      continue;
    }

    stack.pop();

    if (leave) {
      leave(element);

      yield;
    }
  }
};
