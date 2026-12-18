import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Screen } from '../components/Screen';
import { Banner, Button, SectionLabel, StatusPill, type Tone } from '../components/ui';
import { colors, mix, radius, spacing, typography } from '../theme/theme';
import type { CallPhase } from '../../domain/entities/CallSession';
import type { HostViewModel } from '../viewmodels/HostViewModel';
import { useViewModel } from '../viewmodels/ViewModel';

const CALL_PHASES: ReadonlySet<CallPhase> = new Set<CallPhase>(['negotiating', 'connected', 'reconnecting']);

export function HostScreen({ viewModel }: { readonly viewModel: HostViewModel }) {
  const state = useViewModel(viewModel);
  const router = useRouter();

  useEffect(() => {
    if (CALL_PHASES.has(state.phase)) {
      router.replace('/call');
    }
  }, [state.phase, router]);

  const address = state.localAddress && state.listenPort ? `${state.localAddress}:${state.listenPort}` : null;
  const pill = statusPill(state.phase, state.starting);

  return (
    <Screen>
      <View style={styles.header}>
        <StatusPill label={pill.label} tone={pill.tone} />
        <Text style={typography.display}>Share this address</Text>
        <Text style={typography.caption}>The other phone joins a call with it.</Text>
      </View>

      {state.error ? <Banner tone="danger" message={state.error} /> : null}

      <View style={styles.section}>
        <SectionLabel>Address for manual join</SectionLabel>
        <View style={styles.ticket}>
          <Text style={typography.address} selectable numberOfLines={1} adjustsFontSizeToFit>
            {address ?? 'Starting…'}
          </Text>
        </View>
        <View style={styles.statusRow}>
          <View style={[styles.statusDot, { backgroundColor: state.advertised ? colors.success : colors.warning }]} />
          <Text style={[typography.caption, styles.statusText]}>
            {state.advertised
              ? 'Nearby phones can find this host automatically.'
              : 'This phone is not visible to nearby phones. Give the other phone the address above.'}
          </Text>
        </View>
      </View>

      <Text style={[typography.caption, styles.note]}>
        Keep the app open or in the background. The call keeps running while the app holds the foreground service.
      </Text>

      <View style={styles.footer}>
        <Button
          label="Stop hosting"
          tone="danger"
          onPress={async () => {
            await viewModel.stop();
            router.back();
          }}
        />
      </View>
    </Screen>
  );
}

function statusPill(phase: CallPhase, starting: boolean): { label: string; tone: Tone } {
  if (starting) {
    return { label: 'Starting…', tone: 'neutral' };
  }
  if (phase === 'hosting') {
    return { label: 'Waiting for a caller', tone: 'info' };
  }
  return { label: 'Not hosting', tone: 'neutral' };
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.md,
    marginTop: spacing.md,
  },
  section: {
    gap: spacing.md,
  },
  ticket: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: mix(colors.surface, colors.accent, 0.5),
    borderRadius: radius.md,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 6,
  },
  statusText: {
    flex: 1,
  },
  note: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: spacing.lg,
  },
  footer: {
    marginTop: 'auto',
  },
});
