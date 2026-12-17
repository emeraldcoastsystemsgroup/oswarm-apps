
/**
 * @description Stand-in for `@/shared/deployment-mode` in isolated package tests.
 * @returns The two predicates the career engine runner imports
 */
export function deploymentModeStub() {
  return {
    demoModeEnabled: () => ['1', 'true', 'yes', 'on'].includes((process.env.DEMO_MODE || '').trim().toLowerCase()),
    isDeploymentOperatorSub: (sub) => typeof sub === 'string' && (process.env.OSHAL_OPERATOR_SUBS || '')
      .split(',').map((s) => s.trim()).filter(Boolean).includes(sub),
  };
}
