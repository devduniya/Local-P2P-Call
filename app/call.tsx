import { getContainer } from '@/di/container';
import { CallScreen } from '@/presentation/screens/CallScreen';
import { useScreenViewModel } from '@/presentation/viewmodels/ViewModel';

export default function CallRoute() {
  const viewModel = useScreenViewModel(getContainer().createCallViewModel);
  return <CallScreen viewModel={viewModel} />;
}
