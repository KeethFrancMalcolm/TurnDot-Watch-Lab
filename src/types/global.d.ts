import type { WatchLabApi } from '../../electron/preload';

declare global {
  interface Window {
    watchLab: WatchLabApi;
  }
}

export {};
