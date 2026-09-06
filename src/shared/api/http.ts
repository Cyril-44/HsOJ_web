import axios, { type InternalAxiosRequestConfig } from 'axios'

export const http = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8080',
  timeout: 10000,
})

http.interceptors.request.use((config) => {
  const token = localStorage.getItem('oj.accessToken')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

type RetryConfig = InternalAxiosRequestConfig & { _retry?: boolean }

http.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    if (!axios.isAxiosError(error) || error.response?.status !== 401) return Promise.reject(error)
    const config = error.config as RetryConfig | undefined
    if (!config || config._retry || config.url?.includes('/auth/refresh')) {
      return Promise.reject(error)
    }
    config._retry = true
    try {
      const response = await http.post<{ accessToken: string }>('/auth/refresh')
      localStorage.setItem('oj.accessToken', response.data.accessToken)
      config.headers.Authorization = `Bearer ${response.data.accessToken}`
      return http(config)
    } catch {
      localStorage.removeItem('oj.accessToken')
      return Promise.reject(error)
    }
  },
)
