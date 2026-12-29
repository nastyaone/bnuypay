FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d AS base
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json bun.lock ./

FROM base AS build
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM base AS runtime
LABEL org.opencontainers.image.licenses="MIT"
RUN bun install --production --frozen-lockfile && mkdir -m 700 /data && chown bun:bun /data
COPY --from=build /app/build ./build
COPY --from=build /app/static ./static
COPY LICENSE ./LICENSE
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DB_PATH=/data/bnuy.sqlite
USER bun
EXPOSE 3000
CMD ["bun", "build/index.js"]
