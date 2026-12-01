import BlockerRoute
import Dependencies
import IOSAppsRoute
import MacAppRoute
import MusicRoute
import PodcastRoute
import URLRouting
import Vapor
import VaporRouting

struct Context: ResolverContext {
  let requestId: String
  let dashboardUrl: String
  let ipAddress: String?
  let telemetry: TelemetryBag
  var accountFlow: AccountFlowContext?

  @Dependency(\.db) var db
  @Dependency(\.env) var env
}

enum PairQLRoute: Equatable, RouteResponder {
  case dashboard(DashboardRoute)
  case macApp(MacAppRoute)
  case superAdmin(SuperAdminRoute)
  case blocker(BlockerRoute)
  case legacyBlocker(BlockerRoute)
  case iOSApps(IOSAppsRoute)
  case podcast(PodcastRoute)
  case music(MusicRoute)
  case admin(AdminRoute)
  case supervise(SuperviseRoute)
  case account(AccountRoute)

  nonisolated(unsafe) static let router = OneOf {
    Route(.case(PairQLRoute.macApp)) {
      Method("POST")
      Path { "macos-app" }
      MacAppRoute.router
    }
    Route(.case(PairQLRoute.blocker)) {
      Method("POST")
      Path { "blocker" }
      BlockerRoute.router
    }
    Route(.case(PairQLRoute.legacyBlocker)) {
      Method("POST")
      // Legacy domain for blocker app clients already in the wild.
      Path { "ios-app" }
      BlockerRoute.router
    }
    Route(.case(PairQLRoute.iOSApps)) {
      Method("POST")
      Path { "ios-apps" }
      IOSAppsRoute.router
    }
    Route(.case(PairQLRoute.podcast)) {
      Method("POST")
      Path { "gertrude-am" }
      PodcastRoute.router
    }
    Route(.case(PairQLRoute.music)) {
      Method("POST")
      Path { "gertrude-music" }
      MusicRoute.router
    }
    Route(.case(PairQLRoute.dashboard)) {
      Method("POST")
      Path { "dashboard" }
      DashboardRoute.router
    }
    Route(.case(PairQLRoute.superAdmin)) {
      Method("POST")
      Path { "super-admin" }
      SuperAdminRoute.router
    }
    Route(.case(PairQLRoute.admin)) {
      Method("POST")
      Path { "admin" }
      AdminRoute.router
    }
    Route(.case(PairQLRoute.supervise)) {
      Method("POST")
      Path { "supervise" }
      SuperviseRoute.router
    }
    Route(.case(PairQLRoute.account)) {
      Method("POST")
      Path { "account" }
      AccountRoute.router
    }
  }

  static func respond(to route: PairQLRoute, in context: Context) async throws -> Response {
    switch route {
    case .macApp(let appRoute):
      try await MacAppRoute.respond(to: appRoute, in: context)
    case .dashboard(let dashboardRoute):
      try await DashboardRoute.respond(to: dashboardRoute, in: context)
    case .superAdmin(let superAdminRoute):
      try await SuperAdminRoute.respond(to: superAdminRoute, in: context)
    case .blocker(let blockerRoute):
      try await BlockerRoute.respond(to: blockerRoute, in: context)
    case .legacyBlocker(let blockerRoute):
      try await BlockerRoute.respond(to: blockerRoute, in: context)
    case .iOSApps(let iosAppsRoute):
      try await IOSAppsRoute.respond(to: iosAppsRoute, in: context)
    case .podcast(let podcastRoute):
      try await PodcastRoute.respond(to: podcastRoute, in: context)
    case .music(let musicRoute):
      try await MusicRoute.respond(to: musicRoute, in: context)
    case .admin(let adminRoute):
      try await AdminRoute.respond(to: adminRoute, in: context)
    case .supervise(let superviseRoute):
      try await SuperviseRoute.respond(to: superviseRoute, in: context)
    case .account(let accountRoute):
      try await AccountRoute.respond(to: accountRoute, in: Context(
        requestId: context.requestId,
        dashboardUrl: context.env.accountDashboardUrl,
        ipAddress: context.ipAddress,
        telemetry: context.telemetry,
      ))
    }
  }

