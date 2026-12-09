# Image for the hosted room server (Fly.io). Builds the browser code and the
# server, then keeps only what the server needs at run time.
#
# The folder layout must stay as in the repo: server.ts finds the pages by going
# five folders up from backend/dist/backend/src/main to the repo root (/app).

FROM node:22-slim AS build
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json frontend/
COPY backend/package.json backend/package-lock.json backend/
RUN cd frontend && npm ci && cd ../backend && npm ci
COPY shared shared
COPY frontend frontend
COPY backend backend
RUN cd frontend && npm run build && cd ../backend && npm run build

# Only the server's run-time packages, without TypeScript and type packages.
FROM node:22-slim AS deps
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/backend/node_modules backend/node_modules
COPY --from=build /app/backend/package.json backend/package.json
COPY --from=build /app/backend/dist backend/dist
COPY --from=build /app/frontend/public frontend/public
COPY --from=build /app/frontend/dist frontend/dist
USER node
EXPOSE 55556
CMD ["node", "backend/dist/backend/src/main/index.js"]
