import { createNavigationContainerRef } from '@react-navigation/native';

export const navigationRef = createNavigationContainerRef<any>();

// Maps a notification type to the screen that gives the user immediate value.
export function navigateFromNotification(type?: string): void {
  if (!navigationRef.isReady() || !type) return;

  let route: any;
  switch (type) {
    case 'morning_checkin':
    case 'checkin_reminder':
    case 'streak_risk':
    case 'daily_check':
    case 'daily_reminder':
    case 'init':
      route = { screen: 'Portal', params: { screen: 'Dashboard' } };
      break;
    case 'streak_lost':
    case 'streak_milestone':
      route = { screen: 'Portal', params: { screen: 'Badges' } };
      break;
    case 'cycle_stale':
    case 'cycle':
      route = { screen: 'Ciclo', params: { screen: 'CycleCoach' } };
      break;
    case 'circle_inactive':
      route = { screen: 'Comunidad', params: { screen: 'CommunityFeed' } };
      break;
    case 'mood_support':
      route = { screen: 'Portal', params: { screen: 'EmpatheticChat' } };
      break;
    default:
      if (type.startsWith('phase_')) route = { screen: 'Ciclo', params: { screen: 'CycleCoach' } };
      else route = { screen: 'Portal', params: { screen: 'Dashboard' } };
  }

  try {
    navigationRef.navigate('MainTabs', route);
  } catch {}
}