  @Sendable static func handler(_ req: Request) async throws -> Response {
    guard var requestData = URLRequestData(request: req),
          requestData.path.removeFirst() == "pairql" else {
      throw Abort(.badRequest)
    }

    if req.parameters.get("domain") == "super-admin",
       req.parameters.get("operation") == "QueryAdmins" {
      return Response(status: .notFound)
    }

    var ctx = Context(
      requestId: req.id,
      dashboardUrl: req.dashboardUrl,
      ipAddress: req.ipAddress,
      telemetry: TelemetryBag(),
    )

    let start = Date()
    do {
      let route = try PairQLRoute.router.parse(requestData)
      if case .account(.authed) = route {
        ctx.accountFlow = AccountFlowContext(request: req)
      }
      let output = try await PairQLRoute.respond(to: route, in: ctx)
      let duration = Date().timeIntervalSince(start)
      logOperation(route, req, duration)
      recordTelemetry(
        req,
        ctx,
        domain(of: route),
        start,
        .ok,
        numResponseBytes: output.body.count,
      )
      return output
    } catch {
      let domain = req.parameters.get("domain") ?? ""
      if "\(type(of: error))" == "ParsingError" {
        switch req.context.env.mode {
        case .prod:
          await slackPairQLRouteNotFound(req, error)
        case .dev:
          print("PairQL parsing \(error)")
        case .staging, .test:
          break
        }
        recordTelemetry(
          req,
          ctx,
          domain,
          start,
          .notFound,
          "0f5a25c9",
          "\(type(of: error))",
          parsingErrorSummary(req),
        )
        return .init(PqlError(
          id: "0f5a25c9",
          requestId: ctx.requestId,
          type: .notFound,
          debugMessage: req.context.env.mode == .dev
            ? "PairQL routing \(error)"
            : "PairQL route not found",
          showContactSupport: true,
        ))
      } else if let pqlError = error as? PqlError {
        recordTelemetry(
          req,
          ctx,
          domain,
          start,
          .pqlError,
          pqlError.id,
          "PqlError",
          pqlError.debugMessage,
        )
        return .init(pqlError)
      } else if let convertible = error as? PqlErrorConvertible {
        let pqlError = convertible.pqlError(in: ctx)
        recordTelemetry(
          req,
          ctx,
          domain,
          start,
          .convertibleError,
          pqlError.id,
          "\(type(of: error))",
          pqlError.debugMessage,
        )
        return .init(pqlError)
      } else {
        print(type(of: error), error)
        recordTelemetry(
          req,
          ctx,
          domain,
          start,
          .unexpectedError,
          nil,
          "\(type(of: error))",
          "\(error)",
        )
        throw error
      }
    }
  }
}

// helpers

private func logOperation(_ route: PairQLRoute, _ request: Request, _ duration: TimeInterval) {
  let operation = "\(request.parameters.get("operation") ?? "")".yellow
  var elapsed = ""
  switch duration {
  case 0.0 ..< 1.0:
    elapsed = "(\(Int(duration * 1000)) ms)".dim
  default:
    elapsed = "(\(String(format: "%.2f", duration)) sec)".red
  }
  switch route {
  case .macApp:
    request.logger
      .notice("PairQL request: \("MacApp".magenta) \(operation) \(elapsed)")
  case .dashboard:
    request.logger
      .notice("PairQL request: \("Dashboard".green) \(operation) \(elapsed)")
  case .superAdmin:
    request.logger
      .notice("PairQL request: \("SuperAdmin".cyan) \(operation) \(elapsed)")
  case .blocker, .legacyBlocker:
    request.logger
      .notice("PairQL request: \("Blocker".blue) \(operation) \(elapsed)")
  case .iOSApps:
    request.logger
      .notice("PairQL request: \("iOS Apps".blue) \(operation) \(elapsed)")
  case .podcast:
    request.logger
      .notice("PairQL request: \("Podcast".yellow) \(operation) \(elapsed)")
  case .music:
    request.logger
      .notice("PairQL request: \("Music".yellow) \(operation) \(elapsed)")
  case .admin:
    request.logger
      .notice("PairQL request: \("Admin".red) \(operation) \(elapsed)")
  case .supervise:
    request.logger
      .notice("PairQL request: \("Supervise".magenta.bold) \(operation) \(elapsed)")
  case .account:
    request.logger
      .notice("PairQL request: \("Account".green.bold) \(operation) \(elapsed)")
  }
}

