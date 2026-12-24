import { test as base, expect } from '@playwright/test';
import { DemoblazeApi } from '../api/DemoblazeApi';
import { DemoblazePage } from '../pages/DemoblazePage';

interface TestFixtures {
  visitorId: string;
  demoblazeApi: DemoblazeApi;
  demoblazePage: DemoblazePage;
}

export const test = base.extend<TestFixtures>({
  visitorId: async ({}, use) => {
    const randomPart = Math.random().toString(36).slice(2);
    await use(`qa-${Date.now()}-${randomPart}`);
  },

  demoblazeApi: async ({ request }, use) => {
    await use(new DemoblazeApi(request));
  },

  demoblazePage: async ({ context, page, visitorId }, use) => {
    await context.addCookies([
      {
        name: 'user',
        value: visitorId,
        domain: 'www.demoblaze.com',
        path: '/',
      },
    ]);

    await use(new DemoblazePage(page));
  },
});

export { expect };
