# File-only release artifact for the host manager; servers never run this image.
# scripts/release.sh extracts /app into /opt/cindy-host-manager/releases/<commit>.
# The manager is pure JavaScript (Node 24 built-ins such as node:sqlite plus pure-JS
# dependencies), so both stages run on the build platform and one artifact serves amd64 and
# arm64. Layers: production node_modules (changes with the lockfile) below dist (every release).
# Build context: repository root (the web UI and theme read two Desktop files).
ARG NODE_IMAGE=node:24.23.0-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f

FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
WORKDIR /src/tools/cindy-host-manager
COPY tools/cindy-host-manager/package.json tools/cindy-host-manager/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY apps/desktop/src/shared/brandMarkPaths.ts /src/apps/desktop/src/shared/
COPY apps/desktop/src/renderer/themes/colors.ts /src/apps/desktop/src/renderer/themes/
COPY tools/cindy-host-manager/ ./
RUN npm run build

FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY tools/cindy-host-manager/package.json tools/cindy-host-manager/package-lock.json ./
# No install scripts: the only native addons (ssh2, cpu-features) are optional and fall back to
# pure JS, which keeps the artifact architecture-independent.
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM scratch
COPY --from=deps /app/package.json /app/package.json
COPY --from=deps /app/node_modules /app/node_modules
COPY --from=build /src/tools/cindy-host-manager/dist /app/dist
ARG CINDY_MANAGER_BUILD_REVISION
LABEL org.opencontainers.image.revision="${CINDY_MANAGER_BUILD_REVISION}"
