/**
 * @typedef { {
 *   signal?: AbortSignal,
 *   timeSlice?: number,
 *   yieldToMain?: () => Promise<void>
 * } } LintOptions
 *
 * @typedef { {
 *   step: () => Promise<void> | void,
 *   checkAborted: () => void
 * } } Scheduler
 */

const DEFAULT_TIME_SLICE = 5;

const now = () => performance.now();

/**
 * Yield to the host's event loop, preferring `scheduler.yield()`
 * where available, so pending input is handled first.
 *
 * @return { Promise<void> }
 */
function defaultYieldToMain() {

  // @ts-ignore
  const scheduler = globalThis.scheduler;

  if (scheduler && typeof scheduler.yield === 'function') {
    return scheduler.yield();
  }

  return new Promise(resolve => setTimeout(resolve, 0));
}

/**
 * Create a scheduler that keeps work in slices of `timeSlice` milliseconds
 * and stops it once `signal` is aborted.
 *
 * @param { LintOptions } [options]
 *
 * @return { Scheduler }
 */
module.exports = function createScheduler(options = {}) {

  const {
    signal,
    timeSlice = DEFAULT_TIME_SLICE,
    yieldToMain = defaultYieldToMain
  } = options;

  let deadline = now() + timeSlice;

  function checkAborted() {
    if (signal && signal.aborted) {
      throw signal.reason;
    }
  }

  /**
   * Call after each unit of work. Resolves immediately while the current
   * slice lasts, otherwise yields to the host first.
   *
   * @return { Promise<void> | void }
   */
  function step() {

    if (now() < deadline) {
      return;
    }

    return yieldToMain().then(() => {
      checkAborted();

      deadline = now() + timeSlice;
    });
  }

  return {
    step,
    checkAborted
  };
};
