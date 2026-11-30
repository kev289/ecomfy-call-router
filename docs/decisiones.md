# Decisiones del ciclo de vida

Todo lo descrito aquí está implementado, salvo R3 (parcial) y las propuestas futuras. Los tiempos son configurables y son supuestos sin validar.

## Estados
| Entidad | Estados |
|---|---|
| Llamada | `RECEIVED`, `QUEUED`, `RINGING`, `ASSIGNED`, `IN_PROGRESS`, `COMPLETED`, `NO_ANSWER`, `ABANDONED` |
| Oferta | `PENDING`, `ACCEPTED`, `REJECTED`, `CANCELLED`, `EXPIRED` |
| Trabajo del agente | `IDLE`, `PAUSED`, `CONNECTING`, `ON_CALL`, `WRAP_UP` |

La conexión del agente (`isOnline`) se guarda aparte. Estado visible: sin conexión = desconectado; en línea e `IDLE` = disponible; cualquier otro caso = ocupado.

## Transiciones de la llamada
| Desde | Hacia | Disparador |
|---|---|---|
| `RECEIVED` | `RINGING` / `QUEUED` | Hay / no hay agentes elegibles disponibles |
| `QUEUED` | `RINGING` | Hay un agente elegible disponible |
| `RINGING` | `ASSIGNED` | Un agente gana el reclamo |
| `RINGING` | `QUEUED` | No quedan ofertas pendientes de agentes en línea y hay tiempo |
| `QUEUED` / `RINGING` | `NO_ANSWER` | Vence la fecha límite o el timbre |
| `ASSIGNED` | `IN_PROGRESS` | El proveedor confirma la conexión |
| `ASSIGNED` | `QUEUED` / `NO_ANSWER` | Falla técnica, con / sin tiempo restante |
| `QUEUED` / `RINGING` / `ASSIGNED` | `ABANDONED` | Cuelga el prospecto antes de hablar |
| `IN_PROGRESS` | `COMPLETED` | Evento de finalización |

`COMPLETED`, `NO_ANSWER` y `ABANDONED` son terminales.

## D1. Duración del timbre
- Cada ronda termina en `min(inicio de ronda + 20 s, fecha límite de la llamada)`.
- Si vence: llamada `NO_ANSWER`; ofertas pendientes `EXPIRED`.

**Razón:** Principalmente para no perder tiempo del agente ni del prospecto con timbrazos muy largos, 20s es un tiempo suficiente para contestar

## D2. Cola de espera
- Sin agentes elegibles disponibles, la llamada pasa a `QUEUED`.
- Orden: prioritarias primero; luego por `receivedAt` ascendente.
- Un agente solo recibe llamadas para las que es elegible.
- Fecha límite normal: `receivedAt + 45 s`, buscando agente (cola y timbre). No limita la conversación.
- Si vence en `QUEUED`: `NO_ANSWER`.

**Razón:** Orden de atención según orden de llamada, dando primero paso a las prioritarias, y con un límite para que nadie se quede esperando indefinidamente

## D3. Wrap-up
- Al terminar una conversación, el agente pasa a `WRAP_UP`.
- Pasa a `IDLE` a los 10 s o al pulsar "Listo".
- Si no llegó a hablar, no hay wrap-up.

**Razón:** Principalmente para darle un tiempo al agente para organizar sus anotaciones y poder llegar con la mente limpia a la siguiente llamada

## D4. Fin de la llamada
- Se procesa por eventos: proveedor → backend → base de datos → WebSocket.
- Origen: cuelga el prospecto o el agente. "Finalizar" pide el corte al proveedor.
- El simulador puede además terminar llamadas por duración automática (prueba de carga).
- En `IN_PROGRESS`: pasa a `COMPLETED` y el agente a `WRAP_UP`.
- Si el prospecto cuelga antes de hablar: `ABANDONED`; se cancelan las ofertas pendientes y se libera al agente asignado.
- Un evento repetido o posterior a un estado terminal no cambia el estado.

**Razón:** Para optimizar el tiempo, que sea automático y que el sistema esté a la escucha de cuando termina la llamada, así los dashboards se actualizan solos y todo pasa por la misma lógica

## D5. Desconexión antes de aceptar
| Situación | Comportamiento |
|---|---|
| Otros agentes en línea tienen la oferta pendiente | La oferta del desconectado se conserva; si reconecta durante la ronda, la ve con el tiempo restante |
| Ningún agente en línea tiene la oferta pendiente | Las ofertas pasan a `EXPIRED` y la llamada a `QUEUED` con prioridad, si queda tiempo; si no, `NO_ANSWER` |

