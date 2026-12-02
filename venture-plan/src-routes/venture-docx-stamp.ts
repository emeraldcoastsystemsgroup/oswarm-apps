/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Keep the same saved plan's DOCX bytes stable across downloads and shares. */

const CORE_PROPERTIES = 'docProps/core.xml';
const ZIP_DATE_MIN = Date.UTC(1980, 0, 1);
const ZIP_DATE_LIMIT = Date.UTC(2108, 0, 1);

/** The renderer supplies request-time clocks. Word metadata and ZIP entries both affect the share digest. */
export async function stampVentureDocx(buffer: Buffer, computedAt: string): Promise<Buffer> {
  const JSZip = require('jszip');
  const millis = Date.parse(computedAt);
  const date = new Date(millis >= ZIP_DATE_MIN && millis < ZIP_DATE_LIMIT ? millis : ZIP_DATE_MIN);
  const stamp = date.toISOString();
  const zip = await JSZip.loadAsync(buffer);
  const core = zip.file(CORE_PROPERTIES);
  if (core) {
    const xml = await core.async('string');
    zip.file(CORE_PROPERTIES, xml.replace(
      /(<dcterms:(created|modified)\b[^>]*>)[^<]*(<\/dcterms:\2>)/g,
      (_match: string, open: string, _field: string, close: string) => open + stamp + close,
    ));
  }
  zip.forEach((_path: string, entry: { date: Date }) => { entry.date = date; });
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
