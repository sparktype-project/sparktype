// src/pages/sites/settings/SettingsLayout.tsx

import { Outlet } from 'react-router-dom';

/**
 * The root of the settings section. The settings list lives in the main sidebar, so this is the
 * page itself, in a scrolling area (a settings page can be taller than the screen, and its save
 * bar sticks to the bottom of this area).
 */
export default function SettingsLayout() {
  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <Outlet />
    </div>
  );
}
