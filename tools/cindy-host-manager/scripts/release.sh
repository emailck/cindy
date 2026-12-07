#!/usr/bin/env bash
# Build, publish and roll out the host manager as versioned releases.
#
#   release.sh build    [--ref REF]
#   release.sh migrate  TAG SSH_HOST...   one-time switch of a host to the release layout
#   release.sh deploy   TAG SSH_HOST...
#   release.sh rollback SSH_HOST...
#
# Layout on each server (run users and data directories stay unchanged):
#   /opt/cindy-host-manager/releases/<commit>/{package.json,node_modules,dist}
#   /opt/cindy-host-manager/current  -> releases/<commit>   (systemd starts from here)
#   /opt/cindy-host-manager/previous -> the release before current
#
# build    Packs REF (default HEAD) with `git archive` and pushes a file-only image
#          <repo>:<commit> for amd64 and arm64 (same pure-JS content, built natively once).
# migrate  Installs TAG, points `current` at it and adds a drop-in to every
#          cindy-host-manager*.service so it starts from `current` with its existing Node binary.
#          If a unit does not come back healthy, the drop-ins are removed and the old start
#          command is restored. Running CLI instances are not affected by a manager restart.
# deploy   Installs TAG, switches `current`, restarts the manager units and checks they are active
#          and answer HTTP on their port; on failure it switches back to the previous release.
#          Refuses hosts that have not been migrated.
# rollback Switches `current` to `previous` and restarts.
#
# Configuration: CINDY_MANAGER_IMAGE_REPO (default ghcr.io/<owner of origin>/cindy-host-manager;
# keep it private). Run `docker login ghcr.io` yourself on each machine beforehand; this script
# never reads, passes or stores a token. Remote commands need root or passwordless sudo.
set -euo pipefail

DOCKERFILE=tools/cindy-host-manager/Dockerfile

die() { printf 'error: %s\n' "$*" >&2; exit 1; }
log() { printf '\n==> %s\n' "$*" >&2; }

default_repo() {
  local url owner
  url="$(git remote get-url origin 2>/dev/null)" || die "set CINDY_MANAGER_IMAGE_REPO (no origin remote)"
  owner="$(printf '%s' "$url" | sed -nE 's#^(git@github\.com:|https://github\.com/)([^/]+)/.*#\2#p' | tr '[:upper:]' '[:lower:]')"
  [ -n "$owner" ] || die "set CINDY_MANAGER_IMAGE_REPO (origin is not a GitHub remote)"
  printf 'ghcr.io/%s/cindy-host-manager' "$owner"
}
REPO="${CINDY_MANAGER_IMAGE_REPO:-$(default_repo)}"

cmd_build() {
  local ref=HEAD
  while [ $# -gt 0 ]; do
    case "$1" in
      --ref) ref="${2:?}"; shift 2 ;;
      *) die "unknown build option: $1" ;;
    esac
  done
  cd "$(git rev-parse --show-toplevel)"
  local sha short
  sha="$(git rev-parse --verify "$ref^{commit}")" || die "unknown ref: $ref"
  short="$(git rev-parse --short=12 "$sha")"
  if [ "$ref" = HEAD ] && [ -n "$(git status --porcelain -- tools/cindy-host-manager apps/desktop/src/shared/brandMarkPaths.ts apps/desktop/src/renderer/themes/colors.ts)" ]; then
    printf 'note: uncommitted changes exist; building committed %s only.\n' "$short" >&2
  fi
  log "building $REPO:$short (amd64 + arm64)"
  # unpack=false: the builder only pushes; local unpacking conflicts with rewrite-timestamp.
  git archive --format=tar "$sha" | docker buildx build --progress=plain -f "$DOCKERFILE" \
    --platform linux/amd64,linux/arm64 --provenance=false \
    --build-arg "CINDY_MANAGER_BUILD_REVISION=$short" --build-arg SOURCE_DATE_EPOCH=0 \
    --output "type=image,name=$REPO:$short,push=true,rewrite-timestamp=true,unpack=false" -
  printf '\nPublished %s:%s. Roll out with:\n  %s deploy %s <ssh-host>...\n' "$REPO" "$short" "$0" "$short"
}

