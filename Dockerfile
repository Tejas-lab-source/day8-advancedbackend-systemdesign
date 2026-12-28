# One small image for all services. docker-compose.yml chooses which file to run.
FROM node:26.15.1-alpine AS web
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY src ./src
COPY web ./web
RUN npm run build:web

FROM node:26.15.1-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev
# No build step for the backend: Node runs the TypeScript files directly.
COPY src ./src
COPY scripts ./scripts
COPY --from=web /app/web/dist ./web/dist
USER node
