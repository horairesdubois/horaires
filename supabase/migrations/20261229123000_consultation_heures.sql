-- Les appels de l’administration restent disponibles. Les anciens clients
-- de pointage ne peuvent plus modifier une journée depuis un compte employé.
revoke execute on function public.pointage_pointer(uuid,date,text,integer,uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enregistrer_jour(p_token uuid, p_jour date, p_matin_type text, p_matin_debut text, p_matin_fin text, p_apm_type text, p_apm_debut text, p_apm_fin text, p_remarque text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare v_emp public.employes;
begin
  v_emp := public._auth(p_token);
  if v_emp.id is null then return jsonb_build_object('ok', false, 'erreur', 'session'); end if;
  if v_emp.role is distinct from 'admin' then
    return jsonb_build_object('ok', false, 'erreur', 'Heures gérées par le bureau');
  end if;
  return public._save_jour(v_emp.id, p_jour,
    p_matin_type, p_matin_debut, p_matin_fin, p_apm_type, p_apm_debut, p_apm_fin, p_remarque,
    false, v_emp.id);
end $function$;

CREATE OR REPLACE FUNCTION public.supprimer_jour(p_token uuid, p_jour date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare v_emp public.employes; v_p public.pointages;
begin
  v_emp := public._auth(p_token);
  if v_emp.id is null then return jsonb_build_object('ok', false, 'erreur', 'session'); end if;
  if v_emp.role is distinct from 'admin' then
    return jsonb_build_object('ok', false, 'erreur', 'Heures gérées par le bureau');
  end if;
  perform public._verrou_pointages(v_emp.id);
  select * into v_p from public.pointages
    where employe_id = v_emp.id and jour = p_jour for update;
  if coalesce(v_p.approuve, false) or coalesce(v_p.saisi_par = v_emp.id, false) then
    return jsonb_build_object('ok', false, 'code', 'jour_verrouille', 'erreur',
      'Journée confirmée ou approuvée — demandez son déblocage au back office');
  end if;
  perform set_config('horaires.acteur', v_emp.id::text, true);
  delete from public.pointages where employe_id = v_emp.id and jour = p_jour
    and not approuve and saisi_par is distinct from employe_id;
  if exists (select 1 from public.pointages
      where employe_id = v_emp.id and jour = p_jour and (approuve or saisi_par = employe_id)) then
    return jsonb_build_object('ok', false, 'code', 'jour_verrouille', 'erreur',
      'Journée confirmée ou approuvée — demandez son déblocage au back office');
  end if;
  return jsonb_build_object('ok', true);
end $function$;

CREATE OR REPLACE FUNCTION public.pointage_corriger(p_token uuid, p_jour date, p_evenements jsonb, p_motif text, p_version integer, p_requete uuid, p_employe uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare acteur public.employes; cible uuid; p public.pointages; id_demande uuid; v_analyse jsonb; ancien public.pointage_corrections;
begin
 acteur:=public._auth(p_token); cible:=coalesce(p_employe,acteur.id);
 if acteur.id is null or acteur.role is distinct from 'admin' then return jsonb_build_object('ok',false,'erreur','Accès refusé'); end if;
 if not exists(select 1 from public.employes where id=cible and role='employe' and pointage_actif) then return jsonb_build_object('ok',false,'erreur','Pointage non activé'); end if;
 -- Les heures saisies sur téléphone sont interprétées dans le fuseau de l'entreprise.
 begin
  select jsonb_agg(case when e ? 'heure' then jsonb_build_object('action',e->>'action','at',(p_jour+(e->>'heure')::time) at time zone 'Europe/Zurich') else e end order by n)
   into p_evenements from jsonb_array_elements(p_evenements) with ordinality x(e,n);
 exception when others then return jsonb_build_object('ok',false,'erreur','Heures invalides'); end;
 perform public._verrou_pointages(cible);
 select * into ancien from public.pointage_corrections where employe_id=cible and requete=p_requete;
 if found then
  if ancien.jour<>p_jour or ancien.proposition is distinct from p_evenements or ancien.motif is distinct from btrim(p_motif) then return jsonb_build_object('ok',false,'erreur','Requête déjà utilisée'); end if;
  return jsonb_build_object('ok',true,'id',ancien.id);
 end if;
 if p_requete is null or p_jour is null or p_jour<date '2026-10-12' or p_jour>(clock_timestamp() at time zone 'Europe/Zurich')::date or length(btrim(coalesce(p_motif,''))) not between 5 and 500 then return jsonb_build_object('ok',false,'erreur','Vérifiez la date et indiquez un motif de 5 à 500 caractères'); end if;
 select * into p from public.pointages where employe_id=cible and jour=p_jour for update;
 if p.id is not null and p.pointe_evenements is null then return jsonb_build_object('ok',false,'erreur','Utilisez la correction de la feuille manuelle pour cette journée'); end if;
 if coalesce(p.pointe_version,0) is distinct from p_version then return jsonb_build_object('ok',false,'erreur','Les pointages ont changé. Rechargez avant de corriger.'); end if;
 if exists(select 1 from public.pointage_corrections where employe_id=cible and jour=p_jour and etat='attente') then return jsonb_build_object('ok',false,'erreur','Une correction est déjà en attente'); end if;
 begin v_analyse:=public._pointe_analyser(p_jour,p_evenements); exception when others then return jsonb_build_object('ok',false,'erreur',sqlerrm); end;
 if v_analyse->>'etat'<>'termine' and acteur.role<>'admin' then return jsonb_build_object('ok',false,'erreur','La correction doit décrire la journée complète, jusqu’à la fin'); end if;
 insert into public.pointage_corrections(employe_id,jour,version,avant,proposition,motif,auteur,requete)
 values(cible,p_jour,p_version,coalesce(p.pointe_evenements,'[]'),p_evenements,btrim(p_motif),acteur.id,p_requete) returning id into id_demande;
 if not public._demo(cible) then perform public._journal(acteur.id,'pointage_correction_demandee',p_jour::text,jsonb_build_object('employe',(select prenom from public.employes where id=cible),'demande',id_demande,'origine',coalesce(p.pointe_evenements,'[]'),'proposition',p_evenements,'motif',btrim(p_motif))); end if;
 return jsonb_build_object('ok',true,'id',id_demande);
end $function$;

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
  select coalesce(jsonb_agg(case when v_emp.role = 'employe' and not p.approuve then jsonb_build_object('jour',p.jour,'approuve',false) else public._ptg_json(p) end order by p.jour), '[]'::jsonb) into v_ptgs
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
 'jour',p_jour,'pointage',case when p.id is not null then case when acteur.role = 'employe' and not p.approuve then jsonb_build_object('jour',p.jour,'approuve',false) else public._ptg_json(p) end end,
 'evenements',case when acteur.role = 'employe' and not p.approuve then '[]'::jsonb else coalesce(p.pointe_evenements,'[]') end,'etat',case when acteur.role='employe' and not p.approuve then 'attente' else coalesce(p.pointe_etat,'vide') end,'version',coalesce(p.pointe_version,0),
 'correction_en_attente',exists(select 1 from public.pointage_corrections c where c.employe_id=cible and c.jour=p_jour and c.etat='attente'),
 'mes_reactions',case when acteur.role='employe' and cible=acteur.id then coalesce((
   select jsonb_agg(jsonb_build_object('message',c.motif,'etat',c.etat,'reponse',
    nullif(c.reponse,'Remplacée par la saisie directe du back-office')) order by c.demande_le desc)
   from public.pointage_corrections c where c.employe_id=acteur.id and c.auteur=acteur.id and c.jour=p_jour
 ),'[]'::jsonb) else '[]'::jsonb end,
 'corrections',case when acteur.role<>'admin' then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(c) order by c.demande_le) from public.pointage_corrections c where c.employe_id=cible and c.jour=p_jour),'[]') end,
 'incomplets',coalesce((select jsonb_agg(jour order by jour) from public.pointages where employe_id=cible and pointe_etat in ('travail','pause') and jour<p_jour),'[]'));
end $function$;
