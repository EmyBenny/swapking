import React, { useState } from 'react';
import { User } from 'firebase/auth';
import { Bot, Bell, Play, Pause, Trash2, Plus, Zap } from 'lucide-react';
import {
  ExchangeName,
  MarketTicker,
  PriceAlert,
  TradingStrategy,
  UserProfile,
} from '../types';
import {
  createPriceAlert,
  createStrategy,
  deleteAlert,
  deleteStrategy,
  logActivity,
  recordTransaction,
  updateAlertStatus,
  updateStrategy,
} from '../lib/store';

interface Props {
  user: User;
  profile: UserProfile;
  tickers: MarketTicker[];
  strategies: TradingStrategy[];
  alerts: PriceAlert[];
  onNotify: (msg: string, tone?: 'ok' | 'warn' | 'err') => void;
}

export const StrategiesAlertsView: React.FC<Props> = ({
  user,
  profile,
  tickers,
  strategies,
  alerts,
  onNotify,
}) => {
  // Strategy Builder State
  const [name, setName] = useState('ETH Smart DCA');
  const [kind, setKind] = useState<TradingStrategy['kind']>('dca');
  const [exchange, setExchange] = useState<ExchangeName>('Bybit');
  const [pair, setPair] = useState('ETHUSDT');
  const [allocationUsd, setAllocationUsd] = useState('1500');
  const [targetParam, setTargetParam] = useState('Buy $100 every 24h when 24h change < +2%');
  const [creatingStrat, setCreatingStrat] = useState(false);

  // Price Alert Builder State
  const [alertSymbol, setAlertSymbol] = useState('BTCUSDT');
  const [alertCondition, setAlertCondition] = useState<'above' | 'below'>('above');
  const [alertPrice, setAlertPrice] = useState('');
  const [creatingAlert, setCreatingAlert] = useState(false);

  const handleCreateStrategy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profile.isSuspended || !profile.canAutomate) {
      onNotify('Automated strategies are restricted on your account.', 'err');
      return;
    }
    const alloc = Number(allocationUsd);
    if (!name.trim() || !Number.isFinite(alloc) || alloc < 10) {
      onNotify('Enter a strategy name and minimum $10 allocation.', 'warn');
      return;
    }
    setCreatingStrat(true);
    try {
      await createStrategy(user, {
        name: name.trim(),
        kind,
        exchange,
        pair,
        allocationUsd: alloc,
        targetParam: targetParam.trim(),
      });
      await logActivity(user, `Created strategy: ${name.trim()}`, 'strategy', `${kind} on ${exchange} (${pair})`);
      onNotify(`Automated strategy "${name.trim()}" activated.`, 'ok');
    } finally {
      setCreatingStrat(false);
    }
  };

  const handleRunCycle = async (s: TradingStrategy) => {
    if (profile.isSuspended || !profile.canAutomate) {
      onNotify('Automation is disabled on your account.', 'err');
      return;
    }
    const ticker = tickers.find((t) => t.symbol === s.pair) || tickers[0];
    if (!ticker) return;

    const sliceUsd = Math.min(s.allocationUsd * 0.1, 250);
    const qty = Number((sliceUsd / ticker.price).toFixed(6));

    const res = await fetch('/api/exchange/order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uid: user.uid,
        exchange: s.exchange,
        symbol: s.pair,
        side: 'buy',
        orderType: 'market',
        quantity: qty,
        gasOptimize: true,
      }),
    });

    if (!res.ok) {
      onNotify('Strategy execution route failed.', 'err');
      return;
    }
    const json = (await res.json()) as { orderId: string; executionMs: number; execPrice: number };
    const cyclePnl = Number(((ticker.change24h / 100) * sliceUsd * 0.25).toFixed(2));

    await updateStrategy(s.id, {
      totalTrades: s.totalTrades + 1,
      realizedPnlUsd: Number((s.realizedPnlUsd + cyclePnl).toFixed(2)),
    });

    await recordTransaction(user, {
      type: 'strategy_exec',
      venue: s.exchange,
      asset: s.pair.replace('USDT', ''),
      side: 'buy',
      amount: qty,
      priceUsd: json.execPrice,
      notionalUsd: Number(sliceUsd.toFixed(2)),
      feeUsd: Number((sliceUsd * 0.0005).toFixed(4)),
      gasSavedUsd: 0.35,
      executionMs: json.executionMs,
      status: 'completed',
      txHash: json.orderId,
    });

    await logActivity(user, `Executed strategy cycle: ${s.name}`, 'strategy', `${qty} ${s.pair} @ $${json.execPrice}`);
    onNotify(`Strategy "${s.name}" executed ${qty} ${s.pair.replace('USDT', '')} in ${json.executionMs}ms.`, 'ok');
  };

  const handleCreateAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = Number(alertPrice);
    if (!Number.isFinite(target) || target <= 0) {
      onNotify('Enter a positive target price.', 'warn');
      return;
    }
    setCreatingAlert(true);
    try {
      await createPriceAlert(user, {
        symbol: alertSymbol,
        condition: alertCondition,
        targetPrice: target,
      });
      await logActivity(user, `Set price alert on ${alertSymbol}`, 'alert', `${alertCondition} $${target}`);
      onNotify(`Alert active: ${alertSymbol} ${alertCondition} $${target.toLocaleString()}.`, 'ok');
      setAlertPrice('');
    } finally {
      setCreatingAlert(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Automated Trading Strategies */}
      <div className="xl:col-span-7 space-y-6">
        <section className="bg-[#12161E] border border-white/[0.08] rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Bot className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-100">Automated Trading Strategies</h2>
              <p className="text-xs text-slate-400">
                Rule-based DCA, Grid, RSI Mean Reversion, and Trailing Stop automation
              </p>
            </div>
          </div>

          <form onSubmit={handleCreateStrategy} className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Strategy Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm text-slate-100"
                required
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Strategy Engine</label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as TradingStrategy['kind'])}
                className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm text-slate-100"
              >
                <option value="dca">Smart DCA Accumulation</option>
                <option value="grid">Range Grid Market-Maker</option>
                <option value="rsi_mean_reversion">RSI Mean Reversion</option>
                <option value="trailing_stop">Volatility Trailing Stop</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Execution Exchange</label>
              <select
                value={exchange}
                onChange={(e) => setExchange(e.target.value as ExchangeName)}
                className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm text-slate-100"
              >
                <option value="Bybit">Bybit</option>
                <option value="Binance">Binance</option>
                <option value="MEXC">MEXC</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Market Pair</label>
              <select
                value={pair}
                onChange={(e) => setPair(e.target.value)}
                className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm text-slate-100"
              >
                {tickers.map((t) => (
                  <option key={t.symbol} value={t.symbol}>
                    {t.symbol}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Capital Allocation (USD)</label>
              <input
                type="number"
                min="10"
                value={allocationUsd}
                onChange={(e) => setAllocationUsd(e.target.value)}
                className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono text-slate-100"
                required
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Risk / Trigger Rule</label>
              <input
                type="text"
                value={targetParam}
                onChange={(e) => setTargetParam(e.target.value)}
                className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm text-slate-100"
                required
              />
            </div>
            <div className="sm:col-span-2 pt-1">
              <button
                type="submit"
                disabled={creatingStrat}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{creatingStrat ? 'Deploying...' : 'Deploy Automated Strategy'}</span>
              </button>
            </div>
          </form>
        </section>

        <section className="bg-[#12161E] border border-white/[0.08] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-white/[0.08]">
            <h3 className="font-display text-sm font-semibold text-slate-100">Active & Saved Strategies</h3>
          </div>
          {strategies.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No automated strategies deployed yet. Create one above to begin rule-based execution.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {strategies.map((s) => (
                <div key={s.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-slate-100">{s.name}</span>
                      <span
                        className={`text-xs font-mono ${
                          s.status === 'active' ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        · {s.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">
                      {s.exchange} · {s.pair} · ${s.allocationUsd.toLocaleString()} allocated · {s.targetParam}
                    </p>
                    <p className="text-xs font-mono text-slate-500 tabular-nums">
                      Trades: {s.totalTrades} · Net PnL:{' '}
                      <span className={s.realizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        {s.realizedPnlUsd >= 0 ? '+' : ''}${s.realizedPnlUsd.toFixed(2)}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleRunCycle(s)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 rounded-lg hover:bg-emerald-500/25 cursor-pointer"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      Execute Cycle
                    </button>
                    <button
                      onClick={() =>
                        updateStrategy(s.id, { status: s.status === 'active' ? 'paused' : 'active' })
                      }
                      className="p-2 text-slate-300 border border-white/10 rounded-lg hover:bg-white/5 cursor-pointer"
                      title={s.status === 'active' ? 'Pause strategy' : 'Resume strategy'}
                    >
                      {s.status === 'active' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      onClick={() => deleteStrategy(s.id)}
                      className="p-2 text-slate-400 hover:text-rose-400 border border-white/10 rounded-lg cursor-pointer"
                      title="Delete strategy"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Real-Time Price Alerts */}
      <div className="xl:col-span-5 space-y-6">
        <section className="bg-[#12161E] border border-white/[0.08] rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Bell className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-100">Real-Time Price Alerts</h2>
              <p className="text-xs text-slate-400">
                Evaluated continuously against incoming WebSocket market ticks
              </p>
            </div>
          </div>

          <form onSubmit={handleCreateAlert} className="space-y-3 pt-1">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Asset</label>
                <select
                  value={alertSymbol}
                  onChange={(e) => setAlertSymbol(e.target.value)}
                  className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm text-slate-100"
                >
                  {tickers.map((t) => (
                    <option key={t.symbol} value={t.symbol}>
                      {t.symbol} (${t.price.toLocaleString()})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Condition</label>
                <select
                  value={alertCondition}
                  onChange={(e) => setAlertCondition(e.target.value as 'above' | 'below')}
                  className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm text-slate-100"
                >
                  <option value="above">Crosses Above</option>
                  <option value="below">Drops Below</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Target Price (USD)</label>
              <input
                type="number"
                step="any"
                value={alertPrice}
                onChange={(e) => setAlertPrice(e.target.value)}
                placeholder="e.g. 95000"
                className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono text-slate-100"
                required
              />
            </div>

            <button
              type="submit"
              disabled={creatingAlert}
              className="w-full py-2.5 px-4 text-xs font-semibold bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 cursor-pointer"
            >
              {creatingAlert ? 'Saving Alert...' : 'Create Real-Time Alert'}
            </button>
          </form>
        </section>

        <section className="bg-[#12161E] border border-white/[0.08] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-100">Configured Alerts</h3>
            <span className="text-xs text-slate-400">{alerts.length} total</span>
          </div>

          {alerts.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">No price alerts configured yet.</div>
          ) : (
            <div className="divide-y divide-white/[0.05]">
              {alerts.map((a) => {
                const live = tickers.find((t) => t.symbol === a.symbol)?.price || 0;
                return (
                  <div key={a.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-slate-100 font-mono">
                        {a.symbol} {a.condition === 'above' ? '≥' : '≤'} ${a.targetPrice.toLocaleString()}
                      </div>
                      <div className="text-xs text-slate-400 font-mono mt-0.5">
                        Live: ${live.toLocaleString()} ·{' '}
                        <span
                          className={
                            a.status === 'triggered'
                              ? 'text-emerald-400'
                              : a.status === 'active'
                              ? 'text-amber-400'
                              : 'text-slate-500'
                          }
                        >
                          {a.status}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {a.status === 'triggered' && (
                        <button
                          onClick={() => updateAlertStatus(a.id, 'dismissed')}
                          className="text-xs text-slate-300 hover:text-white px-2 py-1 border border-white/10 rounded cursor-pointer"
                        >
                          Dismiss
                        </button>
                      )}
                      <button
                        onClick={() => deleteAlert(a.id)}
                        className="text-slate-500 hover:text-rose-400 p-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
