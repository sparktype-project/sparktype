// src/pages/sites/settings/SettingsLayout.tsx

import { Outlet } from 'react-router-dom';

/**
 * The root of the settings section. The settings list lives in the main sidebar, so this is just
 * the page itself.
 */
export default function SettingsLayout() {
  return <Outlet />;
}
