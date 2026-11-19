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

  init?(request: Request) {
    guard request.parameters.get("domain") == "account" else { return nil }
    self.init(
      sessionId: request.headers.first(name: "X-AccountSessionId"),
      pageVisitId: request.headers.first(name: "X-AccountPageVisitId"),
    )
  }

  init?(sessionId: String?, pageVisitId: String?) {
    guard let sessionId, sessionId.utf8.count == 36,
          let uuid = UUID(uuidString: sessionId) else { return nil }
    self.sessionId = uuid
    self.pageVisitId = pageVisitId.flatMap {
      $0.utf8.count == 36 ? UUID(uuidString: $0) : nil
    }
  }
}
