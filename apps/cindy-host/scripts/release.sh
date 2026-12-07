#!/usr/bin/env bash
# Build, publish and roll out the cindy-host image through a private GHCR repository.
#
#   release.sh build  [--ref REF] [--arch amd64|arm64|all] [--arm-host SSH_HOST]
#   release.sh deploy TAG SSH_HOST...
#   release.sh rollback SSH_HOST...
#
# build   Packs REF (default HEAD) with `git archive`, so uncommitted edits never ship and every
#         builder sees identical sources. amd64 builds on this machine, arm64 on --arm-host (native,
#         no emulation). Each arch is pushed as TAG-<arch>, then merged into one multi-arch TAG.
#         Layer timestamps are normalized (SOURCE_DATE_EPOCH=0 + rewrite-timestamp) so an unchanged
#         layer keeps its digest even after a cache loss; a normal code change ships only the ~7 MB
#         bundle layer.
# deploy  On each host: pull TAG (only missing layers download), keep the current local image as
#         <alias>-prev, then point the host manager's CINDY_MANAGER_IMAGE alias at TAG. Running
#         instances are not touched; stop/start them in the manager to recreate on the new image.
#         The alias is kept because the manager refuses containers whose image name differs.
# rollback Points the alias back at <alias>-prev.
#
# Configuration (environment):
#   CINDY_HOST_IMAGE_REPO     image repository; default ghcr.io/<owner of the origin remote>/cindy-host.
#                             Keep it private: the image bundles the Claude Code binary.
#   CINDY_HOST_ARM_BUILDER    SSH host for arm64 builds when --arm-host is omitted.
# Credentials: run `docker login ghcr.io` yourself on each machine beforehand (write token on the
# builders, read-only token on servers). This script never reads, passes or stores a token.
set -euo pipefail

DOCKERFILE=apps/cindy-host/Dockerfile
SERVICE=cindy-host-manager.service

die() { printf 'error: %s\n' "$*" >&2; exit 1; }
log() { printf '\n==> %s\n' "$*" >&2; }

default_repo() {
  local url owner
  url="$(git remote get-url origin 2>/dev/null)" || die "set CINDY_HOST_IMAGE_REPO (no origin remote)"
  owner="$(printf '%s' "$url" | sed -nE 's#^(git@github\.com:|https://github\.com/)([^/]+)/.*#\2#p' | tr '[:upper:]' '[:lower:]')"
  [ -n "$owner" ] || die "set CINDY_HOST_IMAGE_REPO (origin is not a GitHub remote)"
  printf 'ghcr.io/%s/cindy-host' "$owner"
}
REPO="${CINDY_HOST_IMAGE_REPO:-$(default_repo)}"

build_args() { # $1 short revision, $2 platform, $3 image name
  # unpack=false: builders only push; unpacking into the local store conflicts with rewrite-timestamp.
  printf '%s\n' buildx build --progress=plain -f "$DOCKERFILE" --platform "$2" --provenance=false \
    --build-arg "CINDY_HOST_BUILD_REVISION=$1" --build-arg SOURCE_DATE_EPOCH=0 \
    --output "type=image,name=$3,push=true,rewrite-timestamp=true,unpack=false" -
}

