# Skill: Test Generator (Playwright E2E & API)

## Objetivo
Generar pruebas `.spec.ts` deterministas, estables y mantenibles usando Playwright MCP para inspeccionar selectores reales en la aplicación viva.

## Reglas obligatorias
1. **Selectores:** Priorizar `getByRole`, `getByLabel`, `getByPlaceholder`, `getByTestId`. Prohibido usar XPath absolutos o clases CSS autogeneradas.
2. **Sincronización:** Prohibido usar `page.waitForTimeout()`. Usar exclusivamente aserciones web-first (`expect(locator).toBeVisible()`, `expect(page).toHaveURL()`, `waitForResponse`).
3. **Aislamiento:** Cada test debe ser 100% independiente y poder correr en paralelo. Si requiere datos previos, prepararlos vía API o fixtures en `src/fixtures/`.
4. **Aserciones de negocio:** Todo test debe validar al menos un resultado observable real (mensaje de confirmación, cambio de estado en UI o respuesta HTTP 2xx). Un test sin aserciones fuertes es inválido.
5. **Reutilización:** Usar componentes/Page Objects en `src/pages/` y guardar los tests en `tests/smoke/`, `tests/e2e/` o `tests/api/` según su prioridad.
