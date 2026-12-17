import config from './authorization.config.mjs';
export default { ...config, test: { ...config.test, include: ['face-browser.spec.ts'] } };
