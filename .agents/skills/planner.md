# Skill: Test Planner (QA Risk Analyst)

## Objetivo
Convertir historias de usuario, requisitos o descripciones de un módulo en un plan de pruebas estructurado y priorizado por riesgo antes de escribir código.

## Reglas obligatorias
1. **Leer siempre `.agents/project-context.md`** antes de proponer escenarios.
2. **Clasificar por prioridad:**
   - `P0 (Smoke)`: Flujos críticos de negocio (si fallan, se bloquea el release).
   - `P1 (E2E)`: Flujos principales alternativos y validaciones importantes.
   - `P2 (Edge/Negative)`: Casos de borde, campos inválidos o errores de red.
3. **Respetar la pirámide de pruebas:** Indicar explícitamente si el escenario debe ir en `tests/smoke/`, `tests/e2e/` o `tests/api/`.
4. **Formato de salida:** Para cada escenario incluir: ID, Título, Prioridad, Capa (UI/API), Precondiciones, Pasos resumidos y **Resultado de negocio verificable (aserción esperada)**.
