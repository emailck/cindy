# Layers are ordered by how often they change so an update ships only what changed:
# system → launcher → Codex → Claude Code → runtime dependencies → host bundle (~7 MB).
# The agent binaries (~840 MB) depend only on their pinned versions and installers, not on
# host source, so source edits reuse the cached layers and identical layer digests.
# The base is pinned by its multi-arch index digest: a re-pushed upstream tag would otherwise change
# every layer above it and force servers to download the whole image again.
ARG NODE_IMAGE=node:22.22.0-bookworm-slim@sha256:dd9d21971ec4395903fa6143c2b9267d048ae01ca6d3ea96f16cb30df6187d94
FROM ${NODE_IMAGE} AS toolchain
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates python3 make g++ git \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /source
RUN corepack enable

# Pinned agent binaries. Inputs: the installer scripts, tools/<kind>/latest.json and the endpoint
# manifests used by the CDN fallback (all Node built-ins, no workspace install needed).
FROM toolchain AS agents
COPY scripts/ensure-agent-binaries.mjs scripts/agent-binary-cdn-fallback.mjs ./scripts/
COPY scripts/shared/client-endpoint-build-env.mjs ./scripts/shared/
COPY tools/shared ./tools/shared
COPY tools/claude/latest.json tools/claude/update.mjs ./tools/claude/
COPY tools/codex-package/latest.json tools/codex-package/update.mjs tools/codex-package/codex-path-launcher.sh ./tools/codex-package/
COPY config/endpoint.global.json config/endpoint.json config/endpoint-manifest-mirrors.json ./config/
RUN node scripts/ensure-agent-binaries.mjs --kinds=codex \
    && node scripts/ensure-agent-binaries.mjs --kinds=claude \
    && mkdir -p /agents/codex /agents/claude \
    && cp -a apps/codex-package-bin/linux-$(node -p process.arch)/. /agents/codex/ \
    && cp apps/claude-code-bin/linux-$(node -p process.arch)/claude /agents/claude/claude \
    && printf 'ready\n' > /agents-ready

# Workspace package manifests only. COPY caches by content, so a source edit under packages/ reruns this
# cheap stage but yields identical files and keeps the install layer below cached.
FROM toolchain AS manifests
COPY packages ./packages
RUN node -e 'const fs=require("node:fs"); for (const d of fs.readdirSync("packages")) { const f=`packages/${d}/package.json`; if (!fs.existsSync(f)) continue; fs.mkdirSync(`/manifests/packages/${d}`,{recursive:true}); fs.copyFileSync(f,`/manifests/${f}`); }'

FROM toolchain AS build
# BuildKit runs independent stages in parallel; the workspace install would then share the link with the
# ~190 MB Codex download, which aborts below 200 KB/s. Wait for the agent stage (tiny marker, still cached).
COPY --from=agents /agents-ready ./.agents-ready
# The install sees only its real inputs: lockfile, manifests, patches and the root postinstall scripts
# (with their imports). Sources are copied after it, so a code change no longer reinstalls every package.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY dependency-patches ./dependency-patches
COPY --from=manifests /manifests/packages ./packages
COPY apps/cindy-host/package.json ./apps/cindy-host/package.json
COPY scripts/ensure-agent-binaries.mjs scripts/agent-binary-cdn-fallback.mjs scripts/fix-node-pty-perms.mjs scripts/ensure-deps.mjs ./scripts/
COPY scripts/shared/client-endpoint-build-env.mjs scripts/shared/pnpm-invocation.mjs ./scripts/shared/
COPY tools/shared ./tools/shared
ENV XDT_SKIP_AGENT_BIN_INSTALL=1 ELECTRON_SKIP_BINARY_DOWNLOAD=1
# The store persists on each builder, so a lockfile change downloads only the packages that changed.
RUN --mount=type=cache,id=cindy-host-pnpm-store,target=/pnpm-store,sharing=locked \
    pnpm install --filter @cindy/host... --frozen-lockfile --prod=false --store-dir /pnpm-store
COPY packages ./packages
COPY scripts ./scripts
COPY tools ./tools
COPY config/endpoint.global.json config/endpoint.json config/endpoint-manifest-mirrors.json ./config/
COPY apps/cindy-host ./apps/cindy-host
# The build context has no .git, so the release script passes the commit; unset keeps the "unknown" fallback.
ARG CINDY_HOST_BUILD_REVISION
RUN if [ -z "$CINDY_HOST_BUILD_REVISION" ]; then unset CINDY_HOST_BUILD_REVISION; fi \
    && pnpm --filter @cindy/host build
# Only the native runtime dependency versions and the bundle leave this stage.
RUN cd apps/cindy-host && node -e 'const fs=require("node:fs"); fs.mkdirSync("/runtime/dist",{recursive:true}); const dependencies={}; for(const name of ["@napi-rs/keyring","better-sqlite3","sharp"]) dependencies[name]=name==="sharp"?require(name).versions.sharp:require(name+"/package.json").version; fs.writeFileSync("/runtime/package.json",JSON.stringify({private:true,dependencies}));' \
    && cp dist/cli.cjs /runtime/dist/cli.cjs

# Re-runs only when the dependency versions in package.json change.
FROM toolchain AS runtime-deps
COPY --from=build /runtime/package.json /runtime/package.json
RUN npm install --prefix /runtime --omit=dev

FROM ${NODE_IMAGE}
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates git libsecret-1-0 locales tzdata \
    && printf 'en_US.UTF-8 UTF-8\n' > /etc/locale.gen && locale-gen \
    && ln -snf /usr/share/zoneinfo/America/Los_Angeles /etc/localtime \
    && printf 'America/Los_Angeles\n' > /etc/timezone \
    && rm -rf /var/lib/apt/lists/*
ENV TZ=America/Los_Angeles LANG=en_US.UTF-8 LANGUAGE=en_US:en LC_ALL=en_US.UTF-8
WORKDIR /opt/cindy-host
RUN printf '#!/bin/sh\nexec node /opt/cindy-host/dist/cli.cjs "$@"\n' > /usr/local/bin/cindy-host \
    && chmod 755 /usr/local/bin/cindy-host \
    && mkdir -p /var/lib/cindy-host /var/lib/cindy-codex \
    && chown node:node /var/lib/cindy-host /var/lib/cindy-codex \
    && chmod 700 /var/lib/cindy-host /var/lib/cindy-codex
COPY --from=agents /agents/codex ./codex
COPY --from=agents /agents/claude ./claude
COPY --from=runtime-deps /runtime/ ./
COPY --from=build /runtime/dist ./dist
ENV CINDY_HOST_DATA_DIR=/var/lib/cindy-host \
    CINDY_HOST_CREDENTIAL_STORE=file \
    CINDY_HOST_AGENT=codex \
    CINDY_HOST_CODEX_BINARY=/opt/cindy-host/codex/bin/codex \
    CODEX_HOME=/var/lib/cindy-codex
USER node
ENTRYPOINT ["cindy-host"]
CMD ["serve"]
# Metadata only (no layer), declared last so the revision never invalidates a cached layer.
ARG CINDY_HOST_BUILD_REVISION
LABEL org.opencontainers.image.revision="${CINDY_HOST_BUILD_REVISION}"
