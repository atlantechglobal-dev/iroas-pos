import re

import frappe
from frappe import _
from ury.ury_pos.api import getBranch

STAFF_ROLES = ("URY Manager", "URY Cashier")


def _require_provisioner():
    allowed = frappe.conf.get("iroas_provisioning_users") or []
    if frappe.session.user not in allowed and "System Manager" not in frappe.get_roles():
        frappe.throw(_("This POS login cannot create branches. Please contact IROAS support."), frappe.PermissionError)


def _clean_name(value):
    name = re.sub(r"\s+", " ", str(value or "")).strip()[:60]
    if len(name) < 2 or not re.fullmatch(r"[\w &'().,-]+", name):
        frappe.throw(_("Use letters, numbers and spaces for the branch name."))
    return name


def _slug(value):
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")[:30]


def _copy(doc, **changes):
    data = doc.as_dict(no_default_fields=True)
    for key in ("name", "owner", "creation", "modified", "modified_by", "amended_from"):
        data.pop(key, None)
    for value in data.values():
        if isinstance(value, list):
            for row in value:
                if isinstance(row, dict):
                    for key in ("name", "parent", "creation", "modified", "modified_by", "owner"):
                        row.pop(key, None)
    data.update(changes)
    data["doctype"] = doc.doctype
    return frappe.get_doc(data)


def _warehouse(name, company, abbr):
    full = f"{name} - {abbr}"
    if frappe.db.exists("Warehouse", full):
        return full
    root = frappe.db.get_value("Warehouse", {"company": company, "is_group": 1, "parent_warehouse": ["in", ["", None]]}, "name")
    wh = frappe.get_doc({"doctype": "Warehouse", "warehouse_name": name, "company": company, "parent_warehouse": root, "is_group": 0})
    wh.insert(ignore_permissions=True)
    return wh.name


@frappe.whitelist()
def list_branches():
    """Branches of this company with their restaurant, POS profile and warehouses (read-only)."""
    branch = getBranch()
    company = frappe.db.get_value("Branch", branch, "company")
    out = []
    for b in frappe.get_all("Branch", filters={"company": company}, pluck="name"):
        restaurant = frappe.db.get_value("URY Restaurant", {"branch": b}, ["name", "active_menu"], as_dict=True)
        out.append({"branch": b, "restaurant": restaurant.name if restaurant else None, "activeMenu": restaurant.active_menu if restaurant else None})
    return out


