# Ecomfy Call Router

MVP del Reto 2: simulador de distribución de llamadas en tiempo real. Cada llamada suena a la vez a todos los agentes elegibles, y la gana el primero que la reclama.

## Estado
**Implementado**
- Agentes: creación, listado, campañas, productos y estado Disponible / Ocupado / Desconectado.
- Entrada de llamadas por webhook simulado e idempotente.
- Distribución en tiempo real por WebSocket, aceptar o rechazar, reclamo único en el backend y cancelación del resto de las ofertas.
- Ciclo de vida completo: cola con prioridad, timbre, wrap-up, fallos técnicos y abandono.
- Desconexiones: se conserva la oferta, se avisa al reconectar y se recupera tras un reinicio.
- Panel de agente y monitor con los indicadores del PDF, más métricas para detectar fallos.
- Pruebas automatizadas y prueba de carga de 500 llamadas.

**Propuestas (no implementadas):** ver [Qué se decidió no hacer](docs/arquitectura.md#qué-se-decidió-no-hacer), [Mejoras para producción](docs/arquitectura.md#mejoras-para-producción) e [Integración con Twilio o Telnyx](docs/arquitectura.md#integración-con-twilio-o-telnyx).

## Requisitos
Node 24, Bun (probado con 1.4.5) y Docker con Compose. Bun instala dependencias y lanza los scripts; la aplicación corre sobre Node.

## Instalación y ejecución desde un clon limpio
    git clone <url-del-repositorio> ecomfy-call-router
    cd ecomfy-call-router
    bun install              # también genera el cliente de Prisma
    cp .env.example .env
    bun dev                  # levanta PostgreSQL, aplica migraciones y arranca la app

- App: http://localhost:3000. Panel de agentes: `/agent`. Monitor: `/monitor`. Salud: `/api/health`.
- PostgreSQL queda en el puerto local 5434.
- Para probar a mano: crea dos o más agentes en `/agent` (uno por pestaña), abre `/monitor` y pulsa "Simular llamada".

### En GitHub Codespaces
1. Crea un Codespace sobre el repositorio. La imagen por defecto ya trae Node y Docker.
2. Si `bun` no está instalado: `curl -fsSL https://bun.sh/install | bash` y abre una terminal nueva.
3. Sigue los mismos pasos desde `bun install`.
4. Abre el puerto 3000 desde la pestaña *Ports*. La app usa `wss://` cuando la página se sirve por HTTPS, así que el tiempo real funciona a través del reenvío de Codespaces.

## Comandos
| Comando | Qué hace |
|---|---|
| `bun run test` | Pruebas (Vitest) en una base `ecomfy_test` separada. No uses `bun test`. |
| `bun run typecheck` | Verificación de tipos |
| `bun run load` | Prueba de carga: 500 llamadas y 50 agentes sobre un build de producción, en la base `ecomfy_load`. Guarda el resultado en `load-results/`. |
| `bun run build` / `bun start` | Build y arranque en modo producción |

## Variables de entorno
Todas están en [.env.example](.env.example). Las comentadas son opcionales y muestran su valor por defecto.

| Variable | Uso |
|---|---|
| `DATABASE_URL` | Conexión a PostgreSQL. Las pruebas y la carga cambian solo el nombre de la base. |
| `PORT` | Puerto HTTP y WebSocket (3000) |
| `SIM_CONNECT_MS` | Demora simulada del proveedor para conectar (1500 ms) |
| `SIM_CALL_MS` | Duración automática de la conversación; 0 = hasta que alguien cuelgue |
| `CALLS`, `AGENTS`, `REACTION_MS`, `READY_MS`, `LOAD_PORT`, `LABEL` | Parámetros de `bun run load`. Allí `SIM_CONNECT_MS` vale 500 y `SIM_CALL_MS` 2000 por defecto. |

## Supuestos
- Los tiempos (timbre de 20 s, búsqueda de 45 s, wrap-up de 10 s y extensión de 20 s) son configurables y no están validados con datos de Ecomfy.
- Un agente es elegible si comparte la campaña **y** el producto de la llamada, está en línea y está libre.
- Un agente atiende una sola llamada a la vez. Puede tener varias ofertas sonando, pero al ganar una se cancelan las demás.
- La llamada suena a todos los agentes elegibles, sin límite (paso 5 del flujo del PDF).
- El proveedor identifica cada llamada (`providerCallId`) y cada evento (`eventId`) de forma única.
- Los indicadores acumulados cubren toda la base. Los umbrales de las alertas también son supuestos ([métricas](docs/decisiones.md#métricas-para-detectar-fallos)).
- Una sola instancia del servidor.

## Documentación
- [Arquitectura, stack y decisiones técnicas](docs/arquitectura.md)
- [Ciclo de vida y reglas de negocio](docs/decisiones.md)
- [Escenarios obligatorios](docs/escenarios.md)
- [Limitaciones conocidas](docs/limitaciones.md)
- [Uso de IA](AI_USAGE.md)
- [Comandos de Prisma](docs/comandos.md)

## Flujo de Git
Solo `main` y `develop`. El trabajo se hace en `develop` y llega a `main` por PR cuando pasan `bun run test` y `bun run typecheck`. No hay más ramas porque es un proyecto de una sola persona; a cambio, las funciones quedan menos aisladas. Los dos primeros pasos (commit inicial y creación de `develop`) preceden a este flujo.
