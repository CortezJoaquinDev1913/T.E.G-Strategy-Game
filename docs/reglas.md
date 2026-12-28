# Reglas del juego (fuente de verdad del motor C#)

Base: reglamento de **TEG clásico** (Yetem), adaptado a **2–4 participantes en un mismo navegador**.
El mapa usa **nombres reales de países**; las fronteras, el dibujo y el arte son **propios** (no se copia el
tablero comercial). El grafo de adyacencias y los continentes se definen en `docs/mapa.md` / `docs/mapa.json`. Todo lo marcado como
**[ADAPTACIÓN]** se desvía del reglamento o lo completa donde era ambiguo.

> Contrato para el motor: cada regla de este documento debe tener al menos un test xUnit.

---

## 1. Alcance de esta versión

| Tema | Estado |
|---|---|
| 50 países, 6 continentes, combate con dados, refuerzos, tarjetas y canjes | Incluido |
| Objetivos secretos (en partidas de 2, 3 y 4) + objetivo común | Incluido [ADAPTACIÓN]: el reglamento los reparte siempre, y el motor ya no los limita a 4 participantes |
| Decisión al cumplir la misión («Sí, quiero» / «No, paso»), puntaje y pantalla de resultados | Incluido [ADAPTACIÓN]: no existen en el reglamento (sección 8) |
| Participantes Humano o Bot (mínimo 1 humano), máx. 4 | Incluido |
| Pactos (entre países, mundiales, zona internacional) | **Fuera de alcance** [ADAPTACIÓN]: son acuerdos verbales entre personas y no se validan en el motor |
| Canje defensivo (variante opcional) | **Fuera de alcance** |
| Comodines («tres símbolos juntos») | **Fuera de alcance**: ningún país tiene tarjeta comodín en el mazo de 50 |
| Salas online, SignalR, sesiones por jugador | **Fuera de alcance** |
| «Enclaves» | **No existen en TEG clásico.** Su rol de victoria lo cubren los objetivos (sección 8) [ADAPTACIÓN] |

## 2. Participantes

- Entre **2 y 4**, cada uno con nombre, tipo (`Humano` | `Bot`) y **color único** de: azul, rojo, negro, amarillo, verde, magenta.
- Al menos 1 humano. Se admiten todos humanos o mezclados.
- El **orden de mesa** es el orden en que se agregan en «Nueva partida» y sigue el sentido horario. Es el orden de turnos.
- Un participante **eliminado** (0 países) se **saltea** en la rotación para siempre.
- El **«jugador de la derecha»** de X es el participante que juega inmediatamente **antes** que X en el orden de mesa (circular).
- Los bots usan **exactamente** las mismas acciones y validaciones que los humanos.
- Información oculta (objetivo secreto, **si ya lo cumplió**, tarjetas): en modo local es solo **cosmética**. La UI la muestra únicamente al participante activo tras «Empezar turno». Hasta que la partida termina, nada de lo público (eventos, historial, vista de la partida, contrato OpenAPI) delata quién cumplió su misión ni que hay una decisión pendiente; ver la sección 9.

## 3. Reparto inicial [ADAPTACIÓN en lo marcado]

Se usa una única **tirada de dados por participante** (RNG con semilla guardada en la partida; los empates se
re-tiran solo entre los empatados). Resultado: un **ranking** completo. El primero del ranking es el
**primer jugador** (quien abre cada ronda). Los siguientes jugadores siguen el orden de mesa desde él.

Cada país recibe 1 ejército del dueño. Los 50 países siempre están ocupados y nunca hay dos colores en un país.

| Participantes | Países por participante | Quién recibe el país extra | Ejércitos a colocar (vueltas) | Objetivo |
|---|---|---|---|---|
| 2 | 25 / 25 | — | 12 = 6 + 6 [ADAPTACIÓN] | Misión secreta **o** común (50 países) [ADAPTACIÓN] |
| 3 | 17 / 17 / 16 | Los 2 primeros del ranking | 8 = 5 + 3 | Misión secreta **o** común (50 países) [ADAPTACIÓN] |
| 4 | 13 / 13 / 12 / 12 | Los 2 primeros del ranking | 8 = 5 + 3 | Misión secreta **o** común (30 países) |

- **4 participantes**: se mezcla el mazo de 50 tarjetas de países y se reparten según la tabla. Luego las tarjetas
  vuelven al mazo y se mezclan de nuevo.
- **2 y 3 participantes** [ADAPTACIÓN]: el reglamento pide colocar de a un ejército alternando. En un navegador compartido
  eso es tedioso, así que el motor **asigna los países al azar y alternando**, de forma reproducible por semilla.
