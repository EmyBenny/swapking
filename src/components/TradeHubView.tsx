import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { Link2, Trash2, Zap, Gauge, ArrowUpDown } from 'lucide-react';
import {
  ChainGasInfo,
  ExchangeLink,
  ExchangeName,
  MarketTicker,
  SystemConfig,
  UserProfile,
} from '../types';
import {
  logActivity,
  recordTransaction,
  revokeExchangeLink,
  saveExchangeLink,
} from '../lib/store';

interface Props {
  user: User;
  profile: UserProfile;
  tickers: MarketTicker[];
  gasOracle: ChainGasInfo[];
  exchangeLinks: ExchangeLink[];
  systemConfig: SystemConfig | null;
  onNotify: (msg: string, tone?: 'ok' | 'warn' | 'err') => void;
}

export const TradeHubView: React.FC<Props> = ({
  user,
  profile,
  tickers,
  gasOracle,
  exchangeLinks,
  systemConfig,
  onNotify,
}) => {
  const [selectedSymbol, setSelectedSymbol] = useState('BTCUSDT');
  const [selectedExchange, setSelectedExchange] = useState<ExchangeName>('Bybit');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [orderType, setOrderType] = useState<'market' | 'limit'>('market');
  const [quantity, setQuantity] = useState('0.05');
  const [limitPrice, setLimitPrice] = useState('');
  const [gasOptimize, setGasOptimize] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Live Orderbook
  const [orderbook, setOrderbook] = useState<{
    bids: Array<[number, number]>;
    asks: Array<[number, number]>;
  }>({ bids: [], asks: [] });
  const [lastExecMs, setLastExecMs] = useState<number | null>(null);

  // Exchange Connector Form
  const [connectOpen, setConnectOpen] = useState(false);
  const [connExchange, setConnExchange] = useState<ExchangeName>('Bybit');
  const [connLabel, setConnLabel] = useState('Main Desk');
  const [connKey, setConnKey] = useState('');
  const [connSecret, setConnSecret] = useState('');
  const [connMode, setConnMode] = useState<'testnet' | 'live'>('testnet');
  const [connecting, setConnecting] = useState(false);

  const activeTicker = tickers.find((t) => t.symbol === selectedSymbol) || tickers[0];
  const venuePrice = activeTicker?.venues[selectedExchange] || activeTicker?.price || 0;

  useEffect(() => {
    let active = true;
    const loadBook = async () => {
      try {
        const res = await fetch(
          `/api/market/orderbook?symbol=${encodeURIComponent(selectedSymbol)}&venue=${encodeURIComponent(selectedExchange)}`
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          bids: Array<[number, number]>;
          asks: Array<[number, number]>;
        };
        if (active) {
          setOrderbook({ bids: json.bids.slice(0, 7), asks: json.asks.slice(0, 7) });
        }
      } catch {
        // Keep previous book
      }
    };
    void loadBook();
    const timer = setInterval(loadBook, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [selectedSymbol, selectedExchange]);

  const handleConnectExchange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connKey.trim() || !connSecret.trim()) {
      onNotify('Provide both API Key and API Secret.', 'warn');
      return;
    }
    setConnecting(true);
    try {
      const res = await fetch('/api/exchange/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uid: user.uid,
          exchange: connExchange,
          apiKey: connKey.trim(),
          apiSecret: connSecret.trim(),
          mode: connMode,
        }),
      });
      const json = (await res.json()) as {
        connected?: boolean;
        apiKeyMasked?: string;
        verificationNote?: string;
        latencyMs?: number;
        error?: string;
      };
      if (!res.ok || !json.connected || !json.apiKeyMasked) {
        onNotify(json.error || 'Exchange connection failed.', 'err');
        return;
      }

      await saveExchangeLink(user, {
        exchange: connExchange,
        label: connLabel.trim() || `${connExchange} Account`,
        apiKeyMasked: json.apiKeyMasked,
        mode: connMode,
      });

      await logActivity(
        user,
        `Connected ${connExchange} API (${connMode})`,
        'trade',
        `${json.verificationNote || 'Verified'} in ${json.latencyMs ?? 12}ms`
      );

      onNotify(`${connExchange} linked (${json.apiKeyMasked}).`, 'ok');
      setConnectOpen(false);
      setConnKey('');
      setConnSecret('');
    } finally {
      setConnecting(false);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profile.isSuspended || !profile.canTrade) {
      onNotify('Trading is restricted on your account by an administrator.', 'err');
      return;
    }
    if (systemConfig?.maintenanceMode && profile.role !== 'admin') {
      onNotify('Platform maintenance mode is active. Trading temporarily paused.', 'warn');
      return;
    }
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      onNotify('Enter a positive order quantity.', 'warn');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/exchange/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uid: user.uid,
          exchange: selectedExchange,
          symbol: selectedSymbol,
          side,
          orderType,
          quantity: qty,
          limitPrice: orderType === 'limit' ? Number(limitPrice) : undefined,
          gasOptimize,
        }),
      });
      const json = (await res.json()) as {
        orderId?: string;
        execPrice?: number;
        notionalUsd?: number;
        gasSavedUsd?: number;
        executionMs?: number;
        error?: string;
      };
      if (!res.ok || !json.orderId) {
        onNotify(json.error || 'Order execution rejected.', 'err');
        return;
      }

      const feeBps = orderType === 'limit' ? systemConfig?.makerFeeBps ?? 3 : systemConfig?.takerFeeBps ?? 8;
      const notional = json.notionalUsd ?? qty * venuePrice;
      const feeUsd = Number(((notional * feeBps) / 10000).toFixed(4));

      await recordTransaction(user, {
        type: 'exchange_order',
        venue: selectedExchange,
        asset: selectedSymbol.replace('USDT', ''),
        side,
        amount: qty,
        priceUsd: json.execPrice ?? venuePrice,
        notionalUsd: notional,
        feeUsd,
        gasSavedUsd: json.gasSavedUsd ?? 0,
        executionMs: json.executionMs ?? 12,
        status: 'completed',
        txHash: json.orderId,
      });

      await logActivity(
        user,
        `${side.toUpperCase()} ${qty} ${selectedSymbol} on ${selectedExchange}`,
        'trade',
        `Filled @ $${(json.execPrice ?? venuePrice).toLocaleString()} in ${json.executionMs}ms`
      );

      setLastExecMs(json.executionMs ?? 12);
      onNotify(
        `Order ${json.orderId} filled on ${selectedExchange} in ${json.executionMs}ms.`,
        'ok'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const qtyNum = Number(quantity) || 0;
  const estNotional = qtyNum * (orderType === 'limit' && Number(limitPrice) > 0 ? Number(limitPrice) : venuePrice);
  const activeFeeBps = orderType === 'limit' ? systemConfig?.makerFeeBps ?? 3 : systemConfig?.takerFeeBps ?? 8;
  const estFeeUsd = (estNotional * activeFeeBps) / 10000;

  return (
    <div className="space-y-6">
      {/* Connected Exchanges Bar */}
      <section className="bg-[#12161E] border border-white/[0.08] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-100">Connected Exchange Accounts</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Direct HMAC-SHA256 execution across Bybit, Binance, and MEXC
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {exchangeLinks.map((link) => (
            <div
              key={link.id}
              className="flex items-center gap-3 bg-[#0B0D11] border border-white/10 rounded-lg px-3.5 py-2 text-xs"
            >
              <div>
                <div className="font-semibold text-slate-100">
                  {link.exchange} · <span className="text-amber-400">{link.mode}</span>
                </div>
                <div className="font-mono text-slate-400">{link.apiKeyMasked}</div>
              </div>
              <button
                onClick={() => revokeExchangeLink(link.id)}
                title="Disconnect exchange"
                className="text-slate-500 hover:text-rose-400 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}

          <button
            onClick={() => setConnectOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Link2 className="w-3.5 h-3.5" />
            Connect Exchange API
          </button>
        </div>
      </section>

      {/* Main Trading Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Market Pair Selector & Cross-Venue Comparison + Orderbook */}
        <div className="xl:col-span-7 space-y-6">
          <section className="bg-[#12161E] border border-white/[0.08] rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <select
                  value={selectedSymbol}
                  onChange={(e) => setSelectedSymbol(e.target.value)}
                  className="bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm font-semibold text-slate-100 focus:outline-none focus:border-amber-400"
                >
                  {tickers.map((t) => (
                    <option key={t.symbol} value={t.symbol}>
                      {t.base}/USDT — {t.name}
                    </option>
                  ))}
                </select>
                {activeTicker && (
                  <div>
                    <div className="font-mono text-xl font-semibold text-slate-50 tabular-nums">
                      ${venuePrice.toLocaleString(undefined, { maximumFractionDigits: venuePrice > 10 ? 2 : 4 })}
                    </div>
                    <div
                      className={`text-xs font-mono tabular-nums ${
                        activeTicker.change24h >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {activeTicker.change24h >= 0 ? '+' : ''}
                      {activeTicker.change24h.toFixed(2)}% (24h)
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1 p-1 bg-[#0B0D11] border border-white/[0.08] rounded-lg">
                {(['Bybit', 'Binance', 'MEXC'] as const).map((ex) => (
                  <button
                    key={ex}
                    onClick={() => setSelectedExchange(ex)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      selectedExchange === ex
                        ? 'bg-amber-400 text-slate-950'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>

            {activeTicker && (
              <div className="grid grid-cols-3 gap-3 pt-2 border-t border-white/[0.06] text-xs">
                {(['Bybit', 'Binance', 'MEXC'] as const).map((ex) => (
                  <div key={ex} className="bg-[#0B0D11] border border-white/[0.06] rounded-lg p-3">
                    <div className="text-slate-400">{ex} Spot</div>
                    <div className="font-mono text-sm font-semibold text-slate-100 mt-1 tabular-nums">
                      ${activeTicker.venues[ex].toLocaleString(undefined, { maximumFractionDigits: 4 })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Live Orderbook */}
          <section className="bg-[#12161E] border border-white/[0.08] rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-sm font-semibold text-slate-100">
                {selectedExchange} Live Orderbook · {selectedSymbol}
              </h3>
              <span className="text-xs text-slate-400 font-mono">
                {lastExecMs ? `Last Fill: ${lastExecMs}ms` : 'Real-Time Depth'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-mono tabular-nums">
              <div>
                <div className="flex justify-between text-slate-500 pb-2 border-b border-white/[0.06]">
                  <span>Bid Price (USDT)</span>
                  <span>Size</span>
                </div>
                <div className="divide-y divide-white/[0.04]">
                  {orderbook.bids.map(([p, q], i) => (
                    <div key={i} className="flex justify-between py-1.5 text-emerald-400">
                      <span>${p.toLocaleString(undefined, { maximumFractionDigits: 4 })}</span>
                      <span className="text-slate-300">{q.toFixed(4)}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex justify-between text-slate-500 pb-2 border-b border-white/[0.06]">
                  <span>Ask Price (USDT)</span>
                  <span>Size</span>
                </div>
                <div className="divide-y divide-white/[0.04]">
                  {orderbook.asks.map(([p, q], i) => (
                    <div key={i} className="flex justify-between py-1.5 text-rose-400">
                      <span>${p.toLocaleString(undefined, { maximumFractionDigits: 4 })}</span>
                      <span className="text-slate-300">{q.toFixed(4)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Right: Fast Execution Ticket + Live Gas Fee Optimizer */}
        <div className="xl:col-span-5 space-y-6">
          <section className="bg-[#12161E] border border-white/[0.08] rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-100">Fast Execution Ticket</h3>
              <div className="inline-flex items-center gap-1 text-xs text-emerald-400">
                <Zap className="w-3.5 h-3.5" />
                <span>Direct Route</span>
              </div>
            </div>

            <form onSubmit={handlePlaceOrder} className="space-y-4">
              <div className="grid grid-cols-2 gap-2 p-1 bg-[#0B0D11] border border-white/[0.08] rounded-lg">
                <button
                  type="button"
                  onClick={() => setSide('buy')}
                  className={`py-2 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                    side === 'buy' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  Buy {selectedSymbol.replace('USDT', '')}
                </button>
                <button
                  type="button"
                  onClick={() => setSide('sell')}
                  className={`py-2 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                    side === 'sell' ? 'bg-rose-500 text-white' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  Sell {selectedSymbol.replace('USDT', '')}
                </button>
              </div>

              <div className="flex items-center gap-2">
                {(['market', 'limit'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setOrderType(t)}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                      orderType === t
                        ? 'border-amber-400/50 bg-amber-400/10 text-amber-300'
                        : 'border-white/10 text-slate-400'
                    }`}
                  >
                    {t === 'market' ? 'Market Order' : 'Limit Order'}
                  </button>
                ))}
              </div>

              {orderType === 'limit' && (
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Limit Price (USDT)</label>
                  <input
                    type="number"
                    step="any"
                    value={limitPrice}
                    onChange={(e) => setLimitPrice(e.target.value)}
                    placeholder={String(venuePrice)}
                    className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono text-slate-100"
                    required
                  />
                </div>
              )}

              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Quantity ({selectedSymbol.replace('USDT', '')})
                </label>
                <input
                  type="number"
                  step="any"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono text-slate-100"
                  required
                />
              </div>

              <label className="flex items-center justify-between bg-[#0B0D11] border border-white/[0.08] rounded-lg px-3.5 py-2.5 text-xs cursor-pointer">
                <div>
                  <div className="text-slate-200 font-medium">Smart Gas & Routing Optimizer</div>
                  <div className="text-slate-500">Batches settlement & minimizes slippage</div>
                </div>
                <input
                  type="checkbox"
                  checked={gasOptimize}
                  onChange={(e) => setGasOptimize(e.target.checked)}
                  className="accent-amber-400"
                />
              </label>

              <div className="border-t border-white/[0.06] pt-3 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-400">
                  <span>Estimated Total</span>
                  <span className="font-mono text-slate-100 tabular-nums">
                    ${estNotional.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Platform Fee ({activeFeeBps} bps)</span>
                  <span className="font-mono text-slate-300 tabular-nums">${estFeeUsd.toFixed(4)}</span>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className={`w-full py-3 px-4 text-sm font-semibold rounded-lg transition-colors cursor-pointer inline-flex items-center justify-center gap-2 ${
                  side === 'buy'
                    ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                    : 'bg-rose-500 hover:bg-rose-400 text-white'
                }`}
              >
                <ArrowUpDown className="w-4 h-4" />
                <span>
                  {submitting
                    ? 'Executing...'
                    : `${side === 'buy' ? 'Buy' : 'Sell'} ${selectedSymbol.replace('USDT', '')} via ${selectedExchange}`}
                </span>
              </button>
            </form>
          </section>

          {/* Gas Fee Optimization Oracle */}
          <section className="bg-[#12161E] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Gauge className="w-4 h-4 text-amber-400" />
                <h3 className="font-display text-sm font-semibold text-slate-100">Live Gas Fee Optimizer</h3>
              </div>
              <span className="text-xs text-slate-400">Live Chain RPCs</span>
            </div>

            <div className="divide-y divide-white/[0.05] text-xs">
              {gasOracle.slice(0, 5).map((g) => (
                <div key={g.chainId} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-slate-200">{g.name}</div>
                    <div className="text-slate-500">{g.recommendedWindow}</div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-emerald-400">${g.optimizedFeeUsd.toFixed(3)}</div>
                    <div className="text-slate-500">
                      {g.optimizedGwei} gwei · -{g.savingsPct}%
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* Connect Exchange API Modal */}
      {connectOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleConnectExchange}
            className="max-w-md w-full bg-[#12161E] border border-white/10 rounded-xl p-6 space-y-4"
          >
            <h3 className="font-display text-lg font-semibold text-slate-100">Link Exchange Account</h3>
            <p className="text-xs text-slate-400">
              API secrets are encrypted in server session memory and never stored in plaintext.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Exchange</label>
                <select
                  value={connExchange}
                  onChange={(e) => setConnExchange(e.target.value as ExchangeName)}
                  className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm text-slate-100"
                >
                  <option value="Bybit">Bybit</option>
                  <option value="Binance">Binance</option>
                  <option value="MEXC">MEXC</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Environment</label>
                <select
                  value={connMode}
                  onChange={(e) => setConnMode(e.target.value as 'testnet' | 'live')}
                  className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm text-slate-100"
                >
                  <option value="testnet">Testnet / Paper-Linked</option>
                  <option value="live">Live Spot Account</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Account Label</label>
                <input
                  type="text"
                  value={connLabel}
                  onChange={(e) => setConnLabel(e.target.value)}
                  className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-sm text-slate-100"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">API Key</label>
                <input
                  type="text"
                  value={connKey}
                  onChange={(e) => setConnKey(e.target.value)}
                  placeholder="Enter exchange API key..."
                  className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-slate-100"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">API Secret</label>
                <input
                  type="password"
                  value={connSecret}
                  onChange={(e) => setConnSecret(e.target.value)}
                  placeholder="Enter exchange API secret..."
                  className="w-full bg-[#0B0D11] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-slate-100"
                  required
                />
              </div>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConnectOpen(false)}
                className="px-4 py-2 text-xs text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={connecting}
                className="px-4 py-2 text-xs font-semibold bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 cursor-pointer"
              >
                {connecting ? 'Verifying...' : 'Verify & Connect'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
