import { test, expect } from '../../src/fixtures/testFixtures';

test.describe('E2E - Checkout híbrido', () => {
  test('PO-006: Comprar un producto preparado por API', async ({
    demoblazeApi,
    demoblazePage,
    visitorId,
  }) => {
    const productId = 8;
    const productName = 'Sony vaio i5';

    await demoblazeApi.addProductToCart(visitorId, productId);

    const cart = await demoblazeApi.getCartItems(visitorId);
    expect(cart.Items.map((item) => item.prod_id)).toEqual([productId]);

    await demoblazePage.gotoCartDirectly();
    await expect(
      demoblazePage.page.getByRole('row', { name: new RegExp(productName) }),
    ).toBeVisible();
    await demoblazePage.openPlaceOrderModal();
    await demoblazePage.completePurchase({
      name: 'QA Test',
      country: 'Spain',
      city: 'Madrid',
      card: '4111111111111111',
      month: '12',
      year: '2026',
    });

    await expect(demoblazePage.orderConfirmation).toBeVisible();
  });
});
