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
  GoogleAuthProvider,
  signInWithPopup,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  verifyBeforeUpdateEmail,
  updatePassword,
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
import {
  deleteLocalFilesForProject,
  clearAllLocalFiles
} from './local-files.js';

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

export function getUserAuthProviders(user) {
  const providerData = Array.isArray(user?.providerData) ? user.providerData : [];
  const providerIds = providerData.map((p) => p?.providerId).filter(Boolean);
  const hasPassword = providerIds.includes('password');
  const hasGoogle = providerIds.includes('google.com');

  let label = 'EMAIL / HESLO';
  if (hasGoogle && hasPassword) {
    label = 'GOOGLE + EMAIL';
  } else if (hasGoogle) {
    label = 'GOOGLE OAUTH';
  } else if (hasPassword) {
    label = 'EMAIL / HESLO';
  } else if (providerIds.length > 0) {
    label = providerIds[0].toUpperCase();
  }

  return { hasPassword, hasGoogle, providerIds, label };
}

function deriveInitialUsername(user, fallbackEmail = '') {
  const displayName = String(user?.displayName || '').trim().slice(0, 100);
  if (displayName.length >= 2) return displayName;
  const emailPart = String(user?.email || fallbackEmail || '').split('@')[0].trim().slice(0, 100);
  if (emailPart.length >= 2) return emailPart;
  return 'Operator';
}

export async function signInUser(email, password) {
  const credential = await signInWithEmailAndPassword(auth, email, password);
  const user = credential.user;
  const fallbackName = deriveInitialUsername(user, email);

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
  const username = deriveInitialUsername(user, email);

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

export async function signInWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  const credential = await signInWithPopup(auth, provider);
  const user = credential.user;
  const fallbackName = deriveInitialUsername(user);

  let profile = null;
  try {
    profile = await getUserProfile(user.uid);
  } catch (error) {
    console.error('Čtení profilu po Google přihlášení selhalo:', error);
  }

  // First-time Google sign-in: initialize Firestore user profile & local cache identically to email registration
  if (!profile || !profile.username) {
    localStorage.setItem('SYNTH_USERNAME', fallbackName);
    refreshShellUser();
    try {
      await setDoc(
        doc(db, 'users', user.uid),
        { username: fallbackName, updatedAt: serverTimestamp() },
        { merge: true }
      );
    } catch (error) {
      console.error('Počáteční zápis profilu Google uživatele do Firestore selhal:', error);
    }
  }

  return user;
}

export async function requestPasswordReset(email) {
  const cleanEmail = String(email || '').trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    const err = new Error('Zadej platnou e-mailovou adresu.');
    err.code = 'auth/invalid-email';
    throw err;
  }
  await sendPasswordResetEmail(auth, cleanEmail);
}

async function reauthenticateWithCurrentPassword(user, currentPassword) {
  if (!user || !user.email) {
    throw new Error('Aktuální účet nemá přiřazený e-mail pro ověření heslem.');
  }
  const cleanPwd = String(currentPassword || '');
  if (!cleanPwd) {
    throw new Error('Zadej své aktuální heslo pro bezpečnostní ověření.');
  }
  const credential = EmailAuthProvider.credential(user.email, cleanPwd);
  await reauthenticateWithCredential(user, credential);
}

export async function changeUserEmail(currentPassword, newEmail) {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Uživatel není přihlášen.');
  }
  const { hasPassword } = getUserAuthProviders(user);
  if (!hasPassword) {
    throw new Error('Tento účet je spravován přes Google a nepodporuje změnu e-mailu zde.');
  }

  const cleanNewEmail = String(newEmail || '').trim();
  if (!cleanNewEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanNewEmail)) {
    throw new Error('Zadej platnou novou e-mailovou adresu.');
  }
  if (user.email && cleanNewEmail.toLowerCase() === user.email.toLowerCase()) {
    throw new Error('Nový e-mail je stejný jako tvůj současný e-mail.');
  }

  setSyncState('syncing', 'OVĚŘUJI E-MAIL...');
  try {
    await reauthenticateWithCurrentPassword(user, currentPassword);
    await verifyBeforeUpdateEmail(user, cleanNewEmail);
    setSyncState('synced');
  } catch (error) {
    setSyncState('error', 'AUTH: ERR');
    throw new Error(mapAuthError(error));
  }
}

