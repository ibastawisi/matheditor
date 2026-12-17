FROM node:24-slim AS base
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS build
RUN npm install -g pnpm@12.6.0
# PDFs are rendered by the browserless service, no local Chrome needed
ENV PUPPETEER_SKIP_DOWNLOAD=true
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY prisma ./prisma
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store
COPY . .
# NEXT_PUBLIC_* values are inlined into the client bundle at build time
ARG NEXT_PUBLIC_FASTAPI_URL
ENV NEXT_PUBLIC_FASTAPI_URL=$NEXT_PUBLIC_FASTAPI_URL
# metadataBase resolves Open Graph URLs in prerendered pages, so it's needed at build time too
ARG PUBLIC_URL
ENV PUBLIC_URL=$PUBLIC_URL
RUN --mount=type=cache,id=nextjs-cache,target=/app/.next/cache \
    pnpm exec prisma generate && pnpm build

FROM base AS runner
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV NEXT_TELEMETRY_DISABLED=1
# Cached layer for `prisma migrate deploy` only (not invalidated by app code changes)
RUN --mount=type=cache,id=npm,target=/root/.npm \
    npm install -g prisma@6.5.0
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
EXPOSE 3000
CMD ["sh", "-c", "prisma migrate deploy && node server.js"]
