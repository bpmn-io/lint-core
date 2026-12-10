const { runRule } = require('./test-rule');

const { normalizeProduct, escapeRegExp } = require('./product');


/**
 * @typedef { import('./types.js').ModdleElement } ModdleElement
 *
 * @typedef { import('./types.js').ReportingCategory } ReportingCategory
 * @typedef { import('./types.js').ReportingCategoryMap } ReportingCategoryMap
 * @typedef { import('./types.js').RuleErrorCategory } RuleErrorCategory
 *
 * @typedef { import('./types.js').Resolver } Resolver
 * @typedef { import('./types.js').Config } Config
 *
 * @typedef { import('./types.js').RuleFactory } RuleFactory
 *
 * @typedef { import('./types.js').RuleDefinition } RuleDefinition
 * @typedef { import('./types.js').RuleConfigs } RuleConfigs
 * @typedef { import('./types.js').RuleConfig } RuleConfig
 *
 * @typedef { {
 *   name: string,
 *   rule: RuleDefinition,
 *   config: any,
 *   category: ReportingCategory
 * } } ResolvedRuleDefinition
 *
 * @typedef { import('./types.js').Report } Report
 * @typedef { Report & Pick<RuleDefinition, 'meta'> & {
 *   category: ReportingCategory | RuleErrorCategory
 * } } AnnotatedReport
 *
 * @typedef { import('./types.js').TransformRuleFn } TransformRuleFn
 *
 * @typedef { Record<string, AnnotatedReport[]> } LintResults
 *
 * @typedef { import('./test-rule.js').StepFn } StepFn
 *
 * @typedef { {
 *   signal?: AbortSignal,
 *   timeSlice?: number
 * } } LintOptions
 */


/**
 * Transform a rule after it is loaded.
 *
 * @param { RuleDefinition } rule
 * @param { { pkg: string, ruleName: string } } options
 */
const noopTransformRule = (rule, options) => {
  return rule;
};


/**
 * @typeof { ReportingCategoryMap }
 */
const categoryMap = {
  0: 'off',
  1: 'warn',
  2: 'error',
  3: 'info'
};

/**
 * @type { RuleErrorCategory }
 */
const ruleErrorCategory = 'rule-error';

/**
 * Create a step function that pauses once a slice of `timeSlice`
 * milliseconds is used up, yielding to the host, and stops
 * once `signal` is aborted.
 *
 * @param { LintOptions } options
 *
 * @return { StepFn }
 */
function createStep({ signal, timeSlice = 5 }) {

  let deadline = performance.now() + timeSlice;

  return function step() {

    if (performance.now() < deadline) {
      return;
    }

    // prefer `scheduler.yield()`, so pending input is handled first
    // @ts-ignore
    const scheduler = globalThis.scheduler;

    const pause = scheduler && typeof scheduler.yield === 'function'
      ? scheduler.yield()
      : new Promise(resolve => setTimeout(resolve, 0));

    return pause.then(() => {
      signal && signal.throwIfAborted();

      deadline = performance.now() + timeSlice;
    });
  };
}

/**
 * @typedef { import('./types.js').Product } Product
 */

/**
 * Create a `Linter` that is bound to the given product, i.e. `bpmnlint`.
 *
 * The product determines the name of the package that rules and
 * configurations without an explicit package are resolved from, as well as
 * the naming convention of plugins (`{name}-plugin-*`).
 *
 * @param { Product } product
 */