export async function changeUserPassword(currentPassword, newPassword) {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Uživatel není přihlášen.');
  }
  const { hasPassword } = getUserAuthProviders(user);
  if (!hasPassword) {
    throw new Error('Tento účet je spravován přes Google a nepodporuje změnu hesla zde.');
  }

  const cleanNewPwd = String(newPassword || '');
  if (cleanNewPwd.length < 6) {
    throw new Error('Nové heslo musí mít alespoň 6 znaků.');
  }
  if (cleanNewPwd === String(currentPassword || '')) {
    throw new Error('Nové heslo se musí lišit od aktuálního hesla.');
  }

  setSyncState('syncing', 'UKLÁDÁM HESLO...');
  try {
    await reauthenticateWithCurrentPassword(user, currentPassword);
    await updatePassword(user, cleanNewPwd);
    setSyncState('synced');
  } catch (error) {
    setSyncState('error', 'AUTH: ERR');
    throw new Error(mapAuthError(error));
  }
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
      if (!localStorage.getItem('SYNTH_USERNAME')) {
        localStorage.setItem('SYNTH_USERNAME', deriveInitialUsername(user));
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

function normalizeSkillResources(rawResources) {
  if (!Array.isArray(rawResources)) return [];
  const out = [];
  const seenUrls = new Set();

  for (let i = 0; i < rawResources.length && out.length < 6; i++) {
    const entry = rawResources[i];
    const rawUrl = String(entry?.url || '').trim().slice(0, 2048);
    if (!rawUrl || !isSafeHttpUrl(rawUrl)) continue;
    let normalizedUrl = rawUrl;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue;
      normalizedUrl = parsed.toString();
    } catch {
      continue;
    }
    if (seenUrls.has(normalizedUrl)) continue;
    seenUrls.add(normalizedUrl);

    const rawLabel = String(entry?.label || entry?.title || '').trim().slice(0, 120);
    let fallbackLabel = normalizedUrl;
    try {
      fallbackLabel = new URL(normalizedUrl).hostname.replace(/^www\./, '');
    } catch {
      // keep raw
    }
    out.push({
      label: rawLabel || fallbackLabel,
      url: normalizedUrl
    });
  }

  return out;
}

export function normalizeSkillTree(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawBranches = Array.isArray(src.branches) ? src.branches : [];
  const rawNodes = Array.isArray(src.nodes) ? src.nodes : [];

  const branches = [];
  const branchIds = new Set();
  for (let i = 0; i < rawBranches.length && branches.length < 50; i++) {
    const b = rawBranches[i];
    const name = String(b?.name || '').trim().slice(0, 60);
    if (!name) continue;
    const id = String(b?.id || `br_${i + 1}`).slice(0, 48);
    if (branchIds.has(id)) continue;
    branchIds.add(id);
    const rawColor = String(b?.color || '#00E5FF').trim();
    const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : '#00E5FF';
    branches.push({ id, name, color });
  }

  const allowedImportance = new Set(['core', 'important', 'optional']);
  const allowedStatus = new Set(['none', 'learning', 'mastered']);
  const allowedLevels = new Set(['basic', 'intermediate', 'advanced']);
  const nodes = [];
  const nodeIds = new Set();

  for (let i = 0; i < rawNodes.length && nodes.length < 300; i++) {
    const n = rawNodes[i];
    const title = String(n?.title || '').trim().slice(0, 120);
    if (!title) continue;
    const id = String(n?.id || `sk_${i + 1}`).slice(0, 48);
    if (nodeIds.has(id)) continue;
    nodeIds.add(id);
    const branchId = branchIds.has(String(n?.branchId || ''))
      ? String(n.branchId)
      : branches[0]?.id || 'br_default';
    const importance = allowedImportance.has(n?.importance) ? n.importance : 'important';
    const status = allowedStatus.has(n?.status) ? n.status : 'none';
    const level = allowedLevels.has(n?.level) ? n.level : 'basic';
    const application = String(n?.application || '').trim().slice(0, 1200);
    const howToLearn = String(n?.howToLearn || '').trim().slice(0, 2500);
    const resources = normalizeSkillResources(n?.resources);
    const notes = String(n?.notes || '').trim().slice(0, 2000);
    const parentId = n?.parentId ? String(n.parentId).slice(0, 48) : null;

    nodes.push({
      id,
      title,
      branchId,
      importance,
      level,
      status,
      application,
      howToLearn,
      resources,
      notes,
      parentId
    });
  }

  // Ensure parentId references an existing node in the same tree (avoid dangling/self refs)
  const validNodeIds = new Set(nodes.map((n) => n.id));
  nodes.forEach((n) => {
    if (n.parentId && (!validNodeIds.has(n.parentId) || n.parentId === n.id)) {
      n.parentId = null;
    }
  });

  return { branches, nodes };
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
  if (patch.skillTree !== undefined) {
    cleanPatch.skillTree = normalizeSkillTree(patch.skillTree);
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
    await deleteLocalFilesForProject(projectId);
    setSyncState('synced');
  } catch (error) {
    setSyncState('error', 'CLOUD: DEL ERR');
    throw error;
  }
}

