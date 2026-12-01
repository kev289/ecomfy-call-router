# Limitaciones conocidas

- **Sin autenticación:**
  - El `agentId` viaja en la URL del WebSocket y en el cuerpo de las peticiones, así que cualquiera puede actuar como cualquier agente o abrir el monitor.
  - Los webhooks no verifican firma ni tienen límite de peticiones.
- **Una sola instancia:** el bus, las conexiones, el barredor y el distribuidor viven en un proceso. Ver [escalabilidad](arquitectura.md#escalabilidad).
- **Simulador en memoria:** un reinicio pierde sus temporizadores. `resume` los rehace desde la base (D8), pero la duración automática de una llamada en curso vuelve a empezar.
- **Demora de la primera entrega:**
  - En la ráfaga de 500 llamadas (paso 2), de la entrada a la primera entrega pasan 14.575–15.642 ms en p95 (p50 en la tabla del [escenario 2](escenarios.md#2-alta-concurrencia)).
  - Casi todo ocurre antes de crear la oferta: entrada → oferta p50 es de 9.916–10.924 ms.
  - Ese tramo incluye la espera en cola por agentes libres. No se midió por separado cuánto corresponde al distribuidor.
- **El tiempo máximo de aceptar empeoró del paso 1 al 2, por una causa desconocida:**
  - p99 / máximo pasaron de 1.871 / 2.484 y 1.590 / 2.273 ms (`paso1-orden`) a 6.829 / 8.459 y 5.162 / 5.773 ms (`paso2`).
  - El p50 se mantuvo entre 88 y 107 ms.
  - Son dos corridas por paso, en el mismo equipo.
- **Cifras de carga de un solo equipo**, sin mediciones en Codespaces (condiciones en el [escenario 2](escenarios.md#2-alta-concurrencia)).
- **R3 parcial:** solo hay pausa manual Disponible ↔ Ocupado, sin tipos, duración ni registro.
- **Detección de caídas silenciosas:** puede tardar unos 10 s (D5).
- **El estado se envía completo** a cada cliente, y el monitor muestra solo las últimas 50 llamadas.
- **`bun audit` (28-nov-2026)** reporta una vulnerabilidad alta (ReDoS) en `effect@3.20.0`, que llega por `prisma > @prisma/config`. No está previsto pasar entradas de usuarios por esa ruta, pero no se verificó que no se pueda explotar. Antes de producción hay que actualizar Prisma o la dependencia, y volver a probar.

## Pendientes conocidos
- En algunas corridas de las pruebas, el distribuidor registra un error `P2025`. En las corridas revisadas las pruebas pasaron, pero la causa no está confirmada.
- Los resultados de carga guardados son de una versión anterior del código. No se repitió la medición con la versión final.
