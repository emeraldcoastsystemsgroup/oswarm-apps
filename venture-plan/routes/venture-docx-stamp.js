"use strict";
/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Keep the same saved plan's DOCX bytes stable across downloads and shares. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.stampVentureDocx = stampVentureDocx;
const CORE_PROPERTIES = 'docProps/core.xml';
const ZIP_DATE_MIN = Date.UTC(1980, 0, 1);
const ZIP_DATE_LIMIT = Date.UTC(2108, 0, 1);
/** The renderer supplies request-time clocks. Word metadata and ZIP entries both affect the share digest. */
async function stampVentureDocx(buffer, computedAt) {
    const JSZip = require('jszip');
    const millis = Date.parse(computedAt);
    const date = new Date(millis >= ZIP_DATE_MIN && millis < ZIP_DATE_LIMIT ? millis : ZIP_DATE_MIN);
    const stamp = date.toISOString();
    const zip = await JSZip.loadAsync(buffer);
    const core = zip.file(CORE_PROPERTIES);
    if (core) {
        const xml = await core.async('string');
        zip.file(CORE_PROPERTIES, xml.replace(/(<dcterms:(created|modified)\b[^>]*>)[^<]*(<\/dcterms:\2>)/g, (_match, open, _field, close) => open + stamp + close));
    }
    zip.forEach((_path, entry) => { entry.date = date; });
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
