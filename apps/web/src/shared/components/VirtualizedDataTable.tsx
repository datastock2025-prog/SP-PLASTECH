// ============================================================================
// §1I Rule #23 (P1) — VirtualizedDataTable
// ============================================================================
// A thin, explicitly-named wrapper over the existing <EntityTable /> in
// virtualized mode. The spec asks for "one wrapper" so large ERP ledgers render
// smoothly without browser memory bloat — that implementation ALREADY EXISTS as
// EntityTable (it uses `@tanstack/react-virtual`'s `useVirtualizer` with
// `rowHeight=44` + `overscan`). Rather than duplicate ~700 lines of grid logic,
// this wrapper is the single named entry point the spec references and simply
// forces the virtualization defaults on.
//
// Usage:
//   <VirtualizedDataTable data={rows} columns={cols} keyExtractor={(r) => r.id} />
//
// The LRU 8-tab cap from Rule #23 lives in the tab store (Rule #18 / row 10g),
// which is not built yet — see the tracker note on row 10o.

import React from 'react';
import { EntityTable, type EntityTableProps } from './EntityTable';

export type VirtualizedDataTableProps<T> = Omit<
  EntityTableProps<T>,
  'virtualized' | 'virtualRowHeight'
> & {
  /** Row height in px. Defaults to 44 (the standard ERP grid row). */
  rowHeight?: number;
};

export function VirtualizedDataTable<T>({
  rowHeight = 44,
  scrollMaxHeight = 'calc(100vh - 320px)',
  ...rest
}: VirtualizedDataTableProps<T>) {
  return (
    <EntityTable<T>
      {...rest}
      virtualized
      virtualRowHeight={rowHeight}
      scrollMaxHeight={scrollMaxHeight}
    />
  );
}

export default VirtualizedDataTable;
