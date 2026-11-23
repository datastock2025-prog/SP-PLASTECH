import {
  WarehouseLocation,
  InventoryStockItem,
  StockMovementLedgerEntry,
  PutawayTask,
  PickPackTask,
  CycleCountSession,
  QuarantineLotRecord,
  RegrindScrapRun,
  SubcontractOrder,
} from '../types/warehouse';

// Clean live warehouse locations (No fake placeholder zones). Populated from
// the live warehouse-locations API; kept as an empty array for type/back-compat.
export const INITIAL_WAREHOUSE_LOCATIONS: WarehouseLocation[] = [];

// Clean live inventory data (No fake placeholder items)
export const INITIAL_INVENTORY_STOCK: InventoryStockItem[] = [];

export const INITIAL_PUTAWAY_TASKS: PutawayTask[] = [];

export const INITIAL_PICK_PACK_TASKS: PickPackTask[] = [];

export const INITIAL_CYCLE_COUNTS: CycleCountSession[] = [];

// Clean live quarantine lots (No fake placeholder lots). Populated from the
// live quarantine-lots API; kept as an empty array for type/back-compat.
export const INITIAL_QUARANTINE_LOTS: QuarantineLotRecord[] = [];

export const INITIAL_REGRIND_RUNS: RegrindScrapRun[] = [];

export const INITIAL_SUBCONTRACT_ORDERS: SubcontractOrder[] = [];

export const INITIAL_STOCK_MOVEMENT_LEDGER: StockMovementLedgerEntry[] = [];
