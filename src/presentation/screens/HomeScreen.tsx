import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Screen } from '../components/Screen';
import { ActionTile, Banner, Button, Card, Field, SectionLabel } from '../components/ui';
import { colors, spacing, typography } from '../theme/theme';
import type { HomeViewModel } from '../viewmodels/HomeViewModel';
import { useViewModel } from '../viewmodels/ViewModel';

export function HomeScreen({ viewModel }: { readonly viewModel: HomeViewModel }) {
  const state = useViewModel(viewModel);
  const router = useRouter();
  const [name, setName] = useState(state.deviceName);

  return (
    <Screen scroll>
      <View style={styles.hero}>
        <Text style={[typography.label, styles.eyebrow]}>Local P2P Call</Text>
        <Text style={typography.display}>Call a nearby phone</Text>
        <Text style={typography.caption}>
          Video calls between phones on the same Wi-Fi. No internet connection or account needed.
        </Text>
      </View>

      {!state.online ? (
        <Banner tone="warning" message="Not connected to Wi-Fi. Calls need a local network." />
      ) : null}

      {state.activeSession === 'call' ? (
        <Banner message={`${state.activeLabel ?? 'Call'} in progress.`}>
          <Button label="Return to call" tone="secondary" onPress={() => router.push('/call')} />
        </Banner>
      ) : null}

      {state.activeSession === 'hosting' ? (
        <Banner message="This phone is hosting a call.">
          <Button label="Open host screen" tone="secondary" onPress={() => router.push('/host')} />
        </Banner>
      ) : null}

      <View style={styles.section}>
        <SectionLabel>This phone</SectionLabel>
        <Card>
          <Field
            label="Name"
            placeholder="Phone name"
            value={name}
            maxLength={40}
            onChangeText={(value) => {
              setName(value);
              viewModel.setDeviceName(value);
            }}
          />
          <Text style={typography.caption}>Shown to the other phone during a call.</Text>
        </Card>
      </View>

      <View style={styles.section}>
        <SectionLabel>Start or join</SectionLabel>
        <View style={styles.actions}>
          <ActionTile
            tone="primary"
            title="Host a call"
            detail="Show an address for the other phone to join."
            onPress={() => router.push('/host')}
          />
          <ActionTile
            title="Join a call"
            detail="Pick a nearby host, or type its address."
            onPress={() => router.push('/client')}
          />
        </View>
      </View>

      <Text style={[typography.caption, styles.footer]}>
        Both phones must be on the same Wi-Fi network. If discovery is blocked, join by entering the host address.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  eyebrow: {
    color: colors.accent,
  },
  section: {
    gap: spacing.md,
  },
  actions: {
    gap: spacing.md,
  },
  footer: {
    marginTop: 'auto',
  },
});
