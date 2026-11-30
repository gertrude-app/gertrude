import {
  useQueries as useReactQueries,
  useQuery as useReactQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { QueryKey } from './keys';
import type { PqlError, Result } from '@shared/pairql';
import type { QueryClient, UseQueryOptions, UseQueryResult } from '@tanstack/react-query';
import { getAccountId } from './auth';
import { flowTelemetry } from './telemetry';

type QueryOptions<T> = Omit<UseQueryOptions<T, PqlError>, `queryKey` | `queryFn`>;

interface QueryDefinition<T> {
  key: QueryKey<T>;
  fn: () => Promise<Result<T, PqlError>>;
  options?: QueryOptions<T>;
}

export function useQuery<T>(
  key: QueryKey<T>,
  fn: () => Promise<Result<T, PqlError>>,
  options: QueryOptions<T> = {},
): UseQueryResult<T, PqlError> {
  const queryClient = useQueryClient();
  return useReactQuery<T, PqlError>({
    queryKey: key.segments,
    queryFn: accountQueryFn(queryClient, key, fn),
    ...options,
  });
}

export function useQueries<T>(
  definitions: QueryDefinition<T>[],
): UseQueryResult<T, PqlError>[] {
  const queryClient = useQueryClient();
  return useReactQueries({
    queries: definitions.map(({ key, fn, options }) => ({
      queryKey: key.segments,
      queryFn: accountQueryFn(queryClient, key, fn),
      ...options,
    })),
  });
}

export function accountQueryFn<T>(
  queryClient: QueryClient,
  key: QueryKey<T>,
  fn: () => Promise<Result<T, PqlError>>,
): () => Promise<T> {
  return async () => {
    const query = queryClient
      .getQueryCache()
      .find({ queryKey: key.segments, exact: true });
    return (
      await flowTelemetry.runQuery(
        query ?? fn,
        query?.state.fetchFailureCount ?? 0,
        getAccountId(),
        (query?.state.dataUpdatedAt ?? 0) > 0,
        fn,
      )
    ).valueOrThrow();
  };
}

export function useOptimism(): {
  update<T>(key: QueryKey<T>, to: T): void;
  modify<T>(key: QueryKey<T>, transform: (current: T) => T): void;
} {
  const queryClient = useQueryClient();
  return {
    update<T>(key: QueryKey<T>, to: T) {
      // cancel in-flight refetches that would clobber the optimistic value
      queryClient.cancelQueries({ queryKey: key.segments });
      queryClient.setQueryData(key.segments, to);
    },
    modify<T>(key: QueryKey<T>, transform: (current: T) => T) {
      queryClient.cancelQueries({ queryKey: key.segments });
      queryClient.setQueryData<T>(key.segments, (current) =>
        current === undefined ? undefined : transform(current),
      );
    },
  };
}