- **Misiones secretas** [ADAPTACIÓN]: se reparten **siempre**, una por participante y sin repetir, con 2, 3 o 4 participantes (pools y reglas del sorteo en la sección 8). Con 4 participantes el sorteo es el mismo de siempre. Con 2 y 3 se sortea **después** de repartir países y mezclar el mazo, con un generador **derivado** de la semilla (`semilla XOR sal`) que no se guarda: el generador de la partida no se toca, así que el reparto de países, el mazo y los dados de cada semilla son los mismos que antes de que esas partidas tuvieran misión.
- Totales iniciales en tablero (países + vueltas): 2 → 37 y 37; 3 → 25, 25, 24; 4 → 21, 21, 20, 20.

### Vueltas de colocación inicial
1. **Vuelta 1** (fase `ColocacionInicial`): en orden de mesa desde el primer jugador, cada participante coloca sus ejércitos de la vuelta 1 (5, o 6 si son 2) en países propios, como quiera.
2. **Vuelta 2**: igual, con los ejércitos de la vuelta 2 (3, o 6 si son 2).
3. Un bot coloca automáticamente. La acción es válida solo si el total de la vuelta se reparte entre países propios.

## 4. Estructura de turnos y rondas

- **Ronda de hostilidades** (primera ronda tras la colocación): turno = `Ataque` → `Reagrupe` → `Tarjeta`. **No hay refuerzos.**
- **Rondas siguientes**: `Refuerzo` → `Ataque` → `Reagrupe` → `Tarjeta`.
- Las fases son **ordenadas e irreversibles** en un turno. Cada una (salvo `Refuerzo` cuando hay ejércitos que colocar) es opcional y se puede saltear.
- Una **ronda** termina cuando todos los participantes vivos jugaron una vez; el contador de ronda sube cuando la rotación vuelve al primer jugador.
- Si se elimina a un participante, no se le cuenta el turno ni la ronda.
- El turno termina con la acción explícita `TerminarTurno` (o al terminar `Tarjeta`). El siguiente participante **vivo** en orden de mesa pasa a ser el activo.

## 5. Refuerzos (fase `Refuerzo`)

Total a colocar = **países** + **continentes** + **canjes**, todo al comenzar el turno.

1. **Países**: `max(3, floor(países / 2))`.
2. **Continentes** completos al comenzar el turno: Asia 7, Europa 5, América del Norte 5, América del Sur 3, África 3, Oceanía 2.
   Esos ejércitos **solo** pueden ir a países de ese continente.
3. **Canje de tarjetas**: ver sección 7.

Los de países y canjes se colocan libremente en países propios. La fase no termina hasta colocar todo. Pasada
la fase, no se pueden colocar refuerzos.

## 6. Ataque (fase `Ataque`) y reagrupe

### Ataque
- Origen: país propio con **≥ 2** ejércitos. Destino: país **enemigo y limítrofe** (frontera común o puente, según `docs/mapa.md`).
- Dados del atacante = `min(3, ejércitos_origen − 1)`. Dados del defensor = `min(3, ejércitos_destino)`.
- Se ordenan los dados de cada lado de mayor a menor y se comparan por pares. Sobran los menores del lado con más dados. **Ante empate gana el defensor.** Cada par perdido cuesta 1 ejército a quien lo perdió.
- Los dados salen del RNG del servidor y se guardan en el historial con el resultado.
- **Conquista** (destino en 0): el país cambia de dueño. El atacante mueve entre **1 y 3** ejércitos desde el origen, dejando ≥ 1 en origen (`1 ≤ n ≤ min(3, ejércitos_origen − 1)`). El país conquistado puede atacar en el mismo turno si queda con ≥ 2.
- Se pueden hacer tantos ataques como se quiera, a cualquier color, desde cualquier país.
- Se cuenta cuántos países conquistó el participante en el turno (`conquistasEnTurno`).
- **Eliminación**: si el dueño derrotado queda con 0 países, se lo elimina; el atacante **hereda sus tarjetas**.

### Reagrupe (fase `Reagrupe`)
- Al pasar a `Reagrupe` ya no se puede atacar en este turno.
- Se mueven ejércitos de un país propio a otro **propio limítrofe**, siempre dejando ≥ 1 en el origen.
- **No se encadena**: los ejércitos que llegaron a un país en esta fase no se pueden mover de nuevo. Modelo: cada país tiene un cupo
  `movibles = ejércitos_al_empezar_reagrupe − 1`; mover resta del cupo del origen y **no** suma al del destino.
