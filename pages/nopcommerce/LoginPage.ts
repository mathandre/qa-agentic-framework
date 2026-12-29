import type { Locator, Page, Response } from '@playwright/test';

const HOME_URL = 'https://demo.nopcommerce.com/';
const LOGIN_URL = new URL('login', HOME_URL).toString();
const SECURITY_CHALLENGE =
  /performing security verification|checking your browser|attention required|sorry,\s*you have been blocked|cloudflare ray id/i;

export class LoginPage {
  readonly email: Locator;
  readonly password: Locator;
  readonly rememberMe: Locator;
  readonly forgotPasswordLink: Locator;
  readonly loginLink: Locator;
  readonly loginButton: Locator;
  readonly loginError: Locator;

  constructor(private readonly page: Page) {
    this.email = page.getByLabel('Email:', { exact: true });
    this.password = page.getByLabel('Password:', { exact: true });
    this.rememberMe = page.getByLabel(/Remember me/);
    this.forgotPasswordLink = page.getByRole('link', {
      name: 'Forgot password?',
      exact: true,
    });
    this.loginLink = page.getByRole('link', { name: 'Log in', exact: true });
    this.loginButton = page.getByRole('button', { name: 'Log in', exact: true });
    this.loginError = page.getByText('Login was unsuccessful.', { exact: false });
  }

  async openHome(): Promise<void> {
    const response = await this.page.goto(HOME_URL, { waitUntil: 'domcontentloaded' });
    await this.ensureDemoAvailable(response);
  }

  async openLogin(): Promise<void> {
    const response = await this.page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' });
    await this.ensureDemoAvailable(response);
  }

  async openLoginFromHeader(): Promise<void> {
    await this.loginLink.click();
    await this.page.waitForURL(/\/login/);
    await this.ensureDemoAvailable(null);
  }

  async enterCredentials(email: string, password: string): Promise<void> {
    await this.email.fill(email);
    await this.password.fill(password);
  }

  async submit(): Promise<void> {
    await this.loginButton.click();
    await this.ensureDemoAvailable(null);
  }

  private async ensureDemoAvailable(response: Response | null): Promise<void> {
    const headers = response?.headers() || {};
    const server = headers.server?.toLowerCase() || '';
    const cloudflareResponse =
      headers['cf-mitigated']?.toLowerCase() === 'challenge' ||
      (Boolean(response && [403, 429, 503].includes(response.status())) &&
        (Boolean(headers['cf-ray']) || server.includes('cloudflare')));
    const bodyText = await this.page.locator('body').innerText();

    if (cloudflareResponse || SECURITY_CHALLENGE.test(bodyText)) {
      throw new Error(
        'ENV_BLOCK: nopCommerce demo is blocked by WAF/Cloudflare security verification.',
      );
    }
  }
}
