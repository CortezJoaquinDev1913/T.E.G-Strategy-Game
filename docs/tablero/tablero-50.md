# Tablero: 50 territorios (planisferio del Atlántico)

Archivos generados por `node tools/board/build-board.mjs` (no editar a mano):

- [`tablero-50.svg`](tablero-50.svg): colores por continente, como en la imagen de referencia.
- [`tablero-50-propietarios.svg`](tablero-50-propietarios.svg): la misma geometría coloreada por **dueño**, con trama por jugador (así se ve el estado real del juego).
- [`tablero-50.json`](tablero-50.json): datos para Angular (posiciones, caminos y estado de cada conexión).

Capas dentro del mismo `viewBox 1872×864`: `sea`, `coast`, `territories`, `routes`, `labels`, `counters`. Cada territorio es un `<path id="…">` con el ID estable de `docs/mapa.json`.

## Validación automática

El generador falla si el dibujo no coincide con `docs/mapa.json`:
- Cada territorio es una región conexa de celdas.
- Dos territorios se tocan **si y solo si** son fronteras terrestres en `mapa.json` (borde de celda compartido).
- Los que se conectan por mar quedan separados por al menos 2 celdas de agua y tienen una ruta dibujada. Las que cruzan el borde del mapa (Pacífico) salen por un lado y entran por el otro.

Resultado: **50 territorios, 63 fronteras terrestres, 23 rutas marítimas; 77 conexiones pendientes de revisión.**

## Territorios

