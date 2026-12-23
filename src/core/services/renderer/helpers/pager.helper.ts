// src/core/services/theme-engine/helpers/pager.helper.ts

import Handlebars from 'handlebars';
import type { SparktypeHelper } from './types';
import type { PaginationData } from '@/core/types';

/**
 * A type guard to check if an unknown value has the shape of PaginationData.
 * @param data The unknown data to check.
 * @returns {boolean} True if the data is valid PaginationData.
 */
function isPaginationData(data: unknown): data is PaginationData {
    if (typeof data !== 'object' || data === null) {
        return false;
    }
    const d = data as PaginationData;
    return (
        typeof d.currentPage === 'number' &&
        typeof d.totalPages === 'number' &&
        typeof d.hasPrevPage === 'boolean' &&
        typeof d.hasNextPage === 'boolean'
    );
}


/**
 * Renders a complete pagination control component.
 * It generates 'Previous' and 'Next' links and a 'Page X of Y' indicator.
 * The links are disabled when not applicable (e.g., on the first or last page).
 * 
 * @example
 * {{{pager pagination}}}
 */
export const pagerHelper: SparktypeHelper = () => ({
  // --- FIX: The function signature now correctly matches SparktypeHelperFunction ---
  pager: function(...args: unknown[]): Handlebars.SafeString {
    // The pagination object is the first argument passed from the template.
    const pagination = args[0];

    // --- FIX: Use the type guard to validate the input ---
    if (!isPaginationData(pagination) || pagination.totalPages <= 1) {
      return new Handlebars.SafeString('');
    }

    const prevPageUrl = pagination.prevPageUrl ?? '#';
    const nextPageUrl = pagination.nextPageUrl ?? '#';

    // Styled by `sparktype-pager` in each theme's blocks.css.
    const link = (url: string | undefined, rel: 'prev' | 'next', label: string) => url
      ? `<a href="${Handlebars.escapeExpression(url)}" rel="${rel}" class="sparktype-pager__link">${label}</a>`
      : `<span class="sparktype-pager__link sparktype-pager__link--disabled" aria-disabled="true">${label}</span>`;

    const pagerHtml = `
      <nav class="sparktype-pager" aria-label="Pagination">
        ${link(pagination.hasPrevPage ? prevPageUrl : undefined, 'prev', '‹ Previous')}
        <span class="sparktype-pager__status">Page ${pagination.currentPage} of ${pagination.totalPages}</span>
        ${link(pagination.hasNextPage ? nextPageUrl : undefined, 'next', 'Next ›')}
      </nav>
    `;

    return new Handlebars.SafeString(pagerHtml);
  }
});