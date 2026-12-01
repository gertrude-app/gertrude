import DuetSQL
import PairQL
import XCTest

#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

@testable import Api

final class AccountSessionTimelineTests: ApiTestCase, @unchecked Sendable {
  func testGlobalSessionsIncludesOwnersAndPaginatesFiftyWithoutMergingAccounts() async throws {
    let owner = try await self.parent()
    let otherOwner = try await self.parent()
    let sharedSession = UUID()
    let asOf = Date(timeIntervalSince1970: 1_000_000)
    try await self.db.create((0 ..< 50).map { index in
      RouteTelemetry(
        kind: "pairql",
        requestId: "global-\(index)",
        domain: "account",
        operation: "GetPeople",
        durationMs: 10,
        result: .ok,
        parentId: owner.model.id,
        accountSessionId: index == 0 ? sharedSession : UUID(),
      )
    })
    try await self.db.create(AccountPageVisit(
      accountOwnerId: otherOwner.model.id, eventId: UUID(), sessionId: sharedSession,
      pageVisitId: UUID(), route: "/people", clientTimestamp: asOf.addingTimeInterval(-10),
      sequence: 1,
    ))
    try await self.backdate(owner.model.id, to: asOf.addingTimeInterval(-20))
    try await self.backdate(otherOwner.model.id, to: asOf.addingTimeInterval(-10))
    let first = try await GetAccountSessions.resolve(
      with: .init(sinceHours: 24, asOf: asOf),
      in: .mock,
    )
    XCTAssertEqual(first.sessions.count, 50)
    XCTAssertEqual(first.nextOffset, 50)
    XCTAssertEqual(first.sessions.first?.accountOwnerId, otherOwner.model.id)
    XCTAssertEqual(first.sessions.first?.accountOwnerEmail, otherOwner.model.email.rawValue)
    let second = try await GetAccountSessions.resolve(
      with: .init(sinceHours: 24, offset: 50, asOf: first.asOf),
      in: .mock,
    )
    XCTAssertEqual(second.sessions.count, 1)
    XCTAssertNil(second.nextOffset)
    let shared = (first.sessions + second.sessions).filter { $0.sessionId == sharedSession }
    XCTAssertEqual(shared.count, 2)
    XCTAssertEqual(shared.map(\.pageCount), [1, 0])
    XCTAssertEqual(shared.map(\.requestCount), [0, 1])
    let scoped = try await GetAccountSessions.resolve(
      with: .init(accountOwnerId: otherOwner.model.id, sinceHours: 24, asOf: asOf),
      in: .mock,
    )
    XCTAssertEqual(scoped.sessions.count, 1)
    XCTAssertEqual(scoped.sessions.first?.accountOwnerId, otherOwner.model.id)
  }

  func testSnapshotSurvivesJsonAndPaginationRequestsParse() async throws {
    let owner = try await self.parent()
    let output = try await GetAccountSessions.resolve(
      with: .init(accountOwnerId: owner.model.id, sinceHours: 24), in: .mock,
    )
    let decoder = JSONDecoder()
    decoder.dateDecodingStrategy = .iso8601
    let decoded = try decoder.decode(GetAccountSessions.Output.self, from: output.jsonData())
    XCTAssertEqual(decoded.asOf, output.asOf)
    let encoder = JSONEncoder()
    encoder.dateEncodingStrategy = .iso8601
    let sessions = GetAccountSessions.Input(
      accountOwnerId: owner.model.id,
      sinceHours: 24,
      offset: 20,
      asOf: decoded.asOf,
    )
    let timeline = GetAccountSessionTimeline.Input(
      accountOwnerId: owner.model.id,
      sessionId: UUID(),
      offset: 100,
      asOf: decoded.asOf,
    )
    for (name, body, route) in try [
      (
        "GetAccountSessions",
        encoder.encode(sessions),
        AuthedAdminRoute.getAccountSessions(sessions),
      ),
      (
        "GetAccountSessionTimeline",
        encoder.encode(timeline),
        AuthedAdminRoute.getAccountSessionTimeline(timeline),
      ),
    ] {
      let token = UUID()
      var request = URLRequest(url: URL(string: "admin/\(name)")!)
      request.httpMethod = "POST"
      request.httpBody = body
      request.addValue(token.uuidString, forHTTPHeaderField: "X-SuperAdminToken")
      XCTAssertEqual(try PairQLRoute.router.match(request: request), .admin(.authed(token, route)))
    }
  }

