import React from 'react';
import { Link } from 'react-router-dom';

const Telemetry: React.FC = () => (
  <div className="space-y-6 animate-fade-in">
    <div>
      <h1 className="font-display text-2xl font-semibold text-slate-900">Telemetry</h1>
      <p className="mt-1 text-sm text-slate-500">
        Explore account activity and API health.
      </p>
    </div>
    <div className="grid gap-5 sm:grid-cols-2">
      {[
        {
          to: `/account-sessions`,
          title: `Account sessions`,
          description: `Browse recent sessions across accounts, with page visits, requests, and errors.`,
        },
        {
          to: `/pairql-telemetry`,
          title: `PairQL telemetry`,
          description: `Review API performance, request volume, and failures across all apps.`,
        },
      ].map((item) => (
        <Link
          key={item.to}
          to={item.to}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-colors hover:border-indigo-300 hover:bg-indigo-50/50"
        >
          <h2 className="font-display text-lg font-semibold text-slate-900">
            {item.title} <span aria-hidden="true">→</span>
          </h2>
          <p className="mt-2 text-sm text-slate-500">{item.description}</p>
        </Link>
      ))}
    </div>
  </div>
);

export default Telemetry;
