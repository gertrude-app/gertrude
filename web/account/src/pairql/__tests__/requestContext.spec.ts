import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { clientForLoader, liveClient, runAccountMutation } from '../client';
import { Key } from '../keys';
import { accountQueryFn } from '../query';
import { createAccountQueryClient } from '../queryClient';
import { flowTelemetry } from '../telemetry';

beforeEach(() => {
  flowTelemetry.reset();
  vi.stubGlobal(`localStorage`, {
    getItem: (key: string) => (key === `account_id` ? `account-a` : `token-a`),
  });
  vi.stubGlobal(`window`, { location: { origin: `http://localhost` } });
});

afterEach(() => vi.unstubAllGlobals());

describe(`request attribution through the Account client`, () => {
  test(`query retries retain the original page and refreshes start a new background operation`, async () => {
    const first = flowTelemetry.commitNavigation(`first`, `account-a`, `/people`);
    const send = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async () => {
        flowTelemetry.beginNavigation(`second`);
        flowTelemetry.commitNavigation(`second`, `account-a`, `/devices`);
        throw new Error(`offline`);
      })
      .mockImplementation(async () => new Response(`[]`, { status: 200 }));
    vi.stubGlobal(`fetch`, send);
    const queryClient = createAccountQueryClient(vi.fn());
    const options = {
      queryKey: Key.people.segments,
      queryFn: accountQueryFn(queryClient, Key.people, () => liveClient.getPeople()),
      retryDelay: 0,
    };
    await queryClient.fetchQuery(options);
    const initial = send.mock.calls[0]?.[1]?.headers as Record<string, string>;
    const retry = send.mock.calls[1]?.[1]?.headers as Record<string, string>;
    expect(initial[`X-AccountPageVisitId`]).toBe(first?.pageVisitId);
    expect(retry[`X-AccountPageVisitId`]).toBe(first?.pageVisitId);
    expect(retry[`X-AccountRequestGroupId`]).toBe(initial[`X-AccountRequestGroupId`]);
    expect(initial[`X-AccountRequestAttempt`]).toBe(`1`);
    expect(retry[`X-AccountRequestAttempt`]).toBe(`2`);
    expect(Number(retry[`X-AccountClientSequence`])).toBeGreaterThan(
      Number(initial[`X-AccountClientSequence`]),
    );
    await queryClient.fetchQuery(options);
    const refresh = send.mock.calls[2]?.[1]?.headers as Record<string, string>;
    expect(refresh[`X-AccountRequestKind`]).toBe(`background`);
    expect(refresh[`X-AccountRequestAttempt`]).toBe(`1`);
    expect(refresh[`X-AccountPageVisitId`]).toBeUndefined();
    expect(refresh[`X-AccountRequestGroupId`]).not.toBe(
      initial[`X-AccountRequestGroupId`],
    );
    queryClient.clear();
  });

  test(`async mutations retain their page and group across awaits without capturing concurrent mutations`, async () => {
    const original = flowTelemetry.commitNavigation(`first`, `account-a`, `/devices`);
    let nextPageId: string | undefined;
    const send = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async () => {
        flowTelemetry.beginNavigation(`next`);
        nextPageId = flowTelemetry.commitNavigation(
          `next`,
          `account-a`,
          `/people`,
        )?.pageVisitId;
        await runAccountMutation(liveClient.getPeople, undefined);
        return new Response(`{"success":true}`, { status: 200 });
      })
      .mockImplementation(async () => new Response(`{"success":true}`, { status: 200 }));
    vi.stubGlobal(`fetch`, send);

    await runAccountMutation(async (deviceId: UUID, client) => {
      const result = await client.updateIosDeviceProfileSettings({
        deviceId,
        preventProtectionRemoval: true,
        allowDeletingApps: true,
        allowFactoryReset: false,
        allowInstallingApps: true,
      });
      if (result.isError) return result;
      return client.saveExtendedSupervisionControls({ deviceId, controls: {} });
    }, crypto.randomUUID());

    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[0]?.[0]).toContain(`/UpdateIosDeviceProfileSettings`);
    expect(send.mock.calls[2]?.[0]).toContain(`/SaveExtendedSupervisionControls`);
    const first = send.mock.calls[0]?.[1]?.headers as Record<string, string>;
    const concurrent = send.mock.calls[1]?.[1]?.headers as Record<string, string>;
    const second = send.mock.calls[2]?.[1]?.headers as Record<string, string>;
    expect(first[`X-AccountRequestKind`]).toBe(`mutation`);
    expect(second[`X-AccountRequestKind`]).toBe(`mutation`);
    expect(second[`X-AccountRequestGroupId`]).toBe(first[`X-AccountRequestGroupId`]);
    expect(first[`X-AccountPageVisitId`]).toBe(original?.pageVisitId);
    expect(second[`X-AccountPageVisitId`]).toBe(original?.pageVisitId);
    expect(concurrent[`X-AccountPageVisitId`]).toBe(nextPageId);
    expect(concurrent[`X-AccountRequestGroupId`]).not.toBe(
      first[`X-AccountRequestGroupId`],
    );
    expect(Number(second[`X-AccountClientSequence`])).toBeGreaterThan(
      Number(concurrent[`X-AccountClientSequence`]),
    );
  });

  test(`a loader client retains its pending destination after awaits and an aborted navigation`, async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => new Response(`[]`, { status: 200 }));
    vi.stubGlobal(`fetch`, send);
    flowTelemetry.commitNavigation(`first`, `account-a`, `/people`);
    flowTelemetry.beginNavigation(`aborted`);
    const client = clientForLoader(false, `aborted`);
    await client.getPeople();
    flowTelemetry.beginNavigation(`replacement`);
    const replacement = flowTelemetry.commitNavigation(
      `replacement`,
      `account-a`,
      `/devices`,
    );
    await client.getPeople();
    const first = send.mock.calls[0]?.[1]?.headers as Record<string, string>;
    const later = send.mock.calls[1]?.[1]?.headers as Record<string, string>;
    expect(later[`X-AccountRequestKind`]).toBe(`navigation`);
    expect(later[`X-AccountPageVisitId`]).toBe(first[`X-AccountPageVisitId`]);
    expect(later[`X-AccountPageVisitId`]).not.toBe(replacement?.pageVisitId);
  });

  test(`preloads and mutations keep independent contexts while responses complete out of order`, async () => {
    let finishPreload: (response: Response) => void = () => undefined;
    const send = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishPreload = resolve;
          }),
      )
      .mockImplementation(async () => new Response(`[]`, { status: 200 }));
    vi.stubGlobal(`fetch`, send);
    const visit = flowTelemetry.commitNavigation(`first`, `account-a`, `/people`);
    const preload = clientForLoader(true, `hovered`).getPeople();
    const mutation = flowTelemetry.captureRequest(`account-a`, `mutation`);
    await flowTelemetry.runRequest(mutation, () => liveClient.getPeople());
    flowTelemetry.beginNavigation(`next`);
    flowTelemetry.commitNavigation(`next`, `account-a`, `/devices`);
    finishPreload(new Response(`[]`, { status: 200 }));
    await preload;
    const preloadHeaders = send.mock.calls[0]?.[1]?.headers as Record<string, string>;
    const mutationHeaders = send.mock.calls[1]?.[1]?.headers as Record<string, string>;
    expect(preloadHeaders[`X-AccountRequestKind`]).toBe(`preload`);
    expect(preloadHeaders[`X-AccountPageVisitId`]).toBeUndefined();
    expect(mutationHeaders[`X-AccountRequestKind`]).toBe(`mutation`);
    expect(mutationHeaders[`X-AccountPageVisitId`]).toBe(visit?.pageVisitId);
  });
});
