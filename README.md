# squirrely-widgets

Custom Grist widgets for Squirrely Stash's production stack: orders, dyeing, lot stock, winding, labels, shipping, costs and payroll.

Served by GitHub Pages at `https://rocksrdone.github.io/squirrely-widgets/<file>.html`. Add one to a Grist page as a Custom widget with that URL and **Full document access** (the dilution converter needs only *Read table*). Pages republish a minute or two after a push; hard-refresh Grist to pick it up.

No keys, document ids or customer data belong in this repo — it is public. Widgets get everything through the Grist plugin API at runtime.

## Widgets

| File | What it is | Writes to |
|---|---|---|
| `barcode-desk.html` | Customer Barcodes | Customer_Barcodes, Customers |
| `batch-assignment.html` | Batch Assignment | Dye_Stock, Lot_Allocations, Production_Lots, Recipe_Change_Log, Recipes, Worker_Tasks |
| `batch-planner.html` | Batch Planner | Day_Plan, Work_Order_Lines |
| `bin-audit.html` | Bin Audit | Dye_Stock, Production_Lots |
| `cost-desk.html` | Cost Desk | Cost_Components, Cost_Settings, Purchase_Lines, Purchases, Suppliers, Supplies |
| `customer-audit.html` | Customer Audit | read only |
| `customer-card.html` | Customer Card | Customer_Label_Settings, Customer_Pricing, Customers |
| `day-board.html` |  | Time_Clock |
| `dilution-converter.html` | Dye Dilution Converter | read only |
| `draft-capture.html` | Draft Capture | Production_Lots, Recipe_Dye_Components, Recipes |
| `dye-editor.html` | Dye Library | Dye_Mix_Parts, Dyes |
| `dye-powder.html` | Dye Powder | Dye_Powder, Dyes |
| `dye-prep-sheet.html` | Dye Prep Sheet | read only |
| `dye-station-card.html` | Dye station — what to do | read only |
| `dye-stock.html` | Dye Stock | Dye_Stock |
| `email-templates.html` | Email Templates | Email_Templates |
| `inventory-desk.html` | Inventory Desk | Lot_Allocations, Production_Lots, Recipe_Change_Log, Recipes, Worker_Tasks |
| `jobs.html` | Jobs | Lot_Allocations, Production_Lots, Recipe_Change_Log, Recipes, Worker_Tasks |
| `label-batch.html` | Spool Label Batch | Customer_Barcodes, Customer_Label_Settings, Label_Stock, Label_Templates, Lot_Allocations, Printer_Calibrations, Recipes, Work_Order_Lines |
| `label-setup.html` | Label Template Setup | Label_Templates, Printer_Calibrations |
| `label-test-sheets.html` | Squirrely Stash — label test sheets | read only |
| `layout-designer.html` | Layout Designer | Recipe_Layout_Segments |
| `le-browser.html` | LE Browser | Recipes |
| `listing-desk.html` | Listing Desk | read only |
| `lot-desk.html` | Lot Desk | Lot_Allocations, Production_Lots, Recipe_Change_Log, Recipes, Worker_Tasks |
| `morning-batch-planning.html` | Morning Batch Planning | Lot_Allocations, Production_Lots, Recipe_Change_Log, Recipes, Worker_Tasks |
| `order-builder.html` | Order Builder | Customer_Barcodes, Lot_Allocations, Production_Lots, Work_Order_Lines, Work_Orders |
| `order-picker.html` | Order Picker | Work_Order_Lines, Work_Orders |
| `payroll-hours.html` | Payroll Hours | Payroll_Payments |
| `phase-out-desk.html` | Dye Phase-Out | Dyes, Recipe_Dye_Components |
| `photo-gallery.html` | Photo Gallery | Product_Photos, Work_Order_Lines, Work_Orders |
| `photo-workbench.html` | Photo Workbench | Product_Photos |
| `print-day.html` | Print today's tags & sheets | read only |
| `quick-log.html` | Quick Log | Lot_Allocations, Production_Lots, Recipe_Change_Log, Recipes, Work_Order_Lines, Work_Orders, Worker_Tasks |
| `recipe-builder.html` | Recipe Builder | Dyes, Kettle_Dyes, Kettle_Steps, Product_Photos, Recipe_Change_Log, Recipe_Dye_Components, Recipes |
| `recipe-card.html` | Recipe Card | Dye_Stock, Product_Photos, Recipes |
| `recipe-picker.html` | Recipe Picker | read only |
| `reorder-setup.html` | Reorder Setup | Settings, Supplies |
| `settings-desk.html` | Settings Desk | Settings |
| `ship-preview.html` | Ship Preview | Work_Order_Lines, Work_Orders |
| `shipping-setup.html` | Shipping Setup | Item_Weights, Packaging |
| `shipping-station.html` | Shipping Station | Work_Orders |
| `split-shipment-invoice.html` | Split Shipment Invoice | Customs_Invoices |
| `stock-pull.html` | Stock Pull | Lot_Allocations, Production_Lots, Recipe_Change_Log, Recipes, Worker_Tasks |
| `supply-desk.html` | Supply Desk | read only |
| `vendor-setup.html` | Vendor Setup | Customers, Settings |
| `wind-routing.html` | Back stock tags | Lot_Allocations, Production_Lots, Recipe_Change_Log, Recipes, Work_Order_Lines, Work_Orders, Worker_Tasks |

## Shared scripts

- `settings.js` — reads the `Settings` table (key/value) with defaults, so a missing setting never breaks a widget.
- `stock-ops.js` — lot stock moves and reservations (on hand, hank, vendor, retail, made), shared by Jobs, Lot Desk, Stock Pull, Wind & Box, Quick Log and others.
- `label-draw.js` — label and barcode drawing shared by Label Batch and Barcode Desk.
- `stock-reserve.js` — the one-dye-lot rule for filling order lines from stock; used by Stock Pull, Order Picker's auto-reserve after Refresh from Shopify, and the Day Board.
- `health-checks.js` — the Day Board's read-only Data health checks (lot balance, double counts, closed-but-unpacked, unlinked or undated lines, lines stock could fill).
- `close-check.js` — the "is this order finished?" panel shown before Close order in Order Picker and Quick Log (unpacked spools, unfilled lines, payment, shipment), with Mark packed & close.
- `bag-cards.js`, `photo-push.js`, `photo-status.js`, `dye-mix.js` — bag cards, photo upload/status and dye-mix maths.

`retired/` holds widgets no longer on any page. `n8n/` holds workflow builders.
