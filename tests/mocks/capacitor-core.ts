export interface PluginListenerHandle {
  remove: () => Promise<void>;
}

export const Capacitor = {
  isNativePlatform: () => false,
  getPlatform: () => "web",
  convertFileSrc: (src: string) => src,
};

export const registerPlugin = <T>() =>
  new Proxy(
    {},
    {
      get: (_target, prop) => {
        if (prop === "then") return undefined;
        return async () => ({});
      },
    },
  ) as T;

export const SystemBars = {
  setStyle: async () => ({}),
  setBackground: async () => ({}),
};

export const SystemBarsStyle = {
  Light: "LIGHT",
  Dark: "DARK",
};
