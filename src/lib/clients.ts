import { supabase } from './supabase'
import type { Database } from './database.types'

/**
 * Clientes do estabelecimento (migration 00012).
 *
 * A leitura direta da tabela passa pela RLS: exige a permissão `clients.read`
 * e o papel de frente de loja (ou um vínculo de atendimento com o cliente).
 * As escritas são exclusivamente RPCs transacionais.
 */

export type EstablishmentClient = Database['public']['Tables']['clients']['Row']
export type AppointmentClientOption = Pick<EstablishmentClient, 'id' | 'full_name' | 'phone'>

const CLIENT_COLUMNS =
  'id, establishment_id, full_name, phone, phone_normalized, whatsapp, notes, created_by, created_at, updated_at'

async function listClientColumns<Columns extends string>(establishmentId: string, columns: Columns) {
  const { data, error } = await supabase
    .from('clients')
    .select(columns)
    .eq('establishment_id', establishmentId)
    .order('full_name', { ascending: true })

  if (error) throw error

  return data ?? []
}

export function listEstablishmentClients(establishmentId: string): Promise<EstablishmentClient[]> {
  return listClientColumns(establishmentId, CLIENT_COLUMNS)
}

/** O seletor distingue homônimos pelo telefone; não precisa das notas do cadastro. */
export function listAppointmentClientOptions(establishmentId: string): Promise<AppointmentClientOption[]> {
  return listClientColumns(establishmentId, 'id, full_name, phone')
}

export interface CreateClientInput {
  fullName: string
  phone: string
  whatsapp?: boolean
  notes?: string | null
}

/**
 * Cadastra um cliente. O banco normaliza o telefone em E.164, exige
 * unicidade por estabelecimento e valida nome/observações.
 */
export async function createEstablishmentClient(
  establishmentId: string,
  input: CreateClientInput,
): Promise<EstablishmentClient> {
  const { data, error } = await supabase.rpc('create_client', {
    p_establishment_id: establishmentId,
    p_full_name: input.fullName.trim(),
    p_phone: input.phone.trim(),
    p_whatsapp: input.whatsapp ?? false,
    p_notes: input.notes?.trim() || null,
  })

  if (error) throw error

  return data
}

/**
 * Atualiza um cliente já cadastrado. Usado quando o cadastro do cliente foi
 * salvo mas o atendimento falhou e o operador editou os dados antes de tentar
 * novamente — evita criar um segundo cliente e aplica a edição de verdade.
 */
export async function updateEstablishmentClient(
  clientId: string,
  input: CreateClientInput,
): Promise<EstablishmentClient> {
  const { data, error } = await supabase.rpc('update_client', {
    p_client_id: clientId,
    p_full_name: input.fullName.trim(),
    p_phone: input.phone.trim(),
    p_whatsapp: input.whatsapp ?? false,
    p_notes: input.notes?.trim() || null,
  })

  if (error) throw error

  return data
}
