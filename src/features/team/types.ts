export type Team = {
  id: string
  name: string
  ownerId: string
  createdAt: string
}

export type TeamMemberAddRequest = {
  userId: string
  reason: string
}
