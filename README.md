![Playwright CI](https://github.com/mathandre/qa-agentic-framework/actions/workflows/playwright.yml/badge.svg)

## Especificaciones Técnicas y Requisitos de Implementación

### 1. Stack y Entorno Base

- **Lenguaje y Framework:** TypeScript + Playwright (`@playwright/test`).
- **Runtime:** Node.js LTS (20.x o superior).
- **Gestión de Entornos:** Variables de entorno con `cross-env` y archivos `.env.<entorno>` (ej. `.env.staging`).
- **Capa de Agentes / MCP:** Playwright MCP conectado al flujo de trabajo de los 3 agentes (`Planner`, `Generator`, `Healer`).

### 2. Requisitos de la Aplicación Bajo Prueba (SUT)

Para aprovechar al máximo la arquitectura híbrida y agéntica, el cliente debe considerar:

- **Acceso a Endpoints de Setup (API):** Disponibilidad de APIs REST/GraphQL en el entorno de pruebas para crear precondiciones (usuarios, carritos, tokens o estados) sin depender únicamente de la UI.
- **Aislamiento de Sesión:** Capacidad de inyectar cookies, tokens o encabezados de prueba por cada ejecución (ej. `visitorId` único) para evitar colisiones entre tests en paralelo.
- **Selectores Semánticos / Accesibilidad:** Preferencia por roles ARIA (`getByRole`), etiquetas claras o atributos `data-testid` estables para reducir falsos positivos por cambios visuales.
- **Datos de Prueba Seguros:** Credenciales y cuentas ficticias exclusivas para `staging`/`QA` (nunca datos productivos sensibles).

### 3. Requisitos de Infraestructura y CI/CD

- **Repositorio:** GitHub (compatible con adaptación a Bitbucket Pipelines o Azure DevOps).
- **Runner de CI:** `ubuntu-latest` (incluido en `.github/workflows/playwright.yml`).
- **Navegadores en CI:** Instalación acotada a Chromium (`npx playwright install --with-deps chromium`) para mantener tiempos de ejecución bajos (~1 minuto por corrida).
- **Variables y Secrets en CI:**
  - `TEST_ENV` (ej. `staging`) y `BASE_URL` en _GitHub Actions Variables_ para apuntar a distintos entornos sin tocar código.
  - Credenciales, API keys o tokens únicamente en _GitHub Actions Secrets_.
- **Certificados Corporativos (opcional):** En redes o máquinas locales con proxy/SSL interno, ejecutar con `NODE_USE_SYSTEM_CA=1`.

### 4. Gobernanza y Flujo de Calidad

- **Gate de Pull Request:** Ejecutar únicamente suites críticas y rápidas (`PO-001` smoke + pruebas híbridas).
- **Gestión de Bugs Conocidos:** Excluir temporalmente del gate en rojo los tests que documentan un defecto real abierto (`BUG_REAL`, ej. `PO-003`), manteniendo trazabilidad mediante el reporte del `Healer`.
- **Evidencia Automática:** Retención de artefactos (`playwright-report/`, `test-results/`, `report.json` y `trace.zip`) por 14 días para triaje automatizado ante fallos.

## Métricas de Rendimiento y ROI

| **Métrica** | **100% UI (PO-001)** | **Híbrido API + UI (checkout-hybrid)** | **Impacto** |
| --- | --- | --- | --- |
| **Duración por test** | 11.1 s | 8.31 s | **~25% más rápido** |
| **Preparación de estado** | Navegación manual UI | `APIRequestContext` + cookie `user=<visitorId>` | Cero flakiness por UI |
| **Ejecución en CI** | `ubuntu-latest` (Chromium) | `ubuntu-latest` (Chromium) | **38–55 s** en total |

📊 **[Ver último reporte HTML de Playwright en vivo](https://mathandre.github.io/qa-agentic-framework/)**