@frappe.whitelist()
def provision_branch(branch_name, address=None, tax_id=None, copy_menu=1):
    """Create a ready-to-sell branch by copying the caller's branch setup. Returns its new POS login."""
    _require_provisioner()
    name = _clean_name(branch_name)
    if frappe.db.exists("Branch", name):
        frappe.throw(_("A branch called {0} already exists.").format(name))

    source_branch = getBranch()
    company = frappe.db.get_value("Branch", source_branch, "company")
    abbr = frappe.db.get_value("Company", company, "abbr")
    source_restaurant = frappe.get_doc("URY Restaurant", frappe.db.get_value("URY Restaurant", {"branch": source_branch}, "name"))
    source_profile_name = frappe.db.get_value("POS Profile", {"restaurant": source_restaurant.name, "disabled": 0}, "name")
    source_profile = frappe.get_doc("POS Profile", source_profile_name)
    source_dept_name = frappe.db.get_value("URY Production Department", {"branch": source_branch, "enabled": 1}, "name")
    source_unit_name = frappe.db.get_value("URY Production Unit", {"branch": source_branch, "enabled": 1}, "name")

    user_email = f"ury-{_slug(name)}-{frappe.generate_hash(length=6).lower()}@iroas.co.za"
    api_secret = frappe.generate_hash(length=24)
    user = frappe.get_doc(
        {
            "doctype": "User",
            "email": user_email,
            "first_name": "IROAS",
            "last_name": name,
            "user_type": "System User",
            "send_welcome_email": 0,
            "enabled": 1,
            "roles": [{"role": r} for r in STAFF_ROLES],
        }
    )
    user.insert(ignore_permissions=True)
    user.api_key = frappe.generate_hash(length=15)
    user.api_secret = api_secret
    user.save(ignore_permissions=True)

    frappe.get_doc({"doctype": "Branch", "branch": name, "company": company, "user": [{"user": user_email}]}).insert(ignore_permissions=True)
    kitchen_wh = _warehouse(f"{name} Kitchen", company, abbr)
    stores_wh = _warehouse(f"{name} Stores", company, abbr)

    room = frappe.get_doc({"doctype": "URY Room", "branch": name})
    room.insert(ignore_permissions=True, set_name=f"{name} Main Floor")

    menu_name = None
    if int(copy_menu or 0) and source_restaurant.active_menu:
        menu = _copy(frappe.get_doc("URY Menu", source_restaurant.active_menu), branch=name)
        menu.insert(ignore_permissions=True, set_name=f"{name} Menu")
        menu_name = menu.name

    restaurant_name = f"{source_restaurant.name.split(' - ')[0]} - {name}"[:140]
    restaurant = _copy(
        source_restaurant,
        name=restaurant_name,
        branch=name,
        active_menu=menu_name,
        default_room=room.name,
        address=None,
        tax_id=(tax_id or "").strip()[:40] or None,
        invoice_series_prefix=f"{_slug(name).upper().replace('-', '')[:6] or 'BR'}-",
        menu_for_room=[],
        order_type_menu=[],
        room_wise_menu=0,
        order_type_wise_menu=0,
    )
    restaurant.insert(ignore_permissions=True, set_name=restaurant_name)

    profile_name = f"{name} Profile"
    profile = _copy(
        source_profile,
        branch=name,
        restaurant=restaurant.name,
        warehouse=kitchen_wh,
        applicable_for_users=[{"user": user_email, "default": 1}],
    )
    profile.insert(ignore_permissions=True, set_name=profile_name)

    dept_name = unit_name = None
    if source_dept_name:
        dept = _copy(frappe.get_doc("URY Production Department", source_dept_name), department_name=f"{name} Kitchen Department", branch=name, department_warehouse=kitchen_wh)
        dept.insert(ignore_permissions=True)
        dept_name = dept.name
    if source_unit_name and dept_name:
        unit = _copy(frappe.get_doc("URY Production Unit", source_unit_name), production=f"{name} Kitchen", department=dept_name, branch=name, pos_profile=profile.name, warehouse=kitchen_wh, assigned_employees=[], printer_settings=[])
        unit.insert(ignore_permissions=True)
        unit_name = unit.name

    if dept_name:
        for cfg in frappe.get_all("URY Item Production Configuration", filters={"branch": source_branch, "active": 1}, pluck="name"):
            src = frappe.get_doc("URY Item Production Configuration", cfg)
            _copy(src, branch=name, department=dept_name, production_unit=unit_name).insert(ignore_permissions=True)

    if frappe.db.exists("URY Branch Operating Schedule", source_branch):
        _copy(frappe.get_doc("URY Branch Operating Schedule", source_branch), branch=name).insert(ignore_permissions=True)

    if address:
        data = frappe.parse_json(address) if isinstance(address, str) else address
        if (data or {}).get("address_line1"):
            addr = frappe.get_doc(
                {
                    "doctype": "Address",
                    "address_title": restaurant.name,
                    "address_type": "Office",
                    "address_line1": str(data.get("address_line1"))[:200],
                    "address_line2": str(data.get("address_line2") or "")[:200],
                    "city": str(data.get("city") or "-")[:100],
                    "state": str(data.get("state") or "")[:100],
                    "pincode": str(data.get("pincode") or "")[:20],
                    "country": data.get("country") or "South Africa",
                    "phone": str(data.get("phone") or "")[:40],
                    "links": [{"link_doctype": "URY Restaurant", "link_name": restaurant.name}],
                }
            )
            addr.insert(ignore_permissions=True)
            frappe.db.set_value("URY Restaurant", restaurant.name, "address", addr.name)

    return {
        "branch": name,
        "restaurant": restaurant.name,
        "posProfile": profile.name,
        "menu": menu_name,
        "warehouses": [kitchen_wh, stores_wh],
        "user": user_email,
        "apiKey": user.api_key,
        "apiSecret": api_secret,
    }
