import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase';
import { ensureConsent, consentText, ConsentRequiredError, Purpose } from '../services/consentService';

const FUNCTIONS_URL = `${SUPABASE_URL}/functions/v1`;

async function getToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

async function callFunction<T = any>(
  name: string,
  body: Record<string, any>,
  requireAuth = false
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: SUPABASE_ANON_KEY,
  };

  const token = await getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  else if (requireAuth) throw new Error('Authentication required');

  const send = () => fetch(`${FUNCTIONS_URL}/${name}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  let res = await send();
  let data = await res.json();
  // Sin el permiso que pide la funcion (IA, salud, finanzas): se le pregunta a
  // la usuaria y, si lo da, se reintenta una vez.
  if (res.status === 403 && data?.error === 'consent_required') {
    const purposes = (Array.isArray(data.purposes) ? data.purposes : ['ia']) as Purpose[];
    if (await ensureConsent(purposes, true)) {
      res = await send();
      data = await res.json();
    }
    if (res.status === 403 && data?.error === 'consent_required') {
      throw new ConsentRequiredError(await consentText(purposes.includes('salud') && !purposes.includes('ia') ? 'need_salud' : 'need_ia'), purposes);
    }
  }
  if (!res.ok) throw new Error(data.error || `Function ${name} failed`);
  return data as T;
}

async function requireHealthConsent() {
  if (!(await ensureConsent(['salud'], true))) {
    throw new ConsentRequiredError(await consentText('need_salud'), ['salud']);
  }
}

// ──── AI Chat ────────────────────────────────────────
export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

export async function aiChat(messages: ChatMessage[], lang = 'es') {
  return callFunction<{ choices: { message: { content: string } }[] }>(
    'ai-chat', { messages, lang }, true
  );
}

// ──── AI Cycle Coach ─────────────────────────────────
export interface CycleCoachParams {
  user_id: string;
  cycle_phase?: string;
  cycle_day?: number;
  energy_level?: number;
  mood?: string;
  symptoms?: string[];
  recent_logs?: { log_date: string; energy?: number; mood?: string; symptoms?: string[] }[];
  lang?: string;
}

export async function aiCycleCoach(params: CycleCoachParams) {
  return callFunction<{ coaching: string; phase: string; day: number | null; lang: string; source?: string }>(
    'ai-cycle-coach', params, true
  );
}

// ──── AI Cycle Intelligence ──────────────────────────
export interface CycleDashboard {
  analytics: { total_cycles: number; avg_cycle_length: number; regularity_score: number };
  patterns: { phase: string; avg_energy: number; sample_size: number }[];
  recent_cycles: { cycle_length: number }[];
  predictions: { period_start: string; ovulation: string; days_remaining: number };
  insights: string[];
  translations: Record<string, string>;
}

export async function aiCycleIntelligence(lang = 'es') {
  return callFunction<{ success: boolean; dashboard: CycleDashboard }>(
    'ai-cycle-intelligence', { action: 'getDashboard', lang }, true
  );
}

// ──── AI Growth Coach ────────────────────────────────
export interface GrowthPlan {
  monthlyGoal: {
    title: string;
    description: string;
    progress: number;
    daysCompleted: number;
    totalDays: number;
  };
  milestones: { id: string; title: string; completed: boolean }[];
  dailyActions: { id: string; title: string; completed: boolean }[];
  quote: string;
  weekData: number[];
}

export async function aiGrowthCoach(params: { user_id?: string; lang?: string }) {
  return callFunction<{ plan: GrowthPlan; lang: string }>(
    'ai-growth-coach', params, true
  );
}

// ──── AI Financial Coach ─────────────────────────────
export interface FinancialCoachParams {
  user_id: string;
  cycle_phase?: string;
  transactions?: { type: 'expense' | 'income'; amount: number; category?: string; date: string }[];
  monthly_summary?: {
    totalIncome: number;
    totalExpenses: number;
    topCategories?: { name: string; total: number; percentage: number }[];
  };
  lang?: string;
}

export async function aiFinancialCoach(params: FinancialCoachParams) {
  return callFunction<{ advice: string; lang: string }>(
    'ai-financial-coach', params, true
  );
}

// ──── Weekly Challenges ──────────────────────────────
export async function aiWeeklyChallenges(lang = 'es') {
  return callFunction<{
    success: boolean;
    available: any[];
    active: any[];
    completed: any[];
    stats: any;
    translations: Record<string, string>;
  }>('ai-weekly-challenges', { action: 'getWeeklyChallenges', lang }, true);
}

export async function enrollChallenge(challengeId: string) {
  return callFunction('ai-weekly-challenges', { action: 'enroll', challenge_id: challengeId }, true);
}

export async function checkinChallenge(enrollmentId: string, notes?: string) {
  return callFunction('ai-weekly-challenges', { action: 'checkin', enrollment_id: enrollmentId, notes }, true);
}

// ──── Affirmations ───────────────────────────────────
export interface AffirmationParams {
  user_id: string;
  cycle_phase?: string;
  energy_level?: number;
  mood?: string;
  intention?: string;
  lang?: string;
  recent_affirmations?: string[];
}

export async function aiAffirmations(params: AffirmationParams) {
  return callFunction<{ affirmation: string; type: string; phase?: string; lang: string; cached: boolean }>(
    'ai-affirmations', params, true
  );
}

// ──── Wellness Planner ───────────────────────────────
export interface WellnessParams {
  cycle_phase?: string;
  energy_level?: number;
  mood?: string;
  symptoms?: string[];
  lang?: string;
}

export async function aiWellnessPlanner(params: WellnessParams) {
  return callFunction<{
    plan: {
      meals: { name: string; description: string; icon: string }[];
      exercise: { name: string; duration: string; why: string }[];
      tip: string;
    };
    lang: string;
  }>('ai-wellness-planner', params, true);
}

// ──── AI Smart Push ──────────────────────────────────
export interface SmartPushParams {
  user_id: string;
  cycle_phase?: string;
  cycle_day?: number;
  energy_level?: number;
  mood?: string;
  last_checkin?: string;
  streak_days?: number;
  hour?: number;
  lang?: string;
}

export async function aiSmartPush(params: SmartPushParams) {
  return callFunction<{
    notification: { title: string; body: string; data?: Record<string, any> } | null;
  }>('ai-smart-push', params, true);
}

export async function sendMoodNotification(params: {
  user_id: string;
  mood: string;
  intensity: number;
  lang?: string;
}) {
  return callFunction<{ success: boolean; message?: any }>(
    'mood-notifications',
    params,
    true
  );
}

// ──── Product Catalog ────────────────────────────────
export async function getProductCatalog(category?: string) {
  return callFunction<{
    success: boolean;
    products: any[];
    grouped: Record<string, any[]>;
    translations: Record<string, string>;
  }>('ai-product-catalog', { action: 'getCatalog', category });
}

export async function getMyProducts() {
  return callFunction<{
    success: boolean;
    products: any[];
    translations: Record<string, string>;
  }>('ai-product-catalog', { action: 'getMyProducts' }, true);
}

export async function getProductDetail(productId: string) {
  return callFunction<{
    success: boolean;
    product: any;
    lessons: any[];
    hasAccess: boolean;
    progressPct: number;
    translations: Record<string, string>;
  }>('ai-product-catalog', { action: 'getProductDetail', product_id: productId }, true);
}

// ──── AI Onboarding Preferences ─────────────────────
export interface OnboardingPreferences {
  lang: string;
  goals: string[];
  cycle_phase: string;
  income_range: string;
  notifications: { push: boolean; email: boolean };
}

export async function aiOnboarding(params: OnboardingPreferences) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Authentication required');

  const { error } = await supabase
    .from('yayika_profiles')
    .upsert(
      { id: user.id, onboarding_preferences: params },
      { onConflict: 'id' }
    );
  if (error) throw error;
  return { success: true };
}

// ──── Onboarding ─────────────────────────────────────
export async function getOnboardingState(userId: string) {
  return callFunction<{
    state: {
      current_day: number;
      started_at: string;
      is_completed: boolean;
      total_xp_earned: number;
      completed_days: number;
      total_days: 7;
      days_data: { day: number; task_key: string; completed: boolean; xp_earned: number }[];
      current_task: any;
    } | null;
    showOnboarding: boolean;
  }>('ai-onboarding', { action: 'getState', user_id: userId });
}

export async function completeOnboardingDay(userId: string, dayNumber: number) {
  return callFunction<{
    ok: boolean;
    day: number;
    xp_earned: number;
    badge_key: string;
    completed_days: number;
    total_days: 7;
    is_all_done: boolean;
    next_day: number;
  }>('ai-onboarding', { action: 'completeDay', user_id: userId, day_number: dayNumber });
}

export async function skipOnboarding(userId: string) {
  return callFunction('ai-onboarding', { action: 'skip', user_id: userId });
}

// ──── Community ──────────────────────────────────────
export async function getCommunityFeed(categorySlug?: string, limit = 20, offset = 0) {
  return callFunction<{ posts: any[] }>(
    'ai-community', { action: 'getFeed', category_slug: categorySlug, limit, offset }, true
  );
}

export async function createPost(content: string, categorySlug = 'logros') {
  return callFunction<{ post_id: string }>(
    'ai-community', { action: 'createPost', content, category_slug: categorySlug }, true
  );
}

export async function toggleReaction(postId: string, reactionType = 'like') {
  return callFunction(
    'ai-community', { action: 'toggleReaction', post_id: postId, reaction_type: reactionType }, true
  );
}

export async function addComment(postId: string, content: string) {
  return callFunction<{ comment_id: string }>(
    'ai-community', { action: 'addComment', post_id: postId, content }, true
  );
}

export async function getCommunityNotifications() {
  return callFunction<{ notifications: any[]; unread_count: number }>(
    'ai-community', { action: 'getNotifications' }, true
  );
}

export async function getCommunityCategories() {
  return callFunction<{ categories: any[] }>(
    'ai-community', { action: 'getCategories' }, true
  );
}

export async function reportPost(postId: string, reason: string) {
  return callFunction<{ success: boolean }>(
    'ai-community', { action: 'reportPost', post_id: postId, reason }, true
  );
}

// ──── Direct Supabase Queries ────────────────────────

// Columnas de yayika_profiles que el rol `authenticated` puede leer.
// NO se puede usar select('*'): el SELECT esta concedido por COLUMNA, no sobre
// la tabla, asi que pedir * da 403 (42501). Quedan fuera a proposito email,
// current_cycle_day, cycle_length, is_banned, lang y legal_accepted_at, porque
// la politica de lectura es USING (true) para authenticated: concederlas aqui
// las abriria a cualquier usuaria con sesion, no solo a la dueña.
const PROFILE_COLUMNS =
  'id, user_id, full_name, city, country_code, currency_code, avatar_url, ' +
  'avatar_color, badge_showcase, prestige_level, onboarding_completed, ' +
  'notifications_enabled, created_at, updated_at';

export async function getProfile(userId: string) {
  const { data, error } = await supabase
    .from('yayika_profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', userId)
    .single();
  // PGRST116 = .single() no encontro ninguna fila. Que una usuaria todavia no
  // tenga perfil es un estado NORMAL (recien registrada), no un error: antes
  // esto lanzaba y rompia la pantalla. Se devuelve null y que decida quien
  // llame. Mismo criterio que getBudget y getAffiliate en este archivo.
  if (error && error.code !== 'PGRST116') throw error;
  return data ?? null;
}

export async function getProgress(userId: string) {
  const { data, error } = await supabase
    .from('yayika_progress')
    .select('*')
    .eq('user_id', userId)
    .single();
  // Igual que getProfile: sin filas todavia no es un error.
  if (error && error.code !== 'PGRST116') throw error;
  return data ?? null;
}

export async function getCycleLog(userId: string, limit = 28) {
  const { data, error } = await supabase
    .from('yayika_cycle_log')
    .select('*')
    .eq('user_id', userId)
    .order('logged_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data;
}

export async function upsertCycleLog(userId: string, logDate: string, entry: Record<string, any>) {
  await requireHealthConsent();
  const { data: existing } = await supabase
    .from('yayika_cycle_log')
    .select('id')
    .eq('user_id', userId)
    .gte('logged_at', `${logDate}T00:00:00`)
    .lt('logged_at', `${logDate}T23:59:59`)
    .limit(1)
    .maybeSingle();

  if (existing) {
    const { data, error } = await supabase
      .from('yayika_cycle_log')
      .update(entry)
      .eq('id', existing.id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  const { data, error } = await supabase
    .from('yayika_cycle_log')
    .insert({ user_id: userId, logged_at: `${logDate}T12:00:00`, ...entry })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function getTransactions(userId: string, limit = 50) {
  const { data, error } = await supabase
    .from('yayika_transactions')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data;
}

export async function addTransaction(userId: string, tx: { type: string; amount: number; category?: string; description?: string; date: string }) {
  const { data, error } = await supabase
    .from('yayika_transactions')
    .insert({ user_id: userId, ...tx })
    .select()
    .single();
  if (error) throw error;
  return data;
}

// El presupuesto de yayika_budget es POR MES: la tabla tiene month_key NOT NULL y su
// unico indice unico es (user_id, month_key). La app nunca enviaba month_key, asi que
// el upsert moria SIEMPRE con 42P10 ("no unique or exclusion constraint matching the
// ON CONFLICT specification") y el ingreso NO se guardaba nunca, para ninguna usuaria.
// Medido contra produccion el 2026-12-25; ver el PR para las tres pruebas.
//
// Misma convencion que la web (yayika/js/financial-tracker.js, que si lo hacia bien):
// YYYY-MM sacado de toISOString, es decir en UTC. Se respeta a proposito aunque UTC
// pueda adelantar el cambio de mes unas horas, porque web y app comparten esta tabla:
// si cada una calculara el mes a su manera, la misma usuaria veria dos presupuestos.
export function currentMonthKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

export async function getBudget(userId: string, monthKey: string = currentMonthKey()) {
  // maybeSingle y no single: sin fila devuelve null en vez de un PGRST116 que habia
  // que ir filtrando a mano. Antes, ademas, esto no filtraba por mes, asi que en cuanto
  // la usuaria tenia DOS meses el select devolvia 406 y la pantalla se quedaba vacia.
  const { data, error } = await supabase
    .from('yayika_budget')
    .select('*')
    .eq('user_id', userId)
    .eq('month_key', monthKey)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function saveBudget(
  userId: string,
  monthlyIncome: number,
  monthKey: string = currentMonthKey()
) {
  const { data, error } = await supabase
    .from('yayika_budget')
    .upsert(
      {
        user_id: userId,
        month_key: monthKey,
        monthly_income: monthlyIncome,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,month_key' }
    )
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteTransaction(userId: string, transactionId: string) {
  const { error } = await supabase
    .from('yayika_transactions')
    .delete()
    .eq('id', transactionId)
    .eq('user_id', userId);
  if (error) throw error;
}

export async function getXpEvents(userId: string, limit = 50) {
  const { data, error } = await supabase
    .from('yayika_xp_events')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data;
}

export async function addXpEvent(userId: string, eventType: string, xpAmount: number) {
  const { data, error } = await supabase
    .from('yayika_xp_events')
    .insert({ user_id: userId, event_type: eventType, xp_amount: xpAmount })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function markLessonComplete(userId: string, lessonId: string) {
  const { data, error } = await supabase
    .from('yayika_user_lesson_progress')
    .upsert(
      { user_id: userId, lesson_id: lessonId, completed: true, completed_at: new Date().toISOString() },
      { onConflict: 'user_id,lesson_id' }
    )
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function getLessonProgress(userId: string, moduleId?: string) {
  let query = supabase
    .from('yayika_user_lesson_progress')
    .select('lesson_id, completed, completed_at')
    .eq('user_id', userId);
  if (moduleId) {
    query = query.like('lesson_id', `module_${moduleId}_lesson_%`);
  }
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

export async function getCheckins(userId: string) {
  const { data, error } = await supabase
    .from('yayika_cycle_log')
    .select('id, mood, energy, notes, logged_at')
    .eq('user_id', userId)
    .order('logged_at', { ascending: false })
    .limit(30);
  if (error) throw error;
  return data;
}

export async function addCheckin(userId: string, type = 'daily', mood?: number, energy?: number, notes?: string) {
  void type;
  await requireHealthConsent();
  const { data, error } = await supabase
    .from('yayika_cycle_log')
    .insert({ user_id: userId, mood, energy, notes, logged_at: new Date().toISOString() })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function getDailyMood(userId: string) {
  const today = new Date().toISOString().split('T')[0];
  const { data, error } = await supabase
    .from('yayika_cycle_log')
    .select('mood')
    .eq('user_id', userId)
    .gte('logged_at', `${today}T00:00:00`)
    .lte('logged_at', `${today}T23:59:59`)
    .not('mood', 'is', null)
    .limit(1)
    .maybeSingle();
  if (error && error.code !== 'PGRST116') throw error;
  return data;
}

export async function upsertDailyMood(userId: string, mood: Record<string, any>) {
  await requireHealthConsent();
  const today = new Date().toISOString().split('T')[0];
  const { data: existing } = await supabase
    .from('yayika_cycle_log')
    .select('id')
    .eq('user_id', userId)
    .gte('logged_at', `${today}T00:00:00`)
    .lte('logged_at', `${today}T23:59:59`)
    .limit(1)
    .maybeSingle();

  if (existing) {
    const { data, error } = await supabase
      .from('yayika_cycle_log')
      .update(mood)
      .eq('id', existing.id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  const { data, error } = await supabase
    .from('yayika_cycle_log')
    .insert({ user_id: userId, logged_at: new Date().toISOString(), ...mood })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function getSubscriptions(userId: string) {
  const { data, error } = await supabase
    .from('yayika_subscriptions')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) throw error;
  return data?.[0] ?? null;
}

export async function getAffiliate(userId: string) {
  const { data, error } = await supabase
    .from('yayika_profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', userId)
    .single();
  if (error && error.code !== 'PGRST116') throw error;
  return data;
}

// ──── Affiliate: Gana con Yayika ─────────────────────
export interface GanaConYayikaResponse {
  success: boolean;
  dashboard: {
    earnings: {
      total: number;
      pending: number;
      available: number;
      paidOut: number;
      referrals: number;
      mentoring: number;
    };
    stats: {
      referralsCount: number;
      mentoringSessions: number;
    };
    recent: {
      id: string;
      date: string;
      amount: number;
      status: 'paid' | 'pending';
    }[];
    referralCode: string;
    roi: number;
    region: {
      country: string;
      currency: string;
      tier: string;
      city?: string;
    };
    translations: Record<string, string>;
  };
}

export async function aiGanaConYayika(params: { lang: string }) {
  return callFunction<GanaConYayikaResponse>(
    'ai-gana-con-yayika', { action: 'getDashboard', lang: params.lang }, true
  );
}

// ──── Affiliate: Share & Earn ────────────────────────
export interface ShareEarnResponse {
  stats: {
    total_shares: number;
    total_views: number;
    total_clicks: number;
    total_conversions: number;
    referral_signups: number;
    share_streak: number;
    best_share_streak: number;
    xp_earned: number;
    recent_cards: any[];
  };
}

export async function aiShareEarn(params: { lang: string }) {
  return callFunction<ShareEarnResponse>(
    'ai-share-earn', { action: 'getStats', lang: params.lang }, true
  );
}

// ──── Rankings ────────────────────────────────────────
export interface RankingEntry {
  user_id: string;
  full_name: string;
  xp_total: number;
  level: number;
  rank: number;
}

export async function getRankings(limit = 20) {
  const { data: progressRows, error: progressErr } = await supabase
    .from('yayika_progress')
    .select('user_id, xp_total')
    .order('xp_total', { ascending: false })
    .limit(limit);
  if (progressErr) throw progressErr;

  const userIds = (progressRows ?? []).map((r) => r.user_id);
  if (userIds.length === 0) return { rankings: [] as RankingEntry[], total: 0 };

  const { data: profileRows } = await supabase
    .from('yayika_profiles')
    .select('id, full_name')
    .in('id', userIds);

  const profileMap = new Map<string, string>();
  (profileRows ?? []).forEach((p) => profileMap.set(p.id, p.full_name || 'Guerrera'));

  const rankings: RankingEntry[] = (progressRows ?? []).map((row, i) => ({
    user_id: row.user_id,
    full_name: profileMap.get(row.user_id) || 'Guerrera',
    xp_total: row.xp_total ?? 0,
    level: Math.floor((row.xp_total ?? 0) / 100) + 1,
    rank: i + 1,
  }));

  return { rankings, total: progressRows?.length ?? 0 };
}

// ──── Community Circles ──────────────────────────────

export interface Circle {
  id: string;
  name: string;
  description: string;
  emoji: string;
  category: string;
  creator_id: string;
  max_members: number;
  is_private: boolean;
  cover_url: string | null;
  created_at: string;
  member_count?: number;
  is_member?: boolean;
  user_role?: string;
}

export interface CircleMessage {
  id: string;
  circle_id: string;
  user_id: string;
  content: string;
  message_type: string;
  reply_to: string | null;
  edited: boolean;
  created_at: string;
  sender_name?: string;
  sender_avatar?: string;
}

export async function getCircles(category?: string): Promise<Circle[]> {
  let query = supabase
    .from('yayika_circles')
    .select('*')
    .order('created_at', { ascending: false });
  if (category && category !== 'all') {
    query = query.eq('category', category);
  }
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function getMyCircles(): Promise<Circle[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  const { data: memberships, error: mError } = await supabase
    .from('yayika_circle_members')
    .select('circle_id, role')
    .eq('user_id', user.id)
    .eq('status', 'active');
  if (mError) throw mError;
  if (!memberships?.length) return [];
  const { data, error } = await supabase
    .from('yayika_circles')
    .select('*')
    .in('id', memberships.map(m => m.circle_id));
  if (error) throw error;
  return (data || []).map(c => {
    const membership = memberships.find(m => m.circle_id === c.id);
    return { ...c, is_member: true, user_role: membership?.role };
  });
}

export async function getCircle(circleId: string): Promise<Circle> {
  const { data, error } = await supabase
    .from('yayika_circles')
    .select('*')
    .eq('id', circleId)
    .single();
  if (error) throw error;
  return data;
}

export async function createCircle(circle: { name: string; description?: string; emoji?: string; category?: string; max_members?: number; is_private?: boolean }): Promise<Circle> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');
  const { data, error } = await supabase
    .from('yayika_circles')
    .insert({ ...circle, creator_id: user.id })
    .select()
    .single();
  if (error) throw error;
  // Auto-join as admin
  await supabase
    .from('yayika_circle_members')
    .insert({ circle_id: data.id, user_id: user.id, role: 'admin', status: 'active' });
  return data;
}

export async function joinCircle(circleId: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');
  const { error } = await supabase
    .from('yayika_circle_members')
    .insert({ circle_id: circleId, user_id: user.id, role: 'member', status: 'active' });
  if (error) throw error;
}

export async function leaveCircle(circleId: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  const { error } = await supabase
    .from('yayika_circle_members')
    .delete()
    .eq('circle_id', circleId)
    .eq('user_id', user.id);
  if (error) throw error;
}

export async function getCircleMembers(circleId: string) {
  const { data, error } = await supabase
    .from('yayika_circle_members')
    .select('*')
    .eq('circle_id', circleId)
    .eq('status', 'active');
  if (error) throw error;
  // auth.users no se puede leer desde la app: nombre y avatar salen del perfil.
  const ids = (data || []).map((m: any) => m.user_id);
  if (!ids.length) return [];
  const { data: perfiles } = await supabase
    .from('yayika_profiles')
    .select('id, full_name, avatar_url, avatar_color')
    .in('id', ids);
  const porId: Record<string, any> = {};
  (perfiles || []).forEach((p: any) => { porId[p.id] = p; });
  return (data || []).map((m: any) => ({ ...m, profile: porId[m.user_id] || null }));
}

// En produccion el texto de yayika_circle_messages vive en la columna
// `message` (la web ya la usaba). La app lo expone como `content`.
export function toCircleMessage(row: any): CircleMessage {
  return { ...row, content: row?.message ?? row?.content ?? '' };
}

export async function getCircleMessages(circleId: string, limit = 50): Promise<CircleMessage[]> {
  const { data, error } = await supabase
    .from('yayika_circle_messages')
    .select('*')
    .eq('circle_id', circleId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data || []).map(toCircleMessage).reverse();
}

export async function sendCircleMessage(circleId: string, content: string, replyTo?: string): Promise<CircleMessage> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');
  const { data, error } = await supabase
    .from('yayika_circle_messages')
    .insert({
      circle_id: circleId,
      user_id: user.id,
      message: content,
      reply_to: replyTo || null,
    })
    .select()
    .single();
  if (error) throw error;
  return toCircleMessage(data);
}

export async function deleteCircleMessage(messageId: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  const { error } = await supabase
    .from('yayika_circle_messages')
    .delete()
    .eq('id', messageId)
    .eq('user_id', user.id);
  if (error) throw error;
}

export async function inviteToCircle(circleId: string, email: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');
  const { error } = await supabase
    .from('yayika_circle_invites')
    .insert({
      circle_id: circleId,
      invited_by: user.id,
      email,
    });
  if (error) throw error;
}

export async function getCircleInvites(circleId: string) {
  const { data, error } = await supabase
    .from('yayika_circle_invites')
    .select('*')
    .eq('circle_id', circleId)
    .eq('status', 'pending');
  if (error) throw error;
  return data || [];
}

export function subscribeToCircleMessages(circleId: string, callback: (msg: CircleMessage) => void) {
  return supabase
    .channel(`circle:${circleId}`)
    .on('postgres_changes', {
      event: 'INSERT',
      schema: 'public',
      table: 'yayika_circle_messages',
      filter: `circle_id=eq.${circleId}`,
    }, (payload) => {
      callback(toCircleMessage(payload.new));
    })
    .subscribe();
}
