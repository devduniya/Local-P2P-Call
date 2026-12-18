import { getContainer } from '@/di/container';
import { HostScreen } from '@/presentation/screens/HostScreen';
import { useScreenViewModel } from '@/presentation/viewmodels/ViewModel';

export default function HostRoute() {
  const viewModel = useScreenViewModel(getContainer().createHostViewModel);
  return <HostScreen viewModel={viewModel} />;
}
