-- Les anciens comptes restent liés au journal et aux feuilles de temps.
-- Ne jamais régénérer de clé ni modifier de session d’un autre rôle.
update public.employes set actif=false, pin_actif=false
where role='compta' and (actif or pin_actif);
revoke execute on function public.compta_donnees(uuid,integer,integer) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public._auth(p_token uuid)
 RETURNS employes
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
  select e.* from public.sessions s
  join public.employes e on e.id = s.employe_id
  where s.token = p_token and s.expire_le > now() and e.actif and e.role in ('admin','employe')
$function$;

revoke execute on function public._auth(uuid) from public, anon, authenticated;

-- Ne plus transmettre de lien désactivé. La branche enregistrée doit être
-- visible dans le formulaire, sinon le simple enregistrement la remplace.
CREATE OR REPLACE FUNCTION public._emp_json_admin(e employes)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions'
AS $function$
  select public._emp_json(e) || jsonb_build_object(
    'cle', case when e.actif then e.cle_acces end, 'cct', e.cct,
    'derniere_connexion',
      to_char(e.derniere_connexion at time zone 'Europe/Zurich', 'YYYY-MM-DD"T"HH24:MI'))
$function$;

revoke execute on function public._emp_json_admin(public.employes) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_employe(p_token uuid, p_id uuid, p_prenom text, p_nom text, p_metier text, p_actif boolean, p_md text, p_mf text, p_ad text, p_af text, p_pin text, p_cct text DEFAULT NULL::text, p_role text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_emp public.employes; v_id uuid;
  v_md time; v_mf time; v_ad time; v_af time; v_cct text; v_role text;
begin
  v_emp := public._auth(p_token);
  if v_emp.id is null or v_emp.role <> 'admin' then
    return jsonb_build_object('ok', false, 'erreur', 'session');
  end if;
  if coalesce(trim(p_prenom), '') = '' then
    return jsonb_build_object('ok', false, 'erreur', 'Le prénom est obligatoire');
  end if;
  if p_id is not null and p_id = v_emp.id and not coalesce(p_actif, true) then
    return jsonb_build_object('ok', false, 'erreur', 'Impossible de désactiver votre propre compte');
  end if;
  v_cct := nullif(trim(coalesce(p_cct, '')), '');
  if v_cct is not null and v_cct not in ('ferblanterie', 'chauffage', 'vitrerie') then
    return jsonb_build_object('ok', false, 'erreur', 'Branche CCT inconnue');
  end if;
  v_role := nullif(trim(coalesce(p_role, '')), '');
  if v_role is not null and v_role <> 'employe' then
    return jsonb_build_object('ok', false, 'erreur', 'Rôle inconnu');
  end if;
  if exists (select from public.employes e where e.id=p_id and e.role='compta') then
    return jsonb_build_object('ok', false, 'erreur', 'Accès retiré');
  end if;
  if p_id is not null and v_role is not null
     and exists (select 1 from public.employes e where e.id = p_id and e.role = 'admin') then
    v_role := null;
  end if;
  begin
    v_md := coalesce(nullif(trim(coalesce(p_md, '')), '')::time, time '08:00');
    v_mf := coalesce(nullif(trim(coalesce(p_mf, '')), '')::time, time '12:00');
    v_ad := coalesce(nullif(trim(coalesce(p_ad, '')), '')::time, time '13:00');
    v_af := coalesce(nullif(trim(coalesce(p_af, '')), '')::time, time '17:00');
  exception when others then
    return jsonb_build_object('ok', false, 'erreur', 'Heure invalide dans la journée type');
  end;
  if p_pin is not null and p_pin <> '' then
    if p_pin !~ '^[0-9]{6,10}$' then
      return jsonb_build_object('ok', false, 'erreur', 'Le code PIN doit comporter 6 à 10 chiffres');
    end if;
    if exists (select 1 from public.employes e
                where (p_id is null or e.id <> p_id)
                  and e.pin_hash = extensions.crypt(p_pin, e.pin_hash)) then
      return jsonb_build_object('ok', false, 'erreur', 'Ce code PIN est déjà utilisé par quelqu''un d''autre');
    end if;
  end if;
  if p_id is null then
    -- Les techniciens utilisent exclusivement leur lien. Aucun code à distribuer.
    if p_pin is null or p_pin = '' then
      p_pin := encode(extensions.gen_random_bytes(24), 'hex');
    end if;
    insert into public.employes (prenom, nom, metier, actif, matin_debut_def, matin_fin_def,
                                 apm_debut_def, apm_fin_def, pin_hash, cle_acces, cct, role, pin_actif)
    values (trim(p_prenom), coalesce(trim(p_nom), ''), coalesce(trim(p_metier), ''), coalesce(p_actif, true),
            v_md, v_mf, v_ad, v_af, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)),
            encode(extensions.gen_random_bytes(16), 'hex'),
            coalesce(v_cct, 'ferblanterie'), 'employe', false)
    returning id into v_id;
  else
    update public.employes set
      prenom = trim(p_prenom), nom = coalesce(trim(p_nom), ''), metier = coalesce(trim(p_metier), ''),
      actif = coalesce(p_actif, true),
      matin_debut_def = v_md, matin_fin_def = v_mf, apm_debut_def = v_ad, apm_fin_def = v_af,
      cct = coalesce(v_cct, cct),
      role = coalesce(v_role, role),
      pin_hash = case when p_pin is not null and p_pin <> ''
                      then extensions.crypt(p_pin, extensions.gen_salt('bf', 8))
                      else pin_hash end
    where id = p_id returning id into v_id;
    if v_id is null then
      return jsonb_build_object('ok', false, 'erreur', 'Employé introuvable');
    end if;
    if not coalesce(p_actif, true) then
      delete from public.sessions where employe_id = p_id;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $function$;

