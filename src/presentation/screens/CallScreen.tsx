import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Alert, AppState, BackHandler, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RTCView } from 'react-native-webrtc';
import { Banner, Button, StatusPill, type Tone } from '../components/ui';
import { colors, mix, radius, spacing, typography } from '../theme/theme';
import type { CallViewState } from '../mappers/callViewState';
import type { CallViewModel } from '../viewmodels/CallViewModel';
import { useViewModel } from '../viewmodels/ViewModel';

export function CallScreen({ viewModel }: { readonly viewModel: CallViewModel }) {
  const state = useViewModel(viewModel);
  const router = useRouter();

  const leave = () => {
    const role = viewModel.getState().role;
    viewModel.dismissEnded();
    router.replace(role === 'host' ? '/host' : '/');
  };

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!viewModel.getState().isLive) {
        leave();
        return true;
      }
      confirmHangUp(() => viewModel.hangUp());
      return true;
    });
    return () => subscription.remove();
  }, [viewModel, router]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      viewModel.setInBackground(next !== 'active');
    });
    return () => subscription.remove();
  }, [viewModel]);

  const pill = pillFor(state);

  return (
    <View style={styles.root}>
      {state.remoteStreamUrl ? (
        <RTCView streamURL={state.remoteStreamUrl} style={StyleSheet.absoluteFill} objectFit="cover" zOrder={0} />
      ) : (
        <WaitingView title={state.title} subtitle={state.subtitle} />
      )}

      <View style={styles.topScrim} pointerEvents="none" />

      {state.localStreamUrl && state.cameraOn ? (
        <View style={styles.preview}>
          <RTCView
            streamURL={state.localStreamUrl}
            style={StyleSheet.absoluteFill}
            objectFit="cover"
            mirror={state.frontCamera}
            zOrder={1}
          />
        </View>
      ) : state.isLive ? (
        <View style={[styles.preview, styles.previewOff]}>
          <Text style={typography.caption}>{state.cameraAvailable ? 'Camera off' : 'Audio only'}</Text>
        </View>
      ) : null}

      <SafeAreaView style={styles.overlay} edges={['top', 'bottom']} pointerEvents="box-none">
        <View style={styles.topBar} pointerEvents="box-none">
          <View style={styles.titleBlock}>
            <Text style={styles.titleText} numberOfLines={1}>
              {state.title}
            </Text>
            {state.subtitle && state.isLive ? (
              <Text style={styles.subtitle} numberOfLines={1}>
                {state.subtitle}
              </Text>
            ) : null}
          </View>
          <StatusPill label={pill.label} tone={pill.tone} />
        </View>

        <View style={styles.notices} pointerEvents="box-none">
          {state.reconnecting ? (
            <Banner tone="warning" message="Connection interrupted. Trying to reconnect…" />
          ) : null}
          {state.isLive && !state.remoteMicOn && state.remoteStreamUrl ? (
            <View style={styles.chip}>
              <Text style={styles.chipLabel}>The other phone is muted.</Text>
            </View>
          ) : null}
        </View>

        {state.isLive ? (
          <View style={styles.dock}>
            <View style={styles.toggles}>
              <Control
                label={state.micOn ? 'Mic on' : 'Mic off'}
                active={state.micOn}
                style={styles.toggle}
                onPress={() => viewModel.toggleMic()}
              />
              <Control
                label={state.cameraOn ? 'Cam on' : 'Cam off'}
                active={state.cameraOn}
                disabled={!state.cameraAvailable}
                style={styles.toggle}
                onPress={() => viewModel.toggleCamera()}
              />
              <Control
                label="Flip"
                active
                disabled={!state.cameraAvailable || !state.cameraOn}
                style={styles.toggle}
                onPress={() => viewModel.switchCamera()}
              />
              <Control
                label={state.speakerOn ? 'Speaker' : 'Earpiece'}
                active={state.speakerOn}
                style={styles.toggle}
                onPress={() => viewModel.toggleSpeaker()}
              />
            </View>
            <Control
              label="End call"
              tone="danger"
              active
              style={styles.endButton}
              onPress={() => confirmHangUp(() => viewModel.hangUp())}
            />
          </View>
        ) : (
          <EndedCard state={state} onDone={leave} />
        )}
      </SafeAreaView>
    </View>
  );
}

/** Shown until the other phone's video arrives: concentric rings suggest a signal being searched for. */
function WaitingView({ title, subtitle }: { readonly title: string; readonly subtitle: string | null }) {
  return (
    <View style={[StyleSheet.absoluteFill, styles.waiting]}>
      <View style={styles.signal}>
        <View style={[styles.ring, styles.ringOuter]} />
        <View style={[styles.ring, styles.ringInner]} />
        <View style={styles.signalDot} />
      </View>
      <View style={styles.waitingText}>
        <Text style={[typography.title, styles.waitingTitle]}>{title}</Text>
        {subtitle ? <Text style={[typography.caption, styles.waitingCaption]}>{subtitle}</Text> : null}
      </View>
    </View>
  );
}

