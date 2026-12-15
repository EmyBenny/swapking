import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { Shield, RefreshCw, Sliders, Users, Activity } from 'lucide-react';
import {
  ActivityLog,
  SystemConfig,
  TransactionRecord,
  UserProfile,
} from '../types';
import {
  adminUpdateSystemConfig,
  adminUpdateUserPermissions,
  fetchAdminDatasets,
} from '../lib/store';

interface Props {
  user: User;
  profile: UserProfile;
  systemConfig: SystemConfig | null;
  onNotify: (msg: string, tone?: 'ok' | 'warn' | 'err') => void;
}

export const AdminConsoleView: React.FC<Props> = ({
  user,
  profile,
  systemConfig,
  onNotify,
}) => {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [allTx, setAllTx] = useState<TransactionRecord[]>([]);
  const [allLogs, setAllLogs] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<'users' | 'fees' | 'transactions' | 'logs'>('users');

  // System Fee Config State
  const [takerFeeBps, setTakerFeeBps] = useState(systemConfig?.takerFeeBps ?? 8);
  const [makerFeeBps, setMakerFeeBps] = useState(systemConfig?.makerFeeBps ?? 3);
  const [stakingFeeBps, setStakingFeeBps] = useState(systemConfig?.stakingFeeBps ?? 250);
  const [maxDailyWithdrawalUsd, setMaxDailyWithdrawalUsd] = useState(
    systemConfig?.maxDailyWithdrawalUsd ?? 250000
  );
  const [gasOptimizationEnabled, setGasOptimizationEnabled] = useState(
    systemConfig?.gasOptimizationEnabled ?? true
  );
  const [maintenanceMode, setMaintenanceMode] = useState(systemConfig?.maintenanceMode ?? false);
  const [savingFees, setSavingFees] = useState(false);

  const loadDatasets = async () => {
    setLoading(true);
    try {
      const data = await fetchAdminDatasets();
      setUsers(data.users);
      setAllTx(data.transactions);
      setAllLogs(data.logs);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (profile.role === 'admin') {
      void loadDatasets();
    }
  }, [profile.role]);

  useEffect(() => {
    if (systemConfig) {
      setTakerFeeBps(systemConfig.takerFeeBps);
      setMakerFeeBps(systemConfig.makerFeeBps);
      setStakingFeeBps(systemConfig.stakingFeeBps);
      setMaxDailyWithdrawalUsd(systemConfig.maxDailyWithdrawalUsd);
      setGasOptimizationEnabled(systemConfig.gasOptimizationEnabled);
      setMaintenanceMode(systemConfig.maintenanceMode);
    }
  }, [systemConfig]);

  const metrics = useMemo(() => {
    const totalVolume = allTx.reduce((acc, t) => acc + t.notionalUsd, 0);
    const totalFees = allTx.reduce((acc, t) => acc + t.feeUsd, 0);
    const totalGasSaved = allTx.reduce((acc, t) => acc + t.gasSavedUsd, 0);
    return { totalVolume, totalFees, totalGasSaved };
  }, [allTx]);

  if (profile.role !== 'admin') {
    return (
      <div className="bg-[#12161E] border border-white/[0.08] rounded-xl p-10 text-center">
        <p className="text-sm font-medium text-rose-400">Administrator authorization required.</p>
      </div>
    );
  }

  const handleSaveSystemConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingFees(true);
    try {
      await adminUpdateSystemConfig(user, {
        takerFeeBps,
        makerFeeBps,
        stakingFeeBps,
        maxDailyWithdrawalUsd,
        gasOptimizationEnabled,
        maintenanceMode,
      });
      onNotify('System fee schedule and risk parameters updated.', 'ok');
      await loadDatasets();
    } finally {
      setSavingFees(false);
    }
  };

  const toggleUserField = async (
    target: UserProfile,
    field: 'canTrade' | 'canStake' | 'canAutomate' | 'isSuspended'
  ) => {
    await adminUpdateUserPermissions(user, target.uid, { [field]: !target[field] });
    setUsers((prev) =>
      prev.map((u) => (u.uid === target.uid ? { ...u, [field]: !target[field] } : u))
    );
    onNotify(`Updated ${field} for ${target.email}.`, 'ok');
  };

  const changeUserRole = async (target: UserProfile, role: UserProfile['role']) => {
    await adminUpdateUserPermissions(user, target.uid, { role });
    setUsers((prev) => prev.map((u) => (u.uid === target.uid ? { ...u, role } : u)));
    onNotify(`Assigned role "${role}" to ${target.email}.`, 'ok');
  };

  return (
    <div className="space-y-6">
      {/* Platform Volume & Revenue KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-[#12161E] border border-white/[0.08] rounded-xl p-5">
          <p className="text-xs text-slate-400">Platform Trading Volume</p>
          <p className="font-mono text-2xl font-semibold text-slate-50 mt-1.5 tabular-nums">
            ${metrics.totalVolume.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p className="text-xs text-slate-500 mt-2">{allTx.length} total executions</p>
        </div>

        <div className="bg-[#12161E] border border-white/[0.08] rounded-xl p-5">
          <p className="text-xs text-slate-400">Collected System Fees</p>
          <p className="font-mono text-2xl font-semibold text-amber-400 mt-1.5 tabular-nums">
            ${metrics.totalFees.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            Taker {takerFeeBps} bps · Maker {makerFeeBps} bps
          </p>
        </div>

        <div className="bg-[#12161E] border border-white/[0.08] rounded-xl p-5">
          <p className="text-xs text-slate-400">Gas Saved for Users</p>
          <p className="font-mono text-2xl font-semibold text-emerald-400 mt-1.5 tabular-nums">
            ${metrics.totalGasSaved.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p className="text-xs text-slate-500 mt-2">Smart L2 & relay routing</p>
        </div>

        <div className="bg-[#12161E] border border-white/[0.08] rounded-xl p-5">
          <p className="text-xs text-slate-400">Registered Accounts</p>
          <p className="font-mono text-2xl font-semibold text-slate-50 mt-1.5 tabular-nums">
            {users.length}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            {users.filter((u) => u.isSuspended).length} suspended
          </p>
        </div>
      </div>

      {/* Sub-navigation & Refresh */}
      <div className="bg-[#12161E] border border-white/[0.08] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0B0D11] border border-white/[0.08] rounded-lg">
          <button
            onClick={() => setSubTab('users')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'users' ? 'bg-amber-400 text-slate-950' : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            User Permissions
          </button>
          <button
            onClick={() => setSubTab('fees')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'fees' ? 'bg-amber-400 text-slate-950' : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            System Fees & Limits
          </button>
          <button
            onClick={() => setSubTab('transactions')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'transactions' ? 'bg-amber-400 text-slate-950' : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            All Transactions
          </button>
          <button
            onClick={() => setSubTab('logs')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'logs' ? 'bg-amber-400 text-slate-950' : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            All Activity Logs
          </button>
        </div>

        <button
          onClick={loadDatasets}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 border border-white/10 rounded-lg hover:bg-white/5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Audit Data
        </button>
      </div>

      {/* Tab Content */}
      {subTab === 'users' && (
        <section className="bg-[#12161E] border border-white/[0.08] rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.06] text-xs text-slate-400">
                <th className="py-3 px-6 font-medium">User</th>
                <th className="py-3 px-4 font-medium">Role</th>
                <th className="py-3 px-4 font-medium text-right">Volume (USD)</th>
                <th className="py-3 px-4 font-medium text-center">Trade</th>
                <th className="py-3 px-4 font-medium text-center">Stake</th>
                <th className="py-3 px-4 font-medium text-center">Automate</th>
                <th className="py-3 px-6 font-medium text-right">Access State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] text-xs">
              {users.map((u) => (
                <tr key={u.uid} className="hover:bg-white/[0.02]">
                  <td className="py-3.5 px-6">
                    <div className="font-medium text-slate-100">{u.displayName}</div>
                    <div className="text-slate-400">{u.email}</div>
                  </td>
                  <td className="py-3.5 px-4">
                    <select
                      value={u.role}
                      disabled={u.uid === user.uid}
                      onChange={(e) => changeUserRole(u, e.target.value as UserProfile['role'])}
                      className="bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1 text-xs text-slate-100 disabled:opacity-60"
                    >
                      <option value="admin">admin</option>
                      <option value="trader">trader</option>
                      <option value="viewer">viewer</option>
                    </select>
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-200">
                    ${(u.totalVolumeUsd || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    <input
                      type="checkbox"
                      checked={u.canTrade}
                      onChange={() => toggleUserField(u, 'canTrade')}
                      className="accent-amber-400 cursor-pointer"
                    />
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    <input
                      type="checkbox"
                      checked={u.canStake}
                      onChange={() => toggleUserField(u, 'canStake')}
                      className="accent-amber-400 cursor-pointer"
                    />
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    <input
                      type="checkbox"
                      checked={u.canAutomate}
                      onChange={() => toggleUserField(u, 'canAutomate')}
                      className="accent-amber-400 cursor-pointer"
                    />
                  </td>
                  <td className="py-3.5 px-6 text-right">
                    <button
                      onClick={() => toggleUserField(u, 'isSuspended')}
                      disabled={u.uid === user.uid}
                      className={`px-3 py-1 rounded text-xs font-medium cursor-pointer disabled:opacity-40 ${
                        u.isSuspended
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                          : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      }`}
                    >
                      {u.isSuspended ? 'Suspended' : 'Active'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {subTab === 'fees' && (
        <section className="bg-[#12161E] border border-white/[0.08] rounded-xl p-6 max-w-2xl">
          <h3 className="font-display text-base font-semibold text-slate-100 mb-4">
            Global System Fees & Risk Configuration
          </h3>
          <form onSubmit={handleSaveSystemConfig} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Taker Fee (bps, 100 = 1%)</label>
                <input
                  type="number"
                  min="0"
                  max="500"
                  value={takerFeeBps}
                  onChange={(e) => setTakerFeeBps(Number(e.target.value))}
                  className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Maker Fee (bps)</label>
                <input
                  type="number"
                  min="0"
                  max="500"
                  value={makerFeeBps}
                  onChange={(e) => setMakerFeeBps(Number(e.target.value))}
                  className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Staking Yield Commission (bps)</label>
                <input
                  type="number"
                  min="0"
                  max="1000"
                  value={stakingFeeBps}
                  onChange={(e) => setStakingFeeBps(Number(e.target.value))}
                  className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Max Daily Withdrawal (USD)</label>
                <input
                  type="number"
                  min="0"
                  value={maxDailyWithdrawalUsd}
                  onChange={(e) => setMaxDailyWithdrawalUsd(Number(e.target.value))}
                  className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono text-slate-100"
                />
              </div>
            </div>

            <div className="space-y-2.5 pt-2">
              <label className="flex items-center justify-between bg-[#0B0D11] border border-white/[0.08] rounded-lg px-4 py-3 text-xs cursor-pointer">
                <span className="text-slate-200">Enable Global Gas Fee Optimizer Relay</span>
                <input
                  type="checkbox"
                  checked={gasOptimizationEnabled}
                  onChange={(e) => setGasOptimizationEnabled(e.target.checked)}
                  className="accent-amber-400"
                />
              </label>
              <label className="flex items-center justify-between bg-[#0B0D11] border border-white/[0.08] rounded-lg px-4 py-3 text-xs cursor-pointer">
                <span className="text-rose-300">Platform Maintenance Mode (Pauses Non-Admin Orders)</span>
                <input
                  type="checkbox"
                  checked={maintenanceMode}
                  onChange={(e) => setMaintenanceMode(e.target.checked)}
                  className="accent-rose-500"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={savingFees}
              className="px-5 py-2.5 text-xs font-semibold bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 cursor-pointer"
            >
              {savingFees ? 'Saving...' : 'Save System Configuration'}
            </button>
          </form>
        </section>
      )}

      {subTab === 'transactions' && (
        <section className="bg-[#12161E] border border-white/[0.08] rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.06] text-xs text-slate-400">
                <th className="py-3 px-6 font-medium">User</th>
                <th className="py-3 px-4 font-medium">Venue & Type</th>
                <th className="py-3 px-4 font-medium">Asset</th>
                <th className="py-3 px-4 font-medium text-right">Notional (USD)</th>
                <th className="py-3 px-4 font-medium text-right">Fee</th>
                <th className="py-3 px-6 font-medium text-right">Reference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] text-xs">
              {allTx.map((tx) => (
                <tr key={tx.id} className="hover:bg-white/[0.02]">
                  <td className="py-3 px-6 text-slate-200">{tx.ownerEmail}</td>
                  <td className="py-3 px-4 text-slate-300">
                    {tx.venue} · {tx.type}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-100">
                    {tx.side.toUpperCase()} {tx.amount} {tx.asset}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-100">
                    ${tx.notionalUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-400">
                    ${tx.feeUsd.toFixed(4)}
                  </td>
                  <td className="py-3 px-6 text-right font-mono text-slate-400">{tx.txHash}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {subTab === 'logs' && (
        <section className="bg-[#12161E] border border-white/[0.08] rounded-xl divide-y divide-white/[0.05]">
          {allLogs.map((log) => (
            <div key={log.id} className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div>
                <div className="font-medium text-slate-100">
                  {log.action} <span className="text-slate-500">by {log.actorEmail}</span>
                </div>
                <div className="text-slate-400 mt-0.5">{log.detail}</div>
              </div>
              <span className="font-mono text-slate-500">{log.category}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  );
};
