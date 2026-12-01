import { apiRequest } from '@/shared/api/client'

export const adminApi = {
  stats: () => apiRequest('/admin/stats'),
  tenants: (search = '', status = '', kind = '') => {
    const params = new URLSearchParams()
    if (search) params.set('search', search)
    if (status) params.set('status', status)
    if (kind) params.set('kind', kind)
    const qs = params.toString()
    return apiRequest(`/admin/tenants${qs ? `?${qs}` : ''}`)
  },
  tenantStatus: (id, status) =>
    apiRequest(`/admin/tenants/${id}/status`, { method: 'PATCH', body: { status } }),
  tenant: (id) => apiRequest(`/admin/tenants/${id}`),
  provisioning: (id) => apiRequest(`/admin/tenants/${id}/provisioning`),
  onboarding: (id) => apiRequest(`/admin/tenants/${id}/onboarding`),
  requestProvisioning: (id, payload) =>
    apiRequest(`/admin/tenants/${id}/provisioning`, { method: 'POST', body: payload }),
  cancelProvisioning: (id) => apiRequest(`/admin/tenants/${id}/provisioning`, { method: 'DELETE' }),
  updateTenant: (id, payload) =>
    apiRequest(`/admin/tenants/${id}`, { method: 'PATCH', body: payload }),
  approveTenant: (id, checks) =>
    apiRequest(`/admin/tenants/${id}/approve`, { method: 'POST', body: { checks } }),
  rejectTenant: (id, reason) =>
    apiRequest(`/admin/tenants/${id}/reject`, { method: 'POST', body: { reason } }),
  suspendTenant: (id, reason) => apiRequest(`/admin/tenants/${id}/suspend`, { method: 'POST', body: { reason } }),
  reactivateTenant: (id) => apiRequest(`/admin/tenants/${id}/reactivate`, { method: 'POST' }),
  deleteTenant: (id, confirmName) =>
    apiRequest(`/admin/tenants/${id}`, { method: 'DELETE', body: { confirmName } }),
  identities: ({ search = '', status = '', category = '' } = {}) => {
    const params = new URLSearchParams()
    if (search) params.set('search', search)
    if (status) params.set('status', status)
    if (category) params.set('category', category)
    const qs = params.toString()
    return apiRequest(`/admin/identities${qs ? `?${qs}` : ''}`)
  },
  identity: (id) => apiRequest(`/admin/identities/${id}`),
  identityNote: (id, note) =>
    apiRequest(`/admin/identities/${id}/notes`, { method: 'POST', body: { note } }),
  identityStatus: (id, payload) =>
    apiRequest(`/admin/identities/${id}/status`, { method: 'POST', body: payload }),
  products: ({ type = '', status = '' } = {}) => {
    const params = new URLSearchParams()
    if (type) params.set('type', type)
    if (status) params.set('status', status)
    const qs = params.toString()
    return apiRequest(`/admin/products${qs ? `?${qs}` : ''}`)
  },
  updateProduct: (id, payload) =>
    apiRequest(`/admin/products/${id}`, { method: 'PATCH', body: payload }),
  emailSettings: () => apiRequest('/admin/email-settings'),
  saveEmailSettings: (payload) =>
    apiRequest('/admin/email-settings', { method: 'PUT', body: payload }),
  testEmail: (to) =>
    apiRequest('/admin/email-settings/test', { method: 'POST', body: to ? { to } : {} }),
  paymentSettings: () => apiRequest('/admin/payment-settings'),
  savePaymentSettings: (payload) =>
    apiRequest('/admin/payment-settings', { method: 'PUT', body: payload }),
  whatsappSettings: () => apiRequest('/admin/whatsapp-settings'),
  saveWhatsappSettings: (payload) =>
    apiRequest('/admin/whatsapp-settings', { method: 'PUT', body: payload }),
  testWhatsapp: (payload) =>
    apiRequest('/admin/whatsapp-settings/test', { method: 'POST', body: payload }),
  plans: () => apiRequest('/admin/plans'),
  createPlan: (payload) => apiRequest('/admin/plans', { method: 'POST', body: payload }),
  savePlan: (id, payload) => apiRequest(`/admin/plans/${id}`, { method: 'PUT', body: payload }),
  deletePlan: (id) => apiRequest(`/admin/plans/${id}`, { method: 'DELETE' }),
  googleAuthSettings: () => apiRequest('/admin/google-auth-settings'),
  saveGoogleAuthSettings: (payload) =>
    apiRequest('/admin/google-auth-settings', { method: 'PUT', body: payload }),
  businessCategories: () => apiRequest('/admin/business-categories'),
  saveBusinessCategories: (categories) =>
    apiRequest('/admin/business-categories', { method: 'PUT', body: { categories } }),
  addBusinessCategory: (name) =>
    apiRequest('/admin/business-categories', { method: 'POST', body: { name } }),
  renameBusinessCategory: (oldName, newName) =>
    apiRequest('/admin/business-categories/rename', {
      method: 'PUT',
      body: { oldName, newName },
    }),
  deleteBusinessCategory: (name) =>
    apiRequest('/admin/business-categories', { method: 'DELETE', body: { name } }),
  featureFlags: () => apiRequest('/admin/feature-flags'),
  saveFeatureFlags: (flags) =>
    apiRequest('/admin/feature-flags', { method: 'PUT', body: { flags } }),
  audit: (limit = 100) => apiRequest(`/admin/audit?limit=${limit}`),
  feed: (limit = 40) => apiRequest(`/admin/feed?limit=${limit}`),
  health: () => apiRequest('/admin/health'),
  staff: () => apiRequest('/admin/staff'),
  createStaff: (payload) => apiRequest('/admin/staff', { method: 'POST', body: payload }),
  setStaffDisabled: (id, disabled) => apiRequest(`/admin/staff/${id}`, { method: 'PATCH', body: { disabled } }),
  professionalCard: () => apiRequest('/admin/professional-card'),
  saveProfessionalCard: (payload) =>
    apiRequest('/admin/professional-card', { method: 'PUT', body: payload }),
}
