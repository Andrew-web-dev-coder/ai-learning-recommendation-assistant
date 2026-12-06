FROM node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS node-base

FROM node-base AS build
WORKDIR /build
# The optional build CA is only mounted for npm. It never enters the image.
RUN --mount=type=bind,source=.,target=/source \
    --mount=type=tmpfs,target=/root/.npm \
    --mount=type=secret,id=build_ca \
    set -eu; \
    if [ -s /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi; \
    cp -R /source/index.html /source/package*.json /source/tsconfig*.json /source/vite.config.ts /source/src /source/server .; \
    npm ci --no-audit --no-fund; \
    npm run build; \
    npm prune --omit=dev --no-audit --no-fund; \
    find server -name '*.test.ts' -delete; \
    mkdir /release; \
    mv package.json package-lock.json node_modules dist server /release/; \
    chmod -R a+rX,go-w /release

FROM node-base AS production
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=build /release/ ./
USER node
EXPOSE 8080
# Run the npm start entry point directly so Node receives container signals.
CMD ["node", "server/index.ts", "--serve-frontend"]
