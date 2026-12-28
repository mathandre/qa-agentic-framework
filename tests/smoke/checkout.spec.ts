import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import { DemoblazePage } from '../../src/pages/DemoblazePage';

test.describe('Smoke - Checkout', () => {
  test.afterEach(async ({}, testInfo) => {
    const evidenceDirectory = join(process.cwd(), 'evidence', 'SCRUM-10');
    await mkdir(evidenceDirectory, { recursive: true });

    const report = [
      '# PO-001 — Completar una compra válida',
      '',
      `- Resultado: ${testInfo.status ?? 'unknown'}`,
      `- Duración: ${testInfo.duration} ms`,
      `- Test: ${testInfo.title}`,
      testInfo.error ? `- Error: ${testInfo.error.message}` : '',
      '',
    ]
      .filter(Boolean)
      .join('\n');

    await writeFile(join(evidenceDirectory, 'PO-001-report.md'), report, 'utf8');
  });

  test('PO-001: Completar una compra valida con Sony vaio i5', async ({ page }) => {
    const store = new DemoblazePage(page);
    const productName = 'Sony vaio i5';
    const evidenceDirectory = join(process.cwd(), 'evidence', 'SCRUM-10');
    await mkdir(evidenceDirectory, { recursive: true });

    await store.goto();
    await page.screenshot({
      path: join(evidenceDirectory, 'PO-001-01-entry-home.png'),
      fullPage: true,
    });

    await store.selectCategory('Laptops');
    await expect(page.getByRole('link', { name: productName, exact: true })).toBeVisible();
    await page.screenshot({
      path: join(evidenceDirectory, 'PO-001-02-laptops-category.png'),
      fullPage: true,
    });

    await store.openProduct(productName);
    await expect(page.getByRole('link', { name: 'Add to cart', exact: true })).toBeVisible();
    await page.screenshot({
      path: join(evidenceDirectory, 'PO-001-03-product-detail.png'),
      fullPage: true,
    });

    await store.addProductToCartAndAcceptAlert();
    await store.goToCart();

    await expect(page.getByRole('row', { name: new RegExp(productName) })).toBeVisible();
    await page.screenshot({
      path: join(evidenceDirectory, 'PO-001-04-cart.png'),
      fullPage: true,
    });

    await store.openPlaceOrderModal();
    await page.screenshot({
      path: join(evidenceDirectory, 'PO-001-05-place-order.png'),
      fullPage: true,
    });

    await store.completePurchase({
      name: 'QA Test',
      country: 'Spain',
      city: 'Madrid',
      card: '4111111111111111',
      month: '12',
      year: '2026',
    });

    await expect(store.orderConfirmation).toBeVisible();
    await page.screenshot({
      path: join(evidenceDirectory, 'PO-001-06-purchase-confirmation.png'),
      fullPage: true,
    });
    await store.closePurchaseConfirmation();
  });
});
