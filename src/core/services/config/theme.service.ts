// core/services/theme.service.ts

import type { RJSFSchema } from '@rjsf/utils';
import type { ThemeConfig } from '@/core/types';
import { getJsonAsset } from './configHelpers.service';

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const normalizeSchemaEnumLabels = (schema: RJSFSchema): RJSFSchema => {
  const normalizedEntries = Object.entries(schema).map(([key, value]) => {
    if (Array.isArray(value)) {
      return [
        key,
        value.map((item) => (isPlainObject(item) ? normalizeSchemaEnumLabels(item as RJSFSchema) : item)),
      ];
    }

    if (isPlainObject(value)) {
      return [key, normalizeSchemaEnumLabels(value as RJSFSchema)];
    }

    return [key, value];
  });

  const normalizedSchema = Object.fromEntries(normalizedEntries) as RJSFSchema & {
    enum?: unknown[];
    enumNames?: unknown[];
    oneOf?: unknown[];
  };

  if (
    Array.isArray(normalizedSchema.enum) &&
    Array.isArray(normalizedSchema.enumNames) &&
    normalizedSchema.enum.length === normalizedSchema.enumNames.length &&
    !normalizedSchema.oneOf
  ) {
    normalizedSchema.oneOf = normalizedSchema.enum.map((value, index) => ({
      const: value,
      title: String(normalizedSchema.enumNames?.[index] ?? value),
    }));
    delete normalizedSchema.enum;
    delete normalizedSchema.enumNames;
  }

  return normalizedSchema;
};

// Extract default values from JSON schema
const extractDefaultsFromSchema = (schema: RJSFSchema): Record<string, unknown> => {
  const defaults: Record<string, unknown> = {};
  
  if (schema.properties) {
    Object.entries(schema.properties).forEach(([key, property]) => {
      if (typeof property === 'object' && property !== null && 'default' in property) {
        defaults[key] = property.default;
      }
    });
  }
  
  return defaults;
};

// True when the field has a fixed list of options and `value` is not one of them.
const isOutsideOptions = (field: unknown, value: unknown): boolean => {
  if (!isPlainObject(field)) return false;
  const options = Array.isArray(field.enum)
    ? field.enum
    : Array.isArray(field.oneOf)
      ? field.oneOf.map((option) => (isPlainObject(option) ? option.const : undefined))
      : null;
  return options !== null && !options.includes(value);
};

// Drops the settings still at the old theme's default. New sites save every default, so without this
// the old theme's look would follow the user to a new theme as if they had chosen it.
const withoutDefaults = <T extends Record<string, unknown>>(saved: T, oldSchema: unknown): T => {
  const defaults = isPlainObject(oldSchema) ? extractDefaultsFromSchema(oldSchema as RJSFSchema) : {};
  return Object.fromEntries(
    Object.entries(saved).filter(
      ([key, value]) => !(key in defaults) || JSON.stringify(value) !== JSON.stringify(defaults[key]),
    ),
  ) as T;
};

// The theme being switched away from, or null if it can't be read (it may have been deleted).
const getPreviousTheme = (themeName: string, siteId?: string): Promise<Record<string, unknown> | null> =>
  getThemeData(themeName, siteId).catch(() => null);

// Smart field-by-field config merging
const getMergedThemeConfig = (
  themeSchema: RJSFSchema,
  savedConfig: ThemeConfig['config'],
  isThemeChange: boolean = false
): ThemeConfig['config'] => {
  const defaults = extractDefaultsFromSchema(themeSchema) as ThemeConfig['config'];
  
  if (!isThemeChange) {
    // Same theme: Use saved values, fall back to defaults for missing fields
    return { ...defaults, ...savedConfig };
  }
  
  // Theme change: Field-by-field merge to preserve matching user preferences
  const merged = { ...defaults };
  
  // For each saved setting, check if it exists in the new theme
  Object.entries(savedConfig).forEach(([key, value]) => {
    const fieldExists = themeSchema.properties?.[key];
    const hasValidType = typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
    
    if (fieldExists && hasValidType && !isOutsideOptions(fieldExists, value)) {
      // Field exists in new theme, has a valid type and is one of its options - preserve user's value
      merged[key] = value;
    }
    // If field doesn't exist or has invalid type, use default (already set above)
  });
  
  return merged;
};

