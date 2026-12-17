#!/bin/sh
#
# Usage -- from the host of any box running the oshal stack (the package is deployed inside the
# api container, which has the docker CLI):
#   docker exec <api-container> sh /app/workspace-shared/deployed-apps/embodied/engine/install-engine.sh
# or from a checkout of this package on a machine with docker:
#   sh embodied/engine/install-engine.sh
#
# Idempotent: re-run it whenever the Embodied tile reports the engine container is out of date.
# Env overrides: OSHAL_NETWORK (stack network), EMBODIED_ENGINE_MEM_LIMIT (default 2g).
set -eu
export MSYS_NO_PATHCONV=1
unset COMPOSE_PROJECT_NAME COMPOSE_FILE COMPOSE_PROFILES COMPOSE_PROJECT_ROOT
PROJECT=oshal-embodied-engine
WITH_PX4=0
for arg in "$@"; do case "$arg" in --with-px4) WITH_PX4=1 ;; esac; done
ENGINE_DIR=$(cd "$(dirname "$0")" && { pwd -W 2>/dev/null || pwd; })
IMAGE=oshal-embodied-engine:local
CONTAINER=oshal-embodied-engine
BRIDGE=/opt/embodied/engine/container/embodied_engine_bridge.py
say() { printf '[embodied engine] %s\n' "$*"; }
die() { printf '[embodied engine] ERROR: %s\n' "$*" >&2; exit 1; }
command -v docker >/dev/null 2>&1 \
  || die "docker CLI not found - run this inside the oshal api container or on the Docker host"
docker info >/dev/null 2>&1 || die "cannot reach the Docker daemon"
[ -f "$ENGINE_DIR/container/Dockerfile" ] || die "no container/Dockerfile under $ENGINE_DIR"
networks_of() {
  docker inspect "$1" --format '{{range $k, $v := .NetworkSettings.Networks}}{{println $k}}{{end}}' 2>/dev/null || true
}
detect_network() {
  if [ -n "${OSHAL_NETWORK:-}" ]; then printf '%s\n' "$OSHAL_NETWORK"; return; fi
  nets=$(networks_of "$(hostname)")
  if [ -z "$nets" ]; then
    api=$(docker ps --filter label=com.docker.compose.service=oshal-api --format '{{.Names}}' | head -n 1)
    if [ -n "$api" ]; then nets=$(networks_of "$api"); fi
  fi
  picked=$(printf '%s\n' "$nets" | grep -E '(^|_)oshal$' | head -n 1)
  if [ -z "$picked" ]; then
    picked=$(printf '%s\n' "$nets" | grep -v -E '^(bridge|host|none)?$' | head -n 1)
  fi
  printf '%s\n' "$picked"
}
NETWORK=$(detect_network)
[ -n "$NETWORK" ] || die "could not find the oshal stack network - set OSHAL_NETWORK"
docker network inspect "$NETWORK" >/dev/null 2>&1 || die "network $NETWORK does not exist"

# Device credentials (ADR-175): read from a file when named, never echoed; compose passes them to the container.
read_credential() { # $1 = variable name; fills it from ${1}_FILE when it is empty
  eval "cur=\${$1:-}"; eval "file=\${$1_FILE:-}"
  if [ -z "$cur" ] && [ -n "$file" ]; then
    [ -r "$file" ] || die "$1_FILE is not readable: $file"
    cur=$(tr -d ' \r\n' < "$file")
  fi
  eval "$1=\$cur"; export "$1"
}
carry_over() { # $1 = variable name; with none supplied, reuse the running engine's value (never printed)
  eval "cur=\${$1:-}"
  if [ -z "$cur" ] && docker inspect "$CONTAINER" >/dev/null 2>&1; then
    cur=$(docker inspect "$CONTAINER" --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n "s/^$1=//p" | head -n 1)
    [ -n "$cur" ] && say "$1: carried over from the running engine container"
  fi
  eval "$1=\$cur"; export "$1"
}
read_credential EMBODIED_NODE_TOKEN
read_credential EMBODIED_PX4_NODE_TOKEN
carry_over EMBODIED_NODE_TOKEN
carry_over EMBODIED_PX4_NODE_TOKEN

