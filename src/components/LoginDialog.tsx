/**
 * LoginDialog — bottom-sheet auth dialog.
 *
 * Two modes:
 *  • optional — shown on first visit, can be dismissed
 *  • required — shown when scanning, cannot be dismissed
 *
 * Supports Google OAuth (UI placeholder) and email/password.
 */
"use client";

import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";

interface LoginDialogProps {
  open: boolean;
  required?: boolean;
  onClose: () => void;
  onLogin: (user: { name: string; email: string; method: string }) => void;
}

export default function LoginDialog({
  open,
  required = false,
  onClose,
  onLogin,
}: LoginDialogProps) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Reset form when dialog opens
  useEffect(() => {
    if (open) {
      setEmail("");
      setPassword("");
      setName("");
      setError("");
      setMode("signin");
    }
  }, [open]);

  const handleGoogleLogin = () => {
    setLoading(true);
    // Simulate OAuth — in production, redirect to Google OAuth flow
    setTimeout(() => {
      onLogin({
        name: "Heritage Explorer",
        email: "explorer@atlas.app",
        method: "google",
      });
      setLoading(false);
    }, 1200);
  };

  const handleEmailLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!email.trim() || !password.trim()) {
      setError("Please fill in all fields");
      return;
    }
    if (mode === "signup" && !name.trim()) {
      setError("Please enter your name");
      return;
    }
    if (!/\S+@\S+\.\S+/.test(email)) {
      setError("Please enter a valid email");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters");
      return;
    }

    setLoading(true);
    // Simulate auth — in production, call backend
    setTimeout(() => {
      onLogin({
        name: mode === "signup" ? name : email.split("@")[0],
        email,
        method: "email",
      });
      setLoading(false);
    }, 800);
  };

  const handleBackdropClick = () => {
    if (!required) onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
            className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm"
            onClick={handleBackdropClick}
          />

          {/* Bottom Sheet */}
          <motion.div
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 28, stiffness: 300 }}
            className="fixed bottom-0 left-0 right-0 z-[101] max-h-[92dvh] overflow-y-auto
              bg-bg-surface rounded-t-[28px] border-t border-white/[0.06]
              shadow-[0_-8px_60px_rgba(0,0,0,0.5)]"
          >
            {/* Drag handle */}
            <div className="sticky top-0 z-10 flex justify-center pt-3 pb-1">
              <div className="w-10 h-1 rounded-full bg-text-muted/40" />
            </div>

            <div className="px-6 pb-10 pt-2">
              {/* Close button (only if optional) */}
              {!required && (
                <button
                  onClick={onClose}
                  className="absolute top-4 right-5 w-8 h-8 rounded-full bg-bg-card
                    flex items-center justify-center text-text-muted hover:text-text-primary
                    transition-colors"
                  aria-label="Close"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              )}

              {/* Header */}
              <div className="text-center mb-6">
                {/* Decorative icon */}
                <div className="mx-auto w-16 h-16 mb-4 rounded-2xl bg-gradient-to-br 
                  from-terracotta/20 to-gold/20 flex items-center justify-center
                  border border-terracotta/20">
                  <svg className="w-8 h-8 text-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                      d="M12 11c0 3.517-1.009 6.799-2.753 9.571m-3.44-2.04l.054-.09A13.916 13.916 0 008 11a4 4 0 118 0c0 1.017-.07 2.019-.203 3m-2.118 6.844A21.88 21.88 0 0015.171 17m3.839 1.132c.645-2.266.99-4.659.99-7.132A8 8 0 008 4.07M3 15.364c.64-1.319 1-2.8 1-4.364 0-1.457.39-2.823 1.07-4" />
                  </svg>
                </div>
                <h2 className="font-display text-2xl text-text-primary">
                  {required ? "Sign in to scan" : "Welcome to Atlas"}
                </h2>
                <p className="mt-1.5 text-sm text-text-secondary leading-relaxed">
                  {required
                    ? "You need an account to scan and contribute heritage sites"
                    : "Join the community preserving India's hidden heritage"}
                </p>
              </div>

              {/* Google OAuth button */}
              <button
                onClick={handleGoogleLogin}
                disabled={loading}
                className="w-full flex items-center justify-center gap-3 px-4 py-3.5
                  bg-white rounded-xl text-[#1f1f1f] font-medium text-[15px]
                  hover:bg-gray-100 active:scale-[0.98] transition-all duration-200
                  disabled:opacity-60 disabled:cursor-not-allowed
                  shadow-[0_1px_3px_rgba(0,0,0,0.3)]"
              >
                {/* Google logo SVG */}
                <svg width="20" height="20" viewBox="0 0 48 48">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
                </svg>
                {loading ? "Signing in…" : "Continue with Google"}
              </button>

              {/* Divider */}
              <div className="flex items-center gap-3 my-5">
                <div className="flex-1 h-px bg-white/[0.08]" />
                <span className="text-[12px] text-text-muted font-medium tracking-wide uppercase">
                  or continue with email
                </span>
                <div className="flex-1 h-px bg-white/[0.08]" />
              </div>

              {/* Email/Password form */}
              <form onSubmit={handleEmailLogin} className="space-y-3.5">
                {mode === "signup" && (
                  <div>
                    <label className="block text-[12px] text-text-secondary mb-1.5 font-medium">
                      Full name
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Heritage Explorer"
                      className="w-full px-4 py-3 bg-bg-card border border-white/[0.08] rounded-xl
                        text-text-primary text-[15px] placeholder:text-text-muted/60
                        focus:outline-none focus:border-terracotta/40 focus:ring-1 focus:ring-terracotta/20
                        transition-all duration-200"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[12px] text-text-secondary mb-1.5 font-medium">
                    Email
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-4 py-3 bg-bg-card border border-white/[0.08] rounded-xl
                      text-text-primary text-[15px] placeholder:text-text-muted/60
                      focus:outline-none focus:border-terracotta/40 focus:ring-1 focus:ring-terracotta/20
                      transition-all duration-200"
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-text-secondary mb-1.5 font-medium">
                    Password
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-4 py-3 bg-bg-card border border-white/[0.08] rounded-xl
                      text-text-primary text-[15px] placeholder:text-text-muted/60
                      focus:outline-none focus:border-terracotta/40 focus:ring-1 focus:ring-terracotta/20
                      transition-all duration-200"
                  />
                </div>

                {/* Error message */}
                {error && (
                  <p className="text-[13px] text-terracotta font-medium flex items-center gap-1.5">
                    <svg className="w-4 h-4 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd"
                        d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z"
                        clipRule="evenodd" />
                    </svg>
                    {error}
                  </p>
                )}

                {/* Submit */}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3.5 rounded-xl font-semibold text-[15px] text-bg-deep
                    bg-gradient-to-r from-terracotta to-gold
                    hover:from-terracotta-light hover:to-gold-light
                    active:scale-[0.98] transition-all duration-200
                    disabled:opacity-60 disabled:cursor-not-allowed
                    shadow-[0_4px_20px_rgba(224,122,95,0.25)]"
                >
                  {loading
                    ? "Please wait…"
                    : mode === "signin"
                    ? "Sign in"
                    : "Create account"}
                </button>
              </form>

              {/* Toggle signin/signup */}
              <p className="mt-5 text-center text-[13px] text-text-secondary">
                {mode === "signin" ? (
                  <>
                    New here?{" "}
                    <button
                      onClick={() => { setMode("signup"); setError(""); }}
                      className="text-gold font-medium hover:text-gold-light transition-colors"
                    >
                      Create an account
                    </button>
                  </>
                ) : (
                  <>
                    Already have an account?{" "}
                    <button
                      onClick={() => { setMode("signin"); setError(""); }}
                      className="text-gold font-medium hover:text-gold-light transition-colors"
                    >
                      Sign in
                    </button>
                  </>
                )}
              </p>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

