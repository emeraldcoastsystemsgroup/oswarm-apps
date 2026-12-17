
'use strict';

const noop = () => {};
const logger = {
  info: noop, warn: noop, error: noop, debug: noop, trace: noop, fatal: noop,
  /** @description Pino's child(); returns this same no-op logger. @returns The logger. */
  child: () => logger,
};

/**
 * @description The framework logger factory's shape, doing nothing.
 * @returns A no-op logger.
 */
function createChildLogger() {
  return logger;
}

module.exports = { createChildLogger, logger };
