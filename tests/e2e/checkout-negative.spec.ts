import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { DemoblazePage } from '../../src/pages/DemoblazePage';

test.describe('E2E - Checkout negative', () => {
  test('PO-003: No permite completar una compra con el carrito vacio', async ({ page }) => {
    const store = new DemoblazePage(page);

    await page.context().addCookies([
      {
        name: 'user',
        value: randomUUID(),
        url: 'https://www.demoblaze.com',
      },
    ]);

    const cartResponsePromise = page.waitForResponse((response) =>
      response.url().endsWith('/viewcart'),
    );
    await store.gotoCartDirectly();
    const cartResponse = await cartResponsePromise;
    expect((await cartResponse.json()).Items).toHaveLength(0);
    await expect(store.cartProductRows).toHaveCount(0);
    await store.openPlaceOrderModal();

    await store.completePurchase({
      name: 'QA Test',
      country: 'Spain',
      city: 'Madrid',
      card: '4111111111111111',
      month: '12',
      year: '2026',
    });

    await expect(store.orderConfirmation).not.toBeVisible();
  });
});
