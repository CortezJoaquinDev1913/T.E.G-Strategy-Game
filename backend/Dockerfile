# syntax=docker/dockerfile:1
# Build context: the repository root (Teg.Domain embeds docs/mapa.json).
#   docker build -f backend/Dockerfile -t teg-api:local .                               API (default target)
#   docker build -f backend/Dockerfile --target migrator -t teg-migrator:local .        database migrations

FROM mcr.microsoft.com/dotnet/sdk:10.0-alpine AS restore
ENV DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
WORKDIR /src/backend
# Only what decides the restore: this layer is reused while no package changes.
COPY backend/global.json backend/Directory.Build.props ./
COPY backend/src/Teg.Api/Teg.Api.csproj src/Teg.Api/
COPY backend/src/Teg.Application/Teg.Application.csproj src/Teg.Application/
COPY backend/src/Teg.Domain/Teg.Domain.csproj src/Teg.Domain/
COPY backend/src/Teg.Infrastructure/Teg.Infrastructure.csproj src/Teg.Infrastructure/
RUN dotnet restore src/Teg.Api/Teg.Api.csproj

FROM restore AS publish
COPY docs/mapa.json /src/docs/mapa.json
COPY backend/src/ src/
RUN dotnet publish src/Teg.Api/Teg.Api.csproj --configuration Release --no-restore --output /out -p:UseAppHost=false

# The migrations as one executable, so production never depends on the API migrating by itself (it only does in Development).
FROM restore AS bundle
COPY .config/dotnet-tools.json /src/.config/
RUN dotnet tool restore
COPY docs/mapa.json /src/docs/mapa.json
COPY backend/src/ src/
RUN dotnet ef migrations bundle \
    --project src/Teg.Infrastructure \
    --startup-project src/Teg.Infrastructure \
    --configuration Release \
    --output /out/efbundle

# Applies the pending migrations to ConnectionStrings__Teg and exits.
FROM mcr.microsoft.com/dotnet/runtime:10.0-alpine AS migrator
# Alpine fixes that are newer than the base image.
RUN apk upgrade --no-cache
WORKDIR /app
COPY --from=bundle /out/efbundle ./
# PGGSSENCMODE: Npgsql probes for Kerberos (GSS) encryption, whose library Alpine lacks; the login here is by password.
ENV DOTNET_BUNDLE_EXTRACT_BASE_DIR=/tmp/efbundle PGGSSENCMODE=disable
USER $APP_UID
ENTRYPOINT ["/app/efbundle"]

FROM mcr.microsoft.com/dotnet/aspnet:10.0-alpine AS api
RUN apk upgrade --no-cache
WORKDIR /app
COPY --from=publish /out ./
# Defaults that the environment can override. PGGSSENCMODE: as in the migrator. The log level: the ASP.NET request log
# is off, because the healthcheck alone would fill it.
ENV PGGSSENCMODE=disable \
    Logging__LogLevel__Microsoft.AspNetCore=Warning
# The base image defines APP_UID as a number (1654), which Hadolint cannot see.
# hadolint ignore=DL3066
USER $APP_UID
EXPOSE 8080
# /api/map answers without the database: this is liveness, not readiness.
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
    CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/api/map"]
ENTRYPOINT ["dotnet", "Teg.Api.dll"]
