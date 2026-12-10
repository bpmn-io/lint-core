const { traverseSteps } = require('./traverse');

const {
  isArray,
  isObject,
  isFunction
} = require('min-dash');


/**
 * @typedef { import('./types.js').EnterFn } EnterFn
 * @typedef { import('./types.js').ModdleElement } ModdleElement
 * @typedef { import('./types.js').RuleDefinition } RuleDefinition
 * @typedef { import('./types.js').Report } Report
 */


class Reporter {

  /**
   * @param { {
   *   moddleRoot: ModdleElement,
   *   rule: RuleDefinition
   * } } options
   */
  constructor({ moddleRoot, rule }) {
    this.rule = rule;
    this.moddleRoot = moddleRoot;

    /**
     * @type { Report[] }
     */
    this.messages = [];

    this.report = this.report.bind(this);
  }

  /**
   * @param { string } id
   * @param { string } message
   * @param { string[] | { path?: string[], [key: string]: any } } [path]
   *
   * @example
   *
   * ```javascript
   * reporter.report('foo', 'Foo error', [ 'foo', 'bar', 'baz' ]);
   *
   * reporter.report('foo', 'Foo error', {
   *   path: [ 'foo', 'bar', 'baz' ],
   *   foo: 'foo'
   * });
   * ```
   */
  report(id, message, path) {
    let report = {
      id,
      message
    };

    if (path && isArray(path)) {
      report = {
        ...report,
        path
      };
    }

    if (path && isObject(path)) {
      report = {
        ...report,
        ...path
      };
    }

    this.messages.push(report);
  }
}

/**
 * @typedef { {
 *   moddleRoot: ModdleElement,
 *   rule: RuleDefinition,
 *   config: any
 * } } TestRuleOptions
 *
 * @typedef { () => Promise<void> | void } StepFn
 */

/**
 * Run a rule on a moddle tree, calling `step` after every visitor call.
 *
 * Returns the lint reports right away, unless `step` returns a promise
 * to pause the traversal; then the reports are returned as a promise.
 *
 * @param { TestRuleOptions } options
 * @param { StepFn } [step]
 *
 * @return { Report[] | Promise<Report[]> } lint reports
 */
function runRule({ moddleRoot, rule }, step) {
  const reporter = new Reporter({ rule, moddleRoot });

  const check = rule.check || {};

  const leave = 'leave' in check ? check.leave : undefined;
  const enter = 'enter' in check ? check.enter : (
    isFunction(check) ? check : undefined
  );

  if (!enter && !leave) {
    throw new Error('no check implemented');
  }

  const steps = traverseSteps(moddleRoot, {
    enter: enter ? (node) => enter(node, reporter) : undefined,
    leave: leave ? (node) => leave(node, reporter) : undefined
  });

  function next() {

    while (!steps.next().done) {
      const pause = step && step();

      if (pause) {
        return pause.then(next);
      }
    }

    return reporter.messages;
  }

  return next();
}

/**
 * @param { TestRuleOptions } options
 *
 * @return { Report[] } lint reports
 */
module.exports = function testRule(options) {
  return /** @type { Report[] } */ (runRule(options));
};

module.exports.runRule = runRule;
