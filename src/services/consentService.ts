// ============================================================
// Permisos separados (aviso de privacidad v3.0), igual que js/consent.js de la
// web: salud, ia, finanzas, marketing en yayika_consents (migracion 024).
// Las funciones ai-* responden 403 consent_required sin el permiso; aqui se le
// pregunta a la usuaria con un aviso nativo y, si acepta, se reintenta.
// ============================================================
import { Alert } from 'react-native';
import { supabase } from '../config/supabase';
import { getSavedLanguage, Language } from '../config/i18n';

export type Purpose = 'salud' | 'ia' | 'finanzas' | 'marketing';
const VERSION = '3.0';

const T: Record<Language, Record<string, string>> = {
  "es": {
    "error": "No pude guardar tus permisos. Intenta de nuevo.",
    "salud_t": "Datos de salud",
    "salud_d": "Guardar tu ciclo, síntomas y estado de ánimo para darte tu calendario y tus fases.",
    "ia_t": "Asistente con IA",
    "ia_d": "Mandar tus mensajes y, si diste el permiso de salud, tu fase del ciclo a nuestro proveedor de IA (Groq u OpenAI) para responderte. No se usan para entrenar modelos.",
    "finanzas_t": "Finanzas con IA",
    "finanzas_d": "Usar tus ingresos y gastos para los consejos de dinero personalizados.",
    "marketing_t": "Promociones",
    "marketing_d": "Recibir correos y avisos con novedades y ofertas.",
    "accept": "Guardar",
    "cancel": "Ahora no",
    "need_ia": "Para hablar con Laura con IA necesito tu permiso de \"Asistente con IA\". Mientras, te respondo con consejos generales.",
    "need_salud": "Para guardar tu ciclo y tu ánimo necesito tu permiso de \"Datos de salud\".",
    "title": "Tus permisos",
    "allow": "Permitir"
  },
  "en": {
    "error": "I couldn't save your permissions. Please try again.",
    "salud_t": "Health data",
    "salud_d": "Store your cycle, symptoms and mood to build your calendar and phases.",
    "ia_t": "AI assistant",
    "ia_d": "Send your messages and, if you allowed health data, your cycle phase to our AI provider (Groq or OpenAI) to answer you. They are not used to train models.",
    "finanzas_t": "AI finance",
    "finanzas_d": "Use your income and expenses for personalized money tips.",
    "marketing_t": "Promotions",
    "marketing_d": "Receive emails and notices with news and offers.",
    "accept": "Save",
    "cancel": "Not now",
    "need_ia": "To chat with Laura using AI I need your \"AI assistant\" permission. Meanwhile, here are some general tips.",
    "need_salud": "To save your cycle and mood I need your \"Health data\" permission.",
    "title": "Your permissions",
    "allow": "Allow"
  },
  "pt": {
    "error": "Não consegui salvar suas permissões. Tente de novo.",
    "salud_t": "Dados de saúde",
    "salud_d": "Guardar seu ciclo, sintomas e humor para montar seu calendário e suas fases.",
    "ia_t": "Assistente com IA",
    "ia_d": "Enviar suas mensagens e, se você permitiu os dados de saúde, sua fase do ciclo ao nosso provedor de IA (Groq ou OpenAI) para te responder. Não são usados para treinar modelos.",
    "finanzas_t": "Finanças com IA",
    "finanzas_d": "Usar suas receitas e despesas para dicas de dinheiro personalizadas.",
    "marketing_t": "Promoções",
    "marketing_d": "Receber e-mails e avisos com novidades e ofertas.",
    "accept": "Salvar",
    "cancel": "Agora não",
    "need_ia": "Para conversar com a Laura usando IA, preciso da sua permissão de \"Assistente com IA\". Enquanto isso, aqui vão dicas gerais.",
    "need_salud": "Para guardar seu ciclo e seu humor, preciso da sua permissão de \"Dados de saúde\".",
    "title": "Suas permissões",
    "allow": "Permitir"
  },
  "fr": {
    "error": "Je n'ai pas pu enregistrer tes autorisations. Réessaie.",
    "salud_t": "Données de santé",
    "salud_d": "Enregistrer ton cycle, tes symptômes et ton humeur pour ton calendrier et tes phases.",
    "ia_t": "Assistante IA",
    "ia_d": "Envoyer tes messages et, si tu as autorisé les données de santé, ta phase du cycle à notre fournisseur d'IA (Groq ou OpenAI) pour te répondre. Ils ne servent pas à entraîner des modèles.",
    "finanzas_t": "Finances avec IA",
    "finanzas_d": "Utiliser tes revenus et dépenses pour des conseils d'argent personnalisés.",
    "marketing_t": "Promotions",
    "marketing_d": "Recevoir des e-mails et des avis avec nouveautés et offres.",
    "accept": "Enregistrer",
    "cancel": "Pas maintenant",
    "need_ia": "Pour parler avec Laura grâce à l'IA, j'ai besoin de ton autorisation « Assistante IA ». En attendant, voici des conseils généraux.",
    "need_salud": "Pour enregistrer ton cycle et ton humeur, j'ai besoin de ton autorisation « Données de santé ».",
    "title": "Tes autorisations",
    "allow": "Autoriser"
  },
  "de": {
    "error": "Ich konnte deine Einwilligungen nicht speichern. Bitte versuch es noch einmal.",
    "salud_t": "Gesundheitsdaten",
    "salud_d": "Deinen Zyklus, Symptome und deine Stimmung speichern, um deinen Kalender und deine Phasen zu erstellen.",
    "ia_t": "KI-Assistentin",
    "ia_d": "Deine Nachrichten und, wenn du Gesundheitsdaten erlaubt hast, deine Zyklusphase an unseren KI-Anbieter (Groq oder OpenAI) senden, um dir zu antworten. Sie werden nicht zum Training von Modellen genutzt.",
    "finanzas_t": "Finanzen mit KI",
    "finanzas_d": "Deine Einnahmen und Ausgaben für persönliche Geldtipps nutzen.",
    "marketing_t": "Werbung",
    "marketing_d": "E-Mails und Hinweise mit Neuigkeiten und Angeboten erhalten.",
    "accept": "Speichern",
    "cancel": "Jetzt nicht",
    "need_ia": "Um mit Laura per KI zu chatten, brauche ich deine Einwilligung „KI-Assistentin“. Bis dahin hier allgemeine Tipps.",
    "need_salud": "Um deinen Zyklus und deine Stimmung zu speichern, brauche ich deine Einwilligung „Gesundheitsdaten“.",
    "title": "Deine Einwilligungen",
    "allow": "Erlauben"
  }
};

