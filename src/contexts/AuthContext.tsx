import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '../config/supabase';
import { getProfile, getProgress } from '../config/api';

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  country_code: string;
  city: string;
  currency_code: string;
  onboarding_completed?: boolean;
}

export interface Progress {
  user_id: string;
  xp_total: number;
  streak_days: number;
}

interface AuthContextType {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  progress: Progress | null;
  loading: boolean;
  justRegistered: boolean;
  clearJustRegistered: () => void;
  signIn: (email: string, password: string) => Promise<{ error?: string }>;
  signUp: (email: string, password: string, name: string, legalAcceptedAt?: string) => Promise<{ error?: string }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<{ error?: string }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [loading, setLoading] = useState(true);
  const [justRegistered, setJustRegistered] = useState(false);

  const fetchUserExtras = useCallback(async (userId: string) => {
    try {
      // allSettled, no all: con Promise.all un fallo de getProfile tumbaba
      // TAMBIEN a getProgress, porque el catch se comia las dos y ninguna se
      // llegaba a asignar. Eso es justo lo que pasaba en produccion mientras
      // getProfile pedia select('*') y recibia 403: toda usuaria con sesion
      // se quedaba con profile Y progress en null, con un solo console.warn.
      const [perfil, progreso] = await Promise.allSettled([
        getProfile(userId),
        getProgress(userId),
      ]);
      if (perfil.status === 'fulfilled') setProfile(perfil.value as any);
      else console.warn('[AuthContext] no se pudo cargar el perfil:', perfil.reason);
      if (progreso.status === 'fulfilled') setProgress(progreso.value as any);
      else console.warn('[AuthContext] no se pudo cargar el progreso:', progreso.reason);
    } catch (err) {
      console.warn('[AuthContext] Failed to fetch user extras:', err);
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session?.user) fetchUserExtras(session.user.id);
      setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session?.user) fetchUserExtras(session.user.id);
      else { setProfile(null); setProgress(null); }
    });

    return () => subscription.unsubscribe();
  }, [fetchUserExtras]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { error: error.message };
    return {};
  }, []);

  const signUp = useCallback(async (email: string, password: string, name: string, legalAcceptedAt?: string) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { name } },
    });
    if (error) return { error: error.message };
    if (data?.user?.id) {
      const upsertData: Record<string, any> = { id: data.user.id, onboarding_completed: false };
      if (legalAcceptedAt) upsertData.legal_accepted_at = legalAcceptedAt;
      await supabase.from('yayika_profiles').upsert(upsertData, { onConflict: 'id' });
      setJustRegistered(true);
    }
    return {};
  }, []);

  const clearJustRegistered = useCallback(() => setJustRegistered(false), []);

  const signOut = useCallback(async () => {
    setProfile(null);
    setProgress(null);
    setJustRegistered(false);
    await supabase.auth.signOut();
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: 'yayika://',
    });
    if (error) return { error: error.message };
    return {};
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        progress,
        loading,
        justRegistered,
        clearJustRegistered,
        signIn,
        signUp,
        signOut,
        resetPassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
