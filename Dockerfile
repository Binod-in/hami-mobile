# HAMI API server - production image.
# Build context: repository root. Migrations are operator-run (db:push);
# the container only runs the bundled server.

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=/pnpm:$PATH
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate

FROM base AS builder
WORKDIR /app
COPY package.json pnpm-lock.yaml .npmrc* ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
COPY package.json pnpm-lock.yaml .npmrc* ./
RUN pnpm install --frozen-lockfile --prod
COPY --from=builder /app/dist ./dist
RUN addgroup --system --gid 1001 hami \
  && adduser --system --uid 1001 --gid 1001 hami \
  && chown -R hami:hami /app
USER hami
EXPOSE 8080
CMD ["node", "dist/index.js"]
