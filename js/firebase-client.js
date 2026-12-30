/**
 * SYNTH OS v2.0 — Centralized Firebase Client (Auth + Firestore)
 * Preserves production firebaseConfig (SDK v10.8.1), manages user profile,
 * real-time project CRUD under users/{uid}/projects/{projectId}, one-time
 * localStorage migration, and GDPR full account + cloud data deletion.
 */

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.8.1/firebase-app.js';
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  deleteUser,
  EmailAuthProvider,
  reauthenticateWithCredential
} from 'https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js';
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  onSnapshot,
  writeBatch,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js';

export const firebaseConfig = {
  apiKey: 'AIzaSyDknPhhEs5zKT4gNQsLpRnK24Twgj_ZHQ4',
  authDomain: 'stepasynthx.firebaseapp.com',
  projectId: 'stepasynthx',
  storageBucket: 'stepasynthx.firebasestorage.app',
  messagingSenderId: '339372657',
  appId: '1:339372657:web:0d183c351d7aad2ed849d0',
  measurementId: 'G-PD5NCZG9YH'
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

const PROJECT_SUBCOLLECTIONS = ['blueprints', 'devlogs', 'mentorChat'];
const MAX_COVER_IMAGE_LENGTH = 350000;
const SAFE_RASTER_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp|gif);base64,/;

function setSyncState(state, label = '') {
  if (window.SynthShell && typeof window.SynthShell.setSyncStatus === 'function') {
    window.SynthShell.setSyncStatus(state, label);
  }
}

function refreshShellUser() {
  if (window.SynthShell && typeof window.SynthShell.refreshUser === 'function') {
    window.SynthShell.refreshUser();
  }
}

export function normalizeTags(raw) {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',')
      : [];

  const seen = new Set();
  const clean = [];
  for (const item of arr) {
    const trimmed = String(item || '').trim().slice(0, 40);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push(trimmed);
    if (clean.length >= 20) break;
  }
  return clean;
}

export function isSafeRasterDataUrl(value) {
  return (
    typeof value === 'string' &&
    SAFE_RASTER_DATA_URL_RE.test(value) &&
    value.length <= MAX_COVER_IMAGE_LENGTH
  );
}

export function validateCoverImage(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return null;
  if (!SAFE_RASTER_DATA_URL_RE.test(value)) {
    throw new Error('Nepodporovaný formát obrázku. Použij PNG, JPG, WEBP nebo GIF.');
  }
  if (value.length > MAX_COVER_IMAGE_LENGTH) {
    throw new Error('Náhledová fotka je příliš velká pro uložení do cloudu.');
  }
  return value;
}

function toEpochMs(value) {
  if (!value) return 0;
  if (typeof value === 'object' && typeof value.toMillis === 'function') {
    return value.toMillis();
  }
  if (typeof value === 'object' && typeof value.seconds === 'number') {
    return value.seconds * 1000;
  }
  if (typeof value === 'number') return value;
  const parsed = Date.parse(String(value));
  return Number.isNaN(parsed) ? 0 : parsed;
}

function normalizeProjectDoc(docSnap) {
  const data = docSnap.data() || {};
  const progressNum = Number(data.progress);
  return {
    id: docSnap.id,
    name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : 'Bez názvu',
    description: typeof data.description === 'string' ? data.description : '',
    tags: Array.isArray(data.tags) ? data.tags.map((t) => String(t)) : [],
    coverImage: isSafeRasterDataUrl(data.coverImage) ? data.coverImage : null,
    progress: Number.isFinite(progressNum) ? Math.max(0, Math.min(100, Math.round(progressNum))) : 0,
    checkpoints: Array.isArray(data.checkpoints) ? data.checkpoints : [],
    bom: Array.isArray(data.bom) ? data.bom : [],
    skillTree:
      data.skillTree && typeof data.skillTree === 'object'
        ? data.skillTree
        : { branches: [], nodes: [] },
    createdAt: data.createdAt || null,
    updatedAt: data.updatedAt || null
  };
}

