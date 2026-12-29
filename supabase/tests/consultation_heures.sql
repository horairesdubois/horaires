-- Base locale uniquement. Les demandes par message restent possibles.
begin;
do $$
declare
 a uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); ta uuid; te uuid;
 j date:='2026-09-02'; r jsonb;
begin
 if exists(select from public.pointages) then raise exception 'Base de test vide requise'; end if;
 insert into public.employes(id,prenom,role,pin_hash,actif,cle_acces,pointage_actif) values
 (a,'Bureau','admin','test',true,replace(a::text,'-',''),false),
 (e,'Actif','employe','test',true,replace(e::text,'-',''),true);
 insert into public.sessions(employe_id) values(a) returning token into ta;
 insert into public.sessions(employe_id) values(e) returning token into te;
 assert not has_function_privilege('anon','public.pointage_pointer(uuid,date,text,integer,uuid)','execute');
 assert not has_function_privilege('authenticated','public.pointage_pointer(uuid,date,text,integer,uuid)','execute');
 assert not (public.enregistrer_jour(te,j,'travail','08:00','12:00','travail','13:00','17:00','')->>'ok')::boolean;
 assert not (public.pointage_corriger(te,j,'[]','Correction',0,gen_random_uuid(),e)->>'ok')::boolean;
 r:=public.admin_enregistrer_jour(ta,e,j,'travail','08:00','12:00','travail','13:00','17:00','Test');
 assert (r->>'ok')::boolean,r::text;
 assert not (public.supprimer_jour(te,j)->>'ok')::boolean;
 assert public.mes_pointages(te,2026,9)->'pointages'->0=jsonb_build_object('jour',j,'approuve',false);
 r:=public.pointage_lire(te,j,e);
 assert r->'pointage'=jsonb_build_object('jour',j,'approuve',false) and r->'evenements'='[]'::jsonb;
 assert not (public.pointage_lire(te,j,a)->>'ok')::boolean;
 assert (public.message_ecrire(te,2026,9,'Question sur ma journée',null,j)->>'ok')::boolean;
 assert public.pointage_lire(ta,j,e)->'pointage'->>'matin_debut'='08:00';
 assert (select bool_and(cle_acces=replace(id::text,'-','')) from public.employes where id in(a,e));
end $$;
rollback;
