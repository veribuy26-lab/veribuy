import { initializeApp, getApp, getApps, FirebaseApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";
import { 
  getFirestore, 
  collection, 
  addDoc, 
  onSnapshot, 
  query, 
  orderBy, 
  deleteDoc, 
  doc, 
  getDocs, 
  where,
  updateDoc,
  arrayUnion,
  arrayRemove,
  setDoc,
  getDoc,
  increment,
  serverTimestamp,
  Firestore
} from "firebase/firestore";
import { 
  getAuth, 
  Auth, 
  createUserWithEmailAndPassword, 
  signInWithEmailAndPassword, 
  signOut, 
  onAuthStateChanged,
  updateProfile,
  sendPasswordResetEmail,
  sendEmailVerification,
  GoogleAuthProvider,
  signInWithPopup
} from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyC7aqNa-iMTsa4W2F1UAtOa33SLQwEooes",
  authDomain: "veribuy2.firebaseapp.com",
  projectId: "veribuy2",
  storageBucket: "veribuy2.firebasestorage.app",
  messagingSenderId: "84801936264",
  appId: "1:84801936264:web:178b1a1711cd015922383d",
};

// Initialize Firebase
let app: FirebaseApp;
if (getApps().length > 0) {
  app = getApp();
} else {
  app = initializeApp(firebaseConfig);
}

export const db: Firestore = getFirestore(app);
export const auth: Auth = getAuth(app);

// Initialize App Check
if (typeof window !== "undefined") {
  // Use a default test key if the environment variable is not set
  // In production, the user must set VITE_RECAPTCHA_SITE_KEY
  const siteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY || "6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI";
  
  try {
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
    console.log("🛡️ Firebase App Check initialized");
  } catch (err) {
    console.error("❌ App Check initialization failed:", err);
  }
}

console.log("🔥 Firebase Database & Auth initialized and ready");

export { 
  createUserWithEmailAndPassword, 
  signInWithEmailAndPassword, 
  signOut, 
  onAuthStateChanged,
  updateProfile,
  sendPasswordResetEmail,
  sendEmailVerification,
  GoogleAuthProvider,
  signInWithPopup
};

// User's requested collections
export const servicesCollection = collection(db, "services");
export const postsCollection = collection(db, "posts");
export const usersCollection = collection(db, "users");

// Collections used by the app
export const feedbackCollection = collection(db, "feedback");
export const statsCollection = collection(db, "stats");

export { 
  collection,
  addDoc, 
  onSnapshot, 
  query, 
  orderBy, 
  deleteDoc, 
  doc, 
  getDocs, 
  where,
  updateDoc,
  arrayUnion,
  arrayRemove,
  setDoc,
  getDoc,
  increment,
  serverTimestamp
};

export default app;
