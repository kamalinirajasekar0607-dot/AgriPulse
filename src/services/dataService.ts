import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromCache,
  getDocFromServer,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  type Unsubscribe,
  updateDoc,
  where,
} from 'firebase/firestore';
import { isAdminUser, isAuthorizedFirebaseAdmin } from '../config/admin';
import {
  buildSeedLots,
  buildSeedNotifications,
  buildSeedOrders,
  DEMO_USERS,
} from '../data/demoSeed';
import {
  auth,
  db,
  googleProvider,
  isFirebaseConfigured,
} from '../firebase';
import {
  BuyerNotification,
  BuyerPreferences,
  FarmerNotification,
  HarvestLot,
  HarvestOrder,
  OrderStatus,
  UserProfile,
} from '../types/domain';

const STORAGE_KEYS = {
  USERS: 'agripulse_demo_users_v1',
  LOTS: 'agripulse_demo_lots_v1',
  NOTIFICATIONS: 'agripulse_demo_notifications_v1',
  FARMER_NOTIFICATIONS: 'agripulse_demo_farmer_notifications_v1',
  ORDERS: 'agripulse_demo_orders_v1',
  SESSION_USER_ID: 'agripulse_demo_session_uid_v1',
};

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorage<T>(key: string, data: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // Ignore quota errors in restricted browser modes
  }
}

function stripUndefinedForFirestore<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedForFirestore(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedForFirestore(v);
      }
    }
    return out as T;
  }
  return value;
}

export function dedupeBuyerNotifications(
  items: BuyerNotification[]
): BuyerNotification[] {
  const byComposite = new Map<string, BuyerNotification>();
  const sorted = [...items].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
  for (const n of sorted) {
    const key = `${n.buyerId}::${n.lotId}`;
    const existing = byComposite.get(key);
    if (!existing) {
      byComposite.set(key, n);
    } else if (existing.read && !n.read) {
      // Preserve unread status if either duplicate is unread
      byComposite.set(key, { ...existing, read: false });
    }
  }
  return Array.from(byComposite.values());
}

export function dedupeFarmerNotifications(
  items: FarmerNotification[]
): FarmerNotification[] {
  const byId = new Map<string, FarmerNotification>();
  const sorted = [...items].sort((a, b) =>
    (b.createdAt || '').localeCompare(a.createdAt || '')
  );
  for (const n of sorted) {
    if (!n.id) continue;
    if (!byId.has(n.id)) {
      byId.set(n.id, n);
    }
  }
  return Array.from(byId.values());
}

export function sortOrdersNewestFirst(items: HarvestOrder[]): HarvestOrder[] {
  const byId = new Map<string, HarvestOrder>();
  for (const ord of items) {
    if (!ord.id) continue;
    byId.set(ord.id, ord);
  }
  return Array.from(byId.values()).sort((a, b) =>
    (b.createdAt || '').localeCompare(a.createdAt || '')
  );
}

export function sortLotsNewestFirst(items: HarvestLot[]): HarvestLot[] {
  const byId = new Map<string, HarvestLot>();
  for (const lot of items) {
    if (!lot.id) continue;
    byId.set(lot.id, lot);
  }
  return Array.from(byId.values()).sort((a, b) =>
    (b.createdAt || '').localeCompare(a.createdAt || '')
  );
}

export interface WorkspaceSnapshot {
  users: UserProfile[];
  lots: HarvestLot[];
  notifications: BuyerNotification[];
  farmerNotifications: FarmerNotification[];
  orders: HarvestOrder[];
}

export const EMPTY_SNAPSHOT: WorkspaceSnapshot = {
  users: [],
  lots: [],
  notifications: [],
  farmerNotifications: [],
  orders: [],
};

export function loadDemoSnapshot(): WorkspaceSnapshot {
  const users = readStorage<UserProfile[]>(STORAGE_KEYS.USERS, DEMO_USERS);
  const lots = readStorage<HarvestLot[]>(STORAGE_KEYS.LOTS, buildSeedLots());
  const rawNotifications = readStorage<BuyerNotification[]>(
    STORAGE_KEYS.NOTIFICATIONS,
    buildSeedNotifications()
  );
  const notifications = dedupeBuyerNotifications(rawNotifications);
  const farmerNotifications = readStorage<FarmerNotification[]>(
    STORAGE_KEYS.FARMER_NOTIFICATIONS,
    []
  );
  const orders = readStorage<HarvestOrder[]>(
    STORAGE_KEYS.ORDERS,
    buildSeedOrders()
  );

  // Ensure initial seed is persisted on first visit
  if (!localStorage.getItem(STORAGE_KEYS.USERS)) writeStorage(STORAGE_KEYS.USERS, users);
  if (!localStorage.getItem(STORAGE_KEYS.LOTS)) writeStorage(STORAGE_KEYS.LOTS, lots);
  if (!localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS)) {
    writeStorage(STORAGE_KEYS.NOTIFICATIONS, notifications);
  }
  if (!localStorage.getItem(STORAGE_KEYS.ORDERS)) writeStorage(STORAGE_KEYS.ORDERS, orders);

  return { users, lots, notifications, farmerNotifications, orders };
}