export function clearLocalAuthCache() {
  localStorage.removeItem('SYNTH_USERNAME');
  localStorage.removeItem('SYNTH_API_KEY');
  localStorage.removeItem('GEMINI_API_KEY');
}

export function clearAllLocalSynthData() {
  clearLocalAuthCache();
  localStorage.removeItem('SYNTH_PROJECTS');
  const keysToRemove = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('SYNTH_PROJECTS_MIGRATED_')) {
      keysToRemove.push(k);
    }
  }
  keysToRemove.forEach((k) => localStorage.removeItem(k));
}

/* ==========================================================================
   AUTH & USER PROFILE
   ========================================================================== */

export async function getUserProfile(uid) {
  setSyncState('syncing');
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    const data = snap.exists() ? snap.data() : null;
    if (data) {
      if (typeof data.username === 'string' && data.username.trim()) {
        localStorage.setItem('SYNTH_USERNAME', data.username.trim());
      }
      if (typeof data.apiKey === 'string') {
        localStorage.setItem('SYNTH_API_KEY', data.apiKey);
      }
      refreshShellUser();
    }
    setSyncState('synced');
    return data;
  } catch (error) {
    setSyncState('error', 'CLOUD: READ ERR');
    throw error;
  }
}

export async function updateUserProfile(uid, patch) {
  setSyncState('syncing');
  try {
    const payload = { updatedAt: serverTimestamp() };
    if (patch.username !== undefined) {
      const cleanName = String(patch.username).trim();
      if (cleanName.length < 2 || cleanName.length > 100) {
        throw new Error('Přezdívka musí mít 2 až 100 znaků.');
      }
      payload.username = cleanName;
    }
    if (patch.apiKey !== undefined) {
      const cleanKey = String(patch.apiKey).trim();
      if (!cleanKey || cleanKey.length > 500) {
        throw new Error('API klíč má neplatnou délku.');
      }
      payload.apiKey = cleanKey;
    }

    await setDoc(doc(db, 'users', uid), payload, { merge: true });

    if (payload.username !== undefined) {
      localStorage.setItem('SYNTH_USERNAME', payload.username);
    }
    if (payload.apiKey !== undefined) {
      localStorage.setItem('SYNTH_API_KEY', payload.apiKey);
    }
    refreshShellUser();
    setSyncState('synced');
  } catch (error) {
    setSyncState('error', 'CLOUD: WRITE ERR');
    throw error;
  }
}

export async function signInUser(email, password) {
  const credential = await signInWithEmailAndPassword(auth, email, password);
  const user = credential.user;
  const fallbackName = (email || '').split('@')[0] || 'Operator';

  try {
    const profile = await getUserProfile(user.uid);
    if (!profile || !profile.username) {
      if (!localStorage.getItem('SYNTH_USERNAME')) {
        localStorage.setItem('SYNTH_USERNAME', fallbackName);
      }
    }
  } catch {
    if (!localStorage.getItem('SYNTH_USERNAME')) {
      localStorage.setItem('SYNTH_USERNAME', fallbackName);
    }
  }

  return user;
}

export async function registerNewUser(email, password) {
  const credential = await createUserWithEmailAndPassword(auth, email, password);
  const user = credential.user;
  const username = (email || '').split('@')[0] || 'Operator';

  localStorage.setItem('SYNTH_USERNAME', username);
  try {
    await setDoc(
      doc(db, 'users', user.uid),
      { username, updatedAt: serverTimestamp() },
      { merge: true }
    );
  } catch (error) {
    console.error('Počáteční zápis profilu do Firestore selhal:', error);
  }

  return user;
}

export async function signOutUser() {
  await signOut(auth);
  clearLocalAuthCache();
}

export function watchAuth(callback, options = {}) {
  const { redirectToLogin = true, syncProfile = true } = options;

  return onAuthStateChanged(auth, async (user) => {
    if (!user) {
      if (redirectToLogin) {
        clearLocalAuthCache();
        window.location.href = 'login.html';
        return;
      }
      callback(null, null);
      return;
    }

    let profile = null;
    if (syncProfile) {
      try {
        profile = await getUserProfile(user.uid);
      } catch (error) {
        console.error('Chyba synchronizace profilu:', error);
      }
      if (!localStorage.getItem('SYNTH_USERNAME') && user.email) {
        localStorage.setItem('SYNTH_USERNAME', user.email.split('@')[0]);
        refreshShellUser();
      }
    }

    callback(user, profile);
  });
}

