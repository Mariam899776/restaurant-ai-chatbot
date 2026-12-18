# Hugging Face Spaces runs this image and expects the app on port 7860.
# Stage 1 builds the React client; stage 2 runs the Express server that serves it.
FROM node:22-bookworm-slim AS client
WORKDIR /build
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app

# better-sqlite3 ships prebuilt binaries; the toolchain is here only as a fallback.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PORT=7860 \
    DATA_DIR=/data

COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev

COPY server ./server
COPY --from=client /build/dist ./client/dist

RUN mkdir -p /data && chown -R node:node /app /data
USER node

EXPOSE 7860
# Seed the demo restaurant only when there is no database yet, so a restart keeps its data.
CMD ["sh", "-c", "if [ ! -f /data/tabletalk.db ]; then node server/src/seed.js; fi; exec node server/src/index.js"]
