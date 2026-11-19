import { createRouter as createTanStackRouter } from '@tanstack/react-router';
import React from 'react';
import type { QueryClient } from '@tanstack/react-query';
import type { Router } from '@tanstack/react-router';
import ErrorPage from './components/pages/ErrorPage';
import { getAccountId, getToken } from './pairql/auth';
import { apiEndpoint } from './pairql/client';
import { PageVisitQueue, pageVisitRoute } from './pairql/pageVisits';
import { flowTelemetry } from './pairql/telemetry';
import { routeTree } from './routeTree.gen';

const DefaultErrorComponent: React.FC = () => (
  <ErrorPage accountHref="/people" onReload={() => window.location.reload()} />
);

export interface RouterContext {
  queryClient: QueryClient;
}

export function createRouter(queryClient: QueryClient): Router<typeof routeTree> {
  const router = createTanStackRouter({
    routeTree,
    context: { queryClient },
    defaultPreload: `intent`,
    defaultPreloadStaleTime: 0,
    notFoundMode: `root`,
    defaultErrorComponent: DefaultErrorComponent,
    scrollRestoration: true,
  });
  const visits = new PageVisitQueue(
    `${apiEndpoint.replace(/\/$/, ``)}/account-page-visits`,
    () => {
      const accountId = getAccountId();
      const token = getToken();
      return accountId && token ? { accountId, token } : null;
    },
  );
  router.subscribe(`onBeforeNavigate`, () => flowTelemetry.beginNavigation());
  router.subscribe(`onResolved`, ({ toLocation }) => {
    try {
      const visit = flowTelemetry.commitNavigation(
        toLocation.state.__TSR_key ?? toLocation.href,
        getToken() ? getAccountId() : null,
        pageVisitRoute(router.state.matches, router.routesById),
      );
      if (visit) visits.enqueue(visit);
    } catch {
      return;
    }
  });
  const preloadRoute = router.preloadRoute.bind(router);
  router.preloadRoute = async (...args) => {
    const endPreload = flowTelemetry.beginPreload();
    try {
      return await preloadRoute(...args);
    } finally {
      endPreload();
    }
  };
  return router;
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createRouter>;
  }
}
