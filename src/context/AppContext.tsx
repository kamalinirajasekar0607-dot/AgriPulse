import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { isAdminUser } from '../config/admin';
import { auth, db, isFirebaseConfigured } from '../firebase';
import {
  BuyerMatch,
  BuyerNotification,
  DailyPredictionEntry,
  FarmerNotification,
  FreshnessAssessment,
  HarvestLot,
  HarvestOrder,
  InitialImageAnalysis,
  OrderStatus,
  STORAGE_CONDITION_META,
  StorageCondition,
  UserProfile,
} from '../types/domain';
import {
  completeGoogleRegistration as completeGoogleProfile,
  dedupeBuyerNotifications,
  dedupeFarmerNotifications,
  EMPTY_SNAPSHOT,
  fetchBuyersForMatching,
  fetchOrdersForUser,
  getSavedDemoSessionUserId,
  GoogleSignInOptions,
  GoogleSignInOutcome,
  loadDemoSnapshot,
  loadWorkspaceNonOrderDataWithStatus,
  loginAccount,
  loginWithGoogleAccount,
  logoutAccount,
  NonOrderWorkspaceResult,
  PendingGoogleUser,
  persistFarmerNotificationRead,
  persistHarvestLot,
  persistLotFreshnessUpdate,
  persistLotStatus,
  persistNotification,
  persistNotificationRead,
  persistOrderStatus,
  persistUserVerified,
  placeOrderWithStockCheck,
  registerAccount,
  resetDemoStorage,
  resolveFirebaseUserProfile,
  restoreLotStockOnOrderDecline,
  saveDemoSnapshot,
  setSavedDemoSessionUserId,
  sortLotsNewestFirst,
  sortOrdersNewestFirst,
  subscribeHarvestLotsForUser,
  subscribeNotificationsForUser,
  subscribeOrdersForUser,
  uploadProduceImage,
  WorkspaceSnapshot,
} from '../services/dataService';
import { matchBuyersForLot } from '../services/matchingEngine';
import {
  buildMlFreshnessAssessment,
  classifyProduceImageViaMl,
  fetchMlModelsSummary,
  runBackendDailyPredictionJob,
  syncLotWithBackendScheduler,
} from '../services/mlFreshnessClient';

export interface MlBackendStatus {
  checked: boolean;
  reachable: boolean;
  imageModelReady: boolean;
  shelfLifeModelReady: boolean;
  schedulerActive: boolean;
  imageTestAccuracy?: number;
  shelfLifeR2?: number;
}

export interface CreateHarvestInput {
  cropName: string;
  quantityKg: number;
  pricePerKg: number;
  location: string;
  harvestDate: string;
  storageCondition: StorageCondition;
  storageTemperatureC?: number;
  storageHumidityPct?: number;
  imageFile?: File | null;
  imageDataUrl?: string | null;
  freshness: FreshnessAssessment;
  initialAnalysis?: InitialImageAnalysis;
  currentPrediction?: DailyPredictionEntry;
  dailyTimeline?: DailyPredictionEntry[];
}

export interface PlaceOrderInput {
  lotId: string;
  quantityKg: number;
  pickupWindow: string;
  notes?: string;
}

export interface PlaceOrderResult extends HarvestOrder {
  remainingStockKg: number;
  stockPersistedInFirestore: boolean;
}

interface AppContextValue {
  isFirebaseConfigured: boolean;
  isLoading: boolean;
  isDataLoading: boolean;
  isOrdersLoading: boolean;
  hasLoadedLots: boolean;
  hasLoadedOrders: boolean;
  dataError: string | null;
  currentUser: UserProfile | null;
  isAuthorizedAdmin: boolean;
  users: UserProfile[];
  lots: HarvestLot[];
  notifications: BuyerNotification[];
  farmerNotifications: FarmerNotification[];
  orders: HarvestOrder[];
  myNotifications: BuyerNotification[];
  myFarmerNotifications: FarmerNotification[];
  unreadCount: number;
  refreshWorkspace: () => Promise<void>;
  register: (
    profile: Omit<UserProfile, 'id' | 'createdAt'>,
    password: string
  ) => Promise<UserProfile>;
  login: (email: string, password: string) => Promise<UserProfile>;
  loginWithGoogle: (options: GoogleSignInOptions) => Promise<GoogleSignInOutcome>;
  completeGoogleRegistration: (
    pendingUser: PendingGoogleUser,
    role: 'farmer' | 'buyer',
    extras?: Omit<GoogleSignInOptions, 'role'>
  ) => Promise<UserProfile>;
  loginAsDemoUser: (userId: string) => void;
  logout: () => Promise<void>;
  createHarvestLot: (input: CreateHarvestInput) => Promise<{
    lot: HarvestLot;
    matches: BuyerMatch[];
    notifiedCount: number;
  }>;
  notifyBuyerForLot: (lotId: string, match: BuyerMatch) => Promise<void>;
  syncDailyPredictions: (lotsToSync?: HarvestLot[]) => Promise<number>;
  isSyncingPredictions: boolean;
  lastDailySyncAt: string | null;
  mlStatus: MlBackendStatus;
  refreshMlStatus: () => Promise<MlBackendStatus>;
  markNotificationRead: (notifId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  markFarmerNotificationRead: (notifId: string) => Promise<void>;
  placeOrder: (input: PlaceOrderInput) => Promise<PlaceOrderResult>;
  updateOrderStatus: (orderId: string, status: OrderStatus) => Promise<void>;
  toggleUserVerified: (userId: string) => void;
  resetDemoData: () => void;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot>(() =>
    isFirebaseConfigured ? EMPTY_SNAPSHOT : loadDemoSnapshot()
  );
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isDataLoading, setIsDataLoading] = useState<boolean>(false);
  const [isOrdersLoading, setIsOrdersLoading] = useState<boolean>(false);
  const [hasLoadedLots, setHasLoadedLots] = useState<boolean>(
    !isFirebaseConfigured
  );
  const [hasLoadedOrders, setHasLoadedOrders] = useState<boolean>(
    !isFirebaseConfigured
  );
  const [dataError, setDataError] = useState<string | null>(null);
  const [isSyncingPredictions, setIsSyncingPredictions] = useState<boolean>(false);
  const [lastDailySyncAt, setLastDailySyncAt] = useState<string | null>(null);
  const [mlStatus, setMlStatus] = useState<MlBackendStatus>({
    checked: false,
    reachable: false,
    imageModelReady: false,
    shelfLifeModelReady: false,
    schedulerActive: false,
  });