export function saveDemoSnapshot(snapshot: WorkspaceSnapshot): void {
  writeStorage(STORAGE_KEYS.USERS, snapshot.users);
  writeStorage(STORAGE_KEYS.LOTS, snapshot.lots);
  writeStorage(STORAGE_KEYS.NOTIFICATIONS, snapshot.notifications);
  writeStorage(STORAGE_KEYS.FARMER_NOTIFICATIONS, snapshot.farmerNotifications);
  writeStorage(STORAGE_KEYS.ORDERS, snapshot.orders);
}

export function resetDemoStorage(): WorkspaceSnapshot {
  const fresh: WorkspaceSnapshot = {
    users: DEMO_USERS,
    lots: buildSeedLots(),
    notifications: buildSeedNotifications(),
    farmerNotifications: [],
    orders: buildSeedOrders(),
  };
  saveDemoSnapshot(fresh);
  return fresh;
}

export function getSavedDemoSessionUserId(): string | null {
  return localStorage.getItem(STORAGE_KEYS.SESSION_USER_ID);
}

export function setSavedDemoSessionUserId(userId: string | null): void {
  if (userId) {
    localStorage.setItem(STORAGE_KEYS.SESSION_USER_ID, userId);
  } else {
    localStorage.removeItem(STORAGE_KEYS.SESSION_USER_ID);
  }
}

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  timeoutMessage: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(timeoutMessage)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

function formatAuthError(err: unknown): Error {
  if (!(err instanceof Error)) {
    return new Error('Authentication failed. Please try again.');
  }
  const msg = err.message || '';
  if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password') || msg.includes('auth/user-not-found')) {
    return new Error('Invalid email or password. Please check your credentials and try again.');
  }
  if (msg.includes('auth/email-already-in-use')) {
    return new Error('An account with this email already exists. Please sign in instead.');
  }
  if (msg.includes('auth/too-many-requests')) {
    return new Error('Too many attempts. Please wait a moment and try again.');
  }
  if (msg.includes('auth/network-request-failed')) {
    return new Error('Network error while contacting authentication service. Please check your connection.');
  }
  if (msg.includes('auth/popup-closed-by-user')) {
    return new Error('Google sign-in popup was closed before completing.');
  }
  return err;
}

export async function fetchOrdersForUser(
  user: UserProfile | null
): Promise<HarvestOrder[]> {
  if (!user) return [];
  if (!isFirebaseConfigured || !db) {
    return sortOrdersNewestFirst(loadDemoSnapshot().orders);
  }

  const ordersQuery = isAdminUser(user, true)
    ? collection(db, 'orders')
    : user.role === 'farmer'
    ? query(collection(db, 'orders'), where('farmerId', '==', user.id))
    : user.role === 'buyer'
    ? query(collection(db, 'orders'), where('buyerId', '==', user.id))
    : null;

  if (!ordersQuery) return [];

  const snap = await withTimeout(
    getDocs(ordersQuery),
    8000,
    'Loading orders timed out. Please retry.'
  );
  return sortOrdersNewestFirst(snap.docs.map((d) => d.data() as HarvestOrder));
}

export function subscribeOrdersForUser(
  user: UserProfile,
  onOrders: (
    orders: HarvestOrder[],
    meta: { fromCache: boolean; empty: boolean }
  ) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!isFirebaseConfigured || !db) {
    return () => undefined;
  }

  const ordersQuery = isAdminUser(user, true)
    ? collection(db, 'orders')
    : user.role === 'farmer'
    ? query(collection(db, 'orders'), where('farmerId', '==', user.id))
    : user.role === 'buyer'
    ? query(collection(db, 'orders'), where('buyerId', '==', user.id))
    : null;

  if (!ordersQuery) {
    return () => undefined;
  }

  return onSnapshot(
    ordersQuery,
    (snap) => {
      onOrders(
        sortOrdersNewestFirst(snap.docs.map((d) => d.data() as HarvestOrder)),
        { fromCache: snap.metadata.fromCache, empty: snap.empty }
      );
    },
    (err) => {
      onError?.(err);
    }
  );
}

export function subscribeHarvestLotsForUser(
  user: UserProfile,
  onLots: (
    lots: HarvestLot[],
    meta: { fromCache: boolean; empty: boolean }
  ) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!isFirebaseConfigured || !db) {
    return () => undefined;
  }

  const lotsQuery =
    isAdminUser(user, true) || user.role === 'buyer'
      ? collection(db, 'harvestLots')
      : user.role === 'farmer'
      ? query(collection(db, 'harvestLots'), where('farmerId', '==', user.id))
      : null;

  if (!lotsQuery) {
    return () => undefined;
  }

  return onSnapshot(
    lotsQuery,
    (snap) => {
      onLots(
        sortLotsNewestFirst(snap.docs.map((d) => d.data() as HarvestLot)),
        { fromCache: snap.metadata.fromCache, empty: snap.empty }
      );
    },
    (err) => {
      onError?.(err);
    }
  );
}

