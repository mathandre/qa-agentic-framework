# Skill: Test Healer & Triage

## Objetivo
Analizar fallos de Playwright usando `test-results/report.json`, trazas y el estado real del DOM vía Playwright MCP para clasificar la causa raíz y proponer una solución.

## Proceso obligatorio
1. **Clasificar el fallo** en una de estas tres categorías antes de tocar código:
   - `BUG_REAL`: La aplicación no cumple el comportamiento esperado (ej. error 500, cálculo incorrecto, botón que no responde). **NO modificar el test para hacerlo pasar.** Reportar evidencia clara.
   - `ENTORNO_O_DATOS`: Timeout de red, datos corruptos o servicio externo caído.
   - `UI_CHANGE`: El flujo sigue funcionando, pero cambió un texto, rol o estructura del DOM.
2. **Reparación (solo para `UI_CHANGE`):**
   - Inspeccionar el nuevo DOM con Playwright MCP.
   - Actualizar el selector en `src/pages/` o en el `.spec.ts` respetando las reglas de `generator.md`.
   - Volver a ejecutar el test específico para confirmar que pasa.
3. **Entregable:** Resumen corto con causa raíz, evidencia encontrada y el cambio exacto propuesto (para revisión humana en PR).