function createLinter(product) {

  const {
    name: productName,
    pluginPrefix
  } = normalizeProduct(product);

  const configNameRegExp = new RegExp(
    '^(?:(?:plugin:(?:(@[^/]+)\\/)?([^@]{1}[^/]*)\\/)|' + escapeRegExp(productName) + ':)([^/]+)$'
  );

  /**
   * @param { {
   *   config?: Config,
   *   resolver: Resolver,
   *   transformRule?: TransformRuleFn
   * } } options
   */
  function Linter(options) {

    const {
      config = {},
      resolver,
      transformRule = noopTransformRule
    } = options || {};

    if (typeof resolver === 'undefined') {
      throw new Error('must provide <options.resolver>');
    }

    this.config = config;
    this.resolver = resolver;

    this.transformRule = transformRule;

    /**
     * @type { Record<string, RuleDefinition> }
     */
    this.cachedRules = {};

    /**
     * @type { Record<string, Config> }
     */
    this.cachedConfigs = {};
  }


  /**
   * Applies a rule on the moddleRoot and adds reports to the finalReport
   *
   * @param { ModdleElement } moddleRoot
   * @param { ResolvedRuleDefinition } ruleDefinition
   * @param { StepFn } [step] called after every visitor call, may pause
   *   the rule by returning a promise
   * @param { AbortSignal } [signal] aborting the rule while paused
   *
   * @return { AnnotatedReport[] | Promise<AnnotatedReport[]> } reports,
   *   as a promise if the rule paused
   */
  Linter.prototype.applyRule = function applyRule(moddleRoot, ruleDefinition, step, signal) {

    const {
      config,
      rule,
      category,
      name
    } = ruleDefinition;

    /**
     * @param { import('./types.js').Report[] } reports
     */
    const annotate = (reports) => reports.map(function(report) {
      return {
        ...report,
        meta: rule.meta,
        category
      };
    });

    /**
     * @param { any } e
     *
     * @return { AnnotatedReport[] }
     */
    const fail = (e) => {

      signal && signal.throwIfAborted();

      console.error('rule <' + name + '> failed with error: ', e);

      return [
        {
          message: e.message,
          category: ruleErrorCategory
        }
      ];
    };

    try {
      const reports = runRule({
        moddleRoot,
        rule,
        config
      }, step);

      return Array.isArray(reports) ? annotate(reports) : reports.then(annotate, fail);
    } catch (e) {
      return fail(e);
    }
  };


  /**
   * @param { string } name
   * @param  { RuleConfig } config
   *
   * @return { Promise<RuleDefinition> }
   */
  Linter.prototype.resolveRule = function(name, config) {

    const {
      pkg,
      ruleName
    } = this.parseRuleName(name);

    const id = `${pkg}-${ruleName}`;

    const rule = this.cachedRules[id];

    if (rule) {
      return Promise.resolve(rule);
    }

    return Promise.resolve(this.resolver.resolveRule(pkg, ruleName)).then((ruleFactory) => {

      if (!ruleFactory) {
        throw new Error(`unknown rule <${name}>`);
      }

      const rule = this.cachedRules[id] = this.transformRule(ruleFactory(config), { pkg, ruleName });

      return rule;
    });
  };

  /**
   * @param {string} name
   *
   * @return {Promise<Config>}
   */
  Linter.prototype.resolveConfig = function(name) {

    const {
      pkg,
      configName
    } = this.parseConfigName(name);

    const id = `${pkg}-${configName}`;

    const config = this.cachedConfigs[id];

    if (config) {
      return Promise.resolve(config);
    }

    return Promise.resolve(this.resolver.resolveConfig(pkg, configName)).then((config) => {

      if (!config) {
        throw new Error(`unknown config <${name}>`);
      }

      const actualConfig = this.cachedConfigs[id] = this.normalizeConfig(config, pkg);

      return actualConfig;
    });
  };

  /**
   * Take a linter config and return list of resolved rules.
   *
   * @param { Config } config
   *
   * @return { Promise<ResolvedRuleDefinition[]> }
   */
  Linter.prototype.resolveRules = function(config) {

    return this.resolveConfiguredRules(config).then((rulesConfig) => {

      // parse rule values
      const parsedRules = Object.entries(rulesConfig).map(([ name, value ]) => {
        const {
          category,
          config
        } = this.parseRuleValue(value);

        return {
          name,
          category,
          config
        };
      });

      // filter only for enabled rules
      const enabledRules = parsedRules.filter(definition => definition.category !== 'off');

      // load enabled rules
      const loaders = enabledRules.map((definition) => {

        const {
          name,
          config
        } = definition;

        return this.resolveRule(name, config).then(function(rule) {
          return {
            ...definition,
            rule
          };
        });
      });

      return Promise.all(loaders);
    });
  };

  /**
   * @param { Config } config
   *
   * @return { Promise<RuleConfigs> }
   */
  Linter.prototype.resolveConfiguredRules = function(config) {

    let parents = config.extends;

    if (typeof parents === 'string') {
      parents = [ parents ];
    }

    if (typeof parents === 'undefined') {
      parents = [];
    }

    return Promise.all(
      parents.map((configName) => {
        return this.resolveConfig(configName).then((config) => {
          return this.resolveConfiguredRules(config);
        });
      })
    ).then((inheritedRules) => {

      const overrideRules = this.normalizeConfig(config, productName).rules;

      const rules = [ ...inheritedRules, overrideRules ].reduce((rules, currentRules) => {
        return {
          ...rules,
          ...currentRules
        };
      }, {});

      return rules;
    });
  };


  /**
   * Lint the given model root, using the specified linter config.
   *
   * Pass `options` to lint in slices of `options.timeSlice` milliseconds
   * (default: 5), yielding to the host in between, and to stop once
   * `options.signal` is aborted. The model must not change while linting;
   * abort and lint again instead.
   *
   * @param { ModdleElement } moddleRoot
   * @param { Config } [config] the linter configuration to use
   * @param { LintOptions } [options]
   *
   * @return { Promise<LintResults> } lint results, keyed by rule names
   */
  Linter.prototype.lint = async function(moddleRoot, config, options) {

    config = config || this.config;

    const step = options && createStep(options);
    const signal = options && options.signal;

    // load rules
    const ruleDefinitions = await this.resolveRules(config);

    signal && signal.throwIfAborted();

    /**
     * @type { LintResults }
     */
    const allReports = {};

    for (const ruleDefinition of ruleDefinitions) {

      const {
        name
      } = ruleDefinition;

      const reports = await this.applyRule(moddleRoot, ruleDefinition, step, signal);

      if (reports.length) {
        allReports[name] = reports;
      }
    }

    return allReports;
  };

  /**
   * @param { import('./types.js').RuleConfig } value
   *
   * @return { { config: any, category: ReportingCategory } }
   */
  Linter.prototype.parseRuleValue = function(value) {

    let category;
    let config;

    if (Array.isArray(value)) {
      category = value[0];
      config = value[1];
    } else {
      category = value;
      config = {};
    }

    // normalize rule flag to <error> and <warn> which
    // may be upper case or a number at this point
    if (typeof category === 'string') {
      category = category.toLowerCase();
    }

    category = categoryMap[category] || category;

    return {
      config,
      category
    };
  };

  Linter.prototype.parseRuleName = function(name, localPackage = productName) {

    /**
     * We recognize the following rule name patterns:
     *
     * {RULE_NAME} => PKG = '{NAME}'
     * {NAME}/{RULE_NAME} => PKG = '{NAME}'
     * {PACKAGE_SHORTCUT}/{RULE_NAME} => PKG = '{NAME}-plugin-{PACKAGE_SHORTCUT}'
     * {NAME}-plugin-{PACKAGE_SHORTCUT}/{RULE_NAME} => PKG = '{NAME}-plugin-{PACKAGE_SHORTCUT}'
     * @scope/{PACKAGE_SHORTCUT}/{RULE_NAME} => PKG = '@scope/{NAME}-plugin-{PACKAGE_SHORTCUT}'
     * @scope/{NAME}-plugin-{PACKAGE_SHORTCUT}/{RULE_NAME} => PKG = '@scope/{NAME}-plugin-{PACKAGE_SHORTCUT}'
     *
     * where {NAME} is the name of the product, i.e. `bpmnlint`.
     */

    const match = /^(?:(?:(@[^/]+)\/)?([^@]{1}[^/]*)\/)?([^/]+)$/.exec(name);

    if (!match) {
      throw new Error(`unparseable rule name <${name}>`);
    }

    const [
      _,
      ns,
      packageName,
      ruleName
    ] = match;

    if (!packageName) {
      return {
        pkg: localPackage,
        ruleName
      };
    }

    const pkg = `${ns ? ns + '/' : '' }${prefixPackage(packageName)}`;

    return {
      pkg,
      ruleName
    };
  };


  Linter.prototype.parseConfigName = function(name) {

    /**
     * We recognize the following config name patterns:
     *
     * {NAME}:{CONFIG_NAME} => PKG = '{NAME}'
     * plugin:{PACKAGE_SHORTCUT}/{CONFIG_NAME} => PKG = '{NAME}-plugin-{PACKAGE_SHORTCUT}'
     * plugin:{NAME}-plugin-{PACKAGE_SHORTCUT}/{CONFIG_NAME} => PKG = '{NAME}-plugin-{PACKAGE_SHORTCUT}'
     * plugin:@scope/{PACKAGE_SHORTCUT}/{CONFIG_NAME} => PKG = '@scope/{NAME}-plugin-{PACKAGE_SHORTCUT}'
     * plugin:@scope/{NAME}-plugin-{PACKAGE_SHORTCUT}/{CONFIG_NAME} => PKG = '@scope/{NAME}-plugin-{PACKAGE_SHORTCUT}'
     *
     * where {NAME} is the name of the product, i.e. `bpmnlint`.
     */

    const match = configNameRegExp.exec(name);

    if (!match) {
      throw new Error(`unparseable config name <${name}>`);
    }

    const [
      _,
      ns,
      packageName,
      configName
    ] = match;

    if (!packageName) {
      return {
        pkg: productName,
        configName
      };
    }

    const pkg = `${ns ? ns + '/' : '' }${prefixPackage(packageName)}`;

    return {
      pkg,
      configName
    };
  };


  Linter.prototype.getSimplePackageName = function(name) {

    /**
     * We recognize the following package name patterns:
     *
     * {NAME} => PKG = '{NAME}'
     * {PACKAGE_SHORTCUT} => PKG = PACKAGE_SHORTCUT
     * {NAME}-plugin-{PACKAGE_SHORTCUT}' => PKG = PACKAGE_SHORTCUT
     * @scope/{PACKAGE_SHORTCUT} => PKG = '@scope/{PACKAGE_SHORTCUT}'
     * @scope/{NAME}-plugin-{PACKAGE_SHORTCUT}' => PKG = '@scope/PACKAGE_SHORTCUT'
     */

    const match = /^(?:(@[^/]+)\/)?([^/]+)$/.exec(name);

    if (!match) {
      throw new Error(`unparseable package name <${name}>`);
    }

    const [
      _,
      ns,
      packageName
    ] = match;

    return `${ns ? ns + '/' : '' }${unprefixPackage(packageName)}`;
  };


  /**
   * Validate and return validated config.
   *
   * @param  {Object} config
   * @param  {String} localPackage
   *
   * @return {Object} validated config
   */
  Linter.prototype.normalizeConfig = function(config, localPackage) {

    const rules = config.rules || {};

    const validatedRules = Object.keys(rules).reduce((normalizedRules, name) => {

      const value = rules[name];

      const {
        pkg,
        ruleName
      } = this.parseRuleName(name, localPackage);

      const normalizedName = (
        pkg === productName
          ? ruleName
          : `${this.getSimplePackageName(pkg)}/${ruleName}`
      );

      normalizedRules[normalizedName] = value;

      return normalizedRules;
    }, {});

    return {
      ...config,
      rules: validatedRules
    };
  };


  // helpers ///////////////////////////

  /**
   * @param { string } pkg
   *
   * @return { string }
   */
  function prefixPackage(pkg) {

    if (pkg === productName) {
      return productName;
    }

    if (pkg.startsWith(pluginPrefix)) {
      return pkg;
    }

    return `${ pluginPrefix }${ pkg }`;
  }


  /**
   * @param { string } pkg
   *
   * @return { string }
   */
  function unprefixPackage(pkg) {

    if (pkg.startsWith(pluginPrefix)) {
      return pkg.substring(pluginPrefix.length);
    }

    return pkg;
  }

  return Linter;
}


module.exports = {
  createLinter
};