export function subscribeNotificationsForUser(
  user: UserProfile,
  callbacks: {
    onBuyerNotifications?: (items: BuyerNotification[]) => void;
    onFarmerNotifications?: (items: FarmerNotification[]) => void;
  }
): Unsubscribe {
  if (!isFirebaseConfigured || !db) {
    return () => undefined;
  }

  const unsubs: Unsubscribe[] = [];

  if (isAdminUser(user, true)) {
    if (callbacks.onBuyerNotifications) {
      unsubs.push(
        onSnapshot(
          collection(db, 'notifications'),
          (snap) => {
            callbacks.onBuyerNotifications?.(
              dedupeBuyerNotifications(
                snap.docs.map((d) => d.data() as BuyerNotification)
              )
            );
          },
          () => undefined
        )
      );
    }
    if (callbacks.onFarmerNotifications) {
      unsubs.push(
        onSnapshot(
          collection(db, 'farmerNotifications'),
          (snap) => {
            callbacks.onFarmerNotifications?.(
              dedupeFarmerNotifications(
                snap.docs.map((d) => d.data() as FarmerNotification)
              )
            );
          },
          () => undefined
        )
      );
    }
  } else if (user.role === 'buyer' && callbacks.onBuyerNotifications) {
    const q = query(
      collection(db, 'notifications'),
      where('buyerId', '==', user.id)
    );
    unsubs.push(
      onSnapshot(
        q,
        (snap) => {
          callbacks.onBuyerNotifications?.(
            dedupeBuyerNotifications(
              snap.docs.map((d) => d.data() as BuyerNotification)
            )
          );
        },
        () => undefined
      )
    );
  } else if (user.role === 'farmer' && callbacks.onFarmerNotifications) {
    const q = query(
      collection(db, 'farmerNotifications'),
      where('farmerId', '==', user.id)
    );
    unsubs.push(
      onSnapshot(
        q,
        (snap) => {
          callbacks.onFarmerNotifications?.(
            dedupeFarmerNotifications(
              snap.docs.map((d) => d.data() as FarmerNotification)
            )
          );
        },
        () => undefined
      )
    );
  }

  return () => {
    for (const unsub of unsubs) {
      try {
        unsub();
      } catch {
        // Ignore cleanup errors
      }
    }
  };
}

export interface NonOrderWorkspaceResult {
  data: Omit<WorkspaceSnapshot, 'orders'>;
  status: {
    usersOk: boolean;
    lotsOk: boolean;
    notificationsOk: boolean;
    farmerNotificationsOk: boolean;
    error: string | null;
  };
}

function getRejectedReasonMessage(
  res: PromiseSettledResult<unknown>,
  fallback: string
): string | null {
  if (res.status !== 'rejected') return null;
  return res.reason instanceof Error && res.reason.message
    ? res.reason.message
    : fallback;
}

