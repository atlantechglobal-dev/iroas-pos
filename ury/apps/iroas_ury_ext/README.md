# iroas_ury_ext

Server-side additions to URY that IROAS needs and URY does not provide.

| Method | Purpose |
|---|---|
| `iroas_ury_ext.api.orders.cancel_open_order(invoice_id, reason)` | Cancel an open (draft, unpaid) order in one step: cancels its KOTs, releases stock reservations and tables, and marks the draft invoice cancelled. URY's own `cancel_order` submits the draft first, which ERPNext rejects when nothing is paid. |
| `iroas_ury_ext.api.menu.stock_menu_item(item_code, qty)` | Make a menu item sellable on the session user's branch and optionally receive stock. |
| `iroas_ury_ext.api.combos.list_combos()` / `save_combo(...)` / `set_combo_available(...)` / `delete_combo(item_code)` | Combos for the session user's branch: a non-stock Item with a Product Bundle (stock comes out of each component when sold), an "Always Available" production config so URY sells it, and a row on the active menu. |

Install on a site: `bench get-app <path-or-url>` then `bench --site <site> install-app iroas_ury_ext`.
