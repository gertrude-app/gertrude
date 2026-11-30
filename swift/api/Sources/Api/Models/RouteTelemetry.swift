import DuetSQL
import Foundation

@DuetModel(schema: "system", table: "route_telemetry")
struct RouteTelemetry: Codable, Sendable {
  enum Result: String, Codable, Sendable {
    case ok
    case pqlError = "pql_error"
    case convertibleError = "convertible_error"
    case unexpectedError = "unexpected_error"
    case notFound = "not_found"
  }

  enum RequestKind: String, Codable, Sendable {
    case query, background, mutation, navigation, preload, unscoped
  }

  var id: Id
  var kind: String
  var requestId: String
  var domain: String
  var operation: String
  var durationMs: Int
  var result: Result
  var errorId: String?
  var errorType: String?
  var errorMessage: String?
  var parentId: Parent.Id?
  var ipAddress: String?
  var userAgent: String?
  var numRequestBytes: Int?
  var numResponseBytes: Int?
  var accountSessionId: UUID?
  var accountPageVisitId: UUID?
  var requestStartedAt: Date?
  var accountRequestKind: RequestKind?
  var accountRequestGroupId: UUID?
  var accountRequestAttempt: Int?
  var accountClientTimestamp: Date?
  var accountClientSequence: Int?
  var createdAt = Date()

  init(
    id: Id = .init(),
    kind: String,
    requestId: String,
    domain: String,
    operation: String,
    durationMs: Int,
    result: Result,
    errorId: String? = nil,
    errorType: String? = nil,
    errorMessage: String? = nil,
    parentId: Parent.Id? = nil,
    ipAddress: String? = nil,
    userAgent: String? = nil,
    numRequestBytes: Int? = nil,
    numResponseBytes: Int? = nil,
    accountSessionId: UUID? = nil,
    accountPageVisitId: UUID? = nil,
    requestStartedAt: Date? = nil,
    accountRequestKind: RequestKind? = nil,
    accountRequestGroupId: UUID? = nil,
    accountRequestAttempt: Int? = nil,
    accountClientTimestamp: Date? = nil,
    accountClientSequence: Int? = nil,
  ) {
    self.id = id
    self.kind = kind
    self.requestId = requestId
    self.domain = domain
    self.operation = operation
    self.durationMs = durationMs
    self.result = result
    self.errorId = errorId
    self.errorType = errorType
    self.errorMessage = errorMessage
    self.parentId = parentId
    self.ipAddress = ipAddress
    self.userAgent = userAgent
    self.numRequestBytes = numRequestBytes
    self.numResponseBytes = numResponseBytes
    self.accountSessionId = accountSessionId
    self.accountPageVisitId = accountPageVisitId
    self.requestStartedAt = requestStartedAt
    self.accountRequestKind = accountRequestKind
    self.accountRequestGroupId = accountRequestGroupId
    self.accountRequestAttempt = accountRequestAttempt
    self.accountClientTimestamp = accountClientTimestamp
    self.accountClientSequence = accountClientSequence
  }
}
