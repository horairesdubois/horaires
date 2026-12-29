-- Uniquement sur une base de test vide, sans appeler les liens réels.
begin;
do $$
declare
  a uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid();
  ta uuid; te uuid; tc uuid; td uuid; r jsonb; k text; nouveau uuid;
begin
  if exists(select from public.pointages) then raise exception 'Base de test vide requise'; end if;
  insert into public.employes(id,prenom,role,pin_hash,actif,cle_acces) values
    (a,'Bureau','admin','test',true,replace(a::text,'-','')),
    (e,'Actif','employe','test',true,replace(e::text,'-','')),
    (d,'Ancien','employe','test',false,replace(d::text,'-','')),
    (c,'Ancien rôle','compta','test',false,replace(c::text,'-',''));
  insert into public.sessions(employe_id) values(c) returning token into tc;
  insert into public.sessions(employe_id) values(d) returning token into td;
  assert (public._auth(tc)).id is null and (public._auth(td)).id is null;
  assert not has_function_privilege('anon','public.compta_donnees(uuid,integer,integer)','execute');
  assert not has_function_privilege('anon','public._auth(uuid)','execute');
  assert not has_function_privilege('anon','public._emp_json_admin(public.employes)','execute');
  assert not (public.connexion_cle(replace(c::text,'-',''))->>'ok')::boolean;
  assert not (public.connexion_cle(replace(d::text,'-',''))->>'ok')::boolean;
  ta:=(public.connexion_cle(replace(a::text,'-',''))->>'token')::uuid;
  te:=(public.connexion_cle(replace(e::text,'-',''))->>'token')::uuid;
  assert (public._auth(ta)).id=a and (public._auth(te)).id=e;
  assert not (public.admin_donnees(te,2026,12)->>'ok')::boolean;
  assert not (public.pointage_lire(te,current_date,d)->>'ok')::boolean;
  assert not (public.admin_employe(ta,c,'Ancien','','',true,null,null,null,null,null,null,null)->>'ok')::boolean;
  assert not (public.admin_employe(ta,null,'Refus','','',true,null,null,null,null,null,null,'compta')->>'ok')::boolean;
  r:=public.admin_employe(ta,null,'Nouveau','','',true,null,null,null,null,null,'vitrerie','employe');
  assert (r->>'ok')::boolean,r::text;
  nouveau:=(r->>'id')::uuid;
  select cle_acces into k from public.employes where id=nouveau and not pin_actif and pointage_actif;
  assert (public.connexion_cle(k)->>'ok')::boolean;
  assert (select public._emp_json_admin(t)->>'cct'='vitrerie' from public.employes t where id=nouveau);
  assert (select public._emp_json_admin(t)->>'cle' is null from public.employes t where id=d);
  assert (public.admin_donnees(ta,2026,12)->>'ok')::boolean;
  assert not (public.message_ecrire(ta,2026,12,'Test',null::uuid,null)->>'ok')::boolean;
  assert not (public.message_ecrire(ta,2026,12,'Test',d,null)->>'ok')::boolean;
  assert (public.message_ecrire(ta,2026,12,'Test',e,null)->>'ok')::boolean;
  assert jsonb_array_length(public.messages_lire(te,2026,12,null,false)->'messages')=1;
  assert (select bool_and(cle_acces=replace(id::text,'-','')) from public.employes where id in (a,e,c,d));
end $$;
rollback;
