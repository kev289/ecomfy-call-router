# Uso de IA

Herramientas: Claude en el chat y Claude Code.

## Mi participación
- Definí el stack base y elegí usar Bun para instalar y ejecutar scripts.
- Evalué opciones y tomé o aprobé las decisiones de diseño. Por ejemplo: timbre de 20 s, cola de espera, límite total de 45 s, wrap-up con liberación automática y qué informar al agente al reconectar.
- Ejecuté el proyecto e hice pruebas manuales en el navegador.
- Coordiné el trabajo con las herramientas y los commits.

## Claude en el chat
- Ayudó a entender el problema y propuso la arquitectura y opciones de diseño, con sus ventajas y desventajas.
- Redactó documentación, generó código inicial y ayudó a diagnosticar problemas de configuración.
- Revisó reportes.
- Identificó el riesgo de deadlock por el orden de bloqueo.

## Claude Code
- Generó gran parte del código y de las pruebas, incluidos el reclamo y el manejo de concurrencia.
- Propuso soluciones y preparó la prueba de carga.
- Reprodujo y corrigió el deadlock que había identificado el chat.
