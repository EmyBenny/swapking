import { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  Wallet,
  ArrowLeftRight,
  Coins,
  Bot,
  History,
  Shield,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from './lib/firebase';
import {
  ensureUserProfile,
  logActivity,
  updateAlertStatus,
} from './lib/store';
import {
  ActivityLog,
  ChainGasInfo,
  ChainWallet,
  ExchangeLink,
  MarketTicker,
  NavSection,
  PriceAlert,
  SystemConfig,
  TradingStrategy,
  TransactionRecord,
  UserProfile,
} from './types';
import { AuthGate } from './components/AuthGate';
import { PortfolioVaultView } from './components/PortfolioVaultView';
import { TradeHubView } from './components/TradeHubView';
import { StakingView } from './components/StakingView';
import { StrategiesAlertsView } from './components/StrategiesAlertsView';
import { ActivityLedgerView } from './components/ActivityLedgerView';
import { AdminConsoleView } from './components/AdminConsoleView';

function sortByCreatedDesc<T extends { createdAt?: unknown }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const ta =
      a.createdAt && typeof a.createdAt === 'object' && 'toMillis' in a.createdAt
        ? (a.createdAt as { toMillis: () => number }).toMillis()
        : 0;
    const tb =
      b.createdAt && typeof b.createdAt === 'object' && 'toMillis' in b.createdAt
        ? (b.createdAt as { toMillis: () => number }).toMillis()
        : 0;
    return tb - ta;
  });
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [section, setSection] = useState<NavSection>('portfolio');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Live WebSocket market & gas state
  const [tickers, setTickers] = useState<MarketTicker[]>([]);
  const [gasOracle, setGasOracle] = useState<ChainGasInfo[]>([]);
  const [marketSource, setMarketSource] = useState<string>('Connecting...');

  // Firestore user & system collections
  const [systemConfig, setSystemConfig] = useState<SystemConfig | null>(null);
  const [wallets, setWallets] = useState<ChainWallet[]>([]);
  const [exchangeLinks, setExchangeLinks] = useState<ExchangeLink[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [strategies, setStrategies] = useState<TradingStrategy[]>([]);
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);

  // Toast notifications
  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'warn' | 'err' } | null>(null);
  const triggeredAlertsRef = useRef<Set<string>>(new Set());

  const notify = (msg: string, tone: 'ok' | 'warn' | 'err' = 'ok') => {
    setToast({ msg, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4500);
  };

  // Auth gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        try {
          const prof = await ensureUserProfile(nextUser);
          setProfile(prof);
        } catch (err) {
          console.error(err);
        }
      } else {
        setProfile(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Real-time WebSocket market feed + REST fallback bootstrap
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;

    const loadInitialSnapshot = async () => {
      try {
        const res = await fetch('/api/market/snapshot');
        if (res.ok) {
          const data = (await res.json()) as {
            tickers: MarketTicker[];
            gas: ChainGasInfo[];
            source: string;
          };
          if (data.tickers?.length) setTickers(data.tickers);
          if (data.gas?.length) setGasOracle(data.gas);
          if (data.source) setMarketSource(data.source);
        }
      } catch {
        // Ignore initial snapshot error; WS will populate
      }
    };

    const connectWs = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data as string) as {
            event: string;
            payload: Record<string, unknown>;
          };
          if (msg.event === 'market:init') {
            const p = msg.payload as {
              tickers?: MarketTicker[];
              gas?: ChainGasInfo[];
              source?: string;
            };
            if (p.tickers?.length) setTickers(p.tickers);
            if (p.gas?.length) setGasOracle(p.gas);
            if (p.source) setMarketSource(p.source);
          } else if (msg.event === 'market:tick') {
            const p = msg.payload as { tickers?: MarketTicker[]; source?: string };
            if (p.tickers?.length) setTickers(p.tickers);
            if (p.source) setMarketSource(p.source);
          } else if (msg.event === 'gas:update') {
            const p = msg.payload as { gas?: ChainGasInfo[] };
            if (p.gas?.length) setGasOracle(p.gas);
          }
        } catch {
          // Ignore malformed frame
        }
      };
      ws.onclose = () => {
        if (!closed) {
          reconnectTimer = setTimeout(connectWs, 3000);
        }
      };
    };

    void loadInitialSnapshot();
    connectWs();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, []);

  // Firestore real-time subscriptions (strictly gated on authReady && user)
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid) return;

    const unsubProfile = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as UserProfile);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`)
    );

    const unsubSys = onSnapshot(
      doc(db, 'systemConfig', 'global'),
      (snap) => {
        if (snap.exists()) {
          setSystemConfig(snap.data() as SystemConfig);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'systemConfig/global')
    );

    const unsubWallets = onSnapshot(
      query(collection(db, 'wallets'), where('ownerId', '==', uid), limit(25)),
      (snap) => {
        setWallets(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChainWallet, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'wallets')
    );

    const unsubExchanges = onSnapshot(
      query(collection(db, 'exchangeLinks'), where('ownerId', '==', uid), limit(25)),
      (snap) => {
        setExchangeLinks(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExchangeLink, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'exchangeLinks')
    );

    const unsubTx = onSnapshot(
      query(collection(db, 'transactions'), where('ownerId', '==', uid), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<TransactionRecord, 'id'>),
        }));
        setTransactions(sortByCreatedDesc(list));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'transactions')
    );

    const unsubStrategies = onSnapshot(
      query(collection(db, 'strategies'), where('ownerId', '==', uid), limit(50)),
      (snap) => {
        setStrategies(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TradingStrategy, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'strategies')
    );

    const unsubAlerts = onSnapshot(
      query(collection(db, 'alerts'), where('ownerId', '==', uid), limit(50)),
      (snap) => {
        setAlerts(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PriceAlert, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'alerts')
    );

    const unsubLogs = onSnapshot(
      query(collection(db, 'activityLogs'), where('actorUid', '==', uid), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ActivityLog, 'id'>),
        }));
        setActivityLogs(sortByCreatedDesc(list));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'activityLogs')
    );

    return () => {
      unsubProfile();
      unsubSys();
      unsubWallets();
      unsubExchanges();
      unsubTx();
      unsubStrategies();
      unsubAlerts();
      unsubLogs();
    };
  }, [authReady, uid]);

  // Evaluate real-time price alerts against live WebSocket market ticks
  useEffect(() => {
    if (!user || alerts.length === 0 || tickers.length === 0) return;

    for (const alert of alerts) {
      if (alert.status !== 'active' || triggeredAlertsRef.current.has(alert.id)) continue;
      const ticker = tickers.find((t) => t.symbol === alert.symbol);
      if (!ticker) continue;

      const hit =
        (alert.condition === 'above' && ticker.price >= alert.targetPrice) ||
        (alert.condition === 'below' && ticker.price <= alert.targetPrice);

      if (hit) {
        triggeredAlertsRef.current.add(alert.id);
        void updateAlertStatus(alert.id, 'triggered');
        void logActivity(
          user,
          `Price alert triggered: ${alert.symbol}`,
          'alert',
          `Crossed ${alert.condition} $${alert.targetPrice} (Live $${ticker.price})`
        );
        notify(
          `Alert triggered: ${alert.symbol} hit $${ticker.price.toLocaleString()} (${alert.condition} $${alert.targetPrice.toLocaleString()})`,
          'ok'
        );
      }
    }
  }, [tickers, alerts, user]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0B0D11] text-slate-300 flex items-center justify-center text-sm">
        Initializing BlackChair Workspace...
      </div>
    );
  }

  if (!user || !profile) {
    return <AuthGate />;
  }

  const navItems: Array<{ id: NavSection; label: string; icon: React.ReactNode }> = [
    { id: 'portfolio', label: 'Portfolio & Vault', icon: <Wallet className="w-4 h-4" /> },
    { id: 'trade', label: 'Exchange Trade', icon: <ArrowLeftRight className="w-4 h-4" /> },
    { id: 'staking', label: 'Staking Yield', icon: <Coins className="w-4 h-4" /> },
    { id: 'strategies', label: 'Strategies & Alerts', icon: <Bot className="w-4 h-4" /> },
    { id: 'activity', label: 'Activity & Ledger', icon: <History className="w-4 h-4" /> },
    ...(profile.role === 'admin'
      ? [{ id: 'admin' as NavSection, label: 'Admin Console', icon: <Shield className="w-4 h-4" /> }]
      : []),
  ];

  const activeTitle = navItems.find((n) => n.id === section)?.label || 'BlackChair';

  return (
    <div className="min-h-screen bg-[#0B0D11] text-slate-100 flex">
      {/* Sidebar Navigation (Desktop) */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col justify-between border-r border-white/[0.08] bg-[#0D1016] p-5">
        <div className="space-y-8">
          <div className="px-2">
            <span className="font-display text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap">
              BlackChair
            </span>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  section === item.id
                    ? 'bg-amber-400/12 text-amber-300'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="border-t border-white/[0.08] pt-4 space-y-3">
          <div className="px-2">
            <div className="text-xs font-medium text-slate-200 truncate">{profile.displayName}</div>
            <div className="text-xs text-slate-500 truncate">
              {profile.email} · {profile.role}
            </div>
          </div>
          <button
            onClick={() => signOut(auth)}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-400 hover:text-rose-400 rounded-lg hover:bg-white/[0.03] transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-black/70 flex">
          <div className="w-64 bg-[#0D1016] border-r border-white/10 p-5 flex flex-col justify-between">
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <span className="font-display text-lg font-bold text-slate-50">BlackChair</span>
                <button
                  onClick={() => setMobileMenuOpen(false)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="space-y-1">
                {navItems.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => {
                      setSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg ${
                      section === item.id
                        ? 'bg-amber-400/12 text-amber-300'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ))}
              </nav>
            </div>
            <button
              onClick={() => signOut(auth)}
              className="flex items-center gap-2 text-xs text-slate-400 hover:text-rose-400 py-2"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-8 bg-[#0B0D11]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-300 hover:text-white border border-white/10 rounded-lg"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm text-slate-400 truncate">
              <span className="text-slate-200 font-medium">BlackChair</span>
              <span className="mx-2 text-slate-600">/</span>
              <span>{activeTitle}</span>
            </div>
          </div>

          <div className="hidden md:flex items-center gap-6 text-xs font-mono tabular-nums text-slate-400">
            {tickers.slice(0, 3).map((t) => (
              <div key={t.symbol} className="whitespace-nowrap">
                <span className="text-slate-200">{t.base}</span>{' '}
                <span>${t.price.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
              </div>
            ))}
          </div>

          <div className="shrink-0">
            <button
              onClick={() => setSection('trade')}
              className="px-4 py-2 text-xs font-semibold bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              Quick Trade
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto space-y-6">
          {toast && (
            <div
              className={`px-4 py-3 rounded-lg border text-xs font-medium flex items-center justify-between gap-4 ${
                toast.tone === 'ok'
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                  : toast.tone === 'warn'
                  ? 'bg-amber-500/10 border-amber-500/25 text-amber-300'
                  : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
              }`}
            >
              <span>{toast.msg}</span>
              <button onClick={() => setToast(null)} className="text-slate-400 hover:text-white cursor-pointer">
                Dismiss
              </button>
            </div>
          )}

          {profile.isSuspended && (
            <div className="px-4 py-3 rounded-lg border bg-rose-500/10 border-rose-500/25 text-xs text-rose-300">
              Your account is currently suspended by an administrator. Trading, transfers, and strategy automation are disabled.
            </div>
          )}

          {section === 'portfolio' && (
            <PortfolioVaultView
              user={user}
              profile={profile}
              wallets={wallets}
              tickers={tickers}
              gasOracle={gasOracle}
              onNotify={notify}
            />
          )}

          {section === 'trade' && (
            <TradeHubView
              user={user}
              profile={profile}
              tickers={tickers}
              gasOracle={gasOracle}
              exchangeLinks={exchangeLinks}
              systemConfig={systemConfig}
              onNotify={notify}
            />
          )}

          {section === 'staking' && (
            <StakingView
              user={user}
              profile={profile}
              wallets={wallets}
              tickers={tickers}
              systemConfig={systemConfig}
              onNotify={notify}
            />
          )}

          {section === 'strategies' && (
            <StrategiesAlertsView
              user={user}
              profile={profile}
              tickers={tickers}
              strategies={strategies}
              alerts={alerts}
              onNotify={notify}
            />
          )}

          {section === 'activity' && (
            <ActivityLedgerView transactions={transactions} activityLogs={activityLogs} />
          )}

          {section === 'admin' && (
            <AdminConsoleView
              user={user}
              profile={profile}
              systemConfig={systemConfig}
              onNotify={notify}
            />
          )}
        </main>

        <footer className="px-6 py-4 border-t border-white/[0.06] text-xs text-slate-500 flex flex-wrap items-center justify-between gap-4">
          <span>BlackChair Non-Custodial Wallet & Exchange Terminal</span>
          <span>Live Price Feeds: {marketSource}</span>
        </footer>
      </div>
    </div>
  );
}
