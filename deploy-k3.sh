#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
KIRI_DOCKER=${KIRI_DOCKER:-/Users/aeirya/.kiri/bin/docker}
K3_CONTAINER=${K3_CONTAINER:-kiri-k8s}
KUBE_CONTEXT=${KUBE_CONTEXT:-kiri}
DOCKER_HOST=${DOCKER_HOST:-unix:///Users/aeirya/.kiri/run/docker.sock}
TMP_CONFIG=$(mktemp -d)
trap 'rm -rf "$TMP_CONFIG"' EXIT INT TERM
printf '{"auths":{}}\n' > "$TMP_CONFIG/config.json"

"$KIRI_DOCKER" --config "$TMP_CONFIG" -H "$DOCKER_HOST" pull node:22-alpine
"$KIRI_DOCKER" --config "$TMP_CONFIG" -H "$DOCKER_HOST" build -t who-first-room:local "$ROOT"
"$KIRI_DOCKER" --config "$TMP_CONFIG" -H "$DOCKER_HOST" save who-first-room:local -o "$TMP_CONFIG/who-first-room.tar"
"$KIRI_DOCKER" --config "$TMP_CONFIG" -H "$DOCKER_HOST" cp "$TMP_CONFIG/who-first-room.tar" "$K3_CONTAINER:/tmp/who-first-room.tar"
"$KIRI_DOCKER" --config "$TMP_CONFIG" -H "$DOCKER_HOST" exec "$K3_CONTAINER" /bin/ctr -a /run/k3s/containerd/containerd.sock -n k8s.io images import /tmp/who-first-room.tar
kubectl --context "$KUBE_CONTEXT" apply -f "$ROOT/k8s/room-service.yaml"
kubectl --context "$KUBE_CONTEXT" rollout restart deployment/who-first-room
kubectl --context "$KUBE_CONTEXT" rollout status deployment/who-first-room