- Es opcional.

## 7. Tarjetas (fase `Tarjeta`) y canjes

- El mazo tiene 50 tarjetas, una por país. Símbolo por país asignado en `docs/mapa.md` (galeón/globo/cañón, repartido 17/17/16) [ADAPTACIÓN].
- **Obtener tarjeta** al final del turno: si conquistó **≥ 1** país mientras haya hecho **< 3 canjes**, o **≥ 2** países si ya hizo **≥ 3 canjes**. Solo **una** por turno. Si el mazo se acaba, se mezcla el descarte.
- **Premio de país**: por cada tarjeta que tenga cuyo país sea propio, y **por única vez** por tarjeta, se suman **2 ejércitos en ese país** [ADAPTACIÓN]: en el motor es automático al cierre del turno propio, lo que elimina el olvido del reglamento físico. La tarjeta se conserva.
- **Canje** (en `Refuerzo`): 3 tarjetas del mismo símbolo o 3 de símbolos distintos. Valores: 4, 7, 10, 15, 20, 25… (después del 3.º, +5 cada vez). El contador de canjes es **por participante**. Las tarjetas canjeadas van al descarte.
- Con **≥ 5 tarjetas** al empezar `Refuerzo` el canje es **obligatorio** (hasta quedar con < 5) [ADAPTACIÓN]. Siempre existe un canje válido con 5 tarjetas. Con 3 o 4 tarjetas es opcional. Se permiten varios canjes en el mismo `Refuerzo`.
- Si por herencia un participante supera 5 tarjetas a mitad del turno, lo resuelve en el siguiente `Refuerzo`.

## 8. Victoria

El motor evalúa tras **cada conquista** (la única acción que cambia de dueño un país), y solo para el participante **activo**. Hay tres condiciones, en este orden de prioridad:

1. **Eliminación**: queda como **único participante con países**. Cierra la partida y gana ese participante, sin comparar puntajes.
2. **Objetivo común**: 4 participantes → **30 países** (según el reglamento). 2 y 3 participantes → los **50 países**. Cierra la partida sin preguntar nada. [ADAPTACIÓN] Con 2 o 3 participantes tener los 50 países **equivale a eliminar a todos los demás**: como la eliminación se evalúa primero, ahí el motivo del cierre es siempre «Eliminación», y el objetivo común solo cierra una partida de 4 participantes (30 países).
3. **Objetivo secreto** [ADAPTACIÓN]: uno por participante, de los 15 del reglamento, sorteado sin repetir, **en partidas de 2, 3 y 4**. El pool depende de la cantidad de participantes:

| Participantes | Pool de misiones | Cantidad |
|---|---|---|
| 2 | Ocupación 1–9, **sin la 6** | 8 |
| 3 | Las 15, **sin la 6** | 14 |
| 4 | Las 15 | 15 |

   Por qué se excluye la 6 con 2 y 3 participantes: pide 2 de Oceanía + 2 de África + 2 de América del Sur + 3 de Europa + 4 de América del Norte + 3 de Asia, o sea países repartidos por **todo** el tablero. Con 2 participantes, que se reparten los 50 países entre los dos, sale **ya cumplida en el 41 % de los repartos** (y entonces se re-sortea, ver abajo), así que no sirve como misión. Con 3 participantes sale ya cumplida solo en el 0,7 % de los repartos, pero se la excluye igual para que la regla sea una sola. Con 2 participantes tampoco hay misiones de destrucción (10–15): destruir al único rival es lo mismo que el objetivo común. El sorteo de 2 y 3 usa un generador derivado de la semilla (sección 3); con 4 es el de siempre.

Las 15 misiones del reglamento:

| N.º | Objetivo |
|---|---|
| 1 | África + 5 países de América del Norte + 4 de Europa |
| 2 | América del Sur + 7 de Europa + 3 países limítrofes entre sí en cualquier lugar* |
| 3 | Asia + 2 de América del Sur |
| 4 | Europa + 4 de Asia + 2 de América del Sur |
| 5 | América del Norte + 2 de Oceanía + 4 de Asia |
| 6 | 2 de Oceanía + 2 de África + 2 de América del Sur + 3 de Europa + 4 de América del Norte + 3 de Asia |
| 7 | Oceanía + América del Norte + 2 de Europa |
| 8 | América del Sur + África + 4 de Asia |
| 9 | Oceanía + África + 5 de América del Norte |
| 10–15 | Destruir al ejército azul / rojo / negro / amarillo / verde / magenta |

