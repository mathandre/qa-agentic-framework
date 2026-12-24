import { randomUUID } from 'node:crypto';
import { APIRequestContext } from '@playwright/test';

interface CartItem {
  cookie: string;
  id: string;
  prod_id: number;
}

interface CartResponse {
  Items: CartItem[];
}

function isCartResponse(value: unknown): value is CartResponse {
  if (typeof value !== 'object' || value === null || !('Items' in value)) {
    return false;
  }

  return (
    Array.isArray(value.Items) &&
    value.Items.every(
      (item: unknown) =>
        typeof item === 'object' &&
        item !== null &&
        'cookie' in item &&
        typeof item.cookie === 'string' &&
        'id' in item &&
        typeof item.id === 'string' &&
        'prod_id' in item &&
        typeof item.prod_id === 'number',
    )
  );
}

export class DemoblazeApi {
  private readonly apiUrl = 'https://api.demoblaze.com';

  constructor(private readonly request: APIRequestContext) {}

  async addProductToCart(visitorCookie: string, productId: number): Promise<void> {
    const response = await this.request.post(`${this.apiUrl}/addtocart`, {
      data: {
        id: randomUUID(),
        cookie: `user=${visitorCookie}`,
        prod_id: productId,
        flag: false,
      },
    });

    if (!response.ok()) {
      throw new Error(`Failed to add product to cart: HTTP ${response.status()}`);
    }
  }

  async getCartItems(visitorCookie: string): Promise<CartResponse> {
    const response = await this.request.post(`${this.apiUrl}/viewcart`, {
      data: {
        cookie: `user=${visitorCookie}`,
        flag: false,
      },
    });

    if (!response.ok()) {
      throw new Error(`Failed to get cart items: HTTP ${response.status()}`);
    }

    const data: unknown = await response.json();
    if (!isCartResponse(data)) {
      throw new Error('Demoblaze returned an invalid cart response');
    }

    return data;
  }
}
