# Master-data import drop folder

Put your Excel/CSV files here, then run the importer. **No raw SQL is used** — the
importer writes through Drizzle ORM.

## How to share your data

1. Save each sheet as a separate file named after the table:
   - `items.xlsx` (or `items.csv`)
   - `customers.xlsx`
   - `suppliers.xlsx`
   - `warehouses.xlsx`
   - `machines.xlsx`
2. Drop the files into this folder (`data/import/`).
3. Run the importer from the repo root:

   ```bash
   cd middleware
   npx tsx scripts/import-master-data.ts --dry-run   # validate first, writes nothing
   npx tsx scripts/import-master-data.ts             # real import
   ```

   Import a single table:

   ```bash
   npx tsx scripts/import-master-data.ts items
   ```

## Column headers

Headers are matched case-insensitively and ignore spaces/underscores, so
`Item Code`, `item_code` and `itemcode` all map to the same field. Only a few
columns are required per table:

| Table      | Required columns            | Common optional columns |
|------------|-----------------------------|-------------------------|
| items      | `code`, `name`              | category, unit, stock, cost, selling price, hsn code, resin type, color, supplier, lead time, default warehouse, default bin |
| customers  | `code`, `name`              | customer type, tier, gstin, pan, credit limit, credit days, payment terms, currency |
| suppliers  | `code`, `name`              | type, category, rating, payment terms, currency |
| warehouses | `code`, `name`              | location type, address, plant |
| machines   | `code`, `name`, `tonnage`   | plant, status, brand, model, hourly rate |

Rows are **upserted by `code`** (insert if new, update if the code already exists),
so re-running the importer is safe and idempotent.

## Notes

- The importer attaches every row to the tenant from `TENANT_CODE` (default
  `SP-PLASTECH`) and the default plant. Start the API once so the tenant/plants
  exist before importing.
- Files are read from the first sheet only.
