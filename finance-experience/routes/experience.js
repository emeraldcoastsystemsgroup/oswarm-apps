"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HAND_OFF = exports.FINANCE_APPLICATION = void 0;
exports.createExperienceRoutes = createExperienceRoutes;
const express_1 = require("express");
/** Where the entry sends a person: the Finance application page, owned and served by the finance package. */
exports.FINANCE_APPLICATION = '/api/finance/app';
/**
 * The hand-off page. It carries no script and one address: the browser goes to the Finance application page at once,
 * and the link is there for a browser that does not follow a refresh.
 */
exports.HAND_OFF = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0; url=${exports.FINANCE_APPLICATION}">
<title>Finance</title>
</head>
<body>
<p><a href="${exports.FINANCE_APPLICATION}">Open Finance</a></p>
</body>
</html>
`;
/**
 * @description The routes of the Finance entry. Opening it is the only thing the member role allows, so the
 * `application` resource admits an active, identified caller holding an `own` grant and nothing else.
 * @param ctx The package context; application authorization must be present.
 * @returns The router: GET /app answers the hand-off page to the Finance application page.
 */
function createExperienceRoutes(ctx) {
    if (!ctx.authorization)
        throw new Error('The Finance entry requires application authorization');
    ctx.authorization.registerResource('application', {
        authorize: async ({ actor, grant, fields }) => actor.isActive && Boolean(actor.sub?.trim()) && Boolean(actor.issuer?.trim())
            && grant.scope === 'own' && fields.length === 0,
    });
    const router = (0, express_1.Router)();
    router.get('/app', (_req, res) => {
        // A page, not a redirect: a kernel relays a package's status, body and content type and no other header.
        res.status(200).type('html').send(exports.HAND_OFF);
    });
    return router;
}
//# sourceMappingURL=experience.js.map