  func testCombinesVisitsAndRequestsWithoutImplyingUnrecordedVisits() async throws {
    let owner = try await self.parent()
    let otherOwner = try await self.parent()
    let session = UUID()
    let page = UUID()
    let group = UUID()
    let now = Date()
    try await self.db.create(AccountPageVisit(
      accountOwnerId: owner.model.id, eventId: UUID(), sessionId: session, pageVisitId: page,
      route: "/people/$personId", clientTimestamp: now.addingTimeInterval(-60), sequence: 2,
    ))
    try await self.db.create(RouteTelemetry(
      kind: "pairql", requestId: "failed", domain: "account", operation: "SavePerson",
      durationMs: 1500, result: .pqlError, errorMessage: "Could not save",
      parentId: owner.model.id, accountSessionId: session, accountPageVisitId: page,
      requestStartedAt: now, accountRequestKind: .mutation, accountRequestGroupId: group,
      accountRequestAttempt: 1, accountClientTimestamp: now.addingTimeInterval(60),
      accountClientSequence: 1,
    ))
    try await self.db.create(RouteTelemetry(
      kind: "pairql", requestId: "retry", domain: "account", operation: "SavePerson",
      durationMs: 20, result: .ok, parentId: owner.model.id, accountSessionId: session,
      accountPageVisitId: UUID(), accountRequestKind: .mutation, accountRequestGroupId: group,
      accountRequestAttempt: 2, accountClientTimestamp: now, accountClientSequence: 3,
    ))
    try await self.db.create(AccountPageVisit(
      accountOwnerId: otherOwner.model.id, eventId: UUID(), sessionId: session, pageVisitId: page,
      route: "/private", clientTimestamp: now, sequence: 1,
    ))
    try await self.backdate(owner.model.id)
    let list = try await GetAccountSessions.resolve(
      with: .init(accountOwnerId: owner.model.id, sinceHours: 24),
      in: .mock,
    )
    XCTAssertEqual(list.sessions.count, 1)
    XCTAssertEqual(list.sessions.first?.pageCount, 1)
    XCTAssertEqual(list.sessions.first?.requestCount, 2)
    XCTAssertEqual(list.sessions.first?.errorCount, 1)
    XCTAssertEqual(list.sessions.first?.slowCount, 1)
    let output = try await GetAccountSessionTimeline.resolve(
      with: .init(accountOwnerId: owner.model.id, sessionId: session, asOf: list.asOf),
      in: .mock,
    )
    XCTAssertEqual(output.rows.map(\.sequence), [1, 2, 3])
    XCTAssertTrue(output.rows.allSatisfy(\.sequenceOrdered))
    XCTAssertEqual(output.rows.map(\.kind), ["request", "visit", "request"])
    XCTAssertEqual(output.rows[0].route, "/people/$personId")
    XCTAssertEqual(output.rows[0].errorMessage, "Could not save")
    XCTAssertEqual(output.rows[2].requestGroupId, group)
    XCTAssertEqual(output.rows[2].attempt, 2)
    XCTAssertEqual(output.rows[2].result, "ok")
    XCTAssertNil(output.rows[2].route)
  }

  func testTimelinePaginatesPastTwoHundredRowsWithStableOrdering() async throws {
    let owner = try await self.parent()
    let session = UUID()
    let now = Date()
    try await self.db.create((1 ... 205).map { sequence in
      AccountPageVisit(
        accountOwnerId: owner.model.id,
        eventId: UUID(),
        sessionId: session,
        pageVisitId: UUID(),
        route: "/people",
        clientTimestamp: now,
        sequence: sequence,
      )
    })
    try await self.backdate(owner.model.id)
    let first = try await GetAccountSessionTimeline.resolve(
      with: .init(accountOwnerId: owner.model.id, sessionId: session),
      in: .mock,
    )
    XCTAssertEqual(first.rows.count, 100)
    XCTAssertEqual(first.nextOffset, 100)
    let second = try await GetAccountSessionTimeline.resolve(
      with: .init(
        accountOwnerId: owner.model.id,
        sessionId: session,
        offset: 100,
        asOf: first.asOf,
      ),
      in: .mock,
    )
    let third = try await GetAccountSessionTimeline.resolve(
      with: .init(
        accountOwnerId: owner.model.id,
        sessionId: session,
        offset: 200,
        asOf: first.asOf,
      ),
      in: .mock,
    )
    XCTAssertEqual(second.nextOffset, 200)
    XCTAssertNil(third.nextOffset)
    let rows = first.rows + second.rows + third.rows
    XCTAssertEqual(rows.map(\.sequence), (1 ... 205).map(Optional.some))
    XCTAssertEqual(Set(rows.map(\.id)).count, 205)
  }

