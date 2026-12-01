import { isPqlError } from '@shared/pairql';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { T } from '@shared/pairql/admin';
import client from '../api/client';
import { formatDateTime, formatTime } from '../lib/format';
import { CopyButton } from './CopyButton';

type Session = T.GetAccountSessions.Output[`sessions`][number];
type TimelineRow = T.GetAccountSessionTimeline.Output[`rows`][number];
type Page<T> = { items: T[]; nextOffset?: number; asOf: string };

function useActivityPages<T>(load: (offset: number, asOf?: string) => Promise<Page<T>>): {
  page: Page<T> | null;
  loading: boolean;
  error: string | null;
  loadMore: () => void;
} {
  const [page, setPage] = useState<Page<T> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const busy = useRef(false);
  const fetchPage = useCallback(
    async (offset: number, asOf: string | undefined, version: number) => {
      busy.current = true;
      setLoading(true);
      setError(null);
      try {
        const next = await load(offset, asOf);
        if (version !== generation.current) return;
        setPage((previous) => ({
          ...next,
          items: offset === 0 ? next.items : [...(previous?.items ?? []), ...next.items],
        }));
      } catch (error) {
        if (version !== generation.current) return;
        setError(
          isPqlError(error)
            ? (error.debugMessage ?? `Could not load activity.`)
            : `Could not load activity.`,
        );
      } finally {
        if (version === generation.current) {
          busy.current = false;
          setLoading(false);
        }
      }
    },
    [load],
  );
  useEffect(() => {
    const version = ++generation.current;
    setPage(null);
    void fetchPage(0, undefined, version);
    return () => {
      generation.current = version + 1;
    };
  }, [fetchPage]);
  return {
    page,
    loading,
    error,
    loadMore: () => {
      if (!busy.current && (!page || page.nextOffset !== undefined)) {
        void fetchPage(page?.nextOffset ?? 0, page?.asOf, generation.current);
      }
    },
  };
}

