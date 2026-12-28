# T.E.G Strategy Game

Juego de conquista **local y por turnos** (varios jugadores en el mismo navegador), original y hecho desde cero, inspirado en un clásico juego de mesa de conquista. De 2 a 4 participantes, cada uno **humano o bot**. El mapa usa nombres reales de países, pero las fronteras, el dibujo y el arte son propios.

> No está afiliado ni respaldado por el juego comercial que lo inspira ni por su editorial.

Qué trae: 50 países en 6 continentes, combate con dados, refuerzos, tarjetas y canjes, misiones secretas en todas las partidas (2, 3 y 4 jugadores) más un objetivo común, estadísticas y puntaje al terminar, bots que juegan con las mismas reglas que los humanos, partidas que se guardan y se retoman, y una interfaz de estilo arcade pensada para pasarse el teclado o el celular entre jugadores.

## Reglas y mapa

| Documento | Qué es |
|---|---|
| [`docs/reglas.md`](docs/reglas.md) | Las reglas, fuente de verdad del motor (cada regla tiene al menos un test) |
| [`docs/mapa.md`](docs/mapa.md) y [`docs/mapa.json`](docs/mapa.json) | Países, continentes y fronteras (el JSON lo embebe el backend y lo valida el frontend) |
| [`docs/tablero/`](docs/tablero/) | El tablero dibujado: SVG, JSON de geometría y tabla de territorios (generados, ver más abajo) |

Resumen: se reparten los países al azar según una semilla; hay dos vueltas de colocación inicial; después, en cada turno, se **refuerza** (con canje de tarjetas si corresponde), se **ataca** con dados (gana el defensor en los empates), se **reagrupa** y se cobra una tarjeta si hubo conquistas. Cada participante recibe una **misión secreta**, con 2, 3 o 4 jugadores. Al cumplirla, un humano **decide en privado** si sigue jugando («Sí, quiero») o cierra la partida («No, paso»); un bot que la cumple cierra la partida. La partida también termina si queda un solo jugador en pie o si alguien alcanza el objetivo común (50 países con 2 o 3 jugadores, 30 con 4). Cuando se cierra, gana el de **mayor puntaje** entre quienes cumplieron su misión y quien cerró (si hay uno solo, gana ese), y la **pantalla de resultados** muestra el anuncio y después las estadísticas de todos. El detalle está en `docs/reglas.md`.

## Arquitectura

```
Angular 22 (Signals, SVG)  --/api-->  Teg.Api  -->  Teg.Application  -->  Teg.Domain
   :4200 (proxy a :5080)              :5080          casos de uso + bot     motor puro
                                        |
                                        +--> Teg.Infrastructure (EF Core) --> PostgreSQL 17 (Docker, :5433)
```

