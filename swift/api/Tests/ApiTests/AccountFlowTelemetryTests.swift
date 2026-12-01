import DuetSQL
import Foundation
import XCTest
import XCTVapor

@testable import Api

final class AccountFlowTelemetryTests: ApiTestCase, @unchecked Sendable {
  func testValidatesCorrelationHeaders() {
    let session = "b0a2355e-78e6-4e16-9b75-dd6d5b0cf066"
    let page = "45faa4cf-c28d-4afd-b47c-247c7875b837"
    let context = AccountFlowContext(
      sessionId: session, pageVisitId: page, requestKind: "query", groupId: page,
      attempt: "2", clientTimestamp: "1700000000000", sequence: "7",
    )
    XCTAssertEqual(context?.requestKind, .query)
    XCTAssertEqual(context?.groupId, UUID(uuidString: page))
    XCTAssertEqual(context?.attempt, 2)
    XCTAssertEqual(context?.sequence, 7)
    XCTAssertEqual(context?.clientTimestamp, Date(timeIntervalSince1970: 1_700_000_000))
    for invalid in ["0", "-1", "2147483648", String(repeating: "9", count: 1000), "not-a-value"] {
      let context = AccountFlowContext(
        sessionId: session, pageVisitId: nil, requestKind: invalid, groupId: invalid,
        attempt: invalid, clientTimestamp: invalid, sequence: invalid,
      )
      XCTAssertNil(context?.requestKind)
      XCTAssertNil(context?.groupId)
      XCTAssertNil(context?.attempt)
      XCTAssertNil(context?.sequence)
      XCTAssertNil(context?.clientTimestamp)
    }
    XCTAssertEqual(context?.sessionId, UUID(uuidString: session))
    XCTAssertEqual(context?.pageVisitId, UUID(uuidString: page))
    XCTAssertNil(AccountFlowContext(sessionId: nil, pageVisitId: page))
    XCTAssertNil(AccountFlowContext(sessionId: "invalid", pageVisitId: page))
    XCTAssertNil(AccountFlowContext(
      sessionId: String(repeating: "a", count: 10000),
      pageVisitId: page,
    ))
    XCTAssertNil(AccountFlowContext(sessionId: session, pageVisitId: "invalid")?.pageVisitId)
    XCTAssertNil(AccountFlowContext(sessionId: session, pageVisitId: nil)?.pageVisitId)
  }

  func testRequestCorrelationRequiresAuthenticatedAccountRoute() async throws {
    let originalLogger = self.app.logger
    self.app.logger = .init(label: "account-flow-tests") // request IDs live in logger metadata
    defer { self.app.logger = originalLogger }
    let parent = try await self.parent()
    let session = UUID()
    let page = UUID()
    for (domain, operation, tokenHeader, token, correlated) in [
      ("account", "GetPeople", "X-AccountToken", parent.token.value.rawValue, true),
      ("account", "GetPeople", "X-AccountToken", UUID(), false),
      ("dashboard", "GetIdentifiedApps", "X-AdminToken", parent.token.value.rawValue, false),
    ] {
      let requestId = UUID().uuidString.lowercased()
      try await self.app.test(
        .POST,
        "pairql/\(domain)/\(operation)",
        beforeRequest: { (req: inout XCTHTTPRequest) async throws in
          req.headers.add(name: "X-Request-Id", value: requestId)
          req.headers.add(name: tokenHeader, value: token.uuidString)
          req.headers.add(name: "X-AccountSessionId", value: session.uuidString)
          req.headers.add(name: "X-AccountPageVisitId", value: page.uuidString)
          req.headers.add(name: "X-AccountRequestKind", value: "navigation")
          req.headers.add(name: "X-AccountRequestGroupId", value: page.uuidString)
          req.headers.add(name: "X-AccountRequestAttempt", value: "2")
          req.headers.add(name: "X-AccountClientTimestamp", value: "1700000000000")
          req.headers.add(name: "X-AccountClientSequence", value: "7")
        },
        afterResponse: { (_: XCTHTTPResponse) async throws in },
      )
      var rows: [RouteTelemetry] = []
      for _ in 0 ..< 100 {
        rows = try await RouteTelemetry.query().where(.requestId == requestId).all(in: self.db)
        if !rows.isEmpty { break }
        try await Task.sleep(for: .milliseconds(10))
      }
      let row = try XCTUnwrap(rows.first)
      XCTAssertEqual(row.accountSessionId, correlated ? session : nil)
      XCTAssertEqual(row.accountPageVisitId, correlated ? page : nil)
      XCTAssertEqual(row.accountRequestKind, correlated ? .navigation : nil)
      XCTAssertEqual(row.accountRequestGroupId, correlated ? page : nil)
      XCTAssertEqual(row.accountRequestAttempt, correlated ? 2 : nil)
      XCTAssertEqual(row.accountClientSequence, correlated ? 7 : nil)
      XCTAssertEqual(
        row.accountClientTimestamp,
        correlated ? Date(timeIntervalSince1970: 1_700_000_000) : nil,
      )
      XCTAssertNotNil(row.requestStartedAt)
      if correlated {
        XCTAssertEqual(row.parentId, parent.model.id)
        XCTAssertEqual(row.result, .ok)
      }
    }
  }

  func testPersistsCorrelationAndSupportsLegacyRows() async throws {
    let parent = try await self.parent()
    let session = UUID()
    let page = UUID()
    let start = Date(timeIntervalSince1970: 1_700_000_000)
    let row = try await self.db.create(RouteTelemetry(
      kind: "pairql",
      requestId: "correlated",
      domain: "account",
      operation: "GetAccount",
      durationMs: 10,
      result: .ok,
      parentId: parent.model.id,
      accountSessionId: session,
      accountPageVisitId: page,
      requestStartedAt: start,
    ))
    let saved = try await self.db.find(row.id)
    XCTAssertEqual(saved.accountSessionId, session)
    XCTAssertEqual(saved.accountPageVisitId, page)
    XCTAssertEqual(saved.requestStartedAt, start)
    let legacy = try await self.db.create(RouteTelemetry(
      kind: "pairql",
      requestId: "legacy",
      domain: "dashboard",
      operation: "GetAccount",
      durationMs: 10,
      result: .ok,
    ))
    let savedLegacy = try await self.db.find(legacy.id)
    XCTAssertNil(savedLegacy.accountSessionId)
    XCTAssertNil(savedLegacy.accountPageVisitId)
  }
}
