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

  test(`omits page attribution until every concurrent preload finishes`, () => {
    const telemetry = new FlowTelemetry();
    telemetry.commitNavigation(`first`);
    const first = telemetry.headers(`account-a`, 0);
    const endFirst = telemetry.beginPreload();
    const endSecond = telemetry.beginPreload();
    endFirst();
    expect(telemetry.headers(`account-a`, 1)[`X-AccountPageVisitId`]).toBeUndefined();
    endSecond();
    expect(telemetry.headers(`account-a`, 2)).toEqual(first);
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
