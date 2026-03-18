/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { GoogleGenAI, Type } from "@google/genai";
import { 
  db, 
  auth, 
  usersCollection, 
  setDoc, 
  getDoc, 
  getDocs, 
  query, 
  where, 
  addDoc, 
  serverTimestamp, 
  collection, 
  onSnapshot, 
  doc, 
  updateDoc, 
  deleteDoc,
  increment,
  orderBy,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile,
  sendPasswordResetEmail,
  sendEmailVerification,
  GoogleAuthProvider,
  signInWithPopup
} from "./lib/firebase";
import { motion, AnimatePresence } from 'motion/react';
import { 
  Upload, 
  ShieldCheck, 
  ShieldAlert, 
  Info, 
  Camera, 
  Loader2, 
  CheckCircle2, 
  Check,
  AlertCircle,
  PackageSearch,
  Package,
  RefreshCcw,
  MapPin,
  MessageSquareText,
  ExternalLink,
  Store,
  ShoppingCart,
  ShoppingBag,
  Star,
  Send,
  Sparkles,
  MapPinned,
  LogOut,
  User,
  Phone,
  Lock,
  LogIn,
  UserPlus,
  Heart,
  Search,
  BarChart3,
  History,
  Map as MapIcon,
  Trash2,
  Plus,
  PlusCircle,
  Settings,
  ChevronLeft,
  ChevronRight,
  Minus,
  Bot,
  X,
  Copy,
  Wallet,
  Ticket,
  CreditCard,
  MessageCircle,
  Sun,
  Moon
} from 'lucide-react';
import ReCAPTCHA from "react-google-recaptcha";
import ReactMarkdown from 'react-markdown';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { AuthenticityStatus, type AnalysisResult, type CartItem } from './types';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Helper function to call the AI backend.
 * Tries both Express API and Netlify Functions.
 */
async function callAI(payload: any) {
  const endpoints = [
    '/api/ai',
    '/.netlify/functions/ai'
  ];

  let lastError = null;

  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        return await response.json();
      }

      const errorData = await response.json().catch(() => ({}));
      lastError = errorData.error || errorData.details || `Status: ${response.status}`;
      console.warn(`Failed to call AI at ${endpoint}:`, lastError);
    } catch (err: any) {
      lastError = err.message;
      console.warn(`Error calling AI at ${endpoint}:`, err);
    }
  }

  // Final fallback: Try direct client-side Gemini call if environment variable is available
  const geminiApiKey = process.env.GEMINI_API_KEY || process.env.Gemini;
  if (geminiApiKey) {
    console.log("Attempting direct client-side Gemini call as fallback...");
    try {
      const genAI = new GoogleGenAI({ apiKey: geminiApiKey });
      const modelName = payload.model || "gemini-3-flash-preview";
      
      const response = await genAI.models.generateContent({
        model: modelName,
        contents: payload.contents || [{ parts: [{ text: payload.prompt }] }],
        config: payload.config
      });

      return {
        text: response.text,
        candidates: response.candidates
      };
    } catch (clientErr: any) {
      console.error("Client-side Gemini fallback failed:", clientErr);
      throw new Error(`AI Service failed. Backend error: ${lastError}. Client fallback error: ${clientErr.message}`);
    }
  }

  throw new Error(lastError || "Failed to connect to AI service. Please check your API key.");
}

const SYSTEM_INSTRUCTION = `أنت خبير عالمي في كشف المنتجات الأصلية والمقلدة وتعمل لصالح منصة VeriBuy. مهمتك هي تحليل صور المنتجات أو أوصافها النصية بدقة متناهية.
ابحث عن العلامات التجارية، جودة المواد، الشعارات، والتغليف.
إذا قدم المستخدم موقعاً جغرافياً، ابحث عن أقرب الوكلاء المعتمدين والموثوقين لهذا المنتج أو لمنتجات مشابهة أصلية.
إذا كان المنتج مقلداً أو غير موثوق، قدم مقترحات عملية للمستخدم (مثل كيفية التمييز، أو أين يجد الأصلي).
قدم تحليلاً مفصلاً باللغة العربية.
يجب أن يكون الرد بتنسيق JSON حصراً.`;

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    status: {
      type: Type.STRING,
      description: "الحالة: ORIGINAL (أصلي), COUNTERFEIT (مقلد), UNCERTAIN (غير مؤكد)",
    },
    confidence: {
      type: Type.NUMBER,
      description: "نسبة الثقة من 0 إلى 100",
    },
    productName: {
      type: Type.STRING,
      description: "اسم المنتج المتوقع",
    },
    brand: {
      type: Type.STRING,
      description: "العلامة التجارية",
    },
    keyFeatures: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "الميزات الرئيسية التي تم رصدها",
    },
    redFlags: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "علامات تحذيرية أو عيوب تشير للتقليد",
    },
    detailedAnalysis: {
      type: Type.STRING,
      description: "تحليل مفصل للمنتج (Markdown)",
    },
    verdictReasoning: {
      type: Type.STRING,
      description: "سبب الحكم النهائي باختصار",
    },
    suggestions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "مقترحات للمستخدم في حالة كان المنتج غير أصلي أو للتحقق المستقبلي",
    },
    authorizedDealers: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          address: { type: Type.STRING },
          link: { type: Type.STRING },
        },
        required: ["name", "address"],
      },
      description: "قائمة بالوكلاء المعتمدين القريبين من موقع المستخدم",
    },
  },
  required: ["status", "confidence", "productName", "brand", "detailedAnalysis", "verdictReasoning", "suggestions", "authorizedDealers"],
};