| ID | Nombre | Continente | Celdas | Nombre (x, y) | Contador (x, y) | Conexiones (⚠ = pendiente, mar = ruta marítima) |
|---|---|---|---|---|---|---|
| `alaska` | Alaska | america-del-norte | 96 | 172, 113.2 | 172, 132 | Yukon ⚠, Kamchatka (mar, cruza el borde) ⚠ |
| `yukon` | Yukon | america-del-norte | 120 | 260, 113.2 | 260, 132 | Alaska ⚠, Canadá ⚠, Oregón ⚠ |
| `canada` | Canadá | america-del-norte | 260 | 364, 121.2 | 364, 140 | Labrador ⚠, Nueva York ⚠, Oregón, Terranova ⚠, Yukon ⚠ |
| `labrador` | Labrador | america-del-norte | 54 | 540.8, 172 (fuera) | 484, 164 | Canadá ⚠, Terranova ⚠, Groenlandia (mar) ⚠ |
| `oregon` | Oregón | america-del-norte | 148 | 276, 193.2 | 276, 212 | California, Canadá, Nueva York ⚠, Yukon ⚠ |
| `nueva-york` | Nueva York | america-del-norte | 100 | 408, 220.8 | 408, 243.2 | California ⚠, Canadá ⚠, México ⚠, Oregón ⚠, Terranova ⚠ |
| `terranova` | Terranova | america-del-norte | 96 | 492, 292.8 (fuera) | 484, 228 | Canadá ⚠, Labrador ⚠, Nueva York ⚠ |
| `california` | California | america-del-norte | 118 | 304, 340.8 (fuera) | 268, 284 | México ⚠, Nueva York ⚠, Oregón |
| `mexico` | México | america-del-norte | 100 | 484.8, 332 (fuera) | 396, 300 | California ⚠, Colombia ⚠, Nueva York ⚠ |
| `groenlandia` | Groenlandia | america-del-norte | 112 | 612, 65.2 | 612, 84 | Islandia (mar) ⚠, Labrador (mar) ⚠ |
| `colombia` | Colombia | america-del-sur | 112 | 488, 401.6 | 488, 428.8 | Brasil ⚠, México ⚠, Perú ⚠ |
| `brasil` | Brasil | america-del-sur | 351 | 604, 433.2 | 604, 452 | Argentina, Colombia ⚠, Perú ⚠, Uruguay ⚠, Sahara (mar) |
| `peru` | Perú | america-del-sur | 82 | 395.2, 484 (fuera) | 452, 476 | Brasil ⚠, Chile ⚠, Colombia ⚠ |
| `chile` | Chile | america-del-sur | 112 | 412, 529.2 | 412, 548 | Argentina ⚠, Perú ⚠, Australia (mar, cruza el borde) |
| `argentina` | Argentina | america-del-sur | 210 | 500, 561.2 | 500, 580 | Brasil, Chile ⚠, Uruguay ⚠ |
| `uruguay` | Uruguay | america-del-sur | 86 | 596, 545.2 | 596, 564 | Argentina ⚠, Brasil ⚠ |
| `islandia` | Islandia | europa | 64 | 760, 72.8 (fuera) | 756, 108 | Gran Bretaña (mar) ⚠, Groenlandia (mar) ⚠ |
| `gran-bretana` | Gran Bretaña | europa | 103 | 864, 136.8 (fuera) | 860, 180 | España (mar), Francia (mar) ⚠, Islandia (mar) ⚠ |
| `francia` | Francia | europa | 154 | 980, 233.2 | 980, 252 | Alemania ⚠, España, Italia ⚠, Gran Bretaña (mar) ⚠ |
| `espana` | España | europa | 128 | 916, 321.2 | 916, 340 | Francia, Gran Bretaña (mar), Sahara (mar) |
| `italia` | Italia | europa | 96 | 1076, 289.2 | 1076, 308 | Alemania ⚠, Francia ⚠ |
| `alemania` | Alemania | europa | 106 | 1076, 217.2 | 1076, 236 | Francia ⚠, Italia ⚠, Polonia ⚠, Suecia (mar) ⚠ |
| `polonia` | Polonia | europa | 100 | 1172, 209.2 | 1172, 228 | Alemania ⚠, Rusia ⚠ |
| `suecia` | Suecia | europa | 128 | 1140, 97.2 | 1140, 116 | Rusia ⚠, Alemania (mar) ⚠ |
| `rusia` | Rusia | europa | 433 | 1276, 121.2 | 1276, 140 | Aral ⚠, Irán ⚠, Polonia ⚠, Suecia ⚠, Turquía ⚠ |
| `sahara` | Sahara | africa | 352 | 892, 457.2 | 892, 476 | Egipto ⚠, Etiopía ⚠, Zaire ⚠, Brasil (mar), España (mar) |
| `egipto` | Egipto | africa | 140 | 1044, 449.2 | 1044, 468 | Etiopía ⚠, Israel ⚠, Sahara ⚠, Turquía (mar) |
| `etiopia` | Etiopía | africa | 156 | 1052, 537.2 | 1052, 556 | Egipto ⚠, Sahara ⚠, Zaire ⚠, Arabia (mar) ⚠, Madagascar (mar) ⚠ |
| `zaire` | Zaire | africa | 208 | 940, 577.2 | 940, 596 | Etiopía ⚠, Sahara ⚠, Sudáfrica ⚠ |
| `sudafrica` | Sudáfrica | africa | 180 | 948, 689.2 | 948, 708 | Zaire ⚠, Madagascar (mar) ⚠ |
| `madagascar` | Madagascar | africa | 77 | 1104, 632.8 (fuera) | 1100, 668 | Etiopía (mar) ⚠, Sudáfrica (mar) ⚠ |
| `turquia` | Turquía | asia | 171 | 1220, 329.2 | 1220, 348 | Irán ⚠, Israel ⚠, Rusia ⚠, Egipto (mar) |
| `israel` | Israel | asia | 129 | 1172, 425.2 | 1172, 444 | Arabia ⚠, Egipto ⚠, Turquía ⚠ |
| `arabia` | Arabia | asia | 135 | 1260, 457.2 | 1260, 476 | Irán ⚠, Israel ⚠, Etiopía (mar) ⚠ |
| `iran` | Irán | asia | 200 | 1332, 337.2 | 1332, 356 | Arabia ⚠, Aral ⚠, India ⚠, Rusia ⚠, Turquía ⚠ |
| `aral` | Aral | asia | 252 | 1396, 193.2 | 1396, 212 | China ⚠, Gobi ⚠, Irán ⚠, Mongolia ⚠, Rusia ⚠, Tartaria ⚠ |
| `india` | India | asia | 150 | 1404, 425.2 | 1404, 444 | China ⚠, Irán ⚠, Malasia ⚠ |
| `tartaria` | Tartaria | asia | 154 | 1420, 97.2 | 1420, 116 | Aral ⚠, Mongolia ⚠, Siberia ⚠, Taimir ⚠ |
| `taimir` | Taimir | asia | 96 | 1492, 24.8 (fuera) | 1452, 52 | Siberia ⚠, Tartaria ⚠ |
| `siberia` | Siberia | asia | 140 | 1540, 97.2 | 1540, 116 | Kamchatka ⚠, Mongolia ⚠, Taimir ⚠, Tartaria ⚠ |
| `mongolia` | Mongolia | asia | 200 | 1492, 177.2 | 1492, 196 | Aral ⚠, China ⚠, Gobi ⚠, Kamchatka ⚠, Siberia ⚠, Tartaria ⚠ |
| `gobi` | Gobi | asia | 100 | 1492, 257.2 | 1492, 276 | Aral ⚠, China ⚠, Mongolia ⚠ |
| `china` | China | asia | 350 | 1548, 345.2 | 1548, 364 | Aral ⚠, Gobi ⚠, India ⚠, Malasia ⚠, Mongolia ⚠, Japón (mar) ⚠ |
| `kamchatka` | Kamchatka | asia | 192 | 1656, 72.8 (fuera) | 1652, 116 | Mongolia ⚠, Siberia ⚠, Alaska (mar, cruza el borde) ⚠, Japón (mar) ⚠ |
| `malasia` | Malasia | asia | 135 | 1500, 457.2 | 1500, 476 | China ⚠, India ⚠, Borneo (mar) ⚠, Sumatra (mar) ⚠ |
| `japon` | Japón | asia | 96 | 1700, 321.2 | 1700, 340 | China (mar) ⚠, Kamchatka (mar) ⚠ |
| `sumatra` | Sumatra | oceania | 77 | 1472, 552.8 (fuera) | 1452, 588 | Borneo (mar) ⚠, Java (mar) ⚠, Malasia (mar) ⚠ |
| `borneo` | Borneo | oceania | 96 | 1604, 577.2 | 1604, 596 | Australia (mar) ⚠, Java (mar) ⚠, Malasia (mar) ⚠, Sumatra (mar) ⚠ |
| `java` | Java | oceania | 103 | 1540, 681.2 | 1540, 700 | Australia (mar) ⚠, Borneo (mar) ⚠, Sumatra (mar) ⚠ |
| `australia` | Australia | oceania | 231 | 1732, 713.2 | 1732, 732 | Borneo (mar) ⚠, Chile (mar, cruza el borde), Java (mar) ⚠ |

