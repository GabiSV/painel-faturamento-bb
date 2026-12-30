-- Run only in a disposable DEV project. Everything is rolled back.
begin;
-- Exercita apenas o validador privado, sem publicar estes registros sintéticos.
do $limites$
declare
 b jsonb:='["999000","Teste","Ativo","Civil","Teste","A",10,null,"",""]';
 g jsonb:='["999000","","TESTE","","2026-12-01","10:00","Demo",0,"","999000",null]';
 s jsonb; saida jsonb;
begin
 select jsonb_build_object('bb',jsonb_build_array(b),'gec',jsonb_agg(g)) into s from generate_series(1,50001);
 saida:=painel_private.validate_snapshot(s);
 if jsonb_array_length(saida->'gec')<>50001 then raise exception 'Base maior foi cortada'; end if;
 select jsonb_build_object('bb',(select jsonb_agg(b) from generate_series(1,38802)),'gec',jsonb_agg(g)) into s from generate_series(1,64548);
 saida:=painel_private.validate_snapshot(s);
 if jsonb_array_length(saida->'bb')<>38802 or jsonb_array_length(saida->'gec')<>64548 then raise exception 'Carga de 103.350 linhas incompleta'; end if;
 s:=jsonb_build_object('bb',(select jsonb_agg(b) from generate_series(1,50001)),'gec',(select jsonb_agg(g) from generate_series(1,100000)));
 begin
  perform painel_private.validate_snapshot(s); raise exception 'Aceitou mais de 150.000 linhas';
 exception when invalid_parameter_value then
  if position('150.000' in sqlerrm)=0 then raise; end if;
 end;
end;
$limites$;
insert into auth.users(id,aud,role,email,created_at,updated_at)
values
('20000000-0000-4000-8000-000000000001','authenticated','authenticated','admin-test-bb@example.invalid',now(),now()),
('20000000-0000-4000-8000-000000000002','authenticated','authenticated','assist-test-bb@example.invalid',now(),now()),
('20000000-0000-4000-8000-000000000003','authenticated','authenticated','viewer-test-bb@example.invalid',now(),now()),
('20000000-0000-4000-8000-000000000004','authenticated','authenticated','disabled-test-bb@example.invalid',now(),now());
insert into painel_private.profiles(user_id,role,active) values
('20000000-0000-4000-8000-000000000001','admin',true),
('20000000-0000-4000-8000-000000000002','assistente',true),
('20000000-0000-4000-8000-000000000003','visualizador',true),
('20000000-0000-4000-8000-000000000004','admin',false);
set local role anon;
do $$begin
 begin perform public.painel_snapshot(); raise exception 'anon unexpectedly read'; exception when insufficient_privilege then null; end;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000099',true);
do $$begin
 begin perform public.painel_snapshot(); raise exception 'unknown user unexpectedly read'; exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000004',true);
do $$begin
 begin perform public.painel_snapshot(); raise exception 'inactive user unexpectedly read'; exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000003',true);
do $$begin
 if public.painel_snapshot()->>'role' <> 'visualizador' then raise exception 'viewer role mismatch'; end if;
 begin perform * from painel_private.snapshot; raise exception 'direct table read'; exception when insufficient_privilege then null; end;
 begin perform public.painel_import('{}',0); raise exception 'viewer wrote'; exception when insufficient_privilege then null; end;
 begin perform public.painel_goals('[]',0); raise exception 'viewer edited goals'; exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',true);
do $$
declare result jsonb; rev bigint; ver bigint; payload jsonb:='{"bb":[["90001000","Demo","Ativo","Civil","Teste","Ativo",1000,null,"",""]],"gec":[["90001000","","VALIDAÇÃO DE MINUTA","","2026-12-23","10:00","Operador Demo",7,"","90001000",null]],"sources":{}}';
begin
 result:=public.painel_snapshot(); rev:=(result->>'revision')::bigint;ver:=(result->>'version')::bigint;
 begin perform public.painel_import('{"bb":[],"gec":[]}',rev); raise exception 'invalid accepted'; exception when invalid_parameter_value then null; end;
 result:=public.painel_import(payload,rev);
 if (result->>'revision')::bigint<>rev+1 or (result->>'version')::bigint<>ver+1 or result->'state'->'bb'->0->>0<>'90001000' then raise exception 'snapshot not updated'; end if;
 begin perform public.painel_import(payload,rev); raise exception 'stale revision accepted'; exception when serialization_failure then null; end;
 begin perform public.painel_goals('[]',ver+1); raise exception 'assistant edited goals'; exception when insufficient_privilege then null; end;
end$$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',true);
do $$
declare result jsonb; ver bigint;
begin
 result:=public.painel_snapshot();ver:=(result->>'version')::bigint;
 result:=public.painel_goals('[{"scope":"lot","name":"Demo","metric":"cpc","target":10}]',ver);
 if result->'goals'->0->>'target'<>'10' or (result->>'version')::bigint<>ver+1 then raise exception 'goals not updated'; end if;
end$$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000003',true);
do $$begin
 if public.painel_snapshot()->'goals'->0->>'target'<>'10' then raise exception 'viewer did not read shared goals'; end if;
 if public.painel_snapshot()->'state'->'bb'->0->>0<>'90001000' then raise exception 'viewer did not read shared data'; end if;
end$$;
reset role;
rollback;
select 'OK — anon, sem perfil, inativo, leitor, assistente, admin, carga inválida, concorrência, persistência compartilhada; teste revertido' as result;