function AuthScreen({ onAuthSuccess }: { onAuthSuccess: (user: any) => void }) {
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const saved = localStorage.getItem('isDarkMode');
    return saved ? JSON.parse(saved) : false;
  });

  React.useEffect(() => {
    localStorage.setItem('isDarkMode', JSON.stringify(isDarkMode));
  }, [isDarkMode]);

  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [recaptchaToken, setRecaptchaToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [location, setLocation] = useState<{ lat: number, lng: number } | null>(null);

  React.useEffect(() => {
    if ("geolocation" in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => setLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        (err) => console.error("Location error:", err)
      );
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    if (!recaptchaToken) {
      setError("يرجى إكمال اختبار reCAPTCHA أولاً");
      setIsLoading(false);
      return;
    }

    try {
      if (isLogin) {
        // Login Logic with Firebase Auth
        const userCredential = await signInWithEmailAndPassword(auth, email, password);
        const user = userCredential.user;
        
        if (!user.emailVerified) {
          setError("يرجى التحقق من بريدك الإلكتروني أولاً. تفقد صندوق الوارد (أو البريد المزعج) للضغط على رابط التفعيل.");
          setIsLoading(false);
          return; // Block login if not verified
        }

        // Fetch additional user data from Firestore
        const userDoc = await getDoc(doc(db, "users", user.uid));
        const userData = userDoc.exists() ? userDoc.data() : {};
        
        const fullUser = { 
          id: user.uid, 
          email: user.email, 
          username: user.displayName || userData.username || 'مستخدم',
          ...userData 
        };
        
        onAuthSuccess(fullUser);
      } else {
        // Registration Logic with Firebase Auth
        const userCredential = await createUserWithEmailAndPassword(auth, email, password);
        const user = userCredential.user;

        // Update profile with username
        await updateProfile(user, { displayName: username });

        const newUser = {
          uid: user.uid,
          username,
          email,
          phone,
          latitude: location?.lat || null,
          longitude: location?.lng || null,
          createdAt: serverTimestamp(),
          status: 'active'
        };

        // Save to Firestore
        await setDoc(doc(db, "users", user.uid), newUser);
        
        // Send Email Verification
        try {
          await sendEmailVerification(user);
          setError("تم إنشاء الحساب بنجاح! تم إرسال رابط التحقق إلى بريدك الإلكتروني. يرجى تفعيل الحساب قبل تسجيل الدخول.");
          setIsLogin(true); // Switch to login mode so they can try logging in after verifying
        } catch (vErr) {
          console.error("Verification email error:", vErr);
          setError("تم إنشاء الحساب ولكن فشل إرسال رابط التحقق. يمكنك محاولة تسجيل الدخول وطلب إعادة الإرسال.");
          setIsLogin(true);
        }
      }
    } catch (err: any) {
      console.error("Auth error:", err);
      let message = "حدث خطأ ما";
      if (err.code === 'auth/user-not-found' || err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
        message = "البريد الإلكتروني أو كلمة المرور غير صحيحة";
      } else if (err.code === 'auth/email-already-in-use') {
        message = "البريد الإلكتروني مستخدم بالفعل";
      } else if (err.code === 'auth/weak-password') {
        message = "كلمة المرور ضعيفة جداً";
      } else if (err.code === 'auth/invalid-email') {
        message = "البريد الإلكتروني غير صالح";
      } else {
        message = err.message;
      }
      setError(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setIsLoading(true);
    setError(null);
    const provider = new GoogleAuthProvider();
    try {
      const result = await signInWithPopup(auth, provider);
      const user = result.user;

      // Check if user exists in Firestore, if not create them
      const userDoc = await getDoc(doc(db, "users", user.uid));
      if (!userDoc.exists()) {
        const newUser = {
          uid: user.uid,
          username: user.displayName || 'مستخدم جوجل',
          email: user.email,
          phone: user.phoneNumber || '',
          latitude: location?.lat || null,
          longitude: location?.lng || null,
          createdAt: serverTimestamp(),
          status: 'active'
        };
        await setDoc(doc(db, "users", user.uid), newUser);
        onAuthSuccess({ id: user.uid, ...newUser });
      } else {
        onAuthSuccess({ id: user.uid, ...userDoc.data() });
      }
    } catch (err: any) {
      console.error("Google Auth error:", err);
      let message = "فشل تسجيل الدخول عبر جوجل. حاول مرة أخرى.";
      if (err.code === 'auth/unauthorized-domain') {
        message = "هذا النطاق (Domain) غير مصرح به في إعدادات Firebase. يرجى إضافة رابط الموقع الحالي إلى قائمة Authorized Domains في Firebase Console.";
      } else if (err.code === 'auth/operation-not-allowed') {
        message = "تسجيل الدخول عبر جوجل غير مفعل في Firebase Console. يرجى تفعيله من قسم Authentication.";
      } else if (err.code === 'auth/popup-closed-by-user') {
        message = "تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.";
      } else if (err.code === 'auth/cancelled-by-user') {
        message = "تم إلغاء عملية تسجيل الدخول.";
      }
      setError(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!email || !password) {
      setError("يرجى إدخال البريد الإلكتروني وكلمة المرور أولاً");
      return;
    }
    setIsLoading(true);
    try {
      const userCredential = await signInWithEmailAndPassword(auth, email, password);
      await sendEmailVerification(userCredential.user);
      setError("تم إعادة إرسال رابط التحقق بنجاح. يرجى مراجعة بريدك الإلكتروني.");
    } catch (err: any) {
      setError("حدث خطأ أثناء إعادة الإرسال. تأكد من صحة البيانات.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email) {
      setError("يرجى إدخال البريد الإلكتروني أولاً");
      return;
    }
    setIsLoading(true);
    try {
      await sendPasswordResetEmail(auth, email);
      setError("تم إرسال رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني بنجاح");
    } catch (err: any) {
      setError("حدث خطأ أثناء إرسال الرابط. تأكد من صحة البريد الإلكتروني.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className={cn(
      "min-h-screen flex items-center justify-center p-4 transition-colors duration-300",
      isDarkMode ? "bg-slate-950" : "bg-[#f8fafc]"
    )} dir="rtl">
      {/* Dark Mode Toggle for AuthScreen */}
      <button 
        onClick={() => setIsDarkMode(!isDarkMode)}
        className={cn(
          "fixed top-6 left-6 p-3 rounded-2xl transition-all shadow-lg z-50",
          isDarkMode ? "bg-slate-900 text-yellow-400 border border-slate-800" : "bg-white text-slate-600 border border-slate-100"
        )}
      >
        {isDarkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
      </button>

      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className={cn(
          "w-full max-w-md p-8 md:p-10 rounded-[3rem] shadow-2xl border transition-colors duration-300",
          isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-100"
        )}
      >
        <div className="text-center mb-10 space-y-4">
          <div className={cn(
            "w-20 h-20 rounded-3xl flex items-center justify-center mx-auto shadow-xl transition-colors",
            isDarkMode ? "bg-blue-500/20 text-blue-400" : "bg-gradient-to-br from-[#0047AB] to-[#22c55e] text-white"
          )}>
            <ShieldCheck className="w-12 h-12" />
          </div>
          <div className="space-y-1">
            <h2 className={cn(
              "text-3xl font-black tracking-tight",
              isDarkMode ? "text-white" : "text-slate-900"
            )}>VeriBuy</h2>
            <p className={cn(
              "text-sm font-medium",
              isDarkMode ? "text-slate-400" : "text-slate-500"
            )}>
              {isLogin ? 'سجل دخولك للبدء في فحص المنتجات' : 'أنشئ حساباً جديداً للانضمام إلينا'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {!isLogin && (
            <div className="space-y-1">
              <label className={cn(
                "text-xs font-bold mr-2",
                isDarkMode ? "text-slate-400" : "text-slate-700"
              )}>اسم المستخدم</label>
              <div className="relative">
                <User className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                <input 
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className={cn(
                    "w-full pr-12 pl-4 py-4 border rounded-2xl focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all",
                    isDarkMode ? "bg-slate-800 border-slate-700 text-white placeholder:text-slate-500" : "bg-slate-50 border-slate-200 text-slate-900"
                  )}
                  placeholder="أدخل اسم المستخدم"
                  required={!isLogin}
                />
              </div>
            </div>
          )}

          {!isLogin && (
            <div className="space-y-1">
              <label className={cn(
                "text-xs font-bold mr-2",
                isDarkMode ? "text-slate-400" : "text-slate-700"
              )}>رقم الهاتف</label>
              <div className="relative">
                <Phone className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                <input 
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={cn(
                    "w-full pr-12 pl-4 py-4 border rounded-2xl focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all",
                    isDarkMode ? "bg-slate-800 border-slate-700 text-white placeholder:text-slate-500" : "bg-slate-50 border-slate-200 text-slate-900"
                  )}
                  placeholder="07XXXXXXXX"
                  required={!isLogin}
                />
              </div>
            </div>
          )}

          <div className="space-y-1">
            <label className={cn(
              "text-xs font-bold mr-2",
              isDarkMode ? "text-slate-400" : "text-slate-700"
            )}>البريد الإلكتروني</label>
            <div className="relative">
              <User className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
              <input 
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={cn(
                  "w-full pr-12 pl-4 py-4 border rounded-2xl focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all",
                  isDarkMode ? "bg-slate-800 border-slate-700 text-white placeholder:text-slate-500" : "bg-slate-50 border-slate-200 text-slate-900"
                )}
                placeholder="example@mail.com"
                required
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className={cn(
              "text-xs font-bold mr-2",
              isDarkMode ? "text-slate-400" : "text-slate-700"
            )}>كلمة المرور</label>
            <div className="relative">
              <Lock className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
              <input 
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={cn(
                  "w-full pr-12 pl-4 py-4 border rounded-2xl focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all",
                  isDarkMode ? "bg-slate-800 border-slate-700 text-white placeholder:text-slate-500" : "bg-slate-50 border-slate-200 text-slate-900"
                )}
                placeholder="••••••••"
                required
              />
            </div>
          </div>

          <div className="flex justify-center py-2">
            <ReCAPTCHA
              sitekey={import.meta.env.VITE_RECAPTCHA_SITE_KEY || "6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI"} // Default test key if not set
              onChange={(token) => setRecaptchaToken(token)}
              theme={isDarkMode ? "dark" : "light"}
            />
          </div>

          {error && (
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className={cn(
                "p-4 rounded-2xl text-sm flex flex-col gap-2",
                error.includes('بنجاح') ? "bg-emerald-50 text-emerald-700 border border-emerald-100" : "bg-red-50 text-red-700 border border-red-100"
              )}
            >
              <div className="flex items-center gap-3">
                {error.includes('بنجاح') ? <CheckCircle2 className="w-5 h-5 shrink-0" /> : <AlertCircle className="w-5 h-5 shrink-0" />}
                <span className="flex-1">{error}</span>
              </div>
              {error.includes('التحقق') && !error.includes('بنجاح') && (
                <button 
                  type="button"
                  onClick={handleResendVerification}
                  className="text-xs font-bold underline text-right mr-8 hover:opacity-80 transition-opacity"
                >
                  إعادة إرسال رابط التحقق؟
                </button>
              )}
            </motion.div>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-4 bg-primary text-white rounded-2xl font-bold shadow-lg shadow-primary/20 hover:bg-primary-dark active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {isLoading ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <>
                {isLogin ? <LogIn className="w-5 h-5" /> : <UserPlus className="w-5 h-5" />}
                {isLogin ? 'تسجيل الدخول' : 'إنشاء حساب'}
              </>
            )}
          </button>
        </form>

        <div className="mt-6">
          <div className="relative mb-6">
            <div className="absolute inset-0 flex items-center">
              <div className={cn(
                "w-full border-t",
                isDarkMode ? "border-slate-800" : "border-slate-200"
              )}></div>
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className={cn(
                "px-4 font-medium transition-colors",
                isDarkMode ? "bg-slate-900 text-slate-500" : "bg-white text-slate-500"
              )}>أو عبر</span>
            </div>
          </div>

          <button
            onClick={handleGoogleSignIn}
            disabled={isLoading}
            className={cn(
              "w-full py-4 border rounded-2xl font-bold shadow-sm active:scale-[0.98] transition-all flex items-center justify-center gap-3 disabled:opacity-50",
              isDarkMode ? "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700" : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
            )}
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24">
              <path
                fill="currentColor"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="currentColor"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="currentColor"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="currentColor"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            تسجيل الدخول عبر جوجل
          </button>
        </div>

        <div className="mt-8 text-center">
          <button 
            onClick={() => {
              setIsLogin(!isLogin);
              setError(null);
            }}
            className={cn(
              "text-sm transition-colors",
              isDarkMode ? "text-slate-500 hover:text-blue-400" : "text-slate-500 hover:text-blue-600"
            )}
          >
            {isLogin ? 'ليس لديك حساب؟ سجل الآن' : 'لديك حساب بالفعل؟ سجل دخولك'}
          </button>
        </div>
      </motion.div>
    </div>
  );
}

export default function App() {
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const saved = localStorage.getItem('isDarkMode');
    return saved ? JSON.parse(saved) : false;
  });

  useEffect(() => {
    localStorage.setItem('isDarkMode', JSON.stringify(isDarkMode));
  }, [isDarkMode]);

  const [image, setImage] = useState<string | null>(null);
  const [textQuery, setTextQuery] = useState('');
  const [location, setLocation] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  
  // Feedback states
  const [rating, setRating] = useState<number>(0);
  const [feedbackText, setFeedbackText] = useState('');
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState(false);
  const [totalScans, setTotalScans] = useState<number | null>(null);
  const [userLocation, setUserLocation] = useState<{lat: number, lng: number} | null>(null);
  const [activeTab, setActiveTab] = useState<'verify' | 'assistant' | 'products' | 'favorites' | 'stats' | 'membership' | 'agent' | 'cart' | 'chat_room' | 'notifications'>('verify');
  const [productTab, setProductTab] = useState<'search' | 'marketplace'>('marketplace');
  const [assistantQuery, setAssistantQuery] = useState('');
  const [assistantResponse, setAssistantResponse] = useState<string | null>(null);
  const [isAssistantLoading, setIsAssistantLoading] = useState(false);
  
  // Search & Nearby states
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  
  // Favorites states
  const [favorites, setFavorites] = useState<any[]>([]);
  const [isFavoritesLoading, setIsFavoritesLoading] = useState(false);
  
  // Stats states
  const [topProducts, setTopProducts] = useState<any[]>([]);
  const [isStatsLoading, setIsStatsLoading] = useState(false);
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [subscriptionExpiry, setSubscriptionExpiry] = useState<Date | null>(null);
  const [voucherCode, setVoucherCode] = useState('');
  const [isRedeeming, setIsRedeeming] = useState(false);
  const [isUpgrading, setIsUpgrading] = useState(false);
  const [upgradeMessage, setUpgradeMessage] = useState<{ text: string, type: 'success' | 'error' } | null>(null);
  const [newVoucherAmount, setNewVoucherAmount] = useState<number>(5000);
  const [isGeneratingVoucher, setIsGeneratingVoucher] = useState(false);
  const [lastGeneratedCode, setLastGeneratedCode] = useState<string | null>(null);

  // User states
  const [user, setUser] = useState<any>(null);
  const isOwner = user && (user.username === 'mohaamedfiras' || user.email === 'mohammedjbou77@gmail.com');
  const [trialDaysLeft, setTrialDaysLeft] = useState<number | null>(null);
  const [isTrialExpired, setIsTrialExpired] = useState(false);
  const [allowMembershipAccess, setAllowMembershipAccess] = useState(false);
  const [showTrialWelcome, setShowTrialWelcome] = useState(false);

  // Notifications states
  const [notifications, setNotifications] = useState<any[]>([]);
  const [newNotification, setNewNotification] = useState({ title: '', message: '' });
  const [isSendingNotification, setIsSendingNotification] = useState(false);

  // Cart states
  const [cart, setCart] = useState<CartItem[]>([]);
  const [isCartLoading, setIsCartLoading] = useState(false);

  // Load cart from Firestore
  useEffect(() => {
    if (db && user) {
      const cartRef = doc(db, "carts", user.uid);
      const unsubscribe = onSnapshot(cartRef, (doc) => {
        if (doc.exists()) {
          setCart(doc.data().items || []);
        } else {
          setCart([]);
        }
      });
      return () => unsubscribe();
    }
  }, [db, user]);

  // Sync cart to Firestore
  const syncCart = async (newCart: CartItem[]) => {
    if (db && user) {
      const cartRef = doc(db, "carts", user.uid);
      await setDoc(cartRef, { items: newCart }, { merge: true });
    }
  };

  const addToCart = async (product: any, agent: any) => {
    if (cart.length > 0 && cart[0].agentId !== agent.userId) {
      alert(`لا يمكنك التسوق من أكثر من وكيل في نفس العربة. يرجى إفراغ العربة أولاً أو فتح عربة جديدة لوكيل آخر.`);
      return;
    }

    let newCart;
    const existingItem = cart.find(item => item.id === product.id);
    if (existingItem) {
      newCart = cart.map(item => 
        item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item
      );
    } else {
      newCart = [...cart, {
        id: product.id,
        name: product.name,
        price: product.price,
        agentId: agent.userId,
        agentName: agent.brandName,
        agentPhone: agent.phone,
        quantity: 1,
        image: product.image
      }];
    }
    setCart(newCart);
    await syncCart(newCart);
  };

  const removeFromCart = async (productId: string) => {
    const newCart = cart.filter(item => item.id !== productId);
    setCart(newCart);
    await syncCart(newCart);
  };

  const updateCartQuantity = async (productId: string, delta: number) => {
    const newCart = cart.map(item => {
      if (item.id === productId) {
        const newQty = Math.max(1, item.quantity + delta);
        return { ...item, quantity: newQty };
      }
      return item;
    });
    setCart(newCart);
    await syncCart(newCart);
  };

  const clearCart = async () => {
    setCart([]);
    await syncCart([]);
  };

  // Agent states
  const [isAgent, setIsAgent] = useState(false);
  const [agentData, setAgentData] = useState<any>(null);

  const [chatTarget, setChatTarget] = useState<{ agentId: string, agentName: string } | null>(null);
  const [agentOrders, setAgentOrders] = useState<any[]>([]);
  const [isOrdersLoading, setIsOrdersLoading] = useState(false);
  const [activeAgentTab, setActiveAgentTab] = useState<'dashboard' | 'orders' | 'chats'>('dashboard');

  // Load agent orders
  useEffect(() => {
    if (user && isAgent) {
      const q = query(collection(db, "orders"), where("agentId", "==", user.uid));
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const orders = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        orders.sort((a: any, b: any) => {
          const timeA = a.createdAt?.toMillis?.() || a.createdAt?.seconds * 1000 || 0;
          const timeB = b.createdAt?.toMillis?.() || b.createdAt?.seconds * 1000 || 0;
          return timeB - timeA;
        });
        setAgentOrders(orders);
      });
      return () => unsubscribe();
    }
  }, [user, isAgent]);

  const handleCheckout = async () => {
    if (!user || cart.length === 0) return;
    
    setIsCartLoading(true);
    try {
      const orderData = {
        customerId: user.uid,
        customerName: user.username || 'عميل',
        customerEmail: user.email,
        agentId: cart[0].agentId,
        agentName: cart[0].agentName,
        items: cart,
        total: cart.reduce((acc, item) => acc + (parseInt(item.price.replace(/\D/g, '')) * item.quantity), 0),
        status: 'pending',
        createdAt: serverTimestamp()
      };
      
      await addDoc(collection(db, "orders"), orderData);
      
      // Fetch agent email for notification
      const agentDoc = await getDoc(doc(db, "agents", cart[0].agentId));
      const agentEmail = agentDoc.exists() ? agentDoc.data().userEmail : null;

      // Notify via WhatsApp (as requested)
      const orderDetails = cart.map(item => `- ${item.name} (العدد: ${item.quantity}, السعر: ${item.price})`).join('\n');
      const total = orderData.total.toLocaleString();
      const message = `مرحباً ${cart[0].agentName}، تم إرسال طلب جديد عبر VeriBuy:\n\n${orderDetails}\n\nالإجمالي: ${total} د.ع\nشكراً لكم.`;
      window.open(`https://wa.me/${cart[0].agentPhone.replace(/\D/g, '')}?text=${encodeURIComponent(message)}`, '_blank');
      
      // Send Email Notification to Agent
      if (agentEmail) {
        try {
          await fetch('/api/send-email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              to: agentEmail,
              subject: 'طلب جديد - VeriBuy',
              html: `
                <div dir="rtl" style="font-family: sans-serif;">
                  <h2>طلب جديد من ${orderData.customerName}</h2>
                  <p>تفاصيل الطلب:</p>
                  <ul>
                    ${cart.map(item => `<li>${item.name} - الكمية: ${item.quantity}</li>`).join('')}
                  </ul>
                  <p><strong>الإجمالي: ${total} د.ع</strong></p>
                  <p>يرجى مراجعة لوحة التحكم الخاصة بك.</p>
                </div>
              `
            })
          });
        } catch (emailErr) {
          console.error("Failed to send order email:", emailErr);
        }
      }

      // Update stock and check for low stock alerts
      for (const item of cart) {
        const productRef = doc(db, "agent_products", item.id);
        const productDoc = await getDoc(productRef);
        if (productDoc.exists()) {
          const currentStock = parseInt(productDoc.data().stock || '0');
          const newStock = Math.max(0, currentStock - item.quantity);
          await updateDoc(productRef, { stock: newStock.toString() });

          // Low stock alert (threshold: 5)
          if (newStock <= 5 && agentEmail) {
            try {
              await fetch('/api/send-email', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  to: agentEmail,
                  subject: 'تنبيه: مخزون منخفض - VeriBuy',
                  html: `
                    <div dir="rtl" style="font-family: sans-serif;">
                      <h3>تنبيه مخزون منخفض للمنتج: ${item.name}</h3>
                      <p>الكمية المتبقية حالياً: <strong>${newStock}</strong></p>
                      <p>يرجى تحديث المخزون لتجنب نفاذ الكمية.</p>
                    </div>
                  `
                })
              });
            } catch (lowStockErr) {
              console.error("Failed to send low stock email:", lowStockErr);
            }
          }
        }
      }
      
      await clearCart();
      alert("تم إرسال طلبك بنجاح! سيتم إشعار الوكيل بطلبك عبر واتساب والبريد الإلكتروني.");
      setActiveTab('products');
    } catch (err) {
      console.error("Checkout error:", err);
      alert("حدث خطأ أثناء إرسال الطلب.");
    } finally {
      setIsCartLoading(false);
    }
  };

  const deleteOldMessages = async (chatId: string) => {
    const oneMonthAgo = new Date();
    oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);
    
    const q = query(
      collection(db, "messages"), 
      where("chatId", "==", chatId), 
      where("createdAt", "<", oneMonthAgo)
    );
    
    const snapshot = await getDocs(q);
    const deletePromises = snapshot.docs.map(d => deleteDoc(d.ref));
    await Promise.all(deletePromises);
  };

  const deleteChat = async (chatId: string) => {
    if (!confirm("هل أنت متأكد من حذف هذه المحادثة بالكامل؟")) return;
    const q = query(collection(db, "messages"), where("chatId", "==", chatId));
    const snapshot = await getDocs(q);
    const deletePromises = snapshot.docs.map(d => deleteDoc(d.ref));
    await Promise.all(deletePromises);
    alert("تم حذف المحادثة.");
  };

  const [isRegisteringAgent, setIsRegisteringAgent] = useState(false);
  const [agentForm, setAgentForm] = useState({
    fullName: '',
    brandName: '',
    phone: '',
    address: '',
    socialLink: '',
    coverImage: null as string | null,
    location: null as {lat: number, lng: number} | null
  });
  const [agentProducts, setAgentProducts] = useState<any[]>([]);
  const [allAgents, setAllAgents] = useState<any[]>([]);
  const [allAgentProducts, setAllAgentProducts] = useState<any[]>([]);
  const [isMarketplaceLoading, setIsMarketplaceLoading] = useState(false);
  const [marketplaceSearch, setMarketplaceSearch] = useState('');
  const [selectedAgent, setSelectedAgent] = useState<any | null>(null);
  const [isAddingProduct, setIsAddingProduct] = useState(false);
  const [agentRegStep, setAgentRegStep] = useState<'info' | 'payment' | 'form'>('info');
  const [hasPledged, setHasPledged] = useState(false);
  const [newProduct, setNewProduct] = useState({
    name: '',
    description: '',
    price: '',
    stock: '10',
    image: null as string | null
  });

  const [chatMessages, setChatMessages] = useState<any[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [isSendingMessage, setIsSendingMessage] = useState(false);

  useEffect(() => {
    if (user && chatTarget) {
      const chatId = [user.uid, chatTarget.agentId].sort().join('_');
      
      // Auto-delete old messages
      deleteOldMessages(chatId);

      const q = query(
        collection(db, "messages"), 
        where("chatId", "==", chatId)
      );
      
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const messages = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        messages.sort((a: any, b: any) => {
          const timeA = a.createdAt?.toMillis?.() || a.createdAt?.seconds * 1000 || 0;
          const timeB = b.createdAt?.toMillis?.() || b.createdAt?.seconds * 1000 || 0;
          return timeA - timeB;
        });
        setChatMessages(messages);
      });
      return () => unsubscribe();
    }
  }, [user, chatTarget]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !chatTarget || !newMessage.trim()) return;
    
    setIsSendingMessage(true);
    try {
      const chatId = [user.uid, chatTarget.agentId].sort().join('_');
      await addDoc(collection(db, "messages"), {
        chatId,
        senderId: user.uid,
        senderName: user.username || 'مستخدم',
        text: newMessage,
        createdAt: serverTimestamp()
      });
      setNewMessage('');
    } catch (err) {
      console.error("Send message error:", err);
    } finally {
      setIsSendingMessage(false);
    }
  };

  const [chatMessagesAI, setChatMessagesAI] = useState<any[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Check trial period
  useEffect(() => {
    if (!user) return;

    const checkTrial = () => {
      if (isOwner) {
        setTrialDaysLeft(999);
        setIsTrialExpired(false);
        return;
      }
      let createdAt: Date;
      
      if (user.createdAt) {
        // Handle Firestore Timestamp or Date
        createdAt = typeof user.createdAt.toDate === 'function' 
          ? user.createdAt.toDate() 
          : new Date(user.createdAt);
      } else {
        // Fallback for old users
        createdAt = new Date();
      }

      const now = new Date();
      
      // Check for subscription expiry first
      if (user.subscriptionExpiry) {
        const expiry = typeof user.subscriptionExpiry.toDate === 'function'
          ? user.subscriptionExpiry.toDate()
          : new Date(user.subscriptionExpiry);
        
        setSubscriptionExpiry(expiry);
        
        if (expiry > now) {
          const diffTime = expiry.getTime() - now.getTime();
          const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
          setTrialDaysLeft(diffDays);
          setIsTrialExpired(false);
          return;
        }
      }

      const diffTime = Math.abs(now.getTime() - createdAt.getTime());
      const diffDays = diffTime / (1000 * 60 * 60 * 24);
      const remaining = Math.max(0, 7 - diffDays);
      
      setTrialDaysLeft(Math.ceil(remaining));
      setIsTrialExpired(remaining <= 0);

      // Show welcome alert for very new users (within first minute)
      if (diffTime < 60000) {
        setShowTrialWelcome(true);
      }
    };

    checkTrial();
    const interval = setInterval(checkTrial, 3600000); // Check every hour
    return () => clearInterval(interval);
  }, [user]);
  const [dailyScanCount, setDailyScanCount] = useState(0);
  const [dailyAssistantCount, setDailyAssistantCount] = useState(0);

  // Check and reset daily usage
  useEffect(() => {
    if (!user || !db) return;

    const checkUsage = async () => {
      const today = new Date().toISOString().split('T')[0];
      const userDocRef = doc(db, "users", user.id);
      
      if (user.lastUsageReset !== today) {
        await updateDoc(userDocRef, {
          dailyScanCount: 0,
          dailyAssistantCount: 0,
          lastUsageReset: today
        });
        setDailyScanCount(0);
        setDailyAssistantCount(0);
      } else {
        setDailyScanCount(user.dailyScanCount || 0);
        setDailyAssistantCount(user.dailyAssistantCount || 0);
      }
    };

    checkUsage();
  }, [user, db]);

  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [showAbout, setShowAbout] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);

  // Get user location and handle auth state on mount
  React.useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        // Fetch additional user data from Firestore
        const userDoc = await getDoc(doc(db, "users", firebaseUser.uid));
        const userData = userDoc.exists() ? userDoc.data() : {};
        
        const fullUser = { 
          id: firebaseUser.uid, 
          email: firebaseUser.email, 
          username: firebaseUser.displayName || userData.username || 'مستخدم',
          walletBalance: userData.walletBalance || 0,
          ...userData 
        };
        setUser(fullUser);
        setWalletBalance(userData.walletBalance || 0);
        localStorage.setItem('veribuy_user', JSON.stringify(fullUser));
      } else {
        setUser(null);
        localStorage.removeItem('veribuy_user');
      }
      setIsAuthChecking(false);
    });

    if ("geolocation" in navigator) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setUserLocation({
            lat: position.coords.latitude,
            lng: position.coords.longitude
          });
        },
        (error) => {
          console.error("Error getting location:", error);
        }
      );
    }

    return () => unsubscribe();
  }, []);

  // Fetch marketplace data
  React.useEffect(() => {
    if (!db) return;
    
    setIsMarketplaceLoading(true);
    const unsubAgents = onSnapshot(collection(db, "agents"), (snapshot) => {
      const agentsList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setAllAgents(agentsList);
      setIsMarketplaceLoading(false);
    }, (err) => {
      console.error("Error fetching agents:", err);
      setIsMarketplaceLoading(false);
    });

    const unsubProducts = onSnapshot(collection(db, "agent_products"), (snapshot) => {
      const productsList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setAllAgentProducts(productsList);
    }, (err) => {
      console.error("Error fetching products:", err);
    });

    return () => {
      unsubAgents();
      unsubProducts();
    };
  }, [db]);
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setImage(reader.result as string);
        setResult(null);
        setError(null);
        setFeedbackSubmitted(false);
        setRating(0);
        setFeedbackText('');
      };
      reader.readAsDataURL(file);
    }
  };

  const analyzeProduct = async () => {
    if (!image && !textQuery.trim()) {
      setError("يرجى إدخال صورة أو وصف نصي للمنتج.");
      return;
    }

    setIsAnalyzing(true);
    setError(null);
    setFeedbackSubmitted(false);

    // Check usage limits
    const isPaid = user.subscriptionExpiry && (typeof user.subscriptionExpiry.toDate === 'function' ? user.subscriptionExpiry.toDate() : new Date(user.subscriptionExpiry)) > new Date();
    const scanLimit = isPaid ? 15 : 5;

    if (dailyScanCount >= scanLimit && !isOwner) {
      setError(`لقد وصلت إلى الحد اليومي لفحص المنتجات (${scanLimit} منتجات). يرجى المحاولة غداً أو ترقية حسابك.`);
      setIsAnalyzing(false);
      return;
    }

    try {
      const parts: any[] = [
        { text: `حلل هذا المنتج. الوصف النصي: ${textQuery}. الموقع الجغرافي للمستخدم: ${location}. هل هو أصلي أم مقلد؟ ابحث عن وكلاء معتمدين في هذا الموقع.` }
      ];

      if (image) {
        const base64Data = image.split(',')[1];
        parts.push({
          inlineData: {
            mimeType: "image/jpeg",
            data: base64Data,
          },
        });
      }

      const resultData = await callAI({
        model: "gemini-3-flash-preview",
        contents: [{ parts }],
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: "application/json",
          responseSchema: RESPONSE_SCHEMA,
          tools: [{ googleSearch: {} }],
        },
      });

      const data = JSON.parse(resultData.text || "{}") as AnalysisResult;
      setResult(data);

      // Update usage count
      if (db && user) {
        const userDocRef = doc(db, "users", user.id);
        await updateDoc(userDocRef, {
          dailyScanCount: increment(1)
        });
        setDailyScanCount(prev => prev + 1);

        const searchLogRef = collection(db, "search_logs");
        await addDoc(searchLogRef, {
          userId: user.id,
          query: textQuery || data.productName,
          productName: data.productName,
          brand: data.brand,
          status: data.status,
          timestamp: serverTimestamp()
        });

        // Update product stats
        const productStatRef = doc(db, "product_stats", data.productName.toLowerCase());
        try {
          await updateDoc(productStatRef, {
            searchCount: increment(1),
            lastSearched: serverTimestamp()
          });
        } catch (e) {
          await setDoc(productStatRef, {
            productName: data.productName,
            searchCount: 1,
            lastSearched: serverTimestamp()
          }, { merge: true });
        }
      }

      // Increment scan counter
      if (db) {
        const statsDoc = doc(db, "stats", "global");
        try {
          await updateDoc(statsDoc, {
            totalScans: increment(1)
          });
        } catch (e) {
          // If update fails (doc might not exist yet), try to set it
          await setDoc(statsDoc, { totalScans: 1 }, { merge: true });
        }
      }
    } catch (err: any) {
      console.error(err);
      const errorMsg = err.message || "";
      if (errorMsg.includes("location is not supported")) {
        setError("عذراً، خدمة Gemini غير متوفرة حالياً في منطقتك الجغرافية. جرب استخدام VPN أو خادم في منطقة مدعومة.");
      } else if (errorMsg.includes("API key not valid")) {
        setError("مفتاح API غير صالح. يرجى التأكد من نسخ المفتاح بشكل صحيح من Google AI Studio.");
      } else {
        setError(`حدث خطأ: ${errorMsg || "يرجى المحاولة مرة أخرى."}`);
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleFeedbackSubmit = async () => {
    if (rating === 0) return;
    
    setIsSubmittingFeedback(true);
    try {
      // Save feedback to Firebase Firestore
      if (db) {
        await addDoc(collection(db, "feedback"), {
          rating,
          feedbackText,
          productName: result?.productName,
          brand: result?.brand,
          status: result?.status,
          timestamp: serverTimestamp(),
        });
      } else {
        // Mock API call if Firebase is not configured
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
      setFeedbackSubmitted(true);
    } catch (error) {
      console.error("Error submitting feedback:", error);
      // Fallback for demo: still show success
      setFeedbackSubmitted(true);
    } finally {
      setIsSubmittingFeedback(false);
    }
  };

  const handleAssistantSubmit = async () => {
    if (!assistantQuery.trim() || !user) return;
    
    const currentQuery = assistantQuery;
    const userMsg = { id: Date.now().toString(), text: currentQuery, sender: 'user', createdAt: new Date() };
    
    setChatMessages(prev => [...prev, userMsg]);
    setAssistantQuery('');
    setIsAssistantLoading(true);

    // Check usage limits
    const isPaid = user.subscriptionExpiry && (typeof user.subscriptionExpiry.toDate === 'function' ? user.subscriptionExpiry.toDate() : new Date(user.subscriptionExpiry)) > new Date();
    const assistantLimit = isPaid ? 20 : 5;

    if (dailyAssistantCount >= assistantLimit && !isOwner) {
      const limitMsg = { 
        id: Date.now().toString(), 
        text: `لقد وصلت إلى الحد اليومي لرسائل المساعد الذكي (${assistantLimit} رسائل). يرجى المحاولة غداً أو ترقية حسابك للحصول على حد أعلى.`, 
        sender: 'assistant', 
        createdAt: new Date() 
      };
      setChatMessages(prev => [...prev, limitMsg]);
      setIsAssistantLoading(false);
      return;
    }

    try {
      const history = chatMessages.map(msg => ({
        role: msg.sender === 'user' ? 'user' : 'model',
        parts: [{ text: msg.text }]
      }));

      // Add the current message to history for the API call
      const contents = [
        ...history,
        { role: 'user', parts: [{ text: currentQuery }] }
      ];

      const resultData = await callAI({
        model: "gemini-3-flash-preview",
        contents,
        config: {
          systemInstruction: `أنت مساعد ذكي متخصص في المنتجات والمحلات التجارية وتعمل لصالح منصة VeriBuy. 
          موقع المستخدم الحالي هو: ${userLocation ? `خط العرض ${userLocation.lat}, خط الطول ${userLocation.lng}` : 'غير معروف'}.
          ساعد المستخدم في العثور على منتجات، مقارنة أسعار، أو العثور على محلات قريبة. 
          إذا طلب المستخدم محلات قريبة، استخدم معلومات موقعه لتقديم نصائح دقيقة.
          اجعل إجاباتك ودودة، مفصلة، وباللغة العربية.`,
          tools: [{ googleSearch: {} }]
        }
      });

      const aiText = resultData.text || "عذراً، لم أتمكن من العثور على إجابة.";

      const aiMsg = { id: (Date.now() + 1).toString(), text: aiText, sender: 'assistant', createdAt: new Date() };
      setChatMessages(prev => [...prev, aiMsg]);

      // Update usage count
      if (db && user) {
        const userDocRef = doc(db, "users", user.id);
        await updateDoc(userDocRef, {
          dailyAssistantCount: increment(1)
        });
        setDailyAssistantCount(prev => prev + 1);
      }

    } catch (err: any) {
      console.error("Assistant error:", err);
      const errorMsgText = err.message || "";
      let responseText = "عذراً، حدث خطأ أثناء معالجة طلبك.";
      
      if (errorMsgText.includes("location is not supported")) {
        responseText = "عذراً، خدمة المساعد الذكي غير متوفرة في منطقتك الجغرافية حالياً.";
      } else if (errorMsgText.includes("API key")) {
        responseText = "هناك مشكلة في مفتاح API الخاص بالذكاء الاصطناعي. يرجى التأكد من إعدادات Netlify.";
      } else {
        responseText += ` (الخطأ: ${errorMsgText})`;
      }

      const errorMsg = { id: Date.now().toString(), text: responseText, sender: 'assistant', createdAt: new Date() };
      setChatMessages(prev => [...prev, errorMsg]);
    } finally {
      setIsAssistantLoading(false);
    }
  };

  // Scroll to bottom of chat
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  // Listen for agent status
  useEffect(() => {
    if (!user || !db) return;
    const unsubscribe = onSnapshot(doc(db, "agents", user.id), (doc) => {
      if (doc.exists()) {
        setIsAgent(true);
        setAgentData(doc.data());
      } else {
        setIsAgent(false);
        setAgentData(null);
      }
    });
    return () => unsubscribe();
  }, [user]);

  // Listen for agent products
  useEffect(() => {
    if (!isAgent || !user || !db) return;
    const q = query(
      collection(db, "agent_products"),
      where("agentId", "==", user.id)
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const products = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      products.sort((a: any, b: any) => {
        const timeA = a.createdAt?.toMillis?.() || a.createdAt?.seconds * 1000 || 0;
        const timeB = b.createdAt?.toMillis?.() || b.createdAt?.seconds * 1000 || 0;
        return timeB - timeA;
      });
      setAgentProducts(products);
    });
    return () => unsubscribe();
  }, [isAgent, user]);

  const handleAgentPayment = async () => {
    if (!user || !db) return;
    if (walletBalance < 10000) {
      alert("رصيد المحفظة غير كافٍ. يرجى شحن المحفظة أولاً.");
      return;
    }

    setIsRegisteringAgent(true);
    try {
      const newBalance = walletBalance - 10000;
      await updateDoc(doc(db, "users", user.id), {
        walletBalance: newBalance
      });
      setWalletBalance(newBalance);
      setAgentRegStep('form');
    } catch (err) {
      console.error("Error during agent payment:", err);
      alert("حدث خطأ أثناء عملية الدفع. حاول مرة أخرى.");
    } finally {
      setIsRegisteringAgent(false);
    }
  };

  const handleAgentRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !db) return;
    if (!hasPledged) {
      alert("يرجى التعهد بصحة المعلومات المدخلة.");
      return;
    }
    
    setIsRegisteringAgent(true);
    try {
      const expiryDate = new Date();
      expiryDate.setDate(expiryDate.getDate() + 30); // 1 month

      await setDoc(doc(db, "agents", user.id), {
        ...agentForm,
        userId: user.id,
        userEmail: user.email,
        createdAt: serverTimestamp(),
        subscriptionExpiry: expiryDate,
        status: 'active',
        paidAmount: 10000,
        pledged: true
      });
      
      // Also update user doc to reflect agent status and expiry
      await updateDoc(doc(db, "users", user.id), {
        isAgent: true,
        agentSubscriptionExpiry: expiryDate
      });
      
      setIsAgent(true);
    } catch (err) {
      console.error("Error registering agent:", err);
    } finally {
      setIsRegisteringAgent(false);
    }
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !db || !isAgent) return;

    setIsAddingProduct(true);
    try {
      await addDoc(collection(db, "agent_products"), {
        ...newProduct,
        agentId: user.id,
        createdAt: serverTimestamp()
      });
      setNewProduct({ name: '', description: '', price: '', stock: '10', image: null });
    } catch (err) {
      console.error("Error adding product:", err);
    } finally {
      setIsAddingProduct(false);
    }
  };

  const handleAgentProductImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setNewProduct(prev => ({ ...prev, image: reader.result as string }));
      };
      reader.readAsDataURL(file);
    }
  };

  const deleteAgentProduct = async (productId: string) => {
    if (!db || !productId) return;
    
    try {
      console.log("Deleting product:", productId);
      await deleteDoc(doc(db, "agent_products", productId));
      setUpgradeMessage({ text: "تم حذف المنتج بنجاح", type: 'success' });
      // Clear message after 3 seconds
      setTimeout(() => setUpgradeMessage(null), 3000);
    } catch (err) {
      console.error("Error deleting product:", err);
      setUpgradeMessage({ text: "حدث خطأ أثناء حذف المنتج", type: 'error' });
      setTimeout(() => setUpgradeMessage(null), 3000);
    }
  };
  const reset = () => {
    setImage(null);
    setTextQuery('');
    setLocation('');
    setResult(null);
    setError(null);
    setFeedbackSubmitted(false);
    setRating(0);
    setFeedbackText('');
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      localStorage.removeItem('veribuy_user');
      setUser(null);
    } catch (error) {
      console.error("Logout error:", error);
    }
  };

  const toggleFavorite = async (product: any) => {
    if (!user || !db) return;
    
    const favId = `${user.id}_${product.productName.replace(/\s+/g, '_')}`;
    const favRef = doc(db, "favorites", favId);
    
    const isAlreadyFav = favorites.some(f => f.productName === product.productName);
    
    try {
      if (isAlreadyFav) {
        // Remove from favorites
        await deleteDoc(favRef);
      } else {
        // Add to favorites
        await setDoc(favRef, {
          userId: user.id,
          productName: product.productName,
          brand: product.brand || '',
          status: product.status || 'UNKNOWN',
          timestamp: serverTimestamp(),
          active: true
        });
      }
    } catch (e) {
      console.error("Error toggling favorite:", e);
    }
  };

  const handleSearchNearby = async () => {
    if (!searchQuery.trim()) return;
    
    setIsSearching(true);
    setSearchResults([]);
    
    try {
      const resultData = await callAI({
        model: "gemini-3-flash-preview",
        prompt: `ابحث عن أماكن بيع المنتج الأصلي: ${searchQuery}. الموقع الحالي للمستخدم: ${userLocation ? `خط العرض ${userLocation.lat}, خط الطول ${userLocation.lng}` : 'غير معروف'}. 
        أريد قائمة بالمحلات الموثوقة والوكلاء المعتمدين القريبين.`,
        config: {
          systemInstruction: "أنت مساعد متخصص في العثور على المنتجات الأصلية والمحلات الموثوقة. قدم المعلومات بشكل منظم باللغة العربية مع ذكر العناوين إن أمكن.",
          tools: [{ googleSearch: {} }]
        }
      });

      setSearchResults([{ text: resultData.text }]);
      
      // Log this search too
      if (db && user) {
        const productStatRef = doc(db, "product_stats", searchQuery.toLowerCase());
        await setDoc(productStatRef, {
          productName: searchQuery,
          searchCount: increment(1),
          lastSearched: serverTimestamp()
        }, { merge: true });
      }
    } catch (err: any) {
      console.error("Search error:", err);
      const errorMsg = err.message || "";
      if (errorMsg.includes("location is not supported")) {
        setError("عذراً، خدمة البحث الذكي غير متوفرة في منطقتك الجغرافية حالياً.");
      } else {
        setError(`حدث خطأ أثناء البحث: ${errorMsg}`);
      }
    } finally {
      setIsSearching(false);
    }
  };

  const handleRedeemVoucher = async () => {
    if (!voucherCode.trim() || !user || !db) return;
    
    setIsRedeeming(true);
    setUpgradeMessage(null);
    
    try {
      const voucherRef = doc(db, "vouchers", voucherCode.trim());
      const voucherSnap = await getDoc(voucherRef);
      
      if (!voucherSnap.exists()) {
        setUpgradeMessage({ text: "رمز القسيمة غير صحيح.", type: 'error' });
        return;
      }
      
      const voucherData = voucherSnap.data();
      if (voucherData.used) {
        setUpgradeMessage({ text: "هذه القسيمة تم استخدامها مسبقاً.", type: 'error' });
        return;
      }
      
      const value = voucherData.value || 5000;
      
      // Update user balance
      const userRef = doc(db, "users", user.id);
      await updateDoc(userRef, {
        walletBalance: increment(value)
      });
      
      // Mark voucher as used
      await updateDoc(voucherRef, {
        used: true,
        usedBy: user.id,
        usedAt: serverTimestamp()
      });
      
      setWalletBalance(prev => prev + value);
      setUpgradeMessage({ text: `تم شحن ${value.toLocaleString()} د.ع في محفظتك بنجاح!`, type: 'success' });
      setVoucherCode('');
    } catch (err) {
      console.error("Voucher error:", err);
      setUpgradeMessage({ text: "حدث خطأ أثناء شحن القسيمة. حاول مرة أخرى.", type: 'error' });
    } finally {
      setIsRedeeming(false);
    }
  };

  const handlePurchasePlan = async (months: number, price: number) => {
    if (!user || !db) return;
    
    if (walletBalance < price) {
      const msg = "رصيد المحفظة غير كافٍ. يرجى شحن قسيمة أولاً.";
      setUpgradeMessage({ text: msg, type: 'error' });
      alert(msg);
      return;
    }
    
    setIsUpgrading(true);
    setUpgradeMessage(null);
    
    try {
      const userRef = doc(db, "users", user.id);
      
      // Calculate new expiry
      const now = new Date();
      let currentExpiry = subscriptionExpiry && subscriptionExpiry > now ? subscriptionExpiry : now;
      const newExpiry = new Date(currentExpiry);
      newExpiry.setMonth(newExpiry.getMonth() + months);
      
      await updateDoc(userRef, {
        walletBalance: increment(-price),
        subscriptionExpiry: newExpiry
      });
      
      setWalletBalance(prev => prev - price);
      setSubscriptionExpiry(newExpiry);
      setUpgradeMessage({ text: `تم تفعيل العضوية لمدة ${months} شهر بنجاح!`, type: 'success' });
      
      // Update trial days left for UI
      const diffTime = newExpiry.getTime() - now.getTime();
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      setTrialDaysLeft(diffDays);
      setIsTrialExpired(false);
      
    } catch (err) {
      console.error("Upgrade error:", err);
      setUpgradeMessage({ text: "حدث خطأ أثناء تفعيل العضوية. حاول مرة أخرى.", type: 'error' });
    } finally {
      setIsUpgrading(false);
    }
  };

  const handleGenerateVoucher = async () => {
    if (!isOwner || !db) return;
    
    setIsGeneratingVoucher(true);
    try {
      const randomPart = () => Math.random().toString(36).substring(2, 6).toUpperCase();
      const code = `VB-${randomPart()}-${randomPart()}`;
      
      const voucherRef = doc(db, "vouchers", code);
      await setDoc(voucherRef, {
        code,
        value: newVoucherAmount,
        used: false,
        createdAt: serverTimestamp(),
        createdBy: user.id
      });
      
      setLastGeneratedCode(code);
    } catch (err) {
      console.error("Error generating voucher:", err);
    } finally {
      setIsGeneratingVoucher(false);
    }
  };

  // Listen for notifications
  useEffect(() => {
    if (!db || !user) return;
    const q = query(collection(db, "notifications"), orderBy("createdAt", "desc"));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const notifs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setNotifications(notifs);
    });
    return () => unsubscribe();
  }, [db, user]);

  const handleSendNotification = async () => {
    if (!isOwner || !db || !newNotification.title.trim() || !newNotification.message.trim()) return;
    
    setIsSendingNotification(true);
    try {
      await addDoc(collection(db, "notifications"), {
        title: newNotification.title,
        message: newNotification.message,
        createdAt: serverTimestamp(),
        createdBy: user.uid,
        senderName: user.username || 'Admin'
      });
      setNewNotification({ title: '', message: '' });
    } catch (err) {
      console.error("Send notification error:", err);
    } finally {
      setIsSendingNotification(false);
    }
  };

  // Real-time favorites listener
  useEffect(() => {
    if (!user || !db) return;
    
    const q = query(collection(db, "favorites"), where("userId", "==", user.id), where("active", "==", true));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const favs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setFavorites(favs);
    });
    
    return () => unsubscribe();
  }, [user]);

  // Fetch stats
  useEffect(() => {
    if (activeTab === 'stats' && db) {
      const fetchStats = async () => {
        setIsStatsLoading(true);
        try {
          const q = query(collection(db, "product_stats"), where("searchCount", ">", 0));
          const snapshot = await getDocs(q);
          const stats = snapshot.docs.map(doc => doc.data());
          // Sort by searchCount descending
          stats.sort((a, b) => b.searchCount - a.searchCount);
          setTopProducts(stats.slice(0, 10)); // Top 10
        } catch (e) {
          console.error("Error fetching stats:", e);
        } finally {
          setIsStatsLoading(false);
        }
      };
      fetchStats();
    }
  }, [activeTab]);

  if (isAuthChecking) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onAuthSuccess={setUser} />;
  }

  return (
    <div className={cn(
      "min-h-screen transition-colors duration-300 selection:bg-emerald-100",
      isDarkMode ? "bg-slate-950 text-slate-100" : "bg-[#f8fafc] text-slate-900"
    )} dir="rtl">
      {/* Bottom Navigation */}
      <div className={cn(
        "fixed bottom-0 left-0 right-0 backdrop-blur-xl border-t z-50 px-6 py-3 md:hidden transition-colors duration-300",
        isDarkMode ? "bg-slate-900/80 border-slate-800" : "bg-white/80 border-slate-100",
        isTrialExpired && !allowMembershipAccess ? "hidden" : "block"
      )}>
        <div className="flex items-center justify-around">
          {!isTrialExpired ? (
            <>
              <button 
                onClick={() => setActiveTab('verify')}
                className={cn("flex flex-col items-center gap-1 transition-all", activeTab === 'verify' ? "text-blue-600 scale-110" : "text-slate-400")}
              >
                <ShieldCheck className="w-6 h-6" />
                <span className="text-[10px] font-bold">فحص</span>
              </button>

              <button 
                onClick={() => setActiveTab('products')}
                className={cn("flex flex-col items-center gap-1 transition-all", activeTab === 'products' ? "text-blue-600 scale-110" : "text-slate-400")}
              >
                <Package className="w-6 h-6" />
                <span className="text-[10px] font-bold">المنتجات</span>
              </button>

              <button 
                onClick={() => setActiveTab('cart')}
                className={cn(
                  "flex flex-col items-center gap-1 transition-all relative",
                  activeTab === 'cart' ? "text-blue-600 scale-110" : "text-slate-400"
                )}
              >
                <ShoppingCart className="w-6 h-6" />
                <span className="text-[10px] font-bold">العربة</span>
                {cart.length > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 bg-rose-500 text-white text-[8px] font-black rounded-full flex items-center justify-center border border-white">
                    {cart.reduce((acc, item) => acc + item.quantity, 0)}
                  </span>
                )}
              </button>
            </>
          ) : (
            <button 
              onClick={() => setActiveTab('membership')}
              className={cn("flex flex-col items-center gap-1 transition-all text-emerald-600 scale-110")}
            >
              <Wallet className="w-6 h-6" />
              <span className="text-[10px] font-bold">العضوية والمحفظة</span>
            </button>
          )}

          {(activeTab === 'favorites' || activeTab === 'stats') && (
            <>
              <button 
                onClick={() => setActiveTab('favorites')}
                className={cn("flex flex-col items-center gap-1 transition-all", activeTab === 'favorites' ? "text-blue-600 scale-110" : "text-slate-400")}
              >
                <Heart className="w-6 h-6" />
                <span className="text-[10px] font-bold">المفضلة</span>
              </button>
              <button 
                onClick={() => setActiveTab('stats')}
                className={cn("flex flex-col items-center gap-1 transition-all", activeTab === 'stats' ? "text-blue-600 scale-110" : "text-slate-400")}
              >
                <BarChart3 className="w-6 h-6" />
                <span className="text-[10px] font-bold">إحصائيات</span>
              </button>
            </>
          )}

          {activeTab === 'assistant' && (
            <button 
              onClick={() => setActiveTab('assistant')}
              className={cn("flex flex-col items-center gap-1 transition-all", activeTab === 'assistant' ? "text-blue-600 scale-110" : "text-slate-400")}
            >
              <MessageSquareText className="w-6 h-6" />
              <span className="text-[10px] font-bold">المساعد</span>
            </button>
          )}

          {activeTab === 'membership' && (
            <button 
              onClick={() => setActiveTab('membership')}
              className={cn("flex flex-col items-center gap-1 transition-all", activeTab === 'membership' ? "text-emerald-600 scale-110" : "text-slate-400")}
            >
              <Sparkles className="w-6 h-6" />
              <span className="text-[10px] font-bold">العضوية</span>
            </button>
          )}
        </div>
      </div>
      {/* About Us Modal */}
      <AnimatePresence>
        {showAbout && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className={cn(
                "rounded-[2.5rem] p-8 md:p-12 max-w-2xl w-full max-h-[80vh] overflow-y-auto shadow-2xl relative transition-colors",
                isDarkMode ? "bg-slate-900 border border-slate-800" : "bg-white"
              )}
            >
              <button 
                onClick={() => setShowAbout(false)}
                className={cn(
                  "absolute top-6 left-6 p-2 rounded-full transition-colors",
                  isDarkMode ? "hover:bg-slate-800" : "hover:bg-slate-100"
                )}
              >
                <RefreshCcw className="w-6 h-6 text-slate-400 rotate-45" />
              </button>

              <div className="flex items-center gap-4 mb-8">
                <div className={cn(
                  "w-12 h-12 rounded-2xl flex items-center justify-center transition-colors",
                  isDarkMode ? "bg-blue-500/10" : "bg-blue-50"
                )}>
                  <Info className="w-6 h-6 text-blue-600" />
                </div>
                <h2 className={cn(
                  "text-3xl font-black",
                  isDarkMode ? "text-white" : "text-slate-900"
                )}>عن VeriBuy</h2>
              </div>

              <div className="prose prose-slate max-w-none text-right" dir="rtl">
                <p className={cn(
                  "text-lg leading-relaxed mb-6",
                  isDarkMode ? "text-slate-300" : "text-slate-600"
                )}>
                  VeriBuy هو نظام ذكي متطور يهدف إلى حماية المستهلكين من المنتجات المقلدة والمغشوشة. نحن نؤمن بأن لكل متسوق الحق في معرفة حقيقة ما يشتريه.
                </p>
                
                <h3 className={cn(
                  "text-xl font-bold mb-4",
                  isDarkMode ? "text-slate-200" : "text-slate-900"
                )}>رؤيتنا</h3>
                <p className={cn(
                  "mb-6",
                  isDarkMode ? "text-slate-400" : "text-slate-600"
                )}>
                  بناء مجتمع تسوق آمن وشفاف يعتمد على التكنولوجيا والذكاء الاصطناعي للحد من انتشار السلع المقلدة التي تضر بالاقتصاد وصحة المستهلك.
                </p>

                <h3 className={cn(
                  "text-xl font-bold mb-4",
                  isDarkMode ? "text-slate-200" : "text-slate-900"
                )}>كيف نعمل؟</h3>
                <p className={cn(
                  "mb-6",
                  isDarkMode ? "text-slate-400" : "text-slate-600"
                )}>
                  نستخدم نماذج متقدمة من الذكاء الاصطناعي (Gemini AI) لتحليل صور المنتجات، العلامات التجارية، والأسعار، ومقارنتها بقواعد بيانات الوكلاء المعتمدين لتزويدك بقرار دقيق حول أصالة المنتج.
                </p>

                <div className={cn(
                  "p-6 rounded-3xl border transition-colors",
                  isDarkMode ? "bg-blue-900/20 border-blue-900/30" : "bg-blue-50 border-blue-100"
                )}>
                  <p className={cn(
                    "font-bold text-sm",
                    isDarkMode ? "text-blue-300" : "text-blue-800"
                  )}>
                    ملاحظة: VeriBuy هو أداة مساعدة، وننصح دائماً بالتحقق من المصادر الرسمية عند الشك.
                  </p>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Privacy Policy Modal */}
      <AnimatePresence>
        {showPrivacy && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className={cn(
                "rounded-[2.5rem] p-8 md:p-12 max-w-2xl w-full max-h-[80vh] overflow-y-auto shadow-2xl relative transition-colors",
                isDarkMode ? "bg-slate-900 border border-slate-800" : "bg-white"
              )}
            >
              <button 
                onClick={() => setShowPrivacy(false)}
                className={cn(
                  "absolute top-6 left-6 p-2 rounded-full transition-colors",
                  isDarkMode ? "hover:bg-slate-800" : "hover:bg-slate-100"
                )}
              >
                <RefreshCcw className="w-6 h-6 text-slate-400 rotate-45" />
              </button>

              <div className="flex items-center gap-4 mb-8">
                <div className={cn(
                  "w-12 h-12 rounded-2xl flex items-center justify-center transition-colors",
                  isDarkMode ? "bg-emerald-500/10" : "bg-emerald-50"
                )}>
                  <Lock className="w-6 h-6 text-emerald-600" />
                </div>
                <h2 className={cn(
                  "text-3xl font-black",
                  isDarkMode ? "text-white" : "text-slate-900"
                )}>سياسة الخصوصية</h2>
              </div>

              <div className="prose prose-slate max-w-none text-right" dir="rtl">
                <p className={cn(
                  "mb-6",
                  isDarkMode ? "text-slate-400" : "text-slate-600"
                )}>
                  نحن في VeriBuy نولي أهمية قصوى لخصوصية بياناتك. توضح هذه السياسة كيفية تعاملنا مع المعلومات التي تقدمها.
                </p>

                <h3 className={cn(
                  "text-xl font-bold mb-4",
                  isDarkMode ? "text-slate-200" : "text-slate-900"
                )}>1. البيانات التي نجمعها</h3>
                <ul className={cn(
                  "list-disc list-inside mb-6 space-y-2",
                  isDarkMode ? "text-slate-400" : "text-slate-600"
                )}>
                  <li>الصور التي ترفعها لغرض الفحص (لا يتم تخزينها بشكل دائم).</li>
                  <li>الموقع الجغرافي التقريبي لتحديد الوكلاء المعتمدين القريبين منك.</li>
                  <li>رقم الهاتف واسم المستخدم لغرض إنشاء الحساب وتوثيق العمليات.</li>
                </ul>

                <h3 className={cn(
                  "text-xl font-bold mb-4",
                  isDarkMode ? "text-slate-200" : "text-slate-900"
                )}>2. كيف نستخدم بياناتك</h3>
                <p className={cn(
                  "mb-6",
                  isDarkMode ? "text-slate-400" : "text-slate-600"
                )}>
                  تُستخدم البيانات حصرياً لتحسين دقة الفحص وتزويدك بمعلومات دقيقة حول المتاجر القريبة. نحن لا نبيع بياناتك لأي طرف ثالث.
                </p>

                <h3 className={cn(
                  "text-xl font-bold mb-4",
                  isDarkMode ? "text-slate-200" : "text-slate-900"
                )}>3. أمن البيانات</h3>
                <p className={cn(
                  "mb-6",
                  isDarkMode ? "text-slate-400" : "text-slate-600"
                )}>
                  نستخدم تقنيات تشفير متقدمة (Firebase Security) لضمان حماية معلومات حسابك وسجلات الفحص الخاصة بك.
                </p>

                <p className="text-xs text-slate-400 mt-8">
                  آخر تحديث: مارس 2024
                </p>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Trial Welcome Alert */}
      <AnimatePresence>
        {showTrialWelcome && (
          <motion.div
            initial={{ opacity: 0, y: -100 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -100 }}
            className="fixed top-20 left-4 right-4 z-[100] flex justify-center pointer-events-none"
          >
            <div className="bg-emerald-600 text-white px-6 py-4 rounded-2xl shadow-2xl flex items-center gap-4 pointer-events-auto border border-emerald-500">
              <div className="w-10 h-10 bg-white/20 rounded-full flex items-center justify-center">
                <Sparkles className="w-6 h-6" />
              </div>
              <div className="text-right" dir="rtl">
                <h4 className="font-black text-lg">أهلاً بك في VeriBuy!</h4>
                <p className="text-sm opacity-90">لديك شهر كامل (30 يوم) لتجربة كافة ميزات البرنامج مجاناً.</p>
              </div>
              <button 
                onClick={() => setShowTrialWelcome(false)}
                className="p-2 hover:bg-white/10 rounded-lg transition-colors"
              >
                <CheckCircle2 className="w-5 h-5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Trial Expiry Banner */}
      {user && !isTrialExpired && trialDaysLeft !== null && trialDaysLeft <= 3 && (
        <div className="bg-amber-500 text-white py-2 px-4 text-center text-xs font-bold flex items-center justify-center gap-2 sticky top-16 z-[40]">
          <AlertCircle className="w-4 h-4" />
          <span>تنبيه: متبقي {trialDaysLeft} أيام على انتهاء الفترة التجريبية للحساب.</span>
        </div>
      )}

      {/* Trial Expired Overlay */}
      <AnimatePresence>
        {isTrialExpired && !allowMembershipAccess && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="fixed inset-0 z-[200] bg-slate-900/95 backdrop-blur-md flex items-center justify-center p-6 text-center"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className={cn(
                "rounded-[3rem] p-10 max-w-md shadow-2xl border transition-colors",
                isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-200"
              )}
            >
              <div className={cn(
                "w-24 h-24 rounded-full flex items-center justify-center mx-auto mb-8 transition-colors",
                isDarkMode ? "bg-rose-500/10" : "bg-rose-100"
              )}>
                <Lock className="w-12 h-12 text-rose-600" />
              </div>
              <h2 className={cn(
                "text-3xl font-black mb-4 tracking-tight",
                isDarkMode ? "text-white" : "text-slate-900"
              )}>انتهت الفترة التجريبية</h2>
              <p className={cn(
                "mb-10 leading-relaxed transition-colors",
                isDarkMode ? "text-slate-400" : "text-slate-500"
              )}>
                لقد استمتعت بـ 7 أيام من ميزات VeriBuy. لمواصلة استخدام البرنامج والتحقق من المنتجات، يرجى ترقية حسابك أو التواصل مع الدعم الفني.
              </p>
              <div className="space-y-4">
                <button 
                  onClick={() => window.open("https://wa.me/9647747000907", "_blank")}
                  className="w-full py-4 bg-emerald-600 text-white rounded-2xl font-black text-lg shadow-xl shadow-emerald-600/20 hover:bg-emerald-700 transition-all flex items-center justify-center gap-2"
                >
                  <MessageCircle className="w-6 h-6" />
                  شراء عضوية عبر الواتساب
                </button>
                <button 
                  onClick={() => {
                    setAllowMembershipAccess(true);
                    setActiveTab('membership');
                  }}
                  className={cn(
                    "w-full py-4 rounded-2xl font-black text-lg transition-all flex items-center justify-center gap-2",
                    isDarkMode ? "bg-slate-800 text-white hover:bg-slate-700" : "bg-slate-100 text-slate-900 hover:bg-slate-200"
                  )}
                >
                  <Wallet className="w-6 h-6 text-amber-500" />
                  عرض الخطط والمحفظة
                </button>
                <button 
                  onClick={handleLogout}
                  className={cn(
                    "w-full py-4 rounded-2xl font-bold transition-all flex items-center justify-center gap-2",
                    isDarkMode ? "bg-slate-800/50 text-slate-400 hover:bg-slate-800" : "bg-slate-50 text-slate-500 hover:bg-slate-100"
                  )}
                >
                  <LogOut className="w-5 h-5" />
                  تسجيل الخروج
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <header className={cn(
        "sticky top-0 z-50 backdrop-blur-xl border-b transition-colors duration-300",
        isDarkMode ? "bg-slate-900/80 border-slate-800" : "bg-white/80 border-slate-200"
      )}>
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className={cn(
              "w-10 h-10 rounded-xl flex items-center justify-center shadow-lg transition-colors",
              isDarkMode ? "bg-blue-500 shadow-blue-500/20" : "bg-gradient-to-br from-[#0047AB] to-[#22c55e] shadow-blue-200"
            )}>
              <ShieldCheck className="text-white w-6 h-6" />
            </div>
            <h1 className={cn(
              "text-xl font-bold tracking-tight transition-colors",
              isDarkMode ? "text-white" : "text-slate-800"
            )}>VeriBuy</h1>
          </div>
          
          <div className="flex items-center gap-2 md:gap-4">
            {/* Notifications Toggle */}
            <button 
              onClick={() => setActiveTab('notifications')}
              className={cn(
                "p-2 rounded-xl transition-all relative",
                activeTab === 'notifications' ? "bg-blue-600 text-white" : isDarkMode ? "bg-slate-800 text-slate-400 hover:bg-slate-700" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              )}
            >
              <Sparkles className="w-4 h-4 md:w-5 h-5" />
              {notifications.length > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white text-[8px] flex items-center justify-center rounded-full border-2 border-white dark:border-slate-900">
                  {notifications.length}
                </span>
              )}
            </button>

            {/* Dark Mode Toggle */}
            <button 
              onClick={() => setIsDarkMode(!isDarkMode)}
              className={cn(
                "p-2 rounded-xl transition-all",
                isDarkMode ? "bg-slate-800 text-yellow-400 hover:bg-slate-700" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              )}
            >
              {isDarkMode ? <Sun className="w-4 h-4 md:w-5 h-5" /> : <Moon className="w-4 h-4 md:w-5 h-5" />}
            </button>

            {user && (
              <div className="flex items-center gap-2 md:gap-3">
                <button 
                  onClick={() => setActiveTab('agent')}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-[10px] font-black transition-all flex items-center gap-1.5 border shadow-sm",
                    activeTab === 'agent' 
                      ? "bg-blue-600 text-white border-blue-500 shadow-blue-200" 
                      : "bg-white text-blue-600 border-blue-100 hover:bg-blue-50"
                  )}
                >
                  <Store className="w-3 h-3" />
                  عضوية وكيل
                </button>
                <button 
                  onClick={() => setActiveTab('membership')}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-[10px] font-black transition-all flex items-center gap-1.5 border shadow-sm",
                    activeTab === 'membership' 
                      ? "bg-emerald-600 text-white border-emerald-500 shadow-emerald-200" 
                      : "bg-white text-emerald-600 border-emerald-100 hover:bg-emerald-50"
                  )}
                >
                  <Sparkles className="w-3 h-3" />
                 عضوية
                </button>
                <div className="flex flex-col items-end">
                  <div className="flex items-center gap-1 md:gap-2">
                    {trialDaysLeft !== null && (
                      <span className={cn(
                        "px-1.5 md:px-2 py-0.5 text-[7px] md:text-[8px] font-black rounded-full border uppercase whitespace-nowrap",
                        subscriptionExpiry && subscriptionExpiry > new Date() 
                          ? "bg-emerald-50 text-emerald-600 border-emerald-100"
                          : "bg-blue-50 text-blue-600 border-blue-100"
                      )}>
                        {subscriptionExpiry && subscriptionExpiry > new Date() ? 'عضوية' : 'تجريبي'}: {trialDaysLeft}ي
                      </span>
                    )}
                    <span className={cn(
                      "text-[10px] md:text-xs font-bold truncate max-w-[60px] md:max-w-none",
                      isDarkMode ? "text-slate-300" : "text-slate-900"
                    )}>{user.username}</span>
                  </div>
                  <div className="flex items-center gap-1 md:gap-2">
                    <span className="text-[8px] md:text-[10px] text-slate-500 hidden sm:block">{user.phone}</span>
                    <div className="flex items-center gap-1 px-1 md:px-1.5 py-0.5 bg-amber-50 text-amber-700 rounded-md border border-amber-100">
                      <Wallet className="w-2.5 h-2.5 md:w-3 h-3" />
                      <span className="text-[8px] md:text-[9px] font-bold">{walletBalance.toLocaleString()} د.ع</span>
                    </div>
                  </div>
                </div>
                <button 
                  onClick={handleLogout}
                  className="p-1.5 md:p-2 hover:bg-red-50 text-slate-400 hover:text-red-500 rounded-lg transition-colors"
                  title="تسجيل الخروج"
                >
                  <LogOut className="w-4 h-4 md:w-5 h-5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-8 md:py-12 pb-24 md:pb-12">
        {/* Hero Section */}
        <div className="text-center mb-16 space-y-12">
          <motion.div 
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="flex flex-col items-center space-y-8"
          >
            <div className="flex items-center gap-4">
              <div className="relative">
                <div className={cn(
                  "w-20 h-20 md:w-24 h-24 rounded-full flex items-center justify-center border-4 transition-colors",
                  isDarkMode ? "bg-slate-900 border-blue-500" : "bg-white border-[#0047AB]"
                )}>
                  <ShieldCheck className="w-12 h-12 md:w-16 h-16 text-[#22c55e]" />
                </div>
                <div className="absolute -bottom-1 -right-1 w-8 h-8 bg-[#0047AB] rounded-full flex items-center justify-center border-2 border-white">
                  <div className="w-3 h-3 bg-white rounded-full" />
                </div>
              </div>
              <h2 className="text-6xl md:text-8xl font-black tracking-tighter">
                <span className="text-[#0047AB]">Veri</span>
                <span className="text-[#22c55e]">Buy</span>
              </h2>
            </div>

            <div className={cn("w-full max-w-2xl h-px transition-colors", isDarkMode ? "bg-slate-800" : "bg-slate-200")} />

            <div className="space-y-8">
              <div className="space-y-2">
                <h3 className="text-3xl md:text-5xl font-black text-[#22c55e] italic tracking-tight">Verify Before You Buy</h3>
                <p className={cn(
                  "text-2xl md:text-4xl font-black transition-colors",
                  isDarkMode ? "text-slate-300" : "text-[#22c55e]/80"
                )}>تحقق قبل أن تشتري</p>
              </div>
              
              <div className={cn("w-full max-w-md h-px mx-auto transition-colors", isDarkMode ? "bg-slate-800" : "bg-slate-200")} />
              
              <div className="space-y-2">
                <h4 className="text-2xl md:text-4xl font-black text-[#0047AB] italic tracking-tight">Smart Shopping Starts Here</h4>
                <p className={cn(
                  "text-2xl md:text-4xl font-black transition-colors",
                  isDarkMode ? "text-slate-300" : "text-[#0047AB]/80"
                )}>التسوق الذكي يبدأ من هنا</p>
              </div>
            </div>

            <div className={cn("w-full max-w-2xl h-px transition-colors", isDarkMode ? "bg-slate-800" : "bg-slate-200")} />

            <div className="flex flex-col sm:flex-row items-center gap-6">
              <motion.button
                whileHover={{ scale: 1.05, y: -5 }}
                whileTap={{ scale: 0.95 }}
                onClick={() => setActiveTab('verify')}
                className={cn(
                  "px-10 py-6 rounded-[2.5rem] text-white shadow-2xl transition-all flex flex-col items-center min-w-[280px]",
                  activeTab === 'verify' 
                    ? "bg-gradient-to-r from-[#0047AB] to-[#22c55e] shadow-blue-500/40 scale-110" 
                    : isDarkMode ? "bg-slate-800 hover:bg-slate-700 shadow-none" : "bg-slate-900 hover:bg-slate-800 shadow-slate-200"
                )}
              >
                <span className="font-black text-2xl flex items-center gap-3">
                  <div className="w-2 h-2 bg-white rounded-full" />
                  Trust Every Purchase.
                </span>
                <span className="text-xl font-black mt-2 opacity-90">ثق في كل عملية شراء</span>
              </motion.button>

              <motion.button
                whileHover={{ scale: 1.05, y: -5 }}
                whileTap={{ scale: 0.95 }}
                onClick={() => setActiveTab('products')}
                className={cn(
                  "px-10 py-6 rounded-[2.5rem] text-white shadow-2xl transition-all flex flex-col items-center min-w-[280px]",
                  activeTab === 'products' 
                    ? "bg-gradient-to-r from-[#0047AB] to-[#22c55e] shadow-blue-500/40 scale-110" 
                    : isDarkMode ? "bg-slate-800 hover:bg-slate-700 shadow-none" : "bg-slate-900 hover:bg-slate-800 shadow-slate-200"
                )}
              >
                <span className="font-black text-2xl flex items-center gap-3">
                  <div className="w-2 h-2 bg-white rounded-full" />
                  Marketplace.
                </span>
                <span className="text-xl font-black mt-2 opacity-90">سوق الوكلاء</span>
              </motion.button>

              <motion.button
                whileHover={{ scale: 1.05, y: -5 }}
                whileTap={{ scale: 0.95 }}
                onClick={() => setActiveTab('assistant')}
                className={cn(
                  "px-10 py-6 rounded-[2.5rem] text-white shadow-2xl transition-all flex flex-col items-center min-w-[280px]",
                  activeTab === 'assistant' 
                    ? "bg-gradient-to-r from-[#0047AB] to-[#22c55e] shadow-blue-500/40 scale-110" 
                    : isDarkMode ? "bg-slate-800 hover:bg-slate-700 shadow-none" : "bg-slate-900 hover:bg-slate-800 shadow-slate-200"
                )}
              >
                <span className="font-black text-2xl flex items-center gap-3">
                  <div className="w-2 h-2 bg-white rounded-full" />
                  AI Assistant.
                </span>
                <span className="text-xl font-black mt-2 opacity-90">المساعد الذكي</span>
              </motion.button>
            </div>
          </motion.div>

          <div className="flex justify-center pt-8">
            {/* Tab switcher removed as requested */}
          </div>

          {activeTab === 'verify' ? (
            <p className="text-slate-500 max-w-2xl mx-auto text-lg font-medium">
              استخدم قوة الذكاء الاصطناعي للتحقق من أصالة أي منتج في ثوانٍ. التقط صورة، أضف التفاصيل، واحصل على تحليل دقيق وفوري.
            </p>
          ) : activeTab === 'products' ? (
            <p className="text-slate-500 max-w-2xl mx-auto text-lg font-medium">
              استكشف المنتجات الأصلية والمتاجر الموثوقة في منطقتك. ابحث عن الماركات العالمية وتأكد من أماكن بيعها الرسمية.
            </p>
          ) : (
            <p className="text-slate-500 max-w-2xl mx-auto text-lg font-medium">
              ابحث عن أفضل المحلات، قارن بين المنتجات، أو احصل على نصائح تسوق مخصصة بناءً على موقعك الحالي.
            </p>
          )}
          
          {totalScans !== null && (
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              className="inline-flex items-center gap-3 px-4 py-2 bg-blue-50 text-blue-700 rounded-full border border-blue-100 font-bold text-sm shadow-sm"
            >
              <div className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500"></span>
              </div>
              <PackageSearch className="w-4 h-4" />
              <span>تم فحص {totalScans.toLocaleString()} منتج حتى الآن</span>
            </motion.div>
          )}
        </div>

        {/* Tab Navigation Desktop */}
        <div className="hidden md:flex items-center justify-center mb-12">
          <div className="bg-slate-100/50 p-1.5 rounded-2xl flex items-center gap-1 border border-slate-200/50">
            {activeTab === 'verify' && (
              <button 
                onClick={() => setActiveTab('verify')}
                className={cn(
                  "px-6 py-2.5 rounded-xl text-sm font-bold transition-all flex items-center gap-2",
                  activeTab === 'verify' ? "bg-white text-blue-600 shadow-sm" : "text-slate-500 hover:text-slate-700"
                )}
              >
                <ShieldCheck className="w-4 h-4" />
                فحص المنتج
              </button>
            )}

            {(activeTab === 'products' || activeTab === 'favorites' || activeTab === 'stats' || activeTab === 'cart') && (
              <>
                <button 
                  onClick={() => setActiveTab('products')}
                  className={cn(
                    "px-6 py-2.5 rounded-xl text-sm font-bold transition-all flex items-center gap-2",
                    activeTab === 'products' ? "bg-white text-blue-600 shadow-sm" : "text-slate-500 hover:text-slate-700"
                  )}
                >
                  <Search className="w-4 h-4" />
                  بحث عن أصلي
                </button>
                <button 
                  onClick={() => setActiveTab('favorites')}
                  className={cn(
                    "px-6 py-2.5 rounded-xl text-sm font-bold transition-all flex items-center gap-2",
                    activeTab === 'favorites' ? "bg-white text-blue-600 shadow-sm" : "text-slate-500 hover:text-slate-700"
                  )}
                >
                  <Heart className="w-4 h-4" />
                  المفضلة
                </button>
                <button 
                  onClick={() => setActiveTab('stats')}
                  className={cn(
                    "px-6 py-2.5 rounded-xl text-sm font-bold transition-all flex items-center gap-2",
                    activeTab === 'stats' ? "bg-white text-blue-600 shadow-sm" : "text-slate-500 hover:text-slate-700"
                  )}
                >
                  <BarChart3 className="w-4 h-4" />
                  إحصائيات
                </button>
                <button 
                  onClick={() => setActiveTab('cart')}
                  className={cn(
                    "px-6 py-2.5 rounded-xl text-sm font-bold transition-all flex items-center gap-2 relative",
                    activeTab === 'cart' ? "bg-white text-blue-600 shadow-sm" : "text-slate-500 hover:text-slate-700"
                  )}
                >
                  <ShoppingCart className="w-4 h-4" />
                  العربة
                  {cart.length > 0 && (
                    <span className="absolute -top-1 -right-1 w-5 h-5 bg-rose-500 text-white text-[10px] font-black rounded-full flex items-center justify-center border-2 border-white">
                      {cart.reduce((acc, item) => acc + item.quantity, 0)}
                    </span>
                  )}
                </button>
              </>
            )}

            {activeTab === 'assistant' && (
              <button 
                onClick={() => setActiveTab('assistant')}
                className={cn(
                  "px-6 py-2.5 rounded-xl text-sm font-bold transition-all flex items-center gap-2",
                  activeTab === 'assistant' ? "bg-white text-blue-600 shadow-sm" : "text-slate-500 hover:text-slate-700"
                )}
              >
                <Sparkles className="w-4 h-4" />
                المساعد الذكي
              </button>
            )}

            {activeTab === 'membership' && (
              <button 
                onClick={() => setActiveTab('membership')}
                className={cn(
                  "px-6 py-2.5 rounded-xl text-sm font-bold transition-all flex items-center gap-2",
                  activeTab === 'membership' ? "bg-white text-emerald-600 shadow-sm" : "text-slate-500 hover:text-slate-700"
                )}
              >
                <Sparkles className="w-4 h-4" />
                العضوية
              </button>
            )}
          </div>
        </div>

        <AnimatePresence mode="wait">
          {activeTab === 'verify' && (
            <motion.div
              key="verify"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-12"
            >
              <div className="grid grid-cols-1 gap-12">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              {/* Left Column: Inputs */}
              <div className="lg:col-span-5 space-y-6">
            <div className={cn(
              "rounded-3xl p-6 shadow-sm border space-y-6 transition-colors duration-300",
              isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-200"
            )}>
              {/* Image Upload */}
              <div>
                <h2 className={cn(
                  "text-lg font-semibold mb-4 flex items-center gap-2",
                  isDarkMode ? "text-white" : "text-slate-900"
                )}>
                  <Camera className="w-5 h-5 text-emerald-600" />
                  صورة المنتج (اختياري)
                </h2>
                
                {!image ? (
                  <div 
                    onClick={() => fileInputRef.current?.click()}
                    className={cn(
                      "aspect-video rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-2 cursor-pointer transition-all group",
                      isDarkMode ? "border-slate-700 bg-slate-800/50 hover:border-emerald-500 hover:bg-emerald-500/5" : "border-slate-300 bg-slate-50 hover:border-emerald-400 hover:bg-emerald-50"
                    )}
                  >
                    <Upload className="w-6 h-6 text-slate-400 group-hover:text-emerald-600" />
                    <p className={cn("text-sm font-medium", isDarkMode ? "text-slate-400" : "text-slate-700")}>اضغط لرفع صورة</p>
                  </div>
                ) : (
                  <div className={cn(
                    "relative aspect-video rounded-2xl overflow-hidden shadow-inner border",
                    isDarkMode ? "bg-slate-800 border-slate-700" : "bg-slate-100 border-slate-200"
                  )}>
                    <img 
                      src={image} 
                      alt="Product preview" 
                      className="w-full h-full object-contain"
                      referrerPolicy="no-referrer"
                    />
                    <button 
                      onClick={() => setImage(null)}
                      className={cn(
                        "absolute top-2 right-2 p-1.5 backdrop-blur rounded-full shadow-sm transition-colors",
                        isDarkMode ? "bg-slate-900/80 hover:bg-slate-900 text-slate-400" : "bg-white/80 hover:bg-white text-slate-600"
                      )}
                    >
                      <RefreshCcw className="w-4 h-4" />
                    </button>
                  </div>
                )}
                <input 
                  type="file" 
                  ref={fileInputRef} 
                  onChange={handleImageUpload} 
                  className="hidden" 
                  accept="image/*"
                />
              </div>

              {/* Text Inquiry */}
              <div>
                <h2 className={cn(
                  "text-lg font-semibold mb-4 flex items-center gap-2",
                  isDarkMode ? "text-white" : "text-slate-900"
                )}>
                  <MessageSquareText className="w-5 h-5 text-emerald-600" />
                  شرح أو استفسار نصي
                </h2>
                <textarea
                  value={textQuery}
                  onChange={(e) => setTextQuery(e.target.value)}
                  placeholder="مثلاً: هل هذا الحذاء من نايكي أصلي؟ اشتريته من متجر كذا بسعر كذا..."
                  className={cn(
                    "w-full min-h-[120px] p-4 rounded-2xl border focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all text-sm resize-none",
                    isDarkMode ? "bg-slate-800 border-slate-700 text-white placeholder:text-slate-500" : "bg-slate-50 border-slate-200 text-slate-900"
                  )}
                />
              </div>

              {/* Location Input */}
              <div>
                <h2 className={cn(
                  "text-lg font-semibold mb-4 flex items-center gap-2",
                  isDarkMode ? "text-white" : "text-slate-900"
                )}>
                  <MapPin className="w-5 h-5 text-emerald-600" />
                  موقعك الجغرافي
                </h2>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="البلد، المدينة أو رابط خرائط جوجل"
                  className={cn(
                    "w-full p-4 rounded-2xl border focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all text-sm",
                    isDarkMode ? "bg-slate-800 border-slate-700 text-white placeholder:text-slate-500" : "bg-slate-50 border-slate-200 text-slate-900"
                  )}
                />
              </div>
              
              {!isAnalyzing && !result && (
                <button
                  onClick={analyzeProduct}
                  className={cn(
                    "w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-bold transition-all flex items-center justify-center gap-2 active:scale-[0.98]",
                    isDarkMode ? "shadow-lg shadow-emerald-900/20" : "shadow-lg shadow-emerald-200"
                  )}
                >
                  <PackageSearch className="w-5 h-5" />
                  بدء الفحص الذكي
                </button>
              )}

              <div className="flex items-center justify-between px-4 py-2 bg-slate-100 dark:bg-slate-800/50 rounded-xl text-[10px] font-black uppercase tracking-widest text-slate-500">
                <span>الحد اليومي للفحص:</span>
                <span className={cn(
                  "font-mono",
                  dailyScanCount >= (user.subscriptionExpiry && (typeof user.subscriptionExpiry.toDate === 'function' ? user.subscriptionExpiry.toDate() : new Date(user.subscriptionExpiry)) > new Date() ? 15 : 5) ? "text-rose-500" : "text-emerald-500"
                )}>
                  {dailyScanCount} / {user.subscriptionExpiry && (typeof user.subscriptionExpiry.toDate === 'function' ? user.subscriptionExpiry.toDate() : new Date(user.subscriptionExpiry)) > new Date() ? 15 : 5}
                </span>
              </div>

              {(result || error) && !isAnalyzing && (
                <button
                  onClick={reset}
                  className={cn(
                    "w-full py-3 border rounded-2xl font-medium transition-all flex items-center justify-center gap-2",
                    isDarkMode ? "border-slate-700 text-slate-400 hover:bg-slate-800" : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  )}
                >
                  <RefreshCcw className="w-4 h-4" />
                  بدء فحص جديد
                </button>
              )}
            </div>
          </div>

          {/* Right Column: Results */}
          <div className="lg:col-span-7">
            <AnimatePresence mode="wait">
              {!result && !error && !isAnalyzing && (
                <motion.div 
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className={cn(
                    "h-full flex flex-col items-center justify-center text-center p-12 rounded-3xl border border-dashed transition-colors",
                    isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-200"
                  )}
                >
                  <div className={cn(
                    "w-20 h-20 rounded-full flex items-center justify-center mb-6 transition-colors",
                    isDarkMode ? "bg-slate-800" : "bg-slate-50"
                  )}>
                    <PackageSearch className="w-10 h-10 text-slate-300" />
                  </div>
                  <h3 className={cn(
                    "text-xl font-bold mb-2",
                    isDarkMode ? "text-slate-300" : "text-slate-800"
                  )}>بانتظار البيانات</h3>
                  <p className={cn(
                    "max-w-xs transition-colors",
                    isDarkMode ? "text-slate-400" : "text-slate-500"
                  )}>
                    أدخل صورة المنتج أو وصفاً نصياً، وسيقوم الذكاء الاصطناعي بالتحليل والبحث عن الوكلاء المعتمدين.
                  </p>
                  <div className="pt-6">
                    <button 
                      onClick={() => {
                        setActiveTab('products');
                        setProductTab('marketplace');
                      }}
                      className={cn(
                        "px-8 py-3 rounded-2xl font-black transition-all flex items-center gap-2",
                        isDarkMode ? "bg-blue-500/10 text-blue-400 hover:bg-blue-500/20" : "bg-blue-50 text-blue-600 hover:bg-blue-100"
                      )}
                    >
                      <Store className="w-5 h-5" />
                      تصفح سوق الوكلاء
                    </button>
                  </div>
                </motion.div>
              )}

              {isAnalyzing && (
                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="space-y-6"
                >
                  <div className={cn(
                    "rounded-3xl p-8 border flex flex-col items-center justify-center text-center py-20 transition-colors",
                    isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-200"
                  )}>
                    <Loader2 className="w-12 h-12 text-emerald-600 animate-spin mb-4" />
                    <h3 className={cn(
                      "text-xl font-bold mb-2",
                      isDarkMode ? "text-slate-300" : "text-slate-800"
                    )}>جاري التحليل والبحث...</h3>
                    <p className={cn(
                      "transition-colors",
                      isDarkMode ? "text-slate-400" : "text-slate-500"
                    )}>نقوم الآن بفحص المنتج والبحث عن أقرب الوكلاء المعتمدين في منطقتك.</p>
                  </div>
                </motion.div>
              )}

              {error && (
                <motion.div 
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="bg-red-50 border border-red-100 rounded-3xl p-8 text-center"
                >
                  <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
                  <h3 className="text-lg font-bold text-red-800 mb-2">عذراً، حدث خطأ</h3>
                  <p className="text-red-600 mb-6">{error}</p>
                  <button 
                    onClick={analyzeProduct}
                    className="px-6 py-2 bg-red-600 text-white rounded-xl font-medium hover:bg-red-700 transition-colors"
                  >
                    إعادة المحاولة
                  </button>
                </motion.div>
              )}

              {result && (
                <motion.div 
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  className="space-y-8 pb-20"
                >
                  {/* Counterfeit Alert Banner */}
                  {result.status === AuthenticityStatus.COUNTERFEIT && (
                    <motion.div
                      initial={{ scale: 0.9, opacity: 0 }}
                      animate={{ 
                        scale: [1, 1.01, 1],
                        opacity: 1,
                      }}
                      transition={{ 
                        scale: { repeat: Infinity, duration: 3, ease: "easeInOut" }
                      }}
                      className="bg-rose-600 text-white rounded-3xl p-6 shadow-xl shadow-rose-100 flex items-center gap-5 border-b-4 border-rose-700/50"
                    >
                      <div className="w-16 h-16 bg-white/20 backdrop-blur-md rounded-2xl flex items-center justify-center shrink-0 shadow-inner">
                        <ShieldAlert className="w-9 h-9 text-white animate-pulse" />
                      </div>
                      <div>
                        <h3 className="text-2xl font-black tracking-tight">تحذير: منتج مقلد!</h3>
                        <p className="text-rose-100 text-sm font-medium leading-relaxed">لقد اكتشف نظامنا علامات قوية تشير إلى أن هذا المنتج غير أصلي. يرجى الحذر.</p>
                      </div>
                    </motion.div>
                  )}

                  {/* Hero Status Card */}
                  <div className={cn(
                    "rounded-[2.5rem] p-10 border shadow-sm relative overflow-hidden transition-all duration-700",
                    result.status === AuthenticityStatus.ORIGINAL 
                      ? "bg-white border-emerald-100 shadow-emerald-100/50" 
                      : result.status === AuthenticityStatus.COUNTERFEIT
                        ? "bg-white border-rose-100 shadow-rose-100/50 ring-1 ring-rose-500/20"
                        : "bg-white border-amber-100 shadow-amber-100/50"
                  )}>
                    {/* Status Badge */}
                    <div className="absolute top-8 left-8">
                      <div className={cn(
                        "px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-[0.2em] flex items-center gap-2 shadow-sm",
                        result.status === AuthenticityStatus.ORIGINAL ? "bg-emerald-100 text-emerald-700" : result.status === AuthenticityStatus.COUNTERFEIT ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700"
                      )}>
                        <div className={cn("w-1.5 h-1.5 rounded-full animate-pulse", result.status === AuthenticityStatus.ORIGINAL ? "bg-emerald-500" : result.status === AuthenticityStatus.COUNTERFEIT ? "bg-rose-500" : "bg-amber-500")} />
                        {result.status === AuthenticityStatus.ORIGINAL ? "أصلي 100%" : result.status === AuthenticityStatus.COUNTERFEIT ? "مقلد" : "غير مؤكد"}
                      </div>
                    </div>

                    <div className="relative z-10 space-y-8">
                      <div className="flex flex-col md:flex-row md:items-end justify-between gap-8">
                        <div className="space-y-3">
                          <div className="flex items-center gap-3">
                            <p className="text-slate-400 font-bold text-xs uppercase tracking-widest">{result.brand}</p>
                            <button 
                              onClick={() => toggleFavorite(result)}
                              className={cn(
                                "p-2 rounded-xl transition-all",
                                favorites.some(f => f.productName === result.productName)
                                  ? "bg-rose-50 text-rose-500"
                                  : "bg-slate-50 text-slate-400 hover:text-rose-500"
                              )}
                            >
                              <Heart className={cn("w-5 h-5", favorites.some(f => f.productName === result.productName) && "fill-current")} />
                            </button>
                          </div>
                          <h3 className={cn(
                            "text-4xl md:text-5xl font-black leading-[1.1] tracking-tight",
                            isDarkMode ? "text-white" : "text-slate-900"
                          )}>
                            {result.productName}
                          </h3>
                        </div>

                        <div className={cn(
                          "flex flex-col items-center justify-center rounded-3xl p-6 min-w-[140px] border shadow-inner group transition-colors",
                          isDarkMode ? "bg-slate-800 border-slate-700 hover:bg-slate-700" : "bg-slate-50 border-slate-100 hover:bg-white hover:border-emerald-200"
                        )}>
                          <span className="text-[10px] font-black text-slate-400 mb-2 uppercase tracking-tighter">دقة التحليل</span>
                          <div className="relative">
                            <span className={cn(
                              "text-4xl font-black tabular-nums",
                              result.confidence > 80 ? "text-emerald-600" : "text-amber-600"
                            )}>
                              {result.confidence}%
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Verdict Reasoning - Integrated */}
                      <div className={cn(
                        "pt-8 border-t",
                        isDarkMode ? "border-slate-800" : "border-slate-100"
                      )}>
                        <div className="flex items-start gap-4">
                          <div className={cn(
                            "w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border",
                            isDarkMode ? "bg-slate-800 border-slate-700" : "bg-slate-50 border-slate-100"
                          )}>
                            <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                          </div>
                          <div className="space-y-1">
                            <h4 className={cn(
                              "font-bold text-sm",
                              isDarkMode ? "text-slate-300" : "text-slate-800"
                            )}>خلاصة الفحص</h4>
                            <p className={cn(
                              "text-sm leading-relaxed italic",
                              isDarkMode ? "text-slate-400" : "text-slate-500"
                            )}>
                              "{result.verdictReasoning}"
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                    
                    {/* Background Decorative Element */}
                    <div className="absolute -right-12 -bottom-12 opacity-[0.02] pointer-events-none rotate-12">
                      {result.status === AuthenticityStatus.ORIGINAL ? (
                        <ShieldCheck className="w-64 h-64" />
                      ) : (
                        <ShieldAlert className="w-64 h-64" />
                      )}
                    </div>
                  </div>

                  {/* Bento Grid for Details */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Suggestions Section */}
                    <div className={cn(
                      "rounded-[2rem] p-8 border shadow-sm transition-colors",
                      isDarkMode ? "bg-amber-900/10 border-amber-500/20 shadow-amber-900/10" : "bg-amber-50 border-amber-200/50 shadow-amber-100/20"
                    )}>
                      <h4 className={cn(
                        "font-bold mb-5 flex items-center gap-3",
                        isDarkMode ? "text-amber-200" : "text-amber-900"
                      )}>
                        <div className={cn(
                          "w-8 h-8 rounded-lg flex items-center justify-center transition-colors",
                          isDarkMode ? "bg-amber-500/20" : "bg-amber-100"
                        )}>
                          <Info className="w-4 h-4 text-amber-600" />
                        </div>
                        مقترحات ونصائح
                      </h4>
                      <ul className="space-y-4">
                        {result.suggestions.map((suggestion, idx) => (
                          <li key={idx} className={cn(
                            "text-sm flex items-start gap-3 leading-relaxed",
                            isDarkMode ? "text-amber-200/70" : "text-amber-800/80"
                          )}>
                            <div className="w-1.5 h-1.5 rounded-full bg-amber-400 mt-1.5 shrink-0" />
                            {suggestion}
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Authorized Dealers Section */}
                    <div className={cn(
                      "rounded-[2rem] p-8 border shadow-sm transition-colors",
                      isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-200"
                    )}>
                      <h4 className={cn(
                        "font-bold mb-5 flex items-center gap-3",
                        isDarkMode ? "text-slate-300" : "text-slate-800"
                      )}>
                        <div className={cn(
                          "w-8 h-8 rounded-lg flex items-center justify-center transition-colors",
                          isDarkMode ? "bg-blue-500/10" : "bg-blue-50"
                        )}>
                          <Store className="w-4 h-4 text-blue-600" />
                        </div>
                        الوكلاء المعتمدون
                      </h4>
                      {result.authorizedDealers.length > 0 ? (
                        <div className="space-y-3">
                          {result.authorizedDealers.map((dealer, idx) => (
                            <div key={idx} className={cn(
                              "p-4 rounded-2xl border flex items-center justify-between group transition-all",
                              isDarkMode ? "bg-slate-800/50 border-slate-700 hover:bg-slate-800 hover:border-blue-500/30" : "bg-slate-50/50 border-slate-50 hover:bg-white hover:border-blue-100"
                            )}>
                              <div className="min-w-0">
                                <h5 className={cn(
                                  "font-bold text-sm truncate",
                                  isDarkMode ? "text-slate-200" : "text-slate-800"
                                )}>{dealer.name}</h5>
                                <p className="text-[10px] text-slate-400 flex items-center gap-1 mt-1 truncate">
                                  <MapPin className="w-3 h-3" />
                                  {dealer.address}
                                </p>
                              </div>
                              {dealer.link && (
                                <a 
                                  href={dealer.link} 
                                  target="_blank" 
                                  rel="noopener noreferrer"
                                  className={cn(
                                    "p-2 rounded-xl shadow-sm border transition-all hover:scale-110",
                                    isDarkMode ? "bg-slate-700 border-slate-600 text-blue-400" : "bg-white border-slate-100 text-blue-600"
                                  )}
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-center py-10">
                          <div className={cn(
                            "w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-3",
                            isDarkMode ? "bg-slate-800" : "bg-slate-50"
                          )}>
                            <MapPin className="w-5 h-5 text-slate-200" />
                          </div>
                          <p className="text-xs text-slate-400">لم يتم العثور على وكلاء قريبين</p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Detailed Analysis - Full Width */}
                  <div className={cn(
                    "rounded-[2rem] p-10 border shadow-sm transition-colors",
                    isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-200"
                  )}>
                    <div className="flex items-center justify-between mb-8">
                      <h4 className={cn(
                        "font-bold flex items-center gap-3",
                        isDarkMode ? "text-slate-300" : "text-slate-800"
                      )}>
                        <div className={cn(
                          "w-8 h-8 rounded-lg flex items-center justify-center transition-colors",
                          isDarkMode ? "bg-slate-800" : "bg-slate-50"
                        )}>
                          <MessageSquareText className="w-4 h-4 text-slate-400" />
                        </div>
                        التحليل التفصيلي للمنتج
                      </h4>
                      <div className={cn(
                        "h-px flex-1 mx-6 hidden md:block",
                        isDarkMode ? "bg-slate-800" : "bg-slate-100"
                      )} />
                    </div>
                    <div className={cn(
                      "markdown-body prose max-w-none prose-sm leading-loose",
                      isDarkMode ? "prose-invert text-slate-400" : "prose-slate text-slate-600"
                    )}>
                      <ReactMarkdown>{result.detailedAnalysis}</ReactMarkdown>
                    </div>
                  </div>

                  {/* Feedback Section */}
                  <div className="bg-slate-900 rounded-[2.5rem] p-10 text-white shadow-2xl shadow-slate-200">
                    <div className="flex flex-col md:flex-row gap-10">
                      <div className="md:w-1/3 space-y-4">
                        <div className="w-12 h-12 bg-white/10 rounded-2xl flex items-center justify-center">
                          <Star className="w-6 h-6 text-amber-400 fill-amber-400" />
                        </div>
                        <h4 className="text-2xl font-black">تقييم الدقة</h4>
                        <p className="text-slate-400 text-sm leading-relaxed">رأيك يساعدنا في تطوير خوارزميات الذكاء الاصطناعي لتقديم نتائج أكثر دقة.</p>
                      </div>
                      
                      <div className="flex-1">
                        {!feedbackSubmitted ? (
                          <div className="space-y-6">
                            <div className="flex items-center gap-3">
                              {[1, 2, 3, 4, 5].map((star) => (
                                <button
                                  key={star}
                                  onClick={() => setRating(star)}
                                  className="focus:outline-none transition-all hover:scale-125 active:scale-90"
                                >
                                  <Star 
                                    className={cn(
                                      "w-10 h-10 transition-colors",
                                      star <= rating ? "fill-amber-400 text-amber-400" : "text-slate-700 hover:text-slate-500"
                                    )} 
                                  />
                                </button>
                              ))}
                            </div>

                            <textarea
                              value={feedbackText}
                              onChange={(e) => setFeedbackText(e.target.value)}
                              placeholder="هل لديك أي ملاحظات إضافية؟"
                              className="w-full min-h-[120px] p-5 rounded-3xl border border-slate-800 bg-slate-800/50 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 transition-all text-sm resize-none placeholder:text-slate-600"
                            />

                            <button
                              onClick={handleFeedbackSubmit}
                              disabled={rating === 0 || isSubmittingFeedback}
                              className={cn(
                                "w-full py-4 rounded-2xl font-black text-sm transition-all flex items-center justify-center gap-3",
                                rating === 0 
                                  ? "bg-slate-800 text-slate-500 cursor-not-allowed" 
                                  : "bg-emerald-500 text-white hover:bg-emerald-400 shadow-xl shadow-emerald-500/20 active:scale-[0.98]"
                              )}
                            >
                              {isSubmittingFeedback ? (
                                <Loader2 className="w-5 h-5 animate-spin" />
                              ) : (
                                <>
                                  <Send className="w-4 h-4" />
                                  إرسال التقييم النهائي
                                </>
                              )}
                            </button>
                          </div>
                        ) : (
                          <motion.div 
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            className="h-full flex flex-col items-center justify-center text-center py-10"
                          >
                            <div className="w-20 h-20 bg-emerald-500/20 rounded-full flex items-center justify-center mb-6 border border-emerald-500/30">
                              <CheckCircle2 className="w-10 h-10 text-emerald-400" />
                            </div>
                            <h5 className="text-2xl font-black mb-2">شكراً جزيلاً!</h5>
                            <p className="text-slate-400">تم استلام تقييمك بنجاح. مساهمتك تجعل "اكشفني" أفضل للجميع.</p>
                          </motion.div>
                        )}
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </motion.div>
  )}

      {activeTab === 'membership' && (
        <motion.div
          key="membership"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          className="max-w-4xl mx-auto space-y-12 pb-20"
        >
          <div className="text-center space-y-4">
            <h2 className={cn(
              "text-4xl font-black",
              isDarkMode ? "text-white" : "text-slate-900"
            )}>العضوية <span className="text-emerald-600">الحساب</span></h2>
            <p className="text-slate-500">اختر الخطة المناسبة لك واستمتع بميزات فحص غير محدودة.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* Plan 1 */}
            <div className={cn(
              "rounded-[2.5rem] p-8 shadow-xl border flex flex-col items-center text-center space-y-6 relative overflow-hidden transition-colors duration-300",
              isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-100"
            )}>
              <div className={cn(
                "absolute top-0 right-0 w-24 h-24 rounded-bl-[5rem] -mr-8 -mt-8",
                isDarkMode ? "bg-blue-500/10" : "bg-blue-50"
              )} />
              <div className={cn(
                "w-16 h-16 rounded-2xl flex items-center justify-center relative z-10 transition-colors",
                isDarkMode ? "bg-slate-800" : "bg-blue-50"
              )}>
                <ShieldCheck className="w-8 h-8 text-blue-600" />
              </div>
              <div>
                <h3 className={cn(
                  "text-2xl font-black",
                  isDarkMode ? "text-white" : "text-slate-900"
                )}>عضوية شهرية</h3>
                <p className="text-slate-500 text-sm">صلاحية لمدة 30 يوم</p>
              </div>
              <div className="text-4xl font-black text-blue-600">5,000 <span className="text-sm">د.ع</span></div>
              <ul className="text-right w-full space-y-3">
                <li className={cn(
                  "flex items-center gap-2 text-sm",
                  isDarkMode ? "text-slate-400" : "text-slate-600"
                )}>
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  فحص غير محدود للمنتجات
                </li>
                <li className={cn(
                  "flex items-center gap-2 text-sm",
                  isDarkMode ? "text-slate-400" : "text-slate-600"
                )}>
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  دعم فني مخصص
                </li>
              </ul>
                <button 
                  onClick={() => handlePurchasePlan(1, 5000)}
                  disabled={isUpgrading}
                  className="w-full py-4 bg-primary text-white rounded-2xl font-black shadow-lg shadow-primary/20 hover:bg-primary-dark transition-all disabled:opacity-50"
                >
                  تفعيل الآن
                </button>
            </div>

            {/* Plan 2 */}
            <div className={cn(
              "rounded-[2.5rem] p-8 shadow-xl border-2 flex flex-col items-center text-center space-y-6 relative overflow-hidden transition-colors duration-300",
              isDarkMode ? "bg-slate-900 border-emerald-500/50" : "bg-white border-emerald-500"
            )}>
              <div className="absolute top-4 left-4 bg-emerald-500 text-white px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest">
                خصم 33%
              </div>
              <div className={cn(
                "w-16 h-16 rounded-2xl flex items-center justify-center transition-colors",
                isDarkMode ? "bg-slate-800" : "bg-emerald-50"
              )}>
                <Sparkles className="w-8 h-8 text-emerald-600" />
              </div>
              <div>
                <h3 className={cn(
                  "text-2xl font-black",
                  isDarkMode ? "text-white" : "text-slate-900"
                )}>عضوية 3 أشهر</h3>
                <p className="text-slate-500 text-sm">صلاحية لمدة 90 يوم</p>
              </div>
              <div className="flex flex-col items-center">
                <span className="text-slate-400 line-through text-sm">15,000 د.ع</span>
                <div className="text-4xl font-black text-emerald-600">10,000 <span className="text-sm">د.ع</span></div>
              </div>
              <ul className="text-right w-full space-y-3">
                <li className={cn(
                  "flex items-center gap-2 text-sm",
                  isDarkMode ? "text-slate-400" : "text-slate-600"
                )}>
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  فحص غير محدود للمنتجات
                </li>
                <li className={cn(
                  "flex items-center gap-2 text-sm",
                  isDarkMode ? "text-slate-400" : "text-slate-600"
                )}>
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  توفير 5,000 دينار
                </li>
              </ul>
              <button 
                onClick={() => handlePurchasePlan(3, 10000)}
                disabled={isUpgrading}
                className="w-full py-4 bg-accent text-white rounded-2xl font-black shadow-lg shadow-accent/20 hover:bg-accent/90 transition-all disabled:opacity-50"
              >
                تفعيل الآن
              </button>
            </div>
          </div>

          {/* Wallet & Voucher Section */}
          <div className="bg-slate-900 rounded-[3rem] p-8 md:p-12 text-white shadow-2xl">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
              <div className="space-y-6">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-white/10 rounded-2xl flex items-center justify-center">
                    <Wallet className="w-6 h-6 text-amber-400" />
                  </div>
                  <div>
                    <h3 className="text-2xl font-black">محفظة VeriBuy</h3>
                    <p className="text-slate-400 text-sm">اشحن رصيدك باستخدام قسائم الدفع.</p>
                  </div>
                </div>

                <div className="bg-white/5 rounded-3xl p-6 border border-white/10">
                  <span className="text-slate-400 text-xs font-bold uppercase tracking-widest">الرصيد الحالي</span>
                  <div className="text-4xl font-black text-amber-400 mt-1">{walletBalance.toLocaleString()} <span className="text-lg">د.ع</span></div>
                </div>

                <div className="space-y-4">
                  <p className="text-sm text-slate-400">لشراء قسائم شحن (5,000 د.ع)، يرجى التواصل معنا عبر الواتساب:</p>
                  <a 
                    href="https://wa.me/9647747000907" 
                    target="_blank" 
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-3 px-6 py-3 bg-emerald-600 hover:bg-emerald-700 rounded-2xl font-bold transition-all shadow-lg shadow-emerald-900/20"
                  >
                    <MessageCircle className="w-5 h-5" />
                    تواصل عبر الواتساب (07747000907)
                  </a>
                </div>
              </div>

              <div className="bg-white/5 rounded-[2.5rem] p-8 border border-white/10 space-y-6">
                <div className="flex items-center gap-3 mb-2">
                  <Ticket className="w-5 h-5 text-blue-400" />
                  <h4 className="font-bold">إدخال رمز القسيمة</h4>
                </div>
                
                <div className="space-y-4">
                  <input 
                    type="text"
                    value={voucherCode}
                    onChange={(e) => setVoucherCode(e.target.value)}
                    placeholder="أدخل رمز القسيمة هنا..."
                    className="w-full px-6 py-4 bg-white/10 border border-white/20 rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none transition-all font-mono text-center tracking-widest"
                  />
                  
                  {upgradeMessage && (
                    <div className={cn(
                      "p-4 rounded-xl text-xs font-bold text-center",
                      upgradeMessage.type === 'success' ? "bg-emerald-500/20 text-emerald-400" : "bg-rose-500/20 text-rose-400"
                    )}>
                      {upgradeMessage.text}
                    </div>
                  )}

                  <button 
                    onClick={handleRedeemVoucher}
                    disabled={isRedeeming || !voucherCode.trim()}
                    className="w-full py-4 bg-primary hover:bg-primary-dark text-white rounded-2xl font-black shadow-lg shadow-primary/20 transition-all disabled:opacity-50"
                  >
                    {isRedeeming ? <Loader2 className="w-5 h-5 animate-spin mx-auto" /> : 'شحن الرصيد'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Owner Panel */}
          {(user.username === 'mohaamedfiras' || user.email === 'mohammedjbou77@gmail.com') && (
            <div className="bg-gradient-to-br from-slate-800 to-slate-900 rounded-[3rem] p-8 md:p-12 text-white shadow-2xl border border-white/5">
              <div className="flex items-center gap-4 mb-8">
                <div className="w-12 h-12 bg-blue-500/20 rounded-2xl flex items-center justify-center">
                  <Settings className="w-6 h-6 text-blue-400" />
                </div>
                <div>
                  <h3 className="text-2xl font-black">لوحة التحكم (المالك)</h3>
                  <p className="text-slate-400 text-sm">إنشاء قسائم شحن جديدة للبيع.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-end">
                <div className="space-y-4">
                  <label className="text-xs font-bold text-slate-400 uppercase tracking-widest">مبلغ القسيمة (د.ع)</label>
                  <div className="flex gap-2">
                    {[5000, 10000, 15000, 25000].map(amt => (
                      <button
                        key={amt}
                        onClick={() => setNewVoucherAmount(amt)}
                        className={cn(
                          "flex-1 py-3 rounded-xl text-xs font-black transition-all border",
                          newVoucherAmount === amt 
                            ? "bg-blue-600 border-blue-500 text-white" 
                            : "bg-white/5 border-white/10 text-slate-400 hover:bg-white/10"
                        )}
                      >
                        {amt.toLocaleString()}
                      </button>
                    ))}
                  </div>
                  <input 
                    type="number"
                    value={newVoucherAmount}
                    onChange={(e) => setNewVoucherAmount(Number(e.target.value))}
                    className="w-full px-6 py-4 bg-white/5 border border-white/10 rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none transition-all text-center font-bold"
                    placeholder="أو أدخل مبلغاً مخصصاً..."
                  />
                </div>

                <div className="space-y-4">
                  <button 
                    onClick={handleGenerateVoucher}
                    disabled={isGeneratingVoucher}
                    className="w-full py-4 bg-accent hover:bg-accent/90 text-white rounded-2xl font-black shadow-lg shadow-accent/20 transition-all disabled:opacity-50 flex items-center justify-center gap-3"
                  >
                    {isGeneratingVoucher ? <Loader2 className="w-5 h-5 animate-spin" /> : <Plus className="w-5 h-5" />}
                    إنشاء كود قسيمة
                  </button>
                </div>
              </div>

              {lastGeneratedCode && (
                <motion.div 
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="mt-8 p-6 bg-white/5 rounded-3xl border border-emerald-500/30 flex flex-col md:flex-row items-center justify-between gap-6"
                >
                  <div className="text-center md:text-right">
                    <span className="text-emerald-400 text-[10px] font-black uppercase tracking-widest">تم إنشاء الكود بنجاح</span>
                    <div className="text-3xl font-mono font-black tracking-[0.2em] mt-1">{lastGeneratedCode}</div>
                    <div className="text-slate-400 text-xs mt-1">القيمة: {newVoucherAmount.toLocaleString()} د.ع</div>
                  </div>
                  <button 
                    onClick={() => {
                      navigator.clipboard.writeText(lastGeneratedCode);
                      alert('تم نسخ الكود بنجاح!');
                    }}
                    className={cn(
                      "px-8 py-4 rounded-2xl font-black transition-all flex items-center gap-2",
                      isDarkMode ? "bg-slate-800 text-white hover:bg-slate-700" : "bg-white text-slate-900 hover:bg-slate-100"
                    )}
                  >
                    <Copy className="w-5 h-5" />
                    نسخ الكود
                  </button>
                </motion.div>
              )}
            </div>
          )}
        </motion.div>
      )}

      {activeTab === 'products' && (
        <motion.div
          key="products"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          className="max-w-6xl mx-auto space-y-8 pb-20"
          dir="rtl"
        >
          <div className={cn(
            "flex p-2 rounded-2xl shadow-sm border max-w-md mx-auto transition-colors duration-300",
            isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-100"
          )}>
            <button 
              onClick={() => setProductTab('marketplace')}
              className={cn(
                "flex-1 py-3 rounded-xl font-black transition-all flex items-center justify-center gap-2",
                productTab === 'marketplace' ? "bg-primary text-white shadow-lg shadow-primary/20" : "text-slate-400 hover:text-slate-600"
              )}
            >
              <Store className="w-5 h-5" />
              سوق الوكلاء
            </button>
            <button 
              onClick={() => setProductTab('search')}
              className={cn(
                "flex-1 py-3 rounded-xl font-black transition-all flex items-center justify-center gap-2",
                productTab === 'search' ? "bg-primary text-white shadow-lg shadow-primary/20" : "text-slate-400 hover:text-slate-600"
              )}
            >
              <Search className="w-5 h-5" />
              بحث ذكي
            </button>
          </div>

          {productTab === 'marketplace' ? (
            <>
              {selectedAgent ? (
                <div className="space-y-8">
                  <button 
                    onClick={() => setSelectedAgent(null)}
                    className="flex items-center gap-2 text-slate-500 hover:text-blue-600 font-bold transition-colors"
                  >
                    <RefreshCcw className="w-4 h-4 rotate-180" />
                    العودة للسوق
                  </button>

                  <div className={cn(
                    "rounded-[3rem] overflow-hidden shadow-xl border transition-colors duration-300",
                    isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-100"
                  )}>
                    <div className={cn(
                      "h-48 md:h-64 relative transition-colors",
                      isDarkMode ? "bg-slate-800" : "bg-slate-100"
                    )}>
                      {selectedAgent.coverImage ? (
                        <img src={selectedAgent.coverImage} className="w-full h-full object-cover" alt="Cover" />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-blue-500 to-emerald-500 opacity-20" />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
                      <div className="absolute bottom-8 right-8 flex items-end gap-6">
                        <div className={cn(
                          "w-24 h-24 rounded-3xl p-1 shadow-xl transition-colors",
                          isDarkMode ? "bg-slate-700" : "bg-white"
                        )}>
                          <div className={cn(
                            "w-full h-full rounded-2xl flex items-center justify-center transition-colors",
                            isDarkMode ? "bg-slate-800" : "bg-slate-50"
                          )}>
                            <Store className="w-10 h-10 text-blue-600" />
                          </div>
                        </div>
                        <div className="text-white pb-2">
                          <h2 className="text-3xl font-black">{selectedAgent.brandName}</h2>
                          <p className="text-white/80 font-bold">{selectedAgent.fullName}</p>
                        </div>
                      </div>
                    </div>

                    <div className="p-8 md:p-12 grid grid-cols-1 lg:grid-cols-3 gap-12 text-right" dir="rtl">
                      <div className="lg:col-span-2 space-y-8">
                        <div className="flex items-center justify-between">
                          <h3 className={cn(
                            "text-2xl font-black",
                            isDarkMode ? "text-white" : "text-slate-900"
                          )}>المنتجات والخدمات</h3>
                          <span className={cn(
                            "px-4 py-1 rounded-full text-xs font-black transition-colors",
                            isDarkMode ? "bg-blue-500/10 text-blue-400" : "bg-blue-50 text-blue-600"
                          )}>
                            {allAgentProducts.filter(p => p.agentId === selectedAgent.userId).length} منتج
                          </span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                          {allAgentProducts.filter(p => p.agentId === selectedAgent.userId).map((product) => (
                            <div key={product.id} className={cn(
                              "rounded-3xl p-6 border hover:shadow-md transition-all group",
                              isDarkMode ? "bg-slate-800 border-slate-700" : "bg-slate-50 border-slate-100"
                            )}>
                              {product.image && (
                                <div className="aspect-video rounded-2xl overflow-hidden mb-4">
                                  <img src={product.image} className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500" alt={product.name} />
                                </div>
                              )}
                              <div className="flex justify-between items-start mb-2">
                                <div className="flex items-center gap-3">
                                  <button 
                                    onClick={() => {
                                      if (cart.some(item => item.id === product.id)) {
                                        removeFromCart(product.id);
                                      } else {
                                        addToCart(product, selectedAgent);
                                      }
                                    }}
                                    className={cn(
                                      "w-6 h-6 rounded-lg border flex items-center justify-center transition-all",
                                      cart.some(item => item.id === product.id) 
                                        ? "bg-blue-600 border-blue-600 text-white" 
                                        : isDarkMode ? "border-slate-700 bg-slate-900 text-transparent" : "border-slate-200 bg-white text-transparent"
                                    )}
                                  >
                                    <Check className="w-4 h-4" />
                                  </button>
                                  <h4 className={cn(
                                    "font-black text-lg",
                                    isDarkMode ? "text-white" : "text-slate-900"
                                  )}>{product.name}</h4>
                                </div>
                                {product.price && (
                                  <span className="text-blue-600 font-black text-sm">{product.price} د.ع</span>
                                )}
                              </div>
                              <p className={cn(
                                "text-sm leading-relaxed mb-6 transition-colors",
                                isDarkMode ? "text-slate-400" : "text-slate-500"
                              )}>{product.description}</p>
                              
                              <div className="flex flex-col gap-2">
                                <button 
                                  onClick={() => addToCart(product, selectedAgent)}
                                  className={cn(
                                    "w-full py-3 rounded-xl font-black text-xs transition-all flex items-center justify-center gap-2",
                                    cart.some(item => item.id === product.id)
                                      ? "bg-blue-100 text-blue-600"
                                      : "bg-blue-600 hover:bg-blue-700 text-white"
                                  )}
                                >
                                  <ShoppingCart className="w-4 h-4" />
                                  {cart.some(item => item.id === product.id) ? 'في العربة' : 'إضافة للعربة'}
                                </button>
                                <button 
                                  onClick={() => {
                                    setChatTarget({ agentId: selectedAgent.userId, agentName: selectedAgent.brandName });
                                    setActiveTab('chat_room');
                                  }}
                                  className={cn(
                                    "w-full py-3 rounded-xl font-black text-xs transition-all flex items-center justify-center gap-2",
                                    isDarkMode ? "bg-slate-700 text-slate-300 hover:bg-slate-600" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                  )}
                                >
                                  <MessageCircle className="w-4 h-4" />
                                  دردشة مع الوكيل
                                </button>
                                {user && selectedAgent && user.id === selectedAgent.userId && (
                                  <button 
                                    onClick={() => deleteAgentProduct(product.id)}
                                    className={cn(
                                      "w-full py-3 rounded-xl font-black text-xs transition-all flex items-center justify-center gap-2",
                                      isDarkMode ? "bg-rose-500/10 text-rose-400 hover:bg-rose-500 hover:text-white" : "bg-rose-50 text-rose-600 hover:bg-rose-600 hover:text-white"
                                    )}
                                  >
                                    <Trash2 className="w-4 h-4" />
                                    حذف المنتج
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-6">
                        <div className={cn(
                          "rounded-3xl p-8 border space-y-6 transition-colors",
                          isDarkMode ? "bg-slate-800 border-slate-700" : "bg-slate-50 border-slate-100"
                        )}>
                          <h4 className={cn(
                            "font-black flex items-center gap-2",
                            isDarkMode ? "text-white" : "text-slate-900"
                          )}>
                            <Phone className="w-5 h-5 text-blue-600" />
                            معلومات التواصل
                          </h4>
                          
                          <div className="space-y-4">
                            <div className="flex flex-col gap-1">
                              <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">رقم الهاتف</span>
                              <p className={cn(
                                "font-bold",
                                isDarkMode ? "text-slate-300" : "text-slate-700"
                              )}>{selectedAgent.phone}</p>
                            </div>
                            <div className="flex flex-col gap-1">
                              <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">العنوان</span>
                              <p className={cn(
                                "font-bold",
                                isDarkMode ? "text-slate-300" : "text-slate-700"
                              )}>{selectedAgent.address}</p>
                            </div>
                            {selectedAgent.location && (
                              <button 
                                onClick={() => window.open(`https://www.google.com/maps/search/?api=1&query=${selectedAgent.location.lat},${selectedAgent.location.lng}`, '_blank')}
                                className="flex items-center gap-2 text-emerald-600 font-bold hover:underline"
                              >
                                <MapPin className="w-4 h-4" />
                                فتح الموقع في خرائط جوجل
                              </button>
                            )}
                            {selectedAgent.socialLink && (
                              <a 
                                href={selectedAgent.socialLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-2 text-blue-600 font-bold hover:underline"
                              >
                                <ExternalLink className="w-4 h-4" />
                                رابط المتجر / التواصل
                              </a>
                            )}
                          </div>

                          <button 
                            onClick={() => window.open(`https://wa.me/${selectedAgent.phone.replace(/\D/g, '')}`, '_blank')}
                            className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black shadow-lg shadow-emerald-900/20 transition-all flex items-center justify-center gap-3"
                          >
                            <MessageCircle className="w-5 h-5" />
                            تواصل عبر واتساب
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-12">
                  <div className="text-center space-y-4">
                    <h2 className={cn(
                      "text-4xl font-black",
                      isDarkMode ? "text-white" : "text-slate-900"
                    )}>سوق <span className="text-blue-600">الوكلاء</span></h2>
                    <p className={cn(
                      "transition-colors",
                      isDarkMode ? "text-slate-400" : "text-slate-500"
                    )}>تصفح منتجات وخدمات الوكلاء المعتمدين في منصة VeriBuy.</p>
                  </div>

                  <div className={cn(
                    "rounded-[2.5rem] p-4 shadow-xl border flex items-center gap-4 transition-colors",
                    isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-100"
                  )}>
                    <div className="relative flex-1">
                      <Search className="absolute right-6 top-1/2 -translate-y-1/2 w-6 h-6 text-slate-400" />
                      <input 
                        type="text"
                        value={marketplaceSearch}
                        onChange={(e) => setMarketplaceSearch(e.target.value)}
                        placeholder="ابحث عن وكيل، منتج، أو خدمة..."
                        className={cn(
                          "w-full pr-16 pl-6 py-5 border rounded-2xl focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all font-bold",
                          isDarkMode ? "bg-slate-800 border-slate-700 text-white" : "bg-slate-50 border-slate-200 text-slate-900"
                        )}
                      />
                    </div>
                  </div>

                  {isMarketplaceLoading ? (
                    <div className="flex flex-col items-center justify-center py-20 gap-4">
                      <Loader2 className="w-12 h-12 text-blue-600 animate-spin" />
                      <p className={cn(
                        "font-bold transition-colors",
                        isDarkMode ? "text-slate-400" : "text-slate-500"
                      )}>جاري تحميل السوق...</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                      {allAgents.filter(agent => {
                        const searchLower = marketplaceSearch.toLowerCase();
                        const searchWords = searchLower.split(/\s+/).filter(w => w.length > 0);
                        
                        if (searchWords.length === 0) return true;

                        return searchWords.every(word => {
                          const matchesBrand = agent.brandName.toLowerCase().includes(word);
                          const matchesName = agent.fullName.toLowerCase().includes(word);
                          const matchesProducts = allAgentProducts.some(p => 
                            p.agentId === agent.userId && 
                            (p.name.toLowerCase().includes(word) || p.description.toLowerCase().includes(word))
                          );
                          return matchesBrand || matchesName || matchesProducts;
                        });
                      }).map((agent) => (
                        <motion.div 
                          key={agent.id}
                          whileHover={{ y: -10 }}
                          onClick={() => setSelectedAgent(agent)}
                          className={cn(
                            "rounded-[2.5rem] overflow-hidden shadow-xl border transition-all cursor-pointer group flex flex-col sm:flex-row",
                            isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-100"
                          )}
                        >
                          <div className="w-full sm:w-48 h-48 sm:h-auto bg-slate-100 relative shrink-0">
                            {agent.coverImage ? (
                              <img src={agent.coverImage} className="w-full h-full object-cover" alt="Cover" />
                            ) : (
                              <div className="w-full h-full bg-gradient-to-br from-blue-500 to-emerald-500 opacity-20" />
                            )}
                            <div className="absolute top-4 right-4 w-12 h-12 bg-white rounded-xl p-1 shadow-lg">
                              <div className="w-full h-full bg-slate-50 rounded-lg flex items-center justify-center">
                                <Store className="w-5 h-5 text-blue-600" />
                              </div>
                            </div>
                          </div>
                          <div className="p-6 flex-1 flex flex-col justify-between space-y-4">
                            <div>
                              <h3 className={cn(
                                "text-2xl font-black group-hover:text-blue-600 transition-colors",
                                isDarkMode ? "text-white" : "text-slate-900"
                              )}>{agent.brandName}</h3>
                              <p className="text-slate-400 text-sm font-bold">{agent.fullName}</p>
                            </div>
                            <div className={cn(
                              "flex items-center gap-2 text-sm font-medium transition-colors",
                              isDarkMode ? "text-slate-400" : "text-slate-500"
                            )}>
                              <MapPin className="w-4 h-4 text-blue-500" />
                              {agent.address}
                            </div>
                            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                              <span className="text-xs font-black text-blue-600 bg-blue-50 dark:bg-blue-900/30 px-4 py-1.5 rounded-full uppercase">
                                {allAgentProducts.filter(p => p.agentId === agent.userId).length} منتج
                              </span>
                              <div className="flex items-center gap-1 text-emerald-600 font-black text-sm">
                                <ShieldCheck className="w-5 h-5" />
                                وكيل معتمد
                              </div>
                            </div>
                          </div>
                        </motion.div>
                      ))}
                    </div>
                  )}

                  {!isMarketplaceLoading && allAgents.length === 0 && (
                    <div className={cn(
                      "text-center py-20 rounded-[3rem] border border-dashed transition-colors",
                      isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-200"
                    )}>
                      <Store className="w-16 h-16 text-slate-200 mx-auto mb-4" />
                      <h3 className={cn(
                        "text-xl font-black",
                        isDarkMode ? "text-white" : "text-slate-900"
                      )}>السوق فارغ حالياً</h3>
                      <p className={cn(
                        "mt-2 transition-colors",
                        isDarkMode ? "text-slate-400" : "text-slate-500"
                      )}>كن أول وكيل يسجل في المنصة!</p>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className={cn(
              "rounded-[2.5rem] p-8 shadow-xl border transition-colors duration-300",
              isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-100"
            )}>
              <div className="flex gap-4">
                <div className="relative flex-1">
                  <Search className="absolute right-6 top-1/2 -translate-y-1/2 w-6 h-6 text-slate-400" />
                  <input 
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ابحث عن: عطر ديور، حذاء أديداس، ساعة رولكس..."
                    className={cn(
                      "w-full pr-16 pl-6 py-5 border rounded-2xl focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all font-bold",
                      isDarkMode ? "bg-slate-800 border-slate-700 text-white" : "bg-slate-50 border-slate-200 text-slate-900"
                    )}
                    onKeyDown={(e) => e.key === 'Enter' && handleSearchNearby()}
                  />
                </div>
                <button 
                  onClick={handleSearchNearby}
                  disabled={isSearching || !searchQuery.trim()}
                  className="px-8 bg-blue-600 text-white rounded-2xl font-black shadow-lg shadow-blue-900/20 hover:bg-blue-700 transition-all disabled:opacity-50"
                >
                  {isSearching ? <Loader2 className="w-6 h-6 animate-spin" /> : 'بحث'}
                </button>
              </div>

              {searchResults.length > 0 && (
                <div className="mt-12 space-y-6">
                  {searchResults.map((res, idx) => (
                    <div key={idx} className={cn(
                      "prose prose-slate max-w-none p-8 rounded-3xl border transition-colors",
                      isDarkMode ? "bg-slate-800 border-slate-700 prose-invert" : "bg-slate-50 border-slate-100"
                    )}>
                      <ReactMarkdown>{res.text}</ReactMarkdown>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </motion.div>
      )}

      {activeTab === 'favorites' && (
        <motion.div
          key="favorites"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          className="max-w-4xl mx-auto space-y-8"
        >
          <div className="flex items-center justify-between">
            <h2 className={cn(
              "text-3xl font-black flex items-center gap-3",
              isDarkMode ? "text-white" : "text-slate-900"
            )}>
              <Heart className="w-8 h-8 text-rose-500 fill-current" />
              منتجاتك المفضلة
            </h2>
            <span className={cn(
              "px-4 py-1 rounded-full text-xs font-bold transition-colors",
              isDarkMode ? "bg-slate-800 text-slate-400" : "bg-slate-100 text-slate-500"
            )}>
              {favorites.length} منتج
            </span>
          </div>

          {favorites.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {favorites.map((fav) => (
                <div key={fav.id} className={cn(
                  "p-6 rounded-[2rem] border shadow-sm hover:shadow-md transition-all group",
                  isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-100"
                )}>
                  <div className="flex justify-between items-start mb-4">
                    <div>
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{fav.brand}</p>
                      <h3 className={cn(
                        "text-xl font-black",
                        isDarkMode ? "text-white" : "text-slate-900"
                      )}>{fav.productName}</h3>
                    </div>
                    <button 
                      onClick={() => toggleFavorite(fav)}
                      className={cn(
                        "p-2 rounded-xl opacity-0 group-hover:opacity-100 transition-opacity",
                        isDarkMode ? "bg-rose-500/10 text-rose-400" : "bg-rose-50 text-rose-500"
                      )}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between mt-6">
                    <span className={cn(
                      "px-3 py-1 rounded-full text-[10px] font-black uppercase",
                      fav.status === 'ORIGINAL' 
                        ? (isDarkMode ? "bg-emerald-500/10 text-emerald-400" : "bg-emerald-100 text-emerald-700")
                        : (isDarkMode ? "bg-rose-500/10 text-rose-400" : "bg-rose-100 text-rose-700")
                    )}>
                      {fav.status === 'ORIGINAL' ? 'أصلي' : 'مقلد'}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {fav.timestamp?.toDate().toLocaleDateString('ar-EG')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className={cn(
              "text-center py-20 rounded-[3rem] border border-dashed transition-colors",
              isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-200"
            )}>
              <div className={cn(
                "w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-6 transition-colors",
                isDarkMode ? "bg-slate-800" : "bg-slate-50"
              )}>
                <Heart className="w-10 h-10 text-slate-200" />
              </div>
              <h3 className={cn(
                "text-xl font-black",
                isDarkMode ? "text-white" : "text-slate-900"
              )}>لا توجد مفضلات بعد</h3>
              <p className={cn(
                "mt-2 transition-colors",
                isDarkMode ? "text-slate-400" : "text-slate-500"
              )}>المنتجات التي تعجبك ستظهر هنا للرجوع إليها لاحقاً.</p>
            </div>
          )}
        </motion.div>
      )}

      {activeTab === 'stats' && (
        <motion.div
          key="stats"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          className="max-w-4xl mx-auto space-y-8"
        >
          <div className="text-center space-y-4">
            <h2 className={cn(
              "text-4xl font-black",
              isDarkMode ? "text-white" : "text-slate-900"
            )}>إحصائيات <span className="text-emerald-600">البحث</span></h2>
            <p className={cn(
              "transition-colors",
              isDarkMode ? "text-slate-400" : "text-slate-500"
            )}>أكثر المنتجات التي يتم البحث عن أصالتها في مجتمع VeriBuy.</p>
          </div>

          <div className={cn(
            "rounded-[3rem] p-10 shadow-xl border transition-colors duration-300",
            isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-100"
          )}>
            {isStatsLoading ? (
              <div className="flex flex-col items-center justify-center py-20 gap-4">
                <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
                <p className={cn(
                  "font-bold transition-colors",
                  isDarkMode ? "text-slate-400" : "text-slate-500"
                )}>جاري جمع البيانات الحقيقية...</p>
              </div>
            ) : topProducts.length > 0 ? (
              <div className="space-y-8">
                {topProducts.map((item, idx) => (
                  <div key={idx} className="relative">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-4">
                        <span className={cn(
                          "w-8 h-8 rounded-lg flex items-center justify-center text-xs font-black transition-colors",
                          isDarkMode ? "bg-slate-800 text-slate-400" : "bg-slate-100 text-slate-500"
                        )}>
                          {idx + 1}
                        </span>
                        <h4 className={cn(
                          "font-black",
                          isDarkMode ? "text-slate-200" : "text-slate-800"
                        )}>{item.productName}</h4>
                      </div>
                      <span className={cn(
                        "text-sm font-bold px-3 py-1 rounded-full transition-colors",
                        isDarkMode ? "bg-blue-500/10 text-blue-400" : "bg-blue-50 text-blue-600"
                      )}>
                        {item.searchCount} بحث
                      </span>
                    </div>
                    <div className={cn(
                      "w-full h-3 rounded-full overflow-hidden transition-colors",
                      isDarkMode ? "bg-slate-800" : "bg-slate-100"
                    )}>
                      <motion.div 
                        initial={{ width: 0 }}
                        animate={{ width: `${(item.searchCount / (topProducts[0].searchCount || 1)) * 100}%` }}
                        transition={{ duration: 1, ease: "easeOut" }}
                        className="h-full bg-gradient-to-r from-blue-500 to-emerald-500"
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-20">
                <BarChart3 className="w-16 h-16 text-slate-200 mx-auto mb-4" />
                <p className={cn(
                  "transition-colors",
                  isDarkMode ? "text-slate-400" : "text-slate-500"
                )}>لا توجد بيانات كافية حالياً.</p>
              </div>
            )}
          </div>
        </motion.div>
      )}

      {activeTab === 'cart' && (
        <motion.div
          key="cart"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          className="max-w-4xl mx-auto space-y-8 pb-20"
          dir="rtl"
        >
          <div className="flex items-center justify-between">
            <h2 className={cn(
              "text-3xl font-black flex items-center gap-3",
              isDarkMode ? "text-white" : "text-slate-900"
            )}>
              <ShoppingCart className="w-8 h-8 text-blue-600" />
              عربة التسوق
            </h2>
            {cart.length > 0 && (
              <button 
                onClick={clearCart}
                className="text-rose-500 font-bold text-sm hover:underline"
              >
                إفراغ العربة
              </button>
            )}
          </div>

          {cart.length > 0 ? (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              <div className="lg:col-span-2 space-y-4">
                <div className={cn(
                  "p-4 rounded-2xl border flex items-center gap-3 mb-6",
                  isDarkMode ? "bg-blue-500/10 border-blue-500/20 text-blue-400" : "bg-blue-50 border-blue-100 text-blue-700"
                )}>
                  <Store className="w-5 h-5" />
                  <span className="font-bold">أنت تتسوق الآن من: {cart[0].agentName}</span>
                </div>

                {cart.map((item) => (
                  <div key={item.id} className={cn(
                    "p-6 rounded-[2rem] border shadow-sm flex gap-6 items-center transition-colors",
                    isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-100"
                  )}>
                    {item.image ? (
                      <img src={item.image} className="w-20 h-20 rounded-2xl object-cover shrink-0" alt={item.name} />
                    ) : (
                      <div className="w-20 h-20 rounded-2xl bg-slate-100 flex items-center justify-center shrink-0">
                        <Package className="w-8 h-8 text-slate-300" />
                      </div>
                    )}
                    <div className="flex-1">
                      <h3 className={cn(
                        "text-lg font-black",
                        isDarkMode ? "text-white" : "text-slate-900"
                      )}>{item.name}</h3>
                      <p className="text-blue-600 font-black">{item.price} د.ع</p>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className={cn(
                        "flex items-center gap-3 p-1 rounded-xl border transition-colors",
                        isDarkMode ? "bg-slate-800 border-slate-700" : "bg-slate-50 border-slate-200"
                      )}>
                        <button 
                          onClick={() => updateCartQuantity(item.id, -1)}
                          className={cn(
                            "w-8 h-8 rounded-lg flex items-center justify-center transition-colors",
                            isDarkMode ? "hover:bg-slate-700" : "hover:bg-slate-200"
                          )}
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className={cn("font-black min-w-[20px] text-center", isDarkMode ? "text-white" : "text-slate-900")}>{item.quantity}</span>
                        <button 
                          onClick={() => updateCartQuantity(item.id, 1)}
                          className={cn(
                            "w-8 h-8 rounded-lg flex items-center justify-center transition-colors",
                            isDarkMode ? "hover:bg-slate-700" : "hover:bg-slate-200"
                          )}
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                      <button 
                        onClick={() => removeFromCart(item.id)}
                        className="p-2 text-rose-500 hover:bg-rose-50 rounded-xl transition-colors"
                      >
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-6">
                <div className={cn(
                  "p-8 rounded-[2.5rem] border shadow-xl sticky top-24 transition-colors",
                  isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-100"
                )}>
                  <h3 className={cn(
                    "text-xl font-black mb-6",
                    isDarkMode ? "text-white" : "text-slate-900"
                  )}>ملخص الطلب</h3>
                  <div className="space-y-4 mb-8">
                    <div className="flex justify-between text-slate-500 font-bold">
                      <span>عدد المواد</span>
                      <span>{cart.reduce((acc, item) => acc + item.quantity, 0)}</span>
                    </div>
                    <div className="flex justify-between text-slate-500 font-bold">
                      <span>المجموع الفرعي</span>
                      <span>{cart.reduce((acc, item) => acc + (parseInt(item.price.replace(/\D/g, '')) * item.quantity), 0).toLocaleString()} د.ع</span>
                    </div>
                    <div className={cn("h-px my-4", isDarkMode ? "bg-slate-800" : "bg-slate-100")} />
                    <div className="flex justify-between text-xl font-black">
                      <span className={isDarkMode ? "text-white" : "text-slate-900"}>الإجمالي</span>
                      <span className="text-blue-600">{cart.reduce((acc, item) => acc + (parseInt(item.price.replace(/\D/g, '')) * item.quantity), 0).toLocaleString()} د.ع</span>
                    </div>
                  </div>

                  <button 
                    onClick={handleCheckout}
                    disabled={isCartLoading}
                    className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black shadow-lg shadow-emerald-900/20 transition-all flex items-center justify-center gap-3 disabled:opacity-50"
                  >
                    {isCartLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <MessageCircle className="w-5 h-5" />}
                    إرسال الطلب وتنبيه الوكيل
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className={cn(
              "text-center py-32 rounded-[3rem] border border-dashed transition-colors",
              isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-200"
            )}>
              <div className={cn(
                "w-24 h-24 rounded-full flex items-center justify-center mx-auto mb-8 transition-colors",
                isDarkMode ? "bg-slate-800" : "bg-slate-50"
              )}>
                <ShoppingBag className="w-12 h-12 text-slate-200" />
              </div>
              <h3 className={cn(
                "text-2xl font-black",
                isDarkMode ? "text-white" : "text-slate-900"
              )}>عربة التسوق فارغة</h3>
              <p className={cn(
                "mt-2 transition-colors",
                isDarkMode ? "text-slate-400" : "text-slate-500"
              )}>ابدأ بإضافة المنتجات من سوق الوكلاء المعتمدين.</p>
              <button 
                onClick={() => setActiveTab('products')}
                className="mt-8 px-10 py-4 bg-blue-600 text-white rounded-2xl font-black shadow-lg shadow-blue-900/20 hover:bg-blue-700 transition-all"
              >
                تصفح السوق الآن
              </button>
            </div>
          )}
        </motion.div>
      )}

      {activeTab === 'chat_room' && chatTarget && (
        <motion.div
          key="chat_room"
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className="max-w-4xl mx-auto h-[calc(100vh-220px)] flex flex-col"
          dir="rtl"
        >
          <div className={cn(
            "flex-1 rounded-[3rem] border shadow-2xl flex flex-col overflow-hidden relative transition-colors duration-300",
            isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-100"
          )}>
            {/* Chat Header */}
            <div className={cn(
              "p-8 border-b flex items-center justify-between backdrop-blur-xl sticky top-0 z-10 transition-colors duration-300",
              isDarkMode ? "bg-slate-900/80 border-slate-800" : "bg-white/80 border-slate-50"
            )}>
              <div className="flex items-center gap-4">
                <button 
                  onClick={() => setActiveTab(isAgent ? 'agent' : 'products')}
                  className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors"
                >
                  <ChevronRight className="w-6 h-6" />
                </button>
                <div className={cn(
                  "w-14 h-14 rounded-2xl flex items-center justify-center shadow-lg transition-colors",
                  isDarkMode ? "bg-blue-500 shadow-blue-500/20" : "bg-blue-600 shadow-blue-200"
                )}>
                  <User className="w-7 h-7 text-white" />
                </div>
                <div>
                  <h3 className={cn(
                    "text-xl font-black",
                    isDarkMode ? "text-white" : "text-slate-900"
                  )}>{chatTarget.agentName}</h3>
                  <p className="text-[10px] text-slate-400 font-black uppercase tracking-widest">محادثة آمنة ومباشرة</p>
                </div>
              </div>
              <button 
                onClick={() => deleteChat([user.uid, chatTarget.agentId].sort().join('_'))}
                className={cn(
                  "p-3 rounded-xl transition-all flex items-center gap-2 font-bold text-xs",
                  isDarkMode ? "text-slate-400 hover:text-rose-400 hover:bg-rose-400/10" : "text-slate-400 hover:text-rose-500 hover:bg-rose-50"
                )}
              >
                <Trash2 className="w-4 h-4" />
                حذف المحادثة
              </button>
            </div>

            {/* Messages List */}
            <div className={cn(
              "flex-1 overflow-y-auto p-6 space-y-6 transition-colors duration-300",
              isDarkMode ? "bg-slate-950/50" : "bg-slate-50/50"
            )}>
              {chatMessages.map((msg, idx) => (
                <motion.div 
                  key={msg.id || idx}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={cn(
                    "flex flex-col max-w-[85%] space-y-1.5",
                    msg.senderId === user.uid ? "mr-auto items-end" : "ml-auto items-start"
                  )}
                >
                  <div className={cn(
                    "px-5 py-3 rounded-2xl text-sm font-medium shadow-sm transition-all",
                    msg.senderId === user.uid 
                      ? "bg-primary text-white rounded-tr-none" 
                      : (isDarkMode ? "bg-slate-800 text-slate-200 rounded-tl-none border border-slate-700" : "bg-white text-slate-800 border border-slate-100 rounded-tl-none")
                  )}>
                    {msg.text}
                  </div>
                  <span className="text-[10px] text-slate-500 font-medium px-2 opacity-70">
                    {msg.createdAt?.toDate().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </motion.div>
              ))}
              <div ref={messagesEndRef} />
            </div>

            {/* Input Area */}
            <form onSubmit={handleSendMessage} className={cn(
              "p-5 border-t transition-colors duration-300",
              isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-100"
            )}>
              <div className="flex gap-3">
                <input 
                  type="text"
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  placeholder="اكتب رسالتك هنا..."
                  className={cn(
                    "flex-1 px-5 py-3.5 rounded-xl border focus:ring-4 focus:ring-primary/10 focus:border-primary outline-none transition-all font-medium text-sm",
                    isDarkMode ? "bg-slate-800 border-slate-700 text-white placeholder-slate-500" : "bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400"
                  )}
                />
                <button 
                  type="submit"
                  disabled={!newMessage.trim() || isSendingMessage}
                  className={cn(
                    "p-3.5 rounded-xl bg-primary text-white shadow-lg shadow-primary/20 hover:bg-primary-dark transition-all disabled:opacity-50 disabled:shadow-none",
                  )}
                >
                  <Send className="w-5 h-5" />
                </button>
              </div>
            </form>
          </div>
        </motion.div>
      )}

      {activeTab === 'assistant' && (
        <motion.div
          key="assistant"
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className="max-w-4xl mx-auto h-[calc(100vh-220px)] flex flex-col"
        >
          <div className={cn(
            "flex-1 rounded-[3rem] border shadow-2xl flex flex-col overflow-hidden relative transition-colors duration-300",
            isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-100"
          )}>
            {/* Chat Header */}
            <div className={cn(
              "p-8 border-b flex items-center justify-between backdrop-blur-xl sticky top-0 z-10 transition-colors duration-300",
              isDarkMode ? "bg-slate-900/80 border-slate-800" : "bg-white/80 border-slate-50"
            )}>
              <div className="flex items-center gap-4">
                <div className={cn(
                  "w-14 h-14 rounded-2xl flex items-center justify-center shadow-lg transition-colors",
                  isDarkMode ? "bg-blue-500 shadow-blue-500/20" : "bg-blue-600 shadow-blue-200"
                )}>
                  <MessageSquareText className="w-7 h-7 text-white" />
                </div>
                <div>
                  <h3 className={cn(
                    "text-xl font-black",
                    isDarkMode ? "text-white" : "text-slate-900"
                  )}>المساعد الذكي</h3>
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
                    <p className="text-[10px] text-slate-400 font-black uppercase tracking-widest">VeriBuy AI Assistant Online</p>
                  </div>
                </div>
              </div>
              <button 
                onClick={() => setChatMessages([])}
                className={cn(
                  "p-3 rounded-xl transition-all flex items-center gap-2 font-bold text-xs",
                  isDarkMode ? "text-slate-400 hover:text-rose-400 hover:bg-rose-400/10" : "text-slate-400 hover:text-rose-500 hover:bg-rose-50"
                )}
              >
                <Trash2 className="w-4 h-4" />
                مسح الدردشة
              </button>
            </div>

            {/* Messages List */}
            <div className={cn(
              "flex-1 overflow-y-auto p-8 space-y-8 transition-colors duration-300",
              isDarkMode ? "bg-slate-950" : "bg-slate-50/30"
            )}>
              {chatMessages.length === 0 && (
                <div className="h-full flex flex-col items-center justify-center text-center space-y-8">
                  <div className="relative">
                    <div className={cn(
                      "w-28 h-28 rounded-full flex items-center justify-center shadow-xl border transition-colors",
                      isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-50"
                    )}>
                      <Sparkles className="w-14 h-14 text-blue-500 animate-pulse" />
                    </div>
                    <div className="absolute -bottom-2 -right-2 w-10 h-10 bg-emerald-500 rounded-2xl flex items-center justify-center text-white shadow-lg">
                      <Bot className="w-6 h-6" />
                    </div>
                  </div>
                  <div className="space-y-3">
                    <h4 className={cn(
                      "text-3xl font-black",
                      isDarkMode ? "text-white" : "text-slate-900"
                    )}>كيف يمكنني مساعدتك؟</h4>
                    <p className={cn(
                      "max-w-sm mx-auto font-medium leading-relaxed",
                      isDarkMode ? "text-slate-400" : "text-slate-500"
                    )}>
                      أنا مساعدك الشخصي في VeriBuy، اسألني عن أي منتج، ماركة، أو ابحث عن أفضل الوكلاء في منطقتك.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full max-w-lg">
                    {[
                      "أين أجد وكلاء عطور ديور في بغداد؟",
                      "كيف أتأكد من أصالة حذاء نايكي؟",
                      "قارن لي بين أسعار آيفون 15 برو",
                      "أفضل محلات الملابس في المنصور"
                    ].map((suggestion, i) => (
                      <button 
                        key={i}
                        onClick={() => setAssistantQuery(suggestion)}
                        className={cn(
                          "p-5 border rounded-2xl text-sm font-black transition-all text-right flex items-center justify-between group",
                          isDarkMode ? "bg-slate-900 border-slate-800 text-slate-300 hover:border-blue-500 hover:bg-blue-500/5" : "bg-white border-slate-100 text-slate-700 hover:border-blue-200 hover:bg-blue-50 hover:shadow-md"
                        )}
                      >
                        <span className="flex-1">{suggestion}</span>
                        <ChevronLeft className="w-4 h-4 text-slate-300 group-hover:text-blue-500 transition-colors" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {chatMessages.map((msg, idx) => (
                <motion.div
                  key={msg.id || idx}
                  initial={{ opacity: 0, y: 10, x: msg.sender === 'user' ? -10 : 10 }}
                  animate={{ opacity: 1, y: 0, x: 0 }}
                  className={cn(
                    "flex w-full",
                    msg.sender === 'user' ? "justify-start" : "justify-end"
                  )}
                >
                  <div className={cn(
                    "max-w-[85%] p-5 rounded-2xl text-sm leading-relaxed shadow-sm border transition-all",
                    msg.sender === 'user' 
                      ? isDarkMode ? "bg-slate-900 text-slate-100 rounded-tr-none border-slate-800" : "bg-white text-slate-800 rounded-tr-none border-slate-100" 
                      : "bg-gradient-to-br from-primary to-primary-dark text-white rounded-tl-none border-primary/20 shadow-lg shadow-primary/10"
                  )}>
                    <div className={cn(
                      "markdown-body prose prose-sm max-w-none",
                      isDarkMode ? "prose-invert" : ""
                    )}>
                      <ReactMarkdown>{msg.text}</ReactMarkdown>
                    </div>
                  </div>
                </motion.div>
              ))}
              
              {isAssistantLoading && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex w-full justify-end"
                >
                  <div className={cn(
                    "p-4 px-6 rounded-2xl rounded-tl-none flex items-center gap-4 border shadow-sm",
                    isDarkMode ? "bg-slate-900 text-primary border-slate-800" : "bg-white text-primary border-slate-100"
                  )}>
                    <div className="flex gap-1.5">
                      <span className="w-1.5 h-1.5 bg-primary rounded-full animate-bounce [animation-delay:-0.3s]"></span>
                      <span className="w-1.5 h-1.5 bg-primary rounded-full animate-bounce [animation-delay:-0.15s]"></span>
                      <span className="w-1.5 h-1.5 bg-primary rounded-full animate-bounce"></span>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wider opacity-80">جاري تحليل طلبك...</span>
                  </div>
                </motion.div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Chat Input */}
            <div className={cn(
              "p-8 border-t transition-colors duration-300",
              isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-50"
            )}>
              <div className="relative max-w-3xl mx-auto">
                <textarea 
                  value={assistantQuery}
                  onChange={(e) => setAssistantQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleAssistantSubmit();
                    }
                  }}
                  placeholder="اكتب سؤالك هنا..."
                  className={cn(
                    "w-full px-8 py-6 border rounded-[2.5rem] focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all pr-24 resize-none min-h-[75px] max-h-[150px] font-bold text-right shadow-inner",
                    isDarkMode ? "bg-slate-800 border-slate-700 text-white placeholder:text-slate-500" : "bg-slate-50 border-slate-200 text-slate-800"
                  )}
                  rows={1}
                />
                <button 
                  onClick={handleAssistantSubmit}
                  disabled={isAssistantLoading || !assistantQuery.trim()}
                  className="absolute left-4 top-1/2 -translate-y-1/2 w-14 h-14 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl flex items-center justify-center transition-all disabled:opacity-50 disabled:bg-slate-300 shadow-xl shadow-blue-900/30 active:scale-95 group"
                >
                  {isAssistantLoading ? <Loader2 className="w-7 h-7 animate-spin" /> : <Send className="w-7 h-7 group-hover:translate-x-1 group-hover:-translate-y-1 transition-transform" />}
                </button>
              </div>
              <div className="flex items-center justify-center gap-6 mt-5">
                <p className="text-[10px] text-slate-400 font-black uppercase tracking-widest opacity-60">
                  استخدم الذكاء الاصطناعي للحصول على أفضل تجربة تسوق
                </p>
                <div className="flex items-center gap-2 px-3 py-1 bg-slate-100 dark:bg-slate-800/50 rounded-lg text-[9px] font-black uppercase tracking-widest text-slate-500">
                  <span>الرسائل المتبقية اليوم:</span>
                  <span className={cn(
                    "font-mono",
                    dailyAssistantCount >= (user.subscriptionExpiry && (typeof user.subscriptionExpiry.toDate === 'function' ? user.subscriptionExpiry.toDate() : new Date(user.subscriptionExpiry)) > new Date() ? 20 : 5) ? "text-rose-500" : "text-emerald-500"
                  )}>
                    {(user.subscriptionExpiry && (typeof user.subscriptionExpiry.toDate === 'function' ? user.subscriptionExpiry.toDate() : new Date(user.subscriptionExpiry)) > new Date() ? 20 : 5) - dailyAssistantCount}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      )}

      {activeTab === 'notifications' && (
        <motion.div
          key="notifications"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -20 }}
          className="max-w-4xl mx-auto space-y-8"
          dir="rtl"
        >
          <div className="flex items-center justify-between">
            <h2 className={cn(
              "text-3xl font-black",
              isDarkMode ? "text-white" : "text-slate-900"
            )}>الإشعارات</h2>
            {isOwner && (
              <span className="px-4 py-1 bg-blue-100 text-blue-600 rounded-full text-xs font-black">وضع المدير</span>
            )}
          </div>

          {isOwner && (
            <div className={cn(
              "p-8 rounded-[2.5rem] border shadow-xl transition-colors",
              isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-100"
            )}>
              <h3 className={cn(
                "text-xl font-black mb-6",
                isDarkMode ? "text-white" : "text-slate-900"
              )}>إرسال إشعار جديد</h3>
              <div className="space-y-4">
                <input 
                  type="text"
                  placeholder="عنوان الإشعار"
                  value={newNotification.title}
                  onChange={(e) => setNewNotification(prev => ({ ...prev, title: e.target.value }))}
                  className={cn(
                    "w-full p-4 rounded-2xl border focus:ring-2 focus:ring-blue-500 outline-none transition-all",
                    isDarkMode ? "bg-slate-800 border-slate-700 text-white" : "bg-slate-50 border-slate-200"
                  )}
                />
                <textarea 
                  placeholder="محتوى الإشعار"
                  value={newNotification.message}
                  onChange={(e) => setNewNotification(prev => ({ ...prev, message: e.target.value }))}
                  className={cn(
                    "w-full p-4 rounded-2xl border focus:ring-2 focus:ring-blue-500 outline-none transition-all min-h-[100px]",
                    isDarkMode ? "bg-slate-800 border-slate-700 text-white" : "bg-slate-50 border-slate-200"
                  )}
                />
                <button 
                  onClick={handleSendNotification}
                  disabled={isSendingNotification || !newNotification.title.trim() || !newNotification.message.trim()}
                  className="w-full py-4 bg-blue-600 text-white rounded-2xl font-black shadow-lg shadow-blue-900/20 hover:bg-blue-700 transition-all flex items-center justify-center gap-2"
                >
                  {isSendingNotification ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
                  إرسال الإشعار للجميع
                </button>
              </div>
            </div>
          )}

          <div className="space-y-4">
            {notifications.length > 0 ? (
              notifications.map((notif) => (
                <motion.div 
                  key={notif.id}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  className={cn(
                    "p-6 rounded-3xl border shadow-sm transition-colors",
                    isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-100"
                  )}
                >
                  <div className="flex items-start gap-4">
                    <div className={cn(
                      "w-12 h-12 rounded-2xl flex items-center justify-center shrink-0",
                      isDarkMode ? "bg-blue-500/10" : "bg-blue-50"
                    )}>
                      <Sparkles className="w-6 h-6 text-blue-600" />
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center justify-between mb-1">
                        <h4 className={cn(
                          "font-black text-lg",
                          isDarkMode ? "text-white" : "text-slate-900"
                        )}>{notif.title}</h4>
                        <span className="text-[10px] text-slate-400 font-bold">
                          {notif.createdAt?.toDate ? notif.createdAt.toDate().toLocaleDateString('ar-EG') : 'الآن'}
                        </span>
                      </div>
                      <p className={cn(
                        "text-sm leading-relaxed",
                        isDarkMode ? "text-slate-400" : "text-slate-600"
                      )}>{notif.message}</p>
                      <div className="mt-4 flex items-center gap-2">
                        <span className="text-[10px] bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-full text-slate-500 font-bold">
                          بواسطة: {notif.senderName}
                        </span>
                      </div>
                    </div>
                    {isOwner && (
                      <button 
                        onClick={async () => {
                          if (db) await deleteDoc(doc(db, "notifications", notif.id));
                        }}
                        className="p-2 text-slate-400 hover:text-red-500 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </motion.div>
              ))
            ) : (
              <div className="text-center py-20">
                <div className="w-20 h-20 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Package className="w-10 h-10 text-slate-300" />
                </div>
                <p className="text-slate-500 font-bold">لا توجد إشعارات حالياً</p>
              </div>
            )}
          </div>
        </motion.div>
      )}

      {activeTab === 'agent' && (
        <motion.div
          key="agent"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          className="max-w-4xl mx-auto space-y-8"
        >
          {!isAgent ? (
            <div className={cn(
              "rounded-[3rem] p-8 md:p-12 shadow-sm border relative overflow-hidden transition-colors duration-300",
              isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-100"
            )}>
              <div className={cn(
                "absolute top-0 right-0 w-64 h-64 rounded-full -translate-y-1/2 translate-x-1/2 blur-3xl opacity-50",
                isDarkMode ? "bg-blue-900/20" : "bg-blue-50"
              )} />
              
              <div className="relative z-10 space-y-8">
                {agentRegStep === 'info' && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-8">
                    <div className="flex items-center gap-4">
                      <div className={cn(
                        "w-16 h-16 rounded-2xl flex items-center justify-center transition-colors",
                        isDarkMode ? "bg-slate-800" : "bg-blue-50"
                      )}>
                        <Store className="w-8 h-8 text-blue-600" />
                      </div>
                      <div>
                        <h3 className={cn(
                          "text-3xl font-black",
                          isDarkMode ? "text-white" : "text-slate-900"
                        )}>عضوية وكيل منتجات</h3>
                        <p className="text-slate-500 font-medium">سجل كوكيل معتمد لمدة شهر لإضافة منتجاتك وخدماتك وتسهيل وصول العملاء إليك.</p>
                      </div>
                    </div>

                    <div className={cn(
                      "p-6 rounded-3xl border space-y-4 text-right transition-colors",
                      isDarkMode ? "bg-blue-900/10 border-blue-900/20" : "bg-blue-50/50 border-blue-100"
                    )} dir="rtl">
                      <h4 className={cn(
                        "font-black flex items-center gap-2",
                        isDarkMode ? "text-blue-400" : "text-blue-900"
                      )}>
                        <Sparkles className="w-5 h-5" />
                        مميزات العضوية:
                      </h4>
                      <ul className={cn(
                        "space-y-3 text-sm font-bold",
                        isDarkMode ? "text-blue-300/80" : "text-blue-800"
                      )}>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-blue-500" />
                          إضافة صور وأسماء منتجاتك وخدماتك بشكل غير محدود.
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-blue-500" />
                          ظهور طرق الاتصال بك (هاتف، واتساب، روابط) مباشرة للعملاء.
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-blue-500" />
                          توثيق متجرك على الخريطة التفاعلية للمنصة.
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-blue-500" />
                          أولوية الظهور في نتائج البحث القريبة من المستخدم.
                        </li>
                      </ul>
                    </div>

                    <div className={cn(
                      "p-6 rounded-3xl border text-center transition-colors",
                      isDarkMode ? "bg-slate-800 border-slate-700" : "bg-slate-50 border-slate-100"
                    )}>
                      <p className="text-slate-500 font-bold mb-1">سعر العضوية الشهرية</p>
                      <h4 className={cn(
                        "text-4xl font-black",
                        isDarkMode ? "text-white" : "text-slate-900"
                      )}>10,000 د.ع</h4>
                    </div>

                    <button 
                      onClick={() => setAgentRegStep('payment')}
                      className="w-full py-5 bg-blue-600 hover:bg-blue-700 text-white rounded-[2rem] font-black text-xl shadow-xl shadow-blue-900/20 transition-all flex items-center justify-center gap-3"
                    >
                      الموافقة والمتابعة
                      <ExternalLink className="w-6 h-6" />
                    </button>
                  </motion.div>
                )}

                {agentRegStep === 'payment' && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-8 text-center">
                    <div className={cn(
                      "w-20 h-20 rounded-full flex items-center justify-center mx-auto transition-colors",
                      isDarkMode ? "bg-blue-500/20 text-blue-400" : "bg-blue-100 text-blue-600"
                    )}>
                      <Store className="w-10 h-10" />
                    </div>
                    <div className="space-y-2">
                      <h3 className={cn(
                        "text-2xl font-black",
                        isDarkMode ? "text-white" : "text-slate-900"
                      )}>تأكيد الدفع</h3>
                      <p className="text-slate-500 font-medium">سيتم خصم مبلغ العضوية من محفظتك الإلكترونية.</p>
                    </div>

                    <div className={cn(
                      "p-8 rounded-[2.5rem] border space-y-4 transition-colors",
                      isDarkMode ? "bg-slate-800 border-slate-700" : "bg-slate-50 border-slate-100"
                    )}>
                      <div className="flex justify-between items-center px-4">
                        <span className="text-slate-500 font-bold">رصيدك الحالي:</span>
                        <span className={cn(
                          "text-xl font-black",
                          isDarkMode ? "text-white" : "text-slate-900"
                        )}>{walletBalance.toLocaleString()} د.ع</span>
                      </div>
                      <div className="flex justify-between items-center px-4">
                        <span className="text-slate-500 font-bold">مبلغ العضوية:</span>
                        <span className="text-xl font-black text-rose-600">- 10,000 د.ع</span>
                      </div>
                      <div className={cn("h-px my-2", isDarkMode ? "bg-slate-700" : "bg-slate-200")} />
                      <div className="flex justify-between items-center px-4">
                        <span className={cn(
                          "font-black",
                          isDarkMode ? "text-slate-300" : "text-slate-900"
                        )}>الرصيد بعد الدفع:</span>
                        <span className="text-xl font-black text-emerald-600">{(walletBalance - 10000).toLocaleString()} د.ع</span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-4">
                      <button 
                        onClick={handleAgentPayment}
                        disabled={isRegisteringAgent || walletBalance < 10000}
                        className="w-full py-5 bg-blue-600 hover:bg-blue-700 text-white rounded-[2rem] font-black text-xl shadow-xl shadow-blue-900/20 transition-all disabled:opacity-50 flex items-center justify-center gap-3"
                      >
                        {isRegisteringAgent ? <Loader2 className="w-6 h-6 animate-spin" /> : <ShieldCheck className="w-6 h-6" />}
                        تأكيد الدفع والاشتراك
                      </button>
                      <button 
                        onClick={() => setAgentRegStep('info')}
                        className="text-slate-400 font-bold hover:text-slate-600 transition-colors"
                      >
                        تراجع
                      </button>
                    </div>
                  </motion.div>
                )}

                {agentRegStep === 'form' && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-8">
                    <div className="flex items-center gap-4">
                      <div className={cn(
                        "w-12 h-12 rounded-xl flex items-center justify-center transition-colors",
                        isDarkMode ? "bg-emerald-500/20" : "bg-emerald-50"
                      )}>
                        <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                      </div>
                      <div>
                        <h3 className={cn(
                          "text-2xl font-black",
                          isDarkMode ? "text-white" : "text-slate-900"
                        )}>إكمال بيانات الوكيل</h3>
                        <p className="text-slate-500 font-medium text-sm">تم الدفع بنجاح، يرجى ملء بيانات متجرك.</p>
                      </div>
                    </div>

                    <form onSubmit={handleAgentRegistration} className="space-y-6 text-right" dir="rtl">
                      <div className="space-y-2">
                        <label className={cn(
                          "text-sm font-black mr-2",
                          isDarkMode ? "text-slate-400" : "text-slate-700"
                        )}>صورة غلاف الصفحة (اختياري)</label>
                        <div 
                          onClick={() => document.getElementById('agent-cover-upload')?.click()}
                          className={cn(
                            "w-full h-40 border-2 border-dashed rounded-2xl flex flex-col items-center justify-center cursor-pointer transition-all overflow-hidden relative group",
                            isDarkMode ? "bg-slate-800 border-slate-700 hover:bg-slate-700" : "bg-slate-50 border-slate-200 hover:bg-slate-100"
                          )}
                        >
                          {agentForm.coverImage ? (
                            <>
                              <img src={agentForm.coverImage} className="w-full h-full object-cover" alt="Cover" />
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                <RefreshCcw className="text-white w-8 h-8" />
                              </div>
                            </>
                          ) : (
                            <>
                              <Camera className="w-10 h-10 text-slate-300 mb-2" />
                              <span className="text-xs text-slate-400 font-bold">اضغط لاختيار صورة غلاف</span>
                            </>
                          )}
                        </div>
                        <input 
                          id="agent-cover-upload"
                          type="file" 
                          hidden 
                          accept="image/*"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              const reader = new FileReader();
                              reader.onloadend = () => setAgentForm(prev => ({ ...prev, coverImage: reader.result as string }));
                              reader.readAsDataURL(file);
                            }
                          }}
                        />
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="space-y-2">
                          <label className={cn(
                            "text-sm font-black mr-2",
                            isDarkMode ? "text-slate-400" : "text-slate-700"
                          )}>اسم الوكيل الثلاثي</label>
                          <input 
                            required
                            value={agentForm.fullName}
                            onChange={(e) => setAgentForm(prev => ({ ...prev, fullName: e.target.value }))}
                            className={cn(
                              "w-full px-6 py-4 border rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none transition-all font-medium",
                              isDarkMode ? "bg-slate-800 border-slate-700 text-white" : "bg-slate-50 border-slate-100 text-slate-900"
                            )}
                            placeholder="أدخل اسمك الكامل"
                          />
                        </div>
                        <div className="space-y-2">
                          <label className={cn(
                            "text-sm font-black mr-2",
                            isDarkMode ? "text-slate-400" : "text-slate-700"
                          )}>اسم العلامة أو الخدمة التجارية</label>
                          <input 
                            required
                            value={agentForm.brandName}
                            onChange={(e) => setAgentForm(prev => ({ ...prev, brandName: e.target.value }))}
                            className={cn(
                              "w-full px-6 py-4 border rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none transition-all font-medium",
                              isDarkMode ? "bg-slate-800 border-slate-700 text-white" : "bg-slate-50 border-slate-100 text-slate-900"
                            )}
                            placeholder="مثال: متجر الأناقة"
                          />
                        </div>
                        <div className="space-y-2">
                          <label className={cn(
                            "text-sm font-black mr-2",
                            isDarkMode ? "text-slate-400" : "text-slate-700"
                          )}>أرقام الهاتف للتواصل</label>
                          <input 
                            required
                            value={agentForm.phone}
                            onChange={(e) => setAgentForm(prev => ({ ...prev, phone: e.target.value }))}
                            className={cn(
                              "w-full px-6 py-4 border rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none transition-all font-medium",
                              isDarkMode ? "bg-slate-800 border-slate-700 text-white" : "bg-slate-50 border-slate-100 text-slate-900"
                            )}
                            placeholder="07XXXXXXXX"
                          />
                        </div>
                        <div className="space-y-2">
                          <label className={cn(
                            "text-sm font-black mr-2",
                            isDarkMode ? "text-slate-400" : "text-slate-700"
                          )}>رابط تواصل اجتماعي أو موقع (اختياري)</label>
                          <input 
                            value={agentForm.socialLink}
                            onChange={(e) => setAgentForm(prev => ({ ...prev, socialLink: e.target.value }))}
                            className={cn(
                              "w-full px-6 py-4 border rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none transition-all font-medium",
                              isDarkMode ? "bg-slate-800 border-slate-700 text-white" : "bg-slate-50 border-slate-100 text-slate-900"
                            )}
                            placeholder="https://..."
                          />
                        </div>
                      </div>
                      
                      <div className="space-y-2">
                        <label className={cn(
                          "text-sm font-black mr-2",
                          isDarkMode ? "text-slate-400" : "text-slate-700"
                        )}>عنوان المتجر الصريح</label>
                        <textarea 
                          required
                          value={agentForm.address}
                          onChange={(e) => setAgentForm(prev => ({ ...prev, address: e.target.value }))}
                          className={cn(
                            "w-full px-6 py-4 border rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none transition-all font-medium min-h-[100px]",
                            isDarkMode ? "bg-slate-800 border-slate-700 text-white" : "bg-slate-50 border-slate-100 text-slate-900"
                          )}
                          placeholder="المحافظة، المنطقة، أقرب نقطة دالة"
                        />
                      </div>

                      <div className={cn(
                        "flex items-center gap-4 p-4 rounded-2xl border transition-colors",
                        isDarkMode ? "bg-slate-800 border-slate-700" : "bg-slate-50 border-slate-100"
                      )}>
                        <MapPin className="w-6 h-6 text-blue-600" />
                        <div className="flex-1">
                          <p className={cn(
                            "text-sm font-black",
                            isDarkMode ? "text-slate-300" : "text-slate-700"
                          )}>الموقع الجغرافي</p>
                          <p className="text-xs text-slate-500">سيتم استخدام موقعك الحالي لتوثيق مكان المتجر.</p>
                        </div>
                        {agentForm.location ? (
                          <div className="px-4 py-2 bg-emerald-100 text-emerald-700 rounded-xl text-xs font-black flex items-center gap-2">
                            <ShieldCheck className="w-4 h-4" />
                            تم تحديد الموقع
                          </div>
                        ) : (
                          <button 
                            type="button"
                            onClick={() => {
                              navigator.geolocation.getCurrentPosition((pos) => {
                                setAgentForm(prev => ({ ...prev, location: { lat: pos.coords.latitude, lng: pos.coords.longitude } }));
                              });
                            }}
                            className="px-4 py-2 bg-blue-600 text-white rounded-xl text-xs font-black hover:bg-blue-700 transition-all"
                          >
                            تحديد الموقع الآن
                          </button>
                        )}
                      </div>

                      <div className={cn(
                        "p-4 rounded-2xl border flex items-start gap-3 transition-colors",
                        isDarkMode ? "bg-blue-900/10 border-blue-900/20" : "bg-blue-50 border-blue-100"
                      )}>
                        <input 
                          type="checkbox"
                          id="pledge"
                          required
                          checked={hasPledged}
                          onChange={(e) => setHasPledged(e.target.checked)}
                          className="mt-1 w-5 h-5 rounded border-blue-300 text-blue-600 focus:ring-blue-500"
                        />
                        <label htmlFor="pledge" className={cn(
                          "text-sm font-bold leading-relaxed cursor-pointer",
                          isDarkMode ? "text-blue-300" : "text-blue-900"
                        )}>
                          أتعهد أنا بصفتي صاحب هذه العضوية بأن جميع المعلومات المدخلة في هذه الاستمارة صحيحة ودقيقة، وأتحمل المسؤولية القانونية والأخلاقية عن أي معلومات مضللة أو غير صحيحة.
                        </label>
                      </div>

                      <button 
                        type="submit"
                        disabled={isRegisteringAgent || !hasPledged}
                        className="w-full py-5 bg-blue-600 hover:bg-blue-700 text-white rounded-[2rem] font-black text-xl shadow-xl shadow-blue-900/20 transition-all disabled:opacity-50 flex items-center justify-center gap-3"
                      >
                        {isRegisteringAgent ? <Loader2 className="w-6 h-6 animate-spin" /> : <CheckCircle2 className="w-6 h-6" />}
                        إرسال الاستمارة وتفعيل العضوية
                      </button>
                    </form>
                  </motion.div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-8 text-right" dir="rtl">
              {/* Agent Dashboard */}
              <div className={cn(
                "rounded-[3rem] p-8 md:p-12 shadow-sm border transition-colors duration-300",
                isDarkMode ? "bg-slate-900 border-slate-800" : "bg-white border-slate-100"
              )}>
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12">
                  <div className="flex items-center gap-4">
                    <div className={cn(
                      "w-16 h-16 rounded-2xl flex items-center justify-center transition-colors",
                      isDarkMode ? "bg-slate-800" : "bg-blue-50"
                    )}>
                      <Store className="w-8 h-8 text-blue-600" />
                    </div>
                    <div>
                      <h3 className={cn(
                        "text-3xl font-black",
                        isDarkMode ? "text-white" : "text-slate-900"
                      )}>{agentData?.brandName}</h3>
                      <p className="text-slate-500 font-medium">لوحة تحكم الوكيل المعتمد</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className={cn(
                      "flex items-center gap-2 px-4 py-2 rounded-full border font-black text-sm transition-colors",
                      isDarkMode ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" : "bg-emerald-50 text-emerald-700 border-emerald-100"
                    )}>
                      <ShieldCheck className="w-4 h-4" />
                      وكيل معتمد
                    </div>
                    <button 
                      onClick={() => {
                        setSelectedAgent(agentData);
                        setActiveTab('products');
                        setProductTab('marketplace');
                      }}
                      className={cn(
                        "flex items-center gap-2 px-4 py-2 rounded-full border font-black text-sm transition-all",
                        isDarkMode ? "bg-blue-500/10 text-blue-400 border-blue-500/20 hover:bg-blue-500/20" : "bg-blue-50 text-blue-600 border-blue-100 hover:bg-blue-100"
                      )}
                    >
                      <ExternalLink className="w-4 h-4" />
                      عرض صفحتي العامة
                    </button>
                  </div>
                </div>

                <div className={cn(
                  "p-6 rounded-3xl border mb-12 flex items-center justify-between transition-colors",
                  isDarkMode ? "bg-slate-800 border-slate-700" : "bg-slate-50 border-slate-100"
                )}>
                  <div className="flex items-center gap-3">
                    <History className="w-5 h-5 text-slate-400" />
                    <span className="text-slate-500 font-bold">تاريخ انتهاء العضوية:</span>
                    <span className={cn(
                      "font-black",
                      isDarkMode ? "text-white" : "text-slate-900"
                    )}>
                      {agentData?.subscriptionExpiry?.toDate().toLocaleDateString('ar-EG')}
                    </span>
                  </div>
                  <div className="flex items-center gap-4">
                    <button 
                      onClick={() => {
                        const myAgent = allAgents.find(a => a.userId === user.id);
                        if (myAgent) {
                          setSelectedAgent(myAgent);
                          setActiveTab('products');
                          setProductTab('marketplace');
                        }
                      }}
                      className={cn(
                        "px-6 py-2 border rounded-xl font-black text-xs transition-all flex items-center gap-2 shadow-sm",
                        isDarkMode ? "bg-slate-700 border-slate-600 text-slate-300 hover:bg-slate-600" : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                      )}
                    >
                      <ExternalLink className="w-4 h-4" />
                      عرض صفحتي في السوق
                    </button>
                    <button 
                      onClick={() => setActiveTab('membership')}
                      className="text-blue-600 font-black text-sm hover:underline"
                    >
                      تجديد العضوية
                    </button>
                  </div>
                </div>

                <div className="flex border-b border-slate-200 dark:border-slate-800 mb-8">
                  <button 
                    onClick={() => setActiveAgentTab('dashboard')}
                    className={cn(
                      "px-6 py-4 font-black text-sm transition-all border-b-2",
                      activeAgentTab === 'dashboard' ? "border-blue-600 text-blue-600" : "border-transparent text-slate-400 hover:text-slate-600"
                    )}
                  >
                    المنتجات
                  </button>
                  <button 
                    onClick={() => setActiveAgentTab('orders')}
                    className={cn(
                      "px-6 py-4 font-black text-sm transition-all border-b-2 relative",
                      activeAgentTab === 'orders' ? "border-blue-600 text-blue-600" : "border-transparent text-slate-400 hover:text-slate-600"
                    )}
                  >
                    الطلبات
                    {agentOrders.filter(o => o.status === 'pending').length > 0 && (
                      <span className="absolute top-3 right-2 w-2 h-2 bg-rose-500 rounded-full" />
                    )}
                  </button>
                  <button 
                    onClick={() => setActiveAgentTab('chats')}
                    className={cn(
                      "px-6 py-4 font-black text-sm transition-all border-b-2",
                      activeAgentTab === 'chats' ? "border-blue-600 text-blue-600" : "border-transparent text-slate-400 hover:text-slate-600"
                    )}
                  >
                    المحادثات
                  </button>
                </div>

                {activeAgentTab === 'dashboard' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
                  {/* Add Product Form */}
                  <div className="lg:col-span-5 space-y-6">
                    <div className={cn(
                      "p-8 rounded-[3rem] border shadow-sm space-y-8 transition-colors",
                      isDarkMode ? "bg-slate-800 border-slate-700" : "bg-gradient-to-br from-slate-50 to-white border-slate-100"
                    )}>
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 bg-blue-600 rounded-2xl flex items-center justify-center shadow-lg shadow-blue-200">
                          <Plus className="w-6 h-6 text-white" />
                        </div>
                        <h4 className={cn(
                          "text-2xl font-black",
                          isDarkMode ? "text-white" : "text-slate-900"
                        )}>إضافة منتج جديد</h4>
                      </div>

                      <form onSubmit={handleAddProduct} className="space-y-6">
                        <div className="space-y-2">
                          <label className="text-xs font-black text-slate-400 uppercase tracking-widest mr-2">اسم المنتج</label>
                          <input 
                            required
                            value={newProduct.name}
                            onChange={(e) => setNewProduct(prev => ({ ...prev, name: e.target.value }))}
                            className={cn(
                              "w-full px-6 py-4 border rounded-2xl focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all font-bold",
                              isDarkMode ? "bg-slate-900 border-slate-700 text-white" : "bg-white border-slate-200 text-slate-800"
                            )}
                            placeholder="مثال: عطر فرنسي أصلي"
                          />
                        </div>
                        
                        <div className="space-y-2">
                          <label className="text-xs font-black text-slate-400 uppercase tracking-widest mr-2">الوصف التفصيلي</label>
                          <textarea 
                            required
                            value={newProduct.description}
                            onChange={(e) => setNewProduct(prev => ({ ...prev, description: e.target.value }))}
                            className={cn(
                              "w-full px-6 py-4 border rounded-2xl focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all font-bold min-h-[100px]",
                              isDarkMode ? "bg-slate-900 border-slate-700 text-white" : "bg-white border-slate-200 text-slate-800"
                            )}
                            placeholder="اشرح مميزات المنتج وتفاصيله..."
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <label className="text-xs font-black text-slate-400 uppercase tracking-widest mr-2">السعر (د.ع)</label>
                            <input 
                              required
                              type="number"
                              value={newProduct.price}
                              onChange={(e) => setNewProduct(prev => ({ ...prev, price: e.target.value }))}
                              className={cn(
                                "w-full px-6 py-4 border rounded-2xl focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all font-bold",
                                isDarkMode ? "bg-slate-900 border-slate-700 text-white" : "bg-white border-slate-200 text-slate-800"
                              )}
                              placeholder="15000"
                            />
                          </div>

                          <div className="space-y-2">
                            <label className="text-xs font-black text-slate-400 uppercase tracking-widest mr-2">الكمية المتوفرة</label>
                            <input 
                              required
                              type="number"
                              value={newProduct.stock}
                              onChange={(e) => setNewProduct(prev => ({ ...prev, stock: e.target.value }))}
                              className={cn(
                                "w-full px-6 py-4 border rounded-2xl focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 outline-none transition-all font-bold",
                                isDarkMode ? "bg-slate-900 border-slate-700 text-white" : "bg-white border-slate-200 text-slate-800"
                              )}
                              placeholder="10"
                            />
                          </div>
                          
                          <div className="space-y-2">
                            <label className="text-xs font-black text-slate-400 uppercase tracking-widest mr-2">صورة المنتج</label>
                            <div 
                              onClick={() => document.getElementById('product-image-input')?.click()}
                              className={cn(
                                "h-[60px] rounded-2xl border-2 border-dashed flex items-center justify-center gap-3 cursor-pointer transition-all overflow-hidden relative group",
                                isDarkMode ? "bg-slate-900 border-slate-700 hover:border-blue-500 hover:bg-slate-800" : "bg-white border-slate-200 hover:border-blue-400 hover:bg-blue-50"
                              )}
                            >
                              {newProduct.image ? (
                                <div className="flex items-center gap-2 text-emerald-600 font-black text-xs">
                                  <CheckCircle2 className="w-4 h-4" />
                                  تم اختيار الصورة
                                </div>
                              ) : (
                                <>
                                  <Camera className="w-5 h-5 text-slate-400" />
                                  <span className="text-xs font-black text-slate-400">رفع صورة</span>
                                </>
                              )}
                            </div>
                            <input 
                              id="product-image-input"
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={handleAgentProductImage}
                            />
                          </div>
                        </div>

                        {newProduct.image && (
                          <motion.div 
                            initial={{ opacity: 0, scale: 0.9 }}
                            animate={{ opacity: 1, scale: 1 }}
                            className="relative aspect-video rounded-3xl overflow-hidden border border-slate-100 shadow-inner"
                          >
                            <img src={newProduct.image} className="w-full h-full object-cover" alt="Preview" />
                            <button 
                              type="button"
                              onClick={() => setNewProduct(prev => ({ ...prev, image: null }))}
                              className="absolute top-4 left-4 w-10 h-10 bg-white/80 backdrop-blur-md text-rose-500 rounded-xl flex items-center justify-center shadow-lg hover:bg-rose-500 hover:text-white transition-all"
                            >
                              <Trash2 className="w-5 h-5" />
                            </button>
                          </motion.div>
                        )}

                        <button 
                          type="submit"
                          disabled={isAddingProduct || !newProduct.name}
                          className="w-full py-5 bg-blue-600 hover:bg-blue-700 text-white rounded-[2rem] font-black text-lg shadow-xl shadow-blue-900/20 transition-all disabled:opacity-50 flex items-center justify-center gap-3 active:scale-95"
                        >
                          {isAddingProduct ? <Loader2 className="w-6 h-6 animate-spin" /> : <PlusCircle className="w-6 h-6" />}
                          نشر المنتج في السوق
                        </button>
                      </form>
                    </div>
                  </div>

                  {/* Products List */}
                  <div className="lg:col-span-7 space-y-6">
                    <h4 className={cn(
                      "text-xl font-black",
                      isDarkMode ? "text-white" : "text-slate-900"
                    )}>منتجاتك وخدماتك الحالية</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {agentProducts.length === 0 ? (
                        <div className={cn(
                          "col-span-full py-20 text-center rounded-[2.5rem] border border-dashed transition-colors",
                          isDarkMode ? "bg-slate-800 border-slate-700" : "bg-slate-50 border-slate-100"
                        )}>
                          <Package className="w-12 h-12 text-slate-200 mx-auto mb-4" />
                          <p className="text-slate-400 font-bold">لم تقم بإضافة أي منتجات بعد.</p>
                        </div>
                      ) : (
                        agentProducts.map(product => (
                          <motion.div 
                            key={product.id}
                            layout
                            initial={{ opacity: 0, scale: 0.9 }}
                            animate={{ opacity: 1, scale: 1 }}
                            className={cn(
                              "border rounded-3xl overflow-hidden shadow-sm group relative transition-colors",
                              isDarkMode ? "bg-slate-800 border-slate-700" : "bg-white border-slate-100"
                            )}
                          >
                            <div className={cn(
                              "aspect-square relative",
                              isDarkMode ? "bg-slate-900" : "bg-slate-50"
                            )}>
                              {product.image && (
                                <img src={product.image} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                              )}
                              <button 
                                onClick={() => deleteAgentProduct(product.id)}
                                className="absolute top-2 left-2 w-8 h-8 bg-white/90 backdrop-blur-md text-rose-500 rounded-lg flex items-center justify-center shadow-sm transition-all hover:bg-rose-500 hover:text-white z-10"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                            <div className="p-4">
                              <h5 className={cn(
                                "font-black truncate",
                                isDarkMode ? "text-white" : "text-slate-900"
                              )}>{product.name}</h5>
                              <div className="flex items-center justify-between mt-1">
                                <p className="text-xs text-slate-500 line-clamp-1 flex-1">{product.description}</p>
                                <span className={cn(
                                  "text-xs font-black px-2 py-0.5 rounded-lg transition-colors",
                                  isDarkMode ? "text-blue-400 bg-blue-500/10" : "text-blue-600 bg-blue-50"
                                )}>
                                  {Number(product.price).toLocaleString()} د.ع
                                </span>
                              </div>
                            </div>
                          </motion.div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
                )}

                {activeAgentTab === 'orders' && (
                  <div className="space-y-6">
                    <h4 className={cn(
                      "text-2xl font-black",
                      isDarkMode ? "text-white" : "text-slate-900"
                    )}>طلبات العملاء</h4>
                    {agentOrders.length === 0 ? (
                      <div className={cn(
                        "py-20 text-center rounded-[3rem] border border-dashed transition-colors",
                        isDarkMode ? "bg-slate-800 border-slate-700" : "bg-slate-50 border-slate-100"
                      )}>
                        <ShoppingBag className="w-16 h-16 text-slate-200 mx-auto mb-4" />
                        <p className="text-slate-400 font-bold">لا توجد طلبات حالياً.</p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-6">
                        {agentOrders.map(order => (
                          <div key={order.id} className={cn(
                            "p-8 rounded-[2.5rem] border shadow-sm transition-colors",
                            isDarkMode ? "bg-slate-800 border-slate-700" : "bg-white border-slate-100"
                          )}>
                            <div className="flex flex-col md:flex-row justify-between gap-6 mb-8">
                              <div>
                                <div className="flex items-center gap-3 mb-2">
                                  <span className={cn(
                                    "px-3 py-1 rounded-full text-[10px] font-black uppercase",
                                    order.status === 'pending' ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700"
                                  )}>
                                    {order.status === 'pending' ? 'قيد الانتظار' : 'مكتمل'}
                                  </span>
                                  <span className="text-xs text-slate-400 font-bold">
                                    {order.createdAt?.toDate().toLocaleString('ar-EG')}
                                  </span>
                                </div>
                                <h5 className={cn(
                                  "text-xl font-black",
                                  isDarkMode ? "text-white" : "text-slate-900"
                                )}>طلب من: {order.customerName}</h5>
                                <p className="text-sm text-slate-500 font-medium">{order.customerEmail}</p>
                              </div>
                              <div className="text-left">
                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">إجمالي الطلب</p>
                                <p className="text-2xl font-black text-blue-600">{order.total.toLocaleString()} د.ع</p>
                              </div>
                            </div>

                            <div className="space-y-4 mb-8">
                              {order.items.map((item: any, idx: number) => (
                                <div key={idx} className="flex items-center gap-4 p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/50">
                                  {item.image ? (
                                    <img src={item.image} className="w-12 h-12 rounded-xl object-cover" alt={item.name} />
                                  ) : (
                                    <div className="w-12 h-12 rounded-xl bg-slate-200 flex items-center justify-center">
                                      <Package className="w-6 h-6 text-slate-400" />
                                    </div>
                                  )}
                                  <div className="flex-1">
                                    <p className={cn("font-bold", isDarkMode ? "text-white" : "text-slate-900")}>{item.name}</p>
                                    <p className="text-xs text-slate-500">الكمية: {item.quantity} × {item.price}</p>
                                  </div>
                                </div>
                              ))}
                            </div>

                            <div className="flex gap-4">
                              <button 
                                onClick={() => {
                                  setChatTarget({ agentId: order.customerId, agentName: order.customerName });
                                  setActiveTab('chat_room');
                                }}
                                className="flex-1 py-3 bg-blue-600 text-white rounded-xl font-black text-sm flex items-center justify-center gap-2"
                              >
                                <MessageCircle className="w-5 h-5" />
                                دردشة مع العميل
                              </button>
                              {order.status === 'pending' && (
                                <button 
                                  onClick={async () => {
                                    await updateDoc(doc(db, "orders", order.id), { status: 'completed' });
                                    alert("تم تحديث حالة الطلب.");
                                  }}
                                  className="flex-1 py-3 bg-emerald-600 text-white rounded-xl font-black text-sm flex items-center justify-center gap-2"
                                >
                                  <Check className="w-5 h-5" />
                                  تحديد كمكتمل
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {activeAgentTab === 'chats' && (
                  <div className="space-y-6">
                    <h4 className={cn(
                      "text-2xl font-black",
                      isDarkMode ? "text-white" : "text-slate-900"
                    )}>المحادثات النشطة</h4>
                    <p className="text-sm text-slate-500">يتم حذف المحادثات تلقائياً بعد مرور شهر، أو يمكنك حذفها يدوياً.</p>
                    {/* List of recent chats for the agent */}
                    <div className="grid grid-cols-1 gap-4">
                      {/* This would ideally be a list of unique customer IDs the agent has chatted with */}
                      <p className="text-center py-10 text-slate-400 font-bold">استخدم زر الدردشة في الطلبات لبدء محادثة مع العميل.</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </motion.div>
      )}
      </AnimatePresence>
      {/* Floating Cart Button */}
      {cart.length > 0 && activeTab !== 'cart' && (
        <motion.button
          initial={{ scale: 0, y: 20 }}
          animate={{ scale: 1, y: 0 }}
          whileHover={{ scale: 1.1 }}
          whileTap={{ scale: 0.9 }}
          onClick={() => setActiveTab('cart')}
          className="fixed bottom-24 right-8 z-50 w-16 h-16 bg-blue-600 text-white rounded-full shadow-2xl flex items-center justify-center md:flex hidden"
        >
          <ShoppingCart className="w-8 h-8" />
          <span className="absolute -top-1 -right-1 w-6 h-6 bg-rose-500 text-white text-[10px] font-black rounded-full flex items-center justify-center border-2 border-white">
            {cart.reduce((acc, item) => acc + item.quantity, 0)}
          </span>
        </motion.button>
      )}
    </main>

      {/* Footer */}
      <footer className={cn(
        "mt-20 border-t py-12 transition-colors duration-300",
        isDarkMode ? "bg-slate-950 border-slate-800" : "bg-white border-slate-200"
      )}>
        <div className="max-w-5xl mx-auto px-4 text-center">
              <div className="flex items-center justify-center gap-2 mb-4">
                <ShieldCheck className={cn(
                  "w-5 h-5",
                  isDarkMode ? "text-blue-400" : "text-[#0047AB]"
                )} />
                <span className={cn(
                  "font-bold",
                  isDarkMode ? "text-white" : "text-slate-800"
                )}>VeriBuy</span>
              </div>
              <p className="text-slate-400 text-sm max-w-md mx-auto">
                هذا النظام يستخدم تقنيات الذكاء الاصطناعي المتقدمة للمساعدة في التحقق من الأصالة. يرجى دائماً الشراء من المصادر الموثوقة.
              </p>
              <div className="mt-8 flex justify-center gap-6">
                <button 
                  onClick={() => setShowAbout(true)}
                  className={cn(
                    "text-xs font-bold transition-colors",
                    isDarkMode ? "text-slate-500 hover:text-blue-400" : "text-slate-400 hover:text-[#0047AB]"
                  )}
                >
                  عن النظام
                </button>
                <button 
                  onClick={() => setShowPrivacy(true)}
                  className={cn(
                    "text-xs font-bold transition-colors",
                    isDarkMode ? "text-slate-500 hover:text-blue-400" : "text-slate-400 hover:text-[#0047AB]"
                  )}
                >
                  سياسة الخصوصية
                </button>
              </div>
              <div className={cn(
                "mt-8 pt-8 border-t text-xs transition-colors",
                isDarkMode ? "border-slate-800 text-slate-600" : "border-slate-100 text-slate-300"
              )}>
                &copy; {new Date().getFullYear()} VeriBuy AI. جميع الحقوق محفوظة.
              </div>
        </div>
      </footer>
    </div>
  );
}