- **Teg.Domain**: el motor de reglas, puro (sin I/O). Estado inmutable, comandos y eventos, RNG propio con semilla (SplitMix64) y jugadas legales. Misma semilla y mismos comandos dan el mismo estado y el mismo historial.
- **Teg.Application**: casos de uso (crear, jugar, jugadas legales, listar, historial, turno de bot) y la política del bot.
- **Teg.Infrastructure**: persistencia relacional con EF Core y PostgreSQL, migraciones y mapeo de estado.
- **Teg.Api**: Minimal API con errores `ProblemDetails` y documento OpenAPI en `/openapi/v1.json`.
- **frontend/**: Angular standalone con Signals. El tablero es un SVG generado desde una cuadrícula de píxeles y validado contra `docs/mapa.json`.

## Requisitos

- **.NET 10 SDK** (`backend/global.json` pide 10.0.404 o una 10.0.x más nueva; comprobalo con `dotnet --version`).
- **Node 22** y npm 10 (`node --version`).
- **Docker Desktop** (o un Docker con Compose v2) para PostgreSQL y para los tests de integración.

En Windows, si acabás de instalar el SDK y `dotnet` no se encuentra, abrí una terminal nueva (el PATH no se actualiza en las ya abiertas) o revisá que `C:\Program Files\dotnet` esté en el PATH.

## Inicio rápido

Tres terminales, en este orden, desde la raíz del repo.

**1. Base de datos**

```
docker compose up -d db
```

Levanta PostgreSQL 17 con usuario, clave y base `teg`. El puerto del host es **5433** a propósito, para no chocar con un PostgreSQL local en el 5432. La cadena de conexión está en `backend/src/Teg.Api/appsettings.Development.json` (clave `ConnectionStrings:Teg`, solo credenciales locales) y se puede reemplazar con la variable de entorno `ConnectionStrings__Teg`. Los datos viven en el volumen `teg-pgdata`. Con `docker compose ps` se ve si el contenedor está `healthy`.

**2. Backend**

```
dotnet run --project backend/src/Teg.Api --launch-profile http
```

Escucha en http://localhost:5080 en entorno Development. Al arrancar **aplica las migraciones solo en Development** (en otros entornos no toca el esquema y no hay cadena de conexión por defecto). El documento OpenAPI está en http://localhost:5080/openapi/v1.json.

**3. Frontend**

```
cd frontend
npm ci
npm start
```

Abre http://localhost:4200. El servidor de desarrollo reenvía `/api` (y `/openapi`) a `localhost:5080` (`frontend/proxy.conf.json`), así que no hace falta configurar CORS.

### Cómo se juega

1. En el inicio, **Nueva partida**: de 2 a 4 filas, con nombre, tipo (Humano o Bot) y color único. Hace falta al menos un humano. El orden de las filas es el orden de la mesa y se puede cambiar con Subir y Bajar. Se crea con **Empezar partida**.
2. Antes de cada turno humano aparece la pantalla **Empezar turno**: el objetivo secreto y las tarjetas no están en la página hasta pulsarla, para que se pueda pasar el dispositivo. Esto es **cosmético**: en modo local el servidor devuelve los datos privados solo del participante activo, pero no hay sesiones por jugador.
3. Los turnos de bot los pide el navegador al servidor **de a un paso por vez** (`POST /api/games/{id}/bot-turn`), con una pausa entre pasos y un cartel con el bot que juega. El control **Velocidad** (Normal o Rapida: 500 ms entre acciones contra 100 ms) se recuerda en el navegador. Si hay un error de red el bot se detiene y aparece **Reintentar**.
4. El botón **Ampliar** del tablero lo muestra a pantalla completa; se puede hacer zoom con la rueda, pellizco o los botones, y mover arrastrando.
5. La partida se guarda en cada jugada. Al volver al inicio, **Continuar** retoma la última partida activa; si recargás en medio de un turno de bot, continúa solo.
6. Hay un interruptor **Efecto CRT** (opcional) y se respeta `prefers-reduced-motion`.

## Tests

| Qué | Comando | Notas |
|---|---|---|
| Backend completo | `dotnet test backend/Teg.slnx` | **Necesita Docker en marcha**: los tests de integración levantan PostgreSQL con Testcontainers. Tarda unos 4 minutos. |
| Un proyecto o un filtro | `dotnet test backend/tests/Teg.Domain.Tests` o `dotnet test backend/Teg.slnx --filter "FullyQualifiedName~Combat"` | Domain y Application no necesitan Docker. |
| Frontend | `cd frontend && npm test` | Vitest dentro de `ng test` (sin modo watch), con jsdom. No necesita la API. Con `npm run test:watch` queda en modo watch. |
| Build de producción | `cd frontend && npm run build` | Compila y comprueba los presupuestos de tamaño de `angular.json`. Genera `frontend/dist/` (no versionado). |

Cantidades al escribir este documento: backend 1854 tests (Domain 1258, Application 205, Api.IntegrationTests 391) y frontend 1092 (57 archivos). Si cambian con el tiempo, no es un error: es solo una foto de ese momento.

## Flujos de desarrollo

### Tipos de la API (OpenAPI a TypeScript)

Los tipos del frontend **no se escriben a mano**: salen del documento OpenAPI de la API.

```
cd frontend
npm run gen:api      # genera src/app/core/api/schema.d.ts (se versiona)
npm run check:api    # falla (exit 1) si el archivo versionado no coincide con lo que publica la API hoy
```

- Los dos comandos **necesitan la API corriendo** en http://localhost:5080 (ver Inicio rápido). Si no está, `check:api` termina con código 2 y lo explica; no es lo mismo que una diferencia.
- `schema.d.ts` está en git para que la app compile sin la API. Después de cambiar un contrato en el backend: `npm run gen:api` y commitear el resultado.
- Los componentes importan siempre de `frontend/src/app/core/api/api-types.ts`, una fachada que deriva sus tipos de `schema.d.ts`. Hay tests que comprueban en tiempo de compilación que la fachada es el esquema generado y que los 9 comandos y los 16 eventos son uniones discriminadas por `type`.
- `openapi-typescript` declara soporte para TypeScript 5 y el proyecto usa TypeScript 6, así que `frontend/package.json` tiene una entrada `overrides` que lo permite. Sin esa entrada, `npm install` falla con `ERESOLVE`.

### Tablero

El dibujo se genera desde una cuadrícula de píxeles y falla si las adyacencias no coinciden con `docs/mapa.json`:

```
node tools/board/build-board.mjs          # escribe docs/tablero/tablero-50.{svg,json,md} y tablero-50-propietarios.svg
cd frontend && npm run sync:board         # copia tablero-50.json a la app (features/board/data/board-geometry.json)
```

La app guarda una copia versionada de la geometría. Si regenerás el tablero y no sincronizás, el test `board-sync.spec.ts` falla y te dice que corras `npm run sync:board`. `npm run sync:board -- --check` solo comprueba, sin copiar. No edites a mano ninguno de los archivos generados.

### Migraciones de la base (EF Core)

```
dotnet tool restore
dotnet ef migrations add NombreDeLaMigracion --project backend/src/Teg.Infrastructure --startup-project backend/src/Teg.Infrastructure --output-dir Persistence/Migrations
```

`dotnet tool restore` instala `dotnet-ef` (versión fijada en `.config/dotnet-tools.json`). Se usa Infrastructure como proyecto de arranque, así que no hace falta levantar la API. En Development la API aplica las migraciones pendientes al arrancar; si el modelo cambia y no hay migración, EF lo detecta y falla. Para borrar la base local (**y todas las partidas guardadas**) y empezar de cero: `docker compose down -v`.

### TDD estricto

El motor se escribió con TDD estricto: primero el test que falla, después el mínimo código para que pase, después refactor. Hay al menos un test por regla de `docs/reglas.md`, y el nombre del test cita la sección (por ejemplo `R§6`). Los tests de propiedades (FsCheck) juegan partidas enteras y comprueban los invariantes: 50 países ocupados, ejércitos mayores o iguales a 1, 50 tarjetas conservadas y versión creciente. Al agregar una regla o cambiar un contrato, empezá por el test.

## CI/CD e imágenes Docker

### La aplicación completa con Docker

No hace falta tener .NET ni Node: solo Docker. Desde la raíz del repo:

```
docker compose -f compose.app.yml up -d --build
```

Abre http://localhost:8080. Levanta PostgreSQL, corre las migraciones (un contenedor que aplica y termina), la API y la web (nginx, que reenvía `/api` a la API).

```
docker compose -f compose.app.yml logs -f          # ver qué pasa
docker compose -f compose.app.yml down             # apagar (las partidas quedan en el volumen teg-app-pgdata)
```

Es **otro proyecto de Compose** (`teg-app`): no toca la base de desarrollo de `docker-compose.yml` ni sus partidas. La clave de la base es `teg-local` y el puerto de la web solo escucha en esta máquina; se cambian con `TEG_DB_PASSWORD` (antes de crear el volumen), `TEG_WEB_PORT` y `TEG_WEB_BIND` (`0.0.0.0` la abre a tu red; el juego no tiene usuarios ni login).

Para probar que todo funciona de punta a punta (construye, levanta un proyecto aparte en el puerto 18080, crea una partida a través de la web, la relee y lo borra). En Windows, desde Git Bash:

```
bash scripts/smoke.sh
```

### Usar las imágenes publicadas

Cada push a `main` y cada tag `v*` publica tres imágenes en GitHub Container Registry, si el CI pasa:

| Imagen | Qué es |
|---|---|
| `ghcr.io/cortezjoaquindev1913/teg-api` | La API |
| `ghcr.io/cortezjoaquindev1913/teg-migrator` | Las migraciones (`dotnet ef migrations bundle`); usa `ConnectionStrings__Teg` y termina |
| `ghcr.io/cortezjoaquindev1913/teg-web` | nginx con el frontend; `API_UPSTREAM` dice a dónde reenviar `/api` |

Etiquetas: `latest` (solo `main`), `main`, `sha-<commit>` y, para un tag `v1.2.3`, `1.2.3` y `1.2`. Para levantarlas sin construir nada (PowerShell; en bash usá `export`):

```
$env:TEG_API_IMAGE="ghcr.io/cortezjoaquindev1913/teg-api:latest"
$env:TEG_MIGRATOR_IMAGE="ghcr.io/cortezjoaquindev1913/teg-migrator:latest"
$env:TEG_WEB_IMAGE="ghcr.io/cortezjoaquindev1913/teg-web:latest"
docker compose -f compose.app.yml pull
docker compose -f compose.app.yml up -d --no-build
```

Fuera de Development la API **nunca migra sola**: al actualizar, el migrador corre antes que la API (así lo ordena `compose.app.yml`).

### Qué hace cada workflow

| Archivo | Cuándo | Qué hace |
|---|---|---|
| [`ci.yml`](.github/workflows/ci.yml) | Pull requests (y desde `publish.yml`) | Tests del backend; tests y build del frontend; que `schema.d.ts` coincida con la API; Hadolint, build de las imágenes, smoke test y escaneo con Trivy (falla con vulnerabilidades CRITICAL/HIGH que tengan arreglo) |
| [`publish.yml`](.github/workflows/publish.yml) | Push a `main`, tags `v*` o a mano | Corre `ci.yml` entero y, solo si pasa, publica las imágenes. No despliega en ningún servidor |
| [`codeql.yml`](.github/workflows/codeql.yml) | Pull requests, `main` y los lunes | Análisis de seguridad del código C# y TypeScript |

[`dependabot.yml`](.github/dependabot.yml) abre PRs semanales para NuGet, npm, las actions y las imágenes base. Las actions están fijadas por SHA de commit y las herramientas (Hadolint, Trivy) por digest, en `.github/tools/Dockerfile`. Todo es gratuito en un repositorio público y el único secreto es el `GITHUB_TOKEN` que da GitHub.

### Pasos manuales en GitHub (una sola vez)

1. **Hacer públicos los paquetes.** Después del primer `publish.yml` exitoso: tu perfil → *Packages* → cada una de las tres → *Package settings* → *Change visibility* → *Public*. Nacen privados, y una vez públicos no se pueden volver a privados.
2. **Proteger `main`.** *Settings* → *Rules* → *Rulesets* → *New branch ruleset* sobre la rama por defecto: exigir pull request y marcar como checks obligatorios `Backend tests`, `Frontend tests and build`, `API types drift` y `Docker images` (opcionalmente `Analyze (csharp)` y `Analyze (javascript-typescript)`). Los nombres aparecen para elegir recién cuando corrieron al menos una vez, en un pull request.
3. **Seguridad.** En *Settings* → *Advanced Security*, activar *Dependabot alerts*, y dejar CodeQL en configuración avanzada (no activar el *default setup*, que choca con `codeql.yml`).

## Estructura del repo

```
backend/
  Teg.slnx, global.json, Directory.Build.props, Dockerfile
  src/
    Teg.Domain/          motor de reglas puro: mapa, RNG, estado, comandos, eventos, objetivos, jugadas legales
    Teg.Application/     casos de uso, puertos (IGameRepository) y bot
    Teg.Infrastructure/  EF Core: DbContext, mapeo, migraciones
    Teg.Api/             Minimal API, contratos, errores ProblemDetails, OpenAPI
  tests/
    Teg.Domain.Tests/          reglas, mapa, propiedades, repetición determinista
    Teg.Application.Tests/     casos de uso (repositorio falso) y bot
    Teg.Api.IntegrationTests/  HTTP real contra PostgreSQL (Testcontainers)
frontend/
  src/app/core/api/       cliente HTTP, fachada de tipos y esquema generado
  src/app/core/state/     store con Signals
  src/app/features/       home, new-game, game (turno, bots, fin de partida), board (SVG)
  src/app/shared/         tema (tokens, CRT) y componentes de interfaz
  scripts/                sync-board.mjs, check-api.mjs
docs/                     reglas.md, mapa.md/.json, tablero/ (generado)
tools/board/              generador del tablero
docker-compose.yml        PostgreSQL para desarrollo
compose.app.yml           la aplicación completa en contenedores
scripts/smoke.sh          prueba de punta a punta de las imágenes
.github/                  workflows, Dependabot y herramientas de CI
.config/dotnet-tools.json dotnet-ef
```

## Problemas frecuentes

| Síntoma | Causa y solución |
|---|---|
| `error during connect ... //./pipe/dockerDesktopLinuxEngine` | Docker Desktop no está en marcha. Abrilo, esperá a que diga que el motor está corriendo y repetí el comando. |
| La API no conecta a la base o pide clave | Algo más puede estar usando el puerto 5432. Este proyecto usa el **5433**: comprobá que `docker compose ps` muestra `5433->5432` y que la cadena de conexión dice `Port=5433`. |
| El puerto 5433 está ocupado | Cambiá el puerto en `docker-compose.yml` (`"5433:5432"`) y en `ConnectionStrings:Teg`, o usá `ConnectionStrings__Teg`. |
| `dotnet` no se encuentra en la terminal | Terminal nueva tras instalar el SDK, o agregá `C:\Program Files\dotnet` al PATH. En Git Bash: `export PATH="/c/Program Files/dotnet:$PATH"`. |
| `dotnet test` falla en `Teg.Api.IntegrationTests` | Revisá que Docker esté corriendo: ese proyecto crea su propio contenedor, no usa el de `docker compose`. |
| `npm run gen:api` o `npm run check:api` fallan | La API tiene que estar corriendo en el puerto 5080 (y la base arriba). |
| El frontend muestra errores de red | Falta la API. Las llamadas a `/api` se reenvían al 5080. |
| `npm install` falla con `ERESOLVE` por `openapi-typescript` | Falta la entrada `overrides` de `frontend/package.json` (ver Tipos de la API). Usá `npm ci`. |
| Navegadores | Pensado para Chrome, Edge y Firefox actuales. En iPhone Safari no existe la API de pantalla completa para elementos: se usa la capa a pantalla completa de la propia página. |

## Decisiones de diseño

- **Motor determinista**: RNG propio con semilla guardada con la partida (no `System.Random`, cuya secuencia no es un contrato estable). La semilla más el contador de tiradas reconstruyen el estado del generador; el mismo juego se puede reproducir. La API acepta una semilla opcional al crear la partida (la interfaz no la expone).
- **Una transacción por jugada**: guardar estado, versión y eventos ocurre en una sola transacción, con comprobación de versión (`expectedVersion`). Una versión vieja da 409 `VERSION_CONFLICT`; repetir un `commandId` da 409 `ALREADY_APPLIED` (los reintentos son idempotentes).
- **Bots por el mismo caso de uso**: el bot elige entre las jugadas legales y se aplica con las mismas validaciones que a un humano. Tiene un tope de 60 acciones por turno y cada paso se confirma por separado, así que tras una recarga se retoma donde quedó.
- **Información oculta cosmética**: es un juego local de un solo navegador. La API no filtra por usuario: solo expone los datos privados del participante activo y la interfaz los muestra tras «Empezar turno». No es un modelo de seguridad.
- **Tablero de píxeles validado contra las reglas**: la geometría sale de una cuadrícula y el generador y un test comprueban que dos países se tocan si y solo si son vecinos terrestres en `mapa.json`.
- **Tipos generados**: el contrato se define una vez, en el backend; el frontend lo consume generado y comprobado.

## Lo que no se verificó

- El aspecto y el uso en pantallas reales (320 y 375 px, tacto, lectores de pantalla) se cubrieron con tests automáticos, pero no con una revisión manual en dispositivos.
- No hay despliegue en ningún servidor: el CD solo publica las imágenes.
