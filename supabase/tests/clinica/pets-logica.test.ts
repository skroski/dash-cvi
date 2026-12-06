// Lógica pura dos pets: formulário da interface (lib/pets.ts) e assistente (pets_cliente.ts).
// Rode pelo scripts/testar.mjs da skill. Para testar a cópia num dashboard, troque os imports.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  descricaoPet, formularioDoPet, formularioPetVazio, idadeTexto, linhaDoFormulario, petDaLinha, validarFormularioPet,
} from '../../../src/lib/pets.ts';
import {
  contextoPetsDoTutor, nomesDePets, normalizarEspecie, planejarGravacaoPets, resolverPetsAgendamento, resumoPetsVariaveis,
} from '../../functions/_shared/pets_cliente.ts';

const linha = {
  id: 'p1', tutor_id: 7, nome: 'Mel', especie: 'felina', raca: 'Siamês', sexo: 'femea', porte: 'pequeno',
  data_nascimento: '2023-01-10', idade: null, peso: '4.20', castrado: true, microchip: null, status: 'ativo',
  observacoes: null, created_at: '2026-01-01T00:00:00Z',
};

test('linha do banco <-> formulário preserva os dados do pet', () => {
  const pet = petDaLinha(linha);
  assert.equal(pet.tutorId, 7);
  assert.equal(pet.peso, 4.2);
  const form = formularioDoPet(pet);
  assert.equal(form.peso, '4,2');
  const volta = linhaDoFormulario({ ...form, nome: '  Mel   Maria ', raca: ' ' });
  assert.deepEqual([volta.nome, volta.raca, volta.peso, volta.data_nascimento, volta.status], ['Mel Maria', null, 4.2, '2023-01-10', 'ativo']);
  assert.equal(petDaLinha({ ...linha, status: 'qualquer' }).status, 'ativo');
});

test('validação: nome obrigatório, sem repetir no mesmo tutor, peso e nascimento coerentes', () => {
  const base = { ...formularioPetVazio(), nome: 'Thor' };
  assert.equal(validarFormularioPet({ ...base, nome: '  ' }), 'Informe o nome do pet.');
  assert.equal(validarFormularioPet({ ...base, nome: ' thor ' }, ['Thor', 'Mel']), 'Este tutor já tem um pet com esse nome.');
  assert.equal(validarFormularioPet({ ...base, peso: '0' }), 'Peso inválido (use kg, até 250).');
  assert.equal(validarFormularioPet({ ...base, peso: '12,5' }), null);
  assert.equal(validarFormularioPet({ ...base, dataNascimento: '2999-01-01' }), 'A data de nascimento não pode estar no futuro.');
  assert.equal(validarFormularioPet(base, ['Mel']), null);
});

test('idade e descrição curtas para a lista de pets', () => {
  const hoje = new Date('2026-11-29T12:00:00');
  assert.equal(idadeTexto({ dataNascimento: '2023-01-10', idade: null }, hoje), '3 anos');
  assert.equal(idadeTexto({ dataNascimento: '2026-06-01', idade: null }, hoje), '5 meses');
  assert.equal(idadeTexto({ dataNascimento: null, idade: 1 }, hoje), '1 ano');
  assert.match(descricaoPet(petDaLinha(linha)), /^Gato · Siamês · pequeno · \d+ anos$/);
});

// ── Assistente ──────────────────────────────────────────────────────────────
const THOR = { id: 'p-thor', nome: 'Thor', especie: 'canina', raca: 'Labrador', porte: 'grande' };
const MEL = { id: 'p-mel', nome: 'Mél', especie: 'felina', raca: null, porte: null };

test('nomes de pets: vírgula, ponto e vírgula, "e" e "&"', () => {
  assert.deepEqual(nomesDePets('Thor, Mel e Bidu & Luna; Rex'), ['Thor', 'Mel', 'Bidu', 'Luna', 'Rex']);
});

test('grava_info com vários pets: nome novo cria, nome existente atualiza, sem nome pergunta qual', () => {
  assert.deepEqual(planejarGravacaoPets({ nome_pet: 'Bidu', raca_pet: 'Poodle', especie_pet: 'cachorro' }, [THOR, MEL]).acoes,
    [{ acao: 'criar', nome: 'Bidu', campos: { raca: 'Poodle', especie: 'canina' } }]);
  assert.deepEqual(planejarGravacaoPets({ nome_pet: 'mel', porte_pet: 'pequeno', sexo_pet: 'fêmea' }, [THOR, MEL]).acoes,
    [{ acao: 'atualizar', id: 'p-mel', nome: 'Mél', campos: { porte: 'pequeno', sexo: 'femea' } }]);
  assert.deepEqual(planejarGravacaoPets({ nome_pet: 'Thor' }, [THOR, MEL]), { acoes: [], rejeitados: [] });
  assert.deepEqual(planejarGravacaoPets({ raca_pet: 'Golden' }, [THOR]).acoes, [{ acao: 'atualizar', id: 'p-thor', nome: 'Thor', campos: { raca: 'Golden' } }]);
  const ambiguo = planejarGravacaoPets({ raca_pet: 'Golden' }, [THOR, MEL]);
  assert.deepEqual([ambiguo.acoes, ambiguo.rejeitados[0].motivo, ambiguo.rejeitados[0].pets], [[], 'qual_pet', ['Thor', 'Mél']]);
  assert.equal(planejarGravacaoPets({ porte_pet: 'mini' }, []).rejeitados[0].motivo, 'nome_pet_obrigatorio');
  const varios = planejarGravacaoPets({ nome_pet: 'Thor, Luna e Rex', raca_pet: 'SRD' }, [THOR]);
  assert.deepEqual(varios.acoes, [{ acao: 'criar', nome: 'Luna', campos: {} }, { acao: 'criar', nome: 'Rex', campos: {} }]);
  assert.equal(varios.rejeitados[0].motivo, 'um_pet_por_vez');
});

test('agendamento: sem pet citado e vários pets, pergunta qual; citado usa o nome do cadastro', () => {
  assert.deepEqual(resolverPetsAgendamento('', [THOR, MEL]), { ok: false, erro: 'qual_pet', pets: ['Thor', 'Mél'] });
  const r = resolverPetsAgendamento('thor e Bidu', [THOR, MEL]);
  assert.equal(r.ok && r.nomePet, 'Thor, Bidu');
  assert.equal(resolverPetsAgendamento('', [THOR]).ok, true);
  assert.deepEqual(resolverPetsAgendamento('', []), { ok: true, pets: [], nomePet: '' });
});

test('contexto dos pets para o modelo e variáveis {{pet_*}} com vários pets', () => {
  const texto = contextoPetsDoTutor([THOR, MEL]);
  assert.match(texto, /- Thor \(cão, Labrador, porte grande\)/);
  assert.match(texto, /confirme para qual pet/);
  assert.match(contextoPetsDoTutor([]), /nenhum cadastrado/);
  assert.deepEqual(resumoPetsVariaveis([THOR, MEL]), { petNome: 'Thor, Mél', petRaca: 'Thor: Labrador', petPorte: 'Thor: grande' });
  assert.equal(normalizarEspecie('Gata'), 'felina');
  assert.equal(normalizarEspecie('coelho'), 'silvestre');
});
