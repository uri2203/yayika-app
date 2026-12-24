import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { typography, spacing, borderRadius } from '../../config/theme';
import { useTheme } from '../../contexts/ThemeContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useAuth } from '../../contexts/AuthContext';
import HealthDisclaimer from '../../components/HealthDisclaimer';
import { aiCycleCoach, getDailyMood, getCycleLog } from '../../config/api';

function getPhaseColor(phase: string, colors: any): string {
  const key = phase?.toLowerCase() || '';
  if (key.includes('menstru')) return colors.phaseMenstrual;
  if (key.includes('follicu')) return colors.phaseFollicular;
  if (key.includes('ovul')) return colors.phaseOvulatory;
  if (key.includes('lute')) return colors.phaseLuteal;
  return colors.primary;
}

function getPhaseIcon(phase: string): string {
  const key = phase?.toLowerCase() || '';
  if (key.includes('menstru')) return '🌙';
  if (key.includes('follicu')) return '🌸';
  if (key.includes('ovul')) return '☀️';
  if (key.includes('lute')) return '🍂';
  return '🫧';
}

function EnergyForecastBar({ day, energy, maxEnergy }: { day: string; energy: number; maxEnergy: number }) {
  const { currentColors } = useTheme();
  const colors = currentColors;
  const pct = maxEnergy > 0 ? (energy / maxEnergy) * 100 : 0;
  let barColor = colors.primary;
  if (energy <= 2) barColor = colors.phaseMenstrual;
  else if (energy <= 3) barColor = colors.phaseLuteal;
  else barColor = colors.phaseFollicular;
  const localStyles = StyleSheet.create({
    forecastCol: { alignItems: 'center', flex: 1 },
    forecastEnergy: { fontSize: typography.sizes.xs, color: colors.subtleText, marginBottom: spacing.xs },
    forecastBarBg: { width: 24, height: 80, backgroundColor: colors.border, borderRadius: 12, overflow: 'hidden', justifyContent: 'flex-end' },
    forecastBarFill: { width: '100%', borderRadius: 12 },
    forecastDay: { fontSize: typography.sizes.xs, color: colors.subtleText, marginTop: spacing.xs },
  });

  return (
    <View style={localStyles.forecastCol}>
      <Text style={localStyles.forecastEnergy}>{energy}</Text>
      <View style={localStyles.forecastBarBg}>
        <View style={[localStyles.forecastBarFill, { height: `${pct}%`, backgroundColor: barColor }]} />
      </View>
      <Text style={localStyles.forecastDay}>{day}</Text>
    </View>
  );
}

