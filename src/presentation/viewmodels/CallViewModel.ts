import type { Unsubscribe } from '@/core/types/Subscription';
import type { CallSnapshot } from '../../domain/entities/CallSession';
import {
  AcknowledgeCallEndUseCase,
  EndCallUseCase,
  SetAppBackgroundStateUseCase,
  SwitchCameraUseCase,
  ToggleCameraUseCase,
  ToggleMicUseCase,
  ToggleSpeakerUseCase,
} from '../../domain/usecases/CallControlUseCases';
import { ObserveCallStateUseCase } from '../../domain/usecases/ObserveUseCases';
import { type CallViewState, describeCall } from '../mappers/callViewState';
import { ViewModel } from './ViewModel';

export class CallViewModel extends ViewModel<CallViewState> {
  private unobserve: Unsubscribe | null = null;

  constructor(
    private readonly observeCall: ObserveCallStateUseCase,
    private readonly endCall: EndCallUseCase,
    private readonly toggleMicUseCase: ToggleMicUseCase,
    private readonly toggleCameraUseCase: ToggleCameraUseCase,
    private readonly switchCameraUseCase: SwitchCameraUseCase,
    private readonly toggleSpeakerUseCase: ToggleSpeakerUseCase,
    private readonly setBackground: SetAppBackgroundStateUseCase,
    private readonly acknowledgeEnd: AcknowledgeCallEndUseCase,
  ) {
    super(describeCall(observeCall.getCurrent()));
  }

  activate(): void {
    if (this.unobserve) {
      return;
    }
    this.unobserve = this.observeCall.subscribe((snapshot) => this.applySnapshot(snapshot));
    this.applySnapshot(this.observeCall.getCurrent());
  }

  deactivate(): void {
    this.unobserve?.();
    this.unobserve = null;
  }

  toggleMic(): void {
    this.toggleMicUseCase.execute();
  }

  toggleCamera(): void {
    this.toggleCameraUseCase.execute();
  }

  switchCamera(): void {
    void this.switchCameraUseCase.execute();
  }

  toggleSpeaker(): void {
    void this.toggleSpeakerUseCase.execute();
  }

  hangUp(): void {
    this.endCall.execute();
  }

  dismissEnded(): void {
    this.acknowledgeEnd.execute();
  }

  setInBackground(inBackground: boolean): void {
    this.setBackground.execute(inBackground);
  }

  private applySnapshot(snapshot: CallSnapshot): void {
    this.update(describeCall(snapshot));
  }
}
