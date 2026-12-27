import { useMemo, useState, type ReactNode } from 'react';
import { EChart, type EChartsOption } from './EChart';
import { Icon, IconButton } from './ui';
import { locale, tr } from '../../../core/i18n';

// ---------------------------------------------------------------------------
// KPI tile
// ---------------------------------------------------------------------------

export function Kpi({
  label,
  value,
  unit,
  delta,
  deltaLabel,
  upIsGood = false,
  foot,
  icon,
}: {
  label: string;
  /** Optional icon shown before the label. */
  icon?: ReactNode;
  value: string;
  unit?: string;
  /** Relative change, e.g. 0.12 for +12%. */
  delta?: number | null;
  deltaLabel?: string;
  upIsGood?: boolean;
  foot?: ReactNode;
}) {
  let deltaNode: ReactNode = null;
  if (delta !== undefined && delta !== null && Number.isFinite(delta)) {
    const flat = Math.abs(delta) < 0.005;
    const good = flat ? 'flat' : delta > 0 === upIsGood ? 'good' : 'bad';
    deltaNode = (
      <span className={`delta ${good}`}>
        {!flat && <Icon name={delta > 0 ? 'arrowUp' : 'arrowDown'} size={12} />}
        {`${delta > 0 ? '+' : ''}${(delta * 100).toLocaleString(locale(), { maximumFractionDigits: 0 })}%`}
      </span>
    );
  }
  return (
    <section className="card kpi">
      <div className="kpi-label">
        {icon}
        {label}
      </div>
      <div className="kpi-value">
        {value}
        {unit && <span className="unit">{unit}</span>}
      </div>
      {(deltaNode || foot) && (
        <div className="kpi-foot">
          {deltaNode}
          {deltaNode && deltaLabel && <span>{deltaLabel}</span>}
          {foot}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Chart card with a table view
// ---------------------------------------------------------------------------

export interface TableSpec {
  columns: Array<{ label: string; num?: boolean }>;
  rows: Array<Array<string>>;
}

export function ChartCard({
  title,
  sub,
  option,
  table,
  actions,
  tall,
  legend,
}: {
  title: string;
  sub?: ReactNode;
  option: EChartsOption;
  table: TableSpec;
  actions?: ReactNode;
  tall?: boolean;
  legend?: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h3 className="card-title">{title}</h3>
          {sub && <div className="card-sub">{sub}</div>}
        </div>
        <div className="toolbar">
          {actions}
          <IconButton icon={asTable ? 'chart' : 'table'} label={asTable ? tr('Προβολή γραφήματος') : tr('Προβολή πίνακα δεδομένων')} onClick={() => setAsTable((v) => !v)} />
        </div>
      </div>
      <div className="card-body">
        {legend}
        {asTable ? (
          <div className="table-wrap" style={{ maxHeight: tall ? 360 : 300 }}>
            <table className="data">
              <thead>
                <tr>
                  {table.columns.map((c) => (
                    <th key={c.label} className={c.num ? 'num' : undefined}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((cell, j) => (
                      <td key={j} className={table.columns[j]?.num ? 'num' : undefined}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EChart option={option} className={tall ? 'chart tall' : 'chart'} ariaLabel={title} />
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Sortable data table
// ---------------------------------------------------------------------------

export interface Column<T> {
  key: string;
  label: string;
  num?: boolean;
  render: (row: T) => ReactNode;
  sort?: (row: T) => number | string;
  width?: number;
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  initialSort,
  rowClass,
  footer,
  empty,
  maxHeight,
}: {
  rows: T[];
  columns: Array<Column<T>>;
  rowKey: (row: T) => string;
  initialSort?: { key: string; dir: 'asc' | 'desc' };
  rowClass?: (row: T) => string | undefined;
  footer?: ReactNode;
  empty?: ReactNode;
  maxHeight?: number;
}) {
  const [sort, setSort] = useState(initialSort);
  const sorted = useMemo(() => {
    const col = columns.find((c) => c.key === sort?.key);
    if (!col?.sort || !sort) return rows;
    const get = col.sort;
    return [...rows].sort((a, b) => {
      const va = get(a);
      const vb = get(b);
      const cmp = va < vb ? -1 : va > vb ? 1 : 0;
      return sort.dir === 'asc' ? cmp : -cmp;
    });
  }, [rows, columns, sort]);
  if (!rows.length && empty) return <>{empty}</>;
  return (
    <div className="table-wrap" style={maxHeight ? { maxHeight } : undefined}>
      <table className="data">
        <thead>
          <tr>
            {columns.map((c) => {
              const active = sort?.key === c.key;
              return (
                <th
                  key={c.key}
                  className={[c.num ? 'num' : '', c.sort ? 'sortable' : ''].join(' ')}
                  style={c.width ? { width: c.width } : undefined}
                  aria-sort={active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  onClick={() => c.sort && setSort({ key: c.key, dir: active && sort!.dir === 'desc' ? 'asc' : 'desc' })}
                >
                  {c.label}
                  {active ? (sort!.dir === 'asc' ? ' ↑' : ' ↓') : ''}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={rowKey(r)} className={rowClass?.(r)}>
              {columns.map((c) => (
                <td key={c.key} className={c.num ? 'num' : c.key === 'actions' ? 'actions' : undefined}>
                  {c.render(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {footer && <tfoot>{footer}</tfoot>}
      </table>
    </div>
  );
}
