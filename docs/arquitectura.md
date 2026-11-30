# Arquitectura

## Diagrama
```mermaid
flowchart LR
  Prov[Proveedor simulado] -->|webhook call.incoming| API
  Prov -->|call.connected / ended / failed| SVC
  Agente[Panel de agente] -->|HTTP: aceptar, rechazar, pausar, listo| API
  Agente <-->|WebSocket /ws: estado, avisos, ack de entrega| GW
  Monitor[Monitor] <-->|WebSocket /ws| GW
  subgraph Node["Proceso Node (server.ts)"]
    API[Rutas Next.js] --> SVC[Servicios de dominio]
    DISP[Distribuidor único] --> SVC
    SW[Barredor cada 500 ms] --> SVC
    SVC -->|connect, cancel, hangup, resume| Prov
    SVC --> BUS[Bus en memoria]
    BUS --> GW[Gateway WebSocket]
  end
  SVC <--> DB[(PostgreSQL)]
```

| Componente | Responsabilidad |
|---|---|
| Rutas Next.js (`src/app/api`) | Validan la entrada y delegan en los servicios |
| Servicios (`src/services`) | Entrada idempotente, reclamo, distribución, progreso de la llamada, vistas |
| Distribuidor único | Ofrece las llamadas en espera, de a una pasada a la vez; los avisos que llegan durante una pasada se juntan en una sola pasada más |
| Barredor | Vence timbres y fechas límite, reencola llamadas sin agentes en línea, termina wrap-ups y pide cancelar asignaciones huérfanas |
| Bus y gateway | Difunden el estado como mucho cada 100 ms, entregan avisos por agente y llevan la presencia con heartbeat |
| `TelephonyProvider` | Frontera con el proveedor. Hoy solo existe el simulador. |
| PostgreSQL | Fuente de verdad del estado y de los eventos con hora |

## Stack y justificación
| Pieza | Por qué |
|---|---|
| Next.js con `server.ts` propio y `ws` | Un solo proceso sirve la UI, la API y el WebSocket. Sin servicios extra para un MVP. |
| TypeScript | Los estados y los resultados del reclamo quedan tipados de punta a punta |
| PostgreSQL (Docker Compose) | Transacciones y bloqueos de fila garantizan la asignación única sin otra pieza de coordinación |
| Prisma 7 | Esquema y migraciones versionadas. Usa SQL directo donde importa el orden de bloqueo. |
| Vitest | Pruebas de concurrencia contra una base real, con un solo comando |
| Bun | Instalación y scripts rápidos. La app corre en Node por compatibilidad con Next y Prisma. |

## Concurrencia y asignación única
- El reclamo es una transacción `READ COMMITTED` con un `UPDATE` condicional sobre la llamada: `RINGING`, timbre vigente → `ASSIGNED`. Si dos agentes compiten, PostgreSQL serializa el bloqueo de la fila y el segundo vuelve a evaluar la condición, así que no actualiza nada. Ese recibe `already_taken`.
- En la misma transacción, el agente pasa de `IDLE` a `CONNECTING`. Si no está libre, todo se revierte. Así nadie gana dos llamadas.
- **Orden de bloqueo:** Llamada → Agente → Ofertas (por `id`). Toda transacción que toma varias ofertas las bloquea ordenadas por `id`. Esto evita deadlocks entre reclamos con ofertas cruzadas, confirmaciones de entrega, desconexiones y pausas.
- La garantía está en el backend. La UI solo muestra el resultado.

## Tiempo real
- WebSocket nativo (`ws`) en `/ws`. Cada cambio publica un aviso en el bus. El gateway junta los avisos y envía a cada agente su vista, y al monitor la suya.
- El cliente confirma (`ack`) las ofertas que recibió. Así se mide la entrega en el servidor (`deliveredAt`).
- Avisos puntuales por agente: `offer_taken` y `missed_offers` (al reconectar).

## Persistencia
Todo el estado vive en PostgreSQL: llamadas, ofertas, agentes, eventos con hora (`CallEvent`) y eventos del proveedor ya procesados (`ProviderEvent`, para la idempotencia). La memoria solo guarda conexiones, temporizadores del simulador y el bus. Por eso un reinicio se recupera desde la base.