export default function CycleCoachScreen({ navigation }: any) {
  const { lang, t } = useLanguage();
  const { user } = useAuth();
  const { currentColors } = useTheme();
  const colors = currentColors;
  const [loading, setLoading] = useState(true);
  const [coaching, setCoaching] = useState<string>('');
  const [phase, setPhase] = useState<string>('');
  const [day, setDay] = useState<number | null>(null);
  const [hasLoggedToday, setHasLoggedToday] = useState(false);
  const [energyForecast] = useState([
    { day: t('common_day_mon_short'), energy: 4 },
    { day: t('common_day_tue_short'), energy: 4 },
    { day: t('common_day_wed_short'), energy: 3 },
    { day: t('common_day_thu_short'), energy: 3 },
    { day: t('common_day_fri_short'), energy: 2 },
    { day: t('common_day_sat_short'), energy: 2 },
    { day: t('common_day_sun_short'), energy: 3 },
  ]);

  const fetchData = useCallback(async () => {
    if (!user) return;
    try {
      setLoading(true);

      const moodData = await getDailyMood(user.id);
      const today = new Date().toISOString().split('T')[0];
      const logs = await getCycleLog(user.id, 1);
      const todayLog = logs?.find((l: any) => l.logged_at?.startsWith(today));
      setHasLoggedToday(!!todayLog || !!moodData);

      const recentLogs = (logs || []).map((l: any) => ({
        log_date: l.logged_at?.split('T')[0],
        energy: l.energy,
        mood: l.mood,
        symptoms: l.symptoms,
      }));

      const result = await aiCycleCoach({
        user_id: user.id,
        cycle_phase: todayLog?.phase,
        cycle_day: todayLog?.cycle_day,
        energy_level: todayLog?.energy,
        mood: moodData?.mood,
        symptoms: todayLog?.symptoms,
        recent_logs: recentLogs,
        lang,
      });

      setCoaching(result.coaching);
      setPhase(result.phase || todayLog?.phase || '');
      setDay(result.day || todayLog?.cycle_day || null);
    } catch (e: any) {
      // Antes era un catch vacio: si fallaba, la pantalla salia como si
      // no hubiera nada, en vez de decir que no se pudo cargar.
      console.error('[yayika] no se pudo cargar el acompanamiento del ciclo:', e?.message ?? e);
      Alert.alert(t('common_error'), t('common_load_error'));
    } finally {
      setLoading(false);
    }
  }, [user, lang]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const maxEnergy = Math.max(...energyForecast.map((e) => e.energy), 1);

  const styles = React.useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    scrollContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
    header: { paddingTop: spacing.md, marginBottom: spacing.lg },
    backBtn: { marginBottom: spacing.sm },
    title: {
      fontSize: typography.sizes.xxl,
      fontWeight: typography.weights.bold,
      color: colors.text,
    },
    subtitle: {
      fontSize: typography.sizes.md,
      color: colors.subtleText,
      marginTop: spacing.xs,
    },
    phaseCard: {
      backgroundColor: colors.white,
      borderRadius: borderRadius.lg,
      padding: spacing.lg,
      marginBottom: spacing.lg,
      borderLeftWidth: 4,
      shadowColor: colors.black,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.08,
      shadowRadius: 4,
      elevation: 2,
    },
    phaseRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    phaseIcon: {
      fontSize: 36,
      marginRight: spacing.md,
    },
    phaseInfo: {
      flex: 1,
    },
    phaseName: {
      fontSize: typography.sizes.xl,
      fontWeight: typography.weights.bold,
    },
    phaseDay: {
      fontSize: typography.sizes.sm,
      color: colors.subtleText,
      marginTop: spacing.xs,
    },
    coachCard: {
      backgroundColor: colors.primaryLight,
      borderRadius: borderRadius.lg,
      padding: spacing.lg,
      marginBottom: spacing.lg,
      borderLeftWidth: 4,
      borderLeftColor: colors.primary,
    },
    coachHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: spacing.sm,
    },
    coachTitle: {
      fontSize: typography.sizes.md,
      fontWeight: typography.weights.bold,
      color: colors.primary,
      marginLeft: spacing.sm,
    },
    coachText: {
      fontSize: typography.sizes.md,
      color: colors.text,
      lineHeight: 24,
    },
    sectionCard: {
      backgroundColor: colors.white,
      borderRadius: borderRadius.lg,
      padding: spacing.lg,
      marginBottom: spacing.lg,
      shadowColor: colors.black,
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.05,
      shadowRadius: 3,
      elevation: 1,
    },
    sectionTitle: {
      fontSize: typography.sizes.md,
      fontWeight: typography.weights.bold,
      color: colors.text,
      marginBottom: spacing.md,
    },
    forecastRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-end',
      height: 120,
    },
    forecastCol: {
      alignItems: 'center',
      flex: 1,
    },
    forecastEnergy: {
      fontSize: typography.sizes.xs,
      color: colors.subtleText,
      marginBottom: spacing.xs,
    },
    forecastBarBg: {
      width: 24,
      height: 80,
      backgroundColor: colors.border,
      borderRadius: 12,
      overflow: 'hidden',
      justifyContent: 'flex-end',
    },
    forecastBarFill: {
      width: '100%',
      borderRadius: 12,
    },
    forecastDay: {
      fontSize: typography.sizes.xs,
      color: colors.subtleText,
      marginTop: spacing.xs,
    },
    tipItem: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      marginBottom: spacing.sm,
    },
    tipText: {
      flex: 1,
      fontSize: typography.sizes.sm,
      color: colors.text,
      marginLeft: spacing.sm,
      lineHeight: 20,
    },
    logBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primary,
      borderRadius: borderRadius.md,
      paddingVertical: spacing.md,
      gap: spacing.sm,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 6,
      elevation: 4,
    },
    logBtnText: {
      color: colors.white,
      fontSize: typography.sizes.md,
      fontWeight: typography.weights.semibold,
    },
  }), [colors]);

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </TouchableOpacity>
          <Text style={styles.title}>{t('cycle_coach_title') }</Text>
          <Text style={styles.subtitle}>{t('cycle_coach_subtitle') }</Text>
        </View>

        <HealthDisclaimer type="ai" />

        {loading ? (
          <ActivityIndicator size="large" color={colors.primary} style={{ marginVertical: 40 }} />
        ) : (
          <>
            {/* Current Phase Card */}
            {phase ? (
              <View style={[styles.phaseCard, { borderLeftColor: getPhaseColor(phase, colors) }]}>
                <View style={styles.phaseRow}>
                  <Text style={styles.phaseIcon}>{getPhaseIcon(phase)}</Text>
                  <View style={styles.phaseInfo}>
                    <Text style={[styles.phaseName, { color: getPhaseColor(phase, colors) }]}>{phase}</Text>
                    {day && <Text style={styles.phaseDay}>{t('cycle_day')} {day}</Text>}
                  </View>
                </View>
              </View>
            ) : null}

            {/* Coaching Message */}
            {coaching ? (
              <View style={styles.coachCard}>
                <View style={styles.coachHeader}>
                  <Ionicons name="sparkles" size={20} color={colors.primary} />
                  <Text style={styles.coachTitle}>{t('cycle_coach_today') }</Text>
                </View>
                <Text style={styles.coachText}>{coaching}</Text>
              </View>
            ) : null}

            {/* Energy Forecast */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>{t('cycle_coach_forecast') }</Text>
              <View style={styles.forecastRow}>
                {energyForecast.map((item) => (
                  <EnergyForecastBar
                    key={item.day}
                    day={item.day}
                    energy={item.energy}
                    maxEnergy={maxEnergy}
                  />
                ))}
              </View>
            </View>

            {/* Phase Tips */}
            {phase ? (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>{t('cycle_tips') }</Text>
                {phase.toLowerCase().includes('menstru') && (
                  <View style={styles.tipItem}>
                    <Ionicons name="moon" size={16} color={colors.phaseMenstrual} />
                    <Text style={styles.tipText}>{t('cycle_menstrual_tip')}</Text>
                  </View>
                )}
                {phase.toLowerCase().includes('follicu') && (
                  <View style={styles.tipItem}>
                    <Ionicons name="flower" size={16} color={colors.phaseFollicular} />
                    <Text style={styles.tipText}>{t('cycle_follicular_tip')}</Text>
                  </View>
                )}
                {phase.toLowerCase().includes('ovul') && (
                  <View style={styles.tipItem}>
                    <Ionicons name="sunny" size={16} color={colors.phaseOvulatory} />
                    <Text style={styles.tipText}>{t('cycle_ovulatory_tip')}</Text>
                  </View>
                )}
                {phase.toLowerCase().includes('lute') && (
                  <View style={styles.tipItem}>
                    <Ionicons name="leaf" size={16} color={colors.phaseLuteal} />
                    <Text style={styles.tipText}>{t('cycle_luteal_tip')}</Text>
                  </View>
                )}
              </View>
            ) : null}

            {/* Log Today Button */}
            {!hasLoggedToday && (
              <TouchableOpacity
                style={styles.logBtn}
                onPress={() => navigation.navigate('CycleLog')}
              >
                <Ionicons name="create-outline" size={22} color={colors.white} />
                <Text style={styles.logBtnText}>{t('cycle_intel_log') }</Text>
              </TouchableOpacity>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
