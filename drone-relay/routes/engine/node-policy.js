"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.decideLocal = decideLocal;
/**
 * @description Decide the relay's own action. Priority: battery, timeout, shift, hold.
 * @param i - The instant's inputs.
 * @returns The action and why.
 */
function decideLocal(i) {
    if (i.remainingS <= i.returnTimeS + i.reserveS)
        return { action: 'rtl', reason: 'battery' };
    if (i.innerLinkOk)
        return { action: 'hold', reason: 'nominal' };
    if (i.innerLostForS >= i.rtlAfterS)
        return { action: 'rtl', reason: 'inner-link-timeout' };
    if (i.innerLostForS < i.detectS)
        return { action: 'hold', reason: 'nominal' };
    if (i.movedInwardM < i.hopM)
        return { action: 'shift-in', reason: 'inner-link-silent' };
    return { action: 'hold', reason: 'shifted-one-hop' };
}
//# sourceMappingURL=node-policy.js.map