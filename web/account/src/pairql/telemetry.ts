const STORAGE_KEY = `account_flow_session`;
const IDLE_MS = 30 * 60 * 1000;

type Session = { id: string; accountId: string; lastActive: number };

export class FlowTelemetry {
  private session: Session | null = null;
  private pageId: string | undefined;
  private locationKey: string | undefined;
  private navigating = true;
  private preloads = 0;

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
        this.session = saved as Session;
      }
    } catch {
      this.storage = undefined;
    }
  }

  reset(): void {
    this.session = null;
    this.pageId = undefined;
    try {
      this.storage?.removeItem(STORAGE_KEY);
    } catch {
      this.storage = undefined;
    }
  }

  beginNavigation(): void {
    this.navigating = true;
  }

  commitNavigation(key: string): void {
    if (key !== this.locationKey) {
      this.locationKey = key;
      this.pageId = crypto.randomUUID();
    }
    this.navigating = false;
  }

  beginPreload(): () => void {
    this.preloads++;
    return () => {
      this.preloads--;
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
      this.session = { id: crypto.randomUUID(), accountId, lastActive: now };
      this.pageId = crypto.randomUUID();
    }
    this.session.lastActive = now;
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.session));
    } catch {
      this.storage = undefined;
    }
    return {
      'X-AccountSessionId': this.session.id,
      ...(!this.navigating && this.preloads === 0 && this.pageId
        ? { 'X-AccountPageVisitId': this.pageId }
        : {}),
    };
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