/* ==========================================================================
   PROJECT SUBCOLLECTIONS: BLUEPRINTS, DEVLOGS, MENTOR CHAT
   ========================================================================== */

const MAX_BLUEPRINT_DATAURL_LENGTH = 395000;

export function subscribeBlueprints(uid, projectId, onItems, onError) {
  const colRef = collection(db, 'users', uid, 'projects', projectId, 'blueprints');
  return onSnapshot(
    colRef,
    (snap) => {
      const items = snap.docs.map((d) => {
        const data = d.data() || {};
        return {
          id: d.id,
          name: String(data.name || data.title || 'Bez názvu'),
          type: String(data.type || (data.dataUrl ? 'image' : 'link')),
          description: String(data.description || ''),
          dataUrl:
            typeof data.dataUrl === 'string' &&
            SAFE_RASTER_DATA_URL_RE.test(data.dataUrl) &&
            data.dataUrl.length <= MAX_BLUEPRINT_DATAURL_LENGTH
              ? data.dataUrl
              : null,
          url: isSafeHttpUrl(data.url) ? data.url : '',
          provider: String(data.provider || ''),
          mimeType: String(data.mimeType || ''),
          fileName: String(data.fileName || ''),
          byteSize: Number(data.byteSize) || 0,
          width: Number(data.width) || 0,
          height: Number(data.height) || 0,
          createdAt: data.createdAt || null
        };
      });
      items.sort((a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt));
      onItems(items);
    },
    (error) => {
      console.error('Chyba odběru blueprints:', error);
      if (typeof onError === 'function') onError(error);
    }
  );
}

