import random
import re

import frappe
from frappe import _

IN_STORE_PREFIX = "20"


def _require_item_write():
    if not frappe.has_permission("Item", "write"):
        frappe.throw(_("You do not have permission to change items."), frappe.PermissionError)


def _clean(barcode):
    code = re.sub(r"\s+", "", str(barcode or ""))
    if not re.fullmatch(r"[0-9A-Za-z\-\.]{4,40}", code):
        frappe.throw(_("That barcode is not valid."))
    return code


def _ean_check_digit(digits12):
    total = sum(int(d) * (3 if i % 2 else 1) for i, d in enumerate(digits12))
    return str((10 - total % 10) % 10)


def _valid_gtin(code):
    if not code.isdigit() or len(code) not in (8, 12, 13, 14):
        return False
    body, check = code[:-1], code[-1]
    total = sum(int(d) * (3 if (len(body) - i) % 2 == 1 else 1) for i, d in enumerate(body))
    return str((10 - total % 10) % 10) == check


def _barcode_type(code):
    if code.isdigit() and len(code) == 13 and _valid_gtin(code):
        return "EAN"
    if code.isdigit() and len(code) == 12 and _valid_gtin(code):
        return "UPC-A"
    return ""


def _owner(code):
    return frappe.db.get_value("Item Barcode", {"barcode": code, "parenttype": "Item"}, "parent")


@frappe.whitelist()
def list_barcodes():
    rows = frappe.get_all(
        "Item Barcode",
        filters={"parenttype": "Item"},
        fields=["parent", "barcode", "barcode_type"],
        order_by="idx asc",
        limit_page_length=20000,
        ignore_permissions=True,
    ) if frappe.has_permission("Item", "read") else []
    out = {}
    for row in rows:
        out.setdefault(row.parent, []).append({"barcode": row.barcode, "type": row.barcode_type or ""})
    return out


@frappe.whitelist()
def lookup(barcode):
    if not frappe.has_permission("Item", "read"):
        frappe.throw(_("Not permitted"), frappe.PermissionError)
    code = _clean(barcode)
    item_code = _owner(code) or (code if frappe.db.exists("Item", code) else None)
    if not item_code:
        return {"barcode": code, "found": False, "gtin": _valid_gtin(code)}
    item = frappe.db.get_value("Item", item_code, ["name", "item_name", "stock_uom", "is_stock_item", "disabled"], as_dict=True)
    return {
        "barcode": code,
        "found": True,
        "item": item.name,
        "itemName": item.item_name,
        "uom": item.stock_uom,
        "isStockItem": bool(item.is_stock_item),
        "disabled": bool(item.disabled),
    }


@frappe.whitelist()
def assign(item_code, barcode):
    _require_item_write()
    code = _clean(barcode)
    if not frappe.db.exists("Item", item_code):
        frappe.throw(_("Item not found."), frappe.DoesNotExistError)
    owner = _owner(code)
    if owner and owner != item_code:
        name = frappe.db.get_value("Item", owner, "item_name") or owner
        frappe.throw(_("This barcode already belongs to {0}.").format(name))
    if owner == item_code:
        return list_barcodes().get(item_code, [])
    item = frappe.get_doc("Item", item_code)
    item.append("barcodes", {"barcode": code, "barcode_type": _barcode_type(code)})
    item.save(ignore_permissions=True)
    return list_barcodes().get(item_code, [])


@frappe.whitelist()
def remove(item_code, barcode):
    _require_item_write()
    item = frappe.get_doc("Item", item_code)
    before = len(item.barcodes)
    item.set("barcodes", [b for b in item.barcodes if b.barcode != barcode])
    if len(item.barcodes) != before:
        item.save(ignore_permissions=True)
    return list_barcodes().get(item_code, [])


@frappe.whitelist()
def generate(item_code):
    """A unique in-store EAN-13 (GS1 prefix 20-29 is reserved for in-store use)."""
    _require_item_write()
    for _attempt in range(50):
        body = IN_STORE_PREFIX + "".join(random.choice("0123456789") for _ in range(10))
        code = body + _ean_check_digit(body)
        if not _owner(code):
            return assign(item_code, code)
    frappe.throw(_("Could not create a unique barcode. Please try again."))