cmd_build() {
  local ref=HEAD arch=all arm_host="${CINDY_HOST_ARM_BUILDER:-}"
  while [ $# -gt 0 ]; do
    case "$1" in
      --ref) ref="${2:?}"; shift 2 ;;
      --arch) arch="${2:?}"; shift 2 ;;
      --arm-host) arm_host="${2:?}"; shift 2 ;;
      *) die "unknown build option: $1" ;;
    esac
  done
  case "$arch" in amd64|arm64|all) ;; *) die "--arch must be amd64, arm64 or all" ;; esac
  [ "$arch" = amd64 ] || [ -n "$arm_host" ] || die "arm64 needs --arm-host SSH_HOST (or CINDY_HOST_ARM_BUILDER)"
  cd "$(git rev-parse --show-toplevel)"
  local sha short
  sha="$(git rev-parse --verify "$ref^{commit}")" || die "unknown ref: $ref"
  short="$(git rev-parse --short=12 "$sha")"
  if [ "$ref" = HEAD ] && [ -n "$(git status --porcelain -- packages apps/cindy-host scripts tools config dependency-patches package.json pnpm-lock.yaml pnpm-workspace.yaml)" ]; then
    printf 'note: uncommitted changes exist; building committed %s only.\n' "$short" >&2
  fi

  local args
  if [ "$arch" != arm64 ]; then
    log "amd64: building $REPO:$short-amd64 on this machine"
    mapfile -t args < <(build_args "$short" linux/amd64 "$REPO:$short-amd64")
    git archive --format=tar "$sha" | docker "${args[@]}"
  fi
  if [ "$arch" != amd64 ]; then
    log "arm64: building $REPO:$short-arm64 on $arm_host"
    mapfile -t args < <(build_args "$short" linux/arm64 "$REPO:$short-arm64")
    git archive --format=tar "$sha" | ssh "$arm_host" "$(printf '%q ' docker "${args[@]}")"
  fi
  if [ "$arch" = all ]; then
    log "merging $REPO:$short"
    docker buildx imagetools create -t "$REPO:$short" "$REPO:$short-amd64" "$REPO:$short-arm64"
    docker buildx imagetools inspect "$REPO:$short" | sed -n '1,/^$/p;/Platform:/p'
  fi
  printf '\nPublished. Roll out with:\n  %s deploy %s <ssh-host>...\n' "$0" "$short"
}

# Runs on the server. $1 = mode (deploy|rollback), $2 = image ref (deploy only).
REMOTE=$(cat <<'EOS'
set -euo pipefail
mode="$1"; ref="${2:-}"
# The first assignment carries the "Environment=" prefix.
alias="$(systemctl show -p Environment "$SERVICE" 2>/dev/null | sed 's/^Environment=//' | tr ' ' '\n' | sed -n 's/^CINDY_MANAGER_IMAGE=//p')"
[ -n "$alias" ] || { echo "error: CINDY_MANAGER_IMAGE not found in $SERVICE" >&2; exit 1; }
prev="$alias-prev"
id() { docker image inspect --format '{{.Id}}' "$1" 2>/dev/null || true; }
rev() { docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$1" 2>/dev/null || true; }
before="$(id "$alias")"
if [ "$mode" = deploy ]; then
  docker pull "$ref" >/dev/null
  target="$(id "$ref")"
  if [ "$target" = "$before" ]; then echo "$(hostname): $alias already at $ref"; exit 0; fi
  [ -n "$before" ] && docker tag "$alias" "$prev"
  docker tag "$ref" "$alias"
else
  [ -n "$(id "$prev")" ] || { echo "error: no $prev image to roll back to" >&2; exit 1; }
  docker tag "$prev" "$alias"
  [ -n "$before" ] && docker tag "$before" "$prev"
fi
now="$(id "$alias")"
echo "$(hostname): $alias -> ${now:7:12} (revision $(rev "$alias")); previous kept as $prev"
stale=$(docker ps -a --filter label=io.cindy.host-manager.role=service --format '{{.ID}}' | while read -r c; do
  [ "$(docker inspect --format '{{.Image}}' "$c")" = "$now" ] || docker inspect --format '{{.Name}}' "$c"; done)
if [ -n "$stale" ]; then echo "  restart these instances in the manager to use it:"; echo "$stale" | sed 's#^/#    #'; fi
EOS
)

remote() { # $1 host, rest = args for REMOTE
  local host="$1"; shift
  ssh "$host" "SERVICE=$(printf '%q' "$SERVICE") bash -s -- $(printf '%q ' "$@")" <<<"$REMOTE"
}

cmd_deploy() {
  [ $# -ge 2 ] || die "usage: deploy TAG SSH_HOST..."
  local tag="$1"; shift
  docker buildx imagetools inspect "$REPO:$tag" >/dev/null || die "$REPO:$tag is not published"
  for host in "$@"; do log "deploy $tag -> $host"; remote "$host" deploy "$REPO:$tag"; done
}

cmd_rollback() {
  [ $# -ge 1 ] || die "usage: rollback SSH_HOST..."
  for host in "$@"; do log "rollback $host"; remote "$host" rollback; done
}

case "${1:-}" in
  build) shift; cmd_build "$@" ;;
  deploy) shift; cmd_deploy "$@" ;;
  rollback) shift; cmd_rollback "$@" ;;
  *) sed -n '2,/^set -euo/p' "$0" | sed '$d'; exit 1 ;;
esac
