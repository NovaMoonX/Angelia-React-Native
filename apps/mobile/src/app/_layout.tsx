import React, { useEffect } from 'react';
import {
	ErrorBoundary as DefaultRouteErrorBoundary,
	Stack,
	useGlobalSearchParams,
	usePathname,
	useSegments,
	type ErrorBoundaryProps,
} from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Provider as ReduxProvider } from 'react-redux';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setAudioModeAsync } from 'expo-audio';
import { ShareIntentProvider } from 'expo-share-intent';
import { store } from '@/store';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { ToastProvider } from '@/providers/ToastProvider';
import { ActionModalProvider } from '@/providers/ActionModalProvider';
import { AuthProvider } from '@/providers/AuthProvider';
import { ErrorBoundary as RenderErrorBoundary } from '@/components/ui/ErrorBoundary';
import { ShareIntentHandler } from '@/components/ShareIntentHandler';
import { RootCrashScreen } from '@/components/RootCrashScreen';
import { useTheme } from '@/hooks/useTheme';
import { useCheckForUpdatesOnForeground } from '@/hooks/useCheckForUpdatesOnForeground';
import { initAnalytics, reportError as reportCrash, track, trackScreen, watchDemoMode } from '@/lib/analytics/analytics';
import { isTrackedScreen, routePatternFromSegments } from '@/lib/analytics/track';
import { useAuth } from '@/hooks/useAuth';
import { startDebugAccess } from '@/lib/debugProfiles/debugAccess';
import { formatRoute } from '@/lib/errors/errorReport';
import { reportError, setCurrentRoute } from '@/lib/errors/reportError';
import {
	NOTIFICATION_ID,
	WIND_DOWN_NOTIFICATION_ID,
} from '@/services/notifications';

/** Matches the key used in DataListenerWrapper to track whether the in-app daily notice has already been shown today. */
const DAILY_PROMPT_SHOWN_DATE_KEY = '@angelia/daily_prompt_shown_date';

// Notification TAPS are handled in useDataListenerNotifications (mounted only inside the
// signed-in app), not here — see lib/notification/handleNotificationResponse.ts.

// Configure how notifications are presented when the app is in the foreground.
// Daily prompt local notifications are handled in-app by DataListenerWrapper
// (Effect 10) and should not also show as a system banner — suppress them here
// based on whether the user has already posted today or the in-app notice was
// already shown today.
Notifications.setNotificationHandler({
	handleNotification: async (notification) => {
		const identifier = notification.request.identifier;

		if (identifier === NOTIFICATION_ID || identifier === WIND_DOWN_NOTIFICATION_ID) {
			// Check if the current user has already posted today (Redux store).
			const state = store.getState();
			const currentUser = state.users.currentUser;
			const posts = state.posts.items;
			const today = new Date().toDateString();

			const hasPostedToday =
				currentUser != null &&
				posts.some(
					(p) => p.authorId === currentUser.id && new Date(p.timestamp).toDateString() === today,
				);

			if (hasPostedToday) {
				return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false };
			}

			// Suppress the system banner if we've already shown the in-app notice today.
			// The in-app notice (Effect 10 in DataListenerWrapper) will handle display
			// and mark the key; if it's already marked we stay silent here too.
			try {
				const shownDate = await AsyncStorage.getItem(DAILY_PROMPT_SHOWN_DATE_KEY);
				if (shownDate === today) {
					return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false };
				}
			} catch {
				// AsyncStorage failure — fall through to suppress banner anyway;
				// DataListenerWrapper will handle the in-app notice.
			}

			// Suppress the system banner — DataListenerWrapper Effect 10 will show
			// an in-app toast instead, which is richer and context-aware.
			return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false };
		}

		return {
			shouldShowBanner: true,
			shouldShowList: true,
			shouldPlaySound: true,
			shouldSetBadge: false,
		};
	},
});

/**
 * Expo Router shows this when a screen throws while rendering. It is the stock error screen, plus a
 * Crashlytics report (the error is otherwise caught and never reaches the crash handler) and an event.
 */
export function ErrorBoundary(props: ErrorBoundaryProps) {
	const { error } = props;
	useEffect(() => {
		reportCrash(error, 'error_boundary');
		track('error_screen_shown', { kind: 'error_boundary' });
	}, [error]);
	return <DefaultRouteErrorBoundary {...props} />;
}

