import {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  increment,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  ActivityLog,
  ChainWallet,
  ExchangeLink,
  PriceAlert,
  SystemConfig,
  TradingStrategy,
  TransactionRecord,
  UserProfile,
} from '../types';
import { DerivedChainAccount } from './vaultCrypto';

export const BOOTSTRAP_ADMIN_EMAIL = 'uzorbenny51@gmail.com';

export function isBootstrapAdmin(user: User | null): boolean {
  return Boolean(user?.email === BOOTSTRAP_ADMIN_EMAIL && user?.emailVerified);
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const userRef = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(userRef);
    const adminBootstrap = isBootstrapAdmin(user);

    if (snap.exists()) {
      const data = snap.data() as UserProfile;
      // If bootstrapped admin exists as trader, ensure admin record exists
      if (adminBootstrap) {
        const adminRef = doc(db, 'admins', user.uid);
        const adminSnap = await getDoc(adminRef);
        if (!adminSnap.exists()) {
          await setDoc(adminRef, {
            uid: user.uid,
            email: (user.email || BOOTSTRAP_ADMIN_EMAIL).slice(0, 254),
            grantedBy: 'system_bootstrap',
            createdAt: serverTimestamp(),
          });
        }
        if (data.role !== 'admin') {
          await updateDoc(userRef, { role: 'admin', updatedAt: serverTimestamp() });
          data.role = 'admin';
        }
      }
      return data;
    }

    const newProfile: UserProfile = {
      uid: user.uid,
      email: (user.email || 'user@blackchair.app').slice(0, 254),
      displayName: (user.displayName || user.email?.split('@')[0] || 'BlackChair User').slice(0, 100),
      role: adminBootstrap ? 'admin' : 'trader',
      canTrade: true,
      canStake: true,
      canAutomate: true,
      isSuspended: false,
      biometricEnabled: false,
      backupVerified: false,
      totalVolumeUsd: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(userRef, newProfile);

    if (adminBootstrap) {
      await setDoc(doc(db, 'admins', user.uid), {
        uid: user.uid,
        email: newProfile.email,
        grantedBy: 'system_bootstrap',
        createdAt: serverTimestamp(),
      });
      await ensureSystemConfig(user.uid);
    }

    await logActivity(user, 'User session initialized', 'auth', 'Signed in via verified Google identity.');
    return newProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }
}

export async function ensureSystemConfig(actorUid: string): Promise<SystemConfig> {
  const cfgRef = doc(db, 'systemConfig', 'global');
  try {
    const snap = await getDoc(cfgRef);
    if (snap.exists()) {
      return snap.data() as SystemConfig;
    }
    const defaults: SystemConfig = {
      takerFeeBps: 8,
      makerFeeBps: 3,
      stakingFeeBps: 250,
      gasOptimizationEnabled: true,
      maxDailyWithdrawalUsd: 250000,
      maintenanceMode: false,
      updatedBy: actorUid.slice(0, 128),
      updatedAt: serverTimestamp(),
    };
    await setDoc(cfgRef, defaults);
    return defaults;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'systemConfig/global');
  }
}

