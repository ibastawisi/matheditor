FROM node:24-slim
RUN npm install -g pnpm@12.6.0
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --store-dir /pnpm/store
COPY server.ts .
ENV NODE_ENV=production
EXPOSE 1234
# node runs the TypeScript source directly by stripping its types
CMD ["node", "server.ts"]