export async function loadWorkspaceNonOrderDataWithStatus(
  user: UserProfile | null
): Promise<NonOrderWorkspaceResult> {
  if (!isFirebaseConfigured || !db) {
    const local = loadDemoSnapshot();
    return {
      data: {
        users: local.users,
        lots: sortLotsNewestFirst(local.lots),
        notifications: local.notifications,
        farmerNotifications: local.farmerNotifications,
      },
      status: {
        usersOk: true,
        lotsOk: true,
        notificationsOk: true,
        farmerNotificationsOk: true,
        error: null,
      },
    };
  }

  if (!user) {
    return {
      data: {
        users: [],
        lots: [],
        notifications: [],
        farmerNotifications: [],
      },
      status: {
        usersOk: false,
        lotsOk: false,
        notificationsOk: false,
        farmerNotificationsOk: false,
        error: null,
      },
    };
  }

  if (isAdminUser(user, true)) {
    const [usersRes, lotsRes, notifRes, farmerNotifRes] = await Promise.allSettled([
      withTimeout(getDocs(collection(db, 'users')), 15000, 'Loading users timed out.'),
      withTimeout(getDocs(collection(db, 'harvestLots')), 22000, 'Loading lots timed out.'),
      withTimeout(getDocs(collection(db, 'notifications')), 15000, 'Loading alerts timed out.'),
      withTimeout(getDocs(collection(db, 'farmerNotifications')), 15000, 'Loading farmer alerts timed out.'),
    ]);

    return {
      data: {
        users:
          usersRes.status === 'fulfilled'
            ? usersRes.value.docs.map((d) => d.data() as UserProfile)
            : [user],
        lots:
          lotsRes.status === 'fulfilled'
            ? sortLotsNewestFirst(
                lotsRes.value.docs.map((d) => d.data() as HarvestLot)
              )
            : [],
        notifications:
          notifRes.status === 'fulfilled'
            ? dedupeBuyerNotifications(
                notifRes.value.docs.map((d) => d.data() as BuyerNotification)
              )
            : [],
        farmerNotifications:
          farmerNotifRes.status === 'fulfilled'
            ? dedupeFarmerNotifications(
                farmerNotifRes.value.docs.map((d) => d.data() as FarmerNotification)
              )
            : [],
      },
      status: {
        usersOk: usersRes.status === 'fulfilled',
        lotsOk: lotsRes.status === 'fulfilled',
        notificationsOk: notifRes.status === 'fulfilled',
        farmerNotificationsOk: farmerNotifRes.status === 'fulfilled',
        error: getRejectedReasonMessage(lotsRes, 'Could not load harvest lots.'),
      },
    };
  }

  if (user.role === 'farmer') {
    const [buyersRes, lotsRes, farmerNotifRes] = await Promise.allSettled([
      withTimeout(
        getDocs(query(collection(db, 'users'), where('role', '==', 'buyer'))),
        15000,
        'Loading buyers timed out.'
      ),
      withTimeout(
        getDocs(query(collection(db, 'harvestLots'), where('farmerId', '==', user.id))),
        22000,
        'Loading harvests timed out.'
      ),
      withTimeout(
        getDocs(query(collection(db, 'farmerNotifications'), where('farmerId', '==', user.id))),
        12000,
        'Loading farmer alerts timed out.'
      ),
    ]);

    const buyers =
      buyersRes.status === 'fulfilled'
        ? buyersRes.value.docs.map((d) => d.data() as UserProfile)
        : [];

    return {
      data: {
        users: [user, ...buyers.filter((b) => b.id !== user.id)],
        lots:
          lotsRes.status === 'fulfilled'
            ? sortLotsNewestFirst(
                lotsRes.value.docs.map((d) => d.data() as HarvestLot)
              )
            : [],
        notifications: [],
        farmerNotifications:
          farmerNotifRes.status === 'fulfilled'
            ? dedupeFarmerNotifications(
                farmerNotifRes.value.docs.map((d) => d.data() as FarmerNotification)
              )
            : [],
      },
      status: {
        usersOk: buyersRes.status === 'fulfilled',
        lotsOk: lotsRes.status === 'fulfilled',
        notificationsOk: true,
        farmerNotificationsOk: farmerNotifRes.status === 'fulfilled',
        error: getRejectedReasonMessage(lotsRes, 'Could not load your harvests.'),
      },
    };
  }

  if (user.role === 'buyer') {
    const [lotsRes, notifRes] = await Promise.allSettled([
      withTimeout(
        getDocs(collection(db, 'harvestLots')),
        22000,
        'Loading marketplace harvests timed out.'
      ),
      withTimeout(
        getDocs(query(collection(db, 'notifications'), where('buyerId', '==', user.id))),
        12000,
        'Loading alerts timed out.'
      ),
    ]);

    return {
      data: {
        users: [user],
        lots:
          lotsRes.status === 'fulfilled'
            ? sortLotsNewestFirst(
                lotsRes.value.docs.map((d) => d.data() as HarvestLot)
              )
            : [],
        notifications:
          notifRes.status === 'fulfilled'
            ? dedupeBuyerNotifications(
                notifRes.value.docs.map((d) => d.data() as BuyerNotification)
              )
            : [],
        farmerNotifications: [],
      },
      status: {
        usersOk: true,
        lotsOk: lotsRes.status === 'fulfilled',
        notificationsOk: notifRes.status === 'fulfilled',
        farmerNotificationsOk: true,
        error: getRejectedReasonMessage(lotsRes, 'Could not load marketplace harvests.'),
      },
    };
  }

  return {
    data: {
      users: [],
      lots: [],
      notifications: [],
      farmerNotifications: [],
    },
    status: {
      usersOk: false,
      lotsOk: false,
      notificationsOk: false,
      farmerNotificationsOk: false,
      error: null,
    },
  };
}

export async function loadWorkspaceNonOrderDataForUser(
  user: UserProfile | null
): Promise<Omit<WorkspaceSnapshot, 'orders'>> {
  const res = await loadWorkspaceNonOrderDataWithStatus(user);
  return res.data;
}

export async function loadFirebaseSnapshotForUser(
  user: UserProfile | null
): Promise<WorkspaceSnapshot> {
  if (!isFirebaseConfigured || !db) {
    return loadDemoSnapshot();
  }
  if (!user) {
    return EMPTY_SNAPSHOT;
  }

  const [ordersRes, restRes] = await Promise.allSettled([
    fetchOrdersForUser(user),
    loadWorkspaceNonOrderDataForUser(user),
  ]);

  const rest =
    restRes.status === 'fulfilled'
      ? restRes.value
      : { users: [user], lots: [], notifications: [], farmerNotifications: [] };

  return {
    ...rest,
    orders: ordersRes.status === 'fulfilled' ? ordersRes.value : [],
  };
}

export async function fetchBuyersForMatching(
  fallbackUsers: UserProfile[]
): Promise<UserProfile[]> {
  if (!isFirebaseConfigured || !db) {
    return fallbackUsers.filter((u) => u.role === 'buyer');
  }
  try {
    const buyersSnap = await withTimeout(
      getDocs(query(collection(db, 'users'), where('role', '==', 'buyer'))),
      6000,
      'Fetching buyers timed out.'
    );
    const liveBuyers = buyersSnap.docs.map((d) => d.data() as UserProfile);
    return liveBuyers.length > 0
      ? liveBuyers
      : fallbackUsers.filter((u) => u.role === 'buyer');
  } catch {
    return fallbackUsers.filter((u) => u.role === 'buyer');
  }
}