## Errores y desconexiones
Se detallan en [escenarios](escenarios.md#3-desconexión-de-un-agente) y en las reglas D5 a D8 de [decisiones](decisiones.md). En corto:
- Cada transición valida el estado de partida, así que un evento tardío o repetido no cambia nada.
- Los vencimientos los aplica el barredor desde la base, no un temporizador en memoria.

## Escalabilidad
- **Hoy:** una instancia. En la medición inicial, el cuello fue la base (ver [escenario 2](escenarios.md#2-alta-concurrencia)).
- **Para varias instancias:**
  - El bus en memoria debe pasar a PostgreSQL `LISTEN/NOTIFY` o a Redis pub/sub.
  - El barredor y el distribuidor necesitan un líder (advisory lock).
  - Los WebSocket necesitan balanceo con afinidad o un bus compartido.
- El reclamo no cambia: ya depende solo de la base.

## Integración con Twilio o Telnyx
La lógica de negocio solo conoce eventos internos (`call.incoming`, `call.connected`, `call.ended`, `call.failed`) y la interfaz `TelephonyProvider` (`connect`, `cancel`, `hangup`, `resume`). Cambiar de proveedor significa escribir un adaptador, sin tocar el dominio:

1. **Webhook de entrada por proveedor:**
   - Verifica la firma.
   - Traduce el payload a un evento interno (hoy `parseTelephonyEvent` hace este papel).
   - Registra el proveedor en `REGISTERED_PROVIDERS`.
   - Para la idempotencia: Telnyx envía un id por evento; en Twilio la clave se derivaría del `CallSid` y del estado del callback.
2. **Llamada entrante:** el adaptador responde poniendo al prospecto en espera (cola o conferencia) mientras el sistema distribuye.
3. **`connect`:** crea la pierna hacia el agente ganador y la une a la del prospecto. Los callbacks de estado se traducen a `call.connected` o `call.failed`.
4. **`cancel` y `hangup`:** cuelgan la pierna del agente o la llamada completa.
5. **`resume`:** al arrancar, consulta por API el estado real de las llamadas `ASSIGNED` e `IN_PROGRESS` y emite los eventos que falten.

Varios proveedores pueden convivir, porque la llamada guarda `provider` y la unicidad es por `(provider, providerCallId)`.

## Qué se decidió no hacer
| Decisión | Por qué |
|---|---|
| Sin Redis ni broker de mensajes | Con una instancia, PostgreSQL resuelve la exclusión y la cola. Una pieza más agrega fallos sin cambiar la garantía. |
| Sin límite de ofertas por agente ni de agentes por llamada (propuesta) | El PDF pide sonar a todos los elegibles. Elegir los límites requiere datos. En la carga de 500 llamadas se crearon entre 22.570 y 25.767 ofertas, con entre 882 y 1.064 respuestas `already_taken` (corridas paso 2). Esa es la razón para proponerlo. |
| Sin pausas con tipo, duración ni registro (R3) | Se priorizó el núcleo. Solo existe la pausa manual Disponible ↔ Ocupado. |
| Sin autenticación | Fuera del alcance del MVP. Ver [limitaciones](limitaciones.md). |
| Sin varias instancias | La garantía de asignación ya no depende de la instancia. Lo que falta es un bus compartido y un líder. |
| Sin integración telefónica real | El PDF no la exige. Queda la frontera `TelephonyProvider`. |
| Sin tiempo de gracia antes de reencolar | Ver propuestas futuras en [decisiones](decisiones.md#propuestas-futuras-no-implementadas) |

## Mejoras para producción
1. Autenticación de agentes y del monitor, y verificación de firma en los webhooks.
2. Varias instancias: bus compartido, líder para el barredor y el distribuidor, y afinidad de WebSocket.
3. Límite de ofertas por agente y de agentes por llamada, calibrado con datos.
4. Exportar las métricas (por ejemplo, a Prometheus) y alertar con los umbrales del monitor.
5. Enviar diferencias en lugar del estado completo, y paginar el monitor.
6. Pruebas de carga en un entorno parecido al de producción y con varios perfiles de tráfico.
7. Actualizar Prisma para cerrar la vulnerabilidad conocida.
8. Retención de eventos y revisión de índices con datos reales.
