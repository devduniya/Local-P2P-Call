import { useEffect, useState, useSyncExternalStore } from 'react';

export abstract class ViewModel<S> {
  private current: S;
  private readonly listeners = new Set<() => void>();

  protected constructor(initial: S) {
    this.current = initial;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getState = (): S => this.current;

  abstract activate(): void;

  abstract deactivate(): void;

  protected update(patch: Partial<S>): void {
    this.current = { ...this.current, ...patch };
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}

export function useViewModel<S>(viewModel: ViewModel<S>): S {
  return useSyncExternalStore(viewModel.subscribe, viewModel.getState, viewModel.getState);
}

export function useScreenViewModel<V extends ViewModel<unknown>>(create: () => V): V {
  const [viewModel] = useState(create);
  useEffect(() => {
    viewModel.activate();
    return () => viewModel.deactivate();
  }, [viewModel]);
  return viewModel;
}
