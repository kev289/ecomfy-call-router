# Escenarios obligatorios

Todas las pruebas corren con `bun run test`, que usa una base separada y da el mismo resultado al repetirse. La carga corre con `bun run load`.

## 1. Dos agentes aceptan simultáneamente
- **Comportamiento:** reclamo atómico en PostgreSQL (ver [concurrencia](arquitectura.md#concurrencia-y-asignación-única)). Gana uno; los demás reciben `409 already_taken` y el aviso `offer_taken`.
- **Pruebas (`tests/claim-call.test.ts`):**
  - 10 agentes aceptan a la vez durante 20 rondas, y siempre gana uno solo.
  - Un agente no puede ganar dos llamadas a la vez.
  - El doble clic no duplica la asignación.
  - Dos ganadores con ofertas cruzadas no se bloquean entre sí (50 rondas).
  - Un fallo a mitad del reclamo no deja cambios.
- **En carga:** las 9 corridas terminaron con 0 llamadas asignadas dos veces, 0 llamadas con dos ofertas aceptadas y 0 agentes con llamadas superpuestas.

## 2. Alta concurrencia
- **Comando:** `bun run load`. Envía 500 webhooks en ráfaga (uno de cada 10 duplicado) a 50 agentes simulados por WebSocket, sobre un build de producción.
- **Parámetros:** reacción del agente 300 ms, conexión 500 ms, conversación 2 s, "Listo" a los 500 ms.
- **Condiciones de las cifras:**
  - Equipo: AMD Ryzen 7 3700X (16 hilos, 16 GB), Linux, Node 24.21.
  - Cliente de carga, servidor y PostgreSQL en la misma máquina.
  - Todas las corridas registran el commit `6c9c36d` con cambios sin commitear, así que la versión del código se identifica por la etiqueta.
  - Se excluyen las dos corridas sin etiqueta, porque había otra app en el puerto 3000.
  - No hay mediciones en Codespaces.

| Métrica | Antes (`control`) | Paso 1 (`paso1`) | `paso1-orden` | Paso 2 (`paso2`) |
|---|---|---|---|---|
| Webhooks con error 500 | 331 de 550 | 0 / 0 | 0 / 0 | 0 / 0 |
| Llamadas asignadas (de 500) | 36 | 435 / 390 | 444 / 465 | 451 / 463 |
| Llamadas sin respuesta | 364 | 65 / 110 | 56 / 35 | 49 / 37 |
| Oferta → entrega, p95 | 11.391 ms | 259 / 293 ms | 328 / 299 ms | 257 / 224 ms |
| Entrada → primera entrega, p50 | 20.937 ms | 15.021 / 18.676 ms | 17.874 / 15.044 ms | 11.105 / 10.031 ms |
| Aceptar (respuesta HTTP), p99 / máx. | 16.541 / 21.258 ms | 2.669 / 4.321 y 2.706 / 3.188 ms | 1.871 / 2.484 y 1.590 / 2.273 ms | 6.829 / 8.459 y 5.162 / 5.773 ms |
| Datos por WebSocket | 427 MB | 184 / 226 MB | 171 / 157 MB | 80 / 62 MB |
| Errores del servidor | 331 `P2028` | 4 `P2034`; 5 `P2034`, 1 `40P01`, 1 `P2010` | ninguno | ninguno |

En la línea base, 331 webhooks respondieron 500 y la base terminó con 400 de las 500 llamadas. Desde el paso 1 están las 500, y los 50 duplicados se descartaron.

- **Qué cambió:**
  - **Paso 1:** un único distribuidor que junta avisos (`dab0dfe`). Antes, cada webhook y cada evento distribuía por su cuenta dentro de la petición, y bajo la ráfaga las transacciones no alcanzaban a iniciar (`P2028`).
  - **Paso 2:** el estado en tiempo real se envía en lote, como mucho cada 100 ms y con consultas conjuntas, y se corrigió el deadlock de la confirmación de entrega (`18c3746`).
- **Ante más tráfico:**
  1. Limitar las ofertas por agente y los agentes por llamada (hoy suenan todos; ver [qué no se hizo](arquitectura.md#qué-se-decidió-no-hacer)).
  2. Enviar diferencias en lugar del estado completo.
  3. Repartir la distribución por campaña.
  4. Escalar a varias instancias con un bus compartido.
  5. Dimensionar el pool de conexiones con mediciones.
  
  La asignación única no depende de nada de esto.

## 3. Desconexión de un agente
- **Antes de aceptar (D5):**
  - Si otros agentes en línea tienen la oferta, la del desconectado se conserva hasta que termine la ronda.
  - Si no queda nadie, la llamada vuelve a la cola con prioridad y, una sola vez, se extiende su fecha límite (D7).
  - Al reconectar, el agente recibe el estado actual de esas llamadas.
- **Justo después de aceptar (D6):**
  - El reclamo ya quedó guardado en el servidor. Si se pierde la respuesta HTTP, el agente ve la llamada asignada al reconectar.
  - Si la desconexión se detecta en `ASSIGNED`, se pide al proveedor cancelar la conexión y la llamada vuelve a la cola con prioridad.
  - Si el proveedor ya conectó (`IN_PROGRESS`), la conversación sigue.
  - El aviso de D5 también le informa esta llamada.
- **Detección:** ver D5 en [decisiones](decisiones.md#d5-desconexión-antes-de-aceptar).
- **Reinicio del servidor (D8):** cubre las llamadas `ASSIGNED` e `IN_PROGRESS`.
- **Pruebas:**
  - `tests/distribution.test.ts`: conserva la oferta o reencola con prioridad.
  - `tests/missed-offers.test.ts`: aviso al reconectar, incluido el caso de una llamada aceptada.
  - `tests/recovery.test.ts`: proceso real que se mata y se vuelve a levantar.
  - `tests/simulated-provider.test.ts`.

## 4. Latencia
**Dónde se toma cada marca (todas con el reloj del servidor Node, salvo las del cliente de carga):**

| Marca | Punto del recorrido |
|---|---|
| `providerCreatedAt` | Hora del evento según el proveedor (`occurredAt`) |
| `receivedAt` | Llegada del webhook al backend |
| `sentAt` / `CALL_OFFERED` / `ringStartedAt` | Creación de las ofertas de una ronda |
| `deliveredAt` | Llegada al servidor del `ack` del navegador del agente |
| `respondedAt` | El agente acepta o rechaza |
| `assignedAt` / `CALL_ASSIGNED` | Reclamo ganado |
| `connectedAt` | El proveedor confirma la conexión |

- **Cómo se mide:**
  - El monitor muestra por llamada la primera asignación, el timbre total y la conexión.
  - Las alertas de entrega y conexión están en [métricas](decisiones.md#métricas-para-detectar-fallos).
  - La prueba de carga calcula percentiles de cada tramo, más la entrega vista por el cliente (envío del webhook → primera vez que un agente ve la oferta).
- **Qué se optimizó:**
  - Un distribuidor único, y el envío del estado en lote.
  - El resultado está en la tabla del escenario 2.
- **Límites:**
  - `deliveredAt` incluye el viaje de vuelta del `ack`.
  - Juntar envíos agrega hasta 100 ms.
  - Se envía el estado completo.
  - La primera entrega sigue siendo lenta en la ráfaga (ver [limitaciones](limitaciones.md)).
- **Qué falta:**
  - Percentiles en vivo en el monitor. Hoy solo están en la prueba de carga.
  - Mostrar la demora del webhook (`providerCreatedAt` → `receivedAt`), que se guarda pero no se muestra.
  - Latencia por agente.

## 5. Webhooks duplicados
- **Comportamiento:** `ProviderEvent` tiene como clave `(provider, eventId)` y la llamada es única por `(provider, providerCallId)`. Un evento repetido devuelve `duplicate` y no cambia nada. Un proveedor no registrado recibe 400.
- **Pruebas:**
  - `tests/intake.test.ts`: el mismo webhook enviado 10 veces a la vez crea una sola llamada.
  - `tests/distribution.test.ts`: los eventos de progreso repetidos no se procesan dos veces.
  - `tests/webhook.test.ts`.
- **En carga:** desde el paso 1, los 50 duplicados se descartaron en todas las corridas.

## 6. Ningún agente disponible
- **Comportamiento (D2):**
  - La llamada pasa a `QUEUED`. Primero se atienden las prioritarias y luego por orden de llegada.
  - Apenas se libera un agente elegible, recibe la oferta.
  - Si pasan 45 s sin agente, la llamada termina en `NO_ANSWER` (`search_timeout`).
  - El monitor muestra la espera más larga.
- **Pruebas (`tests/distribution.test.ts`):** sin elegibles queda en cola y al vencer queda sin respuesta, y una llamada que nunca se distribuyó también vence.