# Runs on the server. $1 = mode (migrate|deploy|rollback), $2 = image ref, $3 = tag.
REMOTE=$(cat <<'EOS'
set -euo pipefail
mode="$1"; ref="${2:-}"; tag="${3:-}"
ROOT=/opt/cindy-host-manager; REL=$ROOT/releases; DROPIN=10-release-layout.conf
S=""; [ "$(id -u)" = 0 ] || S="sudo -n"
fail() { echo "error: $*" >&2; exit 1; }
units="$(systemctl list-units --type=service --all --no-legend --plain 'cindy-host-manager*' | awk '{print $1}')"
[ -n "$units" ] || fail "no cindy-host-manager*.service units on $(hostname)"
env_of() { systemctl show -p Environment --value "$1" | tr ' ' '\n' | sed -n "s/^$2=//p"; }
migrated() { local u; for u in $units; do [ "$(systemctl show -p WorkingDirectory --value "$u")" = "$ROOT/current" ] || return 1; done; }
install_release() {
  if [ -f "$REL/$tag/dist/main.js" ]; then echo "release $tag already installed"; return 0; fi
  docker pull -q "$ref" >/dev/null
  local cid tmp; cid="$(docker create "$ref" true)"; tmp="$(mktemp -d)"
  docker cp "$cid:/app" "$tmp/app" >/dev/null; docker rm "$cid" >/dev/null
  [ -f "$tmp/app/dist/main.js" ] || { rm -rf "$tmp"; fail "$ref has no /app/dist/main.js"; }
  $S mkdir -p "$REL"; $S rm -rf "$REL/.$tag.tmp"
  $S cp -a "$tmp/app" "$REL/.$tag.tmp"; rm -rf "$tmp"
  $S chown -R root:root "$REL/.$tag.tmp"; $S chmod -R u+rwX,go+rX,go-w "$REL/.$tag.tmp"
  $S mv -T "$REL/.$tag.tmp" "$REL/$tag"
  echo "installed release $tag"
}
point() { # $1 link name, $2 target relative to ROOT
  $S ln -sfn "$2" "$ROOT/.$1.tmp" && $S mv -Tf "$ROOT/.$1.tmp" "$ROOT/$1"
}
switch_to() { # $1 = release dir relative to ROOT
  local prev; prev="$(readlink "$ROOT/current" 2>/dev/null || true)"
  point current "$1"
  if [ -n "$prev" ] && [ "$prev" != "$1" ]; then point previous "$prev"; fi
}
restart_all() { local u; for u in $units; do $S systemctl restart "$u"; done; }
healthy() {
  local u port listen origin host code i
  for u in $units; do
    port="$(env_of "$u" CINDY_MANAGER_PORT)"; port="${port:-8787}"
    listen="$(env_of "$u" CINDY_MANAGER_HOST)"; listen="${listen:-127.0.0.1}"
    # The manager rejects any Host header other than its configured origin's host.
    origin="$(env_of "$u" CINDY_MANAGER_ORIGIN)"; origin="${origin:-http://$listen:$port}"
    host="${origin#*://}"; host="${host%%/*}"
    for i in 1 2 3 4 5 6 7 8 9 10; do
      code="$(curl -s -o /dev/null -m 5 -w '%{http_code}' -H "Host: $host" "http://127.0.0.1:$port/" || true)"
      systemctl is-active -q "$u" && case "$code" in 2??|3??|401) break ;; esac
      [ "$i" = 10 ] && { echo "$u: not healthy (state $(systemctl is-active "$u"), http $code)" >&2; return 1; }
      sleep 2
    done
    echo "$u: active, http $code on port $port"
  done
}
prune() { # keep current, previous and the 3 newest releases
  local keep cur prev d
  cur="$(basename "$(readlink "$ROOT/current")")"; prev="$(basename "$(readlink "$ROOT/previous" 2>/dev/null || echo none)")"
  keep="$(ls -1t "$REL" | head -3)"
  for d in $(ls -1 "$REL"); do
    case " $cur $prev $keep " in *" $d "*) ;; *) $S rm -rf "${REL:?}/$d"; echo "pruned release $d" ;; esac
  done
}

case "$mode" in
  migrate)
    if migrated; then echo "$(hostname): already migrated"; exit 0; fi
    install_release; switch_to "releases/$tag"
    for u in $units; do
      node="$(systemctl show -p ExecStart --value "$u" | sed -nE 's/.*path=([^ ;]+).*/\1/p')"
      [ -x "$node" ] || fail "$u: cannot determine its Node binary"
      $S mkdir -p "/etc/systemd/system/$u.d"
      printf '[Service]\nWorkingDirectory=%s/current\nExecStart=\nExecStart=%s %s/current/dist/main.js serve\n' "$ROOT" "$node" "$ROOT" \
        | $S tee "/etc/systemd/system/$u.d/$DROPIN" >/dev/null
      echo "$u: start from $ROOT/current with $node"
    done
    $S systemctl daemon-reload; restart_all
    if ! healthy; then
      echo "restoring the previous start command" >&2
      for u in $units; do $S rm -f "/etc/systemd/system/$u.d/$DROPIN"; done
      $S systemctl daemon-reload; restart_all; healthy || true
      fail "migration failed on $(hostname); old start command restored"
    fi ;;
  deploy)
    migrated || fail "$(hostname) still starts the manager from its old directory; run migrate first"
    install_release
    old="$(readlink "$ROOT/current")"
    if [ "$old" = "releases/$tag" ]; then echo "$(hostname): already on $tag"; exit 0; fi
    switch_to "releases/$tag"; restart_all
    if ! healthy; then
      point current "$old"; restart_all; healthy || true
      fail "deploy of $tag failed on $(hostname); switched back to $old"
    fi
    prune ;;
  rollback)
    migrated || fail "$(hostname) is not migrated"
    prev="$(readlink "$ROOT/previous" 2>/dev/null)" || fail "no previous release"
    switch_to "$prev"; restart_all; healthy || fail "rollback restarted but a unit is not healthy" ;;
  *) fail "unknown mode $mode" ;;
esac
echo "$(hostname): current -> $(readlink "$ROOT/current")"
EOS
)

remote() { # $1 host, rest = args for REMOTE
  local host="$1"; shift
  ssh "$host" "bash -s -- $(printf '%q ' "$@")" <<<"$REMOTE"
}

require_tag() { docker buildx imagetools inspect "$REPO:$1" >/dev/null || die "$REPO:$1 is not published"; }

case "${1:-}" in
  build) shift; cmd_build "$@" ;;
  migrate|deploy)
    mode="$1"; shift; [ $# -ge 2 ] || die "usage: $mode TAG SSH_HOST..."
    tag="$1"; shift; require_tag "$tag"
    for host in "$@"; do log "$mode $tag -> $host"; remote "$host" "$mode" "$REPO:$tag" "$tag"; done ;;
  rollback)
    shift; [ $# -ge 1 ] || die "usage: rollback SSH_HOST..."
    for host in "$@"; do log "rollback $host"; remote "$host" rollback; done ;;
  *) sed -n '2,/^set -euo/p' "$0" | sed '$d'; exit 1 ;;
esac
