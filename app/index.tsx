import { getContainer } from '@/di/container';
import { HomeScreen } from '@/presentation/screens/HomeScreen';
import { useScreenViewModel } from '@/presentation/viewmodels/ViewModel';

export default function HomeRoute() {
  const viewModel = useScreenViewModel(getContainer().createHomeViewModel);
  return <HomeScreen viewModel={viewModel} />;
}
