# One image for the API, the worker and migrations; the built interface is served by the API.
FROM node:24-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY backend/requirements.lock.txt backend/
RUN pip install --no-cache-dir -r backend/requirements.lock.txt
COPY backend/ backend/
COPY --from=frontend /app/frontend/dist frontend/dist
# .local holds the seeded demo credentials; it becomes a named volume in compose.
RUN useradd --create-home --uid 10001 app && mkdir .local && chown app .local
USER app
EXPOSE 8000
# The API port is reachable only from the compose network (Caddy), so trusting
# its X-Forwarded-For keeps per-IP login throttling on the real client address.
CMD ["python", "-m", "uvicorn", "backend.app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log", "--proxy-headers", "--forwarded-allow-ips=*"]