export async function registerAccount(
  profileInput: Omit<UserProfile, 'id' | 'createdAt'>,
  password: string
): Promise<UserProfile> {
  if (profileInput.role !== 'farmer' && profileInput.role !== 'buyer') {
    throw new Error('Registration only supports Farmer or Buyer roles.');
  }

  const createdAt = new Date().toISOString();
  const sanitizedInput: Omit<UserProfile, 'id' | 'createdAt'> = {
    name: profileInput.name.trim(),
    email: profileInput.email.trim(),
    role: profileInput.role,
    phone: profileInput.phone.trim(),
    location: profileInput.location.trim(),
    organizationName: profileInput.organizationName?.trim() ?? '',
    ...(profileInput.role === 'buyer' && profileInput.buyerPreferences
      ? { buyerPreferences: profileInput.buyerPreferences }
      : {}),
  };

  if (isFirebaseConfigured && auth && db) {
    try {
      const cred = await withTimeout(
        createUserWithEmailAndPassword(auth, sanitizedInput.email, password),
        15000,
        'Account creation timed out. Please check your connection and try again.'
      );
      const profile: UserProfile = {
        ...sanitizedInput,
        id: cred.user.uid,
        verified: true,
        createdAt,
      };
      await withTimeout(
        setDoc(
          doc(db, 'users', profile.id),
          stripUndefinedForFirestore(profile)
        ),
        10000,
        'Saving your profile timed out. Please try again.'
      );
      return profile;
    } catch (err) {
      throw formatAuthError(err);
    }
  }

  // Demo Mode registration
  const snapshot = loadDemoSnapshot();
  const exists = snapshot.users.some(
    (u) => u.email.toLowerCase() === sanitizedInput.email.toLowerCase()
  );
  if (exists) {
    throw new Error('An account with this email already exists in Demo Mode.');
  }

  const profile: UserProfile = {
    ...sanitizedInput,
    id: `${sanitizedInput.role}-${Date.now()}`,
    verified: true,
    createdAt,
  };
  return profile;
}

const inFlightProfileResolutions = new Map<
  string,
  Promise<UserProfile | null>
>();

async function readCachedUserProfile(
  uid: string,
  email: string | null,
  emailVerified: boolean
): Promise<UserProfile | null> {
  if (!db) return null;
  const userRef = doc(db, 'users', uid);
  try {
    const cachedDoc = await withTimeout(
      getDocFromCache(userRef),
      1500,
      'Local profile cache check timed out.'
    );
    if (!cachedDoc.exists()) return null;
    const cachedProfile = cachedDoc.data() as UserProfile;
    if (cachedProfile.id !== uid) return null;
    if (cachedProfile.role === 'farmer' || cachedProfile.role === 'buyer') {
      return cachedProfile;
    }
    if (
      cachedProfile.role === 'admin' &&
      emailVerified &&
      isAuthorizedFirebaseAdmin(uid, email)
    ) {
      return cachedProfile;
    }
  } catch {
    // Cache miss or locked cache — continue to server read
  }
  return null;
}

export async function resolveFirebaseUserProfile(
  uid: string,
  email: string | null,
  displayName: string | null,
  emailVerified: boolean
): Promise<UserProfile | null> {
  if (!db) return null;

  const existingInFlight = inFlightProfileResolutions.get(uid);
  if (existingInFlight) {
    return existingInFlight;
  }

  const resolutionPromise = (async (): Promise<UserProfile | null> => {
    if (!db) return null;
    const userRef = doc(db, 'users', uid);

    // 1. Fast bounded cache check for returning accounts to avoid cold Firestore RTT
    const fastCached = await readCachedUserProfile(uid, email, emailVerified);
    if (fastCached) {
      return fastCached;
    }

    // 2. Fetch from Firestore with enough headroom for WebChannel -> long-polling fallback,
    //    plus one retry after ensuring the Auth ID token is ready.
    let userDoc;
    try {
      userDoc = await withTimeout(
        getDoc(userRef),
        18000,
        'Fetching user profile timed out. Please check your network and try again.'
      );
    } catch (firstErr) {
      const firstMsg =
        firstErr instanceof Error ? firstErr.message : String(firstErr ?? '');
      if (
        firstMsg.includes('permission-denied') ||
        firstMsg.includes('Missing or insufficient permissions')
      ) {
        throw firstErr;
      }

      const fallbackCached = await readCachedUserProfile(uid, email, emailVerified);
      if (fallbackCached) {
        return fallbackCached;
      }

      if (auth?.currentUser && auth.currentUser.uid === uid) {
        await withTimeout(
          auth.currentUser.getIdToken(),
          5000,
          'Refreshing auth token timed out.'
        ).catch(() => undefined);
      }

      try {
        userDoc = await withTimeout(
          getDocFromServer(userRef),
          15000,
          'Fetching user profile timed out. Please check your network and try again.'
        );
      } catch (retryErr) {
        throw retryErr instanceof Error ? retryErr : firstErr;
      }
    }

    if (userDoc.exists()) {
      const profile = userDoc.data() as UserProfile;
      // Never treat an unauthorized account as admin even if a tampered doc says role: 'admin'
      if (profile.role === 'admin' && !isAuthorizedFirebaseAdmin(uid, email)) {
        throw new Error(
          'Unauthorized admin role detected on account. Access denied.'
        );
      }
      return profile;
    }

    // Authorized admin account signing in for the first time without a user doc yet
    if (emailVerified && isAuthorizedFirebaseAdmin(uid, email)) {
      const adminProfile: UserProfile = {
        id: uid,
        name: displayName || 'AgriPulse Administrator',
        email: email || '',
        role: 'admin',
        phone: '',
        location: 'AgriPulse Oversight Center',
        organizationName: 'AgriPulse Oversight',
        verified: true,
        createdAt: new Date().toISOString(),
      };
      await withTimeout(
        setDoc(userRef, stripUndefinedForFirestore(adminProfile)),
        15000,
        'Saving administrator profile timed out.'
      );
      return adminProfile;
    }

    return null;
  })().finally(() => {
    if (inFlightProfileResolutions.get(uid) === resolutionPromise) {
      inFlightProfileResolutions.delete(uid);
    }
  });

  inFlightProfileResolutions.set(uid, resolutionPromise);
  return resolutionPromise;
}