export async function addBlueprintItem(uid, projectId, item) {
  const name = String(item?.name || '').trim().slice(0, 200);
  if (!name) throw new Error('Název položky je povinný.');

  const type = item?.type === 'image' ? 'image' : 'link';
  const payload = {
    name,
    type,
    description: String(item?.description || '').trim().slice(0, 2000),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  if (type === 'image') {
    const dataUrl = String(item?.dataUrl || '');
    if (!SAFE_RASTER_DATA_URL_RE.test(dataUrl)) {
      throw new Error('Obrázek musí být v rastrovém formátu (PNG, JPG, WEBP, GIF).');
    }
    if (dataUrl.length > MAX_BLUEPRINT_DATAURL_LENGTH) {
      throw new Error('Komprimovaný obrázek překračuje limit pro Firestore.');
    }
    payload.dataUrl = dataUrl;
    if (item?.mimeType) payload.mimeType = String(item.mimeType).slice(0, 100);
    if (item?.fileName) payload.fileName = String(item.fileName).slice(0, 255);
    if (Number.isFinite(Number(item?.byteSize))) payload.byteSize = Math.max(0, Math.round(Number(item.byteSize)));
    if (Number.isFinite(Number(item?.width))) payload.width = Math.max(0, Math.round(Number(item.width)));
    if (Number.isFinite(Number(item?.height))) payload.height = Math.max(0, Math.round(Number(item.height)));
  } else {
    const url = String(item?.url || '').trim();
    if (!isSafeHttpUrl(url)) {
      throw new Error('Externí odkaz musí začínat na https:// nebo http://.');
    }
    payload.url = url;
    payload.provider = String(item?.provider || 'Externí odkaz').trim().slice(0, 80);
  }

  setSyncState('syncing');
  try {
    const ref = await addDoc(collection(db, 'users', uid, 'projects', projectId, 'blueprints'), payload);
    setSyncState('synced');
    return ref.id;
  } catch (error) {
    setSyncState('error', 'CLOUD: WRITE ERR');
    throw error;
  }
}

export async function deleteBlueprintItem(uid, projectId, itemId) {
  setSyncState('syncing');
  try {
    await deleteDoc(doc(db, 'users', uid, 'projects', projectId, 'blueprints', itemId));
    setSyncState('synced');
  } catch (error) {
    setSyncState('error', 'CLOUD: DEL ERR');
    throw error;
  }
}

export function subscribeDevlogs(uid, projectId, onItems, onError) {
  const colRef = collection(db, 'users', uid, 'projects', projectId, 'devlogs');
  return onSnapshot(
    colRef,
    (snap) => {
      const items = snap.docs.map((d) => {
        const data = d.data() || {};
        return {
          id: d.id,
          title: String(data.title || ''),
          content: String(data.content || ''),
          category: String(data.category || 'note'),
          pinned: Boolean(data.pinned),
          createdAt: data.createdAt || null,
          updatedAt: data.updatedAt || null
        };
      });
      items.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return toEpochMs(b.createdAt) - toEpochMs(a.createdAt);
      });
      onItems(items);
    },
    (error) => {
      console.error('Chyba odběru devlogs:', error);
      if (typeof onError === 'function') onError(error);
    }
  );
}

