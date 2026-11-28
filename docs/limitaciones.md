# Limitaciones conocidas

- `bun audit` (28-nov-2026) reporta una vulnerabilidad alta (ReDoS) en `effect@3.20.0`,
  que llega por `prisma > @prisma/config`. No está previsto pasar entradas de usuarios
  por esa ruta; no se verificó que sea inexplotable. Antes de producción: actualizar
  Prisma o la dependencia, y volver a probar.
