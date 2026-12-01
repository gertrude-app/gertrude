// auto-generated, do not edit
export namespace GetAccountSessions {
  export interface Input {
    accountOwnerId?: UUID;
    sinceHours: number;
    offset: number;
    asOf?: ISODateString;
  }

  export interface Output {
    sessions: Array<{
      accountOwnerId: UUID;
      accountOwnerEmail: string;
      sessionId: UUID;
      startedAt: ISODateString;
      lastReceivedAt: ISODateString;
      pageCount: number;
      requestCount: number;
      errorCount: number;
      slowCount: number;
    }>;
    nextOffset?: number;
    asOf: ISODateString;
  }
}
