FROM node:22-alpine AS frontend
WORKDIR /build
COPY frontend/package.json frontend/pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile
COPY frontend/index.html frontend/tsconfig*.json frontend/vite.config.ts ./
COPY frontend/public ./public
COPY frontend/src ./src
ENV VITE_LEGALCODE_IDENTITY=http
RUN pnpm build

FROM python:3.13-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 DJANGO_SETTINGS_MODULE=legalcode.settings.production PORT=10000
ENV LEGALCODE_COURSE_CONTENT_DIR=/app/docs/content
COPY backend/pyproject.toml ./
COPY backend/src ./src
COPY docs/content /app/docs/content
RUN pip install --no-cache-dir . \
    && useradd --system --uid 10001 legalcode \
    && install -d -m 0700 -o legalcode /app/.local/private
COPY --from=frontend /build/dist /app/web
COPY backend/start-render.sh /app/start-render.sh
USER legalcode
CMD ["/bin/sh", "/app/start-render.sh"]
