import re

import frappe
from frappe import _
from frappe.utils import cint, flt
from ury.ury.api.ury_availability import get_item_availability
from ury.ury_pos.api import getBranch

COMBO_GROUP = "COMBOS"
MAX_RATE = 1000000
MAX_QTY = 100


def _require_menu_write():
    if not frappe.has_permission("URY Menu", "write"):
        frappe.throw(_("You do not have permission to change the menu."), frappe.PermissionError)


def _branch_context():
    branch = getBranch()
    company = frappe.db.get_value("Branch", branch, "company")
    restaurant = frappe.db.get_value("URY Restaurant", {"branch": branch}, ["name", "active_menu"], as_dict=True)
    if not restaurant or not restaurant.active_menu:
        frappe.throw(_("This branch has no active menu."))
    return branch, company, restaurant.active_menu


def _branch_menu_rows(branch):
    return frappe.db.sql(
        """select mi.name, mi.parent, mi.item, mi.item_name, mi.rate, mi.course, mi.disabled
        from `tabURY Menu Item` mi join `tabURY Menu` m on m.name = mi.parent
        where m.branch = %s order by mi.idx""",
        (branch,),
        as_dict=True,
    )


def _bundle_codes(codes):
    if not codes:
        return set()
    return set(frappe.get_all("Product Bundle", filters={"new_item_code": ["in", list(codes)], "disabled": 0}, pluck="new_item_code"))


def _ensure_group():
    if frappe.db.exists("Item Group", COMBO_GROUP):
        return
    frappe.get_doc(
        {"doctype": "Item Group", "item_group_name": COMBO_GROUP, "parent_item_group": "All Item Groups", "is_group": 0}
    ).insert(ignore_permissions=True)


def _ensure_configuration(item_code, branch):
    values = {
        "active": 1,
        "production_policy": "PRE_PRODUCED",
        "availability_mode": "Always Available",
        "controlled_by_sales_plan": 0,
        "allow_over_plan_sale": 0,
    }
    existing = frappe.db.get_value("URY Item Production Configuration", {"item": item_code, "branch": branch}, "name")
    if existing:
        frappe.db.set_value("URY Item Production Configuration", existing, values)
        return
    template = frappe.get_all(
        "URY Item Production Configuration",
        filters={"branch": branch, "active": 1},
        fields=["department", "production_unit", "sourcing_mode"],
        order_by="creation asc",
        limit=1,
    )
    if not template:
        frappe.throw(_("This branch has no production setup yet. Please contact IROAS support."))
    frappe.get_doc(
        {"doctype": "URY Item Production Configuration", "item": item_code, "branch": branch, **template[0], **values}
    ).insert(ignore_permissions=True)


def _unique_code(name):
    base = "CMB" + re.sub(r"[^A-Za-z0-9]", "", name).upper()[:17]
    for n in range(50):
        code = base if n == 0 else f"{base[:16]}{n + 1}"
        if not frappe.db.exists("Item", code):
            return code
    frappe.throw(_("Choose a different combo name."))


def _clean_components(components, branch):
    if isinstance(components, str):
        components = frappe.parse_json(components)
    rows = _branch_menu_rows(branch)
    on_menu = {row.item for row in rows}
    bundles = _bundle_codes(on_menu)
    merged = {}
    for line in components or []:
        item = str((line or {}).get("item") or "").strip()
        qty = flt((line or {}).get("qty"))
        if not item:
            continue
        if item not in on_menu or item in bundles:
            frappe.throw(_("Choose items from your menu for the combo."))
        if cint(frappe.db.get_value("Item", item, "disabled")):
            frappe.throw(_("{0} is switched off in the POS, so it cannot be in a combo.").format(item))
        if qty <= 0 or qty > MAX_QTY:
            frappe.throw(_("Enter a quantity between 1 and {0}.").format(MAX_QTY))
        merged[item] = merged.get(item, 0) + qty
    if len(merged) < 2 and sum(merged.values()) < 2:
        frappe.throw(_("A combo needs at least two items."))
    return [{"item_code": item, "qty": qty} for item, qty in merged.items()]


def _availability(item_code, branch, company):
    try:
        result = get_item_availability(item_code=item_code, branch=branch, company=company) or {}
    except Exception:
        return None
    if result.get("available_qty") is None:
        return None
    return flt(result.get("available_qty"))


def _set_menu_row(menu_name, code, name, rate, course):
    menu = frappe.get_doc("URY Menu", menu_name)
    row = next((r for r in menu.items if r.item == code), None)
    if row:
        row.item_name = name
        row.rate = rate
        if course:
            row.course = course
        row.disabled = 0
    else:
        menu.append(
            "items",
            {"item": code, "item_name": name, "rate": rate, "course": course, "disabled": 0, "special_dish": 0},
        )
    menu.save(ignore_permissions=True)


