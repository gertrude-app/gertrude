import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import SessionBrowser from '../components/AccountSessions';

const AccountSessions: React.FC = () => {
  const [version, setVersion] = useState(0);
  return (
    <div className="space-y-6 animate-fade-in">
      <Link
        to="/telemetry"
        className="inline-block text-sm font-medium text-slate-600 hover:text-slate-900"
      >
        ← Telemetry
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">
            Account sessions
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            The 50 most recent sessions across all accounts. Load older sessions for more.
          </p>
        </div>
        <button
          onClick={() => setVersion((value) => value + 1)}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          Refresh
        </button>
      </div>
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <SessionBrowser key={version} sinceHours={720} />
      </section>
    </div>
  );
};

export default AccountSessions;
