import { test, expect } from '@playwright/test';
import { DemoblazePage } from '../../src/pages/DemoblazePage';

test.describe('Smoke - Checkout', () => {
  test('PO-001: Completar una compra valida con Sony vaio i5', async ({ page }) => {
    const store = new DemoblazePage(page);
    const productName = 'Sony vaio i5';

    await store.goto();
    await store.selectCategory('Laptops');
    await store.openProduct(productName);
    await store.addProductToCartAndAcceptAlert();
    await store.goToCart();

    await expect(page.getByRole('row', { name: new RegExp(productName) })).toBeVisible();
    await store.openPlaceOrderModal();

    await store.completePurchase({
      name: 'QA Test',
      country: 'Spain',
      city: 'Madrid',
      card: '4111111111111111',
      month: '12',
      year: '2026',
    });

    await store.closePurchaseConfirmation();
  });
});
