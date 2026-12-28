import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, expect } from '../../src/fixtures/testFixtures';

test.describe('E2E - Checkout híbrido', () => {
  test.afterEach(async ({}, testInfo) => {
    const evidenceDirectory = join(process.cwd(), 'evidence', 'SCRUM-11');
    await mkdir(evidenceDirectory, { recursive: true });

    const report = [
      '# PO-006 — Checkout híbrido',
      '',
      `- Resultado: ${testInfo.status ?? 'unknown'}`,
      `- Duración: ${testInfo.duration} ms`,
      `- Test: ${testInfo.title}`,
      testInfo.error ? `- Error: ${testInfo.error.message}` : '',
      '',
    ]
      .filter(Boolean)
      .join('\n');

    await writeFile(join(evidenceDirectory, 'PO-006-report.md'), report, 'utf8');
  });

  test('PO-006: Comprar un producto preparado por API', async ({
    demoblazeApi,
    demoblazePage,
    visitorId,
  }) => {
    const productId = 8;
    const productName = 'Sony vaio i5';
    const evidenceDirectory = join(process.cwd(), 'evidence', 'SCRUM-11');
    await mkdir(evidenceDirectory, { recursive: true });

    await demoblazeApi.addProductToCart(visitorId, productId);

    const cart = await demoblazeApi.getCartItems(visitorId);
    expect(cart.Items.map((item) => item.prod_id)).toEqual([productId]);

    await demoblazePage.goto();
    await demoblazePage.page.screenshot({
      path: join(evidenceDirectory, 'PO-006-01-entry-home.png'),
      fullPage: true,
    });

    await demoblazePage.gotoCartDirectly();
    await expect(
      demoblazePage.page.getByRole('row', { name: new RegExp(productName) }),
    ).toBeVisible();
    await demoblazePage.page.screenshot({
      path: join(evidenceDirectory, 'PO-006-02-api-prepared-cart.png'),
      fullPage: true,
    });

    await demoblazePage.openPlaceOrderModal();
    await demoblazePage.page.screenshot({
      path: join(evidenceDirectory, 'PO-006-03-place-order.png'),
      fullPage: true,
    });

    await demoblazePage.completePurchase({
      name: 'QA Test',
      country: 'Spain',
      city: 'Madrid',
      card: '4111111111111111',
      month: '12',
      year: '2026',
    });

    await expect(demoblazePage.orderConfirmation).toBeVisible();
    await demoblazePage.page.screenshot({
      path: join(evidenceDirectory, 'PO-006-04-purchase-confirmation.png'),
      fullPage: true,
    });
  });
});
