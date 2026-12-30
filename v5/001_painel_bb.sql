-- Painel BB V5 — ambiente de desenvolvimento, exclusivamente dados fictícios.
-- Aplicar uma vez pelo responsável do projeto Supabase. Não contém dados reais,
-- credenciais ou tokens. Não utilizar em produção sem revisão e aprovação de TI.
begin;
create schema if not exists painel_private;
revoke all on schema painel_private from public,anon,authenticated;
create table painel_private.profiles (
 user_id uuid primary key references auth.users(id) on delete cascade,
 role text not null check (role in ('admin','assistente','visualizador')),
 active boolean not null default true
);
create table painel_private.snapshot (
 id integer primary key check (id=1),
 state jsonb not null default '{"bb":[],"gec":[],"sources":{"bb":"Aguardando importação","gec":"Aguardando importação"}}',
 goals jsonb not null default '[]',
 revision bigint not null default 0,
 version bigint not null default 0,
 updated_at timestamptz,
 updated_by uuid references auth.users(id) on delete set null
);
insert into painel_private.snapshot(id) values(1);
alter table painel_private.profiles enable row level security;
alter table painel_private.snapshot enable row level security;
revoke all on all tables in schema painel_private from public,anon,authenticated;

-- As funções SECURITY DEFINER acessam a área privada apenas após conferir a
-- identidade autenticada e o perfil ativo. Nenhuma tabela é acessível diretamente.
create function painel_private.signed_in_role() returns text
language sql stable security definer set search_path=''
as $$
 select p.role from painel_private.profiles as p
 where p.user_id=auth.uid() and p.active;
$$;
revoke all on function painel_private.signed_in_role() from public,anon,authenticated;

create function painel_private.painel_snapshot() returns jsonb
language plpgsql stable security definer set search_path=''
as $$
declare
 r text := painel_private.signed_in_role();
 result jsonb;
begin
 if r is null then raise exception 'Perfil não autorizado' using errcode='42501'; end if;
 select jsonb_build_object('state',s.state,'goals',s.goals,'revision',s.revision,
 'version',s.version,'updated_at',s.updated_at,'updated_by',s.updated_by,'role',r)
 into result from painel_private.snapshot s where s.id=1;
 return result;
end;
$$;
revoke all on function painel_private.painel_snapshot() from public,anon,authenticated;
grant execute on function painel_private.painel_snapshot() to authenticated;

create function painel_private.painel_version() returns jsonb
language plpgsql stable security definer set search_path=''
as $$
begin
 if painel_private.signed_in_role() is null then
 raise exception 'Perfil não autorizado' using errcode='42501'; end if;
 return (select jsonb_build_object('version',version,'role',painel_private.signed_in_role()) from painel_private.snapshot where id=1);
end;
$$;
revoke all on function painel_private.painel_version() from public,anon,authenticated;
grant execute on function painel_private.painel_version() to authenticated;