@frappe.whitelist()
def list_combos():
    branch, company, active_menu = _branch_context()
    rows = _branch_menu_rows(branch)
    bundles = _bundle_codes({row.item for row in rows})
    names = {row.item: row.item_name for row in rows}
    combos = []
    seen = set()
    for row in rows:
        if row.item not in bundles or row.item in seen:
            continue
        seen.add(row.item)
        parts = frappe.get_all(
            "Product Bundle Item",
            filters={"parent": row.item, "parenttype": "Product Bundle"},
            fields=["item_code", "qty"],
            order_by="idx asc",
        )
        can_make = None
        components = []
        for part in parts:
            stock = _availability(part.item_code, branch, company)
            if stock is not None and flt(part.qty) > 0:
                possible = int(stock // flt(part.qty))
                can_make = possible if can_make is None else min(can_make, possible)
            components.append(
                {
                    "item": part.item_code,
                    "name": names.get(part.item_code) or frappe.db.get_value("Item", part.item_code, "item_name") or part.item_code,
                    "qty": flt(part.qty),
                    "rate": flt(next((r.rate for r in rows if r.item == part.item_code), 0)),
                    "stock": stock,
                }
            )
        combos.append(
            {
                "code": row.item,
                "name": row.item_name or row.item,
                "rate": flt(row.rate),
                "course": row.course or "",
                "menu": row.parent,
                "onActiveMenu": row.parent == active_menu,
                "available": not cint(row.disabled),
                "canMake": max(can_make, 0) if can_make is not None else None,
                "components": components,
            }
        )
    return {"branch": branch, "activeMenu": active_menu, "combos": combos}


@frappe.whitelist()
def save_combo(name, rate, components, course=None, item_code=None):
    _require_menu_write()
    branch, company, active_menu = _branch_context()
    name = re.sub(r"\s+", " ", str(name or "")).strip()[:140]
    course = re.sub(r"\s+", " ", str(course or "")).strip()[:140]
    rate = flt(rate, 2)
    if not name:
        frappe.throw(_("Enter a combo name."))
    if rate <= 0 or rate > MAX_RATE:
        frappe.throw(_("Enter a combo price greater than 0."))
    parts = _clean_components(components, branch)

    code = str(item_code or "").strip()
    if code:
        on_menu = {row.item for row in _branch_menu_rows(branch)}
        if code not in on_menu or code not in _bundle_codes({code}):
            frappe.throw(_("Combo not found."), frappe.DoesNotExistError)
        frappe.db.set_value("Item", code, {"item_name": name, "standard_rate": rate, "disabled": 0})
        bundle = frappe.get_doc("Product Bundle", {"new_item_code": code})
        bundle.set("items", [])
        for part in parts:
            bundle.append("items", part)
        bundle.disabled = 0
        bundle.save(ignore_permissions=True)
        for row in _branch_menu_rows(branch):
            if row.item == code and row.parent != active_menu:
                _set_menu_row(row.parent, code, name, rate, course)
    else:
        _ensure_group()
        code = _unique_code(name)
        frappe.get_doc(
            {
                "doctype": "Item",
                "item_code": code,
                "item_name": name,
                "item_group": COMBO_GROUP,
                "stock_uom": "Nos",
                "is_stock_item": 0,
                "is_sales_item": 1,
                "standard_rate": rate,
                "description": name,
            }
        ).insert(ignore_permissions=True)
        bundle = frappe.get_doc({"doctype": "Product Bundle", "new_item_code": code, "description": name, "items": parts})
        bundle.insert(ignore_permissions=True)

    _ensure_configuration(code, branch)
    _set_menu_row(active_menu, code, name, rate, course)
    return list_combos()


@frappe.whitelist()
def set_combo_available(item_code, available):
    _require_menu_write()
    branch, _company, _menu = _branch_context()
    code = str(item_code or "").strip()
    rows = [row for row in _branch_menu_rows(branch) if row.item == code]
    if not rows or code not in _bundle_codes({code}):
        frappe.throw(_("Combo not found."), frappe.DoesNotExistError)
    for row in rows:
        frappe.db.set_value("URY Menu Item", row.name, "disabled", 0 if cint(available) else 1)
    return list_combos()


@frappe.whitelist()
def delete_combo(item_code):
    _require_menu_write()
    branch, _company, _menu = _branch_context()
    code = str(item_code or "").strip()
    rows = [row for row in _branch_menu_rows(branch) if row.item == code]
    if not rows or code not in _bundle_codes({code}):
        frappe.throw(_("Combo not found."), frappe.DoesNotExistError)
    for menu_name in {row.parent for row in rows}:
        menu = frappe.get_doc("URY Menu", menu_name)
        menu.set("items", [r for r in menu.items if r.item != code])
        menu.save(ignore_permissions=True)
    frappe.db.set_value("Product Bundle", {"new_item_code": code}, "disabled", 1)
    frappe.db.set_value("Item", code, "disabled", 1)
    config = frappe.db.get_value("URY Item Production Configuration", {"item": code, "branch": branch}, "name")
    if config:
        frappe.db.set_value("URY Item Production Configuration", config, "active", 0)
    return list_combos()
