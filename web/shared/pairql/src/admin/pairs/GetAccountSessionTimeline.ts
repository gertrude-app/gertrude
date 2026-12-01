// auto-generated, do not edit
export namespace GetAccountSessionTimeline {
  export interface Input {
    accountOwnerId: UUID;
    sessionId: UUID;
    offset: number;
    asOf?: ISODateString;
  }

  export interface Output {
    rows: Array<{
      id: UUID;
      kind: string;
      occurredAt: ISODateString;
      receivedAt: ISODateString;
      sequence?: number;
      sequenceOrdered: boolean;
      pageVisitId?: UUID;
      route?: string;
      operation?: string;
      durationMs?: number;
      result?: string;
      errorId?: string;
      errorType?: string;
      errorMessage?: string;
      requestId?: string;
      requestKind?: string;
      requestGroupId?: UUID;
      attempt?: number;
      userAgent?: string;
    }>;
    nextOffset?: number;
    asOf: ISODateString;
  }
}
