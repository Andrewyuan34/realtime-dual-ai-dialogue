export function restartWithoutDelayingUserActivation(
  refreshProvider: () => Promise<void>,
  startPlayback: () => Promise<void>
): Promise<void> {
  void refreshProvider().catch(() => undefined);
  return startPlayback();
}

export interface PreparedPlaybackRetry {
  prepared: boolean;
  resumePrepared: () => Promise<void>;
  refreshProvider: () => Promise<void>;
  restartPlayback: () => Promise<void>;
}

export function retryPreparedPlayback(options: PreparedPlaybackRetry): Promise<void> {
  if (options.prepared) return options.resumePrepared();
  return restartWithoutDelayingUserActivation(
    options.refreshProvider,
    options.restartPlayback
  );
}
