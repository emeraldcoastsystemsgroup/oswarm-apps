# Covering PDF fonts

These unmodified packaged fonts provide fallback glyphs when a PDF standard font
cannot represent the document's text. The PDF embeds only used glyphs and includes
selectable Unicode mappings. Standard-font text keeps its existing face.

| Asset | Source | License |
| --- | --- | --- |
| DejaVuSans.ttf | DejaVu 2.37, distributed in fonts-dejavu-core 2.37-8 | Bitstream Vera terms; DejaVu changes are public domain |
| DroidSansFallbackFull.ttf | Android Droid, distributed in fonts-droid-fallback 1:6.0.1r16-1.1build1 | Apache 2.0 |
| NotoEmoji-Regular.ttf | [Noto Emoji at the pinned upstream revision](https://github.com/googlefonts/noto-emoji/tree/9a5261d871451f9b5183c93483cbd68ed916b1e9) | SIL Open Font License 1.1 |

The original copyright and license files are retained here. Parser provenance
records each font's exact digest and size. Noto Emoji is an outline monochrome
font; a PDF does not depend on the viewer having a color emoji font installed.
Missing glyphs produce an explicit export error instead of replacement question
marks. These assets do not claim coverage of every Unicode script or sequence.
