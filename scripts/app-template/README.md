# Held private date-log source

This is the first bounded source slice for Maintenance Flow B. It renders the
recorded Plant Watering journey as a fixed private list and dated watering log.
The fixture contains synthetic names and dates only. It is not a free-form code
generator: the accepted spec has exactly four fields, and `private-date-log-v1`
fixes the data fields, operations, storage adapter, role catalog and screen.

```json
{
  "template": "private-date-log-v1",
  "packageName": "private-plant-watering",
  "displayName": "Plant Watering Log",
  "defaultIntervalDays": 7
}
```

Save a reviewed spec to a local JSON file, then select a new output directory:

```bash
node scripts/app-template/render.mjs --spec /tmp/plant-spec.json --out /tmp/held-plant-source
node scripts/app-template/render.mjs --verify /tmp/held-plant-source
node --test /tmp/held-plant-source/tests/journey.test.mjs
node --test scripts/app-template/render.test.mjs
```

The renderer refuses existing output paths. It only creates held files with
private directory/file modes; it performs no network, provider, installation,
publication, role-assignment or deletion operation. The package name must have a
`private-` prefix. No catalog entry, source repository path, approval or passing
runtime receipt is invented. Each proposal records its normalized spec, trusted
renderer/template digest, every package file hash and a complete held digest.
Verification regenerates the expected bytes from this checkout and rejects extra,
missing, changed or linked files, including an altered proposal receipt. A digest
identifies source for review; it confers no authority.

The generated package uses the native admitted store `query`/`put` interface and
explicit person-scoped `store.read`/`store.write` imports. Its HTTP operations and
route-backed tools bind to the own-only gardener role. Requests derive the owner
from `req.principal`; body/query owner selectors and non-person callers fail.
Plants are immutable records; Watered today creates one event keyed by plant and
UTC date. Repeating it preserves a single dated event. The next due date is the
last watering plus that plant's interval; a missing last date is due. There are
no delete or arbitrary edit operations.

The focused gate executes generated handlers with disposable file-backed host
fixtures: add, Watered today, due-date boundary, reopen, separate people/tenants,
malformed input, host refusal and page-script parsing. It proves source behavior,
not installed kernel isolation or a real browser journey. Test Lab registers the
source fixtures separately from the metadata-only installed readiness case.

Before any release, the unchanged normal Store push gate is required because
this change touches `scripts/` and the workflow. An independent review, native
manifest/authorization admission, explicitly approved package installation,
assigned person role, real two-person browser journey and deployment data-survival
proof remain separate work. The Flow B description-to-spec model adapter,
personal executable-code installation and deployment coordinator are not supplied
by this source slice.