export async function loginAccount(
  email: string,
  password: string,
  demoUsers: UserProfile[]
): Promise<UserProfile> {
  if (isFirebaseConfigured && auth && db) {
    try {
      const cred = await withTimeout(
        signInWithEmailAndPassword(auth, email, password),
        15000,
        'Firebase sign-in timed out. Please check your connection and try again.'
      );
      const profile = await resolveFirebaseUserProfile(
        cred.user.uid,
        cred.user.email,
        cred.user.displayName,
        cred.user.emailVerified
      );
      if (!profile) {
        await signOut(auth);
        throw new Error(
          'Account profile not found. Please register and choose Farmer or Buyer.'
        );
      }
      return profile;
    } catch (err) {
      throw formatAuthError(err);
    }
  }

  // Demo Mode sign-in: matches email in local demo users
  if (!password.trim()) {
    throw new Error('Please enter a password.');
  }
  const found = demoUsers.find(
    (u) => u.email.toLowerCase() === email.trim().toLowerCase()
  );
  if (!found) {
    throw new Error(
      'Demo account not found. Register a new account or choose a quick Demo Persona.'
    );
  }
  return found;
}

export interface PendingGoogleUser {
  uid: string;
  name: string;
  email: string;
  phone: string;
}

export interface GoogleSignInOptions {
  role: 'farmer' | 'buyer' | null;
  location?: string;
  organizationName?: string;
  buyerPreferences?: BuyerPreferences;
}

export type GoogleSignInOutcome =
  | { status: 'authenticated'; profile: UserProfile; isNewUser: boolean }
  | { status: 'needs_role'; pendingUser: PendingGoogleUser };

export async function loginWithGoogleAccount(
  options: GoogleSignInOptions
): Promise<GoogleSignInOutcome> {
  if (!isFirebaseConfigured || !auth || !db || !googleProvider) {
    throw new Error(
      'Firebase is not configured yet. Add your Firebase config to .env to use Google Sign-In.'
    );
  }

  try {
    const cred = await signInWithPopup(auth, googleProvider);
    const existingProfile = await resolveFirebaseUserProfile(
      cred.user.uid,
      cred.user.email,
      cred.user.displayName,
      cred.user.emailVerified
    );

    if (existingProfile) {
      return { status: 'authenticated', profile: existingProfile, isNewUser: false };
    }

    const pendingUser: PendingGoogleUser = {
      uid: cred.user.uid,
      name:
        cred.user.displayName ||
        cred.user.email?.split('@')[0] ||
        'AgriPulse User',
      email: cred.user.email || '',
      phone: cred.user.phoneNumber || '',
    };

    // Do NOT silently default to Farmer — require explicit Farmer/Buyer selection
    if (!options.role) {
      return { status: 'needs_role', pendingUser };
    }

    const profile = await completeGoogleRegistration(
      pendingUser,
      options.role,
      options
    );
    return { status: 'authenticated', profile, isNewUser: true };
  } catch (err) {
    throw formatAuthError(err);
  }
}

export async function completeGoogleRegistration(
  pendingUser: PendingGoogleUser,
  role: 'farmer' | 'buyer',
  extras?: Omit<GoogleSignInOptions, 'role'>
): Promise<UserProfile> {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase is not configured.');
  }
  if (role !== 'farmer' && role !== 'buyer') {
    throw new Error('Only Farmer or Buyer roles can be registered.');
  }

  const profile: UserProfile = {
    id: pendingUser.uid,
    name: pendingUser.name,
    email: pendingUser.email,
    role,
    phone: pendingUser.phone,
    location: extras?.location?.trim() || 'India',
    organizationName: extras?.organizationName?.trim() || '',
    ...(role === 'buyer'
      ? {
          buyerPreferences: extras?.buyerPreferences ?? {
            preferredCrops: ['All'],
            minQuantityKg: 50,
            maxQuantityKg: 1500,
            maxPricePerKg: 50,
            acceptsModerateOrSevere: false,
            fastPickupHours: 12,
            businessType: 'Retail / Supermarket',
          },
        }
      : {}),
    verified: true,
    createdAt: new Date().toISOString(),
  };

  await setDoc(
    doc(db, 'users', profile.id),
    stripUndefinedForFirestore(profile)
  );
  return profile;
}

