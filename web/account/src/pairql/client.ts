import AccountClient from '@shared/pairql/account';
import type { RequestContext } from './telemetry';
import type { PqlError, Result } from '@shared/pairql';
import type { ClientAuth } from '@shared/pairql/src/account';
import { getAccountId, getToken } from './auth';
import { flowTelemetry } from './telemetry';

export const apiEndpoint = getApiEndpoint();

export const liveClient = new AccountClient(apiEndpoint, prepareRequest);

export function clientForLoader(preload: boolean, navigationKey?: string): AccountClient {
  const context = flowTelemetry.captureRequest(
    getAccountId(),
    preload ? `preload` : `navigation`,
    navigationKey,
  );
  return clientWithContext(context);
}

export function runAccountMutation<T, V>(
  fn: (arg: V, client: AccountClient) => Promise<Result<T, PqlError>>,
  arg: V,
): Promise<Result<T, PqlError>> {
  const context = flowTelemetry.captureRequest(getAccountId(), `mutation`);
  const client = clientWithContext(context);
  return flowTelemetry.runRequest(context, () => fn(arg, client));
}

function clientWithContext(context: RequestContext | undefined): AccountClient {
  return new AccountClient(apiEndpoint, (init, auth) =>
    prepareRequest(init, auth, context),
  );
}

function prepareRequest(
  init: RequestInit,
  auth: ClientAuth,
  context?: RequestContext,
): PqlError | null {
  const headers = init.headers as Record<string, string>;

  if (!apiEndpoint.startsWith(`https://api.`)) {
    headers[`X-DashboardUrl`] = window.location.origin;
  }

  if (auth === `parent`) {
    const token = getToken();
    if (!token) {
      return {
        isPqlError: true,
        id: `8f2c1d4a`,
        type: `loggedOut`,
        debugMessage: `No account token found`,
      };
    }
    headers[`X-AccountToken`] = token;
    Object.assign(headers, flowTelemetry.requestHeaders(getAccountId(), context));
  }
  return null;
}

function getApiEndpoint(): string {
  const endpoint = import.meta.env.VITE_API_ENDPOINT;
  if (!endpoint) {
    throw new Error(`VITE_API_ENDPOINT environment variable is not set`);
  }
  return endpoint;
}
