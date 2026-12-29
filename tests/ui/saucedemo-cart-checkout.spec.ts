import { expect, test } from '../../fixtures/saucedemo.fixture';
import { CheckoutPage } from '../../pages/saucedemo/CheckoutPage';
import { InventoryPage } from '../../pages/saucedemo/InventoryPage';
import type { LoginPage } from '../../pages/saucedemo/LoginPage';

const backpack = 'Sauce Labs Backpack';
const bikeLight = 'Sauce Labs Bike Light';

async function openInventory(loginPage: LoginPage) {
  await loginPage.open();
  await loginPage.login('standard_user', 'secret_sauce');
  await expect(loginPage.inventoryTitle).toBeVisible();
}

test.describe('Sauce Demo — Cart and checkout', () => {
  test.afterEach(async ({ evidence }, testInfo) => {
    await evidence.writeMarkdown(testInfo);
  });

  test(
    'SC-001 [SD-CHECKOUT-001]: Agregar un producto al carrito',
    { tag: ['@sauce-checkout', '@SD-CHECKOUT-001', '@P1'] },
    async ({ loginPage, evidence, page }) => {
      const inventory = new InventoryPage(page);
      const checkout = new CheckoutPage(page);
      await openInventory(loginPage);
      await evidence.capture('Inventario listo para agregar un producto');
      await inventory.addProduct(backpack);
      await expect(inventory.cartBadge).toHaveText('1');
      await evidence.capture('Producto agregado al carrito');
      await inventory.openCart();
      await expect(checkout.cartItems).toHaveCount(1);
      await expect(checkout.cartItems).toContainText(backpack);
      await evidence.capture('Carrito con Sauce Labs Backpack');
    },
  );

  test(
    'SC-002 [SD-CHECKOUT-002]: Quitar el último producto del carrito',
    { tag: ['@sauce-checkout', '@SD-CHECKOUT-002', '@P1'] },
    async ({ loginPage, evidence, page }) => {
      const inventory = new InventoryPage(page);
      const checkout = new CheckoutPage(page);
      await openInventory(loginPage);
      await inventory.addProduct(backpack);
      await inventory.openCart();
      await evidence.capture('Carrito con producto antes de quitarlo');
      await checkout.cartItems.getByRole('button', { name: 'Remove', exact: true }).click();
      await expect(checkout.cartItems).toHaveCount(0);
      await expect(inventory.cartBadge).toBeHidden();
      await evidence.capture('Carrito vacío después de quitar el producto');
    },
  );

  test(
    'SC-003 [SD-CHECKOUT-003]: Validar campos obligatorios del checkout',
    { tag: ['@sauce-checkout', '@SD-CHECKOUT-003', '@P1'] },
    async ({ loginPage, evidence, page }) => {
      const inventory = new InventoryPage(page);
      const checkout = new CheckoutPage(page);
      await openInventory(loginPage);
      await inventory.addProduct(backpack);
      await inventory.openCart();
      await checkout.start();
      await checkout.continue();
      await expect(checkout.errorMessage).toContainText('First Name is required');
      await evidence.capture('Validación de First Name obligatorio');
      await checkout.firstName.fill('Ada');
      await checkout.continue();
      await expect(checkout.errorMessage).toContainText('Last Name is required');
      await evidence.capture('Validación de Last Name obligatorio');
      await checkout.lastName.fill('Lovelace');
      await checkout.continue();
      await expect(checkout.errorMessage).toContainText('Postal Code is required');
      await expect(page).toHaveURL(/checkout-step-one\.html$/);
      await evidence.capture('Validación de Postal Code obligatorio');
    },
  );

  test(
    'SC-004 [SD-CHECKOUT-004]: Completar una compra válida',
    { tag: ['@sauce-checkout', '@SD-CHECKOUT-004', '@P1'] },
    async ({ loginPage, evidence, page }) => {
      const inventory = new InventoryPage(page);
      const checkout = new CheckoutPage(page);
      await openInventory(loginPage);
      await inventory.addProduct(backpack);
      await inventory.openCart();
      await checkout.start();
      await checkout.fillInformation('Ada', 'Lovelace', '10001');
      await checkout.continue();
      await expect(checkout.cartItems).toContainText(backpack);
      await expect(checkout.itemTotal).toHaveText('Item total: $29.99');
      await evidence.capture('Resumen de compra con subtotal correcto');
      await checkout.finish();
      await expect(checkout.completeHeader).toBeVisible();
      await evidence.capture('Compra confirmada');
    },
  );

  test(
    'SC-005 [SD-CHECKOUT-005]: Verificar resumen de varios productos',
    { tag: ['@sauce-checkout', '@SD-CHECKOUT-005', '@P1'] },
    async ({ loginPage, evidence, page }) => {
      const inventory = new InventoryPage(page);
      const checkout = new CheckoutPage(page);
      await openInventory(loginPage);
      await inventory.addProduct(backpack);
      await inventory.addProduct(bikeLight);
      await expect(inventory.cartBadge).toHaveText('2');
      await inventory.openCart();
      await checkout.start();
      await checkout.fillInformation('Grace', 'Hopper', '10001');
      await checkout.continue();
      await expect(checkout.cartItems.nth(0)).toContainText(backpack);
      await expect(checkout.cartItems.nth(1)).toContainText(bikeLight);
      await expect(checkout.cartItems).toHaveCount(2);
      await expect(page.getByText('Sauce Labs Bolt T-Shirt', { exact: true })).toHaveCount(0);
      await expect(checkout.itemTotal).toHaveText('Item total: $39.98');
      await evidence.capture('Resumen de dos productos y subtotal');
    },
  );

  test(
    'SC-006 [SD-CHECKOUT-006]: Aceptar valores mínimos no vacíos',
    { tag: ['@sauce-checkout', '@SD-CHECKOUT-006', '@P2'] },
    async ({ loginPage, evidence, page }) => {
      const inventory = new InventoryPage(page);
      const checkout = new CheckoutPage(page);
      await openInventory(loginPage);
      await inventory.addProduct(backpack);
      await inventory.openCart();
      await checkout.start();
      await checkout.fillInformation('A', 'B', '1');
      await checkout.continue();
      await expect(checkout.cartItems).toContainText(backpack);
      await expect(checkout.errorMessage).toBeHidden();
      await evidence.capture('Checkout acepta datos mínimos no vacíos');
    },
  );

  test(
    'SC-007 [SD-CHECKOUT-007]: Cancelar checkout conserva el carrito',
    { tag: ['@sauce-checkout', '@SD-CHECKOUT-007', '@P2'] },
    async ({ loginPage, evidence, page }) => {
      const inventory = new InventoryPage(page);
      const checkout = new CheckoutPage(page);
      await openInventory(loginPage);
      await inventory.addProduct(backpack);
      await inventory.openCart();
      await checkout.start();
      await checkout.fillInformation('Ada', 'Lovelace', '10001');
      await checkout.continue();
      await evidence.capture('Resumen antes de cancelar checkout');
      await checkout.cancel();
      await expect(page).toHaveURL(/inventory\.html$/);
      await expect(inventory.cartBadge).toHaveText('1');
      await evidence.capture('Inventario conserva el producto tras cancelar');
    },
  );
});