export async function verifyAdminWithBackend(): Promise<{
  authorized: boolean;
  error?: string;
}> {
  if (!isFirebaseConfigured || !auth?.currentUser) {
    return { authorized: false, error: 'Not authenticated with Firebase.' };
  }

  try {
    const idToken = await auth.currentUser.getIdToken();
    const res = await fetch('/api/admin/verify', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    const body = (await res.json().catch(() => ({}))) as {
      authorized?: boolean;
      error?: string;
    };
    if (!res.ok || !body.authorized) {
      return {
        authorized: false,
        error: body.error || `Backend denied admin access (${res.status}).`,
      };
    }
    return { authorized: true };
  } catch {
    return {
      authorized: false,
      error: 'Could not reach backend server for admin verification.',
    };
  }
}

export async function logoutAccount(): Promise<void> {
  if (isFirebaseConfigured && auth) {
    await signOut(auth);
  }
  setSavedDemoSessionUserId(null);
}

/**
 * Encodes uploaded produce image locally as a compact Data URL
 * (Firebase Storage is intentionally not enabled).
 */
export async function uploadProduceImage(
  file: File,
  _lotId: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read uploaded image.'));
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const img = new Image();
      img.onerror = () => resolve(dataUrl);
      img.onload = () => {
        const maxDim = 480;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        if (scale >= 1 && dataUrl.length < 180000) {
          resolve(dataUrl);
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export async function persistHarvestLot(lot: HarvestLot): Promise<void> {
  if (isFirebaseConfigured && db) {
    await setDoc(doc(db, 'harvestLots', lot.id), stripUndefinedForFirestore(lot));
  }
}

export async function persistLotStatus(
  lotId: string,
  status: HarvestLot['status']
): Promise<void> {
  if (isFirebaseConfigured && db) {
    await updateDoc(doc(db, 'harvestLots', lotId), { status });
  }
}

export async function persistLotFreshnessUpdate(
  lotId: string,
  updates: Partial<
    Pick<
      HarvestLot,
      | 'freshness'
      | 'storageEnvironment'
      | 'initialAnalysis'
      | 'currentPrediction'
      | 'predictionHistory'
      | 'dailyTimeline'
    >
  >
): Promise<void> {
  if (isFirebaseConfigured && db) {
    await updateDoc(
      doc(db, 'harvestLots', lotId),
      stripUndefinedForFirestore(updates)
    );
  }
}

export async function persistNotification(
  notification: BuyerNotification
): Promise<void> {
  if (isFirebaseConfigured && db) {
    await setDoc(
      doc(db, 'notifications', notification.id),
      stripUndefinedForFirestore(notification)
    );
  }
}

export async function persistNotificationRead(notifId: string): Promise<void> {
  if (isFirebaseConfigured && db) {
    await updateDoc(doc(db, 'notifications', notifId), { read: true });
  }
}

export async function persistOrder(order: HarvestOrder): Promise<void> {
  if (isFirebaseConfigured && db) {
    await setDoc(doc(db, 'orders', order.id), stripUndefinedForFirestore(order));
  }
}

export interface PlaceOrderPersistenceResult {
  remainingStockKg: number;
  nextLotStatus: HarvestLot['status'];
  stockPersistedInFirestore: boolean;
  farmerNotificationPersisted: boolean;
}

export async function placeOrderWithStockCheck(params: {
  order: HarvestOrder;
  fallbackLot: HarvestLot;
  farmerNotification: FarmerNotification;
}): Promise<PlaceOrderPersistenceResult> {
  const { order, fallbackLot, farmerNotification } = params;

  if (!isFirebaseConfigured || !db) {
    const remaining = Math.max(
      0,
      Number((fallbackLot.quantityKg - order.quantityKg).toFixed(2))
    );
    return {
      remainingStockKg: remaining,
      nextLotStatus: remaining <= 0 ? 'ordered' : fallbackLot.status,
      stockPersistedInFirestore: false,
      farmerNotificationPersisted: false,
    };
  }

  const firestore = db;
  const lotRef = doc(firestore, 'harvestLots', order.lotId);
  const orderRef = doc(firestore, 'orders', order.id);

  let remainingStockKg = Math.max(
    0,
    Number((fallbackLot.quantityKg - order.quantityKg).toFixed(2))
  );
  let nextLotStatus: HarvestLot['status'] =
    remainingStockKg <= 0 ? 'ordered' : fallbackLot.status;
  let stockPersistedInFirestore = false;

  try {
    const txResult = await withTimeout(
      runTransaction(firestore, async (tx) => {
        const lotSnap = await tx.get(lotRef);
        if (!lotSnap.exists()) {
          throw new Error('This harvest is no longer available.');
        }
        const liveLot = lotSnap.data() as HarvestLot;
        if (liveLot.status !== 'available' && liveLot.status !== 'matched') {
          throw new Error('This harvest lot is already closed or ordered.');
        }
        if (liveLot.freshness.estimatedShelfLifeHours <= 0) {
          throw new Error('This harvest has expired and cannot be ordered.');
        }
        if (order.quantityKg > liveLot.quantityKg) {
          throw new Error(
            `Only ${liveLot.quantityKg} kg remaining in stock. Please reduce your order quantity.`
          );
        }

        const rem = Math.max(
          0,
          Number((liveLot.quantityKg - order.quantityKg).toFixed(2))
        );
        const statusAfter: HarvestLot['status'] =
          rem <= 0 ? 'ordered' : liveLot.status;

        tx.set(orderRef, stripUndefinedForFirestore(order));
        tx.update(lotRef, {
          quantityKg: rem,
          status: statusAfter,
        });

        return { rem, statusAfter };
      }),
      12000,
      'Placing order timed out. Please try again.'
    );

    remainingStockKg = txResult.rem;
    nextLotStatus = txResult.statusAfter;
    stockPersistedInFirestore = true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    const isPermissionError =
      msg.includes('permission-denied') ||
      msg.includes('Missing or insufficient permissions');

    if (!isPermissionError) {
      throw err;
    }

    // Fallback when updated firestore.rules (buyer quantityKg decrement) has not yet been deployed to Firebase Console:
    // Re-read live lot status/stock before creating order, and mark status 'ordered' when depleted.
    const liveSnap = await getDoc(lotRef);
    if (liveSnap.exists()) {
      const liveLot = liveSnap.data() as HarvestLot;
      if (liveLot.status !== 'available' && liveLot.status !== 'matched') {
        throw new Error('This harvest lot is already closed or ordered.');
      }
      if (liveLot.freshness.estimatedShelfLifeHours <= 0) {
        throw new Error('This harvest has expired and cannot be ordered.');
      }
      if (order.quantityKg > liveLot.quantityKg) {
        throw new Error(
          `Only ${liveLot.quantityKg} kg remaining in stock. Please reduce your order quantity.`
        );
      }
      remainingStockKg = Math.max(
        0,
        Number((liveLot.quantityKg - order.quantityKg).toFixed(2))
      );
      nextLotStatus = remainingStockKg <= 0 ? 'ordered' : liveLot.status;
    }

    await setDoc(orderRef, stripUndefinedForFirestore(order));
    if (remainingStockKg <= 0) {
      await updateDoc(lotRef, { status: 'ordered' }).catch(() => undefined);
    }
  }

  let farmerNotificationPersisted = false;
  try {
    await setDoc(
      doc(firestore, 'farmerNotifications', farmerNotification.id),
      stripUndefinedForFirestore({
        ...farmerNotification,
        remainingStockKg,
      })
    );
    farmerNotificationPersisted = true;
  } catch {
    // Gracefully ignored if farmerNotifications rules aren't published yet; farmer still sees order directly
  }

  return {
    remainingStockKg,
    nextLotStatus,
    stockPersistedInFirestore,
    farmerNotificationPersisted,
  };
}

export async function persistFarmerNotificationRead(
  notifId: string
): Promise<void> {
  if (isFirebaseConfigured && db) {
    await updateDoc(doc(db, 'farmerNotifications', notifId), {
      read: true,
    }).catch(() => undefined);
  }
}

export async function restoreLotStockOnOrderDecline(params: {
  lotId: string;
  restoreQuantityKg: number;
}): Promise<number | null> {
  const { lotId, restoreQuantityKg } = params;
  if (!isFirebaseConfigured || !db) return null;

  const firestore = db;
  const lotRef = doc(firestore, 'harvestLots', lotId);
  return runTransaction(firestore, async (tx) => {
    const snap = await tx.get(lotRef);
    if (!snap.exists()) return null;
    const liveLot = snap.data() as HarvestLot;
    const restored = Number(
      (liveLot.quantityKg + restoreQuantityKg).toFixed(2)
    );
    const maxCap = liveLot.originalQuantityKg
      ? Math.min(restored, liveLot.originalQuantityKg)
      : restored;
    tx.update(lotRef, {
      quantityKg: maxCap,
      status: liveLot.status === 'ordered' ? 'available' : liveLot.status,
    });
    return maxCap;
  });
}

export async function persistOrderStatus(
  orderId: string,
  status: OrderStatus,
  updatedAt: string
): Promise<void> {
  if (isFirebaseConfigured && db) {
    await updateDoc(doc(db, 'orders', orderId), { status, updatedAt });
  }
}

export async function persistUserVerified(
  userId: string,
  verified: boolean
): Promise<void> {
  if (isFirebaseConfigured && db) {
    await updateDoc(doc(db, 'users', userId), { verified });
  }
}
