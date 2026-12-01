# Brand Graphics output acceptance

## MEDIA-BRAND-MOTION-001 — actual clips repeat a static title card

The actual local renderer in `routes/render-ffmpeg.js` produces identical independently decoded RGB frames at 0.4 and 3.9 seconds in a five-second clip. Container dimensions and duration checks pass without proving motion.

Registered guard: `brand-graphics:render-output-semantics` (`tests/render-output-acceptance.mjs`). This external, never-on-install acceptance stays nonzero for the current output. The normal stream/route tests retain their narrower scope.

Done when: actual decoded frames visibly change for the intended animated clip, this guard passes, and the native ordinary-user create/download/preview workflow is verified with retained artifacts.

## MEDIA-BRAND-VOICEOVER-001 — different scripts produce identical audio

The actual local renderer emits identical decoded PCM for “Violet rivers bend at sunrise.” and “Copper gardens open at noon.” Both supply no music. The no-voice/no-music control is silent. The source audio expression depends on the presence of text, rather than speaking its words.

Registered guard: `brand-graphics:render-output-semantics`. Its audio sensitivity comparison detects ignored text; a pass alone would not prove intelligible or correct speech.

Done when: approved voiceover text becomes the correct independently recognized or listened-to spoken words in the actual downloaded clip, the silent control remains silent, owner/provider admission remains enforced, and native preview and download are verified.
