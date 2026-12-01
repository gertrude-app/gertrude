const STORAGE_KEY = `account_flow_session`;
const IDLE_MS = 30 * 60 * 1000;

export type PageVisit = {
  eventId: string;
  sessionId: string;
  pageVisitId: string;
  route: string;
  clientTimestamp: number;
  sequence: number;
};

type Session = { id: string; accountId: string; lastActive: number; sequence: number };

export type RequestKind =
  `query` | `background` | `mutation` | `navigation` | `preload` | `unscoped`;

export type RequestContext = {
  session: Session;
  pageVisitId?: string;
  kind: RequestKind;
  groupId: string;
  attempt: number;
  generation: number;
};

export class FlowTelemetry {
  private session: Session | null = null;
  private generation = 0;
  private pageId: string | undefined;
  private locationKey: string | undefined;
  private navigating = true;
  private pendingNavigation?: { key: string; pageId: string };
  private activeRequest?: RequestContext;
  private queryRequests = new WeakMap<object, RequestContext>();

  constructor(private storage?: Storage) {
    try {
      const saved: unknown = JSON.parse(storage?.getItem(STORAGE_KEY) ?? `null`);
      if (
        saved &&
        typeof saved === `object` &&
        `id` in saved &&
        typeof saved.id === `string` &&
        `accountId` in saved &&
        typeof saved.accountId === `string` &&
        `lastActive` in saved &&
        typeof saved.lastActive === `number`
      ) {
        this.session = {
          ...(saved as Session),
          sequence:
            `sequence` in saved &&
            Number.isSafeInteger(saved.sequence) &&
            typeof saved.sequence === `number` &&
            saved.sequence >= 0
              ? saved.sequence
              : 0,
        };
      }
    } catch {
      this.storage = undefined;
    }
  }

  reset(): void {
    this.generation++;
    this.session = null;
    this.pageId = undefined;
    this.locationKey = undefined;
    this.pendingNavigation = undefined;
    try {
      this.storage?.removeItem(STORAGE_KEY);
    } catch {
      this.storage = undefined;
    }
  }

  beginNavigation(key?: string): void {
    this.navigating = true;
    if (key === this.locationKey) this.pendingNavigation = undefined;
    if (key && key !== this.locationKey && key !== this.pendingNavigation?.key) {
      this.pendingNavigation = { key, pageId: crypto.randomUUID() };
    }
  }

  commitNavigation(
    key: string,
    accountId?: string | null,
    route?: string | null,
    now = Date.now(),
  ): PageVisit | null {
    if (this.pendingNavigation && this.pendingNavigation.key !== key) return null;
    this.navigating = false;
    if (key === this.locationKey) {
      this.pendingNavigation = undefined;
      return null;
    }
    if (accountId && route) this.headers(accountId, now);
    this.locationKey = key;
    this.pageId = this.pendingNavigation?.pageId ?? crypto.randomUUID();
    this.pendingNavigation = undefined;
    if (!accountId || !route || !this.session) return null;
    this.session.sequence++;
    this.persistSession();
    return {
      eventId: crypto.randomUUID(),
      sessionId: this.session.id,
      pageVisitId: this.pageId,
      route,
      clientTimestamp: now,
      sequence: this.session.sequence,
    };
  }

  captureRequest(
    accountId: string | null,
    kind: RequestKind,
    navigationKey?: string,
    now = Date.now(),
  ): RequestContext | undefined {
    if (!accountId) return undefined;
    const headers = this.headers(accountId, now);
    if (!this.session) return undefined;
    const pageVisitId =
      kind === `navigation`
        ? this.pendingNavigation?.key === navigationKey
          ? this.pendingNavigation?.pageId
          : navigationKey === this.locationKey
            ? headers[`X-AccountPageVisitId`]
            : undefined
        : kind === `query` || kind === `mutation`
          ? headers[`X-AccountPageVisitId`]
          : undefined;
    return {
      session: this.session,
      pageVisitId,
      kind,
      groupId: crypto.randomUUID(),
      attempt: 1,
      generation: this.generation,
    };
  }

  runRequest<T>(context: RequestContext | undefined, fn: () => T): T {
    const previous = this.activeRequest;
    this.activeRequest = context;
    try {
      return fn();
    } finally {
      this.activeRequest = previous;
    }
  }

  runQuery<T>(
    query: object,
    failureCount: number,
    accountId: string | null,
    background: boolean,
    fn: () => T,
  ): T {
    let context = failureCount > 0 ? this.queryRequests.get(query) : undefined;
    if (context) {
      context.attempt = failureCount + 1;
    } else {
      context = this.captureRequest(accountId, background ? `background` : `query`);
      if (context) this.queryRequests.set(query, context);
    }
    return this.runRequest(context, fn);
  }

  requestHeaders(
    accountId: string | null,
    context = this.activeRequest,
    now = Date.now(),
  ): Record<string, string> {
    context ??= this.captureRequest(accountId, `unscoped`, undefined, now);
    if (
      !context ||
      context.session.accountId !== accountId ||
      context.generation !== this.generation
    )
      return {};
    context.session.sequence++;
    if (context.session === this.session) this.persistSession();
    return {
      'X-AccountSessionId': context.session.id,
      ...(context.pageVisitId ? { 'X-AccountPageVisitId': context.pageVisitId } : {}),
      'X-AccountRequestKind': context.kind,
      'X-AccountRequestGroupId': context.groupId,
      'X-AccountRequestAttempt': `${context.attempt}`,
      'X-AccountClientTimestamp': `${now}`,
      'X-AccountClientSequence': `${context.session.sequence}`,
    };
  }

  headers(accountId: string | null, now = Date.now()): Record<string, string> {
    if (!accountId) {
      this.reset();
      return {};
    }
    if (
      !this.session ||
      this.session.accountId !== accountId ||
      now - this.session.lastActive >= IDLE_MS ||
      now < this.session.lastActive
    ) {
      this.session = { id: crypto.randomUUID(), accountId, lastActive: now, sequence: 0 };
      this.pageId = undefined;
    }
    this.session.lastActive = now;
    this.persistSession();
    return {
      'X-AccountSessionId': this.session.id,
      ...(!this.navigating && this.pageId ? { 'X-AccountPageVisitId': this.pageId } : {}),
    };
  }

  private persistSession(): void {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.session));
    } catch {
      this.storage = undefined;
    }
  }
}

function createFlowTelemetry(): FlowTelemetry {
  try {
    const telemetry = new FlowTelemetry(window.sessionStorage);
    const navigation = performance.getEntriesByType(`navigation`)[0] as
      PerformanceNavigationTiming | undefined;
    if (navigation?.type !== `reload` && navigation?.type !== `back_forward`) {
      telemetry.reset();
    }
    window.addEventListener(`storage`, (event) => {
      if (
        event.key === null ||
        event.key === `account_token` ||
        event.key === `account_id`
      ) {
        telemetry.reset();
      }
    });
    return telemetry;
  } catch {
    return new FlowTelemetry();
  }
}

export const flowTelemetry = createFlowTelemetry();
