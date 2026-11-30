import { describe, expect, test, vi } from 'vitest';
import { FlowTelemetry } from '../telemetry';

describe(`Account flow correlation`, () => {
  test(`rotates pages for navigation, preserves request snapshots, and ignores duplicate commits`, () => {
    const telemetry = new FlowTelemetry();
    telemetry.commitNavigation(`first`);
    const first = telemetry.headers(`account-a`, 0);
    telemetry.beginNavigation();
    expect(telemetry.headers(`account-a`, 1)[`X-AccountPageVisitId`]).toBeUndefined();
    telemetry.commitNavigation(`second`);
    const second = telemetry.headers(`account-a`, 2);
    expect(second[`X-AccountSessionId`]).toBe(first[`X-AccountSessionId`]);
    expect(second[`X-AccountPageVisitId`]).not.toBe(first[`X-AccountPageVisitId`]);
    telemetry.commitNavigation(`second`);
    expect(telemetry.headers(`account-a`, 3)).toEqual(second);
    telemetry.commitNavigation(`first`);
    expect(telemetry.headers(`account-a`, 4)[`X-AccountPageVisitId`]).not.toBe(
      first[`X-AccountPageVisitId`],
    );
  });

  test(`preloads never claim a visit or suppress an unrelated mutation`, () => {
    const telemetry = new FlowTelemetry();
    const visit = telemetry.commitNavigation(`first`, `account-a`, `/people`, 0);
    const preload = telemetry.captureRequest(`account-a`, `preload`, `destination`, 1);
    const mutation = telemetry.captureRequest(`account-a`, `mutation`, undefined, 2);
    expect(
      telemetry.requestHeaders(`account-a`, preload, 3)[`X-AccountPageVisitId`],
    ).toBeUndefined();
    expect(
      telemetry.requestHeaders(`account-a`, mutation, 4)[`X-AccountPageVisitId`],
    ).toBe(visit?.pageVisitId);
  });

  test(`loader requests keep their destination through navigation and later completion`, () => {
    const telemetry = new FlowTelemetry();
    const first = telemetry.commitNavigation(`first`, `account-a`, `/people`, 0);
    telemetry.beginNavigation(`second`);
    const loader = telemetry.captureRequest(`account-a`, `navigation`, `second`, 1);
    const headers = telemetry.requestHeaders(`account-a`, loader, 2);
    expect(headers[`X-AccountPageVisitId`]).not.toBe(first?.pageVisitId);
    const second = telemetry.commitNavigation(`second`, `account-a`, `/devices`, 3);
    expect(headers[`X-AccountPageVisitId`]).toBe(second?.pageVisitId);
    telemetry.beginNavigation(`third`);
    telemetry.commitNavigation(`third`, `account-a`, `/settings`, 4);
    expect(telemetry.requestHeaders(`account-a`, loader, 5)[`X-AccountPageVisitId`]).toBe(
      second?.pageVisitId,
    );
    expect(Number(headers[`X-AccountClientSequence`])).toBeLessThan(second!.sequence);
  });

  test(`aborted navigation never becomes a visit and cannot claim the replacement page`, () => {
    const telemetry = new FlowTelemetry();
    telemetry.beginNavigation(`aborted`);
    const loader = telemetry.captureRequest(`account-a`, `navigation`, `aborted`, 0);
    const headers = telemetry.requestHeaders(`account-a`, loader, 1);
    telemetry.beginNavigation(`replacement`);
    expect(telemetry.commitNavigation(`aborted`, `account-a`, `/people`, 2)).toBeNull();
    const visit = telemetry.commitNavigation(`replacement`, `account-a`, `/devices`, 3);
    expect(visit?.pageVisitId).not.toBe(headers[`X-AccountPageVisitId`]);
    expect(telemetry.requestHeaders(`account-a`, loader, 4)[`X-AccountPageVisitId`]).toBe(
      headers[`X-AccountPageVisitId`],
    );
  });

  test(`returning to the current location abandons the pending visit and restores attribution`, () => {
    const telemetry = new FlowTelemetry();
    const first = telemetry.commitNavigation(`first`, `account-a`, `/people`, 0);
    telemetry.beginNavigation(`aborted`);
    telemetry.beginNavigation(`first`);
    expect(telemetry.commitNavigation(`first`, `account-a`, `/people`, 1)).toBeNull();
    const mutation = telemetry.captureRequest(`account-a`, `mutation`, undefined, 2);
    expect(
      telemetry.requestHeaders(`account-a`, mutation, 3)[`X-AccountPageVisitId`],
    ).toBe(first?.pageVisitId);
  });

  test(`background and unscoped calls do not imply a visit`, () => {
    const telemetry = new FlowTelemetry();
    telemetry.commitNavigation(`first`, `account-a`, `/people`, 0);
    const background = telemetry.captureRequest(`account-a`, `background`, undefined, 1);
    expect(telemetry.requestHeaders(`account-a`, background, 2)).toMatchObject({
      'X-AccountRequestKind': `background`,
    });
    expect(
      telemetry.requestHeaders(`account-a`, background, 3)[`X-AccountPageVisitId`],
    ).toBeUndefined();
    expect(
      telemetry.requestHeaders(`account-a`, undefined, 4)[`X-AccountRequestKind`],
    ).toBe(`unscoped`);
    expect(
      telemetry.requestHeaders(`account-a`, undefined, 5)[`X-AccountPageVisitId`],
    ).toBeUndefined();
  });

  test(`request contexts cannot cross logout or account changes`, () => {
    const telemetry = new FlowTelemetry();
    const request = telemetry.captureRequest(`account-a`, `query`, undefined, 0);
    expect(telemetry.requestHeaders(`account-b`, request, 1)).toEqual({});
    telemetry.reset();
    expect(telemetry.requestHeaders(`account-a`, request, 2)).toEqual({});
  });

  test(`scopes only request starts and never leaks into deferred or concurrent work`, async () => {
    const telemetry = new FlowTelemetry();
    const request = telemetry.captureRequest(`account-a`, `mutation`);
    const deferred = telemetry.runRequest(request, async () => {
      const first = telemetry.requestHeaders(`account-a`);
      await Promise.resolve();
      return [first, telemetry.requestHeaders(`account-a`)];
    });
    expect(telemetry.requestHeaders(`account-a`)[`X-AccountRequestKind`]).toBe(
      `unscoped`,
    );
    const [first, later] = await deferred;
    expect(first?.[`X-AccountRequestKind`]).toBe(`mutation`);
    expect(later?.[`X-AccountRequestKind`]).toBe(`unscoped`);
  });

  test(`expires idle sessions and isolates accounts, logout, and separate tabs`, () => {
    const telemetry = new FlowTelemetry();
    const first = telemetry.headers(`account-a`, 0)[`X-AccountSessionId`];
    expect(telemetry.headers(`account-a`, 100)[`X-AccountSessionId`]).toBe(first);
    const expired = telemetry.headers(`account-a`, 1_800_100)[`X-AccountSessionId`];
    expect(expired).not.toBe(first);
    const other = telemetry.headers(`account-b`, 1_800_101)[`X-AccountSessionId`];
    expect(other).not.toBe(expired);
    expect(telemetry.headers(null)).toEqual({});
    expect(telemetry.headers(`account-b`)[`X-AccountSessionId`]).not.toBe(other);
    expect(new FlowTelemetry().headers(`account-a`)[`X-AccountSessionId`]).not.toBe(
      first,
    );
  });

  test(`restores a session after reload but starts a new page`, () => {
    let saved: string | null = null;
    const storage = {
      getItem: () => saved,
      setItem: (_key: string, value: string) => {
        saved = value;
      },
      removeItem: () => {
        saved = null;
      },
    } as unknown as Storage;
    const firstTab = new FlowTelemetry(storage);
    const firstVisit = firstTab.commitNavigation(`first`, `account-a`, `/people`, 0);
    const first = firstTab.headers(`account-a`, 0);
    const reloaded = new FlowTelemetry(storage);
    const secondVisit = reloaded.commitNavigation(`first`, `account-a`, `/people`, 1);
    expect(secondVisit?.sequence).toBe(2);
    expect(secondVisit?.eventId).not.toBe(firstVisit?.eventId);
    const second = reloaded.headers(`account-a`, 1);
    expect(second[`X-AccountSessionId`]).toBe(first[`X-AccountSessionId`]);
    expect(second[`X-AccountPageVisitId`]).not.toBe(first[`X-AccountPageVisitId`]);
    reloaded.reset();
    expect(saved).toBeNull();
  });

  test(`storage failures do not prevent requests or in-memory correlation`, () => {
    const fail = vi.fn(() => {
      throw new Error(`Storage disabled`);
    });
    const telemetry = new FlowTelemetry({
      getItem: fail,
      setItem: fail,
      removeItem: fail,
    } as unknown as Storage);
    const first = telemetry.headers(`account-a`, 0);
    expect(telemetry.headers(`account-a`, 1)).toEqual(first);
    expect(() => telemetry.reset()).not.toThrow();
  });
});