// Smart theme data merging (similar to appearance config)
const getMergedThemeData = (
  themeDataSchema: RJSFSchema,
  savedThemeData: Record<string, unknown> = {},
  isThemeChange: boolean = false
): Record<string, unknown> => {
  const defaults = extractDefaultsFromSchema(themeDataSchema);
  
  if (!isThemeChange) {
    // Same theme: Use saved values, fall back to defaults for missing fields
    return { ...defaults, ...savedThemeData };
  }
  
  // Theme change: Field-by-field merge to preserve matching user preferences
  const merged = { ...defaults };
  
  // For each saved setting, check if it exists in the new theme
  Object.entries(savedThemeData).forEach(([key, value]) => {
    const fieldExists = themeDataSchema.properties?.[key];
    
    if (fieldExists) {
      // Field exists in new theme - preserve user's value
      merged[key] = value;
    }
    // If field doesn't exist, use default (already set above)
  });
  
  return merged;
};

// Updated main function with smart merging for appearance config
export const getMergedThemeDataForForm = async (
  themeName: string,
  savedConfig: ThemeConfig['config'] = {},
  currentThemeName?: string,
  siteId?: string
): Promise<{ schema: RJSFSchema | null; initialConfig: ThemeConfig['config'] }> => {
  try {
    // Load the theme data (this function should already exist)
    const themeData = await getThemeData(themeName, siteId);
    const schema = themeData?.appearanceSchema ? normalizeSchemaEnumLabels(themeData.appearanceSchema as RJSFSchema) : null;
    
    if (!schema || !schema.properties) {
      return { schema: null, initialConfig: {} };
    }
    
    // Determine if this is a theme change
    const isThemeChange = Boolean(currentThemeName && currentThemeName !== themeName);
    
    // Use smart merging logic
    const previousTheme = isThemeChange ? await getPreviousTheme(currentThemeName!, siteId) : null;
    const chosenConfig = withoutDefaults(savedConfig, previousTheme?.appearanceSchema);
    const mergedConfig = getMergedThemeConfig(schema, chosenConfig, isThemeChange);
    
    return {
      schema,
      initialConfig: mergedConfig
    };
    
  } catch (error) {
    console.error('Error loading theme data:', error);
    return { schema: null, initialConfig: {} };
  }
};

// New function for theme data schema and merging
export const getMergedThemeDataFieldsForForm = async (
  themeName: string,
  savedThemeData: Record<string, unknown> = {},
  currentThemeName?: string,
  siteId?: string
): Promise<{ schema: RJSFSchema | null; initialData: Record<string, unknown> }> => {
  try {
    // Load the theme data
    const themeData = await getThemeData(themeName, siteId);
    const schema = themeData?.themeDataSchema ? normalizeSchemaEnumLabels(themeData.themeDataSchema as RJSFSchema) : null;
    
    if (!schema || !schema.properties) {
      return { schema: null, initialData: {} };
    }
    
    // Determine if this is a theme change
    const isThemeChange = Boolean(currentThemeName && currentThemeName !== themeName);
    
    // Use smart merging logic
    const previousTheme = isThemeChange ? await getPreviousTheme(currentThemeName!, siteId) : null;
    const chosenData = withoutDefaults(savedThemeData, previousTheme?.themeDataSchema);
    const mergedData = getMergedThemeData(schema, chosenData, isThemeChange);
    
    return {
      schema,
      initialData: mergedData
    };
    
  } catch (error) {
    console.error('Error loading theme data schema:', error);
    return { schema: null, initialData: {} };
  }
};

// Theme name compatibility mapping for migration
const THEME_NAME_MAPPING: Record<string, string> = {
  'docs': 'sparkdocs',
  'default': 'sparksite',
  'sparktype': 'sparksite'
};

// Helper function to normalize theme names for backward compatibility
const normalizeThemeName = (themeName: string): string => {
  return THEME_NAME_MAPPING[themeName] || themeName;
};

// Helper function to get theme data using existing infrastructure
const getThemeData = async (themeName: string, siteId?: string) => {
  // Normalize theme name for backward compatibility
  const normalizedName = normalizeThemeName(themeName);

  if (siteId) {
    const customThemeData = await getJsonAsset<Record<string, unknown>>(
      { siteId },
      'theme',
      normalizedName,
      'theme.json'
    );

    if (customThemeData) {
      return customThemeData;
    }
  }

  // Use the existing infrastructure to load theme.json
  const response = await fetch(`/themes/${normalizedName}/theme.json`);
  if (!response.ok) {
    throw new Error(`Failed to load theme: ${normalizedName} (original: ${themeName})`);
  }
  return response.json();
};
