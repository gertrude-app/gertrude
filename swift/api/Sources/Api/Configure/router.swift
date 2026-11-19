import URLRouting
import Vapor

public extension Configure {
  static func router(_ app: Application) throws {
    app.webSocket(
      "app-websocket",
      onUpgrade: AppWebsocket.handler(_:_:),
    )

    app.get(
      "appcast.xml",
      use: AppcastRoute.handler(_:),
    )

    app.get(
      "dashboard-ts-codegen",
      use: DashboardTsCodegenRoute.handler(_:),
    )

    app.get(
      "admin-ts-codegen",
      use: AdminTsCodegenRoute.handler(_:),
    )

    app.get(
      "supervise-ts-codegen",
      use: SuperviseTsCodegenRoute.handler(_:),
    )

    app.get(
      "account-ts-codegen",
      use: AccountTsCodegenRoute.handler(_:),
    )

    app.post(
      "site-forms",
      use: SiteFormsRoute.handler(_:),
    )

    app.on(
      .POST,
      "account-page-visits",
      body: .collect(maxSize: "2kb"),
      use: AccountPageVisitsRoute.handler(_:),
    )

    app.on(
      .POST,
      "pairql", ":domain", ":operation",
      body: .collect(maxSize: "512kb"),
      use: PairQLRoute.handler(_:),
    )

    #if DEBUG
      if app.env.mode == .dev {
        app.get(
          "send-test-email", ":email",
          use: TestEmail.send(_:),
        )
        app.get(
          "web-test-email", ":email",
          use: TestEmail.web(_:),
        )
        app.get(
          "sync-email-templates",
          use: TestEmail.sync(_:),
        )
      }
    #endif

    if app.env.mode != .staging {
      app.get(
        "dump-staging-data", ":token",
        use: DumpStagingDataRoute.handler(_:),
      )
    }

    app.get(
      "releases",
      use: ReleasesRoute.handler(_:),
    )

    #if DEBUG
      if let suffix = app.env.get("RESET_ROUTE_SUFFIX") {
        app.get(
          "reset-\(suffix)",
          use: ResetRoute.handler(_:),
        )
      }
    #endif

    app.post(
      "stripe-events",
      use: StripeEventsRoute.handler(_:),
    )

    app.get(
      "test-inbox",
      use: TestEmailInboxRoute.handler(_:),
    )

    app.get("claim-pending-supervision", ":code", use: { (req: Request) in
      try await ClaimRedirectRoute.handle(req, intent: .blockerSupervise)
    })

    app.get("claim-pending-blocker", ":code", use: { (req: Request) in
      try await ClaimRedirectRoute.handle(req, intent: .blockerConnect)
    })

    app.get("claim-pending-am", ":code", use: { (req: Request) in
      try await ClaimRedirectRoute.handle(req, intent: .podcasts)
    })

    app.get("claim-pending-podcasts", ":code", use: { (req: Request) in
      try await ClaimRedirectRoute.handle(req, intent: .podcasts)
    })

    app.get("claim-pending-music", ":code", use: { (req: Request) in
      try await ClaimRedirectRoute.handle(req, intent: .music)
    })

    app.get(
      "short-url", ":shortId",
      use: ShortUrlRedirectRoute.handler(_:),
    )

    app.get(
      "ios-profile", ":deviceId",
      use: ProfileDownloadRoute.handler(_:),
    )

    app.get(
      "app-icon", ":hash",
      use: AppIconRoute.handler(_:),
    )

    app.get(
      "download-supervision-app", ":code", "platform", ":platform",
      use: SupervisionToolDownloadRoute.handler(_:),
    )
  }
}
