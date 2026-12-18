import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { colors, fonts } from '@/presentation/theme/theme';

export default function RootLayout() {
  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.accent,
          headerTitleStyle: { color: colors.text, fontFamily: fonts.heading, fontSize: 17 },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="host" options={{ title: 'Host a call' }} />
        <Stack.Screen name="client" options={{ title: 'Join a call' }} />
        <Stack.Screen name="call" options={{ headerShown: false, gestureEnabled: false }} />
      </Stack>
    </>
  );
}
