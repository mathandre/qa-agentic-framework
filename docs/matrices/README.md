# Matriz de Diseño ISTQB + Criticidad

## Propósito y contrato

La matriz es la fuente de verdad funcional y de priorización; los specs automatizados se derivarán de ella en una fase posterior. Cada archivo de matriz debe cumplir el contrato de [`schema.matrix.json`](./schema.matrix.json). La raíz declara versión de esquema, producto, módulo, URL de origen y casos.

Cada caso requiere identificador y título, técnica ISTQB, severidad, probabilidad, prioridad, estado de selección, justificación (`rationale`), estado de ciclo, resultado esperado y pasos. Los casos pueden incluir datos, `knownBugRef` y `jiraKey` cuando estén disponibles.

## Técnicas Foundation soportadas

- `equivalence_partitioning`: representantes de clases válidas e inválidas.
- `boundary_value`: valores en los límites definidos o explícitamente identificados como supuestos.
- `decision_table`: combinaciones de condiciones y resultados.
- `state_transition`: transiciones y estados resultantes.
- `error_guessing`: errores previsibles basados en riesgo y experiencia.

Cada caso declara una técnica principal. Casos que mezclen técnicas deben dividirse o declarar la técnica dominante y justificar el alcance en `rationale`.

## Criticidad y ciclo

- Severidad: `blocker`, `major`, `minor`.
- Probabilidad: `high`, `medium`, `low`.
- Prioridad: `P1`, `P2`, `P3`.
- Selección: `selected`, `deferred`, `out_of_scope`.
- Ciclo: `planned`, `drafted`, `automated`, `blocked_env`.

`rationale` es obligatorio para todos los casos, incluida la explicación de selección o exclusión. **Regla de oro:** `P1` se marca `selected` por defecto. Un `P1` en `deferred` o `out_of_scope` requiere además `exclusionRationale` explícito en el contrato.

## Validación

Validar la estructura JSON contra `schema.matrix.json`. La unicidad de `caseId` y la coherencia de enlaces entre matrices requieren validación adicional del consumidor. Una matriz no genera ni ejecuta specs por sí sola.

Ejemplo inicial: [`saucedemo/login-matrix.json`](./saucedemo/login-matrix.json).
Segundo módulo: [`saucedemo/cart-checkout-matrix.json`](./saucedemo/cart-checkout-matrix.json).
Cobertura aislada de nopCommerce: [`nopcommerce/login-matrix.json`](./nopcommerce/login-matrix.json).
Dominio API de autenticación POS: [`api-auth/auth-tokens-matrix.json`](./api-auth/auth-tokens-matrix.json).

## Planificador de alcance y promoción

Generar el plan y los borradores seleccionados de Sauce Demo:

```bash
node src/agent/select-scope.mjs --matrices docs/matrices/saucedemo/login-matrix.json --selected-only --generate-drafts
```

El plan se escribe en `test-results/agent-drafts/scope-plan.json`; `--matrices` acepta una ruta, varias rutas separadas por coma, un directorio o un glob. Se puede acotar por prioridad, por ejemplo `--priorities P1,P2`. `--selected-only` excluye `deferred` y `out_of_scope`; aun sin esa opción, únicamente los casos `selected` se incluyen en los borradores ejecutables como diseño.

Planificar en conjunto Log in y Cart/Checkout:

```bash
node src/agent/select-scope.mjs --matrices docs/matrices/saucedemo/login-matrix.json,docs/matrices/saucedemo/cart-checkout-matrix.json --selected-only
```

Planificar Sauce Demo, nopCommerce y API auth con borradores aislados:

```bash
node src/agent/select-scope.mjs --matrices docs/matrices/saucedemo/login-matrix.json,docs/matrices/saucedemo/cart-checkout-matrix.json,docs/matrices/nopcommerce/login-matrix.json,docs/matrices/api-auth/auth-tokens-matrix.json --selected-only --generate-drafts
```

`--generate-drafts` crea una carpeta por producto y módulo dentro de `test-results/agent-drafts/`, con un Page Object y un spec con tags de caso/prioridad. Los specs quedan marcados como borrador (`fixme`) y requieren revisión antes de promoverse a `pages/`, `fixtures/` o `tests/ui/`.

Promover un borrador requiere revisión funcional contra la matriz, revisión de selectores y datos, implementación y ejecución de los casos P1 seleccionados, y aprobación QA. Solo entonces se trasladan los objetos de página a `pages/`, fixtures reutilizables a `fixtures/` y specs aprobados a `tests/ui/`. Los borradores permanecen en `test-results/agent-drafts/`; casos `deferred`, `out_of_scope` o `blocked_env` no se promueven sin resolver su justificación o bloqueo.