  func testSessionPaginationKeepsSnapshotAndIncludesRequestOnlySessions() async throws {
    let owner = try await self.parent()
    try await self.db.create((0 ..< 21).map { index in
      RouteTelemetry(
        kind: "pairql",
        requestId: "request-\(index)",
        domain: "account",
        operation: "GetPeople",
        durationMs: 1,
        result: .ok,
        parentId: owner.model.id,
        accountSessionId: UUID(),
      )
    })
    try await self.backdate(owner.model.id)
    let first = try await GetAccountSessions.resolve(
      with: .init(accountOwnerId: owner.model.id, sinceHours: 24),
      in: .mock,
    )
    XCTAssertEqual(first.sessions.count, 20)
    XCTAssertEqual(first.nextOffset, 20)
    var newRequest = try await self.db.create(RouteTelemetry(
      kind: "pairql",
      requestId: "new",
      domain: "account",
      operation: "GetPeople",
      durationMs: 1,
      result: .ok,
      parentId: owner.model.id,
      accountSessionId: UUID(),
    ))
    try await newRequest.modifyCreatedAt(.exact(first.asOf.addingTimeInterval(1)))
    let second = try await GetAccountSessions.resolve(
      with: .init(accountOwnerId: owner.model.id, sinceHours: 24, offset: 20, asOf: first.asOf),
      in: .mock,
    )
    XCTAssertEqual(second.sessions.count, 1)
    XCTAssertNil(second.nextOffset)
    XCTAssertEqual(Set((first.sessions + second.sessions).map(\.sessionId)).count, 21)
    XCTAssertTrue(first.sessions.allSatisfy { $0.pageCount == 0 && $0.requestCount == 1 })
  }

  func testRangeSelectsSessionsWithoutTruncatingTheirRetainedHistory() async throws {
    let owner = try await self.parent()
    let session = UUID()
    let now = Date()
    var visit = try await self.db.create(AccountPageVisit(
      accountOwnerId: owner.model.id,
      eventId: UUID(),
      sessionId: session,
      pageVisitId: UUID(),
      route: "/people",
      clientTimestamp: now.addingTimeInterval(-2 * 86400),
      sequence: 1,
    ))
    try await visit.modifyCreatedAt(.exact(now.addingTimeInterval(-2 * 86400)))
    var request = try await self.db.create(RouteTelemetry(
      kind: "pairql",
      requestId: "legacy",
      domain: "account",
      operation: "GetPeople",
      durationMs: 1,
      result: .ok,
      parentId: owner.model.id,
      accountSessionId: session,
      requestStartedAt: now.addingTimeInterval(-3600),
    ))
    try await request.modifyCreatedAt(.exact(now.addingTimeInterval(-3600)))
    var expired = try await self.db.create(AccountPageVisit(
      accountOwnerId: owner.model.id,
      eventId: UUID(),
      sessionId: session,
      pageVisitId: UUID(),
      route: "/expired",
      clientTimestamp: now,
      sequence: 3,
    ))
    try await expired.modifyCreatedAt(.exact(now.addingTimeInterval(-31 * 86400)))
    let list = try await GetAccountSessions.resolve(
      with: .init(accountOwnerId: owner.model.id, sinceHours: 24),
      in: .mock,
    )
    XCTAssertEqual(list.sessions.first?.pageCount, 1)
    let timeline = try await GetAccountSessionTimeline.resolve(
      with: .init(accountOwnerId: owner.model.id, sessionId: session),
      in: .mock,
    )
    XCTAssertEqual(timeline.rows.count, 2)
    XCTAssertFalse(timeline.rows[0].sequenceOrdered)
    XCTAssertEqual(timeline.rows.map(\.kind), ["visit", "request"])
  }

  func testAdminAuthenticationIsRequired() async throws {
    let owner = try await self.parent()
    for route in [
      AuthedAdminRoute.getAccountSessions(.init(accountOwnerId: owner.model.id, sinceHours: 24)),
      .getAccountSessionTimeline(.init(accountOwnerId: owner.model.id, sessionId: UUID())),
    ] {
      do {
        _ = try await AdminRoute.respond(to: .authed(UUID(), route), in: .mock)
        XCTFail("Expected admin authentication")
      } catch let error as PqlError {
        XCTAssertEqual(error.type, .loggedOut)
      }
    }
  }

  private func backdate(
    _ owner: Parent.Id,
    to date: Date = Date().addingTimeInterval(-60),
  ) async throws {
    try await self.db
      .execute(
        raw: "UPDATE system.account_page_visits SET created_at = \(bind: date) WHERE account_owner_id = \(bind: owner.rawValue)",
      )
    try await self.db
      .execute(
        raw: "UPDATE system.route_telemetry SET created_at = \(bind: date) WHERE parent_id = \(bind: owner.rawValue)",
      )
  }
}
