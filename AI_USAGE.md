# Uso de IA

Herramientas: Claude en el chat y Claude Code.

## Mi participación
- Definí el stack base y elegí usar Bun para instalar y ejecutar scripts.
- Evalué opciones y tomé o aprobé las decisiones de diseño. Por ejemplo: timbre de 20 s, cola de espera, límite total de 45 s, wrap-up con liberación automática y qué informar al agente al reconectar.
- Ejecuté el proyecto e hice pruebas manuales en el navegador.
- Coordiné el trabajo con las herramientas y los commits.
- Revisé partes del código y la documentación, y señalé dudas de legibilidad y organización.
- Pedí organizar los tipos compartidos en `src/types/` y usar el alias `@/`. Claude Code aplicó esos cambios.

## Claude en el chat
- Ayudó a entender el problema y propuso la arquitectura y opciones de diseño, con sus ventajas y desventajas.
- Redactó documentación, generó código inicial y ayudó a diagnosticar problemas de configuración.
- Revisó reportes.
- Identificó el riesgo de deadlock por el orden de bloqueo.
- En el Reto 1, investigó fuentes y redactó el primer borrador a partir del enunciado y de mis respuestas, con propuestas, métricas, costos y un diagrama. Después propuse el autoagendamiento y las notas automáticas; Claude verificó fuentes, planteó ajustes y redactó esa sección.

## Claude Code
- Generó la mayor parte del código y de las pruebas, incluidos el reclamo y el manejo de concurrencia.
- Propuso soluciones y preparó la prueba de carga.
- Reprodujo y corrigió el deadlock que había identificado el chat.

## Aclaración
Todavía estoy fortaleciendo mi capacidad para escribir, depurar y explicar sin ayuda código como el de este proyecto, especialmente la parte de concurrencia. Mi aporte principal estuvo en evaluar opciones, tomar o aprobar decisiones de diseño, ejecutar pruebas y señalar dudas sobre el código. Estoy trabajando activamente en mejorar esa parte, incluida la lógica en pseudocódigo. Es un área que me gusta mucho y en la que quiero crecer.