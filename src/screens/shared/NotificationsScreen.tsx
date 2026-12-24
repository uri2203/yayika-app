import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, RefreshControl , Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { typography, spacing, borderRadius } from '../../config/theme';
import { supabase } from '../../config/supabase';
import EmptyState from '../../components/EmptyState';
import { Language } from '../../config/i18n';

function getLocalized(value: any, lang: Language): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return value[lang] || value.es || value.en || Object.values(value)[0] || '';
  return String(value);
}

interface Notification {
  id: string;
  title: string;
  message: string;
  type: string;
  read: boolean;
  created_at: string;
  reference_id?: string;
}

export default function NotificationsScreen({ navigation }: any) {
  const { user } = useAuth();
  const { currentColors } = useTheme();
  const { t, lang } = useLanguage();
  const colors = currentColors;

  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const fetchNotifications = useCallback(async () => {
    if (!user) return;
    try {
      const { data, error } = await supabase
        .from('yayika_community_notifications')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      setNotifications(data || []);
    } catch (err: any) {
      // Antes era un catch vacio: si fallaba, la pantalla salia como si
      // no hubiera nada, en vez de decir que no se pudo cargar.
      console.error('[yayika] no se pudo cargar los avisos:', err?.message ?? err);
      Alert.alert(t('common_error'), t('common_load_error'));
    }
  }, [user]);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchNotifications();
    setRefreshing(false);
  };

  const markAsRead = async (id: string) => {
    const antes = notifications;
    setNotifications(prev =>
      prev.map(n => n.id === id ? { ...n, read: true } : n)
    );
    // OJO: supabase.update() NO lanza, devuelve { error }. Antes solo habia un
    // try/catch vacio, asi que el fallo no se veia NI se podia ver: la pantalla
    // lo daba por leido y el servidor seguia con el aviso sin leer, de modo que
    // al volver a abrir reaparecia sin explicacion. Ahora se mira el error y se
    // deshace, para que lo que ve coincida con lo que hay.
    const { error } = await supabase
      .from('yayika_community_notifications')
      .update({ read: true })
      .eq('id', id);
    if (error) {
      console.error('[yayika] no se pudo marcar el aviso como leido:', error.message);
      setNotifications(antes);
    }
  };

  const markAllAsRead = async () => {
    const unreadIds = notifications.filter(n => !n.read).map(n => n.id);
    if (unreadIds.length === 0) return;
    const antes = notifications;
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    // Mismo caso: .update() no lanza, hay que mirar el error.
    const { error } = await supabase
      .from('yayika_community_notifications')
      .update({ read: true })
      .in('id', unreadIds);
    if (error) {
      console.error('[yayika] no se pudieron marcar los avisos como leidos:', error.message);
      setNotifications(antes);
      Alert.alert(t('common_error'), t('common_load_error'));
    }
  };

  const unreadCount = notifications.filter(n => !n.read).length;

  const getTimeAgo = (dateStr: string): string => {
    const now = new Date();
    const date = new Date(dateStr);
    const diff = Math.floor((now.getTime() - date.getTime()) / 1000);
    if (diff < 60) return t('common_now');
    if (diff < 3600) return `${Math.floor(diff / 60)}m`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
    if (diff < 604800) return `${Math.floor(diff / 86400)}d`;
    return date.toLocaleDateString();
  };

  const getNotificationIcon = (type: string): keyof typeof Ionicons.glyphMap => {
    switch (type) {
      case 'comment': return 'chatbubble-outline';
      case 'like': return 'heart-outline';
      case 'badge': return 'ribbon-outline';
      case 'challenge': return 'trophy-outline';
      case 'system': return 'megaphone-outline';
      default: return 'notifications-outline';
    }
  };

  const renderNotification = ({ item }: { item: Notification }) => (
    <TouchableOpacity
      style={[styles.notificationItem, { backgroundColor: item.read ? colors.white : colors.primaryLight + '20' }]}
      onPress={() => markAsRead(item.id)}
      activeOpacity={0.7}
    >
      <View style={[styles.iconContainer, { backgroundColor: colors.primaryLight }]}>
        <Ionicons name={getNotificationIcon(item.type)} size={20} color={colors.primary} />
      </View>
      <View style={styles.notificationContent}>
        <Text style={[styles.notificationTitle, { color: colors.text }]} numberOfLines={1}>
          {getLocalized(item.title, lang)}
        </Text>
        <Text style={[styles.notificationBody, { color: colors.subtleText }]} numberOfLines={2}>
          {getLocalized(item.message, lang)}
        </Text>
        <Text style={[styles.notificationTime, { color: colors.subtleText }]}>
          {getTimeAgo(item.created_at)}
        </Text>
      </View>
      {!item.read && <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} />}
    </TouchableOpacity>
  );

  const styles = StyleSheet.create({
    container: { flex: 1 },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    backButton: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
    headerTitle: { fontSize: typography.sizes.xl, fontWeight: typography.weights.bold },
    headerRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    unreadBadge: {
      minWidth: 22,
      height: 22,
      borderRadius: 11,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: spacing.xs,
    },
    unreadBadgeText: { fontSize: typography.sizes.xs, fontWeight: typography.weights.bold, color: colors.white },
    markAllButton: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
    listContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
    notificationItem: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: spacing.md,
      borderRadius: borderRadius.md,
      marginBottom: spacing.sm,
    },
    iconContainer: {
      width: 44,
      height: 44,
      borderRadius: 22,
      justifyContent: 'center',
      alignItems: 'center',
      marginRight: spacing.md,
    },
    notificationContent: { flex: 1 },
    notificationTitle: { fontSize: typography.sizes.md, fontWeight: typography.weights.semibold, marginBottom: 2 },
    notificationBody: { fontSize: typography.sizes.sm, lineHeight: 18 },
    notificationTime: { fontSize: typography.sizes.xs, marginTop: spacing.xs },
    unreadDot: { width: 10, height: 10, borderRadius: 5, marginLeft: spacing.sm },
  });

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>{t('notifications_title')}</Text>
        <View style={styles.headerRight}>
          {unreadCount > 0 && (
            <View style={[styles.unreadBadge, { backgroundColor: colors.primary }]}>
              <Text style={styles.unreadBadgeText}>{unreadCount}</Text>
            </View>
          )}
          {unreadCount > 0 && (
            <TouchableOpacity onPress={markAllAsRead} style={styles.markAllButton}>
              <Ionicons name="checkmark-done-outline" size={20} color={colors.primary} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <FlatList
        data={notifications}
        keyExtractor={(item) => item.id}
        renderItem={renderNotification}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
        ListEmptyComponent={
          <EmptyState
            icon="notifications-off-outline"
            message={t('notifications_empty')}
          />
        }
      />
    </SafeAreaView>
  );
}

