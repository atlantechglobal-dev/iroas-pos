import json

import frappe
from frappe import _
from frappe.utils import flt

STAFF_ROLES = ("URY Cashier", "URY Captain", "URY Manager")
UNLIMITED_ROLES = {"System Manager", "Administrator"}


def _key(pos_profile):
    return f"iroas_discount_limits::{pos_profile}"


def _load(pos_profile):
    raw = frappe.db.get_default(_key(pos_profile))
    try:
        data = json.loads(raw) if raw else {}
    except ValueError:
        data = {}
    return {"limits": data.get("limits") or {}, "exempt": data.get("exempt") or []}


def _profile_for_session(pos_profile):
    if not pos_profile or not frappe.db.exists("POS Profile", pos_profile):
        frappe.throw(_("POS Profile not found."), frappe.DoesNotExistError)
    if not frappe.has_permission("POS Profile", "write", doc=pos_profile):
        frappe.throw(_("You do not have permission to change discount rules."), frappe.PermissionError)
    return pos_profile


@frappe.whitelist()
def get_discount_limits(pos_profile):
    _profile_for_session(pos_profile)
    return _load(pos_profile)["limits"]


@frappe.whitelist()
def set_discount_limits(pos_profile, limits):
    """Max bill discount % per URY role. The calling (IROAS integration) user is exempt: it acts for the owner."""
    _profile_for_session(pos_profile)
    if isinstance(limits, str):
        limits = frappe.parse_json(limits)
    clean = {}
    for role in STAFF_ROLES:
        value = flt((limits or {}).get(role, 0), 2)
        if value < 0 or value > 100:
            frappe.throw(_("Discount limits must be between 0 and 100%."))
        clean[role] = value
    data = _load(pos_profile)
    exempt = sorted(set(data["exempt"]) | {frappe.session.user})
    frappe.db.set_default(_key(pos_profile), json.dumps({"limits": clean, "exempt": exempt}))
    return clean


def _discount_percent(doc):
    pct = flt(doc.get("additional_discount_percentage"))
    if pct:
        return pct
    amount = flt(doc.get("discount_amount"))
    base = flt(doc.get("total")) or flt(doc.get("net_total"))
    return (amount / base * 100) if amount and base else 0


def validate_discount(doc, method=None):
    pct = _discount_percent(doc)
    if pct <= 0 or not doc.get("pos_profile"):
        return
    rules = _load(doc.pos_profile)
    if not rules["limits"]:
        return
    user = frappe.session.user
    if user in rules["exempt"]:
        return
    roles = set(frappe.get_roles(user))
    if roles & UNLIMITED_ROLES:
        return
    held = [r for r in STAFF_ROLES if r in roles]
    if not held:
        return
    allowed = max(flt(rules["limits"].get(r, 0)) for r in held)
    if pct > allowed + 0.001:
        who = _("the owner") if "URY Manager" in held else _("a manager")
        frappe.throw(
            _("Your role can give at most {0}% discount. Ask {1} to apply {2}%.").format(
                frappe.format(allowed, {"fieldtype": "Float", "precision": 2}), who, frappe.format(pct, {"fieldtype": "Float", "precision": 2})
            ),
            title=_("Discount limit"),
        )
