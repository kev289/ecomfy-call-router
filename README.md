# Ecomfy Call Router

Simulador de distribución de llamadas en tiempo real (prueba técnica).

## Requisitos
Node 22.12+, Bun (probado con 1.4.2) y Docker con Compose.

## Ejecución
    bun install
    cp .env.example .env    # solo la primera vez
    bun dev                 # levanta PostgreSQL y la aplicación

App en http://localhost:3000 y salud en /api/health.
PostgreSQL usa el puerto local 5434.

## Comprobaciones (con la base levantada: `bun run db:up`)
    bun run test            # no usar `bun test`
    bun run typecheck

Bun instala y lanza los scripts; la aplicación corre sobre Node.

## Estado
- Implementado: proyecto base, conexión a PostgreSQL y WebSocket de prueba en /ws.
- Pendiente: agentes, llamadas, distribución y dashboards.

## Flujo de Git
Solo `main` y `develop`. El trabajo se hace en `develop` y llega a `main` por PR
cuando pasan `bun run test` y `bun run typecheck`. Se evitan más ramas porque es un
proyecto de una sola persona; a cambio, las funciones quedan menos aisladas.
Los dos primeros pasos (commit inicial y creación de `develop`) preceden a este flujo.

## Documentación
- [Decisiones del ciclo de vida](docs/decisiones.md)
- [Limitaciones conocidas](docs/limitaciones.md)