-- Conjunto reduzido de linhas da V4. Valida posição, formato e tamanhos.
-- Registros sintéticos apenas neste projeto de demonstração.
create function painel_private.validate_snapshot(p_state jsonb) returns jsonb
language plpgsql immutable set search_path=''
as $$
declare b jsonb; g jsonb; x jsonb; j integer;
begin
 if p_state is null or jsonb_typeof(p_state) <> 'object'
 or jsonb_typeof(p_state->'bb') is distinct from 'array'
 or jsonb_typeof(p_state->'gec') is distinct from 'array'
 then raise exception 'Estrutura inválida' using errcode='22023'; end if;
 b:=p_state->'bb'; g:=p_state->'gec';
 -- As duas bases disputam o mesmo orçamento: 100 mil linhas e 20 MiB por carga.
 if jsonb_array_length(b)=0 or jsonb_array_length(g)=0
 then raise exception 'Importe as duas bases com pelo menos uma linha de dados em cada uma.' using errcode='22023'; end if;
 if jsonb_array_length(b)+jsonb_array_length(g)>100000
 then raise exception 'As duas bases juntas ultrapassam 100.000 linhas.' using errcode='22023'; end if;
 if octet_length(p_state::text)>20*1024*1024 then raise exception 'Carga superior ao limite da demonstração' using errcode='22023'; end if;
 for x in select value from jsonb_array_elements(b) loop
  if jsonb_typeof(x) is distinct from 'array' then raise exception 'Linha BB inválida' using errcode='22023'; end if;
  if jsonb_array_length(x)<>10 or jsonb_typeof(x->0) is distinct from 'string'
    or (x->>0) !~ '^[0-9]{0,35}$' or (x->>9) !~ '^[0-9]{0,35}$'
    or jsonb_typeof(x->6) not in ('number','null')
    or (jsonb_typeof(x->6)='number' and abs((x->>6)::numeric)>1e15)
    or jsonb_typeof(x->7) not in ('number','null')
    or (jsonb_typeof(x->7)='number' and ((x->>7) !~ '^[0-9]{1,2}$' or (x->>7)::numeric not between 0 and 31))
    or jsonb_typeof(x->8) is distinct from 'string' or x->>8 is distinct from '' or jsonb_typeof(x->9) is distinct from 'string'
  then raise exception 'Linha BB inválida' using errcode='22023'; end if;
  for j in 1..5 loop
   if jsonb_typeof(x->j) is distinct from 'string' or length(x->>j)>300
   then raise exception 'Dimensão BB inválida' using errcode='22023'; end if;
  end loop;
 end loop;
 for x in select value from jsonb_array_elements(g) loop
  if jsonb_typeof(x) is distinct from 'array' then raise exception 'Linha CRM inválida' using errcode='22023'; end if;
  if jsonb_array_length(x)<>11 or jsonb_typeof(x->0) is distinct from 'string'
    or (x->>0) !~ '^[0-9]{0,35}$' or jsonb_typeof(x->1) is distinct from 'string' or x->>1 is distinct from ''
    or jsonb_typeof(x->7) is distinct from 'number'
    or jsonb_typeof(x->10) not in ('number','null')
    or (jsonb_typeof(x->10)='number' and ((x->>10) !~ '^[0-9]{1,2}$' or (x->>10)::numeric not between 0 and 31))
  then raise exception 'Linha CRM inválida' using errcode='22023'; end if;
  for j in 2..6 loop
   if jsonb_typeof(x->j) is distinct from 'string' or length(x->>j)>300
   then raise exception 'Campo CRM inválido' using errcode='22023'; end if;
  end loop;
  if jsonb_typeof(x->8) is distinct from 'string' or length(x->>8)>300
  or jsonb_typeof(x->9) is distinct from 'string' or length(x->>9)>100
  or (x->>4) !~ '^(|[0-9]{4}-[0-9]{2}-[0-9]{2})$'
  or (x->>5) !~ '^(|([01][0-9]|2[0-3]):[0-5][0-9])$'
  then raise exception 'Campo CRM inválido' using errcode='22023'; end if;
  if x->>4<>'' then
   begin
    perform (x->>4)::date;
   exception when others then raise exception 'Data CRM inválida' using errcode='22023';
   end;
  end if;
 end loop;
 -- Não confiar em marcas calculadas no cliente; são sempre recalculadas pelo motor.
 -- O valor bruto da FATURA só é preservado se contiver formatação numérica.
 select jsonb_agg(jsonb_set(jsonb_set(v,'{7}','0'::jsonb),'{9}',to_jsonb(
 case when v->>9 ~ '^[0-9. /+eE-]*$' then v->>9 else '' end)) order by ord)
 into g from jsonb_array_elements(g) with ordinality as t(v,ord);
 if not exists(select 1 from jsonb_array_elements(b) v where v->>0<>'')
 or not exists(select 1 from jsonb_array_elements(g) v where v->>0<>'')
 then raise exception 'Chaves inválidas' using errcode='22023'; end if;
 return jsonb_build_object('bb',b,'gec',g,'sources',
 jsonb_build_object('bb','Analítico BB — última carga','gec','Analítico Gecobi — última carga'));
end;
$$;
revoke all on function painel_private.validate_snapshot(jsonb) from public,anon,authenticated;

create function painel_private.painel_import(p_state jsonb,p_revision bigint) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare r text:=painel_private.signed_in_role(); payload jsonb;
begin
 if r is null or r not in ('admin','assistente') then
 raise exception 'Sem permissão para importar' using errcode='42501'; end if;
 payload:=painel_private.validate_snapshot(p_state);
 update painel_private.snapshot set state=payload,revision=revision+1,version=version+1,
 updated_at=clock_timestamp(),updated_by=auth.uid()
 where id=1 and revision=p_revision;
 if not found then raise exception 'Conflito de revisão: recarregue a base' using errcode='40001'; end if;
 return painel_private.painel_snapshot();