const AccountSessions: React.FC<{ accountOwnerId?: string; sinceHours: number }> = ({
  accountOwnerId,
  sinceHours,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const load = useCallback(
    async (offset: number, asOf?: string): Promise<Page<Session>> => {
      const data = (
        await client.getAccountSessions({ accountOwnerId, sinceHours, offset, asOf })
      ).valueOrThrow();
      return { items: data.sessions, nextOffset: data.nextOffset, asOf: data.asOf };
    },
    [accountOwnerId, sinceHours],
  );
  const { page, loading, error, loadMore } = useActivityPages(load);
  const selected =
    page?.items.find(
      (item) => `${item.accountOwnerId}:${item.sessionId}` === selectedId,
    ) ?? page?.items[0];
  return (
    <div>
      <p className="mb-4 text-sm text-slate-500">
        Authenticated Account website activity. Visits and requests are retained for 30
        days. Collection is best-effort; gaps do not prove inactivity.
      </p>
      {error && (
        <p role="alert" className="mb-3 text-sm text-red-600">
          {error}
        </p>
      )}
      {loading && !page && (
        <p role="status" className="text-sm text-slate-500">
          Loading sessions…
        </p>
      )}
      {page?.items.length === 0 && (
        <p className="py-4 text-sm text-slate-500">
          No Account sessions in this range. Other app activity is available in API
          requests.
        </p>
      )}
      <div className="grid gap-5 lg:grid-cols-[250px_minmax(0,1fr)]">
        <div className="space-y-2" aria-label="Account sessions">
          {page?.items.map((session) => (
            <button
              key={`${session.accountOwnerId}:${session.sessionId}`}
              onClick={() =>
                setSelectedId(`${session.accountOwnerId}:${session.sessionId}`)
              }
              aria-pressed={selected === session}
              className={`w-full rounded-xl border p-3 text-left transition-colors ${selected === session ? `border-indigo-300 bg-indigo-50 ring-1 ring-indigo-200` : `border-slate-200 hover:bg-slate-50`}`}
            >
              {!accountOwnerId && (
                <span className="mb-1 block break-all text-sm font-medium text-indigo-700">
                  {session.accountOwnerEmail}
                </span>
              )}
              <span className="block text-sm font-semibold text-slate-900">
                {formatDateTime(session.startedAt)}
              </span>
              <span className="mt-1 block text-xs text-slate-500">
                Last received {formatDateTime(session.lastReceivedAt)}
              </span>
              <span className="mt-2 block text-xs text-slate-600">
                {session.pageCount} visits · {session.requestCount} requests
              </span>
              <span className="mt-1 flex gap-3 text-xs">
                {session.errorCount > 0 && (
                  <span className="font-medium text-red-700">
                    {session.errorCount} errors
                  </span>
                )}
                {session.slowCount > 0 && (
                  <span className="text-amber-700">{session.slowCount} slow</span>
                )}
              </span>
              <span className="mt-2 block font-mono text-[11px] text-slate-400">
                {session.sessionId.slice(0, 8)}
              </span>
            </button>
          ))}
          {((!page && error) || page?.nextOffset !== undefined) && (
            <button
              onClick={loadMore}
              disabled={loading}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 disabled:opacity-50"
            >
              {loading ? `Loading…` : error ? `Retry` : `Load older sessions`}
            </button>
          )}
        </div>
        {selected && page && (
          <SessionTimeline
            key={`${selected.accountOwnerId}:${selected.sessionId}:${page.asOf}`}
            accountOwnerId={selected.accountOwnerId}
            session={selected}
            asOf={page.asOf}
          />
        )}
      </div>
    </div>
  );
};

const SessionTimeline: React.FC<{
  accountOwnerId: string;
  session: Session;
  asOf: string;
}> = ({ accountOwnerId, session, asOf }) => {
  const load = useCallback(
    async (offset: number): Promise<Page<TimelineRow>> => {
      const data = (
        await client.getAccountSessionTimeline({
          accountOwnerId,
          sessionId: session.sessionId,
          offset,
          asOf,
        })
      ).valueOrThrow();
      return { items: data.rows, nextOffset: data.nextOffset, asOf: data.asOf };
    },
    [accountOwnerId, session.sessionId, asOf],
  );
  const { page, loading, error, loadMore } = useActivityPages(load);
  return (
    <div className="min-w-0 rounded-xl border border-slate-200">
      <div className="border-b border-slate-100 p-4">
        <h3 className="font-semibold text-slate-900">Session timeline</h3>
        <Link
          to={`/parents/${accountOwnerId}`}
          className="mt-1 block break-all text-sm text-indigo-600 hover:underline"
        >
          {session.accountOwnerEmail}
        </Link>
        <div className="mt-1 flex items-center gap-1">
          <span className="break-all font-mono text-xs text-slate-500">
            {session.sessionId}
          </span>
          <CopyButton text={session.sessionId} />
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Snapshot at {formatDateTime(asOf)}. Requests taking 1 second or longer are
          marked slow.
        </p>
        {page && (
          <p className="mt-1 text-xs text-slate-500">
            {page.items[0]?.sequenceOrdered
              ? `Ordered by client sequence; displayed times come from the client when available.`
              : `Ordered by timestamp because some requests lack sequence information. Client and server clocks may differ.`}
          </p>
        )}
      </div>
      <div className="space-y-2 p-4">
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        {loading && !page && (
          <p role="status" className="text-sm text-slate-500">
            Loading timeline…
          </p>
        )}
        {page?.items.map((row) => (
          <ActivityRow key={`${row.kind}:${row.id}`} row={row} />
        ))}
        {page?.items.length === 0 && (
          <p className="text-sm text-slate-500">No retained events for this session.</p>
        )}
        {((!page && error) || page?.nextOffset !== undefined) && (
          <button
            onClick={loadMore}
            disabled={loading}
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 disabled:opacity-50"
          >
            {loading ? `Loading…` : error ? `Retry` : `Load more events`}
          </button>
        )}
        {page && (
          <p className="pt-2 text-xs text-slate-500">
            {page.items.length} events loaded
            {page.nextOffset === undefined
              ? ` · All retained events in this snapshot are shown.`
              : ` · More events available.`}
          </p>
        )}
      </div>
    </div>
  );
};

const ActivityRow: React.FC<{ row: TimelineRow }> = ({ row }) => {
  if (row.kind === `visit`)
    return (
      <div className="rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <time
            title={formatDateTime(row.occurredAt)}
            className="font-mono text-xs text-indigo-600"
          >
            {formatTime(row.occurredAt)}
          </time>
          <span className="font-semibold text-indigo-900">Page visit</span>
          <span className="break-all text-indigo-800">{row.route}</span>
        </div>
      </div>
    );
  const failed = row.result !== `ok`;
  const slow = (row.durationMs ?? 0) >= 1000;
  return (
    <details
      className={`rounded-lg border ${failed ? `border-red-200 bg-red-50/50` : slow ? `border-amber-200 bg-amber-50/50` : `border-slate-200`}`}
    >
      <summary className="cursor-pointer px-3 py-2 text-sm">
        <span className="ml-1 inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 align-middle">
          <time
            title={formatDateTime(row.occurredAt)}
            className="font-mono text-xs text-slate-500"
          >
            {formatTime(row.occurredAt)}
          </time>
          <span className="break-all font-medium text-slate-900">{row.operation}</span>
          <span
            className={`text-xs ${failed ? `font-semibold text-red-700` : `text-emerald-700`}`}
          >
            {row.result}
          </span>
          <span
            className={`text-xs ${slow ? `font-semibold text-amber-700` : `text-slate-500`}`}
          >
            {row.durationMs} ms{slow ? ` · slow` : ``}
          </span>
          <span className="text-xs text-slate-500">
            {row.requestKind ?? `unclassified`}
          </span>
          {(row.attempt ?? 0) > 1 && (
            <span className="text-xs font-medium text-indigo-700">
              Attempt {row.attempt}
            </span>
          )}
        </span>
      </summary>
      <div className="space-y-2 border-t border-slate-100 px-3 py-3 text-xs text-slate-600">
        <p>
          {row.route
            ? `Page context: ${row.route}`
            : row.pageVisitId
              ? `No recorded page visit for this request. Navigation may not have committed, or the visit event may be missing.`
              : `Session-level request; no page attribution.`}
        </p>
        {row.errorMessage && (
          <p className="whitespace-pre-wrap break-words text-red-800">
            {row.errorMessage}
          </p>
        )}
        {(row.errorType || row.errorId) && (
          <p className="break-all">
            {row.errorType} {row.errorId && `· Error ID: ${row.errorId}`}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-1">
          <span>Request ID:</span>
          <code className="break-all">{row.requestId}</code>
          {row.requestId && <CopyButton text={row.requestId} />}
        </div>
        {row.requestGroupId && (
          <p className="break-all">
            Operation group: <code>{row.requestGroupId}</code> · Attempt{` `}
            {row.attempt ?? 1}
          </p>
        )}
        {row.sequence !== undefined && <p>Client sequence: {row.sequence}</p>}
        <p>Received: {formatDateTime(row.receivedAt)}</p>
        {row.userAgent && <p className="break-words">{row.userAgent}</p>}
      </div>
    </details>
  );
};

export default AccountSessions;
