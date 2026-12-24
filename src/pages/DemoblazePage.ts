import { Page, Locator, expect } from '@playwright/test';

export class DemoblazePage {
  readonly page: Page;
  readonly cartLink: Locator;
  readonly cartProductRows: Locator;
  readonly placeOrderButton: Locator;
  readonly orderModal: Locator;
  readonly purchaseButton: Locator;
  readonly closeOrderModalButton: Locator;
  readonly orderConfirmation: Locator;
  readonly confirmationOkButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.cartLink = page.getByRole('link', { name: 'Cart', exact: true });
    this.cartProductRows = page
      .getByRole('table')
      .getByRole('row')
      .filter({ has: page.getByRole('link', { name: 'Delete', exact: true }) });
    this.placeOrderButton = page.getByRole('button', { name: 'Place Order' });
    this.orderModal = page.getByRole('dialog', { name: 'Place order' });
    this.purchaseButton = this.orderModal.getByRole('button', { name: 'Purchase', exact: true });
    this.closeOrderModalButton = this.orderModal.getByRole('button', { name: 'Close', exact: true });
    this.orderConfirmation = page.getByRole('heading', { name: 'Thank you for your purchase!' });
    this.confirmationOkButton = page.getByRole('button', { name: 'OK', exact: true });
  }

  async goto() {
    await this.page.goto('/');
  }

  async selectCategory(category: 'Phones' | 'Laptops' | 'Monitors') {
    await this.page.getByRole('link', { name: category }).click();
  }

  async openProduct(productName: string) {
    await this.page.getByRole('link', { name: productName }).click();
  }

  async addProductToCartAndAcceptAlert() {
    const dialogPromise = this.page.waitForEvent('dialog');
    await this.page.getByRole('link', { name: 'Add to cart' }).click();
    const dialog = await dialogPromise;
    expect(dialog.message()).toContain('Product added');
    await dialog.accept();
  }

  async goToCart() {
    await this.cartLink.click();
    await expect(this.placeOrderButton).toBeVisible();
  }

  async gotoCartDirectly() {
    await this.page.goto('/cart.html');
    await expect(this.placeOrderButton).toBeVisible();
  }

  async openPlaceOrderModal() {
    await this.placeOrderButton.click();
    await expect(this.orderModal).toBeVisible();
  }

  async completePurchase(order: {
    name: string;
    country: string;
    city: string;
    card: string;
    month: string;
    year: string;
  }) {
    await this.orderModal.getByLabel(/Name:/).fill(order.name);
    await this.orderModal.getByLabel('Country:', { exact: true }).fill(order.country);
    await this.orderModal.getByLabel('City:', { exact: true }).fill(order.city);
    await this.orderModal.getByLabel('Credit card:', { exact: true }).fill(order.card);
    await this.orderModal.getByLabel('Month:', { exact: true }).fill(order.month);
    await this.orderModal.getByLabel('Year:', { exact: true }).fill(order.year);
    await this.purchaseButton.click();
  }

  async closePurchaseConfirmation() {
    await expect(this.orderConfirmation).toBeVisible();
    await this.confirmationOkButton.click();
  }
}
