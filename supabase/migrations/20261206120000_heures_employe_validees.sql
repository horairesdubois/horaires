CREATE OR REPLACE FUNCTION public.mes_pointages(p_token uuid, p_annee integer, p_mois integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_emp public.employes; v_debut date; v_ptgs jsonb;
begin
  v_emp := public._auth(p_token);
  if v_emp.id is null then return jsonb_build_object('ok', false, 'erreur', 'session'); end if;
  if p_annee is null or p_mois is null or p_annee < 2020 or p_annee > 2100 or p_mois < 1 or p_mois > 12 then
    return jsonb_build_object('ok', false, 'erreur', 'Mois invalide');
  end if;
  if v_emp.role = 'employe' then
    update public.employes set derniere_connexion = now() where id = v_emp.id;
  end if;
  v_debut := make_date(p_annee, p_mois, 1);
  select coalesce(jsonb_agg(case when v_emp.role = 'employe' and not p.approuve then public._ptg_json(p) - array['matin_debut','matin_fin','apm_debut','apm_fin','pointe_segments','pointe_evenements','remarque'] || jsonb_build_object('pointe_evenements', case when p.pointe_evenements is not null then '[]'::jsonb end) else public._ptg_json(p) end order by p.jour), '[]'::jsonb) into v_ptgs
    from public.pointages p
   where p.employe_id = v_emp.id and p.jour >= v_debut and p.jour < v_debut + interval '1 month';
  return jsonb_build_object('ok', true, 'employe', public._emp_json(v_emp), 'pointages', v_ptgs, 'aujourdhui',(clock_timestamp() at time zone 'Europe/Zurich')::date);
end $function$;

CREATE OR REPLACE FUNCTION public.pointage_lire(p_token uuid, p_jour date, p_employe uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare acteur public.employes; cible uuid; p public.pointages;
begin
 acteur:=public._auth(p_token);
 if acteur.id is null then return jsonb_build_object('ok',false,'erreur','session'); end if;
 cible:=coalesce(p_employe,acteur.id);
 if cible<>acteur.id and acteur.role not in ('admin','compta') then return jsonb_build_object('ok',false,'erreur','Accès refusé'); end if;
 if acteur.role='compta' and public._demo(cible) then return jsonb_build_object('ok',false,'erreur','Accès refusé'); end if;
 select * into p from public.pointages where employe_id=cible and jour=p_jour;
 return jsonb_build_object('ok',true,'serveur',clock_timestamp(),'aujourdhui',(clock_timestamp() at time zone 'Europe/Zurich')::date,
 'jour',p_jour,'pointage',case when p.id is not null then case when acteur.role = 'employe' and not p.approuve then public._ptg_json(p) - array['matin_debut','matin_fin','apm_debut','apm_fin','pointe_segments','pointe_evenements','remarque'] || jsonb_build_object('pointe_evenements', case when p.pointe_evenements is not null then '[]'::jsonb end) else public._ptg_json(p) end end,
 'evenements',case when acteur.role = 'employe' and not p.approuve and (p.pointe_etat not in ('travail','pause') or p_jour <> (clock_timestamp() at time zone 'Europe/Zurich')::date) then '[]'::jsonb else coalesce(p.pointe_evenements,'[]') end,'etat',coalesce(p.pointe_etat,'vide'),'version',coalesce(p.pointe_version,0),
 'correction_en_attente',exists(select 1 from public.pointage_corrections c where c.employe_id=cible and c.jour=p_jour and c.etat='attente'),
 'mes_reactions',case when acteur.role='employe' and cible=acteur.id then coalesce((
   select jsonb_agg(jsonb_build_object('message',c.motif,'etat',c.etat,'reponse',
    nullif(c.reponse,'Remplacée par la saisie directe du back-office')) order by c.demande_le desc)
   from public.pointage_corrections c where c.employe_id=acteur.id and c.auteur=acteur.id and c.jour=p_jour
 ),'[]'::jsonb) else '[]'::jsonb end,
 'corrections',case when acteur.role<>'admin' then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(c) order by c.demande_le) from public.pointage_corrections c where c.employe_id=cible and c.jour=p_jour),'[]') end,
 'incomplets',coalesce((select jsonb_agg(jour order by jour) from public.pointages where employe_id=cible and pointe_etat in ('travail','pause') and jour<p_jour),'[]'));
end $function$;
