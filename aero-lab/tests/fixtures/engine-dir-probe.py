"""

Usage: python engine-dir-probe.py <path to engine/service.py>
"""

import importlib.util
import json
import sys


def main() -> int:
    """@description Load service.py by path and report its resolved ENGINE_DIR.
    @returns Process exit code."""
    target = sys.argv[1]
    spec = importlib.util.spec_from_file_location("aero_lab_service_probe", target)
    if spec is None or spec.loader is None:
        sys.stderr.write("cannot load %s\n" % target)
        return 2
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    sys.stdout.write(json.dumps({"engineDir": module.ENGINE_DIR}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
