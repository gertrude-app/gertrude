import { afterEach, describe, expect, test, vi } from 'vitest';
import type { PageVisit } from '../telemetry';
import { PageVisitQueue, pageVisitRoute } from '../pageVisits';
import { FlowTelemetry } from '../telemetry';

const visit: PageVisit = {
  eventId: `event`,
  sessionId: `session`,
  pageVisitId: `page`,
  route: `/people/$personId`,
  clientTimestamp: 1_700_000_000_000,
  sequence: 1,
};
const credentials = { accountId: `account-a`, token: `token-a` };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe(`page visit recording`, () => {
  test(`records cached navigation once and keeps visit and request IDs aligned`, () => {
    const telemetry = new FlowTelemetry();
    const first = telemetry.commitNavigation(`first`, `account-a`, `/people`, 100);
    expect(first).toMatchObject({ route: `/people`, sequence: 1, clientTimestamp: 100 });
    expect(telemetry.headers(`account-a`, 101)[`X-AccountPageVisitId`]).toBe(
      first?.pageVisitId,
    );
    expect(telemetry.commitNavigation(`first`, `account-a`, `/people`, 102)).toBeNull();
    const second = telemetry.commitNavigation(`second`, `account-a`, `/devices`, 103);
    expect(second?.sessionId).toBe(first?.sessionId);
    expect(second?.sequence).toBe(2);
    expect(second?.pageVisitId).not.toBe(first?.pageVisitId);
    const back = telemetry.commitNavigation(`first`, `account-a`, `/people`, 104);
    expect(back?.sequence).toBe(3);
    expect(back?.eventId).not.toBe(first?.eventId);
    expect(back?.pageVisitId).not.toBe(first?.pageVisitId);
  });

  test(`does not record anonymous or unresolved routes and resets sequence for new accounts`, () => {
    const telemetry = new FlowTelemetry();
    expect(telemetry.commitNavigation(`login`, null, `/login`)).toBeNull();
    expect(telemetry.commitNavigation(`missing`, `account-a`, null)).toBeNull();
    const first = telemetry.commitNavigation(`first`, `account-a`, `/people`);
    telemetry.reset();
    const second = telemetry.commitNavigation(`first`, `account-b`, `/people`);
    expect(second?.sequence).toBe(1);
    expect(second?.sessionId).not.toBe(first?.sessionId);
  });

  test(`uses route definitions and excludes anonymous, failed, and not-found matches`, () => {
    const routes = {
      '/_app/people/$personId/': { fullPath: `/people/$personId/` },
      '/_app/connect/$flow/$code': { fullPath: `/connect/$flow/$code` },
      '/login': { fullPath: `/login` },
    };
    expect(
      pageVisitRoute([{ routeId: `/_app/people/$personId/`, status: `success` }], routes),
    ).toBe(`/people/$personId`);
    expect(
      pageVisitRoute(
        [{ routeId: `/_app/connect/$flow/$code`, status: `success` }],
        routes,
      ),
    ).toBe(`/connect/$flow/$code`);
    expect(pageVisitRoute([{ routeId: `/login`, status: `success` }], routes)).toBeNull();
    expect(
      pageVisitRoute([{ routeId: `/_app/people/$personId/`, status: `error` }], routes),
    ).toBeNull();
    expect(
      pageVisitRoute(
        [{ routeId: `/_app/people/$personId/`, status: `success`, globalNotFound: true }],
        routes,
      ),
    ).toBeNull();
  });
});

describe(`page visit delivery`, () => {
  test(`delivers with the default browser fetch without an invalid receiver`, async () => {
    vi.useFakeTimers();
    const send = vi.fn<typeof fetch>(function (this: unknown) {
      if (this !== undefined && this !== globalThis) {
        throw new TypeError(`Illegal invocation`);
      }
      return Promise.resolve(new Response(null, { status: 204 }));
    });
    vi.stubGlobal(`fetch`, send);

    new PageVisitQueue(`/account-page-visits`, () => credentials).enqueue(visit);
    await vi.runAllTimersAsync();

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      `/account-page-visits`,
      expect.objectContaining({ method: `POST`, body: JSON.stringify(visit) }),
    );
  });

  test(`retries the same event once without adding correlation headers`, async () => {
    vi.useFakeTimers();
    const send = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error(`offline`))
      .mockResolvedValue(new Response(null, { status: 204 }));
    const queue = new PageVisitQueue(`/account-page-visits`, () => credentials, send);
    queue.enqueue(visit);
    await vi.runAllTimersAsync();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]?.[1]?.body).toBe(JSON.stringify(visit));
    expect(send.mock.calls[1]?.[1]?.body).toBe(send.mock.calls[0]?.[1]?.body);
    expect(send.mock.calls[0]?.[1]?.headers).toEqual({
      'Content-Type': `application/json`,
      'X-AccountToken': `token-a`,
    });
  });

  test.each([400, 401, 403])(`does not retry a %s response`, async (status) => {
    vi.useFakeTimers();
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status }));
    new PageVisitQueue(`/account-page-visits`, () => credentials, send).enqueue(visit);
    await vi.runAllTimersAsync();
    expect(send).toHaveBeenCalledTimes(1);
  });

  test.each([429, 500])(`bounds retries when the endpoint returns %s`, async (status) => {
    vi.useFakeTimers();
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status }));
    new PageVisitQueue(`/account-page-visits`, () => credentials, send).enqueue(visit);
    await vi.runAllTimersAsync();
    expect(send).toHaveBeenCalledTimes(2);
  });

  test(`drops pending visits and retries after credentials change`, async () => {
    vi.useFakeTimers();
    let current = credentials;
    const send = vi.fn<typeof fetch>().mockRejectedValue(new Error(`offline`));
    const queue = new PageVisitQueue(`/account-page-visits`, () => current, send);
    queue.enqueue(visit);
    queue.enqueue({ ...visit, eventId: `next` });
    current = { accountId: `account-b`, token: `token-b` };
    await vi.runAllTimersAsync();
    expect(send).toHaveBeenCalledTimes(1);
    queue.enqueue({ ...visit, eventId: `new-account` });
    await vi.runAllTimersAsync();
    expect(send.mock.calls[1]?.[1]?.headers).toMatchObject({
      'X-AccountToken': `token-b`,
    });
  });

  test(`bounds pending visits while a request is in flight`, async () => {
    vi.useFakeTimers();
    let finish: (response: Response) => void = () => undefined;
    const send = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValue(new Response(null, { status: 204 }));
    const queue = new PageVisitQueue(`/account-page-visits`, () => credentials, send);
    for (let i = 0; i < 30; i++) queue.enqueue({ ...visit, eventId: `${i}` });
    finish(new Response(null, { status: 204 }));
    await vi.runAllTimersAsync();
    expect(send).toHaveBeenCalledTimes(21);
    expect(JSON.parse(send.mock.calls[1]?.[1]?.body as string).eventId).toBe(`10`);
  });

  test(`aborts stalled delivery and stops after two attempts`, async () => {
    vi.useFakeTimers();
    const send = vi.fn<typeof fetch>().mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(`abort`, () => reject(new Error(`aborted`)));
        }),
    );
    new PageVisitQueue(`/account-page-visits`, () => credentials, send).enqueue(visit);
    await vi.runAllTimersAsync();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
  });

  test(`does not send anonymous visits`, async () => {
    const send = vi.fn<typeof fetch>();
    new PageVisitQueue(`/account-page-visits`, () => null, send).enqueue(visit);
    expect(send).not.toHaveBeenCalled();
  });
});
