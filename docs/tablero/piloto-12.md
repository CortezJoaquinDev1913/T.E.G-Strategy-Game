# Tablero piloto: 12 territorios (recorte del Atlántico)

Archivos generados por `node tools/board/build-board.mjs pilot-12` (no editar a mano):

- [`piloto-12.svg`](piloto-12.svg): colores por continente, como en la imagen de referencia.
- [`piloto-12-propietarios.svg`](piloto-12-propietarios.svg): la misma geometría coloreada por **dueño**, con trama por jugador (así se ve el estado real del juego).
- [`piloto-12.json`](piloto-12.json): datos para Angular (posiciones, caminos y estado de cada conexión).

Capas dentro del mismo `viewBox 1040×576`: `sea`, `coast`, `territories`, `routes`, `labels`, `counters`. Cada territorio es un `<path id="…">` con el ID estable de `docs/mapa.json`.

## Validación automática

El generador falla si el dibujo no coincide con `docs/mapa.json`:
- Cada territorio es una región conexa de celdas.
- Dos territorios se tocan **si y solo si** son fronteras terrestres en `mapa.json` (borde de celda compartido).
- Los que se conectan por mar quedan separados por al menos 2 celdas de agua y tienen una ruta dibujada. Las que cruzan el borde del mapa (Pacífico) salen por un lado y entran por el otro.

Resultado: **12 territorios, 6 fronteras terrestres, 6 rutas marítimas; 7 conexiones pendientes de revisión.**

## Territorios

| ID | Nombre | Continente | Celdas | Nombre (x, y) | Contador (x, y) | Conexiones (⚠ = pendiente, mar = ruta marítima) |
|---|---|---|---|---|---|---|
| `mexico` | México | america-del-norte | 198 | 156, 161.2 | 156, 180 | Colombia ⚠ |
| `groenlandia` | Groenlandia | america-del-norte | 190 | 276, 49.2 | 276, 68 | Islandia (mar) ⚠ |
| `colombia` | Colombia | america-del-sur | 154 | 187.2, 276 (fuera) | 244, 268 | Brasil ⚠, México ⚠ |
| `brasil` | Brasil | america-del-sur | 573 | 380, 329.2 | 380, 348 | Argentina, Colombia ⚠, Sahara (mar) |
| `argentina` | Argentina | america-del-sur | 183 | 308, 491.2 | 308, 516.8 | Brasil |
| `islandia` | Islandia | europa | 88 | 516, 38.4 | 508, 84 | Gran Bretaña (mar) ⚠, Groenlandia (mar) ⚠ |
| `gran-bretana` | Gran Bretaña | europa | 123 | 688, 72.8 (fuera) | 692, 140 | España (mar), Francia (mar) ⚠, Islandia (mar) ⚠ |
| `francia` | Francia | europa | 165 | 804, 209.2 | 804, 228 | España, Gran Bretaña (mar) ⚠ |
| `espana` | España | europa | 122 | 748, 297.2 | 748, 316 | Francia, Gran Bretaña (mar), Sahara (mar) |
| `sahara` | Sahara | africa | 394 | 756, 417.2 | 756, 436 | Egipto ⚠, Zaire ⚠, Brasil (mar), España (mar) |
| `egipto` | Egipto | africa | 208 | 924, 417.2 | 924, 436 | Sahara ⚠ |
| `zaire` | Zaire | africa | 165 | 724, 505.2 | 724, 524 | Sahara ⚠ |

## Conexiones

| Tipo | Entre | Estado | Origen |
|---|---|---|---|
| terrestre | `argentina` ↔ `brasil` | aprobada | reglamento |
| terrestre | `brasil` ↔ `colombia` | **pendiente de revisión** | criterio propio |
| terrestre | `colombia` ↔ `mexico` | **pendiente de revisión** | criterio propio |
| terrestre | `egipto` ↔ `sahara` | **pendiente de revisión** | criterio propio |
| terrestre | `espana` ↔ `francia` | aprobada | reglamento |
| terrestre | `sahara` ↔ `zaire` | **pendiente de revisión** | criterio propio |
| marítima | `brasil` ↔ `sahara` | aprobada | reglamento |
| marítima | `espana` ↔ `gran-bretana` | aprobada | reglamento |
| marítima | `espana` ↔ `sahara` | aprobada | reglamento |
| marítima | `francia` ↔ `gran-bretana` | **pendiente de revisión** | criterio propio |
| marítima | `gran-bretana` ↔ `islandia` | **pendiente de revisión** | criterio propio |
| marítima | `groenlandia` ↔ `islandia` | **pendiente de revisión** | criterio propio |

Las "aprobadas" salen de los ejemplos del reglamento (Francia–España, España–Sahara, Gran Bretaña–España, Brasil–Sahara, Argentina–Brasil, Chile–Australia, Turquía–Egipto, California–Oregón–Canadá). El resto es criterio mío basado en la geografía y necesita tu revisión. **Para aprobar o cambiar una conexión hay que modificarla en `docs/mapa.json`**: es la única fuente de adyacencias que usa C#.
