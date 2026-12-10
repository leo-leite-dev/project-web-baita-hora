import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { AuthContext, type AuthContextValue, type UserEstablishment } from './AuthContext'
import {
  createEstablishment as createEstablishmentRpc,
  ensureProfile as ensureProfileRpc,
  getCurrentSession,
  getUserEstablishments,
  onAuthStateChange,
  signInWithEmail,
  signInWithGoogle,
  signOut,
  signUpWithEmail,
} from '../lib/supabase'
import type { Establishment } from '../lib/supabase'
import {
  clearPersistedEstablishmentId,
  dedupeEstablishmentsById,
  isEstablishmentAuthorized,
  persistEstablishmentId,
  readPersistedEstablishmentId,
  resolveActiveEstablishment,
} from '../lib/establishments'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthContextValue['user']>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [establishments, setEstablishments] = useState<UserEstablishment[]>([])
  const [currentEstablishment, setCurrentEstablishment] = useState<UserEstablishment | null>(null)
  const [membershipStatus, setMembershipStatus] = useState<'idle' | 'loading' | 'failed'>('idle')
  const isLoadingEstablishments = membershipStatus === 'loading'
  const establishmentsLoadFailed = membershipStatus === 'failed'
  const sessionUserRef = useRef<string | null>(null)
  const latestLoad = useRef<symbol | null>(null)
  const profileRequest = useRef<ReturnType<typeof ensureProfileRpc> | null>(null)
  const userId = user?.id ?? null

  /**
   * Carrega os vínculos do usuário AUTENTICADO.
   *
   * A consulta é filtrada pelo `user_id` da sessão (ver
   * `getUserEstablishments`): vínculos de outras pessoas nunca chegam ao
   * estado da aplicação. A deduplicação por `establishment_id` é apenas uma
   * proteção adicional da interface.
   */
  const loadEstablishments = useCallback(async (sessionUserId: string) => {
    if (sessionUserRef.current !== sessionUserId) return
    const request = Symbol()
    latestLoad.current = request
    // A lista vazia ainda não tem significado enquanto o perfil é preparado.
    setMembershipStatus('loading')
    try {
      // Eventos simultâneos da mesma sessão aguardam o mesmo provisionamento.
      profileRequest.current ??= ensureProfileRpc()
      const profile = profileRequest.current
      try {
        await profile
      } catch {
        // A falha permite nova tentativa e não impede a leitura de vínculos existentes.
        if (profileRequest.current === profile) profileRequest.current = null
      }
      if (request !== latestLoad.current) return
      const data = await getUserEstablishments(sessionUserId)
      if (request !== latestLoad.current) return
      const unique = dedupeEstablishmentsById(data)

      setEstablishments(unique)
      setCurrentEstablishment((current) =>
        resolveActiveEstablishment(unique, {
          currentId: current?.id,
          persistedId: readPersistedEstablishmentId(sessionUserId),
        }),
      )
      setMembershipStatus('idle')
    } catch {
      if (request !== latestLoad.current) return
      setMembershipStatus('failed')
      setError('Falha ao carregar estabelecimentos.')
    }
  }, [])

  const applySessionUser = useCallback(
    async (nextUser: AuthContextValue['user']) => {
      const nextId = nextUser?.id ?? null
      if (nextId !== sessionUserRef.current) {
        latestLoad.current = null
        sessionUserRef.current = nextId
        profileRequest.current = null
        setEstablishments([])
        setCurrentEstablishment(null)
        setMembershipStatus('idle')
      }
      setUser(nextUser)
      if (nextId) await loadEstablishments(nextId)
    },
    [loadEstablishments],
  )

  useEffect(() => {
    let isMounted = true
    let receivedAuthEvent = false

    // Subscribe BEFORE reading the session so we never miss an INITIAL_SESSION
    // or SIGNED_IN event. The implicit OAuth flow resolves asynchronously while
    // the client initializes (detectSessionInUrl), so the auth state listener is
    // our authoritative source for the post-redirect session.
    const subscription = onAuthStateChange((event, session) => {
      if (!isMounted) return
      receivedAuthEvent = true
      const signedOut = event === 'SIGNED_OUT' || event === 'USER_DELETED'
      void applySessionUser(signedOut ? null : session?.user ?? null)
      setIsLoading(false)
    })

    const initializeSession = async () => {
      try {
        const session = await getCurrentSession()
        if (!isMounted || receivedAuthEvent) return
        await applySessionUser(session?.user ?? null)
      } catch {
        // Do not surface internals; the auth listener / UI will handle state.
        if (!isMounted || receivedAuthEvent) return
        setError('Falha ao iniciar a sessão. Tente novamente.')
      } finally {
        if (isMounted && !receivedAuthEvent) setIsLoading(false)
      }
    }

    void initializeSession()

    return () => {
      isMounted = false
      latestLoad.current = null
      subscription.unsubscribe()
    }
  }, [applySessionUser])

  const handleSignInWithGoogle = useCallback(async (nextPath?: string | null) => {
    setError(null)
    setIsLoading(true)
    try {
      await signInWithGoogle(nextPath)
    } catch (err) {
      setIsLoading(false)
      setError(err instanceof Error ? err.message : 'Falha ao iniciar login com Google.')
      throw err
    }
  }, [])

  const handleSignInWithEmail = useCallback(async (email: string, password: string) => {
    setError(null)
    setIsLoading(true)
    try {
      const { user: signedInUser } = await signInWithEmail(email, password)
      await applySessionUser(signedInUser)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao entrar.')
      throw err
    } finally {
      setIsLoading(false)
    }
  }, [applySessionUser])

  const handleSignUpWithEmail = useCallback(async (email: string, password: string, fullName: string) => {
    setError(null)
    setIsLoading(true)
    try {
      const result = await signUpWithEmail(email, password, fullName)
      await applySessionUser(result.user ?? null)
      return result
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao criar conta.')
      throw err
    } finally {
      setIsLoading(false)
    }
  }, [applySessionUser])

  const handleSignOut = useCallback(async () => {
    setError(null)
    setIsLoading(true)
    try {
      await signOut()
      clearPersistedEstablishmentId(userId)
      await applySessionUser(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao sair.')
      throw err
    } finally {
      setIsLoading(false)
    }
  }, [applySessionUser, userId])

  const handleCreateEstablishment = useCallback(
    async (input: {
      name: string
      type: Establishment['type']
      slug: string
      phone?: string | null
      email?: string | null
      city?: string | null
      state?: string | null
      address?: string | null
    }) => {
      setError(null)
      try {
        const id = await createEstablishmentRpc(input)
        if (userId) {
          await loadEstablishments(userId)
        }
        return id
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Falha ao criar estabelecimento.')
        throw err
      }
    },
    [loadEstablishments, userId],
  )

  /**
   * Ativa o estabelecimento escolhido.
   *
   * A ativação só acontece para um estabelecimento da lista autorizada do
   * usuário autenticado — a checagem é repetida aqui (e na tela de seleção)
   * para que nenhum vínculo alheio possa ser ativado por engano.
   */
  const handleSelectEstablishment = useCallback(
    (establishment: UserEstablishment | null) => {
      if (!establishment) {
        setCurrentEstablishment(null)
        return
      }

      if (!isEstablishmentAuthorized(establishments, establishment.id)) {
        return
      }

      setCurrentEstablishment(establishment)
      persistEstablishmentId(userId, establishment.id)
    },
    [establishments, userId],
  )

  const handleRefreshEstablishments = useCallback(async () => {
    setError(null)
    if (!userId) return
    await loadEstablishments(userId)
  }, [loadEstablishments, userId])

  const clearError = useCallback(() => setError(null), [])

  const value = useMemo(
    () => ({
      user,
      isLoading,
      isAuthenticated: !!user,
      establishments,
      currentEstablishment,
      isLoadingEstablishments,
      establishmentsLoadFailed,
      signInWithGoogle: handleSignInWithGoogle,
      signInWithEmail: handleSignInWithEmail,
      signUpWithEmail: handleSignUpWithEmail,
      signOut: handleSignOut,
      refreshEstablishments: handleRefreshEstablishments,
      selectEstablishment: handleSelectEstablishment,
      createEstablishment: handleCreateEstablishment,
      error,
      clearError,
    }),
    [
      user,
      isLoading,
      establishments,
      currentEstablishment,
      isLoadingEstablishments,
      establishmentsLoadFailed,
      handleSignInWithGoogle,
      handleSignInWithEmail,
      handleSignUpWithEmail,
      handleSignOut,
      handleRefreshEstablishments,
      handleSelectEstablishment,
      handleCreateEstablishment,
      error,
      clearError,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
