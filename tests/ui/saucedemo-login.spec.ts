import { expect, test } from '../../fixtures/saucedemo.fixture';

const invalidCredentialsMessage =
  'Epic sadface: Username and password do not match any user in this service';

test.describe('Sauce Demo — Log in', () => {
  test.afterEach(async ({ evidence }, testInfo) => {
    await evidence.writeMarkdown(testInfo);
  });

  test(
    'SD-001 [SD-LOGIN-001]: Iniciar sesión con el usuario estándar',
    { tag: ['@sauce-login', '@SD-LOGIN-001', '@P1'] },
    async ({ loginPage, evidence, page }) => {
      await loginPage.open();
      await evidence.capture('Formulario de acceso');
      await loginPage.login('standard_user', 'secret_sauce');
      await expect(loginPage.inventoryTitle).toBeVisible();
      await expect(page).toHaveURL(/\/inventory\.html$/);
      await evidence.capture('Inventario con sesión autenticada');
    },
  );

  test(
    'SD-002 [SD-LOGIN-002]: Rechazar credenciales no registradas',
    { tag: ['@sauce-login', '@SD-LOGIN-002', '@P1'] },
    async ({ loginPage, evidence }) => {
      await loginPage.open();
      await loginPage.login('invalid_user', 'secret_sauce');
      await expect(loginPage.errorMessage).toContainText(invalidCredentialsMessage);
      await expect(loginPage.username).toBeVisible();
      await evidence.capture('Credenciales no registradas rechazadas');
    },
  );

  test(
    'SD-003 [SD-LOGIN-003]: Rechazar el usuario bloqueado',
    { tag: ['@sauce-login', '@SD-LOGIN-003', '@P1'] },
    async ({ loginPage, evidence }) => {
      await loginPage.open();
      await loginPage.login('locked_out_user', 'secret_sauce');
      await expect(loginPage.errorMessage).toContainText(
        'Epic sadface: Sorry, this user has been locked out.',
      );
      await evidence.capture('Usuario bloqueado rechazado');
    },
  );

  test(
    'SD-004 [SD-LOGIN-004]: Validar nombre de usuario vacío',
    { tag: ['@sauce-login', '@SD-LOGIN-004', '@P1'] },
    async ({ loginPage, evidence }) => {
      await loginPage.open();
      await loginPage.login('', 'secret_sauce');
      await expect(loginPage.errorMessage).toContainText('Epic sadface: Username is required');
      await evidence.capture('Validación de nombre de usuario vacío');
    },
  );

  test(
    'SD-005 [SD-LOGIN-005]: Validar contraseña vacía',
    { tag: ['@sauce-login', '@SD-LOGIN-005', '@P1'] },
    async ({ loginPage, evidence }) => {
      await loginPage.open();
      await loginPage.login('standard_user', '');
      await expect(loginPage.errorMessage).toContainText('Epic sadface: Password is required');
      await evidence.capture('Validación de contraseña vacía');
    },
  );

  test(
    'SD-006 [SD-LOGIN-006]: Manejar nombre de usuario de 256 caracteres',
    { tag: ['@sauce-login', '@SD-LOGIN-006', '@P2'] },
    async ({ loginPage, evidence }) => {
      await loginPage.open();
      await loginPage.login('x'.repeat(256), 'secret_sauce');
      await expect(loginPage.errorMessage).toContainText(invalidCredentialsMessage);
      await evidence.capture('Entrada de usuario de longitud extendida');
    },
  );

  test(
    'SD-007 [SD-LOGIN-007]: Rechazar contraseña incorrecta',
    { tag: ['@sauce-login', '@SD-LOGIN-007', '@P2'] },
    async ({ loginPage, evidence }) => {
      await loginPage.open();
      await loginPage.login('standard_user', 'incorrect_password');
      await expect(loginPage.errorMessage).toContainText(invalidCredentialsMessage);
      await evidence.capture('Contraseña incorrecta rechazada');
    },
  );
});
