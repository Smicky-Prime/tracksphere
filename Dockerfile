# TrackSphere — single container: Bun API also serves the built frontend.
FROM oven/bun:1

WORKDIR /app

# Install dependencies first so this layer is cached across source changes.
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

# Build the frontend into /app/dist, which the API serves at runtime.
COPY . .
RUN bun run build

ENV NODE_ENV=production \
    TS_HOST=0.0.0.0 \
    PORT=3001 \
    TS_DATA_DIR=/data \
    TS_DEV_LINKS=0

# SQLite database + master.key live here; mount a volume at /data in production.
RUN mkdir -p /data
VOLUME ["/data"]

EXPOSE 3001

# Hostless sets PORT and uses hostless.yaml for its HTTP health check (/api/health).
CMD ["bun", "run", "start"]
