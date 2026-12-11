/**
 * The sites list. A real table so the header cells name each column for screen readers, with the
 * Status column present only when there is a cloud row to describe.
 */
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from '@/core/components/ui/table';
import { SiteRowItem, type SiteRowItemProps } from './SiteRowItem';
import type { SiteRow } from './siteRows';

function SkeletonRow({ showStatus }: { showStatus: boolean }) {
  return (
    <tr className="border-b" aria-hidden="true">
      <td className="p-3">
        <span className="block h-4 w-40 animate-pulse rounded bg-muted" />
        <span className="mt-2 block h-3 w-28 animate-pulse rounded bg-muted" />
      </td>
      {showStatus ? (
        <td className="p-3">
          <span className="block h-3 w-24 animate-pulse rounded bg-muted" />
        </td>
      ) : null}
      <td className="p-3">
        <span className="block h-3 w-28 animate-pulse rounded bg-muted" />
      </td>
      <td className="p-3">
        <span className="ml-auto block h-8 w-20 animate-pulse rounded-full bg-muted" />
      </td>
    </tr>
  );
}

export interface SitesTableProps extends Omit<SiteRowItemProps, 'row' | 'showStatus'> {
  rows: SiteRow[];
  showStatus: boolean;
  /** Two skeleton rows while the cloud list loads; local rows render at once. */
  loading?: boolean;
}

export function SitesTable({ rows, showStatus, loading = false, ...rowActions }: SitesTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-[48%]">Site</TableHead>
          {showStatus ? <TableHead className="w-[22%]">Status</TableHead> : null}
          <TableHead className="w-[20%]">Updated</TableHead>
          <TableHead className="text-right">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {loading ? (
          <>
            <SkeletonRow showStatus={showStatus} />
            <SkeletonRow showStatus={showStatus} />
          </>
        ) : null}

        {rows.map((row) => (
          <SiteRowItem key={row.key} row={row} showStatus={showStatus} {...rowActions} />
        ))}
      </TableBody>
    </Table>
  );
}
