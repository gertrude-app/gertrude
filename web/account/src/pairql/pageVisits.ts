import type { PageVisit } from './telemetry';

type Credentials = { accountId: string; token: string };
type PendingVisit = { visit: PageVisit; credentials: Credentials; queuedAt: number };

export class PageVisitQueue {
  private pending: PendingVisit[] = [];
  private sending = false;

  constructor(
    private endpoint: string,
    private credentials: () => Credentials | null,
    private send: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  enqueue(visit: PageVisit): void {
    const credentials = this.credentials();
    if (!credentials) return;
    this.pending = this.pending.filter((item) => this.isCurrent(item));
    if (this.pending.length >= 20) this.pending.shift();
    this.pending.push({ visit, credentials, queuedAt: Date.now() });
    void this.flush();
  }

  private isCurrent(item: PendingVisit): boolean {
    const current = this.credentials();
    return (
      current?.accountId === item.credentials.accountId &&
      current.token === item.credentials.token &&
      Date.now() - item.queuedAt < 60_000
    );
  }

  private async flush(): Promise<void> {
    if (this.sending) return;
    this.sending = true;
    try {
      let item: PendingVisit | undefined;
      while ((item = this.pending.shift())) {
        for (let attempt = 0; attempt < 2 && this.isCurrent(item); attempt++) {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 3000);
          let retry = false;
          try {
            const response = await this.send(this.endpoint, {
              method: `POST`,
              headers: {
                'Content-Type': `application/json`,
                'X-AccountToken': item.credentials.token,
              },
              body: JSON.stringify(item.visit),
              signal: controller.signal,
              keepalive: true,
              credentials: `omit`,
            });
            retry = response.status === 429 || response.status >= 500;
          } catch {
            retry = true;
          } finally {
            clearTimeout(timeout);
          }
          if (!retry || attempt === 1) break;
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }
    } catch {
      this.pending = [];
    } finally {
      this.sending = false;
    }
  }
}

export function pageVisitRoute<RouteId extends string>(
  matches: ReadonlyArray<{ routeId: RouteId; status: string; globalNotFound?: boolean }>,
  routes: Partial<Record<RouteId, { fullPath: string }>>,
): string | null {
  const match = matches.at(-1);
  if (
    !match ||
    !match.routeId.startsWith(`/_app/`) ||
    matches.some((item) => item.status !== `success` || item.globalNotFound)
  )
    return null;
  const pattern = routes[match.routeId]?.fullPath;
  return pattern ? pattern.replace(/\/$/, ``) || `/` : null;
}
