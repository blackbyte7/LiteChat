import { useEffect } from 'react';
import { useApiKeys, useRemoteModels, useSettings } from './hooks/useStorage';
import { applyTheme } from './theme';
import { SettingsPanel } from './components/SettingsPanel';

export function OptionsPage() {
  const { value: settings, loaded } = useSettings();
  const { value: keys, loaded: keysLoaded } = useApiKeys();
  const { value: remote } = useRemoteModels();

  useEffect(() => {
    if (loaded) applyTheme(settings.theme);
  }, [settings.theme, loaded]);

  if (!loaded || !keysLoaded) return null;
  return <SettingsPanel settings={settings} keys={keys} remote={remote} />;
}
