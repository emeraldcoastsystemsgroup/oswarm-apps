# Games

The focused oshal game launcher. It opens onto the static **Games Hub** and keeps direct cockpit toolbar tiles for optional games:

- **Games Hub** (`/apps/games/ui/index.html`) filters installed game modes (`Tabletop RPG`, `Game Night`, `Big Screen / TV`, `Phone Clicker`), supports allowlisted bookmarkable filter URLs (`?category=&q=`), live game/mode/readiness summary chips, keyboard Arrow/Escape navigation, **Clear filters**, **Copy catalog JSON**, direct links to each game mode, and an on-demand same-origin `HEAD` check showing Store install guidance when an optional game is not installed yet.
- **D&D** opens the AI Dungeon Master table (`/api/dnd/table` and TV Mode).
- **Game Show** opens the main game-night stage (`/api/game-show/stage`, Big Screen, Phone Clicker, and Host Desk).

The launcher owns no game routes, bots, or data. It depends optionally on the existing `dnd` and
`game-show` packages and links directly to their authenticated surfaces.

After installation, open:

```text
/cockpit/?app=games
```

The toolbar inherits the operator's selected swarm control-plane theme.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **32 / 128 (declared)**.

No model in the loop (T0): every feature of this application is deterministic code.
<!-- oshal-rating:end -->
