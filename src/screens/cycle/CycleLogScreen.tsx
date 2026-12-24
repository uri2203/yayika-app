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
import CelebrationOverlay from '../../components/CelebrationOverlay';
import { logCycleEntry } from '../../services/cycleGamificationService';
import { updateStreakOnLog } from '../../services/streakService';
import {
  getCycleLog,
  upsertCycleLog,
  upsertDailyMood,
  getDailyMood,
} from '../../config/api';

interface CycleLogEntry {
  logged_at: string;
  cycle_day?: number;
  phase?: string;
  energy?: number;
  symptoms?: string[];
}

export default function CycleLogScreen({ navigation }: any) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { currentColors } = useTheme();
  const colors = currentColors;

  const PHASES = [
    { key: 'menstrual', label: t('cycle_phase_menstrual'), color: colors.phaseMenstrual, icon: '🌙' },
    { key: 'follicular', label: t('cycle_phase_follicular'), color: colors.phaseFollicular, icon: '🌸' },
    { key: 'ovulatory', label: t('cycle_phase_ovulatory'), color: colors.phaseOvulatory, icon: '☀️' },
    { key: 'luteal', label: t('cycle_phase_luteal'), color: colors.phaseLuteal, icon: '🍂' },
  ];

  const MOODS = [
    { emoji: '😊', label: t('cycle_mood_happy')  },
    { emoji: '😐', label: t('cycle_mood_neutral')  },
    { emoji: '😔', label: t('cycle_mood_sad')  },
    { emoji: '😤', label: t('cycle_mood_irritable')  },
    { emoji: '😴', label: t('cycle_mood_tired')  },
  ];

  const SYMPTOMS = [
    t('cycle_symptom_pain') , t('cycle_symptom_low_energy') ,
    t('cycle_symptom_good_mood') , t('cycle_symptom_insomnia') ,
    t('cycle_symptom_bloating') , t('cycle_symptom_anxiety') ,
    t('cycle_symptom_high_focus') , t('cycle_symptom_fatigue') ,
  ];

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [recentLogs, setRecentLogs] = useState<CycleLogEntry[]>([]);

  const [cycleDay, setCycleDay] = useState(1);
  const [selectedPhase, setSelectedPhase] = useState('menstrual');
  const [energy, setEnergy] = useState(3);
  const [selectedMood, setSelectedMood] = useState<string | null>(null);
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [celebration, setCelebration] = useState<{ visible: boolean; xp: number }>({ visible: false, xp: 0 });
  // Si la carga fallo, lo que hay en el formulario son VALORES POR DEFECTO, no
  // sus datos. Guardar encima machacaria el registro real de hoy.
  const [cargaFallida, setCargaFallida] = useState(false);

  const fetchData = useCallback(async () => {
    if (!user) return;
    try {
      setLoading(true);
      const logs = await getCycleLog(user.id, 7);
      setRecentLogs(logs || []);

      const today = new Date().toISOString().split('T')[0];
      const todayLog = logs?.find((l: any) => l.logged_at?.startsWith(today));
      if (todayLog) {
        setCycleDay(todayLog.cycle_day || 1);
        setSelectedPhase(todayLog.phase );
        setEnergy(todayLog.energy || 3);
        setSelectedSymptoms(todayLog.symptoms || []);
      }

      const mood = await getDailyMood(user.id);
      if (mood?.mood) setSelectedMood(mood.mood);
      setCargaFallida(false);
    } catch (e: any) {
      // Antes era un catch vacio. El formulario se quedaba con dia 1, energia 3
      // y sin sintomas, y si ella guardaba, SOBRESCRIBIA su registro de hoy con
      // esos valores inventados. Datos de salud, ademas.
      console.error('[yayika] no se pudo cargar el registro del ciclo:', e?.message ?? e);
      setCargaFallida(true);
      Alert.alert(t('common_error'), t('cycle_load_error'));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const toggleSymptom = (s: string) => {
    setSelectedSymptoms((prev) =>
      prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]
    );
  };

  // Si la carga fallo, antes de guardar se le avisa de que podria estar
  // sobrescribiendo su registro real de hoy con valores por defecto. Es su
  // historial de salud: se le pregunta, no se decide por ella.
  const handleSave = async () => {
    if (cargaFallida) {
      Alert.alert(
        t('cycle_overwrite_title'),
        t('cycle_overwrite_body'),
        [
          { text: t('common_cancel'), style: 'cancel' },
          { text: t('cycle_save_anyway'), style: 'destructive', onPress: () => { void guardarDeVerdad(); } },
        ]
      );
      return;
    }
    await guardarDeVerdad();
  };

  const guardarDeVerdad = async () => {
    if (!user) return;
    try {
      setSaving(true);
      const today = new Date().toISOString().split('T')[0];
      await upsertCycleLog(user.id, today, {
        cycle_day: cycleDay,
        phase: selectedPhase,
        energy,
        symptoms: selectedSymptoms,
      });
      if (selectedMood) {
        await upsertDailyMood(user.id, { mood: selectedMood });
      }
      try {
        const xpResult = await logCycleEntry(user.id, {
          energy,
          mood: selectedMood ?? undefined,
          symptoms: selectedSymptoms,
          cycle_day: cycleDay,
          phase: selectedPhase,
        });
        await updateStreakOnLog(user.id);
        setCelebration({ visible: true, xp: xpResult.xpAwarded });
      } catch {
        // XP non-critical
      }
      Alert.alert(
        t('cycle_saved_title') ,
        t('cycle_saved_msg') 
      );
      fetchData();
    } catch (e) {
      Alert.alert(t('common_error') , t('cycle_save_error') );
    } finally {
      setSaving(false);
    }
  };

  const renderDayPicker = () => (
    <View style={styles.sectionCard}>
      <Text style={styles.sectionTitle}>{t('cycle_day') }</Text>
      <View style={styles.dayPickerRow}>
        <TouchableOpacity
          style={styles.dayPickerBtn}
          onPress={() => setCycleDay((d) => Math.max(1, d - 1))}
        >
          <Ionicons name="remove" size={22} color={colors.primary} />
        </TouchableOpacity>
        <View style={styles.dayPickerValue}>
          <Text style={styles.dayPickerNumber}>{cycleDay}</Text>
          <Text style={styles.dayPickerLabel}>{t('cycle_days_total') }</Text>
        </View>
        <TouchableOpacity
          style={styles.dayPickerBtn}
          onPress={() => setCycleDay((d) => Math.min(28, d + 1))}
        >
          <Ionicons name="add" size={22} color={colors.primary} />
        </TouchableOpacity>
      </View>
    </View>
  );

  const renderPhaseSelector = () => (
    <View style={styles.sectionCard}>
      <Text style={styles.sectionTitle}>{t('cycle_phase') }</Text>
      <View style={styles.phaseGrid}>
        {PHASES.map((p) => {
          const isActive = selectedPhase === p.key;
          return (
            <TouchableOpacity
              key={p.key}
              style={[styles.phaseChip, isActive && { backgroundColor: p.color, borderColor: p.color }]}
              onPress={() => setSelectedPhase(p.key)}
            >
              <Text style={styles.phaseChipIcon}>{p.icon}</Text>
              <Text style={[styles.phaseChipText, isActive && { color: colors.white }]}>
                {p.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );

  const renderEnergyPicker = () => (
    <View style={styles.sectionCard}>
      <Text style={styles.sectionTitle}>{t('cycle_energy_level') }</Text>
      <View style={styles.energyRow}>
        {[1, 2, 3, 4, 5].map((star) => (
          <TouchableOpacity
            key={star}
            onPress={() => setEnergy(star)}
            style={styles.starBtn}
          >
            <Ionicons
              name={star <= energy ? 'star' : 'star-outline'}
              size={36}
              color={star <= energy ? colors.gold : colors.border}
            />
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );

  const renderMoodSelector = () => (
    <View style={styles.sectionCard}>
      <Text style={styles.sectionTitle}>{t('cycle_how_feeling') || '¿Cómo te sientes?'}</Text>
      <View style={styles.moodRow}>
        {MOODS.map((m) => {
          const isActive = selectedMood === m.emoji;
          return (
            <TouchableOpacity
              key={m.emoji}
              style={[styles.moodEmoji, isActive && styles.moodEmojiSelected]}
              onPress={() => setSelectedMood(isActive ? null : m.emoji)}
            >
              <Text style={styles.moodEmojiText}>{m.emoji}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );

  const renderSymptoms = () => (
    <View style={styles.sectionCard}>
      <Text style={styles.sectionTitle}>{t('cycle_register') }</Text>
      <View style={styles.symptomsGrid}>
        {SYMPTOMS.map((s) => {
          const isActive = selectedSymptoms.includes(s);
          return (
            <TouchableOpacity
              key={s}
              style={[styles.symptomChip, isActive && styles.symptomChipSelected]}
              onPress={() => toggleSymptom(s)}
            >
              <Text style={[styles.symptomText, isActive && styles.symptomTextSelected]}>
                {isActive ? '✓ ' : ''}{s}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );

  const renderRecentLogs = () => (
    <View style={styles.sectionCard}>
      <Text style={styles.sectionTitle}>{t('cycle_recent_logs') || 'Últimos 7 días'}</Text>
      {recentLogs.length === 0 ? (
        <Text style={styles.noLogsText}>{t('cycle_no_logs') }</Text>
      ) : (
        recentLogs.map((log, i) => {
          const phaseData = PHASES.find((p) => p.key === log.phase);
          return (
            <View key={i} style={styles.logRow}>
              <View style={[styles.logDot, { backgroundColor: phaseData?.color || colors.border }]} />
              <View style={styles.logInfo}>
                <Text style={styles.logDate}>{log.logged_at?.split('T')[0]}</Text>
                <Text style={styles.logPhase}>
                  {phaseData?.icon} {phaseData?.label || log.phase} · {t('cycle_day') } {log.cycle_day}
                </Text>
              </View>
              <View style={styles.logEnergy}>
                {Array.from({ length: log.energy || 0 }).map((_, j) => (
                  <Ionicons key={j} name="star" size={12} color={colors.gold} />
                ))}
              </View>
            </View>
          );
        })
      )}
    </View>
  );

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
    sectionCard: {
      backgroundColor: colors.white,
      borderRadius: borderRadius.lg,
      padding: spacing.lg,
      marginBottom: spacing.md,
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
    dayPickerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xl,
    },
    dayPickerBtn: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: colors.background,
      justifyContent: 'center',
      alignItems: 'center',
      borderWidth: 1.5,
      borderColor: colors.border,
    },
    dayPickerValue: {
      flexDirection: 'row',
      alignItems: 'baseline',
    },
    dayPickerNumber: {
      fontSize: 48,
      fontWeight: typography.weights.bold,
      color: colors.primary,
    },
    dayPickerLabel: {
      fontSize: typography.sizes.lg,
      color: colors.subtleText,
      marginLeft: spacing.xs,
    },
    phaseGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    phaseChip: {
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1.5,
      borderColor: colors.border,
      borderRadius: borderRadius.full,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      backgroundColor: colors.background,
    },
    phaseChipIcon: {
      fontSize: 16,
      marginRight: spacing.xs,
    },
    phaseChipText: {
      fontSize: typography.sizes.sm,
      color: colors.text,
      fontWeight: typography.weights.medium,
    },
    energyRow: {
      flexDirection: 'row',
      justifyContent: 'center',
      gap: spacing.md,
    },
    starBtn: {
      padding: spacing.xs,
    },
    moodRow: {
      flexDirection: 'row',
      justifyContent: 'space-around',
    },
    moodEmoji: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.background,
      justifyContent: 'center',
      alignItems: 'center',
      borderWidth: 2,
      borderColor: colors.border,
    },
    moodEmojiSelected: {
      borderColor: colors.primary,
      backgroundColor: colors.primaryLight,
    },
    moodEmojiText: {
      fontSize: 24,
    },
    symptomsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    symptomChip: {
      borderWidth: 1.5,
      borderColor: colors.border,
      borderRadius: borderRadius.full,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      backgroundColor: colors.background,
    },
    symptomChipSelected: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    symptomText: {
      fontSize: typography.sizes.sm,
      color: colors.text,
    },
    symptomTextSelected: {
      color: colors.white,
      fontWeight: typography.weights.semibold,
    },
    saveBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primary,
      borderRadius: borderRadius.md,
      paddingVertical: spacing.md,
      marginBottom: spacing.lg,
      gap: spacing.sm,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 6,
      elevation: 4,
    },
    saveBtnText: {
      color: colors.white,
      fontSize: typography.sizes.md,
      fontWeight: typography.weights.semibold,
    },
    noLogsText: {
      fontSize: typography.sizes.sm,
      color: colors.subtleText,
      textAlign: 'center',
      paddingVertical: spacing.md,
    },
    logRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    logDot: {
      width: 10,
      height: 10,
      borderRadius: 5,
      marginRight: spacing.sm,
    },
    logInfo: {
      flex: 1,
    },
    logDate: {
      fontSize: typography.sizes.sm,
      fontWeight: typography.weights.semibold,
      color: colors.text,
    },
    logPhase: {
      fontSize: typography.sizes.xs,
      color: colors.subtleText,
      marginTop: 2,
    },
    logEnergy: {
      flexDirection: 'row',
    },
  }), [colors]);

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </TouchableOpacity>
          <Text style={styles.title}>{t('cycle_log_title') }</Text>
          <Text style={styles.subtitle}>{t('cycle_log_subtitle') }</Text>
        </View>

        <HealthDisclaimer type="health" />

        {loading ? (
          <ActivityIndicator size="large" color={colors.primary} style={{ marginVertical: 40 }} />
        ) : (
          <>
            {renderDayPicker()}
            {renderPhaseSelector()}
            {renderEnergyPicker()}
            {renderMoodSelector()}
            {renderSymptoms()}

            <TouchableOpacity
              style={[styles.saveBtn, saving && { opacity: 0.6 }]}
              onPress={handleSave}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <>
                  <Ionicons name="checkmark-circle" size={22} color={colors.white} />
                  <Text style={styles.saveBtnText}>{t('cycle_modal_save') }</Text>
                </>
              )}
            </TouchableOpacity>

            {renderRecentLogs()}
          </>
        )}
      </ScrollView>

      <CelebrationOverlay
        visible={celebration.visible}
        type="log_cycle"
        xp={celebration.xp}
        onDismiss={() => setCelebration({ visible: false, xp: 0 })}
      />
    </SafeAreaView>
  );
}
