import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import type { CallPhase } from '../../domain/entities/CallSession';
import type { HostService } from '../../domain/entities/HostService';
import { Screen } from '../components/Screen';
import { Banner, Button, Card, Chevron, Divider, Field, SectionLabel } from '../components/ui';
import { colors, fonts, mix, radius, spacing, typography } from '../theme/theme';
import type { ClientViewModel } from '../viewmodels/ClientViewModel';
import { useViewModel } from '../viewmodels/ViewModel';

const JOINING_PHASES: ReadonlySet<CallPhase> = new Set<CallPhase>(['joining', 'negotiating']);
const CALL_PHASES: ReadonlySet<CallPhase> = new Set<CallPhase>(['negotiating', 'connected', 'reconnecting']);

export function ClientScreen({ viewModel }: { readonly viewModel: ClientViewModel }) {
  const state = useViewModel(viewModel);
  const router = useRouter();
  const [address, setAddress] = useState('');
  const [port, setPort] = useState('');

  useEffect(() => {
    if (CALL_PHASES.has(state.phase)) {
      router.replace('/call');
    }
  }, [state.phase, router]);

  const joining = JOINING_PHASES.has(state.phase);
  const locked = state.busy || joining;

  return (
    <Screen scroll>
      {joining ? (
        <View style={styles.connecting}>
          <View style={styles.row}>
            <ActivityIndicator color={colors.accent} />
            <Text style={typography.heading}>Connecting…</Text>
          </View>
          {state.joiningAddress ? <Text style={typography.caption}>Reaching {state.joiningAddress}</Text> : null}
          <Button label="Cancel" tone="secondary" onPress={() => viewModel.cancel()} />
        </View>
      ) : null}

      {state.error ? <Banner tone="danger" message={state.error} /> : null}

      <View style={styles.section}>
        <SectionLabel>Nearby hosts</SectionLabel>
        {state.hosts.length === 0 ? (
          state.discoveryError ? (
            <Banner tone="warning" message={state.discoveryError} />
          ) : (
            <View style={styles.searching}>
              <ActivityIndicator color={colors.accent} />
              <Text style={[typography.caption, styles.searchingText]}>
                Searching the Wi-Fi network. Make sure the other phone is hosting a call.
              </Text>
            </View>
          )
        ) : (
          <View style={styles.list}>
            {state.hosts.map((host, index) => (
              <View key={host.hostId}>
                {index > 0 ? <Divider /> : null}
                <HostRow host={host} disabled={locked} onPress={() => void viewModel.join(host)} />
              </View>
            ))}
          </View>
        )}
      </View>

      <View style={styles.section}>
        <SectionLabel>Enter an address</SectionLabel>
        <Text style={typography.caption}>Use this when nearby hosts do not appear. The port is on the host screen.</Text>
        <Card>
          <View style={styles.addressRow}>
            <Field
              label="Host address"
              placeholder="192.168.1.20"
              value={address}
              keyboardType="decimal-pad"
              onChangeText={setAddress}
              style={styles.addressField}
            />
            <Field
              label="Port"
              placeholder="Port"
              value={port}
              keyboardType="number-pad"
              maxLength={5}
              onChangeText={setPort}
              style={styles.portField}
            />
          </View>
          <Button
            label="Join by address"
            disabled={locked || address.trim().length === 0 || port.trim().length === 0}
            loading={state.busy}
            onPress={() => void viewModel.joinByAddress(address.trim(), port.trim())}
          />
        </Card>
      </View>
    </Screen>
  );
}

function HostRow({ host, disabled, onPress }: { readonly host: HostService; readonly disabled: boolean; readonly onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Join ${host.name}`}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.host, { opacity: disabled ? 0.5 : 1 }, pressed && !disabled && styles.hostPressed]}
    >
      <View style={styles.hostText}>
        <Text style={typography.heading} numberOfLines={1}>
          {host.name}
        </Text>
        <Text style={styles.hostAddress} numberOfLines={1}>
          {host.address}:{host.port}
        </Text>
      </View>
      <Chevron />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  connecting: {
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: mix(colors.surfaceRaised, colors.accent, 0.4),
    borderRadius: radius.md,
    padding: spacing.lg,
    gap: spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  section: {
    gap: spacing.md,
  },
  searching: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  searchingText: {
    flex: 1,
  },
  list: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  host: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
  },
  hostPressed: {
    backgroundColor: colors.surfaceRaised,
  },
  hostText: {
    flex: 1,
    gap: spacing.xs,
  },
  hostAddress: {
    ...typography.caption,
    fontFamily: fonts.mono,
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  addressField: {
    flex: 2,
  },
  portField: {
    flex: 1,
  },
});