-- Le fil sans destinataire était celui de la comptabilité.
CREATE OR REPLACE FUNCTION public.message_ecrire(p_token uuid, p_annee integer, p_mois integer, p_texte text, p_employe uuid DEFAULT NULL::uuid, p_jour date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare v_emp public.employes; v_txt text; v_fil uuid; v_jour date;
begin
  v_emp := public._auth(p_token);
  if v_emp.id is null then
    return jsonb_build_object('ok', false, 'erreur', 'session');
  end if;
  if p_annee is null or p_mois is null or p_annee < 2020 or p_annee > 2100 or p_mois < 1 or p_mois > 12 then
    return jsonb_build_object('ok', false, 'erreur', 'Mois invalide');
  end if;
  v_txt := trim(coalesce(p_texte, ''));
  if v_txt = '' then return jsonb_build_object('ok', false, 'erreur', 'Message vide'); end if;
  if length(v_txt) > 2000 then
    return jsonb_build_object('ok', false, 'erreur', 'Message trop long (2000 caractères maximum)');
  end if;

  if v_emp.role = 'employe' then
    v_fil := v_emp.id;
  else
    v_fil := p_employe;
    if v_fil is null or not exists (
         select 1 from public.employes e where e.id = v_fil and e.role = 'employe' and e.actif) then
      return jsonb_build_object('ok', false, 'erreur', 'Choisissez un employé actif');
    end if;
  end if;

  -- La date doit tomber dans le mois du fil, sinon le lien renverrait vers un
  -- ecran que le destinataire n'a pas sous les yeux.
  v_jour := p_jour;
  if v_jour is not null
     and (extract(year from v_jour)::int <> p_annee or extract(month from v_jour)::int <> p_mois) then
    return jsonb_build_object('ok', false, 'erreur', 'La date doit appartenir au mois affiché');
  end if;

  insert into public.messages (annee, mois, auteur_id, texte, employe_id, jour,
                               lu_direction, lu_compta, lu_employe)
  values (p_annee, p_mois, v_emp.id, v_txt, v_fil, v_jour,
          v_emp.role = 'admin', v_emp.role = 'compta',
          v_fil is null or v_emp.role = 'employe');
  return jsonb_build_object('ok', true);
end $function$;


-- Certaines bases reconstruites ont encore l’ancienne signature à cinq arguments.
do $$
begin
  if to_regprocedure('public.message_ecrire(uuid,integer,integer,text,uuid)') is not null then
    revoke execute on function public.message_ecrire(uuid,integer,integer,text,uuid) from public, anon, authenticated;
  end if;
end $$;
revoke execute on function public.message_ecrire(uuid,integer,integer,text,uuid,date) from public, authenticated;
grant execute on function public.message_ecrire(uuid,integer,integer,text,uuid,date) to anon;
