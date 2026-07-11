FROM node:22.17.0-bookworm-slim@sha256:b04ce4ae4e95b522112c2e5c52f781471a5cbc3b594527bcddedee9bc48c03a0 AS build

WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/package-lock.json ./server/
RUN npm ci && npm ci --prefix server
COPY . .
RUN npm run build && npm prune --omit=dev && npm prune --prefix server --omit=dev

FROM litestream/litestream:0.5.14-scratch@sha256:83f04e91edc7980095d03de58f1cca3697e1138a60e466eb11e4dcd4d5effbfa AS litestream

FROM node:22.17.0-bookworm-slim@sha256:b04ce4ae4e95b522112c2e5c52f781471a5cbc3b594527bcddedee9bc48c03a0 AS runtime

ENV NODE_ENV=production \
    LITESTREAM_CONFIG=/etc/litestream.yml
RUN apt-get update \
    && apt-get install -y --no-install-recommends util-linux \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app /app
COPY --from=litestream /usr/local/bin/litestream /usr/local/bin/litestream
COPY config/litestream.yml /etc/litestream.yml
RUN chmod 0555 /app/scripts/container-entrypoint.sh

EXPOSE 3001
ENTRYPOINT ["/app/scripts/container-entrypoint.sh"]