\* [ADAPTACIÓN] «3 limítrofes entre sí» = 3 países propios **conectados** (cada uno adyacente a al menos otro de los tres), distintos de los ya contados por el resto del objetivo. El motor los evalúa con búsqueda sobre el grafo.

**Reglas de los objetivos de destrucción** (10–15):
- Se cumplen cuando **el dueño del objetivo** elimina el último ejército de ese color (no cuenta si lo elimina otro).
- Si al repartir el color objetivo es **el propio** o **nadie juega con él**, el objetivo pasa a ser destruir al **jugador de la derecha** (se fija al sortear).
- Si otro participante elimina a ese color primero, el objetivo **pasa automáticamente al común** (30 países con 4 participantes, 50 con 2 o 3), sin anunciarlo. No le pasa a quien **ya cumplió** su misión: ese logro queda para siempre.
- Si al repartir queda un objetivo secreto **ya cumplido**, se sortea otro (regla de TEG Jr, extendida a todo el juego [ADAPTACIÓN]); el número descartado no se le da a nadie.

### Misión cumplida: marca silenciosa y decisión [ADAPTACIÓN]

Cumplir la misión **ya no gana en el acto**.

1. **Marca silenciosa.** Cuando la conquista del participante activo cumple su misión (de ocupación: con los países que tiene; de destrucción: eliminando él mismo al objetivo en esa acción), el motor la **marca** como cumplida y guarda la **ronda**. No se anuncia nada. La marca es **permanente**: si después pierde países y la misión deja de ser cierta, el logro sigue valiendo. Una misión marcada **no se vuelve a evaluar** ni a preguntar. Solo cumple quien está jugando su turno.
2. **Decisión privada de un humano.** Después de mover los ejércitos de la ocupación del país conquistado (primero se resuelve la ocupación, siempre), a ese humano se le muestra un cartel **privado**: «¡¡¡HAS GANADO!!! Cumpliste con tu objetivo de …. ¿Querés continuar? ¿Podrás conquistar todos los países?», con dos respuestas, **«Sí, quiero»** y **«No, paso»**. Se responde **una sola vez**. Mientras la decisión está pendiente, **cualquier otro comando se rechaza** (lo único legal es responder) y el estado no cambia.
   - **«Sí, quiero»**: la partida sigue en la misma fase, en silencio; nadie se entera.
   - **«No, paso»**: el participante **cierra la partida** por su misión; quién gana lo decide el puntaje (ver abajo), y no siempre es él.
3. **Los bots no deciden.** Un bot que cumple su misión **cierra la partida en esa misma acción**, sin cartel para nadie.
4. **Un participante eliminado nunca compite**, aunque haya cumplido su misión (en las estadísticas figura con la misión cumplida).

### Cierre de la partida y quién gana [ADAPTACIÓN]

La partida se **cierra** por una de cuatro causas:

| Causa | Quién cierra | Motivo guardado |
|---|---|---|
| Un humano responde **«No, paso»** | Ese humano | Misión cumplida |
| Un **bot** cumple su misión | Ese bot | Misión cumplida |
| Se alcanza el **objetivo común** (30 países con 4; con 2 o 3 es lo mismo que eliminar a todos) | El participante activo | Objetivo común (con 2 o 3 participantes: Eliminación) |
| Queda un **único sobreviviente** | El participante activo | Eliminación |

Prioridad si coinciden varias condiciones en la misma acción: **eliminación → común → secreto**. Si la misma conquista elimina al último rival y cumple la misión, el motivo es la eliminación y no hay decisión.

**Quién gana**: quien cierra y quien gana **no son siempre el mismo**. Los **candidatos** son los participantes **vivos** que cumplieron su misión (marca) más quien cerró la partida.
- Un **único candidato** gana, sin comparar puntajes.
- Con **varios**, gana el de **mayor puntaje**, aunque no sea quien apretó «No, paso» o quien cerró por objetivo común o por un bot.
- Si queda un **único sobreviviente**, gana por **eliminación** («conquistador del mundo»): es el único vivo, así que es el único candidato.
- Los eliminados no compiten, sea cual sea su puntaje o su misión.

**Puntaje** (los pesos viven en **una sola constante** del motor, `ScoreWeights`; no hay bono por cumplir la misión):

