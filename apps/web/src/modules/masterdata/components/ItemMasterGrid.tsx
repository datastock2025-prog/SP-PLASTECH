import React, { useMemo } from 'react';
import {
  useTable,
  tableFeatures,
  rowSortingFeature,
  columnFilteringFeature,
  rowSelectionFeature,
  createSortedRowModel,
  createFilteredRowModel,
  createColumnHelper,
  type ColumnDef,
  type SortingState,
  type RowSelectionState,
} from '@tanstack/react-table';
import { ArrowUpDown, Factory, Edit2, History, Copy, Layers, Trash2 } from 'lucide-react';
import { ItemMaster, ApprovalStatus } from '@/src/types';
import { renderRoutingBadge } from './ItemMasterGridRow';

/**
 * Item Master grid powered by TanStack Table v9 (MIT).
 *
 * Uses the current v9 API: `useTable` + `tableFeatures({...})` with explicit,
 * tree-shakeable feature slots (sorting, filtering, row selection).
 *
 * The table engine owns column definitions, sorting state, filtering and row
 * selection. Data + pagination remain server-driven (BFF
 * `/bff/masterdata/items-workspace`) so we never fetch the whole catalog into
 * the browser (avoids N+1 / O(n) client work).
 *
 * `manualSorting` / `manualFiltering` are enabled: the table emits sort/filter
 * state and the parent maps it onto the server query params.
 */

// Static feature registration (recommended by TanStack: define once, outside render).
const features = tableFeatures({
  rowSortingFeature,
  columnFilteringFeature,
  rowSelectionFeature,
  sortedRowModel: createSortedRowModel(),
  filteredRowModel: createFilteredRowModel(),
});

export interface ItemMasterGridProps {
  items: ItemMaster[];
  /** Server-side sort field (e.g. 'code' | 'name' | 'createdAt'). */
  sortField: string;
  sortDirection: 'asc' | 'desc';
  onSortChange: (field: string, direction: 'asc' | 'desc') => void;
  selectedCodes: string[];
  onToggleSelect: (code: string, checked: boolean) => void;
  onToggleSelectAll: (codes: string[], checked: boolean) => void;
  onNavigateDetail: (code: string) => void;
  onOpenAudit: (item: ItemMaster) => void;
  onQuickModify: (item: ItemMaster) => void;
  onCloneItem: (item: ItemMaster) => void;
  onOpenMfgBomWizard: (item: ItemMaster) => void;
  onDeleteItem: (item: ItemMaster) => void;
  renderStatusBadge: (status: string) => React.ReactNode;
  renderApprovalBadge: (approval: ApprovalStatus, itm?: ItemMaster) => React.ReactNode;
  /** Optional empty/error/skeleton slot rendered inside the table body. */
  emptyContent?: React.ReactNode;
  isError?: boolean;
  errorContent?: React.ReactNode;
  isLoading?: boolean;
  skeletonRows?: number;
}

const columnHelper = createColumnHelper<typeof features, ItemMaster>();