export async function addDevlogEntry(uid, projectId, entry) {
  const title = String(entry?.title || '').trim().slice(0, 200);
  const content = String(entry?.content || '').trim().slice(0, 30000);
  if (!title && !content) throw new Error('Vyplň nadpis nebo text devlog záznamu.');

  const payload = {
    title,
    content,
    category: String(entry?.category || 'update').trim().slice(0, 60),
    pinned: Boolean(entry?.pinned),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  setSyncState('syncing');
  try {
    const ref = await addDoc(collection(db, 'users', uid, 'projects', projectId, 'devlogs'), payload);
    setSyncState('synced');
    return ref.id;
  } catch (error) {
    setSyncState('error', 'CLOUD: WRITE ERR');
    throw error;
  }
}

export async function updateDevlogEntry(uid, projectId, logId, patch) {
  const cleanPatch = { updatedAt: serverTimestamp() };
  if (patch.title !== undefined) cleanPatch.title = String(patch.title || '').trim().slice(0, 200);
  if (patch.content !== undefined) cleanPatch.content = String(patch.content || '').trim().slice(0, 30000);
  if (patch.category !== undefined) cleanPatch.category = String(patch.category || 'update').trim().slice(0, 60);
  if (patch.pinned !== undefined) cleanPatch.pinned = Boolean(patch.pinned);

  setSyncState('syncing');
  try {
    await updateDoc(doc(db, 'users', uid, 'projects', projectId, 'devlogs', logId), cleanPatch);
    setSyncState('synced');
  } catch (error) {
    setSyncState('error', 'CLOUD: WRITE ERR');
    throw error;
  }
}

export async function deleteDevlogEntry(uid, projectId, logId) {
  setSyncState('syncing');
  try {
    await deleteDoc(doc(db, 'users', uid, 'projects', projectId, 'devlogs', logId));
    setSyncState('synced');
  } catch (error) {
    setSyncState('error', 'CLOUD: DEL ERR');
    throw error;
  }
}

export function subscribeMentorChat(uid, projectId, onMessages, onError) {
  const colRef = collection(db, 'users', uid, 'projects', projectId, 'mentorChat');
  return onSnapshot(
    colRef,
    (snap) => {
      const items = snap.docs.map((d) => {
        const data = d.data() || {};
        return {
          id: d.id,
          role: data.role === 'model' || data.role === 'assistant' ? 'model' : 'user',
          text: String(data.text || data.content || ''),
          model: String(data.model || ''),
          createdAt: data.createdAt || data.timestamp || null
        };
      });
      items.sort((a, b) => toEpochMs(a.createdAt) - toEpochMs(b.createdAt));
      onMessages(items);
    },
    (error) => {
      console.error('Chyba odběru mentorChat:', error);
      if (typeof onError === 'function') onError(error);
    }
  );
}

export async function addMentorMessage(uid, projectId, message) {
  const role = message?.role === 'model' || message?.role === 'assistant' ? 'model' : 'user';
  const text = String(message?.text || '').trim().slice(0, 30000);
  if (!text) throw new Error('Zpráva nemůže být prázdná.');

  const payload = {
    role,
    text,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  if (message?.model) {
    payload.model = String(message.model).slice(0, 100);
  }

  setSyncState('syncing');
  try {
    const ref = await addDoc(collection(db, 'users', uid, 'projects', projectId, 'mentorChat'), payload);
    setSyncState('synced');
    return ref.id;
  } catch (error) {
    setSyncState('error', 'CLOUD: WRITE ERR');
    throw error;
  }
}

export async function clearMentorChat(uid, projectId) {
  setSyncState('syncing');
  try {
    await deleteCollectionDocs(collection(db, 'users', uid, 'projects', projectId, 'mentorChat'));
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
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Přihlášení přes Google bylo zrušeno.';
    case 'auth/popup-blocked':
      return 'Prohlížeč zablokoval vyskakovací okno Google. Povol vyskakovací okna pro tuto stránku a zkus to znovu.';
    case 'auth/account-exists-with-different-credential':
      return 'Účet s tímto e-mailem už existuje pod jiným způsobem přihlášení (např. e-mail a heslo). Přihlas se původní metodou.';
    case 'auth/unauthorized-domain':
      return 'Tato doména není povolena pro Google přihlášení ve Firebase Authentication.';
    case 'auth/operation-not-allowed':
      return 'Tato metoda přihlášení není ve Firebase projektu povolena.';
    case 'auth/invalid-email':
      return 'Zadej platnou e-mailovou adresu.';
    case 'auth/email-already-in-use':
      return 'Tento e-mail je už zaregistrovaný u jiného účtu.';
    case 'auth/weak-password':
      return 'Heslo je příliš slabé. Použij alespoň 6 znaků.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Nesprávný e-mail nebo heslo. Ověř přihlašovací údaje a zkus to znovu.';
    case 'auth/requires-recent-login':
      return 'Pro tuto bezpečnostní akci je nutné čerstvé přihlášení. Zadej aktuální heslo nebo se znovu přihlas.';
    case 'auth/too-many-requests':
      return 'Příliš mnoho pokusů. Počkej chvíli a zkus to znovu.';
    case 'auth/network-request-failed':
      return 'Chyba síťového spojení s Firebase. Zkontroluj připojení k internetu.';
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
    // 1. Re-authenticate FIRST so failed verification never leaves partial cloud data deleted
    const { hasPassword, hasGoogle } = getUserAuthProviders(user);
    if (hasPassword && user.email) {
      const cleanPwd = String(password || '');
      if (!cleanPwd) {
        throw new Error('Zadej své aktuální heslo pro potvrzení smazání účtu.');
      }
      report('OVĚŘUJI IDENTITU...');
      const credential = EmailAuthProvider.credential(user.email, cleanPwd);
      await reauthenticateWithCredential(user, credential);
    } else if (hasGoogle) {
      report('OVĚŘUJI PŘES GOOGLE...');
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await reauthenticateWithPopup(user, provider);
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

    // 5. Purge local browser cache + IndexedDB local files
    clearAllLocalSynthData();
    await clearAllLocalFiles();
    setSyncState('local', 'ÚČET SMAZÁN');
  } catch (error) {
    setSyncState('error', 'CLOUD: DEL ERR');
    throw new Error(mapAuthError(error));
  }
}