  const mountedRef = useRef<boolean>(true);
  const activeAuthUidRef = useRef<string | null>(null);
  const explicitAuthInProgressRef = useRef<boolean>(false);
  const recentExplicitAuthRef = useRef<{ uid: string; at: number } | null>(null);
  const hasLoadedLotsRef = useRef<boolean>(!isFirebaseConfigured);
  const hasLoadedOrdersRef = useRef<boolean>(!isFirebaseConfigured);
  const snapshotGenerationRef = useRef<number>(0);
  const ordersInFlightRef = useRef<{
    uid: string;
    promise: Promise<HarvestOrder[]>;
  } | null>(null);
  const secondaryInFlightRef = useRef<{
    uid: string;
    generation: number;
    promise: Promise<NonOrderWorkspaceResult>;
  } | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const hydrateUserSnapshot = useCallback((user: UserProfile): Promise<void> => {
    if (!isFirebaseConfigured) return Promise.resolve();

    activeAuthUidRef.current = user.id;

    // 1. Prioritize and load Orders completely independently from lots/buyers/ML
    let ordersInFlight = ordersInFlightRef.current;
    if (!ordersInFlight || ordersInFlight.uid !== user.id) {
      ordersInFlight = { uid: user.id, promise: fetchOrdersForUser(user) };
      ordersInFlightRef.current = ordersInFlight;
    }

    if (mountedRef.current) setIsOrdersLoading(true);
    const ordersPromise = ordersInFlight.promise
      .then((orders) => {
        if (mountedRef.current && activeAuthUidRef.current === user.id) {
          setSnapshot((prev) => ({
            ...prev,
            orders: sortOrdersNewestFirst([
              ...orders,
              ...prev.orders.filter((o) => !orders.some((n) => n.id === o.id)),
            ]),
          }));
          hasLoadedOrdersRef.current = true;
          setHasLoadedOrders(true);
        }
      })
      .catch(() => {
        // Real-time order listener or manual retry can still populate orders cleanly
      })
      .finally(() => {
        if (ordersInFlightRef.current?.promise === ordersInFlight?.promise) {
          ordersInFlightRef.current = null;
        }
        if (mountedRef.current && activeAuthUidRef.current === user.id) {
          setIsOrdersLoading(false);
        }
      });

    // 2. Load Harvests, Buyers directory, and Notifications independently in parallel
    let secondaryInFlight = secondaryInFlightRef.current;
    if (!secondaryInFlight || secondaryInFlight.uid !== user.id) {
      const generation = snapshotGenerationRef.current;
      secondaryInFlight = {
        uid: user.id,
        generation,
        promise: loadWorkspaceNonOrderDataWithStatus(user),
      };
      secondaryInFlightRef.current = secondaryInFlight;
    }

    const requestGeneration = secondaryInFlight.generation;
    if (mountedRef.current) {
      setIsDataLoading(true);
      setDataError(null);
    }
    const secondaryPromise = secondaryInFlight.promise
      .then((result) => {
        if (!mountedRef.current || activeAuthUidRef.current !== user.id) {
          return;
        }

        const isStaleAgainstLocalMutation =
          snapshotGenerationRef.current !== requestGeneration;

        setSnapshot((prev) => ({
          ...prev,
          users: result.status.usersOk
            ? result.data.users
            : prev.users.length > 0
            ? prev.users
            : result.data.users,
          lots: result.status.lotsOk
            ? isStaleAgainstLocalMutation
              ? sortLotsNewestFirst([...prev.lots, ...result.data.lots])
              : sortLotsNewestFirst(result.data.lots)
            : prev.lots,
          notifications: result.status.notificationsOk
            ? dedupeBuyerNotifications(result.data.notifications)
            : prev.notifications,
          farmerNotifications: result.status.farmerNotificationsOk
            ? dedupeFarmerNotifications(result.data.farmerNotifications)
            : prev.farmerNotifications,
        }));

        if (result.status.lotsOk) {
          hasLoadedLotsRef.current = true;
          setHasLoadedLots(true);
          setDataError(null);
        } else if (!hasLoadedLotsRef.current) {
          setDataError(
            result.status.error ||
              'Could not load harvests from the server. Please retry.'
          );
        }
      })
      .catch((err) => {
        if (
          mountedRef.current &&
          activeAuthUidRef.current === user.id &&
          !hasLoadedLotsRef.current
        ) {
          setDataError(
            err instanceof Error
              ? err.message
              : 'Could not load harvests from the server. Please retry.'
          );
        }
      })
      .finally(() => {
        if (
          secondaryInFlightRef.current?.promise === secondaryInFlight?.promise
        ) {
          secondaryInFlightRef.current = null;
        }
        if (mountedRef.current && activeAuthUidRef.current === user.id) {
          setIsDataLoading(false);
        }
      });

    return Promise.all([ordersPromise, secondaryPromise]).then(() => undefined);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (!currentUser) return;
    if (isFirebaseConfigured) {
      ordersInFlightRef.current = null;
      secondaryInFlightRef.current = null;
      setDataError(null);
      await hydrateUserSnapshot(currentUser);
    } else {
      setSnapshot(loadDemoSnapshot());
    }
  }, [currentUser, hydrateUserSnapshot]);

  const markExplicitAuthHandled = useCallback((uid: string) => {
    recentExplicitAuthRef.current = { uid, at: Date.now() };
  }, []);

