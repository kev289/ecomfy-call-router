# Comandos de validacion y migracion de prisma

```bash
    bunx prisma format && bunx prisma validate
```

Si pasa:

```bash
    bun run db:up && bunx prisma migrate dev --name init && bunx prisma generate && bun run typecheck && bun run test
```


## Cuándo usar cada migración
- `bunx prisma migrate dev --name <cambio>`: al cambiar el esquema (solo desarrollo).
- `bunx prisma migrate deploy`: aplica las migraciones ya versionadas.
