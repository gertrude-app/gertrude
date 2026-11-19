import DuetSQL
import Vapor

enum AccountPageVisitsRoute {
  struct Input: Codable {
    var eventId: UUID
    var sessionId: UUID
    var pageVisitId: UUID
    var route: String
    var clientTimestamp: Double
    var sequence: Int
  }

  @Sendable static func handler(_ req: Request) async throws -> Response {
    guard let header = req.headers.first(name: .xAccountToken), header.utf8.count == 36,
          let uuid = UUID(uuidString: header) else { throw Abort(.unauthorized) }
    guard (req.body.data?.readableBytes ?? 0) <= 2048 else {
      throw Abort(.payloadTooLarge)
    }
    let db = req.context.db
    guard let token = try await Parent.DashToken.query()
      .where(.value == Parent.DashToken.Value(uuid))
      .all(in: db).first else { throw Abort(.unauthorized) }
    guard let input = try? req.content.decode(Input.self),
          input.route.hasPrefix("/"),
          input.route.count <= 160,
          !input.route.contains("?"),
          !input.route.contains("#"),
          (1 ... 2_147_483_647).contains(input.sequence),
          input.clientTimestamp.isFinite,
          (946_684_800_000 ... 4_102_444_800_000).contains(input.clientTimestamp) else {
      throw Abort(.badRequest)
    }
    try await db.create(AccountPageVisit(
      accountOwnerId: token.parentId,
      eventId: input.eventId,
      sessionId: input.sessionId,
      pageVisitId: input.pageVisitId,
      route: input.route,
      clientTimestamp: Date(timeIntervalSince1970: input.clientTimestamp / 1000),
      sequence: input.sequence,
    ), ignoringConflictOn: [.accountOwnerId, .eventId])
    return Response(status: .noContent)
  }
}