- Si reconecta y la llamada sigue en cola, puede recibir una oferta nueva.
- Al reconectar se le informa una vez el **estado actual** de cada llamada cuya oferta tenía pendiente al desconectarse: sigue sonando, volvió a la cola, la tomó otro, colgó el prospecto o quedó sin respuesta.
- La marca se guarda en la base (`CallOffer.disconnectedAt`), así que sobrevive a un reinicio. Un reinicio cuenta como desconexión de todos.
- La desconexión se detecta por cierre del WebSocket (al instante) o por heartbeat. El heartbeat corre cada 5 s y corta al siguiente ciclo sin respuesta, así que el peor caso es de unos 10 s.

**Razón:** Para que un problema de conexión corto no le quite la oportunidad al agente, y si no queda nadie que pueda contestar, que el prospecto vuelva a la cola con prioridad

## D6. Fallo técnico después de aceptar
| Situación | Comportamiento |
|---|---|
| Se desconecta el agente en `IN_PROGRESS` | La llamada continúa hasta el evento de finalización |
| Se desconecta el agente en `ASSIGNED` | Se pide cancelar la conexión. Confirmada la cancelación: `QUEUED` con prioridad si queda tiempo; si no, `NO_ANSWER` |
| Falla el intento de conexión con el agente en línea | Mismo reencolado; no se le vuelve a ofrecer esa llamada |
| Se cae el prospecto antes de hablar | `ABANDONED` |

- Si el proveedor responde que ya conectó, no se reasigna.
- No hay tiempo de gracia.
- La prioridad pertenece a la llamada; la puede tomar cualquier agente elegible.
- El incidente se registra (`CALL_FAILED`). El agente lo ve al reconectar, en el mismo aviso de D5, con el estado actual de esa llamada.

**Razón:** Si hay un fallo técnico antes de que el prospecto logre hablar, se toma esa llamada como prioridad porque no es culpa de él y no debería volver a empezar de último. Si ya estaban hablando, no se corta solo porque se caiga el dashboard

## D7. Extensión tras un fallo técnico
- Aplica cuando un fallo de D5 o D6 devuelve la llamada a la cola antes de vencer su fecha límite.
- Una sola vez por llamada: nueva fecha límite = `max(original, momento del reencolado + 20 s)`.

**Razón:** Se dan al menos 20s más para encontrar otro agente cuando el fallo deja muy poco tiempo, porque el prospecto sigue esperando por un problema que no fue suyo. Solo una vez para no alargar la espera sin límite

## D8. Reinicio del servidor
- Al arrancar: todos los agentes quedan desconectados, sus ofertas pendientes se marcan para el aviso de D5, y el proveedor retoma las llamadas `ASSIGNED` e `IN_PROGRESS` (`resume`).
- `ASSIGNED`: si el ganador no volvió cuando pasa el barredor, se aplica D6 (cancelar y reencolar con prioridad). Si volvió, termina de conectar.
- `IN_PROGRESS`: continúa hasta su fin, como en D6.

**Razón:** Que ninguna llamada quede detenida en un estado intermedio por perder la memoria del proceso. Se reutilizan las reglas de D5 y D6 en lugar de crear otras.

## R1. Rechazos
- Un rechazo no da prioridad.
- No se le vuelve a ofrecer la llamada a quien la rechazó.
- Si no quedan ofertas pendientes y hay tiempo, la llamada vuelve a `QUEUED`. Una prioridad obtenida antes se conserva.

**Razón:** Si el agente rechaza es por decisión de él y no por un fallo, entonces no se da prioridad, y no tiene sentido volver a ofrecerle una llamada que ya rechazó

## R2. Agente que se libera durante una ronda
- No entra en la ronda ya iniciada. Puede recibir la llamada en una ronda posterior.

**Razón:** Para mantener la lógica simple en esta primera versión, cada ronda queda con los agentes con los que empezó

## R3. Pausas y cierre de sesión
- Tipos de pausa: desayuno y almuerzo, cada uno con duración configurada.
- Se registra inicio, fin y exceso. No hay bloqueo ni sanción automática.
- Durante la pausa el agente aparece ocupado.
- No puede cerrar sesión voluntariamente en `CONNECTING`, `ON_CALL` ni `WRAP_UP`.
- Prioridad de implementación: después del núcleo.
- **Implementado solo en parte:** pausa manual Disponible ↔ Ocupado (`IDLE` ↔ `PAUSED`), sin tipo, duración ni registro.
  - Solo se puede pausar desde `IDLE` y volver desde `PAUSED`. No sirve para liberar a un agente en `CONNECTING`, `ON_CALL` o `WRAP_UP`.
  - En pausa no recibe ofertas ni puede ganar (el reclamo exige `IDLE`).
  - Al pausar, sus ofertas pendientes vencen (`agent_paused`) sin excluirlo de esas llamadas en el futuro. Si nadie más tenía la oferta, la llamada vuelve a la cola sin prioridad, porque la pausa es decisión del agente (como en R1).
  - La pausa se conserva si se desconecta.

