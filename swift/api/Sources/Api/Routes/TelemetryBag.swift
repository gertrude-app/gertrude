import Foundation
import Vapor

final class TelemetryBag: @unchecked Sendable {
  private let lock = NSLock()
  private var _parentId: Parent.Id?

  var parentId: Parent.Id? {
    get { self.lock.withLock { self._parentId } }
    set { self.lock.withLock { self._parentId = newValue } }
  }
}

struct AccountFlowContext: Sendable {
  let sessionId: UUID
  let pageVisitId: UUID?
  let requestKind: RouteTelemetry.RequestKind?
  let groupId: UUID?
  let attempt: Int?
  let clientTimestamp: Date?
  let sequence: Int?

  init?(request: Request) {
    guard request.parameters.get("domain") == "account" else { return nil }
    self.init(
      sessionId: request.headers.first(name: "X-AccountSessionId"),
      pageVisitId: request.headers.first(name: "X-AccountPageVisitId"),
      requestKind: request.headers.first(name: "X-AccountRequestKind"),
      groupId: request.headers.first(name: "X-AccountRequestGroupId"),
      attempt: request.headers.first(name: "X-AccountRequestAttempt"),
      clientTimestamp: request.headers.first(name: "X-AccountClientTimestamp"),
      sequence: request.headers.first(name: "X-AccountClientSequence"),
    )
  }

  init?(
    sessionId: String?,
    pageVisitId: String?,
    requestKind: String? = nil,
    groupId: String? = nil,
    attempt: String? = nil,
    clientTimestamp: String? = nil,
    sequence: String? = nil,
  ) {
    guard let uuid = Self.uuidHeader(sessionId) else { return nil }
    self.sessionId = uuid
    self.pageVisitId = Self.uuidHeader(pageVisitId)
    self.requestKind = requestKind
      .flatMap { $0.utf8.count <= 16 ? RouteTelemetry.RequestKind(rawValue: $0) : nil }
    self.groupId = Self.uuidHeader(groupId)
    self.attempt = Self.intHeader(attempt, in: 1 ... 2_147_483_647)
    self.sequence = Self.intHeader(sequence, in: 1 ... 2_147_483_647)
    self.clientTimestamp = Self.intHeader(
      clientTimestamp,
      in: 946_684_800_000 ... 4_102_444_800_000,
    )
    .map { Date(timeIntervalSince1970: Double($0) / 1000) }
  }

  private static func uuidHeader(_ value: String?) -> UUID? {
    guard let value, value.utf8.count == 36 else { return nil }
    return UUID(uuidString: value)
  }

  private static func intHeader(_ value: String?, in range: ClosedRange<Int>) -> Int? {
    guard let value, value.utf8.count <= 16, let int = Int(value),
          range.contains(int) else { return nil }
    return int
  }
}
