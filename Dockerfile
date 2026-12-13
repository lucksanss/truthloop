# Game server (persistent process; run exactly one instance).
FROM node:22-slim
WORKDIR /app
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages ./packages
COPY apps/server ./apps/server
RUN pnpm install --frozen-lockfile --filter @truthloop/server... && pnpm --filter @truthloop/server build
ENV NODE_ENV=production
USER node
CMD ["node", "apps/server/dist/index.js"]
