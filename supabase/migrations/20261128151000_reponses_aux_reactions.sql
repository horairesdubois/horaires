create or replace function public.pointage_lire(p_token uuid,p_jour date,p_employe uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare acteur public.employes; cible uuid; p public.pointages;
begin
 acteur:=public._auth(p_token);
 if acteur.id is null then return jsonb_build_object('ok',false,'erreur','session'); end if;
 cible:=coalesce(p_employe,acteur.id);
 if cible<>acteur.id and acteur.role not in ('admin','compta') then return jsonb_build_object('ok',false,'erreur','Accès refusé'); end if;
 if acteur.role='compta' and public._demo(cible) then return jsonb_build_object('ok',false,'erreur','Accès refusé'); end if;
 select * into p from public.pointages where employe_id=cible and jour=p_jour;
 return jsonb_build_object('ok',true,'serveur',clock_timestamp(),'aujourdhui',(clock_timestamp() at time zone 'Europe/Zurich')::date,
 'jour',p_jour,'pointage',case when p.id is not null then public._ptg_json(p) end,
 'evenements',coalesce(p.pointe_evenements,'[]'),'etat',coalesce(p.pointe_etat,'vide'),'version',coalesce(p.pointe_version,0),
 'correction_en_attente',exists(select 1 from public.pointage_corrections c where c.employe_id=cible and c.jour=p_jour and c.etat='attente'),
 'mes_reactions',case when acteur.role='employe' and cible=acteur.id then coalesce((
   select jsonb_agg(jsonb_build_object('message',c.motif,'etat',c.etat,'reponse',
    nullif(c.reponse,'Remplacée par la saisie directe du back-office')) order by c.demande_le desc)
   from public.pointage_corrections c where c.employe_id=acteur.id and c.auteur=acteur.id and c.jour=p_jour
 ),'[]'::jsonb) else '[]'::jsonb end,
 'corrections',case when acteur.role<>'admin' then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(c) order by c.demande_le) from public.pointage_corrections c where c.employe_id=cible and c.jour=p_jour),'[]') end,
 'incomplets',coalesce((select jsonb_agg(jour order by jour) from public.pointages where employe_id=cible and pointe_etat in ('travail','pause') and jour<p_jour),'[]'));
end $$;
