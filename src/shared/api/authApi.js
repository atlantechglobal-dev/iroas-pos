import { apiRequest } from '@/shared/api/client'

export const authApi = {
  signup: (payload) => apiRequest('/auth/signup', { method: 'POST', body: payload, auth: false }),
  login: (payload) => apiRequest('/auth/login', { method: 'POST', body: payload, auth: false }),
  googleConfig: () => apiRequest('/auth/google/config', { auth: false }),
  businessCategories: () => apiRequest('/auth/business-categories', { auth: false }),
  googleLogin: (idToken) =>
    apiRequest('/auth/google', { method: 'POST', body: { idToken }, auth: false }),
  me: () => apiRequest('/auth/me'),
  verifyLogin: (challengeId, code) => apiRequest('/auth/login/verify', { method: 'POST', body: { challengeId, code }, auth: false }),
  security: () => apiRequest('/auth/security'),
  changePassword: (payload) => apiRequest('/auth/change-password', { method: 'POST', body: payload }),
  signOutEverywhere: () => apiRequest('/auth/sign-out-everywhere', { method: 'POST', body: {} }),
  setTwoFactor: (payload) => apiRequest('/auth/two-factor', { method: 'PUT', body: payload }),
  forgotPassword: (email) =>
    apiRequest('/auth/forgot-password', { method: 'POST', body: { email }, auth: false }),
  resetPassword: (token, password) =>
    apiRequest('/auth/reset-password', { method: 'POST', body: { token, password }, auth: false }),
}
