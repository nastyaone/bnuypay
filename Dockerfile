FROM oven/bun:1.5.0-slim AS base
WORKDIR /app
COPY package.json bun.lock ./

FROM base AS build
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM base AS runtime
LABEL org.opencontainers.image.licenses="MIT"
RUN bun install --production --frozen-lockfile && mkdir /data && chown bun:bun /data
COPY --from=build /app/build ./build
COPY --from=build /app/static ./static
COPY LICENSE ./LICENSE
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DB_PATH=/data/bnuy.sqlite
USER bun
EXPOSE 3000
CMD ["bun", "build/index.js"]
