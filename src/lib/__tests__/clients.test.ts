import { beforeEach, describe, expect, it, vi } from 'vitest'

const supabaseMock = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
}))

vi.mock('../supabase', () => ({
  supabase: { rpc: supabaseMock.rpc, from: supabaseMock.from },
}))

import { createEstablishmentClient, listEstablishmentClients, updateEstablishmentClient } from '../clients'

describe('clientes do estabelecimento', () => {
  beforeEach(() => {
    supabaseMock.rpc.mockReset()
    supabaseMock.from.mockReset()
  })

  it('lista os clientes do estabelecimento ordenados por nome', async () => {
    const order = vi.fn().mockResolvedValue({ data: [{ id: 'client-1' }], error: null })
    const eq = vi.fn(() => ({ order }))
    const select = vi.fn(() => ({ eq }))
    supabaseMock.from.mockReturnValue({ select })

    const result = await listEstablishmentClients('est-1')

    expect(supabaseMock.from).toHaveBeenCalledWith('clients')
    expect(select).toHaveBeenCalledWith(expect.stringContaining('full_name'))
    expect(eq).toHaveBeenCalledWith('establishment_id', 'est-1')
    expect(order).toHaveBeenCalledWith('full_name', { ascending: true })
    expect(result).toEqual([{ id: 'client-1' }])
  })

  it('propaga o erro da consulta de clientes', async () => {
    const order = vi.fn().mockResolvedValue({ data: null, error: new Error('falha') })
    const eq = vi.fn(() => ({ order }))
    const select = vi.fn(() => ({ eq }))
    supabaseMock.from.mockReturnValue({ select })

    await expect(listEstablishmentClients('est-1')).rejects.toThrow('falha')
  })

  it('cadastra o cliente enviando os dados aparados', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: { id: 'client-1' }, error: null })

    await createEstablishmentClient('est-1', {
      fullName: '  Maria Souza  ',
      phone: ' (11) 99999-0000 ',
      whatsapp: true,
      notes: '  prefere manhã  ',
    })

    expect(supabaseMock.rpc).toHaveBeenCalledWith('create_client', {
      p_establishment_id: 'est-1',
      p_full_name: 'Maria Souza',
      p_phone: '(11) 99999-0000',
      p_whatsapp: true,
      p_notes: 'prefere manhã',
    })
  })

  it('envia observação nula quando vazia e propaga o erro da RPC', async () => {
    supabaseMock.rpc.mockResolvedValueOnce({ data: { id: 'client-1' }, error: null })

    await createEstablishmentClient('est-1', {
      fullName: 'Maria',
      phone: '11999990000',
      notes: '   ',
    })

    expect(supabaseMock.rpc).toHaveBeenLastCalledWith(
      'create_client',
      expect.objectContaining({ p_notes: null, p_whatsapp: false }),
    )

    supabaseMock.rpc.mockResolvedValueOnce({
      data: null,
      error: new Error('Ja existe um cliente com este telefone neste estabelecimento'),
    })

    await expect(
      createEstablishmentClient('est-1', { fullName: 'Maria', phone: '11999990000' }),
    ).rejects.toThrow('Ja existe um cliente')
  })

  it('atualiza o cliente salvo enviando os dados aparados', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: { id: 'client-1' }, error: null })

    await updateEstablishmentClient('client-1', {
      fullName: '  Maria Souza Lima  ',
      phone: ' (11) 98888-7777 ',
      whatsapp: true,
      notes: '  retorno  ',
    })

    expect(supabaseMock.rpc).toHaveBeenCalledWith('update_client', {
      p_client_id: 'client-1',
      p_full_name: 'Maria Souza Lima',
      p_phone: '(11) 98888-7777',
      p_whatsapp: true,
      p_notes: 'retorno',
    })
  })

  it('propaga o erro ao atualizar o cliente', async () => {
    supabaseMock.rpc.mockResolvedValue({
      data: null,
      error: new Error('Ja existe um cliente com este telefone neste estabelecimento'),
    })

    await expect(
      updateEstablishmentClient('client-1', { fullName: 'Maria', phone: '11999990000' }),
    ).rejects.toThrow('Ja existe um cliente')
  })
})
