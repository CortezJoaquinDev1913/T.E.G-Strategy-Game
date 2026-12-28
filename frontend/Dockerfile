# syntax=docker/dockerfile:1
# Build context: the repository root, as for the backend.
#   docker build -f frontend/Dockerfile -t teg-web:local .

FROM node:22-alpine AS build
ENV NG_CLI_ANALYTICS=false
WORKDIR /src/frontend
# The dependencies are reused while the lock file does not change.
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# The official image, run as non-root below: it is rebuilt on every nginx security release, which the "unprivileged"
# variant was not (it was still shipping a vulnerable 1.30.6 when 1.30.9 was out).
FROM nginx:1.30-alpine-slim AS web
# Alpine fixes that are newer than the base image.
RUN apk upgrade --no-cache \
    && rm /etc/nginx/conf.d/default.conf \
    && chown nginx:nginx /etc/nginx/conf.d
# Where /api is forwarded. NGINX_ENTRYPOINT_LOCAL_RESOLVERS makes the image export the DNS server of the container, so the
# upstream is resolved on each request (the web starts without the API and follows it when it is recreated).
ENV API_UPSTREAM=http://api:8080 \
    NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 \
    NGINX_ENVSUBST_FILTER="^(API_UPSTREAM|NGINX_LOCAL_RESOLVERS)$"
COPY frontend/nginx/nginx.conf /etc/nginx/nginx.conf
COPY frontend/nginx/default.conf.template /etc/nginx/templates/
COPY --from=build /src/frontend/dist/frontend/browser/ /usr/share/nginx/html/
# The nginx user, as a number.
USER 101
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 \
    CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/"]
