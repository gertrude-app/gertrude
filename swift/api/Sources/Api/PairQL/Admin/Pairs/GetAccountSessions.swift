import DuetSQL
import Foundation
import PairQL
import PostgresKit

struct GetAccountSessions: Pair {
  static let auth: ClientAuth = .superAdmin

  struct Input: PairInput {
    var accountOwnerId: Parent.Id?
    var sinceHours: Int
    var offset: Int = 0
    var asOf: Date?
  }

  struct Session: PairOutput {
    var accountOwnerId: Parent.Id
    var accountOwnerEmail: String
    var sessionId: UUID
    var startedAt: Date
    var lastReceivedAt: Date
    var pageCount: Int
    var requestCount: Int
    var errorCount: Int
    var slowCount: Int
  }

  struct Output: PairOutput {
    var sessions: [Session]
    var nextOffset: Int?
    var asOf: Date
  }
}

extension GetAccountSessions: Resolver {
  static func resolve(with input: Input, in context: Context) async throws -> Output {
    let asOf = AccountSessionQueries.snapshot(input.asOf)
    let since = asOf.addingTimeInterval(-Double(max(1, min(input.sinceHours, 720))) * 3600)
    let offset = max(0, input.offset)
    let limit = input.accountOwnerId == nil ? 50 : 20
    let rows = try await context.db.execute(raw: """
      WITH entries AS (\(AccountSessionQueries.entries(owner: input.accountOwnerId, asOf: asOf)))
      SELECT account_owner_id, p.email AS account_owner_email, session_id,
        MIN(received_at) AS started_at, MAX(received_at) AS last_received_at,
        COUNT(*) FILTER (WHERE kind = 'visit') AS page_count,
        COUNT(*) FILTER (WHERE kind = 'request') AS request_count,
        COUNT(*) FILTER (WHERE result IS NOT NULL AND result <> 'ok') AS error_count,
        COUNT(*) FILTER (WHERE duration_ms >= 1000) AS slow_count
      FROM entries JOIN \(table: Parent.self) p ON p.id = entries.account_owner_id
      GROUP BY account_owner_id, p.email, session_id
      HAVING MAX(received_at) >= \(bind: since)
      ORDER BY last_received_at DESC, session_id DESC, account_owner_id DESC
      LIMIT \(bind: limit + 1) OFFSET \(bind: offset)
    """)
    let sessions = try rows.map { try $0.decode(
      model: Session.self,
      keyDecodingStrategy: .convertFromSnakeCase,
    ) }
    return .init(
      sessions: Array(sessions.prefix(limit)),
      nextOffset: sessions.count > limit ? offset + limit : nil,
      asOf: asOf,
    )
  }
}

struct GetAccountSessionTimeline: Pair {
  static let auth: ClientAuth = .superAdmin

  struct Input: PairInput {
    var accountOwnerId: Parent.Id
    var sessionId: UUID
    var offset: Int = 0
    var asOf: Date?
  }

  struct Row: PairOutput {
    var id: UUID
    var kind: String
    var occurredAt: Date
    var receivedAt: Date
    var sequence: Int?
    var sequenceOrdered: Bool
    var pageVisitId: UUID?
    var route: String?
    var operation: String?
    var durationMs: Int?
    var result: String?
    var errorId: String?
    var errorType: String?
    var errorMessage: String?
    var requestId: String?
    var requestKind: String?
    var requestGroupId: UUID?
    var attempt: Int?
    var userAgent: String?
  }

  struct Output: PairOutput {
    var rows: [Row]
    var nextOffset: Int?
    var asOf: Date
  }
}