  const activateAuthenticatedUser = useCallback(
    (profile: UserProfile) => {
      const isSameUser = activeAuthUidRef.current === profile.id;
      activeAuthUidRef.current = profile.id;
      setCurrentUser(profile);
      setIsLoading(false);
      if (isFirebaseConfigured) {
        if (!isSameUser) {
          hasLoadedLotsRef.current = false;
          hasLoadedOrdersRef.current = false;
          setHasLoadedLots(false);
          setHasLoadedOrders(false);
          setDataError(null);
        }
        setIsDataLoading(true);
        setIsOrdersLoading(true);
        void hydrateUserSnapshot(profile);
      } else {
        hasLoadedLotsRef.current = true;
        hasLoadedOrdersRef.current = true;
        setHasLoadedLots(true);
        setHasLoadedOrders(true);
        setDataError(null);
        setSavedDemoSessionUserId(profile.id);
      }
    },
    [hydrateUserSnapshot]
  );

  const refreshMlStatus = useCallback(async (): Promise<MlBackendStatus> => {
    try {
      const summary = await fetchMlModelsSummary();
      const next: MlBackendStatus = {
        checked: true,
        reachable: true,
        imageModelReady: Boolean(summary.imageModelReady),
        shelfLifeModelReady: Boolean(summary.shelfLifeModelReady),
        schedulerActive: Boolean(summary.scheduler?.active),
        imageTestAccuracy: summary.imageModel?.testAccuracy,
        shelfLifeR2: summary.shelfLifeModel?.metrics?.freshnessScore?.r2,
      };
      setMlStatus(next);
      return next;
    } catch {
      const offline: MlBackendStatus = {
        checked: true,
        reachable: false,
        imageModelReady: false,
        shelfLifeModelReady: false,
        schedulerActive: false,
      };
      setMlStatus(offline);
      return offline;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const retryTimers: number[] = [];

    refreshMlStatus().then((status) => {
      if (cancelled || status.reachable) return;
      // Retry briefly in case dev:full launched Vite while Express ONNX load was still finishing
      for (const delayMs of [2000, 5000]) {
        const id = window.setTimeout(async () => {
          if (cancelled) return;
          const next = await refreshMlStatus();
          if (next.reachable) {
            retryTimers.forEach((t) => window.clearTimeout(t));
          }
        }, delayMs);
        retryTimers.push(id);
      }
    });

    return () => {
      cancelled = true;
      retryTimers.forEach((t) => window.clearTimeout(t));
    };
  }, [refreshMlStatus]);

  useEffect(() => {
    let mounted = true;
    let unsubscribeAuth: (() => void) | undefined;

    async function init() {
      try {
        if (isFirebaseConfigured && auth && db) {
          unsubscribeAuth = onAuthStateChanged(auth, async (fbUser) => {
            if (!mounted) return;
            if (!fbUser) {
              activeAuthUidRef.current = null;
              recentExplicitAuthRef.current = null;
              ordersInFlightRef.current = null;
              secondaryInFlightRef.current = null;
              hasLoadedLotsRef.current = false;
              hasLoadedOrdersRef.current = false;
              setCurrentUser(null);
              setSnapshot(EMPTY_SNAPSHOT);
              setHasLoadedLots(false);
              setHasLoadedOrders(false);
              setDataError(null);
              setIsOrdersLoading(false);
              setIsDataLoading(false);
              setIsLoading(false);
              return;
            }

            // Avoid duplicate profile fetch + duplicate snapshot load while or right after login()/register()/Google sign-in handles auth
            const recent = recentExplicitAuthRef.current;
            if (
              explicitAuthInProgressRef.current ||
              (recent && recent.uid === fbUser.uid && Date.now() - recent.at < 15000)
            ) {
              setIsLoading(false);
              return;
            }

            try {
              const profile = await resolveFirebaseUserProfile(
                fbUser.uid,
                fbUser.email,
                fbUser.displayName,
                fbUser.emailVerified
              );
              if (!mounted) return;
              if (!profile) {
                activeAuthUidRef.current = null;
                hasLoadedLotsRef.current = false;
                hasLoadedOrdersRef.current = false;
                setCurrentUser(null);
                setSnapshot(EMPTY_SNAPSHOT);
                setHasLoadedLots(false);
                setHasLoadedOrders(false);
                setDataError(null);
                setIsOrdersLoading(false);
                setIsDataLoading(false);
                setIsLoading(false);
              } else {
                activateAuthenticatedUser(profile);
              }
            } catch {
              if (mounted) {
                activeAuthUidRef.current = null;
                hasLoadedLotsRef.current = false;
                hasLoadedOrdersRef.current = false;
                setCurrentUser(null);
                setSnapshot(EMPTY_SNAPSHOT);
                setHasLoadedLots(false);
                setHasLoadedOrders(false);
                setDataError(null);
                setIsOrdersLoading(false);
                setIsDataLoading(false);
                setIsLoading(false);
              }
            }
          });
        } else {
          const local = loadDemoSnapshot();
          const savedId = getSavedDemoSessionUserId();
          const matchedUser = savedId
            ? local.users.find((u) => u.id === savedId) ?? null
            : null;
          if (mounted) {
            setSnapshot(local);
            setCurrentUser(matchedUser);
            setIsLoading(false);
          }
        }
      } catch {
        if (mounted) setIsLoading(false);
      }
    }
    void init();
    return () => {
      mounted = false;
      unsubscribeAuth?.();
    };
  }, [activateAuthenticatedUser]);

  // Scoped real-time listeners for HarvestLots, Orders, and Notifications
  useEffect(() => {
    if (!isFirebaseConfigured || !currentUser) return;

    let active = true;
    const subscribedUid = currentUser.id;
    activeAuthUidRef.current = subscribedUid;

    const unsubLots = subscribeHarvestLotsForUser(
      currentUser,
      (liveLots, meta) => {
        if (!active || activeAuthUidRef.current !== subscribedUid) return;
        // Do not let an empty initial IndexedDB cache emission mark loading finished before server responds
        if (meta.fromCache && meta.empty && !hasLoadedLotsRef.current) {
          return;
        }
        snapshotGenerationRef.current += 1;
        setSnapshot((prev) => ({
          ...prev,
          lots: sortLotsNewestFirst(liveLots),
        }));
        hasLoadedLotsRef.current = true;
        setHasLoadedLots(true);
        setDataError(null);
        setIsDataLoading(false);
      },
      (err) => {
        if (!active || activeAuthUidRef.current !== subscribedUid) return;
        if (!hasLoadedLotsRef.current) {
          setDataError(
            err instanceof Error
              ? err.message
              : 'Could not load harvests from the server. Please retry.'
          );
        }
        setIsDataLoading(false);
      }
    );

    const unsubOrders = subscribeOrdersForUser(
      currentUser,
      (liveOrders, meta) => {
        if (!active || activeAuthUidRef.current !== subscribedUid) return;
        if (meta.fromCache && meta.empty && !hasLoadedOrdersRef.current) {
          return;
        }
        setSnapshot((prev) => ({
          ...prev,
          orders: sortOrdersNewestFirst(liveOrders),
        }));
        hasLoadedOrdersRef.current = true;
        setHasLoadedOrders(true);
        setIsOrdersLoading(false);
      },
      () => {
        if (active && activeAuthUidRef.current === subscribedUid) {
          hasLoadedOrdersRef.current = true;
          setHasLoadedOrders(true);
          setIsOrdersLoading(false);
        }
      }
    );

    const unsubNotifs = subscribeNotificationsForUser(currentUser, {
      onBuyerNotifications: (items) => {
        if (!active || activeAuthUidRef.current !== subscribedUid) return;
        setSnapshot((prev) => ({
          ...prev,
          notifications: dedupeBuyerNotifications(items),
        }));
      },
      onFarmerNotifications: (items) => {
        if (!active || activeAuthUidRef.current !== subscribedUid) return;
        setSnapshot((prev) => ({
          ...prev,
          farmerNotifications: dedupeFarmerNotifications(items),
        }));
      },
    });

    return () => {
      active = false;
      unsubLots();
      unsubOrders();
      unsubNotifs();
    };
  }, [currentUser?.id, currentUser?.role]);

  const updateSnapshot = useCallback(
    (updater: (prev: WorkspaceSnapshot) => WorkspaceSnapshot) => {
      setSnapshot((prev) => {
        const next = updater(prev);
        if (!isFirebaseConfigured) {
          saveDemoSnapshot(next);
        }
        return next;
      });
    },
    []
  );

  const register = useCallback(
    async (
      profileInput: Omit<UserProfile, 'id' | 'createdAt'>,
      password: string
    ) => {
      explicitAuthInProgressRef.current = true;
      try {
        const created = await registerAccount(profileInput, password);
        markExplicitAuthHandled(created.id);
        if (!isFirebaseConfigured) {
          updateSnapshot((prev) => ({
            ...prev,
            users: [created, ...prev.users],
          }));
        }
        activateAuthenticatedUser(created);
        return created;
      } finally {
        explicitAuthInProgressRef.current = false;
      }
    },
    [activateAuthenticatedUser, markExplicitAuthHandled, updateSnapshot]
  );

  const login = useCallback(
    async (email: string, password: string) => {
      explicitAuthInProgressRef.current = true;
      try {
        const user = await loginAccount(email, password, snapshot.users);
        markExplicitAuthHandled(user.id);
        activateAuthenticatedUser(user);
        return user;
      } finally {
        explicitAuthInProgressRef.current = false;
      }
    },
    [activateAuthenticatedUser, markExplicitAuthHandled, snapshot.users]
  );

  const loginWithGoogle = useCallback(
    async (options: GoogleSignInOptions): Promise<GoogleSignInOutcome> => {
      explicitAuthInProgressRef.current = true;
      try {
        const outcome = await loginWithGoogleAccount(options);
        if (outcome.status === 'authenticated') {
          markExplicitAuthHandled(outcome.profile.id);
          activateAuthenticatedUser(outcome.profile);
        }
        return outcome;
      } finally {
        explicitAuthInProgressRef.current = false;
      }
    },
    [activateAuthenticatedUser, markExplicitAuthHandled]
  );

  const completeGoogleRegistration = useCallback(
    async (
      pendingUser: PendingGoogleUser,
      role: 'farmer' | 'buyer',
      extras?: Omit<GoogleSignInOptions, 'role'>
    ) => {
      explicitAuthInProgressRef.current = true;
      try {
        const profile = await completeGoogleProfile(pendingUser, role, extras);
        markExplicitAuthHandled(profile.id);
        if (!isFirebaseConfigured) {
          updateSnapshot((prev) => ({
            ...prev,
            users: [profile, ...prev.users.filter((u) => u.id !== profile.id)],
          }));
        }
        activateAuthenticatedUser(profile);
        return profile;
      } finally {
        explicitAuthInProgressRef.current = false;
      }
    },
    [activateAuthenticatedUser, markExplicitAuthHandled, updateSnapshot]
  );

  const loginAsDemoUser = useCallback(
    (userId: string) => {
      const user = snapshot.users.find((u) => u.id === userId) ?? null;
      if (user) {
        setCurrentUser(user);
        setSavedDemoSessionUserId(user.id);
      }
    },
    [snapshot.users]
  );

  const logout = useCallback(async () => {
    activeAuthUidRef.current = null;
    explicitAuthInProgressRef.current = false;
    recentExplicitAuthRef.current = null;
    ordersInFlightRef.current = null;
    secondaryInFlightRef.current = null;
    hasLoadedLotsRef.current = !isFirebaseConfigured;
    hasLoadedOrdersRef.current = !isFirebaseConfigured;
    await logoutAccount();
    setCurrentUser(null);
    setHasLoadedLots(!isFirebaseConfigured);
    setHasLoadedOrders(!isFirebaseConfigured);
    setDataError(null);
    setIsOrdersLoading(false);
    setIsDataLoading(false);
    if (isFirebaseConfigured) {
      setSnapshot(EMPTY_SNAPSHOT);
    }
  }, []);

  const createHarvestLot = useCallback(
    async (input: CreateHarvestInput) => {
      if (!currentUser || currentUser.role !== 'farmer') {
        throw new Error('Please sign in as a farmer to register a harvest.');
      }

      const lotId = `lot-${Date.now()}`;
      let imageUrl: string | undefined = input.imageDataUrl || undefined;
      if (!imageUrl && input.imageFile) {
        imageUrl = await uploadProduceImage(input.imageFile, lotId);
      }

      const envMeta = STORAGE_CONDITION_META[input.storageCondition];
      const storageTemperatureC =
        input.storageTemperatureC ?? envMeta.defaultTempC;
      const storageHumidityPct =
        input.storageHumidityPct ?? envMeta.defaultHumidityPct;

      let currentPrediction = input.currentPrediction;
      let dailyTimeline = input.dailyTimeline;
      let predictionHistory = input.currentPrediction
        ? [input.currentPrediction]
        : [];
      let freshness = input.freshness;

      try {
        const synced = await syncLotWithBackendScheduler({
          lotId,
          farmerId: currentUser.id,
          cropName: input.cropName.trim(),
          harvestDate: input.harvestDate,
          storageCondition: input.storageCondition,
          storageTemperatureC,
          storageHumidityPct,
          initialConditionScore:
            input.initialAnalysis?.initialConditionScore ?? 0.92,
          initialAnalysis: input.initialAnalysis,
          predictionHistory,
          status: 'available',
        });

        currentPrediction = synced.currentPrediction;
        predictionHistory = synced.predictionHistory;
        dailyTimeline = synced.dailyTimeline;
        freshness = buildMlFreshnessAssessment({
          cropName: input.cropName.trim(),
          storageTemperatureC,
          storageHumidityPct,
          initialAnalysis: input.initialAnalysis,
          currentPrediction: synced.currentPrediction,
          hasUploadedImage: Boolean(input.initialAnalysis?.imageConfirmed),
          imageTelemetry: input.freshness.imageTelemetry,
        });
      } catch {
        // Keep passed freshness assessment if ML backend is offline
      }

      const lot: HarvestLot = {
        id: lotId,
        farmerId: currentUser.id,
        farmerName: currentUser.name,
        farmerOrganization: currentUser.organizationName || undefined,
        cropName: input.cropName.trim(),
        quantityKg: input.quantityKg,
        originalQuantityKg: input.quantityKg,
        pricePerKg: input.pricePerKg,
        location: input.location.trim(),
        harvestDate: input.harvestDate,
        storageCondition: input.storageCondition,
        storageEnvironment: {
          condition: input.storageCondition,
          temperatureC: storageTemperatureC,
          humidityPct: storageHumidityPct,
        },
        imageUrl,
        imageName: input.imageFile?.name,
        freshness,
        initialAnalysis: input.initialAnalysis,
        currentPrediction,
        predictionHistory,
        dailyTimeline,
        status: 'available',
        createdAt: new Date().toISOString(),
      };

      const buyers = await fetchBuyersForMatching(snapshot.users);
      const matches = matchBuyersForLot(lot, buyers);
      const compatibleMatches = matches.filter((m) => m.totalScore >= 55);

      const newNotifications: BuyerNotification[] = compatibleMatches.map((m) => ({
        id: `match-${m.buyerId}-${lot.id}`,
        buyerId: m.buyerId,
        lotId: lot.id,
        cropName: lot.cropName,
        farmerName: lot.farmerName,
        farmerOrganization: lot.farmerOrganization,
        quantityKg: lot.quantityKg,
        pricePerKg: lot.pricePerKg,
        location: lot.location,
        freshnessStage: lot.freshness.stage,
        urgency: lot.freshness.urgency,
        estimatedShelfLifeHours: lot.freshness.estimatedShelfLifeHours,
        mlSource: lot.freshness.source,
        matchScore: m.totalScore,
        message: `${
          lot.freshness.urgency === 'Critical' || lot.freshness.urgency === 'High'
            ? `[${lot.freshness.urgency.toUpperCase()} URGENCY] `
            : ''
        }${lot.cropName} (${lot.quantityKg} kg, ${lot.freshness.stage}) matched at ${m.totalScore}% compatibility in ${lot.location}.`,
        read: false,
        createdAt: new Date().toISOString(),
      }));

      if (newNotifications.length > 0) {
        lot.status = 'matched';
      }

      await persistHarvestLot(lot);
      await Promise.all(newNotifications.map((n) => persistNotification(n)));

      snapshotGenerationRef.current += 1;
      hasLoadedLotsRef.current = true;
      setHasLoadedLots(true);
      setDataError(null);
      updateSnapshot((prev) => ({
        ...prev,
        lots: sortLotsNewestFirst([
          lot,
          ...prev.lots.filter((l) => l.id !== lot.id),
        ]),
        notifications: dedupeBuyerNotifications([
          ...newNotifications,
          ...prev.notifications,
        ]),
      }));

      return {
        lot,
        matches,
        notifiedCount: newNotifications.length,
      };
    },
    [currentUser, snapshot.users, updateSnapshot]
  );

  const notifyBuyerForLot = useCallback(
    async (lotId: string, match: BuyerMatch) => {
      const lot = snapshot.lots.find((l) => l.id === lotId);
      if (
        !lot ||
        (lot.status !== 'available' && lot.status !== 'matched') ||
        lot.quantityKg <= 0 ||
        lot.freshness.estimatedShelfLifeHours <= 0
      ) {
        return;
      }

      const deterministicId = `match-${match.buyerId}-${lot.id}`;
      const alreadyExists = snapshot.notifications.some(
        (n) =>
          n.id === deterministicId ||
          (n.buyerId === match.buyerId && n.lotId === lot.id)
      );
      if (alreadyExists) return;

      const notif: BuyerNotification = {
        id: deterministicId,
        buyerId: match.buyerId,
        lotId: lot.id,
        cropName: lot.cropName,
        farmerName: lot.farmerName,
        farmerOrganization: lot.farmerOrganization,
        quantityKg: lot.quantityKg,
        pricePerKg: lot.pricePerKg,
        location: lot.location,
        freshnessStage: lot.freshness.stage,
        urgency: lot.freshness.urgency,
        estimatedShelfLifeHours: lot.freshness.estimatedShelfLifeHours,
        mlSource: lot.freshness.source,
        matchScore: match.totalScore,
        message: `Direct match offer from ${lot.farmerName}: ${lot.quantityKg} kg ${lot.cropName} (${lot.freshness.stage}, ₹${lot.pricePerKg}/kg).`,
        read: false,
        createdAt: new Date().toISOString(),
      };

      await persistNotification(notif);
      if (lot.status === 'available') {
        await persistLotStatus(lot.id, 'matched');
      }

      updateSnapshot((prev) => ({
        ...prev,
        lots: prev.lots.map((l) =>
          l.id === lot.id && l.status === 'available'
            ? { ...l, status: 'matched' }
            : l
        ),
        notifications: dedupeBuyerNotifications([notif, ...prev.notifications]),
      }));
    },
    [snapshot.lots, snapshot.notifications, updateSnapshot]
  );

  const markNotificationRead = useCallback(
    async (notifId: string) => {
      await persistNotificationRead(notifId);
      updateSnapshot((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) =>
          n.id === notifId ? { ...n, read: true } : n
        ),
      }));
    },
    [updateSnapshot]
  );

  const markAllNotificationsRead = useCallback(async () => {
    if (!currentUser) return;
    const mine = snapshot.notifications.filter(
      (n) => n.buyerId === currentUser.id && !n.read
    );
    await Promise.all(mine.map((n) => persistNotificationRead(n.id)));
    updateSnapshot((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.buyerId === currentUser.id ? { ...n, read: true } : n
      ),
    }));
  }, [currentUser, snapshot.notifications, updateSnapshot]);

  const markFarmerNotificationRead = useCallback(
    async (notifId: string) => {
      await persistFarmerNotificationRead(notifId);
      updateSnapshot((prev) => ({
        ...prev,
        farmerNotifications: prev.farmerNotifications.map((n) =>
          n.id === notifId ? { ...n, read: true } : n
        ),
      }));
    },
    [updateSnapshot]
  );

  const placeOrder = useCallback(
    async (input: PlaceOrderInput): Promise<PlaceOrderResult> => {
      if (!currentUser || currentUser.role !== 'buyer') {
        throw new Error('Only signed-in buyers can accept lots and place orders.');
      }
      const lot = snapshot.lots.find((l) => l.id === input.lotId);
      if (!lot) {
        throw new Error('Selected harvest lot was not found.');
      }
      if (lot.status !== 'available' && lot.status !== 'matched') {
        throw new Error('This harvest lot is no longer open for purchase.');
      }
      if (lot.freshness.estimatedShelfLifeHours <= 0) {
        throw new Error('This harvest has expired and cannot be ordered.');
      }

      const qty = Number(input.quantityKg);
      if (!Number.isFinite(qty) || qty < 1 || qty > lot.quantityKg) {
        throw new Error(
          `Order quantity must be between 1 and ${lot.quantityKg} kg.`
        );
      }

      const now = new Date().toISOString();
      const orderId = `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const buyerOrg = currentUser.organizationName || currentUser.name;
      const order: HarvestOrder = {
        id: orderId,
        lotId: lot.id,
        cropName: lot.cropName,
        farmerId: lot.farmerId,
        farmerName: lot.farmerName,
        buyerId: currentUser.id,
        buyerName: currentUser.name,
        buyerOrganization: buyerOrg,
        quantityKg: qty,
        agreedPricePerKg: lot.pricePerKg,
        totalAmount: Math.round(qty * lot.pricePerKg),
        pickupWindow: input.pickupWindow,
        freshnessStageAtOrder: lot.freshness.stage,
        urgencyAtOrder: lot.freshness.urgency,
        status: 'pending_farmer_confirmation',
        notes: input.notes,
        createdAt: now,
        updatedAt: now,
      };

      const estRemaining = Math.max(
        0,
        Number((lot.quantityKg - qty).toFixed(2))
      );
      const farmerNotif: FarmerNotification = {
        id: `fnotif-${orderId}`,
        farmerId: lot.farmerId,
        buyerId: currentUser.id,
        buyerName: currentUser.name,
        buyerOrganization: buyerOrg,
        lotId: lot.id,
        orderId,
        cropName: lot.cropName,
        quantityKg: qty,
        remainingStockKg: estRemaining,
        agreedPricePerKg: lot.pricePerKg,
        totalAmount: order.totalAmount,
        pickupWindow: input.pickupWindow,
        message: `${buyerOrg} ordered ${qty} kg of ${lot.cropName} (₹${order.totalAmount.toLocaleString('en-IN')}). Remaining stock: ${estRemaining} kg.`,
        read: false,
        createdAt: now,
      };

      const persistence = await placeOrderWithStockCheck({
        order,
        fallbackLot: lot,
        farmerNotification: farmerNotif,
      });

      const finalFarmerNotif: FarmerNotification = {
        ...farmerNotif,
        remainingStockKg: persistence.remainingStockKg,
        message: `${buyerOrg} ordered ${qty} kg of ${lot.cropName} (₹${order.totalAmount.toLocaleString('en-IN')}). Remaining stock: ${persistence.remainingStockKg} kg.`,
      };

      snapshotGenerationRef.current += 1;
      updateSnapshot((prev) => ({
        ...prev,
        orders: sortOrdersNewestFirst([order, ...prev.orders]),
        lots: prev.lots.map((l) =>
          l.id === lot.id
            ? {
                ...l,
                quantityKg: persistence.remainingStockKg,
                status: persistence.nextLotStatus,
              }
            : l
        ),
        farmerNotifications: [finalFarmerNotif, ...prev.farmerNotifications],
        notifications: prev.notifications.map((n) =>
          n.lotId === lot.id && n.buyerId === currentUser.id
            ? { ...n, read: true }
            : n
        ),
      }));

      return {
        ...order,
        remainingStockKg: persistence.remainingStockKg,
        stockPersistedInFirestore: persistence.stockPersistedInFirestore,
      };
    },
    [currentUser, snapshot.lots, updateSnapshot]
  );

  const updateOrderStatus = useCallback(
    async (orderId: string, status: OrderStatus) => {
      const target = snapshot.orders.find((o) => o.id === orderId);
      if (!target) return;

      const updatedAt = new Date().toISOString();
      await persistOrderStatus(orderId, status, updatedAt);

      let nextLotStatus: HarvestLot['status'] | null = null;
      let restoredQty: number | null = null;

      if (status === 'completed') {
        const linkedLot = snapshot.lots.find((l) => l.id === target.lotId);
        if (!linkedLot || linkedLot.quantityKg <= 0) {
          nextLotStatus = 'completed';
          await persistLotStatus(target.lotId, nextLotStatus);
        }
      } else if (status === 'declined') {
        nextLotStatus = 'available';
        if (isFirebaseConfigured) {
          restoredQty = await restoreLotStockOnOrderDecline({
            lotId: target.lotId,
            restoreQuantityKg: target.quantityKg,
          }).catch(async () => {
            await persistLotStatus(target.lotId, 'available');
            return null;
          });
        } else {
          const linkedLot = snapshot.lots.find((l) => l.id === target.lotId);
          if (linkedLot) {
            const restored = Number(
              (linkedLot.quantityKg + target.quantityKg).toFixed(2)
            );
            restoredQty = linkedLot.originalQuantityKg
              ? Math.min(restored, linkedLot.originalQuantityKg)
              : restored;
          }
        }
      }

      updateSnapshot((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId ? { ...o, status, updatedAt } : o
        ),
        lots: prev.lots.map((l) => {
          if (l.id !== target.lotId) return l;
          return {
            ...l,
            ...(restoredQty !== null ? { quantityKg: restoredQty } : {}),
            ...(nextLotStatus ? { status: nextLotStatus } : {}),
          };
        }),
      }));
    },
    [snapshot.lots, snapshot.orders, updateSnapshot]
  );

  const syncDailyPredictions = useCallback(
    async (lotsToSync?: HarvestLot[]) => {
      const canModifyLotInFirestore = (lot: HarvestLot): boolean => {
        if (!isFirebaseConfigured) return true;
        if (!currentUser) return false;
        if (isAdminUser(currentUser, isFirebaseConfigured)) return true;
        return currentUser.role === 'farmer' && lot.farmerId === currentUser.id;
      };

      const rawTargets = (lotsToSync ?? snapshot.lots).filter(
        (l) => l.status !== 'completed'
      );
      const targetLots = isFirebaseConfigured
        ? rawTargets.filter(canModifyLotInFirestore)
        : rawTargets;

      if (targetLots.length === 0) return 0;

      setIsSyncingPredictions(true);
      try {
        const backfilledInitialByLotId = new Map<
          string,
          InitialImageAnalysis | undefined
        >();
        const storageEnvByLotId = new Map<
          string,
          { condition: StorageCondition; temperatureC: number; humidityPct: number }
        >();

        await Promise.all(
          targetLots.map(async (lot) => {
            const envMeta = STORAGE_CONDITION_META[lot.storageCondition];
            const tempC =
              lot.storageEnvironment?.temperatureC ?? envMeta.defaultTempC;
            const rhPct =
              lot.storageEnvironment?.humidityPct ?? envMeta.defaultHumidityPct;

            let resolvedInitial = lot.initialAnalysis;
            if (
              (!resolvedInitial || !resolvedInitial.imageConfirmed) &&
              lot.imageUrl &&
              lot.imageUrl.startsWith('data:image/')
            ) {
              try {
                resolvedInitial = await classifyProduceImageViaMl(lot.imageUrl);
              } catch {
                // Keep prior initialAnalysis if image ML inference fails for this lot
              }
            }

            backfilledInitialByLotId.set(lot.id, resolvedInitial);
            storageEnvByLotId.set(lot.id, {
              condition: lot.storageCondition,
              temperatureC: tempC,
              humidityPct: rhPct,
            });

            const initScore =
              resolvedInitial?.initialConditionScore ??
              (lot.freshness.stage === 'Fresh'
                ? 0.92
                : lot.freshness.stage === 'Early Spoilage'
                ? 0.6
                : lot.freshness.stage === 'Moderate'
                ? 0.34
                : 0.14);

            await syncLotWithBackendScheduler({
              lotId: lot.id,
              farmerId: lot.farmerId,
              cropName: lot.cropName,
              harvestDate: lot.harvestDate,
              storageCondition: lot.storageCondition,
              storageTemperatureC: tempC,
              storageHumidityPct: rhPct,
              initialConditionScore: initScore,
              initialAnalysis: resolvedInitial,
              predictionHistory: lot.predictionHistory,
              status: lot.status,
            });
          })
        );

        const jobResult = await runBackendDailyPredictionJob();
        const byLotId = new Map(jobResult.lots.map((item) => [item.lotId, item]));
        const targetIds = new Set(targetLots.map((l) => l.id));
        const firestoreUpdates: Array<Promise<void>> = [];

        updateSnapshot((prev) => ({
          ...prev,
          lots: prev.lots.map((lot) => {
            if (!targetIds.has(lot.id)) return lot;
            const updated = byLotId.get(lot.id);
            if (!updated) return lot;

            const env =
              storageEnvByLotId.get(lot.id) ??
              lot.storageEnvironment ?? {
                condition: lot.storageCondition,
                temperatureC: STORAGE_CONDITION_META[lot.storageCondition].defaultTempC,
                humidityPct: STORAGE_CONDITION_META[lot.storageCondition].defaultHumidityPct,
              };

            const resolvedInitial =
              backfilledInitialByLotId.get(lot.id) ?? lot.initialAnalysis;
            const hasConfirmedImage = Boolean(resolvedInitial?.imageConfirmed);

            const nextFreshness = buildMlFreshnessAssessment({
              cropName: lot.cropName,
              storageTemperatureC: env.temperatureC,
              storageHumidityPct: env.humidityPct,
              initialAnalysis: resolvedInitial,
              currentPrediction: updated.currentPrediction,
              hasUploadedImage: hasConfirmedImage,
              imageTelemetry: lot.freshness.imageTelemetry,
            });

            const patch: Partial<HarvestLot> = {
              freshness: nextFreshness,
              storageEnvironment: env,
              ...(resolvedInitial ? { initialAnalysis: resolvedInitial } : {}),
              currentPrediction: updated.currentPrediction,
              predictionHistory: updated.predictionHistory,
              dailyTimeline: updated.dailyTimeline,
            };

            if (canModifyLotInFirestore(lot)) {
              firestoreUpdates.push(persistLotFreshnessUpdate(lot.id, patch));
            }

            return {
              ...lot,
              ...patch,
            };
          }),
        }));

        await Promise.allSettled(firestoreUpdates);
        setLastDailySyncAt(jobResult.ranAt);
        void refreshMlStatus();
        return targetLots.length;
      } catch {
        return 0;
      } finally {
        setIsSyncingPredictions(false);
      }
    },
    [currentUser, refreshMlStatus, snapshot.lots, updateSnapshot]
  );

  // Automatic daily catch-up sync when active lots lack today's ML prediction
  useEffect(() => {
    if (isLoading || isDataLoading || !currentUser || snapshot.lots.length === 0) return;
    if (mlStatus.checked && !mlStatus.reachable) return;
    if (isFirebaseConfigured && currentUser.role === 'buyer') return;

    const todayStr = new Date().toISOString().split('T')[0];
    const ownedOrAllLots =
      isFirebaseConfigured && currentUser.role === 'farmer'
        ? snapshot.lots.filter((l) => l.farmerId === currentUser.id)
        : snapshot.lots;

    const needsTodayUpdate = ownedOrAllLots.some(
      (l) =>
        l.status !== 'completed' &&
        (l.currentPrediction?.date !== todayStr ||
          l.freshness.source === 'demo_heuristic' ||
          (Boolean(l.imageUrl?.startsWith('data:image/')) &&
            !l.initialAnalysis?.imageConfirmed))
    );
    if (needsTodayUpdate && !isSyncingPredictions) {
      void syncDailyPredictions(ownedOrAllLots);
    }
    // Run when user, initial lot count, or ML backend reachability stabilizes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, isDataLoading, currentUser?.id, snapshot.lots.length, mlStatus.reachable]);

  const isAuthorizedAdmin = useMemo(
    () => isAdminUser(currentUser, isFirebaseConfigured),
    [currentUser]
  );

  const toggleUserVerified = useCallback(
    (userId: string) => {
      if (!isAuthorizedAdmin) return;
      const target = snapshot.users.find((u) => u.id === userId);
      if (target) {
        void persistUserVerified(userId, !target.verified);
      }
      updateSnapshot((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === userId ? { ...u, verified: !u.verified } : u
        ),
      }));
    },
    [isAuthorizedAdmin, snapshot.users, updateSnapshot]
  );

  const resetDemoData = useCallback(() => {
    const fresh = resetDemoStorage();
    setSnapshot(fresh);
    if (currentUser) {
      const refreshedUser =
        fresh.users.find((u) => u.id === currentUser.id) ?? null;
      setCurrentUser(refreshedUser);
    }
  }, [currentUser]);

  const myNotifications = useMemo(() => {
    if (!currentUser) return [];
    const list = isAdminUser(currentUser, isFirebaseConfigured)
      ? snapshot.notifications
      : snapshot.notifications.filter((n) => n.buyerId === currentUser.id);
    return dedupeBuyerNotifications(list);
  }, [currentUser, snapshot.notifications]);

  const myFarmerNotifications = useMemo(() => {
    if (!currentUser || currentUser.role !== 'farmer') return [];
    const saved = snapshot.farmerNotifications.filter(
      (n) => n.farmerId === currentUser.id
    );
    const savedOrderIds = new Set(saved.map((n) => n.orderId));
    const derivedFromPendingOrders: FarmerNotification[] = snapshot.orders
      .filter(
        (o) =>
          o.farmerId === currentUser.id &&
          o.status === 'pending_farmer_confirmation' &&
          !savedOrderIds.has(o.id)
      )
      .map((o) => {
        const linkedLot = snapshot.lots.find((l) => l.id === o.lotId);
        const remKg = linkedLot?.quantityKg ?? 0;
        return {
          id: `derived-${o.id}`,
          farmerId: o.farmerId,
          buyerId: o.buyerId,
          buyerName: o.buyerName,
          buyerOrganization: o.buyerOrganization,
          lotId: o.lotId,
          orderId: o.id,
          cropName: o.cropName,
          quantityKg: o.quantityKg,
          remainingStockKg: remKg,
          agreedPricePerKg: o.agreedPricePerKg,
          totalAmount: o.totalAmount,
          pickupWindow: o.pickupWindow,
          message: `${o.buyerOrganization} ordered ${o.quantityKg} kg of ${o.cropName} (₹${o.totalAmount.toLocaleString('en-IN')}). Remaining stock: ${remKg} kg.`,
          read: false,
          createdAt: o.createdAt,
        };
      });

    return [...saved, ...derivedFromPendingOrders].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }, [currentUser, snapshot.farmerNotifications, snapshot.lots, snapshot.orders]);

  const unreadCount = useMemo(
    () => myNotifications.filter((n) => !n.read).length,
    [myNotifications]
  );

  const value: AppContextValue = {
    isFirebaseConfigured,
    isLoading,
    isDataLoading,
    isOrdersLoading,
    hasLoadedLots,
    hasLoadedOrders,
    dataError,
    currentUser,
    isAuthorizedAdmin,
    users: snapshot.users,
    lots: snapshot.lots,
    notifications: snapshot.notifications,
    farmerNotifications: snapshot.farmerNotifications,
    orders: snapshot.orders,
    myNotifications,
    myFarmerNotifications,
    unreadCount,
    refreshWorkspace,
    register,
    login,
    loginWithGoogle,
    completeGoogleRegistration,
    loginAsDemoUser,
    logout,
    createHarvestLot,
    notifyBuyerForLot,
    syncDailyPredictions,
    isSyncingPredictions,
    lastDailySyncAt,
    mlStatus,
    refreshMlStatus,
    markNotificationRead,
    markAllNotificationsRead,
    markFarmerNotificationRead,
    placeOrder,
    updateOrderStatus,
    toggleUserVerified,
    resetDemoData,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider.');
  }
  return ctx;
}
