import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Capacitor } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  setPersistence,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  generateDocId,
  getCurrentTimeBangla,
  getInitials,
  getTodayISO,
  sanitizeCode,
} from '../constants/assets';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import {
  VALIDATION,
  type PaymentEntry,
  type PaymentType,
  type ProductCodeItem,
  type RouteId,
  type StaffMember,
  type StockTransaction,
  type TransactionType,
} from '../types';

export interface StaffCodeHolding {
  code: string;
  imageKey: string;
  qty: number;
}

export interface StaffAggregate {
  staff: StaffMember;
  heldTotal: number;
  byCode: StaffCodeHolding[];
  paidTotal: number;
}

export interface CodeAggregate {
  code: string;
  name: string;
  imageKey: string;
  defaultPrice: number;
  totalHeld: number;
  holders: { staffId: string; staffName: string; qty: number }[];
  productDoc?: ProductCodeItem;
}

export interface NameSummary {
  name: string;
  initials: string;
  qty: number;
  value: number;
  count: number;
}

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'success' | 'error' | 'info';
}

interface StoreContextValue {
  route: RouteId;
  setRoute: (route: RouteId) => void;
  dailyEntryTab: number;
  openDailyEntry: (tabIndex?: number) => void;
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
  user: User | null;
  authReady: boolean;
  authLoading: boolean;
  dataLoading: boolean;
  signInWithGoogle: () => Promise<{ ok: boolean; message?: string }>;
  signInWithEmail: (email: string, password: string, remember: boolean) => Promise<{ ok: boolean; message?: string }>;
  signUpWithEmail: (email: string, password: string, remember: boolean) => Promise<{ ok: boolean; message?: string }>;
  resetPassword: (email: string) => Promise<{ ok: boolean; message?: string }>;
  signOutUser: () => Promise<void>;
  staff: StaffMember[];
  productCodes: ProductCodeItem[];
  transactions: StockTransaction[];
  payments: PaymentEntry[];
  staffAggregates: StaffAggregate[];
  codeAggregates: CodeAggregate[];
  sellSummaries: NameSummary[];
  buySummaries: NameSummary[];
  totalStockInHand: number;
  activeStaffCount: number;
  todayStats: { issued: number; returned: number; sold: number; bought: number };
  financialTotals: {
    issuedValue: number;
    returnedValue: number;
    soldQty: number;
    soldValue: number;
    boughtQty: number;
    boughtValue: number;
    totalPaid: number;
  };
  saveStaff: (input: {
    id?: string;
    name: string;
    phone: string;
    address: string;
    photoUrl: string;
    active: boolean;
  }) => Promise<void>;
  saveStaffPin: (input: {
    id: string;
    address: string;
    lat: string;
    lng: string;
    pinX: number;
    pinY: number;
  }) => Promise<void>;
  deleteStaff: (id: string) => Promise<void>;
  saveProductCode: (input: {
    id?: string;
    code: string;
    name: string;
    imageKey: string;
    defaultPrice: number;
  }) => Promise<void>;
  deleteProductCode: (id: string) => Promise<void>;
  addTransaction: (input: {
    type: TransactionType;
    staffId: string;
    customStaffName?: string;
    code: string;
    imageKey?: string;
    qty: number;
    price: number;
  }) => Promise<void>;
  deleteTransaction: (id: string) => Promise<void>;
  savePayment: (input: {
    id?: string;
    staffId: string;
    type: PaymentType;
    amount: number;
    note: string;
    dateISO: string;
  }) => Promise<void>;
  deletePayment: (id: string) => Promise<void>;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Number.isFinite(val) ? val : min));
}

const PHOTO_DATA_URI_REGEX = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

function sanitizePhotoUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('https://')) {
    return trimmed.slice(0, VALIDATION.MAX_PHOTO_URL_LEN);
  }
  if (trimmed.length <= VALIDATION.MAX_PHOTO_DATA_LEN && PHOTO_DATA_URI_REGEX.test(trimmed)) {
    return trimmed;
  }
  return '';
}

