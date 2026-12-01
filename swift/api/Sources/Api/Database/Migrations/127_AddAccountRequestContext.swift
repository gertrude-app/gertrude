import FluentSQL

struct AddAccountRequestContext: GertieMigration {
  func up(sql: SQLDatabase) async throws {
    try await sql.execute("""
      ALTER TABLE system.route_telemetry
        ADD COLUMN account_request_kind text
          CHECK (account_request_kind IN ('query', 'background', 'mutation', 'navigation', 'preload', 'unscoped')),
        ADD COLUMN account_request_group_id uuid,
        ADD COLUMN account_request_attempt integer CHECK (account_request_attempt > 0),
        ADD COLUMN account_client_timestamp timestamptz,
        ADD COLUMN account_client_sequence integer CHECK (account_client_sequence > 0);
    """)
  }

  func down(sql: SQLDatabase) async throws {
    try await sql.execute("""
      ALTER TABLE system.route_telemetry
        DROP COLUMN account_request_kind,
        DROP COLUMN account_request_group_id,
        DROP COLUMN account_request_attempt,
        DROP COLUMN account_client_timestamp,
        DROP COLUMN account_client_sequence;
    """)
  }
}
