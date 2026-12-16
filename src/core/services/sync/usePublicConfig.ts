/**
 * React view of the cached public service configuration.
 *
 * The initial value fails closed to `invite`, so a screen never flashes a sign-up form while
 * the request is pending or when it fails.
 */
import { useEffect, useState } from 'react';
import {
  INVITE_ONLY_CONFIG,
  cachedPublicConfig,
  loadPublicConfig,
  type PublicConfig,
} from './publicConfigClient';

export function usePublicConfig(): PublicConfig {
  const [config, setConfig] = useState<PublicConfig>(
    () => cachedPublicConfig() ?? { ...INVITE_ONLY_CONFIG },
  );

  useEffect(() => {
    let active = true;
    const cached = cachedPublicConfig();
    if (cached) {
      setConfig(cached);
      return;
    }

    void loadPublicConfig().then((next) => {
      if (active) setConfig(next);
    });

    return () => {
      active = false;
    };
  }, []);

  return config;
}
