export type UserRole = 'STUDENT' | 'INSTRUCTOR' | 'ADMIN'

export type AuthUser = {
  id: string
  role: UserRole
}

export type AuthState =
  | {
      status: 'checking'
      user: null
    }
  | {
      status: 'unauthenticated'
      user: null
    }
  | {
      status: 'authenticated'
      user: AuthUser
    }