if [ -n "$EMBODIED_NODE_TOKEN" ]; then
  say "node rail: on - ${EMBODIED_NODE_ID:-embodied-plant} heartbeats into ${EMBODIED_API_URL:-http://oshal-api:5000}/api/embodied/nodes/heartbeat with its device credential (the owner is the account that enrolled it) and takes commands at embodied-engine:7414"
else
  say "node rail: OFF - no device credential. Enroll the node once while signed in to the cockpit: POST /api/join/enroll {\"clientId\": \"${EMBODIED_NODE_ID:-embodied-plant}\"}, save the returned token to a file only you can read, and re-run with EMBODIED_NODE_TOKEN_FILE=<that file>. The bridge alone serves meanwhile."
fi
if [ "$WITH_PX4" = 1 ]; then
  say "PX4 node: on - pulling px4io/px4-sitl (the official Dronecode SITL image, SIH physics) and starting it as embodied-px4 beside the engine (recreated together: the vehicle learns this node as its MAVLink partner on first contact)"
  export EMBODIED_PX4_ADDR="${EMBODIED_PX4_ADDR:-embodied-px4:14580}"
  COMPOSE_PROFILES=px4
  export COMPOSE_PROFILES
else
  say "PX4 node: off (add --with-px4 to fly a PX4 SIH vehicle as a node on the rail)"
fi
say "building $IMAGE from $ENGINE_DIR"
say "(official python:3.11-slim + the requirements pins; the first build downloads MuJoCo, Gymnasium and CPU-only PyTorch)"
docker build -t "$IMAGE" -f "$ENGINE_DIR/container/Dockerfile" "$ENGINE_DIR"

say "starting $CONTAINER on network $NETWORK (compose project $PROJECT)"
OSHAL_NETWORK="$NETWORK" docker compose -p "$PROJECT" -f "$ENGINE_DIR/container/compose.yaml" \
  up -d --no-build --force-recreate

got=$(docker inspect "$CONTAINER" --format '{{index .Config.Labels "com.docker.compose.project"}}')
[ "$got" = "$PROJECT" ] || die "$CONTAINER landed in compose project '$got', not '$PROJECT' - a core deploy would sweep it"

i=0
until docker exec "$CONTAINER" python -c \
  "import socket; socket.create_connection(('127.0.0.1', 7413), 2).close()" >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge 30 ]; then
    docker logs --tail 40 "$CONTAINER" >&2 || true
    die "the engine bridge did not start listening"
  fi
  sleep 1
done

say "self-test: the plant rests on its pad, climbs to the mission altitude, holds it and sweeps the ring"
if ! docker exec "$CONTAINER" python "$BRIDGE" --selftest; then
  docker logs --tail 60 "$CONTAINER" >&2 || true
  die "self-test failed - the engine container is running but not answering correctly"
fi
if [ -n "$EMBODIED_NODE_TOKEN" ]; then
  i=0
  until docker logs "$CONTAINER" 2>&1 | grep -q "heartbeat acknowledged"; do
    i=$((i + 1))
    if [ "$i" -ge 20 ]; then
      say "WARNING: the api did not acknowledge a heartbeat within 20 s - check 'docker logs $CONTAINER' (is the embodied package mounted with its /api/embodied/nodes route?)"
      break
    fi
    sleep 1
  done
  [ "$i" -lt 20 ] && say "node rail: the api acknowledged the plant's heartbeat - it is a node on the swarm"
fi
say "installed. The Embodied tile reaches the engine at embodied-engine:7413 - choose 'physics (MuJoCo)' or the rail node on Reset world."
