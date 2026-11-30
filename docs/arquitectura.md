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

## Componentes

| Componente | Qué hace |
|---|---|
| Rutas API (`src/app/api`) | Validan lo que llega y llaman a los servicios |
| Servicios (`src/services`) | Lógica de las llamadas: entrada sin duplicados, reclamo, distribución, avance y vistas |
| Distribuidor | Ofrece las llamadas en espera. Solo hace una pasada a la vez; si llegan avisos mientras tanto, hace una más al terminar |
| Barredor | Revisa tiempos vencidos, devuelve a la cola las llamadas sin agentes en línea, termina el wrap-up y pide cancelar asignaciones huérfanas |
| Bus y gateway | Envían las actualizaciones, como máximo cada 100 ms, y los avisos a cada agente. El gateway controla con un heartbeat quién sigue conectado |
| `TelephonyProvider` | Separa la lógica del proveedor de telefonía. Por ahora solo hay un simulador |
| PostgreSQL | Guarda el estado y los eventos con su hora |

## Tecnologías

| Tecnología | Por qué |
|---|---|
| Next.js, `server.ts` y `ws` | La interfaz, la API y el WebSocket corren en un solo proceso, suficiente para este MVP |
| TypeScript | Permite tipar los estados y los resultados del reclamo |
| PostgreSQL con Docker Compose | Las transacciones y los bloqueos de fila protegen la asignación |
| Prisma 7 | Maneja el esquema y las migraciones. Donde importa el orden de bloqueo se usa SQL |
| Vitest | Permite probar la concurrencia contra una base de datos real |
| Bun | Instala dependencias y ejecuta los scripts. La app corre sobre Node |

## Asignación única

El reclamo se hace en una transacción `READ COMMITTED`. La llamada solo pasa de `RINGING` a `ASSIGNED` si el timbre sigue vigente. Si dos agentes aceptan al tiempo, uno espera a que el otro termine; si la llamada ya fue asignada, recibe `already_taken`.

En la misma transacción, el agente pasa de `IDLE` a `CONNECTING`. Si no está libre, se revierte todo. Así un agente no puede quedarse con dos llamadas.

Los bloqueos siguen este orden: llamada, agente y ofertas. Las ofertas se bloquean ordenadas por `id` para evitar deadlocks.

Esta protección está en el backend. La interfaz solo muestra el resultado.

## Tiempo real

La comunicación usa la librería `ws` en la ruta `/ws`. Cuando algo cambia, se publica un aviso en el bus. El gateway agrupa los avisos y envía a cada agente y al monitor la información que les corresponde.

El cliente confirma las ofertas que recibe, y el servidor registra esa hora en `deliveredAt`. Además, cada agente recibe avisos cuando otro toma una llamada (`offer_taken`) o cuando perdió ofertas por una desconexión (`missed_offers`).

## Persistencia

PostgreSQL guarda las llamadas, las ofertas, los agentes, los eventos (`CallEvent`) y los eventos del proveedor ya procesados (`ProviderEvent`), que sirven para no procesarlos dos veces.

En memoria quedan las conexiones, los temporizadores del simulador y el bus. Después de un reinicio, la recuperación parte de lo guardado en la base de datos.

## Errores y desconexiones

- Antes de cambiar un estado se valida el estado actual. Un evento repetido o que llega tarde no debe cambiarlo otra vez.
- El barredor aplica los vencimientos a partir de las fechas guardadas en la base.

Hay más detalle en los [escenarios](escenarios.md#3-desconexión-de-un-agente) y en las [decisiones](decisiones.md) D5 a D8.

## Escalabilidad

El sistema funciona con una sola instancia. En la medición inicial hubo errores de transacción (`P2028`). Los resultados están en el [escenario de alta concurrencia](escenarios.md#2-alta-concurrencia).

Para usar varias instancias haría falta:

- Compartir los avisos con PostgreSQL `LISTEN/NOTIFY` o Redis.
- Coordinar qué instancia ejecuta el barredor y el distribuidor, por ejemplo con un advisory lock.
- Hacer que los avisos lleguen a los WebSocket sin importar a qué instancia estén conectados.

El reclamo se apoya en la base de datos, así que mantendría el mismo mecanismo.

## Integración con Twilio o Telnyx

La lógica usa eventos internos (`call.incoming`, `call.connected`, `call.ended` y `call.failed`) y la interfaz `TelephonyProvider`. La integración real no está implementada. Para hacerla habría que:

1. Crear el webhook del proveedor: verificar la firma, traducir los datos a eventos internos (hoy lo hace `parseTelephonyEvent`) y registrarlo en `REGISTERED_PROVIDERS`.
2. Evitar eventos duplicados: con Telnyx, usando el id del evento; con Twilio, formando una clave con `CallSid` y el estado.
3. Dejar al prospecto en espera mientras se distribuye la llamada.
4. Implementar `connect` para unir al agente con el prospecto, y traducir las respuestas a `call.connected` o `call.failed`.
5. Implementar `cancel` y `hangup` para cortar la conexión con el agente o la llamada completa.
6. Implementar `resume` para consultar, al reiniciar, las llamadas `ASSIGNED` e `IN_PROGRESS` y procesar los eventos que falten.

Cada llamada guarda su proveedor y se identifica con `(provider, providerCallId)`.

## Fuera del alcance

- **Redis o un broker:** con una instancia, no agregué otra pieza.
- **Límite de ofertas:** el enunciado pide timbrar a todos los agentes elegibles. En las pruebas de 500 llamadas del paso 2 se crearon entre 22.570 y 25.767 ofertas, con 882 a 1.064 respuestas `already_taken`. Propongo evaluar un límite con más datos.
- **Pausas con tipo, duración y registro:** prioricé el flujo principal. Solo está la pausa manual.
- **Autenticación:** no está en este MVP. Ver [limitaciones](limitaciones.md).
- **Varias instancias:** faltan los cambios descritos en escalabilidad.
- **Telefonía real:** el enunciado no la exige.
- **Tiempo de gracia antes de volver a la cola:** está en las [propuestas futuras](decisiones.md#propuestas-futuras-no-implementadas).

## Mejoras para producción

1. Agregar autenticación y verificar la firma de los webhooks.
2. Preparar el sistema para varias instancias.
3. Ajustar los límites de ofertas con datos.
4. Exportar las métricas y configurar alertas.
5. Enviar solo los cambios en tiempo real y paginar el monitor.
6. Hacer pruebas de carga en un entorno similar a producción.
7. Definir cuánto tiempo guardar los eventos y revisar los índices con datos reales.