/** Resolve workspace preferences and system motion settings. */
export function resolveAppearance(preferences = {}, system = {}) {
  return {
    reducedMotion: Boolean(system.reducedMotion) || preferences.motion === 'reduced',
    motion: preferences.motion === 'reduced' ? 'reduced' : 'system',
    sidebarLayout: preferences.sidebarLayout === 'horizontal' ? 'horizontal' : 'vertical',
  };
}
export function appearancePatch(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !['motion', 'cloneStorage', 'sidebarLayout'].includes(key))) throw new Error('Invalid UI settings.');
  if ('motion' in value && !['system', 'reduced'].includes(value.motion) || 'cloneStorage' in value && !['permanent', 'temporary'].includes(value.cloneStorage) ||
      'sidebarLayout' in value && !['vertical', 'horizontal'].includes(value.sidebarLayout)) throw new Error('Invalid UI setting value.');
  return value;
}
