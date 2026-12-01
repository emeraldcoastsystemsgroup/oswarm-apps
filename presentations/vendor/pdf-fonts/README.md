# PDF font dependency

The generated `fontkit.cjs` contains the unchanged `@pdf-lib/fontkit` 1.1.1 UMD
payload with the house change-log banner. `provenance.json` records its npm tarball
integrity, payload digest, exact versioned distribution URL and local digest.
The original upstream fontkit MIT copyright and license are retained alongside it.

Run `node presentations/vendor/pdf-fonts/vendor.mjs --check` from the store root
to verify the local parser and fixed font bytes. `--refresh` downloads only the
exact pinned parser artifact, verifies its digest, and reproduces the banner and
bundle. It requires no npm install. The renderer has no network fetch or host-font
lookup at runtime.

The parser reads only the package's fixed reviewed font files. The PDF renderer
creates independent subsets, glyph maps and Unicode maps for each export. It
refuses a grapheme for which no packaged font has coverage. It does not accept
uploaded fonts, execute font paths, or expose the parser as a general tool.