export const ItemMasterGrid: React.FC<ItemMasterGridProps> = ({
  items,
  sortField,
  sortDirection,
  onSortChange,
  selectedCodes,
  onToggleSelect,
  onToggleSelectAll,
  onNavigateDetail,
  onOpenAudit,
  onQuickModify,
  onCloneItem,
  onOpenMfgBomWizard,
  onDeleteItem,
  renderStatusBadge,
  renderApprovalBadge,
  emptyContent,
  isError,
  errorContent,
  isLoading,
  skeletonRows = 8,
}) => {
  const columns = useMemo<ColumnDef<typeof features, ItemMaster, any>[]>(
    () => [
      columnHelper.display({
        id: 'select',
        header: ({ table }) => (
          <input
            type="checkbox"
            checked={table.getIsAllRowsSelected()}
            ref={(el) => {
              if (el) el.indeterminate = table.getIsSomeRowsSelected() && !table.getIsAllRowsSelected();
            }}
            onChange={(e) => {
              const checked = e.target.checked;
              table.toggleAllRowsSelected(checked);
              onToggleSelectAll(
                items.map((i) => i.code),
                checked,
              );
            }}
            className="rounded text-[#0F8B8D]"
          />
        ),
        cell: ({ row }) => (
          <input
            type="checkbox"
            checked={row.getIsSelected()}
            onChange={(e) => {
              row.toggleSelected(e.target.checked);
              onToggleSelect(row.original.code, e.target.checked);
            }}
            onClick={(e) => e.stopPropagation()}
            className="rounded text-[#0F8B8D]"
          />
        ),
      }),
      columnHelper.accessor('code', {
        id: 'code',
        header: 'Item Code',
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            <span className="font-mono font-bold text-[#0F8B8D]">{row.original.code}</span>
            <Edit2 className="w-3 h-3 opacity-0 group-hover:opacity-100 text-amber-600 transition-opacity" />
          </div>
        ),
      }),
      columnHelper.accessor('name', {
        id: 'name',
        header: 'Item Name & Family',
        cell: ({ row }) => {
          const item = row.original;
          return (
            <>
              <div className="font-bold text-[#14213D] flex items-center gap-1.5 group-hover:text-[#0F8B8D] transition-colors">
                {item.icon && typeof item.icon === 'string' && item.icon.length <= 3 && (
                  <span className="text-sm">{item.icon}</span>
                )}
                <span>{item.name}</span>
              </div>
              <div className="text-[11px] text-[#6B7280] flex items-center gap-1.5 flex-wrap mt-0.5">
                <span>{item.cat}</span>
                {item.resinType && (
                  <span className="font-mono text-[10px] text-blue-700 bg-blue-50 px-1 rounded">
                    {item.resinType}
                  </span>
                )}
                {renderRoutingBadge(item)}
              </div>
            </>
          );
        },
      }),
      columnHelper.accessor((row) => row.plant || '', {
        id: 'plant',
        header: 'Plant / Unit',
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5 font-semibold text-slate-700 text-xs">
            <Factory className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="truncate max-w-[140px]">{row.original.plant || '—'}</span>
          </div>
        ),
      }),
      columnHelper.accessor((row) => row.wh || '', {
        id: 'wh',
        header: 'Warehouse',
        cell: ({ row }) => <span className="font-mono text-xs text-[#6B7280]">{row.original.wh}</span>,
      }),
      columnHelper.accessor((row) => row.status || '', {
        id: 'status',
        header: 'Status',
        cell: ({ row }) => <div className="text-center">{renderStatusBadge(row.original.status)}</div>,
      }),
      columnHelper.accessor((row) => row.approval || '', {
        id: 'approval',
        header: 'Approval',
        cell: ({ row }) => (
          <div className="text-center">{renderApprovalBadge(row.original.approval, row.original)}</div>
        ),
      }),
      columnHelper.display({
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="item-master-grid-actions flex items-center justify-end gap-1">
              <button
                className="p-1 text-[#6B7280] hover:text-[#0F8B8D] hover:bg-teal-50 rounded transition-colors"
                title="View Item Change & Approval Ledger (When, Who Raised, Who Approved)"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenAudit(item);
                }}
              >
                <History className="w-3.5 h-3.5 text-[#0F8B8D]" />
              </button>
              <button
                className="p-1 text-[#6B7280] hover:text-[#E8622C] hover:bg-orange-50 rounded transition-colors"
                title="Quick Modify SKU & Tooling"
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickModify(item);
                }}
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
              <button
                className="p-1 text-[#6B7280] hover:text-[#0066CC] hover:bg-blue-50 rounded transition-colors"
                title="Clone / Duplicate Item"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloneItem(item);
                }}
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                className="p-1 text-[#6B7280] hover:text-[#0F8B8D] hover:bg-teal-50 rounded transition-colors"
                title="Create / View Manufacturing BOM"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenMfgBomWizard(item);
                }}
              >
                <Layers className="w-3.5 h-3.5" />
              </button>
              <button
                className="p-1 text-[#6B7280] hover:text-rose-600 hover:bg-rose-50 rounded transition-colors"
                title="Delete SKU"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteItem(item);
                }}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        },
      }),
    ],
    [
      items,
      onToggleSelectAll,
      onToggleSelect,
      onOpenAudit,
      onQuickModify,
      onCloneItem,
      onOpenMfgBomWizard,
      onDeleteItem,
      renderStatusBadge,
      renderApprovalBadge,
    ],
  );

  const sorting = useMemo<SortingState>(
    () => (sortField ? [{ id: sortField, desc: sortDirection === 'desc' }] : []),
    [sortField, sortDirection],
  );

  const rowSelection = useMemo<RowSelectionState>(() => {
    const state: RowSelectionState = {};
    for (const code of selectedCodes) state[code] = true;
    return state;
  }, [selectedCodes]);

  const table = useTable({
    features,
    data: items,
    columns,
    state: { sorting, rowSelection },
    getRowId: (row) => row.code,
    manualSorting: true,
    manualFiltering: true,
    enableMultiSort: false,
    onSortingChange: (updater) => {
      const next = typeof updater === 'function' ? updater(sorting) : updater;
      const first = next[0];
      if (first) onSortChange(first.id, first.desc ? 'desc' : 'asc');
    },
  });

  const headerGroups = table.getHeaderGroups();
  const rows = table.getRowModel().rows;
  const colCount = table.getAllColumns().length;

  return (
    <table className="item-master-grid-table w-full text-left text-xs border-collapse">
      <thead>
        {headerGroups.map((headerGroup) => (
          <tr
            key={headerGroup.id}
            className="bg-[#F6F4EF] border-b border-[#E4E0D6] text-[#4B5563] font-bold text-[11px] uppercase tracking-wider select-none"
          >
            {headerGroup.headers.map((header) => {
              const canSort = header.column.getCanSort();
              const isRight = header.column.id === 'actions';
              const isCenter = header.column.id === 'status' || header.column.id === 'approval';
              return (
                <th
                  key={header.id}
                  className={`p-3 ${header.column.id === 'select' ? 'w-8 text-center' : ''} ${
                    isRight ? 'text-right w-32' : ''
                  } ${isCenter ? 'text-center' : ''} ${
                    canSort ? 'cursor-pointer hover:bg-amber-50/50' : ''
                  }`}
                  onClick={canSort ? header.column.getToggleSortingHandler() : undefined}
                >
                  {header.isPlaceholder ? null : canSort ? (
                    <div className={`flex items-center gap-1 ${isRight ? 'justify-end' : ''}`}>
                      {typeof header.column.columnDef.header === 'string'
                        ? header.column.columnDef.header
                        : null}
                      <ArrowUpDown className="w-3 h-3 text-gray-400" />
                    </div>
                  ) : (
                    (header.column.columnDef.header as React.ReactNode)
                  )}
                </th>
              );
            })}
          </tr>
        ))}
      </thead>
      <tbody className="divide-y divide-[#E4E0D6]">
        {isError ? (
          <tr>
            <td colSpan={colCount} className="p-8">
              {errorContent}
            </td>
          </tr>
        ) : isLoading && rows.length === 0 ? (
          Array.from({ length: skeletonRows }).map((_, idx) => (
            <tr
              key={`item-skeleton-${idx}`}
              className="animate-pulse"
              aria-busy="true"
              aria-live="polite"
            >
              <td className="p-3 text-center">
                <div className="w-4 h-4 bg-slate-200 rounded mx-auto" />
              </td>
              <td className="p-3">
                <div className="h-4 w-20 bg-teal-100/80 rounded" />
              </td>
              <td className="p-3">
                <div className="h-4 w-44 bg-slate-200 rounded mb-1" />
                <div className="h-3 w-24 bg-slate-100 rounded" />
              </td>
              <td className="p-3">
                <div className="h-4 w-24 bg-slate-200 rounded" />
              </td>
              <td className="p-3">
                <div className="h-4 w-16 bg-slate-200 rounded" />
              </td>
              <td className="p-3 text-center">
                <div className="h-5 w-16 bg-emerald-100/60 rounded-full mx-auto" />
              </td>
              <td className="p-3 text-center">
                <div className="h-5 w-20 bg-emerald-100/60 rounded-full mx-auto" />
              </td>
              <td className="p-3 text-right">
                <div className="h-6 w-24 bg-slate-100 rounded ml-auto" />
              </td>
            </tr>
          ))
        ) : rows.length > 0 ? (
          rows.map((row) => {
            const item = row.original;
            const isSelected = row.getIsSelected();
            return (
              <tr
                key={row.id}
                className={`item-master-grid-row hover:bg-[#F0F6FF] transition-colors cursor-pointer group ${
                  isSelected ? 'bg-teal-50/40' : ''
                }`}
                onClick={() => onNavigateDetail(item.code)}
                title="Click to view detailed item master info, tooling specs, BOM usage & documents"
              >
                {row.getAllCells().map((cell) => {
                  const isRight = cell.column.id === 'actions';
                  const isSelect = cell.column.id === 'select';
                  return (
                    <td
                      key={cell.id}
                      className={`p-3 ${isSelect ? 'text-center' : ''} ${isRight ? 'text-right' : ''}`}
                      onClick={isRight || isSelect ? (e) => e.stopPropagation() : undefined}
                    >
                      <table.FlexRender cell={cell} />
                    </td>
                  );
                })}
              </tr>
            );
          })
        ) : (
          <tr>
            <td colSpan={colCount}>{emptyContent}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
};