end;
$$;
revoke all on function painel_private.painel_import(jsonb,bigint) from public,anon,authenticated;
grant execute on function painel_private.painel_import(jsonb,bigint) to authenticated;

create function painel_private.painel_goals(p_goals jsonb,p_version bigint) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare x jsonb; g jsonb:='[]'; unique_count bigint;
begin
 if painel_private.signed_in_role() is distinct from 'admin' then
 raise exception 'Somente administrador altera metas' using errcode='42501'; end if;
 if jsonb_typeof(p_goals) is distinct from 'array' then raise exception 'Metas inválidas' using errcode='22023'; end if;
 if jsonb_array_length(p_goals)>500 then raise exception 'Limite de metas excedido' using errcode='22023'; end if;
 for x in select value from jsonb_array_elements(p_goals) loop
  if jsonb_typeof(x) is distinct from 'object'
    or (x->>'scope') is null or x->>'scope' not in ('lot','operator')
    or (x->>'metric') is null or x->>'metric' not in ('acionamento','alo','cpc','acordo','extinto')
    or jsonb_typeof(x->'name') is distinct from 'string'
    or length(trim(x->>'name')) not between 1 and 300
    or jsonb_typeof(x->'target') is distinct from 'number'
    or (x->>'target') !~ '^[0-9]{1,7}$'
  then raise exception 'Meta inválida' using errcode='22023'; end if;
  if (x->>'target')::numeric not between 1 and 1000000 then raise exception 'Meta fora do limite' using errcode='22023'; end if;
  g:=g||jsonb_build_array(jsonb_build_object('scope',x->>'scope','name',trim(x->>'name'),'metric',x->>'metric','target',(x->>'target')::int));
 end loop;
 select count(distinct (v->>'scope',v->>'name',v->>'metric')) into unique_count from jsonb_array_elements(g) v;
 if unique_count<>jsonb_array_length(g) then raise exception 'Metas duplicadas' using errcode='22023'; end if;
 update painel_private.snapshot set goals=g,version=version+1 where id=1 and version=p_version;
 if not found then raise exception 'Conflito de versão: recarregue' using errcode='40001'; end if;
 return painel_private.painel_snapshot();
end;
$$;
revoke all on function painel_private.painel_goals(jsonb,bigint) from public,anon,authenticated;
grant execute on function painel_private.painel_goals(jsonb,bigint) to authenticated;

-- Public RPC wrappers run as their caller. Privileged code stays in a schema
-- that is NOT exposed through PostgREST. No table rights are granted.
grant usage on schema painel_private to authenticated;

create function public.painel_snapshot() returns jsonb
language sql stable security invoker set search_path=''
as $$ select painel_private.painel_snapshot(); $$;
create function public.painel_version() returns jsonb
language sql stable security invoker set search_path=''
as $$ select painel_private.painel_version(); $$;
create function public.painel_import(p_state jsonb,p_revision bigint) returns jsonb
language sql volatile security invoker set search_path=''
as $$ select painel_private.painel_import(p_state,p_revision); $$;
create function public.painel_goals(p_goals jsonb,p_version bigint) returns jsonb
language sql volatile security invoker set search_path=''
as $$ select painel_private.painel_goals(p_goals,p_version); $$;

revoke all on function public.painel_snapshot(), public.painel_version(),
 public.painel_import(jsonb,bigint), public.painel_goals(jsonb,bigint)
 from public,anon,authenticated;
grant execute on function public.painel_snapshot(), public.painel_version(),
 public.painel_import(jsonb,bigint), public.painel_goals(jsonb,bigint)
 to authenticated;

commit;

-- Próximos passos após criar usuários via Authentication > Users:
-- 1) Desabilitar cadastro público no Auth, criar contas por convite/admin.
-- 2) Atribuir usuários aprovados por UUID em painel_private.profiles via SQL Editor.
-- Exemplo de modelo (não executar com UUID fictício):
-- INSERT INTO painel_private.profiles(user_id, role) VALUES ('UUID-DO-USUARIO','admin');
-- 3) Testar anon=sem acesso, visualizador=leitura, assistente=importação, admin=metas.
-- 4) Só após testes, conectar a versão operacional do frontend ao projeto DEV.