| Concepto | Peso | Qué cuenta |
|---|---|---|
| Países al final | ×5 | Países que tiene en el tablero al cerrar la partida |
| Países conquistados | ×2 | Cada país que le sacó a otro con un ataque a lo largo de la partida, lo conserve o no |
| Jugadores eliminados | ×20 | Cada participante cuyo último país tomó |
| Ejércitos colocados | ×0,5 | Ejércitos **al colocarlos**: colocación inicial, refuerzos (incluidos los que dio un canje, que se cuentan al colocarse y no al canjear) y el premio de 2 ejércitos por país de tarjeta (sección 7). **No** cuentan el ejército con el que se reparte cada país, la ocupación tras una conquista ni el reagrupe |
| Tarjetas ganadas | ×3 | Cada tarjeta que otorga la fase `Tarjeta`. Las tarjetas **heredadas** al eliminar a alguien **no** cuentan: esa eliminación ya se paga con su ×20 |

**Desempate** (mismo puntaje): más **países al final**; si sigue empatado, **quien cerró** la partida; y por último el **orden de mesa**. Así el resultado es siempre determinista.

La partida queda en estado `Terminada` con el ganador, el motivo, quién la cerró y si decidió el puntaje, y ya no acepta jugadas.

### Fin de la partida en la interfaz

- **Cartel «has perdido»**: cuando un **humano** se queda sin países, aparece «\<Nombre\>, has perdido» con quién lo eliminó, y se cierra con un botón. Solo se muestra en el momento de la eliminación: **no reaparece al recargar** la página. La eliminación de un bot no muestra nada. Si la partida terminó con esa misma acción, el aviso va primero y después el anuncio del final.
- **Pantalla de cierre en dos pasos**: primero el **anuncio** («Se terminó la partida», «\<Jugador\> ha ganado» y el motivo: «Último jugador en pie», «Objetivo común cumplido», «Misión cumplida» o «Mayor puntaje entre los candidatos»); después, con un botón, las **estadísticas**: una columna por participante, ordenada por puntaje, con estado, cada concepto del puntaje (cantidad y puntos), el total, la misión (descripción y si se cumplió, en qué ronda y si siguió o cerró) y si alcanzó el objetivo común. Recién ahí se revelan las misiones de todos. Al recargar una partida terminada se vuelve a empezar por el anuncio.

## 9. Datos que debe guardar la partida (resumen para persistencia)

Semilla de RNG, orden de mesa, ranking inicial, fase/turno/ronda activos, versión, y por participante: tipo, color, objetivo, canjes hechos, tarjetas (con flag de premio cobrado), estado de eliminación. Por país: dueño y ejércitos. Más historial: tirada de dados, orígenes/destinos, refuerzos y movimientos.

Para las misiones y el puntaje (sección 8) se guarda además:
- **Por participante**: la **marca de misión cumplida con su ronda** (vacía si no cumplió) y los **cuatro contadores de estadísticas**: países conquistados, jugadores eliminados, ejércitos colocados y tarjetas ganadas. Los países al final no se guardan: se leen del tablero al cerrar.
- **En el turno**: la **decisión pendiente** («Sí, quiero» / «No, paso»), así que una decisión sin responder sobrevive a un reinicio de la API.
- **En la partida**: **`closed_by`**, el participante que la cerró (distinto del ganador cuando decidió el puntaje).
- Las misiones sorteadas son datos del estado: el generador derivado con el que se sortean en partidas de 2 y 3 no se guarda ni hace falta para reproducir nada.

**Privacidad de la marca.** Los eventos «misión cumplida» y «respuesta a la decisión» son **privados**: no salen en el historial público ni en el contrato de la API. El historial público se numera **de forma contigua**: la numeración y la versión que se muestran se calculan sobre los eventos visibles, así que no queda un hueco justo después de una conquista que delate la marca (se corrigió también el hueco de la caída de un objetivo de destrucción al común, que tenía el mismo problema). Una acción que no muestra nada, como «Sí, quiero», no deja rastro en la numeración del historial. La vista pública no expone la marca ni la decisión pendiente; solo el participante activo las ve en su parte privada, y las estadísticas y misiones de todos se revelan **únicamente con la partida terminada**.

**Límite conocido**: la `version` de la partida **sube** con «Sí, quiero» (hace falta para el control de versión esperada y la idempotencia de los comandos). Un observador atento que compare esa versión con la del último evento del historial podría deducir que hubo una respuesta oculta. En modo local es **cosmético**, como el resto de la información oculta (sección 2).

**Partidas guardadas antes de este cambio.** Se cargan con valores por defecto: las de **2 y 3 participantes siguen sin misión** (juegan solo hasta el objetivo común, y la pantalla de cierre lo muestra como «sin misión»), las **estadísticas empiezan desde 0**, no hay marca ni decisión pendiente, y `closed_by` de las partidas ya terminadas se completa con el ganador. No se reconstruyen las estadísticas a partir del historial.
