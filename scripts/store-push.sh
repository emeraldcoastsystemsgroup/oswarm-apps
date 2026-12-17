#!/usr/bin/env bash
# =============================================================================
#
# Usage, from a branch with its commits made:
#   bash scripts/store-push.sh "<pull request title>" "<pull request body>"
#   OSHAL_STORE_CI_FULL=1 bash scripts/store-push.sh ...     every store-ci job, whatever changed
#
# The gate the push runs (.githooks/pre-push) is scoped to the change by default: the publish wall and
# every structural rule, plus the suites of the packages the branch changes or reaches. The whole suite
# runs on a schedule (scripts/store-full-run.sh). The hook's last line says which ran.
#
# Agents and the operator both run this; pushing a store branch is nobody's chore.
set -uo pipefail

TITLE=${1:?usage: store-push.sh "<pull request title>" "<pull request body>"}
BODY=${2:?usage: store-push.sh "<pull request title>" "<pull request body>"}
BRANCH=$(git rev-parse --abbrev-ref HEAD)
[ "$BRANCH" != "main" ] && [ "$BRANCH" != "HEAD" ] || { echo "store-push: work on a branch, not $BRANCH" >&2; exit 1; }
git config core.hooksPath .githooks
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/store-gate-services.sh
source "$HERE/store-gate-services.sh"

RESULTS=$(mktemp -d "${TMPDIR:-/tmp}/store-push.XXXXXX")
trap 'store_gate_services_down; rm -rf "$RESULTS"' EXIT
PLAN_ARGS=(--plan)
[ "${OSHAL_STORE_CI_FULL:-0}" = "1" ] && PLAN_ARGS+=(--full)
# The plan is what the hook will decide on this same tree: which jobs run and which services they need.
STORE_CI_RESULT_FILE="$RESULTS/plan.json" node "$HERE/store-ci-local.mjs" "${PLAN_ARGS[@]}" >&2 \
  || { echo "store-push: the gate could not make its plan" >&2; exit 1; }
store_gate_planned_services "$RESULTS/plan.json" > "$RESULTS/services.txt" \
  || { echo "store-push: the plan named no services list" >&2; exit 1; }
mapfile -t SERVICES < "$RESULTS/services.txt"
if [ "${#SERVICES[@]}" -gt 0 ]; then
  echo "store-push: starting the services the plan needs: ${SERVICES[*]}" >&2
  store_gate_services_up "${SERVICES[@]}" || exit 1
else
  echo "store-push: the plan needs no test service" >&2
  store_gate_settings
fi

if ! STORE_CI_RESULT_FILE="$RESULTS/first.json" git push -u origin "$BRANCH"; then
  echo "store-push: the first push failed; trying once more in case the machine was busy (only the jobs that failed run again)" >&2
  STORE_CI_RETRY_FROM="$RESULTS/first.json" STORE_CI_RESULT_FILE="$RESULTS/second.json" git push -u origin "$BRANCH" \
    || { echo "store-push: failed twice; the checks named above are real" >&2; exit 1; }
fi
[ -n "$(gh pr list --head "$BRANCH" --state open --json number --jq '.[].number')" ] || gh pr create --base main --head "$BRANCH" --title "$TITLE" --body "$BODY" || exit 1
gh pr merge "$BRANCH" --merge --admin