export async function logActivity(
  user: User,
  action: string,
  category: ActivityLog['category'],
  detail: string
): Promise<void> {
  try {
    await addDoc(collection(db, 'activityLogs'), {
      actorUid: user.uid,
      actorEmail: (user.email || 'unknown@blackchair.app').slice(0, 254),
      action: action.slice(0, 80),
      category,
      detail: detail.slice(0, 240),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'activityLogs');
  }
}

export async function syncDerivedWalletsToFirestore(
  user: User,
  accounts: DerivedChainAccount[]
): Promise<void> {
  try {
    const existingSnap = await getDocs(
      query(collection(db, 'wallets'), where('ownerId', '==', user.uid), limit(20))
    );
    const existingByChain = new Map<string, { id: string; data: ChainWallet }>();
    existingSnap.forEach((d) => {
      const data = d.data() as ChainWallet;
      existingByChain.set(data.chainId, { id: d.id, data });
    });

    for (const acc of accounts) {
      const found = existingByChain.get(acc.chainId);
      if (found) {
        if (found.data.address !== acc.address) {
          await updateDoc(doc(db, 'wallets', found.id), {
            address: acc.address.slice(0, 128),
            updatedAt: serverTimestamp(),
          });
        }
      } else {
        await addDoc(collection(db, 'wallets'), {
          ownerId: user.uid,
          chainId: acc.chainId,
          chainName: acc.chainName.slice(0, 40),
          symbol: acc.symbol.slice(0, 16),
          address: acc.address.slice(0, 128),
          derivationPath: acc.derivationPath.slice(0, 64),
          balance: 0,
          stakedAmount: 0,
          pendingRewards: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'wallets');
  }
}

export async function updateWalletBalances(
  walletId: string,
  patch: Partial<Pick<ChainWallet, 'balance' | 'stakedAmount' | 'pendingRewards'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'wallets', walletId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `wallets/${walletId}`);
  }
}

export async function recordTransaction(
  user: User,
  tx: Omit<TransactionRecord, 'id' | 'ownerId' | 'ownerEmail' | 'createdAt'>
): Promise<void> {
  try {
    await addDoc(collection(db, 'transactions'), {
      ownerId: user.uid,
      ownerEmail: (user.email || 'unknown@blackchair.app').slice(0, 254),
      type: tx.type,
      venue: tx.venue.slice(0, 32),
      asset: tx.asset.slice(0, 24),
      side: tx.side,
      amount: Math.max(0, Number(tx.amount)),
      priceUsd: Math.max(0, Number(tx.priceUsd)),
      notionalUsd: Math.max(0, Number(tx.notionalUsd)),
      feeUsd: Math.max(0, Number(tx.feeUsd)),
      gasSavedUsd: Math.max(0, Number(tx.gasSavedUsd)),
      executionMs: Math.max(0, Number(tx.executionMs)),
      status: tx.status,
      txHash: tx.txHash.slice(0, 128),
      createdAt: serverTimestamp(),
    });

    if (tx.notionalUsd > 0) {
      await updateDoc(doc(db, 'users', user.uid), {
        totalVolumeUsd: increment(Number(tx.notionalUsd.toFixed(2))),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'transactions');
  }
}

export async function saveExchangeLink(
  user: User,
  payload: Pick<ExchangeLink, 'exchange' | 'label' | 'apiKeyMasked' | 'mode'>
): Promise<void> {
  try {
    await addDoc(collection(db, 'exchangeLinks'), {
      ownerId: user.uid,
      exchange: payload.exchange,
      label: payload.label.slice(0, 64),
      apiKeyMasked: payload.apiKeyMasked.slice(0, 40),
      mode: payload.mode,
      status: 'connected',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'exchangeLinks');
  }
}

export async function revokeExchangeLink(linkId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'exchangeLinks', linkId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `exchangeLinks/${linkId}`);
  }
}

export async function createStrategy(
  user: User,
  payload: Pick<TradingStrategy, 'name' | 'kind' | 'exchange' | 'pair' | 'allocationUsd' | 'targetParam'>
): Promise<void> {
  try {
    await addDoc(collection(db, 'strategies'), {
      ownerId: user.uid,
      name: payload.name.slice(0, 80),
      kind: payload.kind,
      exchange: payload.exchange,
      pair: payload.pair.slice(0, 24),
      allocationUsd: Math.max(10, Number(payload.allocationUsd)),
      targetParam: payload.targetParam.slice(0, 120),
      status: 'active',
      totalTrades: 0,
      realizedPnlUsd: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'strategies');
  }
}

export async function updateStrategy(
  strategyId: string,
  patch: Partial<Pick<TradingStrategy, 'status' | 'totalTrades' | 'realizedPnlUsd' | 'allocationUsd'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'strategies', strategyId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `strategies/${strategyId}`);
  }
}

export async function deleteStrategy(strategyId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'strategies', strategyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `strategies/${strategyId}`);
  }
}

