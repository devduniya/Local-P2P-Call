import { getContainer } from '@/di/container';
import { ClientScreen } from '@/presentation/screens/ClientScreen';
import { useScreenViewModel } from '@/presentation/viewmodels/ViewModel';

export default function ClientRoute() {
  const viewModel = useScreenViewModel(getContainer().createClientViewModel);
  return <ClientScreen viewModel={viewModel} />;
}
