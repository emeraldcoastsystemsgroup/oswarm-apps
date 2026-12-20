# System

One desk for account infrastructure. System is a **pure launcher** (the `games/`
precedent): it owns no routes, bots, migrations, or data of its own — the package is
one manifest. It gathers the account-infrastructure apps that are useful on their
own but don't each need a dedicated subdomain onto a single cockpit toolbar, and
`system.oshal.ai` is that front door.

Its four tiles open the built-in **System Hub** launcher (`system/ui/index.html`) alongside
direct shortcuts to the installed sibling apps' own surfaces:

| Tile | Opens | App |
|---|---|---|
| System Hub | `/apps/system/ui/index.html` | `system` (default view — category chips, keyword search, summary counts, direct launch links, and on-demand `HEAD` install checks) |
| Identity Hub | `/api/identity/` | `identity` |
| Storage | `/api/storage/assistant/ui` | `storage` |
| Cloud Accounts | `/utilities` | `cloud` (the connector hub is a core framework surface; cloud's own screen is also reachable from System Hub) |

Every sibling app is optional so it is never installed unasked; checking installed
apps from System Hub probes each surface on demand with `HEAD` and links missing apps
straight to the App Store.

After installation, open:

```text
/cockpit/?app=system
```

The ribbon hides the generic framework tabs and the chat panel; the default view is
System Hub. The package declares the `gray` skin as its default; the operator's
chosen theme always wins.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **32 / 128 (declared)**.

No model in the loop (T0): every feature of this application is deterministic code.
<!-- oshal-rating:end -->
