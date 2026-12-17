#!/bin/sh
set -eu
ENGINE="${EMBODIED_ENGINE_DIR:-/opt/embodied/engine}"
REPORTS="${EMBODIED_REPORT_DIR:-/tmp/embodied-reports}"
mkdir -p "$REPORTS"
for shipped in "$ENGINE"/policies/*; do
  [ -f "$shipped" ] || continue
  case "$shipped" in *.weights.json) continue ;; esac
  cp -f "$shipped" "$REPORTS/"
done
exec "$@"