private func recordTelemetry(
  _ request: Request,
  _ context: Context,
  _ domain: String,
  _ start: Date,
  _ result: RouteTelemetry.Result,
  _ errorId: String? = nil,
  _ errorType: String? = nil,
  _ errorMessage: String? = nil,
  numResponseBytes: Int? = nil,
) {
  let operation = request.parameters.get("operation") ?? ""
  let durationMs = Int(Date().timeIntervalSince(start) * 1000)
  let flow = context.telemetry.parentId == nil ? nil : context.accountFlow
  let row = RouteTelemetry(
    kind: "pairql",
    requestId: context.requestId,
    domain: domain,
    operation: operation,
    durationMs: durationMs,
    result: result,
    errorId: errorId.map(truncateErrorId),
    errorType: errorType,
    errorMessage: errorMessage.map(truncateErrorMessage),
    parentId: context.telemetry.parentId,
    ipAddress: context.ipAddress,
    userAgent: request.headers.first(name: .userAgent).map(truncateUserAgent),
    numRequestBytes: request.body.data?.readableBytes,
    numResponseBytes: numResponseBytes,
    accountSessionId: flow?.sessionId,
    accountPageVisitId: flow?.pageVisitId,
    requestStartedAt: start,
    accountRequestKind: flow?.requestKind,
    accountRequestGroupId: flow?.groupId,
    accountRequestAttempt: flow?.attempt,
    accountClientTimestamp: flow?.clientTimestamp,
    accountClientSequence: flow?.sequence,
  )
  Task {
    do {
      _ = try await context.db.create(row)
    } catch {
      print("route telemetry insert failed:", error)
    }
  }
}

private func truncateUserAgent(_ s: String) -> String {
  s.count <= 256 ? s : String(s.prefix(256))
}

private func truncateErrorMessage(_ s: String) -> String {
  s.count <= 2000 ? s : String(s.prefix(2000)) + "…"
}

private func truncateErrorId(_ s: String) -> String {
  s.count <= 64 ? s : String(s.prefix(64))
}

private func parsingErrorSummary(_ req: Request) -> String {
  let domain = req.parameters.get("domain") ?? ""
  let operation = req.parameters.get("operation") ?? ""
  return "route not found: \(domain)/\(operation)"
}

private func domain(of route: PairQLRoute) -> String {
  switch route {
  case .macApp: "macos-app"
  case .blocker: "blocker"
  case .legacyBlocker: "ios-app"
  case .iOSApps: "ios-apps"
  case .podcast: "gertrude-am"
  case .music: "gertrude-music"
  case .dashboard: "dashboard"
  case .superAdmin: "super-admin"
  case .admin: "admin"
  case .supervise: "supervise"
  case .account: "account"
  }
}

private func slackPairQLRouteNotFound(_ request: Request, _ error: Error) async {
  let domain = request.parameters.get("domain") ?? ""
  let operation = request.parameters.get("operation") ?? ""

  if domain == "dashboard", [
    "ApproveMusicAlbum",
    "ApproveMusicArtist",
    "ChildActivitySummaries",
    "DashboardWidgets",
    "GetAccountOwner",
    "GetApprovedMusicAlbums",
    "GetApprovedMusicArtists",
    "RemoveApprovedMusicAlbum",
    "SearchMusicCatalog",
  ].contains(operation) {
    return
  }

  try? await with(dependency: \.slack).error("""
  *PairQL parsing error:*
  domain: `\(domain)`
  operation: `\(operation)`
  body:
  ```
  \(request.collectedBody() ?? "(nil)")
  ```
  headers:
  ```
  \(request.headers.debugDescription)
  ```
  error:
  ```
  \(error)
  ```
  """)
}