function sanitizePhone(raw: string): string {
  return raw.replace(/[^0-9+\-\s()]/g, '').trim().slice(0, VALIDATION.MAX_PHONE_LEN);
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [route, setRouteRaw] = useState<RouteId>('home');
  const [dailyEntryTab, setDailyEntryTab] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);

  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [productCodes, setProductCodes] = useState<ProductCodeItem[]>([]);
  const [transactions, setTransactions] = useState<StockTransaction[]>([]);
  const [payments, setPayments] = useState<PaymentEntry[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((text: string, tone: ToastMessage['tone'] = 'success') => {
    const id = generateDocId('toast');
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const setRoute = useCallback((next: RouteId) => {
    setRouteRaw(next);
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openDailyEntry = useCallback((tabIndex = 0) => {
    setDailyEntryTab(clamp(tabIndex, 0, 3));
    setRouteRaw('daily-entry');
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setStaff([]);
        setProductCodes([]);
        setTransactions([]);
        setPayments([]);
        setDataLoading(false);
      }
    });
    return unsub;
  }, []);

  // Live Firestore subscriptions scoped to authenticated owner
  useEffect(() => {
    const uid = user?.uid;
    if (!authReady || !uid) return;

    setDataLoading(true);
    let settled = 0;
    const markSettled = () => {
      settled += 1;
      if (settled >= 4) setDataLoading(false);
    };

    const staffPath = `users/${uid}/staff`;
    const unsubStaff = onSnapshot(
      query(collection(db, staffPath), where('ownerId', '==', uid), limit(200)),
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<StaffMember, 'id'>) }))
          .sort((a, b) => a.name.localeCompare(b.name, 'bn'));
        setStaff(rows);
        markSettled();
      },
      (error) => {
        setDataLoading(false);
        handleFirestoreError(error, OperationType.LIST, staffPath);
      },
    );

    const codesPath = `users/${uid}/productCodes`;
    const unsubCodes = onSnapshot(
      query(collection(db, codesPath), where('ownerId', '==', uid), limit(200)),
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ProductCodeItem, 'id'>) }))
          .sort((a, b) => a.code.localeCompare(b.code));
        setProductCodes(rows);
        markSettled();
      },
      (error) => {
        setDataLoading(false);
        handleFirestoreError(error, OperationType.LIST, codesPath);
      },
    );

    const txPath = `users/${uid}/transactions`;
    const unsubTx = onSnapshot(
      query(collection(db, txPath), where('ownerId', '==', uid), limit(500)),
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<StockTransaction, 'id'>) }))
          .sort((a, b) => {
            const cmp = b.dateISO.localeCompare(a.dateISO);
            if (cmp !== 0) return cmp;
            return b.id.localeCompare(a.id);
          });
        setTransactions(rows);
        markSettled();
      },
      (error) => {
        setDataLoading(false);
        handleFirestoreError(error, OperationType.LIST, txPath);
      },
    );

    const payPath = `users/${uid}/payments`;
    const unsubPay = onSnapshot(
      query(collection(db, payPath), where('ownerId', '==', uid), limit(500)),
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentEntry, 'id'>) }))
          .sort((a, b) => {
            const cmp = b.dateISO.localeCompare(a.dateISO);
            if (cmp !== 0) return cmp;
            return b.id.localeCompare(a.id);
          });
        setPayments(rows);
        markSettled();
      },
      (error) => {
        setDataLoading(false);
        handleFirestoreError(error, OperationType.LIST, payPath);
      },
    );

    return () => {
      unsubStaff();
      unsubCodes();
      unsubTx();
      unsubPay();
    };
  }, [authReady, user?.uid]);

  const mapAuthError = (error: unknown): string => {
    const code = (error as { code?: string })?.code ?? '';
    switch (code) {
      case 'auth/invalid-email':
        return 'সঠিক ইমেইল ঠিকানা দিন।';
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'ইমেইল অথবা পাসওয়ার্ড সঠিক নয়।';
      case 'auth/email-already-in-use':
        return 'এই ইমেইল দিয়ে ইতিমধ্যেই অ্যাকাউন্ট খোলা আছে।';
      case 'auth/weak-password':
        return 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের দিন।';
      case 'auth/too-many-requests':
        return 'অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।';
      case 'auth/operation-not-allowed':
        return 'ইমেইল লগইন চালু নেই। নিচের Google বাটন দিয়ে লগইন করুন।';
      case 'auth/unauthorized-domain': {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        return host
          ? `এই ডোমেইনটি (${host}) Firebase Authorized Domains-এ যুক্ত নেই।`
          : 'এই ডোমেইনটি Firebase Authorized Domains-এ যুক্ত নেই।';
      }
      case 'auth/popup-blocked':
        return 'ব্রাউজার পপআপ ব্লক করেছে। পপআপ অনুমতি দিন অথবা Chrome ব্রাউজার থেকে চেষ্টা করুন।';
      case 'auth/operation-not-supported-in-this-environment':
        return 'এই ব্রাউজার বা অ্যাপে Google পপআপ সাপোর্ট করে না। ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।';
      case 'auth/network-request-failed':
        return 'ইন্টারনেট সংযোগ পরীক্ষা করুন।';
      default:
        return code ? `লগইন করা যায়নি (${code})।` : 'লগইন করা যায়নি। আবার চেষ্টা করুন।';
    }
  };

  const signInWithGoogle = useCallback(async (): Promise<{ ok: boolean; message?: string }> => {
    setAuthLoading(true);
    try {
      if (Capacitor.isNativePlatform()) {
        const w = window as unknown as { __nativeGoogleInit?: boolean };
        if (!w.__nativeGoogleInit) {
          await SocialLogin.initialize({
            google: {
              webClientId: firebaseConfig.oAuthClientId,
              mode: 'online',
              skipAuthOnlyAuthorizationAfterSignIn: true,
            },
          });
          w.__nativeGoogleInit = true;
        }

        const loginRes = await SocialLogin.login({
          provider: 'google',
          options: {
            scopes: ['email', 'profile'],
            style: 'standard',
          },
        });

        if (loginRes.result.responseType !== 'online' || !loginRes.result.idToken) {
          const msg = 'Google থেকে আইডি টোকেন পাওয়া যায়নি। আবার চেষ্টা করুন।';
          pushToast(msg, 'error');
          return { ok: false, message: msg };
        }

        const credential = GoogleAuthProvider.credential(loginRes.result.idToken);
        await signInWithCredential(auth, credential);
        pushToast('সফলভাবে লগইন হয়েছে');
        return { ok: true };
      }

      await signInWithPopup(auth, googleProvider);
      pushToast('সফলভাবে লগইন হয়েছে');
      return { ok: true };
    } catch (error) {
      const errObj = error as { code?: string; message?: string };
      const code = String(errObj?.code ?? '');
      const rawMsg = String(errObj?.message ?? '');

      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'USER_CANCELLED' ||
        /cancel/i.test(rawMsg)
      ) {
        return { ok: false };
      }

      if (
        /\b10\b|DEVELOPER_ERROR|No credential|reauth|SHA|misconfigured|28444/i.test(rawMsg) ||
        code === '10'
      ) {
        const msg =
          'Android Google লগইনের জন্য Firebase Console-এ com.tupirhisab.app ও GitHub Actions-এর SHA-1 fingerprint যোগ করতে হবে।';
        pushToast(msg, 'error');
        return { ok: false, message: msg };
      }

      const msg = code.startsWith('auth/')
        ? mapAuthError(error)
        : rawMsg
          ? `Google লগইন করা যায়নি (${rawMsg.slice(0, 90)})।`
          : 'Google লগইন করা যায়নি। আবার চেষ্টা করুন।';
      pushToast(msg, 'error');
      return { ok: false, message: msg };
    } finally {
      setAuthLoading(false);
    }
  }, [pushToast]);

  const signInWithEmail = useCallback(
    async (email: string, password: string, remember: boolean) => {
      const cleanEmail = email.trim();
      if (!cleanEmail || !password) {
        return { ok: false, message: 'ইমেইল ও পাসওয়ার্ড লিখুন।' };
      }
      setAuthLoading(true);
      try {
        await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
        await signInWithEmailAndPassword(auth, cleanEmail, password);
        pushToast('সফলভাবে লগইন হয়েছে');
        return { ok: true };
      } catch (error) {
        return { ok: false, message: mapAuthError(error) };
      } finally {
        setAuthLoading(false);
      }
    },
    [pushToast],
  );

  const signUpWithEmail = useCallback(
    async (email: string, password: string, remember: boolean) => {
      const cleanEmail = email.trim();
      if (!cleanEmail || !password) {
        return { ok: false, message: 'ইমেইল ও পাসওয়ার্ড লিখুন।' };
      }
      if (password.length < 6) {
        return { ok: false, message: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের দিন।' };
      }
      setAuthLoading(true);
      try {
        await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
        await createUserWithEmailAndPassword(auth, cleanEmail, password);
        pushToast('নতুন অ্যাকাউন্ট তৈরি হয়েছে');
        return { ok: true };
      } catch (error) {
        return { ok: false, message: mapAuthError(error) };
      } finally {
        setAuthLoading(false);
      }
    },
    [pushToast],
  );

  const resetPassword = useCallback(async (email: string) => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      return { ok: false, message: 'পাসওয়ার্ড রিসেট করতে ইমেইল লিখুন।' };
    }
    setAuthLoading(true);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      return { ok: true, message: 'পাসওয়ার্ড রিসেট লিংক আপনার ইমেইলে পাঠানো হয়েছে।' };
    } catch (error) {
      return { ok: false, message: mapAuthError(error) };
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    try {
      if (Capacitor.isNativePlatform()) {
        await SocialLogin.logout({ provider: 'google' }).catch(() => {});
      }
      await signOut(auth);
      pushToast('লগআউট হয়েছে', 'info');
    } catch {
      pushToast('লগআউট করা যায়নি', 'error');
    }
  }, [pushToast]);

  // ─── Analytics (বেচা ও কিনা completely decoupled from stock) ──────────────
  const analytics = useMemo(() => {
    const today = getTodayISO();

    const paidByStaff = new Map<string, number>();
    let totalPaid = 0;
    for (const p of payments) {
      paidByStaff.set(p.staffId, (paidByStaff.get(p.staffId) ?? 0) + p.amount);
      totalPaid += p.amount;
    }

    const stockByStaffAndCode = new Map<string, Map<string, { qty: number; imageKey: string }>>();
    const stockByCode = new Map<
      string,
      { qty: number; imageKey: string; holders: Map<string, { staffName: string; qty: number }> }
    >();

    let issuedToday = 0;
    let returnedToday = 0;
    let soldToday = 0;
    let boughtToday = 0;
    let issuedValue = 0;
    let returnedValue = 0;
    let soldQty = 0;
    let soldValue = 0;
    let boughtQty = 0;
    let boughtValue = 0;

    const sellMap = new Map<string, NameSummary>();
    const buyMap = new Map<string, NameSummary>();

    for (const tx of transactions) {
      if (tx.type === 'নেয়া') {
        issuedValue += tx.price;
        if (tx.dateISO === today) issuedToday += tx.qty;
      } else if (tx.type === 'জমা') {
        returnedValue += tx.price;
        if (tx.dateISO === today) returnedToday += tx.qty;
      } else if (tx.type === 'বেচা') {
        soldQty += tx.qty;
        soldValue += tx.price;
        if (tx.dateISO === today) soldToday += tx.qty;
        const key = tx.staffName.trim() || 'ক্রেতা';
        const cur = sellMap.get(key) ?? {
          name: key,
          initials: tx.staffInitials || getInitials(key),
          qty: 0,
          value: 0,
          count: 0,
        };
        cur.qty += tx.qty;
        cur.value += tx.price;
        cur.count += 1;
        sellMap.set(key, cur);
        continue;
      } else if (tx.type === 'কিনা') {
        boughtQty += tx.qty;
        boughtValue += tx.price;
        if (tx.dateISO === today) boughtToday += tx.qty;
        const key = tx.staffName.trim() || 'বিক্রেতা';
        const cur = buyMap.get(key) ?? {
          name: key,
          initials: tx.staffInitials || getInitials(key),
          qty: 0,
          value: 0,
          count: 0,
        };
        cur.qty += tx.qty;
        cur.value += tx.price;
        cur.count += 1;
        buyMap.set(key, cur);
        continue;
      }

      // Only নেয়া (+) and জমা (-) affect held stock
      const delta = tx.type === 'নেয়া' ? tx.qty : -tx.qty;
      let staffMap = stockByStaffAndCode.get(tx.staffId);
      if (!staffMap) {
        staffMap = new Map();
        stockByStaffAndCode.set(tx.staffId, staffMap);
      }
      const prevStaffCode = staffMap.get(tx.code);
      staffMap.set(tx.code, {
        qty: (prevStaffCode?.qty ?? 0) + delta,
        imageKey: tx.imageKey || prevStaffCode?.imageKey || 'classic_white',
      });

      let codeEntry = stockByCode.get(tx.code);
      if (!codeEntry) {
        codeEntry = { qty: 0, imageKey: tx.imageKey || 'classic_white', holders: new Map() };
        stockByCode.set(tx.code, codeEntry);
      }
      codeEntry.qty += delta;
      const prevHolder = codeEntry.holders.get(tx.staffId);
      codeEntry.holders.set(tx.staffId, {
        staffName: tx.staffName,
        qty: (prevHolder?.qty ?? 0) + delta,
      });
    }

    const staffAggregates: StaffAggregate[] = staff.map((s) => {
      const codeMap = stockByStaffAndCode.get(s.id);
      const byCode: StaffCodeHolding[] = [];
      let heldTotal = 0;
      if (codeMap) {
        for (const [code, info] of codeMap.entries()) {
          if (info.qty > 0) {
            byCode.push({ code, imageKey: info.imageKey, qty: info.qty });
            heldTotal += info.qty;
          }
        }
      }
      byCode.sort((a, b) => b.qty - a.qty);
      return {
        staff: s,
        heldTotal,
        byCode,
        paidTotal: paidByStaff.get(s.id) ?? 0,
      };
    });

    const allCodesMap = new Map<string, CodeAggregate>();
    for (const pc of productCodes) {
      allCodesMap.set(pc.code, {
        code: pc.code,
        name: pc.name,
        imageKey: pc.imageKey,
        defaultPrice: pc.defaultPrice,
        totalHeld: 0,
        holders: [],
        productDoc: pc,
      });
    }

    for (const [code, entry] of stockByCode.entries()) {
      const existing = allCodesMap.get(code) ?? {
        code,
        name: '',
        imageKey: entry.imageKey,
        defaultPrice: 0,
        totalHeld: 0,
        holders: [],
      };
      const holders = Array.from(entry.holders.entries())
        .filter(([, h]) => h.qty > 0)
        .map(([staffId, h]) => ({ staffId, staffName: h.staffName, qty: h.qty }))
        .sort((a, b) => b.qty - a.qty);
      existing.holders = holders;
      existing.totalHeld = holders.reduce((s, h) => s + h.qty, 0);
      if (!existing.imageKey) existing.imageKey = entry.imageKey;
      allCodesMap.set(code, existing);
    }

    const codeAggregates = Array.from(allCodesMap.values()).sort((a, b) =>
      a.code.localeCompare(b.code),
    );
    const totalStockInHand = staffAggregates.reduce((s, a) => s + a.heldTotal, 0);
    const activeStaffCount = staff.filter((s) => s.active).length;

    return {
      staffAggregates,
      codeAggregates,
      sellSummaries: Array.from(sellMap.values()).sort((a, b) => b.value - a.value),
      buySummaries: Array.from(buyMap.values()).sort((a, b) => b.value - a.value),
      totalStockInHand,
      activeStaffCount,
      todayStats: {
        issued: issuedToday,
        returned: returnedToday,
        sold: soldToday,
        bought: boughtToday,
      },
      financialTotals: {
        issuedValue,
        returnedValue,
        soldQty,
        soldValue,
        boughtQty,
        boughtValue,
        totalPaid,
      },
    };
  }, [staff, productCodes, transactions, payments]);

  // ─── Mutations (offline-friendly with automatic cloud sync) ───────────────
  const commitWrite = useCallback(
    async (
      writePromise: Promise<void>,
      op: OperationType,
      path: string,
      successMsg: string,
      tone: ToastMessage['tone'] = 'success',
    ) => {
      const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
      if (isOffline) {
        // Firestore already queued the write in IndexedDB and updated local onSnapshot listeners.
        writePromise.catch((error) => {
          console.error('Deferred offline Firestore write failed:', { op, path, error });
          pushToast('অনলাইনে সিংক করা যায়নি', 'error');
        });
        pushToast(`${successMsg} (অফলাইনে সেভ হয়েছে)`, tone);
        return;
      }
      try {
        await writePromise;
        pushToast(successMsg, tone);
      } catch (error) {
        handleFirestoreError(error, op, path);
      }
    },
    [pushToast],
  );

  const saveStaff = useCallback(
    async (input: {
      id?: string;
      name: string;
      phone: string;
      address: string;
      photoUrl: string;
      active: boolean;
    }) => {
      const name = input.name.trim().slice(0, VALIDATION.MAX_NAME_LEN);
      if (!name) return;
      const initials = getInitials(name).slice(0, VALIDATION.MAX_INITIALS_LEN);
      const phone = sanitizePhone(input.phone);
      const address = input.address.trim().slice(0, VALIDATION.MAX_ADDRESS_LEN);
      const photoUrl = sanitizePhotoUrl(input.photoUrl);
      const active = Boolean(input.active);

      if (!user) {
        pushToast('প্রথমে লগইন করুন', 'error');
        return;
      }

      const uid = user.uid;
      const id = input.id || generateDocId('stf');
      const path = `users/${uid}/staff/${id}`;
      if (input.id) {
        await commitWrite(
          updateDoc(doc(db, path), {
            name,
            initials,
            phone,
            photoUrl,
            address,
            active,
            updatedAt: serverTimestamp(),
          }),
          OperationType.UPDATE,
          path,
          'কর্মীর তথ্য সেভ হয়েছে',
        );
      } else {
        await commitWrite(
          setDoc(doc(db, path), {
            ownerId: uid,
            name,
            initials,
            phone,
            photoUrl,
            address,
            lat: '23.8103',
            lng: '90.4125',
            pinX: 50,
            pinY: 45,
            pinned: false,
            active,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
          OperationType.CREATE,
          path,
          'নতুন কর্মী যোগ হয়েছে',
        );
      }
    },
    [user, pushToast, commitWrite],
  );

  const saveStaffPin = useCallback(
    async (input: {
      id: string;
      address: string;
      lat: string;
      lng: string;
      pinX: number;
      pinY: number;
    }) => {
      const address = input.address.trim().slice(0, VALIDATION.MAX_ADDRESS_LEN);
      const lat = input.lat.trim().slice(0, VALIDATION.MAX_COORD_LEN);
      const lng = input.lng.trim().slice(0, VALIDATION.MAX_COORD_LEN);
      const pinX = clamp(Math.round(input.pinX), 0, 100);
      const pinY = clamp(Math.round(input.pinY), 0, 100);

      if (!user) {
        pushToast('প্রথমে লগইন করুন', 'error');
        return;
      }

      const path = `users/${user.uid}/staff/${input.id}`;
      await commitWrite(
        updateDoc(doc(db, path), {
          address,
          lat,
          lng,
          pinX,
          pinY,
          pinned: true,
          updatedAt: serverTimestamp(),
        }),
        OperationType.UPDATE,
        path,
        'লোকেশন পিন সেভ হয়েছে',
      );
    },
    [user, pushToast, commitWrite],
  );

  const deleteStaff = useCallback(
    async (id: string) => {
      if (!user) {
        pushToast('প্রথমে লগইন করুন', 'error');
        return;
      }
      const path = `users/${user.uid}/staff/${id}`;
      await commitWrite(
        deleteDoc(doc(db, path)),
        OperationType.DELETE,
        path,
        'কর্মী মুছে ফেলা হয়েছে',
        'info',
      );
    },
    [user, pushToast, commitWrite],
  );

  const saveProductCode = useCallback(
    async (input: {
      id?: string;
      code: string;
      name: string;
      imageKey: string;
      defaultPrice: number;
    }) => {
      const code = sanitizeCode(input.code);
      const name = input.name.trim().slice(0, VALIDATION.MAX_NAME_LEN);
      const imageKey = (input.imageKey.trim() || 'classic_white').slice(
        0,
        VALIDATION.MAX_IMAGE_KEY_LEN,
      );
      const defaultPrice = clamp(Math.round(input.defaultPrice || 0), 0, VALIDATION.MAX_AMOUNT);

      if (!user) {
        pushToast('প্রথমে লগইন করুন', 'error');
        return;
      }

      const uid = user.uid;
      const docId = input.id || code;
      const path = `users/${uid}/productCodes/${docId}`;
      if (input.id) {
        await commitWrite(
          updateDoc(doc(db, path), {
            name,
            imageKey,
            defaultPrice,
            updatedAt: serverTimestamp(),
          }),
          OperationType.UPDATE,
          path,
          'প্রোডাক্ট কোড সেভ হয়েছে',
        );
      } else {
        await commitWrite(
          setDoc(doc(db, path), {
            ownerId: uid,
            code,
            name,
            imageKey,
            defaultPrice,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
          OperationType.CREATE,
          path,
          'প্রোডাক্ট কোড সেভ হয়েছে',
        );
      }
    },
    [user, pushToast, commitWrite],
  );

  const deleteProductCode = useCallback(
    async (id: string) => {
      if (!user) {
        pushToast('প্রথমে লগইন করুন', 'error');
        return;
      }
      const path = `users/${user.uid}/productCodes/${id}`;
      await commitWrite(
        deleteDoc(doc(db, path)),
        OperationType.DELETE,
        path,
        'প্রোডাক্ট কোড মুছে ফেলা হয়েছে',
        'info',
      );
    },
    [user, pushToast, commitWrite],
  );

  const addTransaction = useCallback(
    async (input: {
      type: TransactionType;
      staffId: string;
      customStaffName?: string;
      code: string;
      imageKey?: string;
      qty: number;
      price: number;
    }) => {
      const isSell = input.type === 'বেচা';
      const isBuy = input.type === 'কিনা';
      const isStandalone = isSell || isBuy;

      const qty = clamp(Math.round(input.qty), 1, VALIDATION.MAX_QTY);
      const price = clamp(Math.round(input.price), 0, VALIDATION.MAX_AMOUNT);
      const dateISO = getTodayISO();
      const timeLabel = getCurrentTimeBangla().slice(0, VALIDATION.MAX_TIME_LABEL_LEN);

      let staffId = input.staffId;
      let staffName = '';
      let staffInitials = '';
      let code = 'GENERAL';
      let imageKey = input.imageKey || 'classic_white';

      if (isStandalone) {
        staffId = isSell ? 'custom_sell' : 'custom_buy';
        staffName = (input.customStaffName || '').trim().slice(0, VALIDATION.MAX_NAME_LEN);
        if (!staffName) {
          pushToast('নাম লিখুন', 'error');
          return;
        }
        staffInitials = getInitials(staffName).slice(0, VALIDATION.MAX_INITIALS_LEN);
        code = 'GENERAL';
      } else {
        const emp = staff.find((s) => s.id === input.staffId);
        if (!emp) {
          pushToast('একজন কর্মী নির্বাচন করুন', 'error');
          return;
        }
        staffId = emp.id;
        staffName = emp.name.slice(0, VALIDATION.MAX_NAME_LEN);
        staffInitials = emp.initials.slice(0, VALIDATION.MAX_INITIALS_LEN);
        code = sanitizeCode(input.code);
        const catalog = productCodes.find((c) => c.code === code);
        imageKey = (input.imageKey || catalog?.imageKey || 'classic_white').slice(
          0,
          VALIDATION.MAX_IMAGE_KEY_LEN,
        );
      }

      const id = generateDocId('tx');
      const groupId = generateDocId('grp');

      if (!user) {
        pushToast('প্রথমে লগইন করুন', 'error');
        return;
      }

      const path = `users/${user.uid}/transactions/${id}`;
      await commitWrite(
        setDoc(doc(db, path), {
          ownerId: user.uid,
          groupId,
          type: input.type,
          staffId,
          staffName,
          staffInitials,
          code,
          imageKey,
          qty,
          price,
          dateISO,
          timeLabel,
          createdAt: serverTimestamp(),
        }),
        OperationType.CREATE,
        path,
        `${input.type} এন্ট্রি সেভ হয়েছে`,
      );
    },
    [user, staff, productCodes, pushToast, commitWrite],
  );

  const deleteTransaction = useCallback(
    async (id: string) => {
      if (!user) {
        pushToast('প্রথমে লগইন করুন', 'error');
        return;
      }
      const path = `users/${user.uid}/transactions/${id}`;
      await commitWrite(
        deleteDoc(doc(db, path)),
        OperationType.DELETE,
        path,
        'এন্ট্রি মুছে ফেলা হয়েছে',
        'info',
      );
    },
    [user, pushToast, commitWrite],
  );

  const savePayment = useCallback(
    async (input: {
      id?: string;
      staffId: string;
      type: PaymentType;
      amount: number;
      note: string;
      dateISO: string;
    }) => {
      const amount = clamp(Math.round(input.amount), 1, VALIDATION.MAX_AMOUNT);
      const note = input.note.trim().slice(0, VALIDATION.MAX_NOTE_LEN);

      if (input.id) {
        if (!user) {
          pushToast('প্রথমে লগইন করুন', 'error');
          return;
        }
        const path = `users/${user.uid}/payments/${input.id}`;
        await commitWrite(
          updateDoc(doc(db, path), {
            type: input.type,
            amount,
            note,
            updatedAt: serverTimestamp(),
          }),
          OperationType.UPDATE,
          path,
          'পেমেন্ট আপডেট হয়েছে',
        );
        return;
      }

      const emp = staff.find((s) => s.id === input.staffId);
      if (!emp) {
        pushToast('একজন কর্মী নির্বাচন করুন', 'error');
        return;
      }

      const id = generateDocId('pay');
      const dateISO = VALIDATION.DATE_REGEX.test(input.dateISO) ? input.dateISO : getTodayISO();
      const timeLabel = getCurrentTimeBangla().slice(0, VALIDATION.MAX_TIME_LABEL_LEN);

      if (!user) {
        pushToast('প্রথমে লগইন করুন', 'error');
        return;
      }

      const path = `users/${user.uid}/payments/${id}`;
      await commitWrite(
        setDoc(doc(db, path), {
          ownerId: user.uid,
          staffId: emp.id,
          staffName: emp.name.slice(0, VALIDATION.MAX_NAME_LEN),
          staffInitials: emp.initials.slice(0, VALIDATION.MAX_INITIALS_LEN),
          type: input.type,
          amount,
          note,
          dateISO,
          timeLabel,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        OperationType.CREATE,
        path,
        'পেমেন্ট সেভ হয়েছে',
      );
    },
    [user, staff, pushToast, commitWrite],
  );

  const deletePayment = useCallback(
    async (id: string) => {
      if (!user) {
        pushToast('প্রথমে লগইন করুন', 'error');
        return;
      }
      const path = `users/${user.uid}/payments/${id}`;
      await commitWrite(
        deleteDoc(doc(db, path)),
        OperationType.DELETE,
        path,
        'পেমেন্ট মুছে ফেলা হয়েছে',
        'info',
      );
    },
    [user, pushToast, commitWrite],
  );

  return (
    <StoreContext.Provider
      value={{
        route,
        setRoute,
        dailyEntryTab,
        openDailyEntry,
        menuOpen,
        setMenuOpen,
        user,
        authReady,
        authLoading,
        dataLoading,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        resetPassword,
        signOutUser,
        staff,
        productCodes,
        transactions,
        payments,
        staffAggregates: analytics.staffAggregates,
        codeAggregates: analytics.codeAggregates,
        sellSummaries: analytics.sellSummaries,
        buySummaries: analytics.buySummaries,
        totalStockInHand: analytics.totalStockInHand,
        activeStaffCount: analytics.activeStaffCount,
        todayStats: analytics.todayStats,
        financialTotals: analytics.financialTotals,
        saveStaff,
        saveStaffPin,
        deleteStaff,
        saveProductCode,
        deleteProductCode,
        addTransaction,
        deleteTransaction,
        savePayment,
        deletePayment,
        toasts,
        dismissToast,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) {
    throw new Error('useStore must be used inside StoreProvider');
  }
  return ctx;
}
