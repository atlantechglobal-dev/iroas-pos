import frappe
from frappe import _
from frappe.utils import flt, get_datetime, now_datetime, nowdate, nowtime
from ury.ury_pos.api import getBranch

MANAGER_ROLES = {"URY Manager", "System Manager"}


def _pending(pos_profile):
    return frappe.db.sql(
        """select name, owner, posting_date, customer, grand_total, is_return, timestamp(posting_date, posting_time) as ts
        from `tabPOS Invoice`
        where pos_profile = %s and docstatus = 1 and status = 'Paid' and ifnull(consolidated_invoice, '') = ''
        order by ts""",
        (pos_profile,),
        as_dict=True,
    )


def _reconciliation(profile, invoice_names):
    paid = {}
    if invoice_names:
        for row in frappe.get_all(
            "Sales Invoice Payment",
            filters={"parent": ["in", invoice_names], "parenttype": "POS Invoice"},
            fields=["mode_of_payment", "amount"],
        ):
            paid[row.mode_of_payment] = paid.get(row.mode_of_payment, 0) + flt(row.amount)
    modes = [p.mode_of_payment for p in profile.payments] or list(paid)
    for mode in paid:
        if mode not in modes:
            modes.append(mode)
    return [
        {"mode_of_payment": m, "opening_amount": 0, "expected_amount": flt(paid.get(m), 2), "closing_amount": flt(paid.get(m), 2)}
        for m in modes
    ]


@frappe.whitelist()
def pending_sales(pos_profile):
    _check(pos_profile)
    rows = _pending(pos_profile)
    owners = {}
    for r in rows:
        owners[r.owner] = owners.get(r.owner, 0) + 1
    return {"invoices": len(rows), "owners": owners}


def _check(pos_profile):
    if not MANAGER_ROLES & set(frappe.get_roles()):
        frappe.throw(_("Only a manager can close sales."), frappe.PermissionError)
    branch = frappe.db.get_value("POS Profile", pos_profile, "branch")
    if not branch or branch != getBranch():
        frappe.throw(_("This POS profile is not on your branch."), frappe.PermissionError)


@frappe.whitelist()
def close_pending_sales(pos_profile):
    """Sub closing per cashier: for every user whose paid POS invoices are still unconsolidated,
    open and close a short POS session in their name so ERPNext consolidates them into a
    Sales Invoice (which posts the stock). Runs only when the profile's shift is closed,
    because ERPNext allows one open session per POS profile."""
    _check(pos_profile)
    if frappe.db.exists("POS Opening Entry", {"pos_profile": pos_profile, "status": "Open", "docstatus": 1}):
        frappe.throw(_("Close the POS shift first."))
    profile = frappe.get_doc("POS Profile", pos_profile)
    by_owner = {}
    for row in _pending(pos_profile):
        by_owner.setdefault(row.owner, []).append(row)

    results = []
    for owner, rows in by_owner.items():
        if owner == "Guest" or not frappe.db.get_value("User", owner, "enabled"):
            results.append({"user": owner, "invoices": len(rows), "status": "skipped", "reason": "user is disabled"})
            continue
        start = get_datetime(rows[0].ts)
        names = [r.name for r in rows]
        opening = frappe.get_doc(
            {
                "doctype": "POS Opening Entry",
                "pos_profile": pos_profile,
                "company": profile.company,
                "user": owner,
                "period_start_date": start,
                "posting_date": nowdate(),
                "balance_details": [{"mode_of_payment": p.mode_of_payment, "opening_amount": 0} for p in profile.payments],
            }
        )
        opening.insert(ignore_permissions=True)
        opening.submit()
        closing = frappe.get_doc(
            {
                "doctype": "POS Closing Entry",
                "pos_opening_entry": opening.name,
                "period_start_date": start,
                "period_end_date": now_datetime(),
                "posting_date": nowdate(),
                "posting_time": nowtime(),
                "pos_profile": pos_profile,
                "user": owner,
                "company": profile.company,
                "pos_invoices": [
                    {"pos_invoice": r.name, "posting_date": r.posting_date, "customer": r.customer, "grand_total": r.grand_total, "is_return": r.is_return}
                    for r in rows
                ],
                "payment_reconciliation": _reconciliation(profile, names),
            }
        )
        closing.insert(ignore_permissions=True)
        closing.submit()
        results.append(
            {
                "user": owner,
                "invoices": len(names),
                "closing": closing.name,
                "status": frappe.db.get_value("POS Closing Entry", closing.name, "status"),
            }
        )
    return results