/**
 * One screen view per route change, by route pattern ("/post/[id]"), never the real path. It renders
 * nothing, so a route change re-renders only this and not the Stack. Moving between two posts has the
 * same pattern, so it logs once. The index route ("/") counts only as the signed-out welcome screen;
 * for a signed-in person it's a splash that redirects to the feed.
 */
function ScreenTracker() {
	const segments = useSegments();
	const screenPattern = routePatternFromSegments(segments);
	const { firebaseUser, loading } = useAuth();
	const signedOut = !loading && !firebaseUser;
	useEffect(() => {
		if (isTrackedScreen(screenPattern, signedOut)) trackScreen(screenPattern);
	}, [screenPattern, signedOut]);
	return null;
}

// Whether this account sees error Details (debug users), followed from the first render, outside React.
startDebugAccess();

/**
 * Keeps the current screen (with its own params) for debug reports. Its own component, so a params change
 * re-renders only this, never the navigator beside it. It records the route during render, not in an effect:
 * it renders before the navigator, so a screen that crashes on its first render already reports itself, not
 * the screen before it. Recording is a plain assignment, so it costs no extra render.
 */
function RouteTrackerForReports() {
	const pathname = usePathname();
	const params = useGlobalSearchParams();
	setCurrentRoute(formatRoute(pathname, params));
	return null;
}

function handleRootCrash(error: Error, errorInfo: React.ErrorInfo) {
	return reportError({ action: 'show this screen', error, componentStack: errorInfo.componentStack ?? null }).reportId;
}

function NavigationLayout() {
	const { resolvedTheme, theme } = useTheme();

	useCheckForUpdatesOnForeground();

	useEffect(() => {
		void setAudioModeAsync({
			playsInSilentMode: true,
			shouldPlayInBackground: false,
			allowsRecording: false,
		});
	}, []);

	return (
		<>
			<StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
			<ScreenTracker />
			<RouteTrackerForReports />
			<ShareIntentHandler />
			<Stack
				screenOptions={{
					headerStyle: { backgroundColor: theme.background },
					headerTintColor: theme.foreground,
					headerTitleStyle: { fontWeight: '600' },
					contentStyle: { backgroundColor: theme.background },
					animation: 'slide_from_right',
				}}
			>
				<Stack.Screen name='index' options={{ headerShown: false }} />
				<Stack.Screen name='about' options={{ headerShown: false }} />
				<Stack.Screen name='auth' options={{ headerShown: false }} />
				<Stack.Screen name='complete-profile' options={{ headerShown: false }} />
				<Stack.Screen name='verify-email' options={{ headerShown: false }} />
				<Stack.Screen name='join-channel' options={{ headerShown: false }} />
				<Stack.Screen name='circle-invite-link' options={{ headerShown: false }} />
				<Stack.Screen name='invite/[channelId]/[inviteCode]' options={{ headerShown: false }} />
				<Stack.Screen name='connect-request' options={{ headerShown: false }} />
				<Stack.Screen name='scan-qr' options={{ headerShown: false, animation: 'slide_from_bottom' }} />
				<Stack.Screen name='share-intent' options={{ headerShown: false, animation: 'none' }} />
				<Stack.Screen name='(protected)' options={{ headerShown: false }} />
				<Stack.Screen name='+not-found' options={{ title: 'Not Found' }} />
			</Stack>
		</>
	);
}

export default function RootLayout() {
	// Reads the person's "Share usage and crash reports" choice and turns collection on or off.
	useEffect(() => {
		// Demo mode (however a screen enters it) turns collection off, crashes included.
		const unwatch = watchDemoMode(store);
		void initAnalytics();
		return unwatch;
	}, []);

	return (
		<GestureHandlerRootView style={{ flex: 1 }}>
			{/* Outermost, so the share sheet's files are picked up before anything else mounts. */}
			<ShareIntentProvider>
				<ReduxProvider store={store}>
					<SafeAreaProvider>
						<ThemeProvider>
							<RenderErrorBoundary
								onError={handleRootCrash}
								fallback={({ reset, reportId }) => <RootCrashScreen reportId={reportId} onRetry={reset} />}
							>
								<ToastProvider>
									<ActionModalProvider>
										<AuthProvider>
											<NavigationLayout />
										</AuthProvider>
									</ActionModalProvider>
								</ToastProvider>
							</RenderErrorBoundary>
						</ThemeProvider>
					</SafeAreaProvider>
				</ReduxProvider>
			</ShareIntentProvider>
		</GestureHandlerRootView>
	);
}
