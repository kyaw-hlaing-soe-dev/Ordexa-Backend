FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
COPY prisma/schema.prisma ./prisma/schema.prisma
RUN npm ci
COPY . .
RUN npm run build

FROM build AS migration
RUN node_modules/.bin/prisma generate
USER node
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]

# Ship the expansion independently so old and new writers can coexist.
FROM migration AS customer-expansion
USER root
RUN mv prisma/migrations/20261229000000_shared_phones /app/held-shared-phones
USER node

FROM build AS pruned
RUN npm prune --omit=dev --ignore-scripts

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=pruned /app/package.json ./
COPY --from=pruned /app/node_modules ./node_modules
COPY --from=pruned /app/dist ./dist
COPY --chmod=755 scripts/docker-entrypoint.sh /usr/local/bin/shop-entrypoint
USER node
EXPOSE 3000
ENTRYPOINT ["shop-entrypoint"]
CMD ["node", "dist/main.js"]
