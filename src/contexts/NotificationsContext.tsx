import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { supabase } from '../config/supabase';
import { useAuth } from './AuthContext';
import { useLanguage } from './LanguageContext';
import { aiSmartPush } from '../config/api';
import { canSendNotification, hasCheckedInToday, initSmartNotifications, recordNotificationSent, runAllSmartChecks } from '../services/smartNotifications';
import { navigateFromNotification } from '../navigation/ref';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

interface NotificationsContextType {
  expoPushToken: string | null;
  hasPermission: boolean;
  sendSmartPush: () => Promise<void>;
}

const NotificationsContext = createContext<NotificationsContextType>({
  expoPushToken: null,
  hasPermission: false,
  sendSmartPush: async () => {},
});

export function NotificationsProvider({ children }: { children: React.ReactNode }) {
  const [expoPushToken, setExpoPushToken] = useState<string | null>(null);
  const [hasPermission, setHasPermission] = useState(false);
  const { user, progress } = useAuth();
  const { lang } = useLanguage();

  const sendSmartPush = useCallback(async () => {
    if (!user) return;
    if (!(await canSendNotification(lang))) return;
    try {
      const checkedIn = await hasCheckedInToday(user.id);
      const res = await aiSmartPush({
        user_id: user.id,
        streak_days: progress?.streak_days,
        last_checkin: checkedIn ? new Date().toISOString().split('T')[0] : undefined,
        hour: new Date().getHours(),
        lang,
      });
      if (res.notification) {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: res.notification.title,
            body: res.notification.body,
            data: res.notification.data ?? {},
          },
          trigger: null,
        });
        await recordNotificationSent(lang);
      }
    } catch (err) {
      console.warn('[Notifications] sendSmartPush failed:', err);
    }
  }, [user, progress, lang]);

  const userRef = useRef(user);
  userRef.current = user;

  useEffect(() => {
    registerForPushNotificationsAsync().then((token) => {
      if (token) {
        setExpoPushToken(token);
        setHasPermission(true);
        saveTokenToSupabase(token);
        if (user) {
          initSmartNotifications(user.id, lang).catch(() => {});
        }
      }
    }).catch(() => {});

    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        const raw = response?.notification?.request?.content?.data?.type;
        navigateFromNotification(typeof raw === 'string' ? raw : undefined);
      })
      .catch(() => {});

    const notificationListener = Notifications.addNotificationReceivedListener(() => {});
    const responseListener = Notifications.addNotificationResponseReceivedListener((response) => {
      const raw = response?.notification?.request?.content?.data?.type;
      const type = typeof raw === 'string' ? raw : undefined;
      if (type === 'daily_check' && userRef.current) {
        runAllSmartChecks(userRef.current.id, lang).catch(() => {});
      }
      navigateFromNotification(type);
    });

    return () => {
      notificationListener.remove();
      responseListener.remove();
    };
  }, [user, sendSmartPush, lang]);

  async function saveTokenToSupabase(token: string) {
    const currentUser = userRef.current;
    if (!currentUser) return;
    try {
      const { error } = await supabase.from('yayika_push_tokens').upsert(
        { user_id: currentUser.id, expo_push_token: token, platform: Platform.OS },
        { onConflict: 'user_id' }
      );
      if (error) throw error;
    } catch (err) {
      console.warn('[Notifications] Failed to save push token:', err);
    }
  }

  async function registerForPushNotificationsAsync() {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Yayika',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
      });
    }

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') return null;

    try {
      const projectId = Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;
      if (!projectId) throw new Error('Project ID not found');
      const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
      return token;
    } catch (e) {
      return null;
    }
  }

  return (
    <NotificationsContext.Provider value={{ expoPushToken, hasPermission, sendSmartPush }}>
      {children}
    </NotificationsContext.Provider>
  );
}

export function useNotifications() {
  return useContext(NotificationsContext);
}