export async function createPriceAlert(
  user: User,
  payload: Pick<PriceAlert, 'symbol' | 'condition' | 'targetPrice'>
): Promise<void> {
  try {
    await addDoc(collection(db, 'alerts'), {
      ownerId: user.uid,
      symbol: payload.symbol.slice(0, 24),
      condition: payload.condition,
      targetPrice: Math.max(0.0001, Number(payload.targetPrice)),
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'alerts');
  }
}

export async function updateAlertStatus(alertId: string, status: PriceAlert['status']): Promise<void> {
  try {
    await updateDoc(doc(db, 'alerts', alertId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `alerts/${alertId}`);
  }
}

export async function deleteAlert(alertId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'alerts', alertId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `alerts/${alertId}`);
  }
}

export async function updateUserSecurityFlags(
  uid: string,
  patch: Partial<Pick<UserProfile, 'biometricEnabled' | 'backupVerified' | 'displayName'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function adminUpdateUserPermissions(
  adminUser: User,
  targetUid: string,
  patch: Partial<Pick<UserProfile, 'role' | 'canTrade' | 'canStake' | 'canAutomate' | 'isSuspended'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
    if (patch.role === 'admin') {
      const targetSnap = await getDoc(doc(db, 'users', targetUid));
      const email = (targetSnap.data()?.email as string) || 'admin@blackchair.app';
      await setDoc(doc(db, 'admins', targetUid), {
        uid: targetUid,
        email: email.slice(0, 254),
        grantedBy: adminUser.uid,
        createdAt: serverTimestamp(),
      });
    } else if (patch.role) {
      await deleteDoc(doc(db, 'admins', targetUid)).catch(() => undefined);
    }
    await logActivity(adminUser, 'Updated user permissions', 'admin', `Modified access controls for ${targetUid}.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function adminUpdateSystemConfig(
  adminUser: User,
  cfg: Omit<SystemConfig, 'updatedBy' | 'updatedAt'>
): Promise<void> {
  try {
    await setDoc(
      doc(db, 'systemConfig', 'global'),
      {
        takerFeeBps: Math.min(500, Math.max(0, Number(cfg.takerFeeBps))),
        makerFeeBps: Math.min(500, Math.max(0, Number(cfg.makerFeeBps))),
        stakingFeeBps: Math.min(1000, Math.max(0, Number(cfg.stakingFeeBps))),
        gasOptimizationEnabled: Boolean(cfg.gasOptimizationEnabled),
        maxDailyWithdrawalUsd: Math.min(100000000, Math.max(0, Number(cfg.maxDailyWithdrawalUsd))),
        maintenanceMode: Boolean(cfg.maintenanceMode),
        updatedBy: adminUser.uid,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await logActivity(
      adminUser,
      'Updated system fee schedule',
      'admin',
      `Taker ${cfg.takerFeeBps} bps / Maker ${cfg.makerFeeBps} bps / Staking ${cfg.stakingFeeBps} bps`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'systemConfig/global');
  }
}

export async function fetchAdminDatasets(): Promise<{
  users: UserProfile[];
  transactions: TransactionRecord[];
  logs: ActivityLog[];
}> {
  try {
    const [usersSnap, txSnap, logsSnap] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(100))),
      getDocs(query(collection(db, 'transactions'), orderBy('createdAt', 'desc'), limit(100))),
      getDocs(query(collection(db, 'activityLogs'), orderBy('createdAt', 'desc'), limit(100))),
    ]);

    return {
      users: usersSnap.docs.map((d) => d.data() as UserProfile),
      transactions: txSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TransactionRecord, 'id'>) })),
      logs: logsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityLog, 'id'>) })),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admin_datasets');
  }
}
