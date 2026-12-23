import path from 'path';
import { THEMES_DIR } from './context.js';

/**
 * Styles for the content blocks every site can use (figures, galleries, columns, callouts, calls
 * to action) and the pager. New themes start with Sparksite's copy, so there is no second copy in
 * the template to fall behind when a block changes.
 */
export const blockStylesPath = path.join(THEMES_DIR, 'sparksite', 'src', 'blocks.css');