**Razón:** El agente necesita pausas para descansar, como el desayuno o el almuerzo, y si se pasa del tiempo establecido queda registrado

## R4. Varias pestañas
- El agente queda desconectado solo cuando se cierra su última conexión.

**Razón:** Cerrar una pestaña no significa que el agente se haya ido si todavía tiene otra conexión abierta

## R5. Tiempo de conexión del proveedor
- Se mide de `assignedAt` a `connectedAt`.
- La demora del webhook se mide aparte (`providerCreatedAt` a `receivedAt`).
- Mientras conecta, el agente ve "Conectando…" con un contador.

**Razón:** Para medir cuánto se demora realmente la conexión y que el agente vea que está en proceso, separando la demora del webhook para saber dónde está el problema

## Indicadores del monitor
El enunciado no define si son actuales o acumulados; esta es la interpretación adoptada.

| Indicador | Tipo | Qué cuenta |
|---|---|---|
| Llamadas en distribución | Actual | `RECEIVED`, `QUEUED` y `RINGING` |
| Agentes disponibles | Actual | En línea e `IDLE` |
| Agentes ocupados | Actual | En línea en cualquier otro estado |
| Llamadas entrantes | Acumulado | Todas las llamadas registradas |
| Llamadas asignadas alguna vez | Acumulado | Llamadas distintas con evento `CALL_ASSIGNED`; una reasignada cuenta una vez |
| Llamadas sin respuesta | Acumulado | `NO_ANSWER` |
| Llamadas abandonadas | Acumulado | `ABANDONED`, aunque antes se hayan asignado |
| Tiempo promedio de primera asignación | Histórico | De `receivedAt` al primer evento `CALL_ASSIGNED` de cada llamada |
| Timbre total (por llamada) | Histórico | Suma de las rondas que timbraron (de `CALL_OFFERED` a su cierre), sin las esperas en cola entre rondas |

- Los acumulados abarcan toda la base, no solo el día ni las 50 llamadas de la tabla.
- No deben sumarse entre sí: una llamada asignada y luego abandonada cuenta en ambos.
- El promedio cubre las mismas llamadas que "asignadas alguna vez". La columna "Primera asignación" de la tabla usa la misma definición.
- Una reasignación o un fallo posterior no cambian ese tiempo. El costo de recuperarse no se mide ahí.
- `receivedAt` y la hora del evento se toman del reloj del servidor Node, antes de confirmar cada transacción. No usan el reloj de PostgreSQL ni el del navegador.
- Al volver a la cola, o terminar en `NO_ANSWER` por un fallo sin tiempo restante, se borran el ganador y `assignedAt`. Los eventos se conservan.

**Razón:** Separar lo que pasa ahora de lo que ya pasó, y que una asignación hecha no desaparezca del conteo si la llamada cambia de estado

## Métricas para detectar fallos
| Métrica | Tipo | Qué fallo detecta |
|---|---|---|
| Fallos técnicos tras aceptar | Acumulado | Fallas del proveedor o caídas del agente después de aceptar. Sin esta métrica no se ven, porque la llamada se reencola. |
| Espera más larga sin agente | Actual | Distribuidor detenido o cola que crece. El promedio de asignación es histórico y tarda en reflejarlo. |
| Ofertas sin entregar tras 2 s | Actual | Falla del canal en tiempo real: el agente no ve la oferta |
| Asignadas sin conectar tras 10 s | Actual | El proveedor no confirma la conexión, o una llamada quedó detenida |

**Umbrales (supuestos):**
- **2 s:** unas 8 veces el p99 de oferta a entrega (258 ms) medido en la carga del paso 2.
- **10 s:** unas 6 veces el tiempo de conexión simulado por defecto (1,5 s).

## Propuestas futuras (no implementadas)
- Tiempo de gracia antes de reencolar.
- Estimación del tiempo de conexión.
- Aviso de audio al prospecto ante un fallo técnico.
- Notas del agente generadas con transcripción y un modelo pequeño, con revisión humana.