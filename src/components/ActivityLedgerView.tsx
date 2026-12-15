import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { ActivityLog, TransactionRecord } from '../types';

interface Props {
  transactions: TransactionRecord[];
  activityLogs: ActivityLog[];
}

function formatTs(val: unknown): string {
  if (!val) return 'Just now';
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toLocaleString();
  }
  return 'Synced';
}

export const ActivityLedgerView: React.FC<Props> = ({ transactions, activityLogs }) => {
  const [tab, setTab] = useState<'transactions' | 'security'>('transactions');
  const [search, setSearch] = useState('');

  const filteredTx = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return transactions;
    return transactions.filter(
      (t) =>
        t.asset.toLowerCase().includes(q) ||
        t.venue.toLowerCase().includes(q) ||
        t.txHash.toLowerCase().includes(q) ||
        t.type.toLowerCase().includes(q)
    );
  }, [transactions, search]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return activityLogs;
    return activityLogs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.detail.toLowerCase().includes(q) ||
        l.category.toLowerCase().includes(q)
    );
  }, [activityLogs, search]);

  return (
    <div className="space-y-6">
      <div className="bg-[#12161E] border border-white/[0.08] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-[#0B0D11] border border-white/[0.08] rounded-lg">
          <button
            onClick={() => setTab('transactions')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'transactions' ? 'bg-amber-400 text-slate-950' : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Transaction History ({transactions.length})
          </button>
          <button
            onClick={() => setTab('security')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'security' ? 'bg-amber-400 text-slate-950' : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Security & Activity Logs ({activityLogs.length})
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by asset, venue, hash, or action..."
            className="w-full bg-[#0B0D11] border border-white/10 rounded-lg pl-9 pr-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
          />
        </div>
      </div>

      {tab === 'transactions' ? (
        <section className="bg-[#12161E] border border-white/[0.08] rounded-xl overflow-hidden">
          {filteredTx.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">No matching transactions recorded yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.06] text-xs text-slate-400">
                    <th className="py-3 px-6 font-medium">Type / Venue</th>
                    <th className="py-3 px-4 font-medium">Asset & Side</th>
                    <th className="py-3 px-4 font-medium text-right">Amount</th>
                    <th className="py-3 px-4 font-medium text-right">Notional (USD)</th>
                    <th className="py-3 px-4 font-medium text-right">Gas Saved</th>
                    <th className="py-3 px-4 font-medium text-right">Speed</th>
                    <th className="py-3 px-6 font-medium text-right">Reference</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] text-xs">
                  {filteredTx.map((tx) => (
                    <tr key={tx.id} className="hover:bg-white/[0.02]">
                      <td className="py-3.5 px-6">
                        <div className="font-medium text-slate-100">{tx.venue}</div>
                        <div className="text-slate-500">
                          {tx.type.replace('_', ' ')} · {formatTs(tx.createdAt)}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono">
                        <span
                          className={
                            tx.side === 'buy' || tx.side === 'receive'
                              ? 'text-emerald-400'
                              : tx.side === 'sell' || tx.side === 'send'
                              ? 'text-rose-400'
                              : 'text-amber-400'
                          }
                        >
                          {tx.side.toUpperCase()}
                        </span>{' '}
                        <span className="text-slate-100">{tx.asset}</span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-100">
                        {tx.amount.toLocaleString(undefined, { maximumFractionDigits: 6 })}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-200">
                        ${tx.notionalUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-emerald-400">
                        ${tx.gasSavedUsd.toFixed(2)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-300">
                        {tx.executionMs}ms
                      </td>
                      <td className="py-3.5 px-6 text-right font-mono text-slate-400">
                        {tx.txHash.slice(0, 14)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <section className="bg-[#12161E] border border-white/[0.08] rounded-xl overflow-hidden">
          {filteredLogs.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">No security or activity logs match your filter.</div>
          ) : (
            <div className="divide-y divide-white/[0.05]">
              {filteredLogs.map((log) => (
                <div key={log.id} className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs">
                  <div>
                    <div className="font-medium text-slate-100">{log.action}</div>
                    <div className="text-slate-400 mt-0.5">{log.detail}</div>
                  </div>
                  <div className="text-right text-slate-500 font-mono">
                    <div>{log.category}</div>
                    <div>{formatTs(log.createdAt)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
