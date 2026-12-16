import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getDatabase, type Database } from 'firebase/database';

export interface FirebaseEnvConfig {
  apiKey: string;
  authDomain: string;
  databaseURL: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
}

function readEnv(key: string): string {
  const val = (import.meta.env as Record<string, string | undefined>)[key];
  return typeof val === 'string' ? val.trim() : '';
}

export function getFirebaseEnvConfig(): FirebaseEnvConfig | null {
  const databaseURL = readEnv('VITE_FIREBASE_DATABASE_URL');
  const apiKey = readEnv('VITE_FIREBASE_API_KEY');
  const projectId = readEnv('VITE_FIREBASE_PROJECT_ID');
  if (!databaseURL || !apiKey || !projectId) return null;
  return {
    apiKey,
    authDomain: readEnv('VITE_FIREBASE_AUTH_DOMAIN') || `${projectId}.firebaseapp.com`,
    databaseURL,
    projectId,
    storageBucket: readEnv('VITE_FIREBASE_STORAGE_BUCKET') || undefined,
    messagingSenderId: readEnv('VITE_FIREBASE_MESSAGING_SENDER_ID') || undefined,
    appId: readEnv('VITE_FIREBASE_APP_ID') || undefined,
  };
}

export function isFirebaseEnabled(): boolean {
  return getFirebaseEnvConfig() !== null;
}

export function getDefaultTeacherEmail(): string {
  return readEnv('VITE_FIREBASE_TEACHER_EMAIL');
}

let cachedApp: FirebaseApp | null = null;
let cachedDb: Database | null = null;
let cachedAuth: Auth | null = null;

export function getFirebaseApp(): FirebaseApp {
  if (cachedApp) return cachedApp;
  const cfg = getFirebaseEnvConfig();
  if (!cfg) {
    throw new Error('Firebase Realtime Database 尚未設定（缺少 VITE_FIREBASE_DATABASE_URL / API_KEY / PROJECT_ID）');
  }
  cachedApp = getApps().length > 0 ? getApps()[0] : initializeApp(cfg);
  return cachedApp;
}

export function getFirebaseDb(): Database {
  if (cachedDb) return cachedDb;
  cachedDb = getDatabase(getFirebaseApp());
  return cachedDb;
}

export function getFirebaseAuth(): Auth {
  if (cachedAuth) return cachedAuth;
  cachedAuth = getAuth(getFirebaseApp());
  return cachedAuth;
}
