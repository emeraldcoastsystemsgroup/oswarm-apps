"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.boardModel = void 0;
exports.boardFailure = boardFailure;
const node_path_1 = __importDefault(require("node:path"));
// eslint-disable-next-line @typescript-eslint/no-var-requires
exports.boardModel = require(node_path_1.default.join(__dirname, '..', 'tools', 'circuit-lab-board-model.js'));
/** @description A board validation failure carries the field it names. */
function boardFailure(error) {
    const e = error;
    return e && typeof e.field === 'string' ? { field: e.field, message: String(e.message) } : null;
}
