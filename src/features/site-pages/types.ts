export type HomeCountdown = {
  id: string
  name: string
  /** Calendar date YYYY-MM-DD, interpreted on the viewer's local calendar. */
  date: string
}

export type SiteHome = {
  description?: string
  countdowns?: HomeCountdown[]
}
