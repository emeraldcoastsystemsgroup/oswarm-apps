"use strict";
/**
 * Employee self-service HTTP routes (backlog item 5).
 *
 * Employer admin routes (/self-service/grants*) pass through the employer-only
 * guarded wrapper (403 for pure self-service employee accounts, 428 confirm-gated
 * on invite and revoke). Employee read-only routes (/my/*) pass through the
 * self-service wrapper strictly scoped to the caller's verified OIDC sub.
 *
 *
 * @module payroll-routes-self-service
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerSelfServiceRoutes = registerSelfServiceRoutes;
const explicit_write_confirmation_1 = require("@/shared/security/explicit-write-confirmation");
const payroll_self_service_1 = require("./payroll-self-service");
function sendSelfServiceError(res, err) {
    if (err instanceof RangeError) {
        res.status(400).json({ error: 'invalid_self_service_input', message: err.message });
        return true;
    }
    const e = err;
    if (e?.statusCode && e?.code) {
        res.status(e.statusCode).json({ error: e.code, message: e.message || e.code });
        return true;
    }
    return false;
}
/** Register employer self-service admin routes (blocked 403 for pure employee self-service accounts). */
function mountEmployerSelfServiceRoutes(router, ctx, employerGuarded) {
    router.get('/self-service/grants', employerGuarded('selfService.list', async (_req, res, sub) => {
        const grants = await (0, payroll_self_service_1.listEmployerGrants)(ctx.pool, sub);
        res.json({ grants });
    }));
    router.post('/self-service/grants', employerGuarded('selfService.invite', async (req, res, sub) => {
        if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
            res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('self-service-invite', 'Inviting an employee to self-service'));
            return;
        }
        const b = (req.body || {});
        const employeeId = String(b.employeeId || '').trim();
        if (!employeeId) {
            res.status(400).json({ error: 'employee_id_required', message: 'Choose an employee before sending a self-service invite.' });
            return;
        }
        try {
            const result = await (0, payroll_self_service_1.inviteEmployeeSelfService)(ctx.pool, sub, employeeId, b.employeeSub);
            res.status(201).json({ ok: true, ...result });
        }
        catch (err) {
            if (!sendSelfServiceError(res, err))
                throw err;
        }
    }));
    router.post('/self-service/grants/:grantId/sync', employerGuarded('selfService.sync', async (req, res, sub) => {
        const grant = (await ctx.pool.query("SELECT grant_id, employee_id, employee_sub FROM payroll_self_service_grants WHERE grant_id = $1 AND user_sub = $2 AND status = 'active'", [String(req.params.grantId), sub])).rows[0];
        if (!grant) {
            res.status(404).json({ error: 'grant_not_found' });
            return;
        }
        const published = await (0, payroll_self_service_1.publishEmployeeSelfServiceData)(ctx.pool, sub, String(grant.employee_id), String(grant.employee_sub));
        res.json({ ok: true, grantId: grant.grant_id, ...published });
    }));
    router.delete('/self-service/grants/:grantId', employerGuarded('selfService.revoke', async (req, res, sub) => {
        if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
            res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('self-service-revoke', 'Revoking employee self-service access'));
            return;
        }
        const revoked = await (0, payroll_self_service_1.revokeEmployeeSelfService)(ctx.pool, sub, String(req.params.grantId));
        if (!revoked) {
            res.status(404).json({ error: 'grant_not_found' });
            return;
        }
        res.json({ ok: true, grant: revoked });
    }));
}
/** Register strictly employee-scoped read-only self-service routes (/my/*). */
function mountEmployeeReadRoutes(router, ctx, employeeGuarded) {
    router.get('/my/profile', employeeGuarded('my.profile', async (_req, res, sub) => {
        res.json(await (0, payroll_self_service_1.getMySelfServiceProfile)(ctx.pool, sub));
    }));
    router.get('/my/stubs', employeeGuarded('my.stubs', async (_req, res, sub) => {
        // Strictly scoped to verified OIDC sub; any query employeeId/company parameter is ignored.
        const stubs = await (0, payroll_self_service_1.listMyPayStubs)(ctx.pool, sub);
        res.json({ stubs });
    }));
    router.get('/my/stubs/:stubId', employeeGuarded('my.stub', async (req, res, sub) => {
        const stub = await (0, payroll_self_service_1.getMyPayStub)(ctx.pool, sub, String(req.params.stubId));
        if (!stub) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        res.json({ stub });
    }));
    router.get('/my/w2', employeeGuarded('my.w2', async (req, res, sub) => {
        const rawYear = String(req.query.year || '').replace(/\D/g, '').slice(0, 4);
        const year = rawYear.length === 4 ? Number(rawYear) : undefined;
        const statements = await (0, payroll_self_service_1.listMyW2Statements)(ctx.pool, sub, year);
        res.json({ statements });
    }));
}
/** Mount all employee self-service routes onto the payroll router. */
function registerSelfServiceRoutes(router, ctx, employerGuarded, employeeGuarded) {
    mountEmployerSelfServiceRoutes(router, ctx, employerGuarded);
    mountEmployeeReadRoutes(router, ctx, employeeGuarded);
}
