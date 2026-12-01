import { apiRequest } from '@/shared/api/client'

export const restaurantApi = {
  get: () => apiRequest('/restaurant'),
  updateProfile: (payload) => apiRequest('/restaurant/profile', { method: 'PUT', body: payload }),
  updateDomain: (payload) => apiRequest('/restaurant/domain', { method: 'PUT', body: payload }),
  updateBrand: (payload) => apiRequest('/restaurant/brand', { method: 'PUT', body: payload }),
  updateSettings: (payload) => apiRequest('/restaurant/settings', { method: 'PUT', body: payload }),
  launch: () => apiRequest('/restaurant/launch', { method: 'POST' }),
  getOnboardingPayment: () => apiRequest('/restaurant/onboarding-payment'),
  completeOnboardingPayment: (payload) =>
    apiRequest('/restaurant/onboarding-payment', { method: 'POST', body: payload }),
  listReservations: () => apiRequest('/restaurant/reservations'),
  getAvailability: ({ date, guests, includePast = false }) => {
    const q = new URLSearchParams({
      date: String(date || ''),
      guests: String(guests ?? 2),
    })
    if (includePast) q.set('includePast', '1')
    return apiRequest(`/restaurant/availability?${q.toString()}`)
  },
  createReservation: (payload) =>
    apiRequest('/restaurant/reservations', { method: 'POST', body: payload }),
  updateReservation: (id, payload) =>
    apiRequest(`/restaurant/reservations/${id}`, { method: 'PATCH', body: payload }),
  listTables: () => apiRequest('/restaurant/tables'),
  syncTablesFromPos: () => apiRequest('/restaurant/tables/sync-from-pos', { method: 'POST', body: {} }),
  createTable: (payload) => apiRequest('/restaurant/tables', { method: 'POST', body: payload }),
  updateTable: (id, payload) =>
    apiRequest(`/restaurant/tables/${id}`, { method: 'PATCH', body: payload }),
  deleteTable: (id) => apiRequest(`/restaurant/tables/${id}`, { method: 'DELETE' }),
  listPosTables: () => apiRequest('/restaurant/pos-tables'),
  getPosTableOptions: () => apiRequest('/restaurant/pos-tables/options'),
  createPosTable: (payload) => apiRequest('/restaurant/pos-tables', { method: 'POST', body: payload }),
  getDashboard: () => apiRequest('/restaurant/dashboard'),
  getDashboardAll: () => apiRequest('/restaurant/dashboard?scope=all'),
  getPosBranches: () => apiRequest('/restaurant/pos-branches'),
  createPosBranch: (payload) => apiRequest('/restaurant/pos-branches', { method: 'POST', body: payload }),
  getPosMenu: () => apiRequest('/restaurant/pos-menu'),
  getPosMenuOptions: () => apiRequest('/restaurant/pos-menu/options'),
  addPosItemStock: (code, qty) =>
    apiRequest(`/restaurant/pos-menu/items/${encodeURIComponent(code)}/stock`, { method: 'POST', body: { qty } }),
  createPosMenuItem: (payload) => apiRequest('/restaurant/pos-menu/items', { method: 'POST', body: payload }),
  createPosCourse: (payload) => apiRequest('/restaurant/pos-menu/courses', { method: 'POST', body: payload }),
  createPosMenu: (payload) => apiRequest('/restaurant/pos-menu/menus', { method: 'POST', body: payload }),
  updatePosMenuItem: (id, payload) =>
    apiRequest(`/restaurant/pos-menu/items/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload }),
  deletePosMenuItem: (id) =>
    apiRequest(`/restaurant/pos-menu/items/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  setActivePosMenu: (menu) => apiRequest('/restaurant/pos-menu/active', { method: 'POST', body: { menu } }),
  listPosTableQr: () => apiRequest('/restaurant/pos-tables/qr'),
  getPosShift: () => apiRequest('/restaurant/pos-shift'),
  openPosShift: (payload = {}) => apiRequest('/restaurant/pos-shift/open', { method: 'POST', body: payload }),
  closePosShift: () => apiRequest('/restaurant/pos-shift/close', { method: 'POST', body: {} }),
  listPosOrders: () => apiRequest('/restaurant/pos-orders'),
  getPosOrderBill: (invoiceId) =>
    apiRequest(`/restaurant/pos-orders/${encodeURIComponent(invoiceId)}/bill`),
  payPosOrder: (invoiceId, payments) =>
    apiRequest(`/restaurant/pos-orders/${encodeURIComponent(invoiceId)}/pay`, {
      method: 'POST',
      body: { payments },
    }),
  discountPosOrder: (invoiceId, percent) =>
    apiRequest(`/restaurant/pos-orders/${encodeURIComponent(invoiceId)}/discount`, { method: 'POST', body: { percent } }),
  getPosInventory: () => apiRequest('/restaurant/pos-inventory'),
  movePosStock: (payload) => apiRequest('/restaurant/pos-inventory/moves', { method: 'POST', body: payload }),
  createPosStockItem: (payload) => apiRequest('/restaurant/pos-inventory/items', { method: 'POST', body: payload }),
  receiveScannedStock: (payload) => apiRequest('/restaurant/pos-inventory/scan-receive', { method: 'POST', body: payload }),
  lookupBarcode: (code) => apiRequest(`/restaurant/pos-barcodes/lookup?code=${encodeURIComponent(code)}`),
  assignBarcode: (item, barcode) => apiRequest('/restaurant/pos-barcodes', { method: 'POST', body: { item, barcode } }),
  generateBarcode: (item) => apiRequest('/restaurant/pos-barcodes/generate', { method: 'POST', body: { item } }),
  removeBarcode: (item, barcode) => apiRequest('/restaurant/pos-barcodes/remove', { method: 'POST', body: { item, barcode } }),
  getPosCombos: () => apiRequest('/restaurant/pos-combos'),
  createPosCombo: (payload) => apiRequest('/restaurant/pos-combos', { method: 'POST', body: payload }),
  updatePosCombo: (code, payload) =>
    apiRequest(`/restaurant/pos-combos/${encodeURIComponent(code)}`, { method: 'PUT', body: payload }),
  setPosComboAvailable: (code, available) =>
    apiRequest(`/restaurant/pos-combos/${encodeURIComponent(code)}`, { method: 'PATCH', body: { available } }),
  deletePosCombo: (code) => apiRequest(`/restaurant/pos-combos/${encodeURIComponent(code)}`, { method: 'DELETE' }),
  getPosPaymentSetup: () => apiRequest('/restaurant/pos-payment-setup'),
  savePosPaymentModes: (payload) => apiRequest('/restaurant/pos-payment-setup/modes', { method: 'PUT', body: payload }),
  setPosDiscountEnabled: (enabled) =>
    apiRequest('/restaurant/pos-payment-setup/discount', { method: 'PUT', body: { enabled } }),
  savePosPaymentDetails: (mode, details) =>
    apiRequest('/restaurant/pos-payment-setup/details', { method: 'PUT', body: { mode, details } }),
  savePosDiscountLimits: (limits) =>
    apiRequest('/restaurant/pos-payment-setup/discount-limits', { method: 'PUT', body: limits }),
  getConnections: () => apiRequest('/restaurant/connections'),
  saveConnection: (kind, provider, payload) =>
    apiRequest(`/restaurant/connections/${encodeURIComponent(kind)}/${encodeURIComponent(provider)}`, { method: 'PUT', body: payload }),
  deleteConnection: (kind, provider) =>
    apiRequest(`/restaurant/connections/${encodeURIComponent(kind)}/${encodeURIComponent(provider)}`, { method: 'DELETE' }),
  sendMessagingTest: (provider, to) =>
    apiRequest(`/restaurant/connections/messaging/${encodeURIComponent(provider)}/test`, { method: 'POST', body: { to } }),
  sendDeliveryTestOrder: (provider) =>
    apiRequest(`/restaurant/connections/delivery/${encodeURIComponent(provider)}/test`, { method: 'POST', body: {} }),
  getTeam: () => apiRequest('/restaurant/team'),
  inviteTeamMember: (payload) => apiRequest('/restaurant/team', { method: 'POST', body: payload }),
  resendTeamInvite: (id) => apiRequest(`/restaurant/team/${id}/resend`, { method: 'POST', body: {} }),
  updateTeamMember: (id, payload) => apiRequest(`/restaurant/team/${id}`, { method: 'PATCH', body: payload }),
  removeTeamMember: (id) => apiRequest(`/restaurant/team/${id}`, { method: 'DELETE' }),
  getAudit: (params = {}) => apiRequest(`/restaurant/audit?${new URLSearchParams(params).toString()}`),
  getPrivacy: () => apiRequest('/restaurant/privacy'),
  savePrivacy: (payload) => apiRequest('/restaurant/privacy', { method: 'PUT', body: payload }),
  searchGuestData: (query) => apiRequest('/restaurant/privacy/search', { method: 'POST', body: { query } }),
  eraseGuestData: (query) => apiRequest('/restaurant/privacy/erase', { method: 'POST', body: { query, confirm: 'ERASE' } }),
  getDataExport: () => apiRequest('/restaurant/data-export'),
  getBilling: () => apiRequest('/restaurant/billing'),
  requestPlanChange: (payload) => apiRequest('/restaurant/billing/plan-request', { method: 'POST', body: payload }),
  getPosBranch: () => apiRequest('/restaurant/pos-branch'),
  updatePosBranch: (payload) => apiRequest('/restaurant/pos-branch', { method: 'PUT', body: payload }),
  cancelPosOrder: (invoiceId, reason) =>
    apiRequest(`/restaurant/pos-orders/${encodeURIComponent(invoiceId)}/cancel`, { method: 'POST', body: { reason } }),
  printPosOrder: (invoiceId) =>
    apiRequest(`/restaurant/pos-orders/${encodeURIComponent(invoiceId)}/print`, { method: 'POST', body: {} }),
  advancePosKitchen: (invoiceId, body = { advance: true }) =>
    apiRequest(`/restaurant/pos-orders/${encodeURIComponent(invoiceId)}/kitchen`, {
      method: 'PATCH',
      body,
    }),
  listPosCustomers: () => apiRequest('/restaurant/pos-customers'),
  listGuests: () => apiRequest('/restaurant/guests'),
  getOnboardingProgress: () => apiRequest('/restaurant/onboarding-progress'),
  getOneLinkStats: () => apiRequest('/restaurant/one-link/stats'),
  listEnquiries: () => apiRequest('/restaurant/enquiries'),
  listPosStaff: () => apiRequest('/restaurant/pos-staff'),
  getPosStaffUser: (id) => apiRequest(`/restaurant/pos-staff/${encodeURIComponent(id)}`),
  createPosStaff: (payload) => apiRequest('/restaurant/pos-staff', { method: 'POST', body: payload }),
  updatePosStaff: (id, payload) =>
    apiRequest(`/restaurant/pos-staff/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload }),
  deletePosStaff: (id) => apiRequest(`/restaurant/pos-staff/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getPosOrderMenu: (table) =>
    apiRequest(`/restaurant/pos-order-menu?table=${encodeURIComponent(table)}`),
  createPosOrder: (payload) => apiRequest('/restaurant/pos-orders', { method: 'POST', body: payload }),
  upsertPosCustomer: (payload) =>
    apiRequest('/restaurant/pos-customers', { method: 'POST', body: payload }),
  listOrders: (params = {}) => {
    const q = new URLSearchParams()
    if (params.status) q.set('status', params.status)
    if (params.paymentStatus) q.set('paymentStatus', params.paymentStatus)
    if (params.serviceMode) q.set('serviceMode', params.serviceMode)
    const qs = q.toString()
    return apiRequest(`/restaurant/orders${qs ? `?${qs}` : ''}`)
  },
  getOrder: (id) => apiRequest(`/restaurant/orders/${id}`),
  updateOrder: (id, payload) =>
    apiRequest(`/restaurant/orders/${id}`, { method: 'PATCH', body: payload }),
  markOrderPaid: (id, payload = {}) =>
    apiRequest(`/restaurant/orders/${id}/mark-paid`, { method: 'POST', body: payload }),
  listReviews: () => apiRequest('/restaurant/reviews'),
  createReview: (payload) => apiRequest('/restaurant/reviews', { method: 'POST', body: payload }),
  updateReview: (id, payload) =>
    apiRequest(`/restaurant/reviews/${id}`, { method: 'PATCH', body: payload }),
}