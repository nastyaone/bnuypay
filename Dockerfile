FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d AS base
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json bun.lock ./

FROM base AS build
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build && bun build src/lib/server/operator.ts --target=bun --packages=external --outfile=build/operator.js

FROM base AS runtime
LABEL org.opencontainers.image.licenses="MIT"
RUN bun install --production --frozen-lockfile \
  && mkdir -m 700 /data \
  && chown bun:bun /data \
  && printf '#!/bin/sh\nexec bun /app/build/operator.js "$@"\n' > /usr/local/bin/bnuy \
  && chmod 755 /usr/local/bin/bnuy
COPY --from=build /app/build ./build
COPY --from=build /app/static ./static
COPY LICENSE ./LICENSE
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DB_PATH=/data/bnuy.sqlite
USER bun
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=6s --start-period=20s --start-interval=2s --retries=3 CMD ["bnuy", "ready"]
CMD ["bun", "build/index.js"]