extension GetAccountSessionTimeline: Resolver {
  static func resolve(with input: Input, in context: Context) async throws -> Output {
    let asOf = AccountSessionQueries.snapshot(input.asOf)
    let offset = max(0, input.offset)
    let rows = try await context.db.execute(raw: """
      WITH entries AS (\(AccountSessionQueries.entries(
        owner: input.accountOwnerId,
        asOf: asOf,
        session: input.sessionId,
      ))),
      ordered AS (SELECT *, BOOL_AND(sequence IS NOT NULL) OVER () AS sequence_ordered FROM entries)
      SELECT id, kind, occurred_at, received_at, sequence, sequence_ordered, page_visit_id,
        COALESCE(route, (
          SELECT p.route FROM \(table: AccountPageVisit.self) p
          WHERE p.account_owner_id = \(bind: input.accountOwnerId.rawValue)
            AND p.session_id = \(bind: input.sessionId) AND p.page_visit_id = ordered.page_visit_id
            AND p.created_at <= \(bind: asOf) AND p.created_at >= \(bind: asOf
      .addingTimeInterval(-30 * 86400))
          ORDER BY p.created_at, p.id LIMIT 1
        )) AS route,
        operation, duration_ms, result, error_id, error_type, error_message,
        request_id, request_kind, request_group_id, attempt, user_agent
      FROM ordered
      ORDER BY CASE WHEN sequence_ordered THEN sequence END ASC NULLS LAST,
        occurred_at ASC, kind ASC, id ASC
      LIMIT 101 OFFSET \(bind: offset)
    """)
    let events = try rows.map { try $0.decode(
      model: Row.self,
      keyDecodingStrategy: .convertFromSnakeCase,
    ) }
    return .init(
      rows: Array(events.prefix(100)),
      nextOffset: events.count > 100 ? offset + 100 : nil,
      asOf: asOf,
    )
  }
}

private enum AccountSessionQueries {
  static func snapshot(_ requested: Date?) -> Date {
    let now = Date()
    let snapshot = Date(timeIntervalSince1970: floor(now.timeIntervalSince1970))
    return min(requested ?? snapshot, snapshot)
  }

  static func entries(owner: Parent.Id?, asOf: Date, session: UUID? = nil) -> SQLQueryString {
    let since = asOf.addingTimeInterval(-30 * 86400)
    return """
      SELECT id, account_owner_id, session_id, 'visit'::text AS kind, client_timestamp AS occurred_at,
        created_at AS received_at, sequence, page_visit_id, route,
        NULL::text AS operation, NULL::integer AS duration_ms, NULL::text AS result,
        NULL::text AS error_id, NULL::text AS error_type, NULL::text AS error_message,
        NULL::text AS request_id, NULL::text AS request_kind, NULL::uuid AS request_group_id,
        NULL::integer AS attempt, NULL::text AS user_agent
      FROM \(table: AccountPageVisit.self)
      WHERE (\(bind: owner?.rawValue)::uuid IS NULL OR account_owner_id = \(bind: owner?.rawValue))
        AND created_at >= \(bind: since) AND created_at <= \(bind: asOf)
        AND (\(bind: session)::uuid IS NULL OR session_id = \(bind: session))
      UNION ALL
      SELECT id, parent_id AS account_owner_id, account_session_id AS session_id, 'request'::text AS kind,
        COALESCE(account_client_timestamp, request_started_at, created_at) AS occurred_at,
        created_at AS received_at, account_client_sequence AS sequence,
        account_page_visit_id AS page_visit_id, NULL::text AS route,
        operation, duration_ms, result, error_id, error_type, error_message, request_id,
        account_request_kind AS request_kind, account_request_group_id AS request_group_id,
        account_request_attempt AS attempt, user_agent
      FROM \(table: RouteTelemetry.self)
      WHERE (\(bind: owner?.rawValue)::uuid IS NULL OR parent_id = \(bind: owner?.rawValue))
        AND domain = 'account' AND account_session_id IS NOT NULL
        AND created_at >= \(bind: since) AND created_at <= \(bind: asOf)
        AND (\(bind: session)::uuid IS NULL OR account_session_id = \(bind: session))
    """
  }
}
