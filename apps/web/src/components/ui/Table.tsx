import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';

export interface Column<T> {
  header: ReactNode;
  cell: (row: T) => ReactNode;
  align?: 'left' | 'right';
  className?: string;
}

/** A simple responsive table; rows are clickable when `onRow` is given */
export function Table<T>({
  rows,
  columns,
  rowKey,
  onRow,
  empty,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  onRow?: (row: T) => void;
  empty?: ReactNode;
}) {
  if (rows.length === 0 && empty) return <>{empty}</>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            {columns.map((c, i) => (
              <th key={i} className={cx('px-4 py-2 font-medium whitespace-nowrap', c.align === 'right' && 'text-right', c.className)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              onClick={onRow ? () => onRow(row) : undefined}
              className={cx('border-b border-line last:border-0', onRow && 'cursor-pointer hover:bg-surface-muted')}
            >
              {columns.map((c, i) => (
                <td key={i} className={cx('px-4 py-2.5 align-top', c.align === 'right' && 'text-right tabular-nums', c.className)}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Label/value pairs */
export function Rows({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="divide-y divide-line text-sm">
      {items.map(([k, v], i) => (
        <div key={i} className="flex items-baseline justify-between gap-4 py-2">
          <dt className="text-muted">{k}</dt>
          <dd className="text-right tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Tabs<K extends string>({ value, onChange, items }: { value: K; onChange: (k: K) => void; items: [K, ReactNode][] }) {
  return (
    <div role="tablist" className="mb-4 flex flex-wrap gap-1 border-b border-line">
      {items.map(([k, label]) => (
        <button
          key={k}
          role="tab"
          aria-selected={value === k}
          onClick={() => onChange(k)}
          className={cx(
            '-mb-px border-b-2 px-3 py-2 text-sm font-medium',
            value === k ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-fg',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
