import Fluent
import FluentPostgresDriver
import Vapor

extension Configure {
  static func middleware(_ app: Application) throws {
    app.middleware = .init()
    app.middleware.use(corsMiddleware(app), at: .beginning)
    app.middleware.use(ErrorMiddleware.default(environment: app.environment))
  }
}

private func corsMiddleware(_ app: Application) -> CORSMiddleware {
  let configuration = CORSMiddleware.Configuration(
    allowedOrigin: app
      .environment == .production ?
      .any([
        "https://parents.gertrude.app",
        "https://admin.gertrude.app",
        "https://gertrude.app",
        "https://www.gertrude.app",
        "tauri://localhost",
        "http://tauri.localhost",
        app.env.accountDashboardUrl,
      ]) : .all,
    allowedMethods: [.GET, .POST, .PUT, .OPTIONS, .DELETE, .PATCH],
    allowedHeaders: [
      .accept,
      .authorization,
      .contentType,
      .origin,
      .xRequestedWith,
      .userAgent,
      .accessControlAllowOrigin,
      .referer,
      .xDashboardUrl,
      .xAdminToken,
      .xAccountToken,
      .init("X-AccountSessionId"),
      .init("X-AccountPageVisitId"),
      .init("X-AccountRequestKind"),
      .init("X-AccountRequestGroupId"),
      .init("X-AccountRequestAttempt"),
      .init("X-AccountClientTimestamp"),
      .init("X-AccountClientSequence"),
      .xSuperAdminToken,
      .xMacAppToken,
      .xAppVersion,
    ],
  )

  return CORSMiddleware(configuration: configuration)
}
