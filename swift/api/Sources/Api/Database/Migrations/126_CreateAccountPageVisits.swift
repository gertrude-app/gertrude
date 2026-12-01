import FluentSQL

struct CreateAccountPageVisits: GertieMigration {
  func up(sql: SQLDatabase) async throws {
    try await sql.execute("""
      CREATE TABLE system.account_page_visits (
        id uuid PRIMARY KEY,
        account_owner_id uuid NOT NULL REFERENCES parent.parents(id) ON DELETE CASCADE,
        event_id uuid NOT NULL,
        session_id uuid NOT NULL,
        page_visit_id uuid NOT NULL,
        route text NOT NULL CHECK (length(route) <= 160),
        client_timestamp timestamptz NOT NULL,
        sequence integer NOT NULL CHECK (sequence > 0),
        created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (account_owner_id, event_id)
      );
    """)
    try await sql.execute("""
      CREATE INDEX idx_account_page_visits_session
        ON system.account_page_visits (account_owner_id, session_id, sequence);
    """)
    try await sql.execute("""
      CREATE INDEX idx_account_page_visits_created
        ON system.account_page_visits (created_at);
    """)
  }

  func down(sql: SQLDatabase) async throws {
    try await sql.execute("DROP TABLE IF EXISTS system.account_page_visits;")
  }
}
