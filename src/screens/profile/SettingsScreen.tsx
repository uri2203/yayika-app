import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Switch, Alert, ActivityIndicator, Modal, Share } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Updates from 'expo-updates';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useNotifications } from '../../contexts/NotificationsContext';
import { Language } from '../../config/i18n';
import { typography, spacing, borderRadius } from '../../config/theme';
import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from '../../config/supabase';
import Card from '../../components/Card';
import { loadConsents, setConsents, consentLabel, Purpose } from '../../services/consentService';

const LANGUAGES: { key: Language; label: string }[] = [
  { key: 'es', label: 'Español' },
  { key: 'en', label: 'English' },
  { key: 'pt', label: 'Português' },
  { key: 'fr', label: 'Français' },
  { key: 'de', label: 'Deutsch' },
];

export default function SettingsScreen({ navigation }: any) {
  const { user, profile } = useAuth();
  const { isDark, toggleTheme, currentColors } = useTheme();
  const { lang, setLanguage, t } = useLanguage();
  const { expoPushToken, hasPermission, sendSmartPush } = useNotifications();
  const colors = currentColors;

  const [displayName, setDisplayName] = useState(profile?.full_name || user?.user_metadata?.name || '');
  const [countryCode, setCountryCode] = useState(profile?.country_code || '');
  const [city, setCity] = useState(profile?.city || '');
  const [currency, setCurrency] = useState(profile?.currency_code || '');
  const [pushEnabled, setPushEnabled] = useState(true);
  const [emailDigest, setEmailDigest] = useState(true);
  const [showLanguageModal, setShowLanguageModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [consents, setConsentState] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (user) loadConsents(true).then(setConsentState).catch(() => {});
  }, [user]);

  const toggleConsent = async (p: Purpose, value: boolean) => {
    const prev = consents;
    setConsentState({ ...consents, [p]: value });
    const ok = await setConsents({ [p]: value });
    if (!ok) {
      setConsentState(prev);
      Alert.alert(t('common_error'), consentLabel(lang, 'error'));
    }
  };

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.full_name || '');
      setCountryCode(profile.country_code || '');
      setCity(profile.city || '');
      setCurrency(profile.currency_code || '');
    }
  }, [profile]);

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    try {
      const { error } = await supabase
        .from('yayika_profiles')
        .upsert({
          id: user.id,
          full_name: displayName.trim(),
          country_code: countryCode.trim().toUpperCase(),
          city: city.trim(),
          currency_code: currency.trim().toUpperCase(),
          notifications_enabled: pushEnabled,
        }, { onConflict: 'id' });
      if (error) throw error;
      Alert.alert(t('common_success') , t('profile_settings') + ' ✓');
    } catch (err: any) {
      Alert.alert(t('common_error'), err.message || t('common_error'));
    } finally {
      setSaving(false);
    }
  };

  // Derecho de acceso: descarga en JSON todo lo que Yayika guarda de ella y
  // lo abre en el menu de compartir (guardar en Archivos, mandar por correo...).
  const [exporting, setExporting] = useState(false);
  const handleExportData = async () => {
    setExporting(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) return;
      const res = await fetch(`${SUPABASE_URL}/functions/v1/data-export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
        body: '{}',
      });
      if (!res.ok && res.status !== 207) throw new Error('export_failed');
      const text = await res.text();
      await Share.share({ title: t('export_data_title'), message: text });
    } catch {
      Alert.alert(t('common_error'), t('export_data_error'));
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      t('delete_account_confirm_title'),
      t('delete_account_confirm_msg'),
      [
        { text: t('common_cancel'), style: 'cancel' },
        {
          text: t('delete_account_button'),
          style: 'destructive',
          onPress: async () => {
            try {
              const { data: sessionData } = await supabase.auth.getSession();
              const token = sessionData?.session?.access_token;
              if (!token) return;
              const res = await fetch(`${SUPABASE_URL}/functions/v1/account-deletion`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  apikey: SUPABASE_ANON_KEY,
                  Authorization: `Bearer ${token}`,
                },
                body: '{}',
              });
              if (!res.ok) throw new Error('delete_failed');
              await supabase.auth.signOut();
            } catch {
              Alert.alert(t('common_error'), t('delete_account_error'));
            }
          },
        },
      ]
    );
  };

  const styles = StyleSheet.create({
    container: { flex: 1 },
    scrollContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: spacing.md,
    },
    backButton: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
    headerTitle: { fontSize: typography.sizes.xl, fontWeight: typography.weights.bold },
    sectionCard: { marginBottom: spacing.md },
    sectionTitle: {
      fontSize: typography.sizes.sm,
      fontWeight: typography.weights.semibold,
      textTransform: 'uppercase',
      letterSpacing: 1,
      marginBottom: spacing.md,
    },
    label: {
      fontSize: typography.sizes.sm,
      fontWeight: typography.weights.medium,
      marginBottom: spacing.xs,
      marginTop: spacing.sm,
    },
    input: {
      borderWidth: 1,
      borderRadius: borderRadius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 4,
      fontSize: typography.sizes.md,
      marginBottom: spacing.sm,
    },
    menuItem: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: spacing.md,
      borderBottomWidth: 1,
    },
    menuLeft: { flexDirection: 'row', alignItems: 'center' },
    menuText: { fontSize: typography.sizes.md, marginLeft: spacing.md },
    menuRight: { flexDirection: 'row', alignItems: 'center' },
    menuValue: { fontSize: typography.sizes.md, marginRight: spacing.xs },
    saveButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.md,
      borderRadius: borderRadius.md,
      marginBottom: spacing.md,
    },
    saveButtonText: { fontSize: typography.sizes.md, fontWeight: typography.weights.semibold, marginLeft: spacing.sm },
    languageOverlay: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      alignItems: 'center',
      padding: spacing.lg,
    },
    languageModal: { width: '100%', maxWidth: 400, borderRadius: borderRadius.lg, padding: spacing.lg },
    languageModalTitle: {
      fontSize: typography.sizes.xl,
      fontWeight: typography.weights.bold,
      marginBottom: spacing.lg,
      textAlign: 'center',
    },
    languageOption: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.md,
      borderRadius: borderRadius.md,
      marginBottom: spacing.sm,
    },
    languageOptionText: { fontSize: typography.sizes.md },
    languageModalClose: {
      marginTop: spacing.md,
      paddingVertical: spacing.md,
      borderRadius: borderRadius.md,
      borderWidth: 1,
      alignItems: 'center',
    },
    languageModalCloseText: { fontSize: typography.sizes.md, fontWeight: typography.weights.semibold },
  });

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: colors.text }]}>{t('profile_settings')}</Text>
          <View style={styles.backButton} />
        </View>

        <Card style={styles.sectionCard}>
          <Text style={[styles.sectionTitle, { color: colors.subtleText }]}>{t('common_edit')} {t('nav_profile')}</Text>

          <Text style={[styles.label, { color: colors.subtleText }]}>{t('auth_name')}</Text>
          <TextInput
            style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.white }]}
            value={displayName}
            onChangeText={setDisplayName}
            placeholder={t('auth_name_placeholder')}
            placeholderTextColor={colors.subtleText}
          />

          <Text style={[styles.label, { color: colors.subtleText }]}>{t('settings_country_code')}</Text>
          <TextInput
            style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.white }]}
            value={countryCode}
            onChangeText={(text) => setCountryCode(text.toUpperCase().slice(0, 2))}
            placeholder="MX"
            placeholderTextColor={colors.subtleText}
            maxLength={2}
            autoCapitalize="characters"
          />

          <Text style={[styles.label, { color: colors.subtleText }]}>{t('settings_city')}</Text>
          <TextInput
            style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.white }]}
            value={city}
            onChangeText={setCity}
            placeholder={t('settings_city_placeholder') || 'Ciudad de México'}
            placeholderTextColor={colors.subtleText}
          />

          <Text style={[styles.label, { color: colors.subtleText }]}>{t('home_balance')}</Text>
          <TextInput
            style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.white }]}
            value={currency}
            onChangeText={(text) => setCurrency(text.toUpperCase().slice(0, 3))}
            placeholder="MXN"
            placeholderTextColor={colors.subtleText}
            maxLength={3}
            autoCapitalize="characters"
          />
        </Card>

        <Card style={styles.sectionCard}>
          <Text style={[styles.sectionTitle, { color: colors.subtleText }]}>{t('profile_language')}</Text>

          <TouchableOpacity style={[styles.menuItem, { borderBottomColor: colors.border }]} onPress={() => setShowLanguageModal(true)}>
            <View style={styles.menuLeft}>
              <Ionicons name="language-outline" size={22} color={colors.primary} />
              <Text style={[styles.menuText, { color: colors.text }]}>{t('profile_language')}</Text>
            </View>
            <View style={styles.menuRight}>
              <Text style={[styles.menuValue, { color: colors.subtleText }]}>{LANGUAGES.find(l => l.key === lang)?.label }</Text>
              <Ionicons name="chevron-forward" size={20} color={colors.subtleText} />
            </View>
          </TouchableOpacity>
        </Card>

        <Card style={styles.sectionCard}>
          <Text style={[styles.sectionTitle, { color: colors.subtleText }]}>{t('settings_appearance') }</Text>

          <View style={[styles.menuItem, { borderBottomWidth: 0 }]}>
            <View style={styles.menuLeft}>
              <Ionicons name={isDark ? 'moon' : 'sunny'} size={22} color={colors.primary} />
              <Text style={[styles.menuText, { color: colors.text }]}>{t('settings_dark_mode') }</Text>
            </View>
            <Switch
              value={isDark}
              onValueChange={toggleTheme}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.white}
            />
          </View>
        </Card>

        <Card style={styles.sectionCard}>
          <Text style={[styles.sectionTitle, { color: colors.subtleText }]}>{t('onboard_notif_title')}</Text>

          <View style={[styles.menuItem, { borderBottomColor: colors.border }]}>
            <View style={styles.menuLeft}>
              <Ionicons name="notifications-outline" size={22} color={colors.primary} />
              <Text style={[styles.menuText, { color: colors.text }]}>{t('onboard_notif_push')}</Text>
              {!hasPermission && (
                <Text style={{ color: colors.error, fontSize: 11, marginLeft: 8 }}>
                  {t('common_error')}
                </Text>
              )}
            </View>
            <Switch
              value={pushEnabled && hasPermission}
              onValueChange={(v) => {
                setPushEnabled(v);
                if (v) sendSmartPush().catch(() => {});
              }}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.white}
            />
          </View>

          <View style={[styles.menuItem, { borderBottomWidth: 0 }]}>
            <View style={styles.menuLeft}>
              <Ionicons name="mail-outline" size={22} color={colors.primary} />
              <Text style={[styles.menuText, { color: colors.text }]}>{t('onboard_notif_email')}</Text>
            </View>
            <Switch
              value={emailDigest}
              onValueChange={setEmailDigest}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.white}
            />
          </View>
        </Card>

        <TouchableOpacity
          style={[styles.saveButton, { backgroundColor: colors.primary }]}
          onPress={handleSave}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator color={colors.white} size="small" />
          ) : (
            <>
              <Ionicons name="checkmark-circle-outline" size={20} color={colors.white} />
              <Text style={[styles.saveButtonText, { color: colors.white }]}>{t('common_save')}</Text>
            </>
          )}
        </TouchableOpacity>

        <Card style={styles.sectionCard}>
          <Text style={[styles.sectionTitle, { color: colors.subtleText }]}>{t('settings_app') || 'App'}</Text>

          <TouchableOpacity
            style={[styles.saveButton, { backgroundColor: colors.primary, marginTop: spacing.sm }]}
            onPress={async () => {
              try {
                const update = await Updates.checkForUpdateAsync();
                if (update.isAvailable) {
                  await Updates.fetchUpdateAsync();
                  await Updates.reloadAsync();
                } else {
                  Alert.alert('Yayika', t('update_none_msg') || 'La app está actualizada.');
                }
              } catch (e) {
                Alert.alert('Yayika', t('update_error') || 'Cierra la app y vuelve a abrirla.');
              }
            }}
          >
            <Ionicons name="refresh" size={20} color={colors.white} />
            <Text style={[styles.saveButtonText, { color: colors.white }]}>{t('settings_reload') || 'Recargar app'}</Text>
          </TouchableOpacity>
        </Card>

        <Card style={styles.sectionCard}>
          <Text style={[styles.sectionTitle, { color: colors.subtleText }]}>{consentLabel(lang, 'title')}</Text>
          {(['salud', 'ia', 'finanzas', 'marketing'] as Purpose[]).map((p, i, arr) => (
            <View key={p} style={[styles.menuItem, i === arr.length - 1 ? { borderBottomWidth: 0 } : null]}>
              <View style={[styles.menuLeft, { flex: 1, paddingRight: spacing.sm }]}>
                <Ionicons name={p === 'salud' ? 'heart-outline' : p === 'ia' ? 'sparkles-outline' : p === 'finanzas' ? 'wallet-outline' : 'mail-outline'} size={22} color={colors.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.menuText, { color: colors.text }]}>{consentLabel(lang, p + '_t')}</Text>
                  <Text style={{ color: colors.subtleText, fontSize: typography.sizes.sm }}>{consentLabel(lang, p + '_d')}</Text>
                </View>
              </View>
              <Switch
                value={!!consents[p]}
                onValueChange={(v) => { void toggleConsent(p, v); }}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor={colors.white}
              />
            </View>
          ))}
        </Card>

        <Card style={styles.sectionCard}>
          <Text style={[styles.sectionTitle, { color: colors.subtleText }]}>{t('export_data_title')}</Text>
          <Text style={{ color: colors.subtleText, fontSize: typography.sizes.sm, marginBottom: spacing.sm }}>
            {t('export_data_desc')}
          </Text>
          <TouchableOpacity
            style={[styles.saveButton, { backgroundColor: colors.primary, marginTop: spacing.sm, marginBottom: spacing.lg }]}
            onPress={handleExportData}
            disabled={exporting}
          >
            {exporting ? <ActivityIndicator color={colors.white} /> : <Ionicons name="download-outline" size={20} color={colors.white} />}
            <Text style={[styles.saveButtonText, { color: colors.white }]}>{t('export_data_button')}</Text>
          </TouchableOpacity>
          <Text style={[styles.sectionTitle, { color: colors.subtleText }]}>{t('settings_danger')}</Text>
          <Text style={{ color: colors.subtleText, fontSize: typography.sizes.sm, marginBottom: spacing.sm }}>
            {t('delete_account_desc')}
          </Text>
          <TouchableOpacity
            style={[styles.saveButton, { backgroundColor: colors.error, marginTop: spacing.sm }]}
            onPress={handleDeleteAccount}
          >
            <Ionicons name="trash-outline" size={20} color={colors.white} />
            <Text style={[styles.saveButtonText, { color: colors.white }]}>{t('delete_account_button')}</Text>
          </TouchableOpacity>
        </Card>

        <Modal
          visible={showLanguageModal}
          transparent
          animationType="fade"
          onRequestClose={() => setShowLanguageModal(false)}
        >
          <View style={[styles.languageOverlay, { backgroundColor: colors.overlay }]}>
            <View style={[styles.languageModal, { backgroundColor: colors.background }]}>
              <Text style={[styles.languageModalTitle, { color: colors.text }]}>{t('profile_language')}</Text>
              {LANGUAGES.map((language) => (
                <TouchableOpacity
                  key={language.key}
                  style={[
                    styles.languageOption,
                    lang === language.key && { backgroundColor: colors.primaryLight },
                  ]}
                  onPress={() => {
                    setLanguage(language.key);
                    setShowLanguageModal(false);
                  }}
                >
                  <Text
                    style={[
                      styles.languageOptionText,
                      { color: colors.text },
                      lang === language.key && { color: colors.primary, fontWeight: typography.weights.bold },
                    ]}
                  >
                    {language.label}
                  </Text>
                  {lang === language.key && <Ionicons name="checkmark" size={22} color={colors.primary} />}
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                style={[styles.languageModalClose, { borderColor: colors.border }]}
                onPress={() => setShowLanguageModal(false)}
              >
                <Text style={[styles.languageModalCloseText, { color: colors.primary }]}>{t('common_close')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </ScrollView>
    </SafeAreaView>
  );
}