let cache: { userId: string; granted: Record<string, boolean> } | null = null;

async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user?.id ?? null;
}

export async function loadConsents(force = false): Promise<Record<string, boolean>> {
  const uid = await currentUserId();
  if (!uid) return {};
  if (!force && cache && cache.userId === uid) return cache.granted;
  const { data, error } = await supabase.from('yayika_consents').select('purpose, granted').eq('user_id', uid);
  const granted: Record<string, boolean> = {};
  if (!error) for (const r of data ?? []) granted[r.purpose] = !!r.granted;
  cache = { userId: uid, granted };
  return granted;
}

export async function hasConsent(p: Purpose): Promise<boolean> {
  return !!(await loadConsents())[p];
}

export async function setConsents(changes: Partial<Record<Purpose, boolean>>): Promise<boolean> {
  const uid = await currentUserId();
  if (!uid) return false;
  const rows = Object.entries(changes).map(([purpose, g]) => ({
    user_id: uid, purpose, granted: !!g, version: VERSION, source: 'app',
  }));
  const { error } = await supabase.from('yayika_consents').upsert(rows, { onConflict: 'user_id,purpose' });
  if (error) return false;
  const granted = { ...(await loadConsents()) };
  for (const [p, g] of Object.entries(changes)) granted[p] = !!g;
  cache = { userId: uid, granted };
  return true;
}

export function consentLabel(lang: Language, key: string): string {
  return (T[lang] || T.es)[key] || T.es[key] || key;
}

export async function consentText(key: string): Promise<string> {
  const lang = await getSavedLanguage();
  return (T[lang] || T.es)[key] || T.es[key] || key;
}

/** Pregunta con un aviso nativo los permisos que falten. Nada viene marcado:
 *  solo cuenta si la usuaria toca Permitir. */
export async function ensureConsent(purposes: Purpose[], interactive = true): Promise<boolean> {
  const granted = await loadConsents();
  const missing = purposes.filter((p) => !granted[p]);
  if (!missing.length) return true;
  if (!interactive || !(await currentUserId())) return false;
  const lang = await getSavedLanguage();
  const tx = T[lang] || T.es;
  const body = missing.map((p) => `• ${tx[p + '_t']}: ${tx[p + '_d']}`).join('\n\n');
  const yes = await new Promise<boolean>((resolve) => {
    Alert.alert(tx.title, body, [
      { text: tx.cancel, style: 'cancel', onPress: () => resolve(false) },
      { text: tx.allow, onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
  if (!yes) return false;
  const changes: Partial<Record<Purpose, boolean>> = {};
  for (const p of missing) changes[p] = true;
  return setConsents(changes);
}

export class ConsentRequiredError extends Error {
  yayikaConsent = true;
  purposes: Purpose[];
  constructor(message: string, purposes: Purpose[]) { super(message); this.purposes = purposes; }
}

export function clearConsentCache() { cache = null; }
