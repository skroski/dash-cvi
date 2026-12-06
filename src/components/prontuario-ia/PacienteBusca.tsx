import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Loader2, X, PawPrint, User, Phone, UserPlus, ChevronDown } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { PetCadastro } from '@/lib/prontuarioIaCore';
import {
  type ClienteCadastroBusca,
  buscarPacientesProntuario,
} from '@/services/prontuarioIaAdapters';

function formatarTelefone(raw?: string | null): string {
  if (!raw) return '';
  const d = raw.replace(/@.*$/, '').replace(/\D/g, '');
  const local = d.length >= 12 && d.startsWith('55') ? d.slice(2) : d;
  if (local.length === 11) return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  if (local.length === 10) return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  return raw.replace(/@.*$/, '');
}

const normalizar = (s?: string | null) =>
  (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

interface PacienteBuscaProps {
  /** Pets já carregados na página (exibidos como recentes quando a busca está vazia). */
  petsRecentes: PetCadastro[];
  petSelecionado: PetCadastro | null;
  onSelecionarPet: (pet: PetCadastro) => void;
  /** Cliente do cadastro geral que ainda não tem prontuário. */
  onSelecionarCliente: (cliente: ClienteCadastroBusca) => void;
  onNovoPaciente: () => void;
}

/**
 * Busca de paciente do prontuário por pet, tutor ou telefone.
 * Pesquisa os pets do prontuário e também o cadastro de clientes (`dados_cliente`).
 */
export function PacienteBusca({
  petsRecentes,
  petSelecionado,
  onSelecionarPet,
  onSelecionarCliente,
  onNovoPaciente,
}: PacienteBuscaProps) {
  const [termo, setTermo] = useState('');
  const [aberto, setAberto] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<{ pets: PetCadastro[]; clientes: ClienteCadastroBusca[] }>({
    pets: [],
    clientes: [],
  });
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function fora(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setAberto(false);
    }
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, []);

  // Busca no servidor com debounce; descarta respostas antigas.
  useEffect(() => {
    const t = termo.trim();
    if (t.length < 2) {
      setResultado({ pets: [], clientes: [] });
      setErro(null);
      setCarregando(false);
      return;
    }
    let cancelado = false;
    setCarregando(true);
    const timer = setTimeout(async () => {
      try {
        const r = await buscarPacientesProntuario(t);
        if (!cancelado) {
          setResultado(r);
          setErro(null);
        }
      } catch (err) {
        if (!cancelado) {
          setResultado({ pets: [], clientes: [] });
          setErro(err instanceof Error ? err.message : 'Falha na busca.');
        }
      } finally {
        if (!cancelado) setCarregando(false);
      }
    }, 300);
    return () => {
      cancelado = true;
      clearTimeout(timer);
    };
  }, [termo]);

  const buscando = termo.trim().length >= 2;

  // Clientes cujo pet já tem prontuário aparecem só na lista de pets.
  const clientesSemProntuario = useMemo(() => {
    const chaves = new Set(
      resultado.pets.filter((p) => p.tutor_id != null).map((p) => `${p.tutor_id}|${normalizar(p.nome)}`)
    );
    return resultado.clientes.filter((c) => !chaves.has(`${c.id}|${normalizar(c.nome_pet)}`));
  }, [resultado]);

  const petsLista = buscando ? resultado.pets : petsRecentes.slice(0, 15);

  const escolherPet = (p: PetCadastro) => {
    onSelecionarPet(p);
    setTermo('');
    setAberto(false);
  };

  const escolherCliente = (c: ClienteCadastroBusca) => {
    onSelecionarCliente(c);
    setTermo('');
    setAberto(false);
  };

  const rotuloSelecionado = petSelecionado
    ? `${petSelecionado.nome}${petSelecionado.tutor_nome ? ` — ${petSelecionado.tutor_nome}` : ''}`
    : 'Buscar pet, tutor ou telefone...';

  return (
    <div ref={containerRef} className="relative w-full sm:w-80">
      <Search
        className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        value={termo}
        onChange={(e) => {
          setTermo(e.target.value);
          setAberto(true);
        }}
        onFocus={() => setAberto(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setAberto(false);
        }}
        placeholder={rotuloSelecionado}
        aria-label="Buscar paciente por pet, tutor ou telefone"
        className="h-9 pl-8 pr-8 text-xs placeholder:text-foreground/80"
      />
      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground">
        {carregando ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : termo ? (
          <button type="button" onClick={() => setTermo('')} aria-label="Limpar busca">
            <X className="h-3.5 w-3.5 hover:text-foreground" />
          </button>
        ) : (
          <ChevronDown className="h-3.5 w-3.5" />
        )}
      </span>

      {aberto && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-96 overflow-y-auto rounded-md border bg-popover p-1 shadow-lg">
          {erro ? <p className="p-3 text-xs text-destructive">{erro}</p> : null}

          {petsLista.length > 0 && (
            <div>
              <p className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                {buscando ? 'Pacientes com prontuário' : 'Pacientes recentes'}
              </p>
              {petsLista.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => escolherPet(p)}
                  className={`flex w-full items-start gap-2 rounded px-2.5 py-2 text-left transition hover:bg-muted/70 ${
                    petSelecionado?.id === p.id ? 'bg-primary/5' : ''
                  }`}
                >
                  <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
                    <PawPrint className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-foreground">
                      {p.nome}{' '}
                      <span className="font-normal capitalize text-muted-foreground">
                        ({p.especie}
                        {p.raca ? ` · ${p.raca}` : ''})
                      </span>
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      <span className="flex items-center gap-0.5">
                        <User className="h-3 w-3" />
                        {p.tutor_nome || 'Sem tutor'}
                      </span>
                      {p.tutor_telefone ? (
                        <span className="flex items-center gap-0.5">
                          <Phone className="h-3 w-3 opacity-60" />
                          {formatarTelefone(p.tutor_telefone)}
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {buscando && clientesSemProntuario.length > 0 && (
            <div className="mt-1 border-t border-border/60 pt-1">
              <p className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                Clientes cadastrados (sem prontuário ainda)
              </p>
              {clientesSemProntuario.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => escolherCliente(c)}
                  className="flex w-full items-start justify-between gap-2 rounded px-2.5 py-2 text-left transition hover:bg-muted/70"
                >
                  <span className="flex min-w-0 items-start gap-2">
                    <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-500/10 text-emerald-600">
                      <User className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-foreground">{c.nome || 'Sem nome'}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                        <span className="flex items-center gap-0.5 font-medium text-emerald-700 dark:text-emerald-400">
                          <PawPrint className="h-3 w-3" />
                          {c.nome_pet || 'Pet não informado'}
                          {c.raca_pet ? ` (${c.raca_pet})` : ''}
                        </span>
                        {c.telefone ? (
                          <span className="flex items-center gap-0.5">
                            <Phone className="h-3 w-3 opacity-60" />
                            {formatarTelefone(c.telefone)}
                          </span>
                        ) : null}
                      </span>
                    </span>
                  </span>
                  <Badge variant="outline" className="shrink-0 text-[10px]">
                    Abrir ficha
                  </Badge>
                </button>
              ))}
            </div>
          )}

          {buscando && !carregando && !erro && petsLista.length === 0 && clientesSemProntuario.length === 0 ? (
            <p className="p-3 text-center text-xs text-muted-foreground">
              Nenhum pet, tutor ou telefone encontrado para “{termo.trim()}”.
            </p>
          ) : null}
          {!buscando && petsLista.length === 0 ? (
            <p className="p-3 text-center text-xs text-muted-foreground">
              Digite ao menos 2 letras do pet, do tutor ou do telefone.
            </p>
          ) : null}

          <button
            type="button"
            onClick={() => {
              setAberto(false);
              onNovoPaciente();
            }}
            className="mt-1 flex w-full items-center gap-2 rounded border-t border-border/60 px-2.5 py-2 text-left text-xs font-medium text-primary hover:bg-muted/70"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Cadastrar novo paciente
          </button>
        </div>
      )}
    </div>
  );
}

