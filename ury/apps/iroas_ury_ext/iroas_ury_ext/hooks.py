app_name = "iroas_ury_ext"
app_title = "IROAS URY Ext"
app_publisher = "Atlantech Global Solutions"
app_description = "IROAS extensions for URY"
app_email = "dev@atlantechglobal.com"
app_license = "MIT"
required_apps = ["ury"]

doc_events = {
    "POS Invoice": {
        "validate": "iroas_ury_ext.api.discounts.validate_discount",
    },
}