## Conexiones

| Tipo | Entre | Estado | Origen |
|---|---|---|---|
| terrestre | `alaska` ↔ `yukon` | **pendiente de revisión** | criterio propio |
| terrestre | `alemania` ↔ `francia` | **pendiente de revisión** | criterio propio |
| terrestre | `alemania` ↔ `italia` | **pendiente de revisión** | criterio propio |
| terrestre | `alemania` ↔ `polonia` | **pendiente de revisión** | criterio propio |
| terrestre | `arabia` ↔ `iran` | **pendiente de revisión** | criterio propio |
| terrestre | `arabia` ↔ `israel` | **pendiente de revisión** | criterio propio |
| terrestre | `aral` ↔ `china` | **pendiente de revisión** | criterio propio |
| terrestre | `aral` ↔ `gobi` | **pendiente de revisión** | criterio propio |
| terrestre | `aral` ↔ `iran` | **pendiente de revisión** | criterio propio |
| terrestre | `aral` ↔ `mongolia` | **pendiente de revisión** | criterio propio |
| terrestre | `aral` ↔ `rusia` | **pendiente de revisión** | criterio propio |
| terrestre | `aral` ↔ `tartaria` | **pendiente de revisión** | criterio propio |
| terrestre | `argentina` ↔ `brasil` | aprobada | reglamento |
| terrestre | `argentina` ↔ `chile` | **pendiente de revisión** | criterio propio |
| terrestre | `argentina` ↔ `uruguay` | **pendiente de revisión** | criterio propio |
| terrestre | `brasil` ↔ `colombia` | **pendiente de revisión** | criterio propio |
| terrestre | `brasil` ↔ `peru` | **pendiente de revisión** | criterio propio |
| terrestre | `brasil` ↔ `uruguay` | **pendiente de revisión** | criterio propio |
| terrestre | `california` ↔ `mexico` | **pendiente de revisión** | criterio propio |
| terrestre | `california` ↔ `nueva-york` | **pendiente de revisión** | criterio propio |
| terrestre | `california` ↔ `oregon` | aprobada | reglamento |
| terrestre | `canada` ↔ `labrador` | **pendiente de revisión** | criterio propio |
| terrestre | `canada` ↔ `nueva-york` | **pendiente de revisión** | criterio propio |
| terrestre | `canada` ↔ `oregon` | aprobada | reglamento |
| terrestre | `canada` ↔ `terranova` | **pendiente de revisión** | criterio propio |
| terrestre | `canada` ↔ `yukon` | **pendiente de revisión** | criterio propio |
| terrestre | `chile` ↔ `peru` | **pendiente de revisión** | criterio propio |
| terrestre | `china` ↔ `gobi` | **pendiente de revisión** | criterio propio |
| terrestre | `china` ↔ `india` | **pendiente de revisión** | criterio propio |
| terrestre | `china` ↔ `malasia` | **pendiente de revisión** | criterio propio |
| terrestre | `china` ↔ `mongolia` | **pendiente de revisión** | criterio propio |
| terrestre | `colombia` ↔ `mexico` | **pendiente de revisión** | criterio propio |
| terrestre | `colombia` ↔ `peru` | **pendiente de revisión** | criterio propio |
| terrestre | `egipto` ↔ `etiopia` | **pendiente de revisión** | criterio propio |
| terrestre | `egipto` ↔ `israel` | **pendiente de revisión** | criterio propio |
| terrestre | `egipto` ↔ `sahara` | **pendiente de revisión** | criterio propio |
| terrestre | `espana` ↔ `francia` | aprobada | reglamento |
| terrestre | `etiopia` ↔ `sahara` | **pendiente de revisión** | criterio propio |
| terrestre | `etiopia` ↔ `zaire` | **pendiente de revisión** | criterio propio |
| terrestre | `francia` ↔ `italia` | **pendiente de revisión** | criterio propio |
| terrestre | `gobi` ↔ `mongolia` | **pendiente de revisión** | criterio propio |
| terrestre | `india` ↔ `iran` | **pendiente de revisión** | criterio propio |
| terrestre | `india` ↔ `malasia` | **pendiente de revisión** | criterio propio |
| terrestre | `iran` ↔ `rusia` | **pendiente de revisión** | criterio propio |
| terrestre | `iran` ↔ `turquia` | **pendiente de revisión** | criterio propio |
| terrestre | `israel` ↔ `turquia` | **pendiente de revisión** | criterio propio |
| terrestre | `kamchatka` ↔ `mongolia` | **pendiente de revisión** | criterio propio |
| terrestre | `kamchatka` ↔ `siberia` | **pendiente de revisión** | criterio propio |
| terrestre | `labrador` ↔ `terranova` | **pendiente de revisión** | criterio propio |
| terrestre | `mexico` ↔ `nueva-york` | **pendiente de revisión** | criterio propio |
| terrestre | `mongolia` ↔ `siberia` | **pendiente de revisión** | criterio propio |
| terrestre | `mongolia` ↔ `tartaria` | **pendiente de revisión** | criterio propio |
| terrestre | `nueva-york` ↔ `oregon` | **pendiente de revisión** | criterio propio |
| terrestre | `nueva-york` ↔ `terranova` | **pendiente de revisión** | criterio propio |
| terrestre | `oregon` ↔ `yukon` | **pendiente de revisión** | criterio propio |
| terrestre | `polonia` ↔ `rusia` | **pendiente de revisión** | criterio propio |
| terrestre | `rusia` ↔ `suecia` | **pendiente de revisión** | criterio propio |
| terrestre | `rusia` ↔ `turquia` | **pendiente de revisión** | criterio propio |
| terrestre | `sahara` ↔ `zaire` | **pendiente de revisión** | criterio propio |
| terrestre | `siberia` ↔ `taimir` | **pendiente de revisión** | criterio propio |
| terrestre | `siberia` ↔ `tartaria` | **pendiente de revisión** | criterio propio |
| terrestre | `sudafrica` ↔ `zaire` | **pendiente de revisión** | criterio propio |
| terrestre | `taimir` ↔ `tartaria` | **pendiente de revisión** | criterio propio |
| marítima | `alaska` ↔ `kamchatka` | **pendiente de revisión** | criterio propio |
| marítima | `alemania` ↔ `suecia` | **pendiente de revisión** | criterio propio |
| marítima | `arabia` ↔ `etiopia` | **pendiente de revisión** | criterio propio |
| marítima | `australia` ↔ `borneo` | **pendiente de revisión** | criterio propio |
| marítima | `australia` ↔ `chile` | aprobada | reglamento |
| marítima | `australia` ↔ `java` | **pendiente de revisión** | criterio propio |
| marítima | `borneo` ↔ `java` | **pendiente de revisión** | criterio propio |
| marítima | `borneo` ↔ `malasia` | **pendiente de revisión** | criterio propio |
| marítima | `borneo` ↔ `sumatra` | **pendiente de revisión** | criterio propio |
| marítima | `brasil` ↔ `sahara` | aprobada | reglamento |
| marítima | `china` ↔ `japon` | **pendiente de revisión** | criterio propio |
| marítima | `egipto` ↔ `turquia` | aprobada | reglamento |
| marítima | `espana` ↔ `gran-bretana` | aprobada | reglamento |
| marítima | `espana` ↔ `sahara` | aprobada | reglamento |
| marítima | `etiopia` ↔ `madagascar` | **pendiente de revisión** | criterio propio |
| marítima | `francia` ↔ `gran-bretana` | **pendiente de revisión** | criterio propio |
| marítima | `gran-bretana` ↔ `islandia` | **pendiente de revisión** | criterio propio |
| marítima | `groenlandia` ↔ `islandia` | **pendiente de revisión** | criterio propio |
| marítima | `groenlandia` ↔ `labrador` | **pendiente de revisión** | criterio propio |
| marítima | `japon` ↔ `kamchatka` | **pendiente de revisión** | criterio propio |
| marítima | `java` ↔ `sumatra` | **pendiente de revisión** | criterio propio |
| marítima | `madagascar` ↔ `sudafrica` | **pendiente de revisión** | criterio propio |
| marítima | `malasia` ↔ `sumatra` | **pendiente de revisión** | criterio propio |

Las "aprobadas" salen de los ejemplos del reglamento (Francia–España, España–Sahara, Gran Bretaña–España, Brasil–Sahara, Argentina–Brasil, Chile–Australia, Turquía–Egipto, California–Oregón–Canadá). El resto es criterio mío basado en la geografía y necesita tu revisión. **Para aprobar o cambiar una conexión hay que modificarla en `docs/mapa.json`**: es la única fuente de adyacencias que usa C#.
