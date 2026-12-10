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
 * Traverse a moddle tree like `traverse`, but pause after every visitor
 * call, so the caller can spread the traversal over several tasks
 * or stop it early.
 *
 * @param { ModdleElement } root
 * @param { { enter?: EnterFn; leave?: LeaveFn } } options
 *
 * @return { Generator<void, void, void> }
 */
function* traverseSteps(root, options) {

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
}

/**
 * Traverse a moddle tree, depth first from top to bottom
 * and call the passed visitor fn.
 *
 * @param { ModdleElement } element
 * @param { { enter?: EnterFn; leave?: LeaveFn } } options
 */
module.exports = function traverse(element, options) {

  const steps = traverseSteps(element, options);

  while (!steps.next().done);
};

module.exports.traverseSteps = traverseSteps;