interface TutorBuscaProps {
  tutorSelecionado: { id: number; nome: string; telefone?: string | null } | null;
  onSelecionarTutor: (cliente: ClienteCadastroBusca) => void;
  onLimparSelecao: () => void;
}

/**
 * Busca autônoma de tutor em `dados_cliente` para o modal de cadastro/edição do pet.
 * Zero dependência de módulos externos (como fila presencial).
 */
export function TutorBusca({ tutorSelecionado, onSelecionarTutor, onLimparSelecao }: TutorBuscaProps) {
  const [termo, setTermo] = useState('');
  const [aberto, setAberto] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [clientes, setClientes] = useState<ClienteCadastroBusca[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function fora(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setAberto(false);
    }
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, []);

  useEffect(() => {
    const t = termo.trim();
    if (t.length < 2) {
      setClientes([]);
      setCarregando(false);
      return;
    }
    let cancelado = false;
    setCarregando(true);
    const timer = setTimeout(async () => {
      try {
        const res = await buscarPacientesProntuario(t);
        if (!cancelado) setClientes(res.clientes);
      } catch {
        if (!cancelado) setClientes([]);
      } finally {
        if (!cancelado) setCarregando(false);
      }
    }, 300);
    return () => {
      cancelado = true;
      clearTimeout(timer);
    };
  }, [termo]);

  if (tutorSelecionado) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-md border bg-background px-3 py-2 text-xs">
        <div className="min-w-0">
          <p className="truncate font-semibold text-foreground">{tutorSelecionado.nome}</p>
          {tutorSelecionado.telefone ? (
            <p className="text-[11px] text-muted-foreground">{formatarTelefone(tutorSelecionado.telefone)}</p>
          ) : null}
        </div>
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={onLimparSelecao}>
          <X className="mr-1 h-3 w-3" />
          Trocar
        </Button>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input
        value={termo}
        onChange={(e) => {
          setTermo(e.target.value);
          setAberto(true);
        }}
        onFocus={() => setAberto(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setAberto(false);
        }}
        placeholder="Buscar tutor já cadastrado por nome, pet ou telefone..."
        className="h-9 pl-8 pr-8 text-xs"
      />
      {carregando ? (
        <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />
      ) : null}

      {aberto && termo.trim().length >= 2 && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-md border bg-popover p-1 shadow-lg">
          {clientes.length > 0 ? (
            clientes.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  onSelecionarTutor(c);
                  setTermo('');
                  setAberto(false);
                }}
                className="flex w-full items-start justify-between gap-2 rounded px-2.5 py-2 text-left text-xs hover:bg-muted/70"
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-foreground">{c.nome || 'Sem nome'}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {c.nome_pet ? `Pet: ${c.nome_pet}` : ''}
                    {c.nome_pet && c.telefone ? ' · ' : ''}
                    {c.telefone ? formatarTelefone(c.telefone) : ''}
                  </span>
                </span>
                <Badge variant="outline" className="shrink-0 text-[10px]">
                  Vincular
                </Badge>
              </button>
            ))
          ) : !carregando ? (
            <p className="p-2.5 text-center text-xs text-muted-foreground">
              Nenhum cliente encontrado. Preencha os campos abaixo para criar um novo tutor.
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
