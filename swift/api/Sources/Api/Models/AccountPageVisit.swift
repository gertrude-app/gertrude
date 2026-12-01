import DuetSQL
import Foundation

@DuetModel(schema: "system", table: "account_page_visits")
struct AccountPageVisit: Codable, Sendable {
  var id: Id = .init()
  var accountOwnerId: Parent.Id
  var eventId: UUID
  var sessionId: UUID
  var pageVisitId: UUID
  var route: String
  var clientTimestamp: Date
  var sequence: Int
  var createdAt = Date()
}
