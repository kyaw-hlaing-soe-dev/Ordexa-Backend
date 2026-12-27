FROM node:24-bookworm-slim AS base
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*
FROM base AS dependencies
COPY package.json package-lock.json ./
COPY prisma/schema.prisma ./prisma/schema.prisma
RUN npm ci

FROM dependencies AS build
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

FROM base AS runtime
ENV NODE_ENV=production
ENV PORT=3000
COPY --from=pruned /app/package.json ./
COPY --from=pruned /app/node_modules ./node_modules
COPY --from=pruned /app/dist ./dist
COPY --chmod=755 scripts/docker-entrypoint.sh /usr/local/bin/shop-entrypoint
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/health/live').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
ENTRYPOINT ["shop-entrypoint"]
CMD ["node", "dist/main.js"]
