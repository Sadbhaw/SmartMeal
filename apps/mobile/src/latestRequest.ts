/** Tracks async requests so only the newest request may update screen state. */
export class LatestRequestGate {
  private version = 0;

  begin(): number {
    this.version += 1;
    return this.version;
  }

  isCurrent(request: number): boolean {
    return request === this.version;
  }

  invalidate(): void {
    this.version += 1;
  }
}

export const DEBOUNCED_SEARCH_DELAY_MS = 300;

export const scheduleDebouncedTask = (task: () => void, delay = DEBOUNCED_SEARCH_DELAY_MS): (() => void) => {
  const timeout = setTimeout(task, delay);
  return () => clearTimeout(timeout);
};

export const runLatestRequest = async <T>(
  request: number,
  gate: LatestRequestGate,
  execute: () => Promise<T>,
  onSuccess: (value: T) => void,
  onError: (error: unknown) => void,
  onSettled: () => void,
): Promise<void> => {
  try {
    const result = await execute();
    if (gate.isCurrent(request)) onSuccess(result);
  } catch (error) {
    if (gate.isCurrent(request)) onError(error);
  } finally {
    if (gate.isCurrent(request)) onSettled();
  }
};
