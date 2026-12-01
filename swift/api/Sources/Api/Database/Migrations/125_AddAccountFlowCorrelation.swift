import FluentSQL

struct AddAccountFlowCorrelation: GertieMigration {
  func up(sql: SQLDatabase) async throws {
    try await sql.execute("""
      ALTER TABLE system.route_telemetry
        ADD COLUMN account_session_id uuid,
        ADD COLUMN account_page_visit_id uuid,
        ADD COLUMN request_started_at timestamptz;
    """)
    try await sql.execute("""
      CREATE INDEX idx_route_telemetry_parent_session
        ON system.route_telemetry (parent_id, account_session_id, request_started_at)
        WHERE account_session_id IS NOT NULL;
    """)
  }

  func down(sql: SQLDatabase) async throws {
    try await sql.execute("""
      DROP INDEX IF EXISTS system.idx_route_telemetry_parent_session;
    """)
    try await sql.execute("""
      ALTER TABLE system.route_telemetry
        DROP COLUMN account_session_id,
        DROP COLUMN account_page_visit_id,
        DROP COLUMN request_started_at;
    """)
  }
}
