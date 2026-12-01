import DuetSQL
import XCTest
import XCTVapor

@testable import Api

final class AccountPageVisitsTests: ApiTestCase, @unchecked Sendable {
  func testStoresAuthenticatedVisitAndDeduplicatesRetries() async throws {
    let owner = try await self.parent()
    let input = self.visit()
    try await self.submit(input, token: owner.token.value.rawValue)
    var retry = input
    retry.route = "/devices"
    retry.sequence = 2
    try await self.submit(retry, token: owner.token.value.rawValue)
    let rows = try await AccountPageVisit.query().where(.eventId == input.eventId).all(in: self.db)
    XCTAssertEqual(rows.count, 1)
    let row = try XCTUnwrap(rows.first)
    XCTAssertEqual(row.accountOwnerId, owner.model.id)
    XCTAssertEqual(row.sessionId, input.sessionId)
    XCTAssertEqual(row.pageVisitId, input.pageVisitId)
    XCTAssertEqual(row.route, input.route)
    XCTAssertEqual(row.sequence, 1)
    XCTAssertEqual(row.clientTimestamp.timeIntervalSince1970, input.clientTimestamp / 1000)
    XCTAssertGreaterThan(row.createdAt, row.clientTimestamp)
    let requests = try await RouteTelemetry.query().where(.accountSessionId == input.sessionId)
      .all(in: self.db)
    XCTAssertTrue(requests.isEmpty)
    XCTAssertTrue(self.sent.slacks.isEmpty)
  }

  func testDeduplicationDoesNotCrossAccountOwners() async throws {
    let first = try await self.parent()
    let second = try await self.parent()
    let input = self.visit()
    try await self.submit(input, token: first.token.value.rawValue)
    try await self.submit(input, token: second.token.value.rawValue)
    let rows = try await AccountPageVisit.query().where(.eventId == input.eventId).all(in: self.db)
    XCTAssertEqual(Set(rows.map(\.accountOwnerId)), [first.model.id, second.model.id])
  }

  func testRejectsMissingInvalidAndExpiredTokens() async throws {
    let owner = try await self.parent()
    let expired = try await self.db.create(Parent.DashToken(
      parentId: owner.model.id,
      deletedAt: Date().addingTimeInterval(-60),
    ))
    let input = self.visit()
    for token in [nil, UUID(), expired.value.rawValue] {
      try await self.submit(input, token: token, status: .unauthorized)
    }
    let rows = try await AccountPageVisit.query().where(.eventId == input.eventId).all(in: self.db)
    XCTAssertTrue(rows.isEmpty)
  }

  func testRejectsMalformedAndOversizedRoutes() async throws {
    let owner = try await self.parent()
    for route in [
      "",
      "people",
      "/people?token=secret",
      "/people#secret",
      String(repeating: "a", count: 200),
    ] {
      var input = self.visit()
      input.route = route
      try await self.submit(input, token: owner.token.value.rawValue, status: .badRequest)
      let rows = try await AccountPageVisit.query().where(.eventId == input.eventId)
        .all(in: self.db)
      XCTAssertTrue(rows.isEmpty)
    }
  }

  func testRejectsInvalidSequenceAndTimestamp() async throws {
    let owner = try await self.parent()
    var input = self.visit()
    input.sequence = 0
    try await self.submit(input, token: owner.token.value.rawValue, status: .badRequest)
    input.sequence = 1
    input.clientTimestamp = -1
    try await self.submit(input, token: owner.token.value.rawValue, status: .badRequest)
  }

  func testBodySizeIsBounded() async throws {
    let owner = try await self.parent()
    var input = self.visit()
    input.route = String(repeating: "a", count: 3000)
    try await self.submit(input, token: owner.token.value.rawValue, status: .payloadTooLarge)
  }

  func testCleanupUsesReceiptTimeInsteadOfClientTime() async throws {
    let owner = try await self.parent()
    let input = self.visit()
    try await self.submit(input, token: owner.token.value.rawValue)
    var old = try await AccountPageVisit.query().where(.eventId == input.eventId).first(in: self.db)
    try await old.modifyCreatedAt(.exact(Date().addingTimeInterval(-31 * 86400)))
    let recent = self.visit()
    try await self.submit(recent, token: owner.token.value.rawValue)
    _ = try await CleanupJob().cleanupDb()
    let rows = try await AccountPageVisit.query().where(.accountOwnerId == owner.model.id)
      .all(in: self.db)
    XCTAssertEqual(rows.map(\.eventId), [recent.eventId])
  }

  private func visit() -> AccountPageVisitsRoute.Input {
    .init(
      eventId: UUID(), sessionId: UUID(), pageVisitId: UUID(),
      route: "/new-section/$itemId", clientTimestamp: 1_700_000_000_000, sequence: 1,
    )
  }

  private func submit(
    _ input: AccountPageVisitsRoute.Input,
    token: UUID?,
    status: HTTPResponseStatus = .noContent,
  ) async throws {
    try await self.app.test(
      .POST,
      "account-page-visits",
      beforeRequest: { (req: inout XCTHTTPRequest) async throws in
        req.headers.contentType = .json
        if let token { req.headers.add(name: "X-AccountToken", value: token.uuidString) }
        req.body = try ByteBuffer(data: JSONEncoder().encode(input))
      },
      afterResponse: { (res: XCTHTTPResponse) async throws in
        XCTAssertEqual(res.status, status)
      },
    )
  }
}