/* ==========================================================================
   PROJECTS CRUD (users/{uid}/projects/{projectId})
   ========================================================================== */

export function isSafeHttpUrl(raw) {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeCheckpoints(rawList) {
  if (!Array.isArray(rawList)) return [];
  const clean = [];
  for (let i = 0; i < rawList.length && clean.length < 200; i++) {
    const item = rawList[i];
    const title = String(item?.title || '').trim().slice(0, 220);
    if (!title) continue;
    clean.push({
      id: String(item?.id || `cp_${Date.now()}_${i}`).slice(0, 64),
      title,
      done: Boolean(item?.done),
      note: String(item?.note || '').trim().slice(0, 500)
    });
  }
  return clean;
}

export function computeCheckpointsProgress(checkpoints) {
  if (!Array.isArray(checkpoints) || checkpoints.length === 0) return 0;
  const doneCount = checkpoints.filter((c) => Boolean(c?.done)).length;
  return Math.round((doneCount / checkpoints.length) * 100);
}

export function normalizeBomItems(rawList) {
  if (!Array.isArray(rawList)) return [];
  const clean = [];
  for (let i = 0; i < rawList.length && clean.length < 500; i++) {
    const item = rawList[i];
    const name = String(item?.name || '').trim().slice(0, 140);
    if (!name) continue;
    const spec = String(item?.spec || '').trim().slice(0, 60);
    const qtyNum = Number(item?.qty);
    const qty = Number.isFinite(qtyNum) && qtyNum >= 1 ? Math.min(99999, Math.round(qtyNum)) : 1;
    const priceNum = Number(item?.unitPrice);
    const unitPrice = Number.isFinite(priceNum) && priceNum >= 0 ? Math.min(100000000, Math.round(priceNum * 100) / 100) : 0;
    const rawUrl = typeof item?.url === 'string' ? item.url.trim() : '';
    const url = isSafeHttpUrl(rawUrl) ? rawUrl : '';

    clean.push({
      id: String(item?.id || `bom_${Date.now()}_${i}`).slice(0, 64),
      owned: Boolean(item?.owned),
      name,
      spec,
      qty,
      unitPrice,
      url
    });
  }
  return clean;
}

export function subscribeProjects(uid, onProjects, onError) {
  setSyncState('syncing');
  const colRef = collection(db, 'users', uid, 'projects');

  return onSnapshot(
    colRef,
    (snapshot) => {
      const items = snapshot.docs.map(normalizeProjectDoc);
      items.sort((a, b) => {
        const diff = toEpochMs(b.updatedAt) - toEpochMs(a.updatedAt);
        if (diff !== 0) return diff;
        return toEpochMs(b.createdAt) - toEpochMs(a.createdAt);
      });
      setSyncState('synced');
      onProjects(items);
    },
    (error) => {
      console.error('Chyba Firestore odběru projektů:', error);
      setSyncState('error', 'CLOUD: SYNC ERR');
      if (typeof onError === 'function') onError(error);
    }
  );
}

export function subscribeProject(uid, projectId, onProject, onMissing, onError) {
  setSyncState('syncing');
  const docRef = doc(db, 'users', uid, 'projects', projectId);

  return onSnapshot(
    docRef,
    (snap) => {
      setSyncState('synced');
      if (!snap.exists()) {
        if (typeof onMissing === 'function') onMissing();
        return;
      }
      onProject(normalizeProjectDoc(snap));
    },
    (error) => {
      console.error('Chyba Firestore odběru detailu projektu:', error);
      setSyncState('error', 'CLOUD: SYNC ERR');
      if (typeof onError === 'function') onError(error);
    }
  );
}

export async function createProject(uid, data) {
  const name = String(data?.name || '').trim();
  if (!name) throw new Error('Název projektu je povinný.');
  if (name.length > 160) throw new Error('Název projektu může mít maximálně 160 znaků.');

  const description = String(data?.description || '').trim().slice(0, 5000);
  const tags = normalizeTags(data?.tags);
  const coverImage = validateCoverImage(data?.coverImage);
  const progressRaw = Number(data?.progress);
  const progress = Number.isFinite(progressRaw) ? Math.max(0, Math.min(100, Math.round(progressRaw))) : 0;

  setSyncState('syncing');
  try {
    const colRef = collection(db, 'users', uid, 'projects');
    const docRef = await addDoc(colRef, {
      name,
      description,
      tags,
      coverImage,
      progress,
      checkpoints: normalizeCheckpoints(data?.checkpoints),
      bom: normalizeBomItems(data?.bom),
      skillTree:
        data?.skillTree && typeof data.skillTree === 'object'
          ? data.skillTree
          : { branches: [], nodes: [] },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    setSyncState('synced');
    return docRef.id;
  } catch (error) {
    setSyncState('error', 'CLOUD: WRITE ERR');
    throw error;
  }
}

export async function updateProject(uid, projectId, patch) {
  if (!projectId) throw new Error('Chybí ID projektu.');

  const cleanPatch = { updatedAt: serverTimestamp() };
  if (patch.name !== undefined) {
    const name = String(patch.name).trim();
    if (!name) throw new Error('Název projektu nemůže být prázdný.');
    if (name.length > 160) throw new Error('Název projektu může mít maximálně 160 znaků.');
    cleanPatch.name = name;
  }
  if (patch.description !== undefined) {
    cleanPatch.description = String(patch.description || '').trim().slice(0, 5000);
  }
  if (patch.tags !== undefined) {
    cleanPatch.tags = normalizeTags(patch.tags);
  }
  if (patch.coverImage !== undefined) {
    cleanPatch.coverImage = validateCoverImage(patch.coverImage);
  }
  if (patch.checkpoints !== undefined) {
    const cleanCps = normalizeCheckpoints(patch.checkpoints);
    cleanPatch.checkpoints = cleanCps;
    if (patch.progress === undefined) {
      cleanPatch.progress = computeCheckpointsProgress(cleanCps);
    }
  }
  if (patch.bom !== undefined) {
    cleanPatch.bom = normalizeBomItems(patch.bom);
  }
  if (patch.progress !== undefined) {
    const p = Number(patch.progress);
    cleanPatch.progress = Number.isFinite(p) ? Math.max(0, Math.min(100, Math.round(p))) : 0;
  }

  setSyncState('syncing');
  try {
    await updateDoc(doc(db, 'users', uid, 'projects', projectId), cleanPatch);
    setSyncState('synced');
  } catch (error) {
    setSyncState('error', 'CLOUD: WRITE ERR');
    throw error;
  }
}

async function deleteCollectionDocs(colRef) {
  const snap = await getDocs(colRef);
  if (snap.empty) return;

  const docs = snap.docs;
  const chunkSize = 400;
  for (let i = 0; i < docs.length; i += chunkSize) {
    const batch = writeBatch(db);
    const slice = docs.slice(i, i + chunkSize);
    slice.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
}

export async function deleteProject(uid, projectId) {
  if (!projectId) throw new Error('Chybí ID projektu.');

  setSyncState('syncing');
  try {
    for (const sub of PROJECT_SUBCOLLECTIONS) {
      await deleteCollectionDocs(collection(db, 'users', uid, 'projects', projectId, sub));
    }
    await deleteDoc(doc(db, 'users', uid, 'projects', projectId));
    setSyncState('synced');
  } catch (error) {
    setSyncState('error', 'CLOUD: DEL ERR');
    throw error;
  }
}

/* ==========================================================================
   ONE-TIME MIGRATION FROM LEGACY localStorage (SYNTH_PROJECTS)
   ========================================================================== */

export async function migrateLocalProjectsIfNeeded(uid) {
  const flagKey = `SYNTH_PROJECTS_MIGRATED_${uid}`;
  if (localStorage.getItem(flagKey) === '1') {
    return { migratedCount: 0 };
  }

  const raw = localStorage.getItem('SYNTH_PROJECTS');
  if (!raw) {
    localStorage.setItem(flagKey, '1');
    return { migratedCount: 0 };
  }

  let legacyProjects = [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) legacyProjects = parsed;
  } catch {
    localStorage.setItem(flagKey, '1');
    return { migratedCount: 0 };
  }

  if (legacyProjects.length === 0) {
    localStorage.setItem(flagKey, '1');
    localStorage.removeItem('SYNTH_PROJECTS');
    return { migratedCount: 0 };
  }

  setSyncState('syncing', 'MIGRUJI PROJEKTY...');
  let migratedCount = 0;

  try {
    for (const item of legacyProjects) {
      const name = String(item?.name || '').trim();
      if (!name) continue;
      await createProject(uid, {
        name,
        description: String(item?.description || ''),
        tags: Array.isArray(item?.tags) ? item.tags : [],
        coverImage: null,
        progress: Number(item?.progress) || 0,
        checkpoints: [],
        bom: [],
        skillTree: { branches: [], nodes: [] }
      });
      migratedCount += 1;
    }

    localStorage.setItem(flagKey, '1');
    localStorage.removeItem('SYNTH_PROJECTS');
    setSyncState('synced');
    return { migratedCount };
  } catch (error) {
    setSyncState('error', 'MIGRACE SELHALA');
    console.error('Migrace projektů z localStorage do Firestore selhala:', error);
    throw error;
  }
}

/* ==========================================================================
   GDPR — COMPLETE ACCOUNT & CLOUD DATA DELETION
   ========================================================================== */

export function mapAuthError(error) {
  const code = error?.code || '';
  switch (code) {
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Nesprávné heslo. Ověř přihlašovací údaje a zkus to znovu.';
    case 'auth/requires-recent-login':
      return 'Pro smazání účtu je nutné nedávné přihlášení. Zadej své aktuální heslo.';
    case 'auth/too-many-requests':
      return 'Příliš mnoho pokusů. Počkej chvíli a zkus to znovu.';
    case 'permission-denied':
      return 'Nedostatečná oprávnění ve Firestore. Ověř nasazená firestore.rules.';
    default:
      return error?.message || 'Operace selhala.';
  }
}

export async function deleteAccountAndCloudData(password, onStage) {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Uživatel není přihlášen.');
  }

  const report = (stage) => {
    if (typeof onStage === 'function') onStage(stage);
  };

  setSyncState('syncing', 'MAZÁNÍ ÚČTU...');

  try {
    // 1. Re-authenticate FIRST so an invalid password never leaves partial cloud data deleted
    if (user.email) {
      const cleanPwd = String(password || '');
      if (!cleanPwd) {
        throw new Error('Zadej své aktuální heslo pro potvrzení smazání účtu.');
      }
      report('OVĚŘUJI IDENTITU...');
      const credential = EmailAuthProvider.credential(user.email, cleanPwd);
      await reauthenticateWithCredential(user, credential);
    }

    // 2. Delete every project and all its subcollections under users/{uid}/projects
    report('MAŽU PROJEKTY A PODKOLEKCE...');
    const projectsSnap = await getDocs(collection(db, 'users', user.uid, 'projects'));
    for (const projDoc of projectsSnap.docs) {
      for (const sub of PROJECT_SUBCOLLECTIONS) {
        await deleteCollectionDocs(
          collection(db, 'users', user.uid, 'projects', projDoc.id, sub)
        );
      }
      await deleteDoc(projDoc.ref);
    }

    // 3. Delete root user profile document users/{uid}
    report('MAŽU PROFIL VE FIRESTORE...');
    await deleteDoc(doc(db, 'users', user.uid));

    // 4. Delete Firebase Authentication account
    report('MAŽU ÚČET FIREBASE AUTH...');
    await deleteUser(user);

    // 5. Purge local browser cache
    clearAllLocalSynthData();
    setSyncState('local', 'ÚČET SMAZÁN');
  } catch (error) {
    setSyncState('error', 'CLOUD: DEL ERR');
    throw new Error(mapAuthError(error));
  }
}