function EndedCard({ state, onDone }: { readonly state: CallViewState; readonly onDone: () => void }) {
  return (
    <View style={styles.endedCard}>
      <Text style={typography.title}>{state.title}</Text>
      {state.endMessage ? <Text style={typography.body}>{state.endMessage}</Text> : null}
      <Button label={state.isEnded ? 'Done' : 'Back'} onPress={onDone} />
    </View>
  );
}

function Control({
  label,
  active,
  disabled = false,
  tone = 'neutral',
  style,
  onPress,
}: {
  readonly label: string;
  readonly active: boolean;
  readonly disabled?: boolean;
  readonly tone?: 'neutral' | 'danger';
  readonly style?: StyleProp<ViewStyle>;
  readonly onPress: () => void;
}) {
  // Active controls sit on a raised surface. Inactive ones invert to a light fill, so "off" reads at a glance.
  const background = tone === 'danger' ? colors.danger : active ? colors.surfaceRaised : colors.text;
  const labelColor = tone === 'danger' ? '#FFFFFF' : active ? colors.text : colors.background;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.control,
        { backgroundColor: background, opacity: disabled ? 0.4 : pressed ? 0.8 : 1 },
        style,
      ]}
    >
      <Text style={[styles.controlLabel, { color: labelColor }]}>{label}</Text>
    </Pressable>
  );
}

function confirmHangUp(onConfirm: () => void): void {
  Alert.alert('End this call?', 'The other phone will be disconnected.', [
    { text: 'Keep talking', style: 'cancel' },
    { text: 'End call', style: 'destructive', onPress: onConfirm },
  ]);
}

function pillFor(state: CallViewState): { label: string; tone: Tone } {
  if (state.isEnded) {
    return state.phase === 'failed' ? { label: 'Failed', tone: 'danger' } : { label: 'Ended', tone: 'neutral' };
  }
  switch (state.phase) {
    case 'connected':
      return { label: 'Live', tone: 'success' };
    case 'reconnecting':
      return { label: 'Reconnecting', tone: 'warning' };
    case 'negotiating':
    case 'joining':
      return { label: 'Connecting', tone: 'info' };
    case 'failed':
      return { label: 'Failed', tone: 'danger' };
    case 'ended':
      return { label: 'Ended', tone: 'neutral' };
    default:
      return { label: 'Waiting', tone: 'neutral' };
  }
}

const INNER_RING_COLOR = mix(colors.background, colors.accent, 0.5);

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  waiting: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xl,
    paddingHorizontal: spacing.xl,
  },
  signal: {
    width: 120,
    height: 120,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  ringOuter: {
    width: 120,
    height: 120,
    top: 0,
    left: 0,
    borderColor: mix(colors.background, colors.accent, 0.22),
  },
  ringInner: {
    width: 80,
    height: 80,
    top: 20,
    left: 20,
    borderColor: INNER_RING_COLOR,
  },
  signalDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.accent,
  },
  waitingText: {
    alignItems: 'center',
    gap: spacing.xs,
  },
  waitingTitle: {
    textAlign: 'center',
  },
  waitingCaption: {
    textAlign: 'center',
  },
  preview: {
    position: 'absolute',
    top: 96,
    right: spacing.lg,
    width: 112,
    height: 150,
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  previewOff: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  topScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 150,
    backgroundColor: colors.scrim,
  },
  overlay: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
    gap: spacing.md,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  titleBlock: {
    flex: 1,
    gap: spacing.xs,
  },
  titleText: {
    ...typography.heading,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 6,
  },
  subtitle: {
    ...typography.caption,
    color: colors.text,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 6,
  },
  notices: {
    gap: spacing.sm,
  },
  chip: {
    alignSelf: 'flex-start',
    backgroundColor: colors.overlay,
    borderRadius: radius.pill,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
  },
  chipLabel: {
    ...typography.caption,
    color: colors.text,
  },
  dock: {
    backgroundColor: colors.overlay,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm,
    gap: spacing.sm,
  },
  toggles: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  toggle: {
    flex: 1,
  },
  endButton: {
    alignSelf: 'stretch',
    minHeight: 56,
  },
  control: {
    minHeight: 60,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlLabel: {
    fontFamily: typography.heading.fontFamily,
    fontSize: 13,
    textAlign: 'center',
  },
  endedCard: {
    alignSelf: 'stretch',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.xl,
    gap: spacing.md,
  },
});
