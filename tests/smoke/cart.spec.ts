import { test, expect } from '@playwright/test';
import { DemoblazePage } from '../../src/pages/DemoblazePage';

test.describe('Smoke - Carrito de compras', () => {
  test('P0: Agregar un producto desde categoría Laptops al carrito', async ({ page }) => {
    const store = new DemoblazePage(page);
    const productName = 'Sony vaio i5';

    await store.goto();
    await store.selectCategory('Laptops');
    await store.openProduct(productName);
    await store.addProductToCartAndAcceptAlert();
    await store.goToCart();

    // Aserciones reales de negocio
    const productRow = page.getByRole('row', { name: new RegExp(productName) });
    await expect(productRow).toBeVisible();
    await expect(page.locator('#totalp')).not.toBeEmpty();
  });
});
