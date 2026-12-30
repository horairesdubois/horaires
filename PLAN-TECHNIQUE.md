# Socle technique — dépannage, 3 techniciens, automatisation par IA

Document de décision. Objectif : arrêter de perdre du temps sur les demandes
clients, les devis, les factures, les relances et le suivi quotidien des
techniciens, en restant à un coût mensuel de l'ordre du prix d'un abonnement
téléphonique — et avec les données en Suisse.

---

## 1. Le vrai problème n'est pas l'outillage, c'est l'absence d'objet « intervention »

Aujourd'hui la demande d'un client existe sous cinq formes qui ne se parlent
pas : un appel Ringover, un e-mail Google Workspace, un message WhatsApp, une
phrase dite au technicien sur place, et une ligne griffonnée. Rien ne relie
« M. Duval a appelé mardi » à « Marc y est allé jeudi » à « facture 2026-118
impayée depuis 45 jours ».

Tant que cet objet n'existe pas en base, aucune IA ne peut aider : elle n'a
rien à lire, rien à surveiller, rien à relancer. **Toute la pile ci-dessous
n'a qu'un but : faire exister une ligne `intervention` et l'alimenter
automatiquement depuis les canaux existants.**

C'est exactement ce qui a fait marcher le pointage : l'objet `pointages` existe,
donc le contrôle du soir et la relance sont devenus possibles et automatiques.
On refait le même geste, un cran plus haut.

---

## 2. La pile recommandée

| Brique | Choix | Pourquoi | Coût/mois |
|---|---|---|---|
| Serveur | **Infomaniak Public Cloud** (Genève/Winterthur) ou **Exoscale** (CH-GVA-2) | Datacenters suisses, facturation en CHF, ISO 27001 | CHF 10–25 |
| Base | **PostgreSQL 17** + **PostgREST**, en Docker | Continuité totale avec l'existant : mêmes fonctions RPC, mêmes `security definer`, même client | inclus |
| Application terrain + back office | **PWA mono-fichier**, comme `app/index.html` | Zéro store, zéro build, déjà adoptée par les techniciens | inclus |
| Fichiers (photos, PDF) | **MinIO** sur la même VM, ou Infomaniak Swiss Backup | Photos d'intervention = preuve en cas de litige | CHF 5–10 |
| IA | **Infomaniak AI Tools** (API compatible OpenAI, modèles hébergés en Suisse) | Dès CHF 0.05 / million de tokens en entrée. Whisper inclus pour la transcription | CHF 5–20 |
| Téléphonie | **Ringover** (déjà en place) + ses webhooks | Chaque appel devient une ligne en base, gratuitement | existant |
| E-mails | **Google Workspace** (déjà en place) + Apps Script | Pas de serveur OAuth à maintenir | existant |
| Devis / factures / TVA / rappels | **bexio** via son API REST | Voir §5 — c'est le seul poste payant que je garde | CHF 45–79 |
| Orchestration | **`pg_cron` en base**, comme aujourd'hui | Vous avez déjà appris que les routines externes se font bloquer | inclus |

**Total nouveau : CHF 65–135/mois**, dont plus de la moitié pour bexio.
Sans bexio (facturation maison, §5 variante B) : **CHF 20–56/mois**.

À comparer : un logiciel de gestion d'interventions du marché coûte CHF 35–60
par utilisateur et par mois — soit CHF 175–300/mois à 5 comptes — et ne fera
pas le management IA que vous cherchez.

---

## 3. Hébergement en Suisse : à faire, mais sachez pourquoi

**Point juridique, pour éviter un malentendu coûteux :** la nLPD n'impose
*aucune* obligation générale d'héberger en Suisse. Un datacenter allemand ou
irlandais est parfaitement licite, l'UE bénéficiant d'une décision d'adéquation.
Votre projet Supabase actuel (Francfort) n'est donc pas hors-la-loi.

Héberger en Suisse est un choix **commercial et de confiance** — surtout si vous
visez des régies, des gérances ou des mandats publics, où « données en Suisse »
se met dans une offre. Et à CHF 10–25/mois, l'argument coûte moins cher que la
discussion.

Conséquence pratique : **Supabase managé n'a pas de région suisse.** Vous ne
pouvez pas simplement déplacer le projet. Deux options :

- **A — Une VM suisse, Docker Compose** : `postgres` + `postgrest` + `caddy`
  (+ `minio`). Vous gardez 100 % de votre SQL existant, vous perdez le Studio et
  l'hébergement managé. Sauvegarde : `pg_dump` nocturne vers Swiss Backup.
  *C'est ma recommandation.* La surface est minuscule et vous n'utilisez déjà pas
  GoTrue (votre authentification PIN + jeton est écrite en SQL).
- **B — Rester sur Supabase Francfort** et n'installer en Suisse que le
  travailleur IA. Moins d'ops, mais l'argument « données en Suisse » tombe, et
  vous gardez le bricolage `keepalive.yml` contre la mise en veille du plan
  gratuit.

Ne migrez pas le pointage tout de suite : montez le nouveau système sur la VM
suisse, laissez `horaires` où il est, et rapatriez-le une fois la VM éprouvée.
Ça supprimera au passage le keepalive.

---

## 4. Faire entrer les demandes toutes seules

### 4.1 Ringover — chaque appel devient une ligne

Ringover envoie des webhooks sur appel entrant, appel manqué, appel répondu et
message vocal (avec transcription). Un point d'entrée HTTP sur la VM, et :

- appel entrant d'un numéro inconnu → `demande` en état `à_qualifier` ;
- appel manqué → tâche de rappel, avec relance si personne n'a rappelé à 2 h ;
- appel terminé → l'enregistrement est récupéré, transcrit, résumé, et le
  résumé atterrit dans la `demande` (adresse, nature de la panne, urgence).

**Ne prenez pas l'option Empower à USD 39/utilisateur/mois.** Vous n'avez besoin
que de la transcription : Whisper chez Infomaniak vous la donne pour quelques
centimes par heure d'audio. Même chose pour l'agent vocal AIRO à €0.39/minute et
le module omnicanal à €29/licence : ce sont des surcouches qui refacturent cher
ce que votre base fera gratuitement une fois qu'elle existe.

### 4.2 Google Workspace — les leads par e-mail

Le plus robuste à votre taille n'est pas l'API Gmail avec Pub/Sub, c'est un
**Google Apps Script** avec déclencheur temporel : il tourne chez Google,
gratuitement, lit un libellé `Leads`, poste vers votre API, applique un libellé
`Traité`. Pas de serveur OAuth, pas de jeton à renouveler, pas de quota à
surveiller. Vingt lignes de code.

L'IA extrait ensuite : nom, adresse, téléphone, nature du dépannage, urgence
estimée, et si le client est déjà connu.

### 4.3 WhatsApp — le point qui va vous surprendre

WhatsApp gratuit ne s'automatise pas. Il faut la WhatsApp Business Platform,
facturée **au message depuis le 1er juillet 2025** ; et à partir du
**1er octobre 2026**, Meta facturera aussi les réponses de service et les
messages utilitaires envoyés dans la fenêtre de 24 h — la partie gratuite
disparaît donc bientôt.

**Ma recommandation : ne branchez pas WhatsApp maintenant.** Faites l'inverse —
sortez le travail de WhatsApp :

- **côté techniciens**, la coordination passe dans la PWA (vous savez déjà que
  ça prend : le pointage l'a prouvé). WhatsApp redevient ce qu'il aurait dû
  rester, un canal informel ;
- **côté clients**, la confirmation d'intervention et le rappel de rendez-vous
  partent en **SMS via Ringover**, que vous payez déjà.

Vous rebranchez WhatsApp Business plus tard, si et seulement si le volume de
messages clients entrants le justifie.

---

## 5. Devis, factures, relances impayés

C'est là que se joue votre trésorerie, et c'est là que je vous conseille de
**payer plutôt que de construire**.

### Variante A — bexio (recommandée)

CHF 45/mois (1 utilisateur), 52 (2), 79 (5), 129 (25). API REST documentée sur
`dev.bexio.com` : contacts, devis, factures, écritures, paiements, en OAuth2 ou
jeton personnel. QR-factures conformes. **Rappels automatiques paramétrables.**
*(Une promotion −40 % nouveaux clients circulait avec échéance au 28.08.2026 —
à vérifier directement chez eux avant de signer.)*

Ce que ça vous achète vraiment :

- la TVA et le plan comptable suisses maintenus par quelqu'un d'autre ;
- les **relances impayés résolues sans une ligne de code** : vous décidez du
  nombre de rappels et du délai, bexio envoie ;
- un accès direct pour votre fiduciaire — que vous outillez déjà pour les
  salaires ;
- le rapprochement bancaire avec les fichiers camt de votre banque.

Votre système reste le maître de l'opérationnel et pousse la facture par API
dès que l'intervention est clôturée. bexio reste le maître du grand livre.

### Variante B — tout maison

`swissqrbill` (npm, libre, PDF et SVG, factures en français) génère des
QR-factures conformes gratuitement. Le rapprochement se fait en important le
**camt.054** de votre banque, la relance devient un `pg_cron` de plus.

Économie : ~CHF 660/an. Ce que vous achetez en échange : la responsabilité de
la conformité TVA et comptable, et l'accord de votre fiduciaire. À ne choisir
que si votre fiduciaire confirme qu'un export CSV lui suffit — comme pour les
salaires. **Vérifiez au passage que votre banque fournit le camt.054 sans
supplément.**

### Le devis assisté, dans les deux cas

Le technicien dicte son rapport dans la PWA → Whisper (Suisse) → texte →
l'IA propose les lignes de devis à partir de votre catalogue de prestations et
des tarifs déjà pratiqués sur des interventions comparables. **L'IA propose, le
back office valide en un geste.** Jamais d'envoi automatique d'un prix à un
client : c'est le seul endroit où une hallucination vous coûte de l'argent réel.

---

## 6. Le management des techniciens par l'IA

C'est le cœur de votre demande, et vous avez déjà écrit la moitié de la réponse
dans ce dépôt.

### Le cycle de vie qui produit la donnée

L'IA ne peut surveiller que ce que le terrain émet naturellement. L'intervention
passe par : `planifiée → acceptée → en route → sur place → terminée`, chaque
transition étant un bouton unique dans la PWA. Plus un rapport dicté et deux
photos. Rien à saisir, rien à taper.

### Le contrôle continu

Un `pg_cron` compare en permanence l'attendu au réel, et interpelle :

- rendez-vous à 9 h, toujours pas `en route` à 9 h 10 → question au technicien ;
- `sur place` depuis 3 h sur un dépannage estimé à 1 h → question au technicien,
  et signalement à la direction si sans réponse ;
- intervention `terminée` sans rapport ni photo à 18 h → relance ;
- intervention terminée depuis 48 h et pas facturée → relance au back office ;
- devis envoyé il y a 7 jours sans réponse → proposition de relance client.

### Les deux synthèses quotidiennes pour la direction

- **7 h 30** — ce qui est à risque aujourd'hui : sous-effectif, trajets
  incohérents, urgence non attribuée, client déjà mécontent.
- **19 h** — ce qui n'est pas clos : rapports manquants, interventions non
  facturées, impayés franchis dans la journée.

Un message chacune, pas un tableau de bord à aller consulter.

### Deux règles de ton, que vous avez déjà apprises à vos dépens

1. **Les relances automatiques sont signées « Back office », jamais
   « Direction ».** C'est écrit dans la migration
   `20260825150000_confirmation_et_relance_autonome.sql` et c'est juste : un
   technicien qui croit que son patron l'écrit personnellement à chaque oubli
   finit par détester l'outil.
2. **Le texte du rappel reste neutre** (commit `949e6da`). L'IA rédige, mais
   dans un gabarit borné — elle ne choisit pas le ton toute seule.

C'est ce qui a fait accepter le pointage. Ne le perdez pas en montant en
puissance : l'IA doit ressembler à un assistant de back office consciencieux,
pas à un contremaître.

---

## 7. Le modèle de données, en une esquisse

```
clients        (particulier | régie | gérance, adresse de facturation, conditions)
demandes       (source: ringover|email|whatsapp|formulaire, brut, transcription,
                résumé_ia, urgence, adresse, client_id?, état)
interventions  (demande_id, employe_id, créneau, état, rapport, durée_réelle)
photos         (intervention_id, objet_minio, prise_le)
devis          (intervention_id, lignes, montant, envoyé_le, accepté_le)
factures       (intervention_id, ref_bexio, montant, échéance, payée_le)
relances       (facture_id | devis_id, niveau, envoyée_le)
employes       (existant)
pointages      (existant)
```

Le lien `pointages` ↔ `interventions` est le gain caché : vous saurez enfin ce
qu'une intervention coûte réellement en heures, donc si vos prix tiennent.

---

## 8. Ce que je ne recommande pas, et pourquoi

| Écarté | Raison |
|---|---|
| WhatsApp Business Platform (maintenant) | Facturation au message, et la gratuité des réponses de service disparaît au 01.10.2026. Sortez le travail de WhatsApp plutôt que d'y payer l'entrée. |
| Ringover Empower (USD 39/util./mois) | Vous ne voulez que la transcription. Whisper en Suisse la fait pour des centimes. |
| Zapier / Make en plan payant | Facturé à la tâche ; vos volumes exploseraient le forfait. `pg_cron` fait déjà le travail chez vous. |
| n8n auto-hébergé | Gratuit et sans limite d'exécution, mais c'est une brique de plus à maintenir. **À garder en réserve** : le jour où le back office voudra modifier une automatisation sans développeur, il devient pertinent. |
| Un ERP complet (Odoo, Abacus) | Poids de paramétrage sans commune mesure avec 3 techniciens. |
| Une app mobile native | Store, comptes développeur, cycles de publication. La PWA a déjà fait ses preuves chez vous. |

---

## 9. Ordre de mise en œuvre

L'ordre est dicté par la trésorerie et par le risque de perte d'information.

**Étape 1 — Ne plus rien perdre.** VM suisse, base, objets `demande` et
`intervention`, webhook Ringover, Apps Script Gmail, PWA terrain avec le cycle
de vie et le rapport dicté. À la fin de cette étape, WhatsApp ne sert plus à
attribuer une intervention.

**Étape 2 — Encaisser plus vite.** Ouverture bexio, facturation poussée par API
à la clôture d'intervention, **et activation des rappels automatiques bexio** —
c'est le meilleur rapport effet/effort de tout le projet : les relances impayés
sont réglées par un écran de configuration, pas par du code.

**Étape 3 — Devis assistés.** Catalogue de prestations, proposition IA depuis le
rapport dicté, validation en un geste par le back office.

**Étape 4 — Management IA.** Contrôle continu, synthèses de 7 h 30 et 19 h.
En dernier volontairement : ces règles ne valent que si les données des étapes
1 à 3 sont fiables. Une IA qui relance sur des données fausses détruit en une
semaine la confiance que le pointage a mis des mois à construire.

**Étape 5 — Consolidation.** Rapatriement du pointage sur la VM suisse,
suppression du keepalive, lien heures ↔ interventions.

---

## 10. Ce qu'il reste à trancher

1. **bexio ou facturation maison ?** Question à poser à votre fiduciaire, pas à
   un développeur. Sa réponse décide de CHF 660/an et du périmètre de l'étape 2.
2. **Migration du pointage : maintenant ou à l'étape 5 ?** Je recommande
   l'étape 5 — pas de valeur nouvelle, et un risque sur un outil qui marche.
3. **Votre banque fournit-elle le camt.054 sans supplément ?** Détermine la
   faisabilité de la variante B et le rapprochement automatique dans les deux cas.
4. **Combien de demandes par jour, réellement ?** En dessous de ~30, tout ce
   document tient sur une seule VM à CHF 15/mois, et les coûts IA restent sous
   CHF 20/mois. Au-delà, seul le poste IA bouge, et lentement.

---

## 11. Claude : quelle porte d'entrée, et combien ça coûte

### 11.1 Amazon propose deux choses différentes — et aucune ne met Claude en Suisse

| Route | Qui l'exploite | Où tourne l'inférence | Identifiants de modèle |
|---|---|---|---|
| **API Anthropic directe** | Anthropic | `us` ou `global` — pas d'option européenne | `claude-opus-5` |
| **Claude Platform on AWS** | Anthropic, via AWS (IAM, facturation Marketplace) | idem API directe | `claude-opus-5` |
| **Amazon Bedrock** | AWS (partenaire) | **la région AWS que vous choisissez** | `anthropic.claude-opus-5` |

Le point qui compte pour vous : **Claude ne tourne nulle part en Suisse.** La région AWS
Europe (Zurich) `eu-central-2` existe, mais tous les modèles Claude récents n'y sont
accessibles que par *profil d'inférence inter-régions* — servis par la région du profil
qui a de la capacité, pas forcément Zurich. Et le profil européen ne comprend que des
régions UE : Francfort, Irlande, Paris, Stockholm, Milan, Espagne. La Suisse n'en fait
pas partie, puisqu'elle n'est pas dans l'UE.

**Ce n'est pas bloquant.** Un traitement en UE est un transfert vers un pays à protection
adéquate : c'est propre sous nLPD, sans paperasse supplémentaire. Et Anthropic
n'entraîne pas ses modèles sur les données commerciales.

### 11.2 L'architecture qui règle vraiment la question suisse

C'est le découpage, pas le fournisseur, qui protège vos clients :

- **l'enregistrement audio de l'appel — la donnée la plus sensible — reste en Suisse**,
  transcrit par Whisper chez Infomaniak ;
- **seul le texte part chez Claude** pour être compris, résumé, transformé en devis.

Claude ne prend d'ailleurs pas d'audio en entrée : la transcription devait de toute façon
se faire ailleurs. Autant que ce soit à Genève.

### 11.3 Les prix, au million de jetons

| Modèle | API directe | Bedrock | À quoi vous vous en servez |
|---|---|---|---|
| Claude Haiku 4.5 | 1.00 $ / 5.00 $ | 1.00 $ / 5.00 $ | qualification des demandes, contrôles, mise en forme des rapports |
| Claude Sonnet 5 | 2.00 $ / 10.00 $ | **3.00 $ / 15.00 $** | — |
| Claude Opus 5 | 5.00 $ / 25.00 $ | 5.00 $ / 25.00 $ | devis, synthèses à la direction, relances rédigées |

Opus et Haiku coûtent la même chose par les deux routes ; seul Sonnet 5 est 50 % plus
cher chez Bedrock. Pas d'abonnement, pas de minimum : on paie à l'usage.

### 11.4 Ce que ça donne à votre volume

Hypothèse, par jour ouvré : 20 demandes qualifiées, 12 interventions suivies,
8 devis rédigés, 12 contrôles automatiques, 2 synthèses à la direction. Soit 22 jours.

| Modèle | Entrée / mois | Sortie / mois | Coût |
|---|---|---|---|
| Haiku 4.5 — le volume mécanique | 1.50 M | 0.29 M | 2.95 $ |
| Opus 5 — le jugement | 1.98 M | 0.26 M | 16.28 $ |
| **Sous-total sans optimisation** | | | **19.23 $** |
| Avec cache de contexte sur le préfixe stable | | | **≈ 14 $** |

Le préfixe stable, c'est votre catalogue de prestations, vos consignes et votre
historique tarifaire : identiques à chaque appel, donc relus depuis le cache à
un dixième du prix.

**Comptez CHF 12–20 par mois. Budgétez CHF 25 pour avoir de la marge.**
Même en triplant votre activité, vous restez sous CHF 60.

### 11.5 Le piège à éviter

**L'API et l'abonnement Claude sont deux choses distinctes.** Un siège Claude Team
coûte 25 $ par mois avec un minimum de 5 sièges — soit environ CHF 100 par mois pour
une interface de discussion dont votre automatisation n'a aucun besoin, puisqu'elle
passe par l'API. Ne prenez des sièges que si le back office veut *en plus* discuter
avec Claude à la main.

### 11.6 Par quelle route commencer

**Commencez par l'API Anthropic directe.** Elle est plus simple (une clé, pas de compte
AWS), et elle donne accès à deux choses que Bedrock n'a pas et qui font baisser la
facture : le cache automatique de contexte, et l'API Batch à moitié prix pour tout ce
qui n'est pas urgent — typiquement la synthèse du soir.

**Passez à Bedrock, profil européen, le jour où un client l'exige par contrat** — une
régie, une gérance, un mandat public. Le basculement coûte une ligne : on remplace le
client `Anthropic()` par `AnthropicBedrockMantle(aws_region=...)`, et on préfixe les
identifiants de modèle par `anthropic.`. Le reste du code ne bouge pas. Ne montez pas
un compte AWS aujourd'hui pour une exigence que personne ne vous a encore posée.

---

## 12. Le budget complet

| Poste | CHF / mois | Remarque |
|---|---|---|
| Serveur — Infomaniak Public Cloud ou Exoscale, Genève | 15 | données applicatives en Suisse |
| Stockage photos + sauvegardes | 8 | |
| Transcription Whisper — Infomaniak | 5 | l'audio ne quitte pas la Suisse |
| **Claude — Haiku 4.5 + Opus 5** | **25** | consommation réelle 12–20 |
| Nom de domaine | 1 | |
| bexio Advanced, 2 utilisateurs | 52 | TVA, QR-factures, rappels automatiques |
| **Total** | **106** | **≈ CHF 1 270 par an** |

Inchangés : Ringover et Google Workspace, que vous payez déjà.

**Variantes :**

- **sans bexio** (facturation maison, `swissqrbill` + camt.054) : **CHF 54/mois**, environ
  CHF 650 par an ;
- **activité triplée** (60 demandes par jour) : seul le poste Claude bouge, vers CHF 60 —
  total **CHF 141/mois** ;
- **avec des sièges Claude Team** pour le back office : + CHF 100/mois environ. À ne
  prendre que si quelqu'un veut vraiment l'interface de discussion.

Aucun frais de mise en service : le compte AWS est gratuit, l'API Anthropic est
à l'usage sans minimum, et les CHF 300 de crédits d'essai d'Infomaniak couvrent
les premiers mois de serveur.

**Le poste qui domine reste bexio, pas l'IA.** Sur CHF 106, l'intelligence artificielle
en représente 25 — moins qu'un quart, et moins que ce que vous coûte une heure de
technicien à ne pas facturer.

---

## 13. Devis, QR-factures et relances : c'est fait, et c'est gratuit

Réponse courte à « est-ce possible gratuitement par API » : **oui, et il n'y a
même pas d'API à appeler.** `swissqrbill` est une bibliothèque sous licence MIT
qui tourne chez vous. Pas d'abonnement, pas de coût par facture, pas de compte
tiers — et surtout aucune donnée client qui sort de votre serveur pour aller
chercher un QR code ailleurs.

Le module est dans `facturation/`, la base dans
`supabase/migrations/20260826160000_devis_factures_relances.sql`, et le scénario
de bout en bout dans `supabase/tests/relances.sql`. Tout a été exécuté, pas
seulement écrit.

### 13.1 Ce qui est en place

| Brique | Où | État |
|---|---|---|
| Référence de paiement QRR et SCOR | `facturation/reference.mjs` | testée contre la base |
| Facture A4 conforme art. 26 LTVA, avec section QR | `facturation/facture.mjs` | PDF généré, une page |
| Rappel et mise en demeure, même référence | idem, paramètre `niveau` | PDF généré, une page |
| Intérêt moratoire 5 % (art. 104 al. 1 CO) | `_interet_moratoire()` | à la mise en demeure seulement |
| Escalade J+7 / J+21 / J+35 | `poser_relances()`, pg_cron | scénario passé |
| Rapprochement camt.054 | `enregistrer_paiement()` | scénario passé |
| Blocage d'une facture contestée | `bloquer_facture()` | scénario passé |

### 13.2 Les trois règles qui portent le module

**La référence ne change jamais.** Elle est calculée à l'émission et reprise
telle quelle sur le rappel et sur la mise en demeure. C'est elle qui permet au
camt.054 de dire quelle facture a été payée. Une référence qui bouge, c'est un
client relancé après avoir payé — la faute qui coûte le plus cher en réputation.

**Le paiement éteint la relance dans la même transaction.** `enregistrer_paiement()`
solde la facture *puis* annule les relances en attente, sans fenêtre entre les
deux. L'ordre inverse laisse passer un rappel pour une facture encaissée le
matin même.

**Une facture contestée se bloque.** Un client qui a écrit et qu'on relance
quand même ne revient pas. `bloquer_facture()` sort la facture du cycle et
annule ce qui était en attente.

### 13.3 Ce que le rapprochement fait quand il ne sait pas

La référence lue fait foi, en comparant sur la forme nue — les banques rendent
la référence groupée par cinq depuis la droite, parfois avec des tirets. À
défaut, repli sur le solde exact d'une facture ouverte, **et seulement s'il n'y
en a qu'une**. Deux factures au même montant : l'écriture est conservée sans
facture et attend un humain. On ne devine pas.

### 13.4 Ce qu'il vous reste à faire, et qui ne dépend pas de moi

1. **Demander le QR-IBAN à votre banque.** Il est gratuit sur simple demande.
   Sans lui, on reste sur référence SCOR avec votre IBAN ordinaire — ça marche,
   c'est juste moins lisible sur un extrait. Le code gère les deux et choisit
   tout seul : un QR-IBAN impose une référence QRR, un IBAN ordinaire une SCOR,
   et la banque refuse la combinaison inverse.
2. **Vérifier que la banque livre le camt.054 sans supplément.** C'est ce
   fichier qui ferme la boucle. Sans lui, les relances tournent à l'aveugle.
3. **Écrire les frais de rappel dans vos conditions générales.** L'intérêt
   moratoire de 5 % est dû de plein droit ; les frais de rappel, eux, ne tiennent
   que s'ils sont prévus au contrat avec un montant identifiable.
4. **Valider un exemplaire sur le portail de validation QR-facture** avant le
   premier envoi réel.

### 13.5 Ce que ça change pour bexio

Vos trois priorités — QR-factures, devis, relances automatiques — sont couvertes
gratuitement. Ce que bexio vend encore, ce n'est donc plus la facturation :
c'est la TVA, le plan comptable et l'accès de votre fiduciaire. **La question
n'est plus « acheter ou construire », elle est devenue « votre fiduciaire
accepte-t-il un export ? ».** Posez-lui celle-là, et rien d'autre.

### 13.6 Deux choses trouvées en exécutant vos migrations

En rejouant l'historique du dépôt sur une base vierge, **quatre migrations sur
dix-sept échouent** : elles référencent une colonne `employes.cle_acces` qu'aucune
migration ne crée. Elle a été ajoutée à la main en production.

Ça n'a aucun effet aujourd'hui — mais ça veut dire que **votre schéma ne se
reconstruit pas depuis le dépôt**. Le jour où vous montez le serveur suisse, ou
le jour où vous devez restaurer, il manquera cette colonne et quatre migrations
refuseront de passer. Une migration de rattrapage de trois lignes suffit à
refermer le trou. À faire avant la migration, pas pendant.

---

## 14. La BCGE peut-elle donner un accès API à la Sàrl ?

**Réponse honnête : pas au sens où vous l'entendez, et il ne faut pas attendre
après elle pour démarrer.**

### 14.1 Ce que j'ai trouvé, et ce que ça vaut

| Piste | Ce que c'est | Verdict |
|---|---|---|
| `developer.bcgef.fr` | Portail développeur avec bac à sable | **BCGE France**, entité distincte, sous DSP2 européenne. Ne couvre pas un compte genevois. |
| Multibanking PME | Offre BCGE pour les PME | Mentionne **EBICS** — et uniquement EBICS. Demande un contrat spécifique, un compte BCGE, le Netbanking actif et un administrateur Multibanking désigné. |
| bLink (SIX) | Plateforme suisse d'open banking, plus de 30 banques | La BCGE n'apparaît pas dans les participants que j'ai pu vérifier. |

Autrement dit : **il n'existe pas d'API REST publique BCGE pour un compte
d'entreprise suisse.** La voie automatisée réelle en Suisse, pour une PME, c'est
EBICS — un protocole bancaire, pas une API web. C'est plus lourd à mettre en
place, et c'est ce que font tous les logiciels comptables suisses.

### 14.2 Les quatre questions à poser à votre conseiller

Pas « avez-vous une API » — on vous répondra non, et ce sera une réponse inutile.
Demandez ceci, dans cet ordre :

1. **Un contrat EBICS direct sur nos propres comptes BCGE** est-il possible pour
   une Sàrl, et à quel tarif ? (Le Multibanking sert à atteindre des banques
   tierces ; c'est l'accès à vos comptes BCGE qui vous intéresse.)
2. **La livraison quotidienne du camt.054** (avis de crédit détaillés) est-elle
   incluse ou facturée en supplément ?
3. **Le QR-IBAN** — gratuit, et sous quel délai ?
4. **Si EBICS n'est pas envisageable à notre taille** : le camt.054 est-il
   téléchargeable depuis le Netbanking, dans quel format et à quelle fréquence ?

### 14.3 Pourquoi ça ne bloque rien

`enregistrer_paiement()` se moque de savoir comment le fichier est arrivé. Un
camt.054 téléchargé à la main depuis le Netbanking une fois par jour, déposé
dans un dossier, produit exactement le même résultat qu'une livraison EBICS.

**Démarrez comme ça.** Deux minutes par jour au back office, et la boucle est
fermée dès la première semaine. EBICS devient une optimisation à faire quand le
reste tourne — pas une condition préalable qui repousse le projet d'un trimestre.

---

## 15. Le programme de facturation dirigé par l'IA

Votre exigence : **l'IA dirige le contenu, elle ne touche pas au format.** Le
module `facturation/ia.mjs` la tient par construction, pas par consigne.

### 15.1 La garantie, et pourquoi elle tient

Le modèle ne renvoie que **des codes de prestation et des quantités**. Le schéma
de sortie ne contient aucun champ de prix, aucun total, aucun élément de mise en
page. Ce qu'il ne peut pas exprimer, il ne peut pas le fausser.

Ensuite, dans notre code :

- le prix est relu **dans le catalogue en base**, jamais dans la réponse ;
- un code inventé est **refusé**, sans repêchage par ressemblance — c'est ainsi
  qu'on éviterait le pire, une prestation approchante facturée pour une autre ;
- une quantité aberrante est refusée ;
- une prestation absente du catalogue part **sans prix** dans une liste « à
  valider », et le document n'est pas envoyable tant qu'il en reste une ;
- la mise en page vient de `facture.mjs`, qui n'expose aucun paramètre que le
  modèle puisse atteindre.

Neuf tests dans `facturation/test-ia.mjs` vérifient tout ça sans réseau, en
injectant des réponses de modèle volontairement mauvaises. Le dernier compare
deux PDF — l'un composé à la main, l'autre depuis des lignes proposées par
l'IA — et vérifie qu'ils sont identiques à l'octet près.

### 15.2 Les relances aussi sont bridées

Le texte de la **mise en demeure est figé, mot pour mot** : il constitue le
débiteur en demeure au sens de l'art. 102 CO et fait courir l'intérêt moratoire.
L'IA n'est même pas appelée à ce niveau.

Aux niveaux 1 et 2 elle rédige deux phrases, mais **sans aucun chiffre, date ni
numéro** — ceux-là sont réinjectés par nous dans le PDF. Et si la réponse
contient malgré tout un chiffre, elle est écartée au profit d'un gabarit fixe.
Un montant halluciné ne peut pas partir chez un client.

### 15.3 Le catalogue est la pièce à remplir

`supabase/migrations/20260826170000_…` crée la table `prestations` avec sept
lignes de départ — main-d'œuvre ordinaire, samedi, nuit, déplacement, urgence,
diagnostic. **Les prix sont des ordres de grandeur, pas les vôtres.** C'est la
première chose à corriger : tant que le catalogue est faux, l'IA proposera des
devis faux avec une parfaite assurance.

---

## 16. Relances des devis

Un devis sans réponse n'est pas un refus, c'est un oubli — et c'est le poste où
une relance rapporte le plus, parce qu'elle ramène du chiffre d'affaires au lieu
d'aller le chercher.

- **J+5** puis **J+15** après l'envoi. Deux paliers, pas trois : au-delà,
  insister abîme la relation sans rien changer.
- Un devis dont la validité est passée **se classe en « expiré »** au lieu d'être
  relancé.
- Accepter ou refuser un devis **éteint la relance en attente dans la même
  transaction**, comme un paiement éteint le rappel d'une facture.
- `relances_a_envoyer()` rend désormais **une seule file** au back office, où
  chaque ligne dit si elle vise une facture ou un devis.

Scénario vérifié dans `supabase/tests/relances_devis.sql`.

### 16.1 Un défaut trouvé en exécutant, pas en relisant

La migration des devis remplaçait la contrainte d'unicité des relances par des
index partiels — et le `on conflict (facture_id, niveau)` de la migration
précédente ne savait plus les viser. Les relances de **factures** échouaient
alors à l'exécution, pas au déploiement : la migration passait, et le premier
cron du matin plantait.

Corrigé en répétant la condition de l'index dans l'inférence. Le genre de panne
qu'aucune relecture ne trouve et qu'un scénario rejoué trouve en trente secondes
— raison pour laquelle les deux scénarios sont versés au dépôt.

---

## 17. Pointage : rappel du lendemain 9h00, et cas Alen

Migration `20260826180000_notification_lendemain_9h.sql`. Première fois que je
touche au pointage — sur demande explicite.

### 17.1 Ce qui change

| | Avant | Après |
|---|---|---|
| Heure d'envoi | 18h00 UTC (20h00 à Genève l'été, 19h00 l'hiver) | **9h00 à Genève, toute l'année** |
| Période visée | la journée en cours | **les journées terminées, jusqu'à la veille** |
| Destinataires | tous les techniciens actifs | tous, sauf ceux dont `notifications` est coupé |

### 17.2 Trois détails qui n'étaient pas évidents

**Le texte devait changer avec l'horaire.** L'ancien message disait « un appui
sur *Enregistrer ma journée d'aujourd'hui* suffit ». Reçu le lendemain matin, ce
conseil ferait enregistrer le mauvais jour — le technicien croirait avoir
rattrapé son retard en créant une saisie fausse pour la journée qui commence. Le
message **nomme désormais les jours concernés** et renvoie vers eux.

**9h00 à Genève, pas 9h00 UTC.** pg_cron raisonne en UTC et Genève change
d'heure deux fois par an. Deux réveils sont posés, à 7h00 et 8h00 UTC, et la
fonction ne fait rien si l'heure locale n'est pas 9. Exactement un envoi par
jour ouvré, à la même heure en janvier comme en juillet.

**Le vendredi est rattrapé le lundi, pas le samedi.** Le lendemain d'un vendredi
est un samedi ; relancer quelqu'un sur sa feuille d'heures un samedi matin est
intrusif et ne fait rien gagner. La tâche reste du lundi au vendredi, et comme
la fenêtre couvre tous les jours ouvrés du mois jusqu'à la veille, un vendredi
manquant ressort le lundi.

### 17.3 Le cas Alen

`employes.notifications` passe à faux pour lui, et ses rappels automatiques sont
effacés de son fil. Deux précautions :

- **seuls les messages `automatique` sont supprimés.** Un mot écrit à la main
  par la direction reste, quoi qu'il arrive ;
- **si le prénom ne désigne pas exactement une personne, la migration s'arrête**
  au lieu de deviner. Mieux vaut la rejouer avec le bon prénom que de vider le
  fil de quelqu'un d'autre.

Alen **reste visible dans le contrôle de la direction** : on coupe la
notification, pas la surveillance. Remettre `notifications` à vrai le réintègre
immédiatement, sans autre manipulation.

### 17.4 Vérifié sur une base réelle, pas relu

Base jetable, dix-neuf migrations rejouées, données d'exemple : trois
techniciens, deux rappels automatiques et un message humain dans le fil d'Alen.

- fenêtre de relance jusqu'au 26.08, fenêtre de rapport jusqu'au 27.08 — la
  distinction voulue ;
- Alen : 0 rappel automatique restant, son message humain intact ;
- le rappel de Marc, lui, n'a pas bougé ;
- hors 9h locale, l'ordonnanceur renvoie −1 et n'écrit rien ;
- deuxième passage le même jour : aucun rappel reposé ;
- plus aucune occurrence du mot « aujourd'hui » dans les messages automatiques.

### 17.5 Deuxième dérive entre la base et le dépôt

Le rappel reçu par Steve le 27.08 à 20h00 disait : « touche le bouton vert en
haut : si l'horaire affiché est le bon, un appui suffit. Sinon, touche le jour
dans la liste pour le corriger. »

**Ce texte n'existe nulle part dans le dépôt.** Seul un commentaire de la
migration du 25.08 y fait allusion — « le texte du rappel reste donc neutre et
renvoie simplement au bouton vert ». La formulation elle-même a été posée
directement en production.

C'est la deuxième dérive après `employes.cle_acces`, et cette fois elle avait un
coût : ma migration remplace `controle_saisies`, donc elle aurait effacé cette
formulation-là sans que personne ne s'en aperçoive.

**Avant d'appliquer, capturez ce qui tourne :**

```sql
select prosrc from pg_proc
 where proname in ('controle_saisies', 'relancer_saisies', 'controle_rapport');
select jobname, schedule, command from cron.job order by jobname;
```

### 17.6 Pourquoi le bouton vert disparaît du message

Le bouton vert en haut de l'écran agit **toujours sur la journée du jour** —
« Enregistrer ma journée d'aujourd'hui », ou « Confirmer ma journée » quand elle
est déjà pré-remplie. Le rappel ne portant plus que sur des jours passés, ce
bouton n'est jamais la bonne action : un technicien qui le presse à 9h00 pour
rattraper la veille crée une saisie fausse pour la journée qui commence.

Le message reprend donc le geste que l'application propose déjà elle-même pour
un jour antérieur — « touche ce jour dans la liste » — et nomme les dates :

> Bonjour Steve, il reste 1 jour à confirmer dans ta feuille d'heures : 27.08.
> Ouvre l'application et touche ce jour dans la liste pour le confirmer. Merci !

### 17.7 À contrôler après application

La reprogrammation retire **toute** tâche appelant `relancer_saisies`, sans se
fier à son nom — un nom deviné et faux aurait laissé l'envoi du soir en place, et
les techniciens auraient reçu deux rappels par jour. Vérifiez quand même une
fois :

```sql
select jobname, schedule, command from cron.job order by jobname;
```

Vous devez voir exactement `relance-saisies-matin-a` (0 7 * * 1-5) et
`relance-saisies-matin-b` (0 8 * * 1-5), et plus rien du soir.

---

## 18. Pré-remplissage de la veille

Migration `20260828090000_preremplissage_veille.sql`, plus cinq retouches dans
`app/index.html`. Écrit après un audit du dépôt sur cinq dimensions de risque,
chaque constat soumis à un réfuteur : 23 constats tenaient, 15 ont été écartés.

### 18.1 Ce que l'audit a établi d'abord

**Votre application fait déjà ça, en un geste.** Le bouton « ✓ Compléter les N
jours manquants avec l'horaire normal » (`app/index.html`, `remplirManquants()`)
remplit tout le mois d'un coup — et il écrit `saisi_par = employe_id`, donc des
journées **confirmées**. C'est l'appui du technicien qui vaut attestation.

Automatiser ce geste ne lui épargne donc pas une saisie : il n'y en avait déjà
qu'une. Cela retire sa signature du dossier. D'où le choix retenu : la ligne est
posée, mais elle porte un marqueur `prerempli` et reste non confirmée. Le
technicien voit ses heures déjà écrites et correctes ; il lui reste le même
appui unique, qui atteste.

### 18.2 Les trois pannes qu'il a fallu fermer

**Le contrôle serait devenu aveugle.** `controle_saisies` distingue « vide »
(`p.id is null`, sans borne de date) et « non confirmé » (borné par
`tracabilite_depuis`). Créer la ligne fait sortir le jour de la première
catégorie sans le faire entrer dans la seconde dès qu'il est antérieur à cette
borne : le jour disparaissait du rappel, du rapport à la direction **et** de la
grille, sans qu'aucun canal ne le signale. Le marqueur rend le signal
indépendant de la date.

**L'application aurait menti.** `joursManquants()` mesurait le retard à
l'absence de ligne. Une fois la veille pré-remplie, le compteur tombait à zéro,
le bandeau basculait sur « ✓ Vos heures sont à jour » et le bouton de rattrapage
disparaissait — pendant que le message de 9h00 réclamait N confirmations, sans
que le technicien dispose du moindre moyen de les voir.

**Une absence serait devenue une journée travaillée.** Vacances, maladie,
accident, armée : un jour non saisi aurait été rempli en « travail », et
`feuilleEmploye()` ne lit jamais `confirme` — ces heures partaient à la
fiduciaire, sous une ligne « Signature employé ».

### 18.3 Ce que la génération ne fait jamais

- toucher une ligne existante : `on conflict do nothing`, sans exception ;
- écrire un week-end, un férié genevois, ou le jour en cours ;
- remonter avant `generation_depuis` (posé à la mise en service) ni avant
  `tracabilite_depuis` ;
- marquer la ligne comme confirmée : `saisi_par` reste nul.

Elle vit dans sa propre fonction, jamais accordée à `anon`, appelée par
`relancer_saisies()` **avant** la pose des rappels — pour que le message compte
les jours pré-remplis comme à confirmer, et non comme vides.

### 18.4 Vérifié sur base réelle

37 lignes posées pour 19 jours ouvrés écoulés × 2 techniciens moins la journée
déjà saisie ; 0 sur un week-end, 0 sur le jour en cours, 0 faussement attestée ;
la saisie humaine de Sofia intacte, heures et remarque comprises ; deuxième
passage : 0 ligne reposée ; le contrôle voit toujours 19 et 18 jours à
confirmer ; confirmer un jour fait tomber le marqueur ; un jour antérieur à la
borne reste vide. Scénario dans `supabase/tests/preremplissage.sql`.

### 18.5 Ce que je n'ai pas fait

**Les heures pré-remplies comptent toujours dans les totaux de l'export.** J'ai
ajouté un avertissement en rouge au-dessus du bloc de signature, qui nomme le
nombre de journées non attestées. Les sortir des totaux ou d'une colonne séparée
est une décision de fond sur votre relevé — elle vous revient.

**Le dernier jour ouvré de chaque mois n'entre dans aucune fenêtre de relance.**
La fenêtre part du 1er du mois courant : le 1er, elle est vide, et le dernier
jour ouvré du mois précédent n'est jamais réclamé. Défaut antérieur à ce
changement, non corrigé ici.

---

## 19. Arrêt des rappels automatiques

Migration `20260828100000_arret_rappels_automatiques.sql`.

### 19.1 L'arrêt immédiat, sans rien appliquer

Les messages partent encore chaque soir parce qu'aucune migration n'a été
appliquée. Pour que ça cesse tout de suite, une ligne dans l'éditeur SQL
Supabase :

```sql
select cron.unschedule(jobid) from cron.job where command ilike '%relancer_saisies%';
```

Rien d'autre ne s'arrête : le contrôle, la grille et l'application continuent.

### 19.2 L'interrupteur

Un paramètre, `rappels_automatiques`, posé à `non`. La coupure est dans
`relancer_saisies`, qui demande désormais un contrôle en lecture seule.

**`controle_saisies` n'est pas redéfinie** — c'est délibéré. Elle a divergé du
dépôt en production, et la remplacer effacerait la formulation que quelqu'un y a
écrite à la main. La coupure passe donc par l'appelant.

Ce qui continue de tourner : le pré-remplissage de la veille, s'il est installé.
Il ne parle à personne.

Ce qui reste possible : un appel direct à `controle_saisies(secret, true)` poste
encore. Seul le porteur du secret de contrôle peut le faire ; l'ordonnanceur ne
le demande plus.

### 19.3 Vérifié dans les deux sens

Migration appliquée **seule**, sur une base à l'état de la production
d'aujourd'hui : aucune erreur, aucun rappel posé. Sur la **pile complète** :
0 rappel, mais 6 journées pré-remplies posées au même réveil — les deux
mécanismes sont bien indépendants. Interrupteur remis à `oui` : 2 rappels
reparaissent, ce qui prouve que la coupure en était la cause, et non un effet de
bord. Recoupé : 0 à nouveau. Le contrôle de la direction remonte toujours les
deux techniciens et leurs jours en retard.

L'interrupteur par personne (`employes.notifications`) est laissé tel quel —
Alen reste à faux. Ils reprendront leur effet le jour où le paramètre global
repassera à `oui` :

```sql
update public.parametres set valeur = 'oui' where cle = 'rappels_automatiques';
```

---

## 20. Appliqué en production le 31.08.2026

Première fois que j'écris sur votre base. Les trois tours précédents produisaient
des fichiers que personne ne jouait, et les messages continuaient de partir tous
les soirs — c'est ce qui a motivé le geste.

### 20.1 Ce que j'ai fait, dans l'ordre

| Étape | Résultat |
|---|---|
| Lecture de `cron.job` | Une seule tâche : `relance-saisies-soir`, `0 18 * * 1-5`, active |
| Lecture de `public.messages` | 11 rappels automatiques, 2 messages humains |
| Empreinte des fonctions | `controle_saisies` contient bien le texte dérivé, absent du dépôt |
| Migration `arret_rappels_automatiques` | Appliquée |
| Suppression des rappels | 11 effacés, les 2 messages humains intacts |

Vérifié après coup : **0 tâche active**, interrupteur à `non`, **0 rappel
automatique**, 2 messages humains, et le texte de production de
`controle_saisies` toujours en place.

### 20.2 Ce que je n'ai PAS appliqué

Les migrations `20260826180000` (rappel du lendemain 9h00), `20260828090000`
(pré-remplissage) et celles de facturation restent sur la branche, non jouées.
La première remplacerait `controle_saisies` — donc le texte dérivé — et cela ne
se fait pas tant que la capture n'a pas servi de base.

### 20.3 La dérive, enfin conservée

`supabase/production/controle_saisies.sql` contient la définition réellement en
service, relevée par `pg_get_functiondef`. **Ce n'est pas une migration** et le
fichier vit hors de `supabase/migrations` : aucun rejeu ne peut le réappliquer
dans le mauvais ordre. Il est là pour qu'on ne perde plus ce texte, et pour
servir de référence à toute migration qui touchera cette fonction.

### 20.4 Correction : votre base est déjà en Suisse

Au §3 j'écrivais que Supabase n'avait pas de région suisse et qu'il faudrait
donc une machine chez Infomaniak ou Exoscale pour tenir l'argument « données en
Suisse ». C'est faux : votre projet tourne en **`eu-central-2`, c'est-à-dire
Zurich**. Les données applicatives sont déjà sur le territoire.

Ce que ça change : le poste « serveur » du budget (CHF 15/mois) n'a plus de
justification de conformité — seulement d'autonomie, si vous voulez sortir de
Supabase. L'argument commercial « données en Suisse », lui, est déjà acquis.

---

## 21. Journal des actions, et deux retouches d'interface

Migration `20260903080000_journal_actions.sql`, **appliquée en production le
03.09.2026**, plus trois changements dans `app/index.html`.

### 21.1 Il n'existait aucun journal

Vérifié sur la base : les tables étaient `bulletins`, `employes`, `marque`,
`messages`, `parametres`, `pointages`, `sessions`, `tentatives`. Rien d'autre.
La seule trace était `employes.derniere_connexion`, `pointages.saisi_par` et
`modifie_le` — de quoi savoir *qui a écrit quoi*, jamais *qui est passé quand*.
Et la fiduciaire, elle, n'était tracée nulle part.

### 21.2 Des déclencheurs, pas des appels dans chaque fonction

Instrumenter les fonctions existantes voudrait dire les réécrire une à une — or
plusieurs ont dérivé du dépôt et la version qui tourne n'est pas celle qu'on
lit ici. Un déclencheur s'attache à la table sans toucher au code qui l'écrit.

Et la table sait déjà qui a agi : `saisi_par`, `approuve_par`, `auteur_id`.

| Ce qui est inscrit | D'où |
|---|---|
| Connexion | déclencheur sur `sessions` |
| Ouverture de l'application | déclencheur sur `employes.derniere_connexion`, au plus une par demi-heure |
| Saisie, modification, suppression d'une journée | déclencheur sur `pointages` |
| Validation, déverrouillage | idem |
| Message écrit, rappel automatique | déclencheur sur `messages` |
| **Consultation de la fiduciaire** | seule fonction réécrite : `compta_donnees` |

`compta_donnees` a été relevée sur la base avant d'être reprise à la ligne près,
augmentée d'un seul appel. Une consultation est une lecture : aucun déclencheur
ne pouvait la voir.

### 21.3 Réservé à la direction

`journal_lire` exige `role = 'admin'`. Vérifié : direction `ok: true`,
technicien `ok: false`, fiduciaire `ok: false` — y compris sur leurs propres
lignes. L'onglet est masqué pour la fiduciaire, et bascule sur « Feuilles de
temps » si elle tente d'y rester.

### 21.4 Deux défauts trouvés à l'exécution

**Le déclencheur exigeait `pointages.prerempli`**, colonne créée par une
migration non appliquée. Il aurait fait échouer *toute* saisie en production. Il
lit désormais la clé par le JSON de la ligne : absente, l'action reste
« saisie ».

**Le déverrouillage s'inscrivait « inconnu »** : la fonction remet
`approuve_par` à nul en déverrouillant, la ligne ne dit plus qui agit. Seule la
direction peut déverrouiller — c'est donc « Direction » qui est inscrit, et
celui qui avait validé reste dans le détail, où il est une information et non
une accusation.

### 21.5 Les deux retouches d'interface

**Le bandeau du panneau** ne répète plus le métier, le mois ni la CCT : le back
office vient de les choisir lui-même. Ne reste que ce qu'il ignore — « vu
aujourd'hui à 14:33 ». L'aide passe de deux lignes à une, avec la coche dessinée
comme celle de l'écran : **✓** valide un jour · un second appui le déverrouille.

**Les heures en plus sans un mot** portent désormais une mention discrète dans
la liste de la direction. C'est exactement ce qu'on cherche à comprendre trois
semaines plus tard, et qu'on ne retrouve plus.

---

## 22. Publication : la branche par défaut n'est pas celle-ci

Point qui a coûté un aller-retour : GitHub Pages sert
**`claude/employee-schedule-system-jekf2k`**, qui est la branche par défaut du
dépôt. Tout ce qui est écrit ici, sur
`claude/tech-stack-ai-automation-xumqe5`, n'est **pas publié**. C'est pour ça
que l'onglet Journal restait invisible alors que la base le servait déjà.

Diagnostic : la page en ligne pesait 163 762 octets, exactement le
`docs/index.html` de la branche par défaut, quand celui d'ici en pesait 169 854.

### 22.1 Ce qui a été poussé sur la branche publiée

Sur demande, **l'onglet Journal seul** — commit `405cf9d`. Deux fichiers,
158 lignes ajoutées, une supprimée (le garde-fou fiduciaire, remplacé par sa
version étendue). Vérifié qu'aucune autre retouche n'a fui : ni le bandeau
simplifié, ni la mention « heures en plus sans explication », ni rien de ce qui
dépend du pré-remplissage.

Publié et vérifié en ligne vingt secondes après le push.

### 22.2 Ce qui reste ici, non publié

Le bandeau simplifié du panneau, la mention des heures en plus sans explication,
le rattrapage des jours pré-remplis, et tout le module de facturation.

### 22.3 À retenir pour la suite

Une modification d'interface n'existe pour les utilisateurs qu'une fois sur
`claude/employee-schedule-system-jekf2k`. Les migrations, elles, ne dépendent
d'aucune branche : elles s'appliquent directement sur la base.

---

## 23. Journal : par personne, et la fiduciaire par sa fonction

Appliqué en production le 03.09.2026, et publié sur la branche par défaut.

### 23.1 Lire le journal d'une seule personne

Mélangé, le journal ne raconte qu'une suite d'événements ; c'est en le lisant
personne par personne qu'une habitude apparaît. `journal_lire` renvoie donc,
en plus des lignes, la liste des acteurs de la période avec leur nombre
d'actions, et accepte `p_acteur` pour n'en garder qu'un.

**La liste des acteurs ignore volontairement `p_acteur`.** Sans ça, choisir
quelqu'un ferait disparaître tous les autres boutons, et on ne pourrait plus
revenir en arrière qu'en rechargeant la page.

Elle ne contient que des gens qui ont *effectivement* agi sur la période :
proposer un filtre qui ne rendra rien est pire que ne pas le proposer.

### 23.2 « La fiduciaire », pas son prénom

Le journal affiche `La fiduciaire` pour tout acteur de rôle `compta`. Deux
raisons : c'est sa fonction qui intéresse la direction, pas son identité ; et
le compte peut changer de titulaire sans que l'historique devienne faux.

La substitution se fait **à la lecture**, dans `journal_lire`. La table, elle,
continue d'enregistrer le nom réel — une trace qui ment n'est plus une trace.

### 23.3 Une erreur de ma part, à noter

Dans un message précédent, j'ai illustré le rendu du journal avec un exemple
inventé mentionnant une « Nadia » à l'espace fiduciaire, tirée de mes données de
test. Présenté sous « ce que vous y verrez », cela laissait croire à un
enregistrement réel. Aucune Nadia n'existe dans ce système.

---

## 24. Soumis par qui, et quel horaire

Appliqué en production et publié le 03.09.2026.

### 24.1 La question à laquelle le journal ne répondait pas

Voir le passage d'un technicien ne dit pas s'il a soumis quelque chose. Et une
journée de 07:30–12:00 · 13:00–17:00 ne dit pas si elle a été *tapée* ou
simplement *acquittée* d'un appui sur le bouton.

Chaque écriture porte désormais deux mentions, calculées au moment où la ligne
est écrite :

| `detail.par` | quand |
|---|---|
| `technicien` | `saisi_par = employe_id` — l'intéressé lui-même |
| `back office` | un autre compte a posé la journée à sa place |
| `systeme` | aucun auteur : la génération automatique |

| `detail.horaire` | quand |
|---|---|
| `type` | les quatre heures égalent les valeurs par défaut de sa fiche |
| `modifie` | au moins une heure s'en écarte |
| *(absent)* | la journée n'est pas du travail — vacances, maladie, etc. |

**Le calcul se fait à l'écriture, jamais après.** L'horaire type d'un employé
peut changer ; relire la journée d'hier à l'aune du contrat d'aujourd'hui
produirait une réponse fausse et invérifiable.

### 24.2 Ce que ça donne à l'écran

- ✅ **Steve Carvalho a saisi le 02.09** · `horaire type`
- ✏️ **Steve Carvalho a saisi le 02.09** — 07:30-12:00 · 13:00-19:30 · `horaire modifié`
- ✏️ **Back Office a saisi le 02.09 de Steve** · `horaire type` `posée par le back office`
- 🤖 **Le système** journée du 02.09 posée automatiquement · `sans intervention du technicien`

Les heures ne sont plus répétées quand il s'agit de l'horaire type : la pastille
le dit, et la ligne reste lisible. Une journée sans auteur s'affiche « Le
système » et non « inconnu » — elle n'est pas inconnue, elle n'a simplement pas
d'auteur humain.

### 24.3 Deux limites à connaître

**Les lignes antérieures au 03.09 n'ont pas ces mentions.** Elles ont été
écrites avant que le déclencheur ne les calcule. Impossible de les reconstituer
sans risquer de mentir.

**Aucune ligne `systeme` n'existera tant que le pré-remplissage n'est pas
appliqué.** La migration `20260828090000` reste sur la branche : aujourd'hui,
toute journée de votre base a été posée par un humain.

---

## 25. Le total mensuel était faux de dix heures

Votre intuition était juste, et l'écart est important.

### 25.1 Deux règles pour une même question

L'application calculait les heures dues de **deux façons différentes** :

| | Règle appliquée | Août 2026 |
|---|---|---|
| Grille d'équipe et panneau détail | 8h00 par jour ouvré — **40 h/semaine** | 168h00 dues |
| Relevé Excel envoyé à la fiduciaire | 8h00 + 2h00 le premier jour ouvré de la semaine — **42 h/semaine** | 178h00 dues |

Le contrat est de 42 heures : **c'est l'écran qui avait tort**, et il affichait
dix heures de trop au crédit de chacun.

Mesuré sur vos données réelles d'août 2026 :

| | Total travaillé | Solde affiché | Solde réel | Écart |
|---|---|---|---|---|
| Alen | 165h00 | −3h00 | **−13h00** | 10h00 |
| Sami | 219h53 | +51h53 | **+41h53** | 10h00 |
| Steve | 222h15 | +54h15 | **+44h15** | 10h00 |

Dix heures par personne et par mois — sur trois techniciens, trente heures qui
n'existaient pas.

### 25.2 La correction

`heuresDues` partage désormais `dueDuJour` et `ABS_PAYEE` avec l'export : une
seule règle, un seul endroit où la corriger. Elle rend le **net** — ce qui est
dû moins ce qui est crédité — de sorte qu'une absence payée s'annule et qu'un
congé non payé reste dû, exactement comme dans le relevé.

Vérifié en exécutant le vrai code de l'application sur les données réelles :
les trois soldes tombent à la minute sur ceux du relevé.

### 25.3 Ce qui n'est pas corrigé

`heuresSupJour`, qui alimente la pastille « Heures sup » et le `+X:XX` de
chaque ligne, compte toujours 8h00 par jour sans le complément hebdomadaire.
C'est une autre notion — les heures au-delà d'une journée normale, utilisée
pour les majorations CCT — et non le solde du mois. Elle ne fausse pas le
total, mais les deux chiffres ne se déduisent pas l'un de l'autre. À trancher
si vous voulez qu'ils s'accordent.

---

## 26. Une question porte sur un jour

Migration `messages_jour_reference`, appliquée en production.

Votre dernière question à Sami disait « Lundi 31 août 2026 pourrais-tu me
donner plus de détails sur tes heures supplémentaires ». Écrite dans le texte,
la date oblige le technicien à la retrouver — Steve avait déjà répondu
« Le quel jour tu parle ? » à un rappel automatique.

La date devient une donnée : `messages.jour`. Le back office la choisit dans un
sélecteur borné au mois affiché, et la bulle affiche un bouton
**📅 lundi 31 août 2026** qui ouvre directement la journée concernée, des deux
côtés.

**Le paramètre a été ajouté sans interruption de service** : la fonction est
recréée avec `p_jour date default null` dans la même transaction que sa
suppression, si bien que l'application déjà publiée — qui n'envoie que cinq
arguments — continue de fonctionner pendant la mise à jour de l'écran.

Une date hors du mois du fil est refusée : le lien renverrait vers un écran que
le destinataire n'a pas sous les yeux.

### 26.1 Publié le 03.09.2026

Les deux changements sont en ligne sur la branche par défaut, commit `9625ad9`.
Contrôlé sur la page servie : plus aucune trace de l'ancien calcul (`baseMin`),
`dueDuJour` en place, le sélecteur de date et le bouton présents.

Le code réellement publié a été exécuté sur les données d'août 2026 : les trois
soldes tombent à la minute sur ceux du relevé — Alen −13h00, Sami +41h53,
Steve +44h15.

---

## 27. Le champ de saisie qui se dérobait

### 27.1 Ce qui se passait

Toutes les soixante secondes, la page se rafraîchit pour refléter ce que les
techniciens ont saisi entre-temps (`setInterval`, fin de fichier). Ce
rafraîchissement appelle `charger()` → `renderAdmin()` → `renderMessages()`,
qui reconstruit `ong-messages.innerHTML` **en entier, champ de saisie compris**.

Le brouillon survivait — il était relu et réinjecté — mais l'élément était
détruit et recréé : le curseur disparaissait au milieu d'une phrase, et il
fallait recliquer. Une fois par minute, exactement.

### 27.2 Deux corrections, l'une dans l'autre

**La cause** : tant que quelqu'un a le curseur dans un champ, le
rafraîchissement passe son tour. `enTrainDEcrire()` regarde simplement
`document.activeElement`.

**Le filet** : si un autre chemin reconstruit malgré tout l'onglet, la position
du curseur — début et fin de sélection — est notée avant et rétablie après.
Corriger la seule cause connue aurait laissé le défaut réapparaître au premier
appel qu'on ajouterait ailleurs.

---

## 28. Corriger un message

Migration `20260903120000_messages_modifiables.sql`, appliquée en production.

Un message se corrige depuis sa bulle : il revient dans le champ de saisie, au
même endroit qu'on l'a écrit la première fois, avec sa date liée. Le bouton
devient « Enregistrer la correction », et « Annuler » à côté.

### 28.1 Une trace plutôt qu'une interdiction

Un message déjà lu qu'on récrit en silence réécrit l'histoire : le destinataire
a répondu à une question qui n'existe plus. Interdire la correction n'aide pas
non plus — elle pousse à envoyer un second message qui contredit le premier.

La correction est donc permise, mais elle laisse une marque **« modifié »**
visible des deux côtés, et une ligne au journal portant l'avant et l'après.

### 28.2 Ce qui est refusé

- modifier le message d'un autre — seul l'auteur le peut ;
- modifier un rappel automatique — il n'a pas d'auteur au sens où on l'entend ;
- attacher une date hors du mois du fil.

Vérifié sur base jetable : les trois refus tombent, la marque se pose, et le
journal enregistre la correction avec les deux versions.

### 28.3 Côté technicien

Il voit la marque « modifié », mais ne peut pas encore corriger ses propres
messages depuis son écran — son champ de saisie est un élément fixe de la page,
pas reconstruit comme celui du back office. La fonction en base l'accepterait
déjà : c'est un raccordement d'écran, à faire si vous le voulez.

---

## 29. Le non-lu qu'on ne trouvait pas

Migration `20260907090000_non_lus_visibles.sql`, appliquée en production.

Un « 2 » en rouge dans Questions, et aucun message à l'écran. Deux causes
distinctes se cachaient derrière le même symptôme.

### 29.1 Ouvrir l'application n'est pas lire

`messages_lire` marquait lu avant de compter. Or le chargement des données
appelle cette lecture : côté technicien à chaque ouverture, côté back office
toutes les minutes depuis n'importe quel onglet. Un message arrivé le matin
était donc « lu » sans que personne ne l'ait eu sous les yeux, et la pastille
du mois affiché ne s'allumait jamais.

La lecture ne marque plus rien (`p_marquer` faux) ; le marquage devient un
geste à part, `messages_marquer_lus` :

- **côté technicien** — déclenché quand la carte des questions est réellement
  à l'écran (`IntersectionObserver`, seuil 0,4). Pas quand elle existe plus bas
  dans la page : quand on la regarde ;
- **côté back office et fiduciaire** — déclenché quand l'onglet Questions est
  affiché *et* que le fil concerné est celui qu'on lit. Choisir l'onglet est
  déjà un geste ; le rafraîchissement d'arrière-plan n'en est pas un.

### 29.2 Le compteur ignore le mois, la vue est filtrée dessus

C'est l'autre moitié du « 2 » en rouge : Sami avait répondu le 4 septembre
**dans le fil d'août**, et le back office regardait septembre. Le compteur
additionne tous les mois, l'écran n'en montre qu'un — d'où un chiffre sans
message.

`messages_lire` renvoie donc `autres_mois` : où sont les non-lus qu'on ne peut
pas atteindre depuis l'écran courant, les plus récents d'abord. Un bandeau les
nomme et y emmène d'un appui, des deux côtés.

Côté back office il faut un pas de plus : le bon mois ne suffit pas, il faut
aussi le bon fil. Après le saut, l'écran se pose sur le fil qui porte les
non-lus — sinon le bandeau mènerait exactement à l'écran vide qu'il répare.

Vérifié sur la base de production, en transaction annulée : deux messages
d'août rendus non lus, interrogés depuis septembre, renvoient bien
`non_lus: 2` et `autres_mois: [août 2026, 2]`, avec un fil de septembre vide.

---

## 30. Le journal, complet et réservé

Migration `20260907110000_journal_complet.sql`, appliquée en production.

Le journal voyait les écritures sur les pointages et les messages, les
connexions et les ouvertures. Il ignorait le reste.

### 30.1 Ce qu'il voit désormais

Déconnexions, bulletins déposés ou retirés, fiches modifiées, réglages
modifiés, et messages lus — avec qui les a lus. Tout passe par des
déclencheurs sur les tables : ils voient la ligne, donc l'action, et la table
porte souvent l'auteur (`saisi_par`, `auteur_id`, `depose_par`). Pour les
gestes que seule la direction peut accomplir, on inscrit « Direction » plutôt
que de deviner lequel des administrateurs.

**Aucun secret n'est recopié.** Le journal dit qu'un code PIN ou une clé
d'accès a changé, jamais sa valeur : la base écrit `« — modifié — »` à la
place. Une trace qui recopie les secrets devient la faille qu'elle surveille.

### 30.2 Le jour même veut dire depuis minuit

La fenêtre de lecture se comptait en tranches de vingt-quatre heures : à 16h,
« 1 jour » remontait à hier 16h. Elle se compte maintenant en jours civils
genevois, et un filtre **Aujourd'hui** s'ajoute à 7 jours, 30 jours et 3 mois.

### 30.3 Trois verrous, pas un

L'onglet ne doit s'ouvrir que depuis le back office — ni la fiduciaire, ni un
technicien, par aucun lien. Vérifié en production, rôle par rôle :

| Qui | `journal_accessible` |
|---|---|
| Back office (`admin`) | `true` |
| Fiduciaire (`compta`) | `false` — accès refusé |
| Technicien (`employe`) | `false` — accès refusé |

Les trois verrous sont indépendants : RLS sur `public.journal` **sans aucune
politique** (personne ne lit la table en direct), `journal_lire` qui exige
`role = 'admin'`, et l'onglet masqué côté écran. Cacher le bouton seul
n'aurait rien fermé.

---

## 31. Ce que l'audit du compteur a retenu

Le « 2 » en rouge sans message à l'écran ne venait pas d'un défaut mais de
quatre, empilés. Un audit adverse — plusieurs lecteurs indépendants, puis des
contradicteurs chargés de démolir chaque constat — en a écarté la moitié et
confirmé le reste.

### 31.1 Retenus et corrigés

| Constat | Gravité | État |
|---|---|---|
| Le rafraîchissement de 60 s marquait lu un fil que personne n'avait à l'écran | bloquant | corrigé (§ 29.1) |
| Le bandeau « autres mois » n'existait que côté technicien | bloquant | corrigé (§ 29.2) |
| Un collaborateur désactivé perdait son onglet, pas ses non-lus | bloquant | corrigé ci-dessous |
| Les pastilles par personne survivaient au changement de mois | mineur | corrigé ci-dessous |

**Le collaborateur parti.** `ongletsFils()` ne listait que les comptes actifs.
Le jour où quelqu'un s'en va avec un message non lu, ce message reste compté
dans la pastille et plus aucun bouton ne l'ouvre : le compteur ne peut plus
revenir à zéro, définitivement. Son fil se rouvre donc tant qu'il porte quelque
chose dans le mois affiché — `messages_lire` en donne déjà le nom, il n'y a
rien à deviner. Un seul compte est désactivé aujourd'hui (`ZTest`, sans
message) : le piège était armé pour le premier vrai départ.

**Les pastilles fantômes.** `moisNav` vidait les messages mais pas `S.fils` :
le temps du chargement, les compteurs par personne du mois précédent
s'affichaient sous le titre du nouveau.

### 31.2 Écartés, et pourquoi

- **« Les rappels automatiques gonflent la pastille »** — le mécanisme existe
  (ils s'insèrent `lu_direction = false`), mais ils sont coupés depuis
  `20260828100000` et la base n'en porte aucun non lu. Rien à corriger.
- **« La fiduciaire hérite d'un non-lu sur les fils privés des techniciens »** —
  elle a bel et bien accès à ces fils ; ce n'est pas une fuite, c'est le
  fonctionnement voulu.
- **« Deux comptes fiduciaire partagent un seul drapeau `lu_compta` »** — vrai
  en théorie, sans objet ici : il n'y a qu'un compte `compta`.

### 31.3 Laissé ouvert, à votre appréciation

Corriger un message ne réarme aucun drapeau de lecture : le destinataire a lu
l'ancienne version, voit la marque « modifié » s'il rouvre le fil, mais rien ne
le rappelle. On pourrait faire repasser le message en non lu quand le texte
change réellement. C'est un choix, pas un défaut : à dire si vous le voulez.

Second point, théorique aujourd'hui : les drapeaux de lecture sont posés par
camp (`lu_direction`, `lu_compta`, `lu_employe`), pas par personne. Le jour où
un second accès fiduciaire est créé, l'un soldera les non-lus de l'autre. Il
n'y a qu'un compte `compta` : rien à faire tant que cela reste vrai.

Chiffres de l'audit : 29 lecteurs et contradicteurs, 25 constats produits,
8 retenus après réfutation — les six premiers corrigés ici, les deux derniers
ci-dessus.

---

## 32. État réel de la base, au 7 septembre 2026

Relevé après l'audit, pour qu'aucun écart entre ce dépôt et la production ne
reste implicite.

| Élément | En base | Remarque |
|---|---|---|
| Tâches planifiées (`cron.job`) | **aucune** | dernier passage le 31 août |
| `rappels_automatiques` | `non` | conforme à la demande |
| `relancer_saisies()` | installée | plus appelée par personne |
| `generer_pointages_manquants()` | **absente** | le pré-remplissage n'a jamais été posé |
| Messages non lus | 0 | tous fils, tous mois, tous rôles |
| `journal`, `messages`, `parametres` | RLS active, 0 politique, 0 droit `anon` | lecture uniquement par fonction |

### 32.1 Le pré-remplissage est écarté

La question a été posée, la réponse est non :

> « Non, ne pré-remplis pas les journées de 8h. Laisse le bouton où il suffit
> qu'ils cliquent dessus pour pré-remplir 8h. »

Ce que le bouton fait déjà, sur l'écran du technicien : **« ✓ Compléter les N
jours manquants avec l'horaire normal »**, qui pose l'horaire type de la fiche
(08:00–12:00 · 13:00–17:00 par défaut) sur tous les jours ouvrés non saisis du
mois. Même horaire, même effet qu'une tâche de nuit — mais c'est lui qui
appuie, et c'est là toute la différence : personne n'atteste à sa place.

La migration et son test sont déplacés dans `supabase/non_retenu/`, qui n'est
jamais rejoué, avec la note qui explique pourquoi. Les laisser dans
`migrations/` aurait été un piège : `relancer_saisies()` est en base et appelle
`generer_pointages_manquants()` **dès qu'elle la trouve**. Reposer la migration
aurait donc rallumé le pré-remplissage en silence, à la première tâche
planifiée.

Le code d'écran qui l'accompagnait (`aTraiter`, la mention « pré-remplie » dans
l'export, la tolérance dans `nonConfirme`) est retiré avec elle.

### 32.2 Les deux branches avaient divergé

`claude/employee-schedule-system-jekf2k` (publiée) portait le renommage
« Back Office » que la branche de travail n'avait jamais reçu ; la branche de
travail portait le pré-remplissage, jamais publié. Un aller-retour entre les
deux produisait donc des conflits et risquait de republier d'anciens libellés.

L'écran repart de ce qui est en ligne, augmenté des deux seules améliorations
demandées qui restaient en attente : la modale de revue ne répète plus le
métier, le mois et la CCT, et une journée qui dépasse l'horaire normal **sans
une ligne d'explication** le signale.

---

## 33. Supprimer un message envoyé par erreur

Migration `20260907140000_message_supprimable.sql`, appliquée en production.

> « Si je fais une erreur, je dois pouvoir être en mesure de supprimer un
> message », et sans que l'autre partie le voie.

Le bouton **Supprimer** apparaît dans la bulle, à côté de *Modifier*.

### 33.1 Une suppression franche, pas un masquage

Pas de pierre tombale, pas de « message supprimé » dans le fil : la ligne s'en
va pour de bon. Un message seulement masqué resterait une ligne — il
continuerait de compter dans les non-lus et ressortirait au premier oubli de
filtre. La demande était de le faire disparaître ; il disparaît.

### 33.2 Qui peut supprimer quoi

Le back office, et **seulement ses propres messages**. Effacer les mots d'un
technicien ne serait plus corriger une erreur, ce serait récrire ce qu'il a
dit — et sur des heures de travail, c'est précisément ce qu'un registre est
censé empêcher. La fiduciaire et les techniciens sont refusés par la base, pas
seulement par l'écran.

### 33.3 Ce qui reste, et où

Une ligne au journal : le texte supprimé, le mois, l'heure d'écriture, et si le
destinataire l'avait déjà lu. Le journal ne s'ouvre que depuis le back office —
le technicien ne voit rien, ni le message, ni sa disparition.

Sans cette ligne, un accès administrateur pourrait effacer une conversation
sans laisser de trace nulle part, et le journal ne vaudrait plus rien.

### 33.4 Vérifications

Sur base jetable, neuf étapes : refus du technicien, refus de la fiduciaire,
refus sur le message d'autrui, suppression du sien, fil réduit de trois à deux
messages **sans pierre tombale**, ligne au journal complète, journal refusé aux
trois autres rôles, identifiant inconnu sans effet.

Puis sur la base réelle, en transaction annulée : mêmes refus, même
suppression, même ligne au journal — et rien qui subsiste après le retour
arrière.

---

## 34. Le dépôt sait de nouveau reconstruire la base

Le scénario ci-dessus a révélé autre chose : **`supabase/migrations/` ne
reconstruisait plus rien**. Rejouées sur une base vide, les migrations
s'arrêtaient trois fois.

| Ce qui manquait | Depuis | Conséquence au rejeu |
|---|---|---|
| `employes.cle_acces` | créée à la main en production | arrêt à `20260825070000` |
| `messages.jour` | créée à la main en production | arrêt à `20260903120000` |
| garde-fou « Alen » | écrit pour une base peuplée | arrêt à `20260826180000` |

Les deux colonnes sont rattachées, en `add column if not exists`, à la
migration qui les lit la première — sans effet en production, où elles
existent. Le garde-fou ne s'applique plus qu'à une base qui contient déjà des
collaborateurs : sur une base vide il n'y a personne à viser, et refuser
d'avancer n'y protégeait rien.

**Vérifié** : les 25 migrations passent d'affilée sur une base vide, sans une
seule retouche à la main, et les quatre scénarios de test (`journal`,
`relances`, `relances_devis`, `suppression_message`) passent sur la base ainsi
reconstruite.

### 34.1 Ce que le rejeu produit en plus, et pourquoi

Comparaison colonne par colonne avec la production : **rien de ce qu'elle
contient ne manque au rejeu**. L'inverse n'est pas vrai — le rejeu crée en plus
`clients`, `devis`, `factures`, `paiements`, `prestations`, `relances` et
`employes.notifications`, qui viennent de trois migrations écrites mais jamais
appliquées : la facturation (§ 13–16) et la notification de 9h00, abandonnée
avec les rappels.

Ce n'est pas une dérive à corriger : c'est du travail en attente de décision.
Rien de dangereux à les appliquer non plus — les rappels resteraient muets, le
paramètre `rappels_automatiques` valant `non`.

### 34.2 La base n'est pas qu'à nous

Le projet Supabase héberge aussi un schéma `bastion` (13 tables), qui appartient
à une autre application. Rien de ce dépôt n'y touche : tout ce qui précède vit
dans le schéma `public`.

---

## 35. La fiduciaire dans le journal

Migration `20260907160000_journal_fiduciaire.sql`, appliquée en production.

Le journal ne montrait aucune ligne pour la fiduciaire. La première explication
est la bonne, et elle est banale : **elle n'a pas ouvert l'application depuis le
27 août**, et le journal date du 1er septembre. Il n'y avait rien à montrer.

Mais en vérifiant, trois défauts sont apparus.

### 35.1 Une ligne par minute

`compta_donnees` écrivait une ligne « consultation » **à chaque appel** — et
l'écran se rafraîchit toutes les minutes. Une fiduciaire qui laisse son onglet
ouvert une journée aurait posé près de cinq cents lignes identiques : le
journal se serait noyé le jour même où il aurait enfin servi.

La consultation est désormais limitée à **une ligne par demi-heure et par mois
regardé**. Le mois fait partie de la clé, volontairement : rester deux heures
sur septembre n'apprend rien de plus, mais passer de septembre à juin est
précisément ce qu'on cherche à voir.

### 35.2 Le back office n'était pas tracé du tout

`admin_donnees` n'écrivait rien et ne touchait pas `derniere_connexion`. On
voyait ce que la direction faisait, jamais quand elle arrivait. Comparer des
habitudes suppose de regarder les deux côtés de la même façon : la direction
pose maintenant les mêmes lignes que la fiduciaire, et apparaît comme les
techniciens dans la colonne « dernière ouverture ».

### 35.3 « Message lu » n'avait pas d'auteur

Le déclencheur ne voit que la ligne, jamais l'appelant : il inscrivait
« Direction » ou « La fiduciaire » **sans identifiant**, et ces lignes
échappaient au classement par personne — celui-là même qui donne son sens au
journal.

Les fonctions qui marquent lu déposent donc leur identité dans un réglage de
transaction (`set_config(..., true)`, qui meurt avec la transaction), que le
déclencheur relit. Et la cible nomme l'auteur du message, pas le fil : sans
cela, la fiduciaire se lisait elle-même.

| Qui lit | Ce que le journal dit |
|---|---|
| Back office, fil partagé | a lu le message **de la fiduciaire** |
| Fiduciaire, fil partagé | a lu le message **de la direction** |
| Back office, fil d'un technicien | a lu le message **de Sami** |

### 35.4 L'export, enfin visible

C'est le geste central de la fiduciaire — ce qu'elle emporte, et quand — et la
base ne le voyait pas passer : le fichier Excel est fabriqué dans le navigateur.
L'écran le déclare désormais par `journal_noter`, dont **la liste des actions
acceptées est fermée**. Une fonction ouverte laisserait n'importe quel porteur
de la clé publique écrire ce qu'il veut dans le registre, et un registre qu'on
peut remplir à volonté ne prouve plus rien.

### 35.5 Ce que le back office verra d'elle

    👁  a ouvert l'espace fiduciaire sur septembre 2026
    📥  a exporté septembre 2026 — 3 collaborateurs
    👀  a lu le message de la direction
    💬  a écrit à tous
    🚪  s'est déconnectée

### 35.6 Vérifications

Sur base reconstruite depuis zéro : quatre rafraîchissements d'affilée ne
posent qu'une ligne, un changement de mois en pose une seconde, le back office
apparaît à son tour, les trois formulations de « message lu » sont exactes,
l'export est inscrit, une action hors liste est refusée, et le journal reste
fermé à la fiduciaire comme au technicien.

Puis sur la base réelle, en transaction annulée : mêmes résultats, et rien qui
subsiste — `derniere_connexion` de la fiduciaire est restée au 27 août.

Un déclencheur voisin méritait d'être vérifié : `_trg_journal_employe` ignore
explicitement `derniere_connexion`. Sans cela, toucher la présence toutes les
minutes aurait écrit « fiche modifiée » toutes les minutes.

---

## 36. Ce qu'un technicien peut atteindre — vérification complète

Demandée explicitement : « vérifie que les employés n'ont accès qu'à leur propre
information ». La réponse est **oui pour tout ce qui passe par une session**, et
**non pour une porte laissée ouverte à côté**.

### 36.1 La porte dérobée : `_save_jour`

`public._save_jour` est le cœur de l'écriture d'une journée. Elle ne demande
**aucun jeton** : elle prend l'employé en paramètre, accepte `p_admin` — qui
contourne le verrou des jours déjà validés — et `p_auteur`, qui décide de la
signature portée au journal. C'est voulu : ses deux appelants,
`enregistrer_jour` et `admin_enregistrer_jour`, ont déjà vérifié la session et
le rôle.

Elle était pourtant **accordée au rôle `anon`** — celui de la clé publique que
porte la page publiée, lisible par quiconque ouvre le code source. Vérifié en
conditions réelles, depuis Internet :

    POST /rest/v1/rpc/_save_jour   →   {"ok": false, "erreur": "Date invalide"}

La fonction *s'exécute*. Avec une date valide et l'identifiant d'un technicien —
que `messages_lire` rend d'ailleurs disponible à qui possède un lien — n'importe
qui pouvait écrire ou récrire une journée, passer outre une validation du back
office, et signer la ligne du nom d'un autre.

**Aucun essai d'écriture n'a été fait sur des données réelles.** La preuve a été
obtenue avec une date invalide, que la fonction rejette d'elle-même : il suffit
de la voir répondre.

**Correctif** : les fonctions internes (préfixe `_`) ne sont plus accordées
qu'à leur propriétaire. Les fonctions publiques sont `security definer` et
s'exécutent sous ce propriétaire — rien ne change pour l'application. La règle
est écrite **en boucle plutôt qu'en liste** : une fonction interne ajoutée
demain se refermerait toute seule, là où une liste l'aurait oubliée.

    POST /rest/v1/rpc/_save_jour   →   permission denied for function _save_jour

### 36.2 Le registre que ses sujets pouvaient garnir

`journal_noter` ne vérifiait que la session : un technicien pouvait y inscrire
de fausses lignes « a exporté ». Peu de dégâts, mais un registre que les
surveillés peuvent remplir ne prouve plus rien. Réservé au back office et à la
fiduciaire, dont c'est l'écran.

### 36.3 Tout le reste tient

Vérifié depuis une vraie session de technicien, sur la base réelle en
transaction annulée, puis rejoué comme scénario (`supabase/tests/acces_technicien.sql`) :

| Ce que le technicien tente | Résultat |
|---|---|
| Ouvrir l'écran du back office | refusé |
| Ouvrir l'écran de la fiduciaire | refusé |
| Ouvrir les logs | refusé |
| Valider ou supprimer le jour d'un autre | refusé |
| Régénérer la clé d'accès d'un autre | refusé |
| Modifier la fiche d'un autre, se nommer admin | refusé |
| Changer un réglage de l'entreprise | refusé |
| Écrire dans le registre | refusé |
| Lire le fil d'un autre (`p_employe` forcé) | **son propre fil** est rendu |
| Écrire dans le fil d'un autre | le message atterrit **dans le sien** |
| Lister ou télécharger le bulletin d'un autre | rien, « bulletin introuvable » |
| Lire ses pointages | **une seule personne** : lui |

Le point important est la troisième ligne du bas : forcer l'identifiant d'un
collègue dans l'appel ne produit pas une erreur, il produit **ses propres
données**. Le paramètre est ignoré pour un technicien — c'est plus sûr qu'un
refus, car il n'y a rien à contourner.

---

## 37. Trois écrans en moins de bruit

- **« Journal » devient « Logs »**, le mot demandé.
- **L'onglet « Bulletins de salaire » disparaît**, des deux côtés : l'onglet du
  back office et la carte « Mes bulletins » du technicien. Les fonctions en base
  restent — on retire un écran, on ne détruit ni données ni capacité. Le code
  d'écran devenu mort est retiré, lui : dépôt, téléchargement, suppression,
  styles.
- **« Export comptable » devient « Exporter »**, et le bouton de téléchargement
  porte partout le même libellé.
- **Le nom de l'entreprise disparaît de l'en-tête** : le logo le dit déjà. Il
  reste réglable dans l'onglet Exporter, où il sert au fichier Excel.

Un garde-fou accompagne le retrait : si l'application se souvient d'un onglet
qui n'existe plus, elle revient aux feuilles de temps plutôt que d'afficher un
écran vide.

---

## 38. Qui a décroché, sans écrire à personne

Migration `20260907200000_retards_saisie.sql`, appliquée en production.

Seule amélioration retenue parmi celles proposées.

### 38.1 Pourquoi ce n'est pas un rappel

Les rappels automatiques ont été coupés, et à raison : ils harcelaient les
techniciens tous les jours pour un oubli d'une demi-journée. Le suivi quotidien
reste pourtant nécessaire — savoir qui avance, et qui a décroché.

La réponse n'est donc pas un message de plus. C'est un **indicateur muet, dans
l'écran du back office et nulle part ailleurs** : le technicien ne le voit pas,
ne reçoit rien, et n'apprend même pas qu'il existe. C'est au back office de
décider s'il faut en parler, et comment.

La fiduciaire ne le voit pas non plus : la fonction exige le rôle `admin`.

### 38.2 Des jours ouvrés, jamais des jours civils

Sans cette précaution, tout le monde serait « en retard de deux jours » chaque
lundi matin. Sont écartés du décompte : samedis, dimanches, jours fériés
genevois — et **le jour même**, puisqu'un technicien saisit sa journée le soir.
La fenêtre est de trois semaines ; au-delà, ce n'est plus un oubli à rattraper
mais une absence dont le back office est déjà au courant.

Un technicien à jour n'apparaît pas du tout : pas de nouvelle, bonne nouvelle.

### 38.3 Ce que cela a montré tout de suite

Interrogé sur les données réelles le 7 septembre :

| Qui | Dernière saisie | Jours ouvrés manquants |
|---|---|---|
| Alen | 28 août | **5** |
| Steve | 3 septembre | 1 |
| Sami | à jour | — |

L'encart est cliquable : il ouvre le mois de l'intéressé, là où l'on peut
regarder ce qui manque.

### 38.4 Vérifications

Sur base reconstruite, avec trois techniciens fabriqués : celui qui a tout saisi
n'apparaît pas, celui qui s'est arrêté il y a trois jours ouvrés est compté à 3,
celui qui n'a jamais rien saisi est compté à 15 — le nombre exact de jours
ouvrés de la fenêtre. Technicien et fiduciaire reçoivent « Accès refusé ».

---

## 39. Les heures en plus s'expliquent au moment où l'on sait encore

Deux bouts d'un même problème, raccordés. Aucune migration : tout tient dans
l'écran et dans ce que la base sait déjà faire.

### 39.1 Le problème, mesuré

Sur août et septembre, **29 journées sur 33 dépassant l'horaire normal ne
portent aucune explication**. Depuis mars, 8 remarques pour 184 journées.

Et dans le fil des questions, la même phrase tapée à la main **trois fois en une
semaine** : « pourrais-tu me donner plus de détails sur tes heures
supplémentaires du 31 août ». La réponse de Sami — *« je me trompe de jour, je
suis allé à Chavannes-de-Bogis avec Steve le 31 août en rentrant de Pully »* —
dit à la fois d'où viennent les heures (les déplacements) et pourquoi elles ne
sont pas expliquées : il répond quatre jours plus tard, de mémoire.

### 39.2 Côté technicien : réclamé, jamais imposé

Choix de la direction, mot pour mot : *« le motif est réclamé mais il peut
l'écarter, c'est demandé uniquement lorsqu'il y a des heures supplémentaires
rajoutées ».*

- Pendant la saisie, dès que la journée dépasse la journée type et que la
  remarque est vide, une ligne apparaît sous le champ : **« ⚠ 2h00
  supplémentaires détectées, merci de les motiver dans la remarque. »** Elle
  suit la frappe et disparaît dès qu'il écrit.
- À l'enregistrement, une dernière question : *« 2h00 supplémentaires détectées,
  sans motif. Enregistrer quand même ? La journée sera signalée au back
  office. »* Il peut passer outre — un technicien pressé à 19h doit pouvoir
  enregistrer. Mais la journée part alors marquée, et cela se voit.

Pas de seuil : toute minute au-delà de la journée type déclenche la demande,
comme demandé.

### 39.3 Côté back office : la question en un bouton

Sur une journée signalée, la ligne porte désormais **« · Demander › »**. Un
appui montre le texte qui partira, puis l'envoie — rattaché au jour concerné.
La ligne devient alors *« Explication demandée · 07.09.2026 »*, pour ne pas
demander deux fois.

L'appui sur « Demander » **n'ouvre pas la journée** : la demande vit à
l'intérieur de la ligne, et sans cette coupure l'un déclencherait l'autre.

### 39.4 La réponse atterrit dans la journée, pas dans un fil

C'est le point qui fait la différence. Quand le technicien ouvre la journée
concernée, **la question du back office s'affiche juste au-dessus du champ de
remarque** — donc il répond là, et l'explication reste attachée au jour : elle
suit dans la grille, dans la revue, dans l'export Excel. Une réponse dans un fil
de discussion serait perdue trois semaines plus tard.

**Rien n'a été ajouté en base pour cela.** Une demande d'explication n'est qu'un
message rattaché à un jour — `messages.jour` existait déjà pour les questions
datées. On lit le fil déjà chargé : celui du technicien pour lui, celui du
collaborateur examiné pour le back office.

### 39.5 Vérifications

Logique pure, sur banc : six cas de calcul d'heures supplémentaires (journée
type, +30 min, +5 min, 10 heures, journée plus courte, samedi entier), tous
justes ; et la demande retrouvée dans le bon fil seulement — pas pour un autre
collaborateur, pas pour un autre jour, et **jamais confondue avec la réponse du
technicien**.

Puis dans un vrai navigateur, serveur simulé, sans toucher à la production
(`tests/motif-heures-sup.mjs`) — les neuf étapes passent : ligne signalée,
message envoyé avec le bon jour et le bon destinataire, ligne qui devient
« Explication demandée », journée qui **ne s'ouvre pas** par mégarde, question
visible sur la journée côté technicien, avertissement affiché puis disparu dès
qu'il écrit, question posée à l'enregistrement, et passage outre possible.

---

## 40. Un compte de démonstration, que le journal ne voit pas

Migration `20260907220000_compte_demonstration.sql`, appliquée en production.

### 40.1 Le problème

Ouvrir le lien d'un technicien pour vérifier un écran, c'est se faire passer
pour lui : la connexion, l'ouverture, la saisie — tout part au journal sous son
nom. On ne distingue plus ce qu'il a fait de ce qu'on a fait à sa place, et le
registre perd exactement ce qui en fait la valeur.

### 40.2 Le drapeau `demo`, et le silence dans les deux sens

Une colonne `employes.demo`. Le compte se connecte comme un technicien et a tous
ses écrans, mais **rien de ce qui le concerne n'est inscrit au journal** — ni ce
qu'il fait, ni ce qu'on fait sur lui. Sans cette seconde moitié, une question
posée à la démonstration laisserait une ligne « a écrit à Démo » au milieu des
vraies.

Le silence est posé à la source, dans `_journal`, donc pour tous les
déclencheurs qui passent par elle ; et à la main dans les trois qui écrivent en
direct — fiches, pointages, messages.

### 40.3 Tenu à l'écart de ce qui compte

| Où | La démonstration |
|---|---|
| Journal | **invisible**, dans les deux sens |
| Export comptable | ni proposée, ni fabriquée si l'on force la sélection |
| Vue de la fiduciaire | absente — employés comme pointages |
| Relevé des saisies en retard | ignorée |
| Onglet Employés (back office) | **visible**, étiquetée « démonstration », avec son lien |
| Feuilles de temps, Questions | visible : c'est là qu'on essaie |

Elle reste visible côté back office à dessein : c'est de là qu'on prend le lien,
et c'est là qu'on veut voir l'effet de ce qu'on essaie.

### 40.4 Ce que le compte porte

Trois journées de septembre, choisies pour que chaque écran ait quelque chose à
montrer : une journée normale, une journée longue **avec** explication, une
journée longue **sans** — de quoi essayer le bouton « Demander » — et le
3 septembre laissé vide, de quoi essayer « Compléter les jours manquants ».

### 40.5 Vérifications

Sur base reconstruite : le vrai technicien laisse ses traces habituelles ; la
démonstration fait exactement les mêmes gestes — connexion, saisie, message,
lecture — et le back office lui écrit, saisit pour elle et modifie sa fiche.
Résultat : **zéro ligne** au journal la nommant, de près ou de loin. Elle se
connecte bien par son lien, et voit ses propres écrans.

Puis sur la production, après création du compte : journal inchangé, aucune
ligne écrite par elle, aucune mention ; le relevé des retards ne réclame que
Alen et Steve ; la fiduciaire ne la voit pas ; le back office la voit marquée.

### 40.6 L'aperçu depuis le back office, sans se déconnecter

Le lien de démonstration est un bouton **« 👁 Ouvrir »** sur sa carte, dans
l'onglet Employés. Mais le poser là posait un problème que le lien seul n'avait
pas : ouvert dans le même navigateur, il aurait chassé la session du back
office. Deux corrections le règlent.

**La session de l'aperçu ne vit que dans son onglet.** Un compte marqué
`demo` s'installe dans `sessionStorage` — qui meurt avec l'onglet — là où les
vrais comptes s'installent dans `localStorage` et survivent à la fermeture. Se
déconnecter de l'aperçu ne vide que son propre tiroir : l'onglet d'à côté garde
sa session. Tous les accès au stockage sont enveloppés : un navigateur qui le
refuse ne doit pas empêcher l'application de s'ouvrir.

**Un lien dans l'adresse l'emporte désormais sur la session en cours.** Avant,
il était purement ignoré dès qu'une session existait — l'aperçu aurait affiché
le back office au lieu de l'écran demandé. Pour ne pas déloger quelqu'un par
mégarde, l'ouverture d'un lien **qui n'est pas l'aperçu** demande confirmation
quand une session back office est ouverte sur l'appareil. L'aperçu, lui, se
signale dans l'adresse (`&apercu=1`) et ne demande rien : il ne ferme rien.

**Vérifié dans un vrai navigateur, deux onglets ouverts**
(`tests/apercu-technicien.mjs`, serveur simulé) : le bouton ouvre l'aperçu qui
affiche bien l'écran technicien ; l'aperçu est en `sessionStorage`, le back
office reste en `localStorage` ; le back office rechargé est toujours lui-même ;
se déconnecter de l'aperçu ne lui retire rien ; le lien d'aperçu collé à la main
ne pose aucune question ; et le lien d'un **vrai** compte, lui, prévient avant
de fermer la session — refusée, on reste où l'on était.


---

## 41. Rallonger la journée sans ouvrir le sélecteur d'heure

Rallonger une journée à la main, sur un téléphone, c'est ouvrir un sélecteur
d'heure et faire défiler deux molettes. Deux appuis sur « +1 h » disent la même
chose, et c'est là que se joue la différence entre une saisie faite le soir même
et une saisie reconstruite de mémoire quatre jours plus tard.

Deux rangées de raccourcis dans la modale du jour :

| | |
|---|---|
| **Fini plus tard** | +15 min · +30 min · +1 h · −15 min |
| **Commencé plus tôt** | −15 min · −30 min · −1 h · +15 min |

Les deux sens sont offerts dans chaque rangée : on corrige un appui de trop sans
rouvrir le sélecteur.

### 41.1 Ce sur quoi ils agissent

La demi-journée qui compte, et elle seule : la fin de l'après-midi si l'on y
travaille, sinon celle du matin — et symétriquement pour le début. Une
demi-journée d'absence n'est jamais touchée, et si la journée entière est une
absence, les deux rangées disparaissent.

Un champ vide part de l'horaire type plutôt que de minuit, et rien ne déborde du
jour : on reste entre 00:00 et 23:59.

### 41.2 Vérifications

Dans un vrai navigateur, serveur simulé (`tests/raccourcis-heures.mjs`) : la
journée type à 8h00 sans avertissement ; « +1 h » → 18:00 et 9h00, avec
l'avertissement qui apparaît ; « +30 min » → 18:30 et 9h30 ; « −1 h » au début →
07:00 et 10h30 ; « −15 min » → 18:15 et 10h15 — l'avertissement suivant le total
à chaque fois. Puis l'après-midi mis en vacances : « +1 h » vise bien le matin.
Les deux demi-journées absentes : les rangées disparaissent. Et le texte exact,
à l'écran comme à l'enregistrement.

---

## 42. L'écran du technicien, refait autour d'une bande de jours

Demandé : la phrase de la carte du jour réduite au jour, mieux dire où l'on voit
les autres jours, montrer ce qui est confirmé et ce qui reste à confirmer,
polir l'interface — et si possible ne plus avoir à faire défiler.

### 42.1 Ce qui a servi de référence

Trois écrans réels plutôt qu'une intuition :

- [timespent](https://mobbin.com/screens/343de2e4-53d4-4c71-b16b-1f371cb24507) —
  une bande de jours où chacun porte sa marque : fait, pas fait.
- [Grab Driver](https://mobbin.com/screens/d44d707e-5028-49aa-827e-8462090b6a32)
  et [DoorDash Dasher](https://mobbin.com/screens/967b4dee-b5d7-4766-9876-53b33222dc0d) —
  la bande **est** la navigation : elle est visible d'emblée, on n'a rien à
  déplier pour comprendre qu'on peut aller ailleurs.
- [Fitbit](https://mobbin.com/screens/260cc0b3-2846-4d3f-ac4c-f09837a98310) —
  des lignes compactes, un chevron, rien de plus.

### 42.2 Ce que la bande remplace

La longue liste verticale des trente jours, qui obligeait à faire défiler pour
atteindre le bas de l'écran. Elle passe derrière **« Voir le détail du mois »**,
repliée par défaut, et la bande prend sa place : tout le mois sur une ligne, un
dégradé aux deux bords pour dire qu'elle se poursuit, et le jour choisi ramené
sous les yeux tout seul.

Un point sous chaque jour, et une légende de trois mots en dessous :

| Marque | Sens |
|---|---|
| ● vert | confirmé (ou validé par le back office) |
| ● orange | posé, **à confirmer** par le technicien |
| ○ cerclé | **à compléter** — rien de saisi |
| *(rien)* | week-end, jour férié, jour à venir |

### 42.3 La carte du jour ne parle plus que du jour

    Lundi 7 septembre                    [À enregistrer]
    Horaire normal : 08:00–12:00 · 13:00–17:00
    [ Enregistrer l'horaire normal ]
    Corriger l'horaire ou signaler une absence

Le reste de la phrase — « horaire différent ou absence ? Touchez le jour dans la
liste » — est devenu le lien du bas : ce qu'on peut faire n'a plus à s'expliquer,
il se touche.

Et la carte suit **le jour choisi dans la bande**, plus seulement aujourd'hui :
un technicien qui rattrape trois journées le vendredi soir enregistre chacune
d'un appui, au lieu d'ouvrir trois fois la fenêtre de saisie.

Sept états, sept phrases : *Validée · Confirmée · À confirmer · À compléter ·
À enregistrer · Jour férié · Week-end · À venir*. « À enregistrer » distingue
la journée du jour, qui court encore, de celle d'hier qu'on a oubliée.

### 42.4 Les questions ne prennent la place qu'une fois ouvertes

Repliées, elles tiennent en une ligne. Un message non lu ouvre la carte de
lui-même — il ne doit pas se cacher derrière un repli — et le marquage « lu »
observe désormais le fil, pas la carte : une carte repliée peut être à l'écran
sans qu'on ait rien lu.

### 42.5 Vérifications

Dans un vrai navigateur, au format d'un téléphone (390 × 844), serveur simulé
(`tests/ecran-technicien.mjs`) :

- **hauteur de page 844 pour une fenêtre de 844 — aucun défilement** ;
- le jour du jour est choisi d'office et la bande s'y positionne ;
- appuyer sur une journée posée → « À confirmer » et le bouton *Confirmer cette
  journée · 07:00–12:00 · 13:00–18:00 · 10h00* ;
- appuyer sur une journée vide du passé → « À compléter » et *Enregistrer
  l'horaire normal* ;
- appuyer sur un dimanche → « Week-end », aucun bouton ;
- le détail du mois, déplié, rend bien ses trente lignes.

Un message non lu ouvre la carte des questions ; la page défile alors de 237 px,
ce qui est le prix d'un message à lire.


---

## 43. La couleur qui dit juste, et une hiérarchie qui se voit

Deux reproches, tous deux fondés.

### 43.1 « Confirmé, tu mets vert — pourquoi je vois une autre couleur ? »

Parce que le point portait `--bleu`, le vert de marque **#01a76b**, qui tire sur
le bleu-vert : sur huit pixels, il ne se lit pas comme du vert. Pire, la
pastille du jour **choisi** repeignait son point en blanc — un jour confirmé
perdait sa couleur au moment même où on le regardait.

Trois couleurs, désormais, qu'on ne confond pas :

| État | Couleur | Sur la pastille sombre |
|---|---|---|
| confirmé | vert franc `#16a34a` | vert clair `#4ade80` |
| à confirmer | ambre `#f59e0b` | ambre clair `#fbbf24` |
| à compléter | gris `#94a3b8` | gris clair |

Le gris est celui demandé : un jour vide n'est pas une alarme, c'est un vide.
L'urgence est dite en toutes lettres dans le résumé du mois.

### 43.2 « Je ne vois pas tes améliorations en UI/UX »

Reproche mérité. Le premier passage était **structurel** — une bande de jours à
la place d'une liste — mais visuellement, l'écran restait trois cartes de même
poids, tout en gras, sur le même fond. Trois choses qui se disputent l'attention,
c'est aucune chose qu'on regarde.

Ce que les références montraient et que je n'avais pas pris :
[The Outsiders](https://mobbin.com/screens/7a8b4054-0cfa-4a24-8b38-fe6c351105ba)
et [Starling](https://mobbin.com/screens/e4ec49d3-8ef9-4463-be4a-f2e542a8df82)
posent **un** chiffre énorme et font taire le reste ;
[Wispr Flow](https://mobbin.com/screens/3e1fc6f0-7d95-4408-af57-210e0a400d55)
teinte la seule carte qui compte et laisse les autres blanches.

Quatre changements, dans cet ordre d'importance :

**Un héros, un seul.** La carte du jour porte les heures en 40 px, l'excédent en
vert à côté, et se teinte de son état — vert quand c'est fait, ambre quand il
reste un geste. C'est la seule couleur de fond de l'écran.

**Le reste se tait.** Les autres cartes perdent leur ombre pour un filet gris.
Le résumé du mois n'est plus une boîte jaune qui rivalise avec le héros, mais une
ligne : `⚠ 1 jour à compléter · +2h30 sup · [Tout compléter]`.

**Le bas devient un relevé** — le motif exact de la capture d'écran transmise :
un point d'état, la date, l'amplitude de la journée, le total, un chevron. Il
remplit l'espace vide par de l'information plutôt que par du blanc, et répond à
la question qu'on se pose en ouvrant l'application : *qu'ai-je fait cette
semaine ?*

**Deux lignes au lieu de deux boutons.** « Détail du mois » et « Questions »
deviennent deux lignes d'une même carte, avec chevron. Le pointillé du premier
faisait brouillon.

### 43.3 Vérifications

Au format téléphone, serveur simulé : **hauteur de page 844 pour une fenêtre de
844 — toujours aucun défilement**, malgré la liste ajoutée. Journée confirmée →
carte verte, chiffre `10h00 +2h00 sup`, pastille CONFIRMÉE. Journée du jour non
saisie → carte ambre, bouton d'enregistrement. Et les couleurs des points
relevées une à une dans le navigateur : vert `rgb(22,163,74)` pour les journées
confirmées, gris `rgb(148,163,184)` pour celle qui manque.

Les quatre suites d'essais passent.

---

## 44. Trois états, pas un de plus

Le mot manquait, puis il y en a eu trop. Deux passages, et la leçon du second.

### 44.1 Ce qui manquait

L'écran disait « Confirmée » pour une journée que le technicien venait d'envoyer
et « Validée » pour une journée que le back office avait approuvée — deux mots
proches, **la même couleur verte**, et donc aucun moyen de savoir ce qui restait
en attente.

### 44.2 Ce qui était de trop

La première réponse distinguait quatre états — à saisir, à confirmer, envoyée,
approuvée — avec quatre signes, une phrase explicative sous le chiffre, et des
mentions supplémentaires dans le détail du mois. C'était exact, et c'était trop :
le technicien n'a que **trois** questions.

| Ce qu'il voit | Le point | Ce que ça veut dire |
|---|---|---|
| **À saisir** | gris | rien n'est enregistré |
| **En attente** | ambre | c'est saisi, le back office ne l'a pas encore approuvé |
| **Approuvée** | vert | c'est fini, la journée ne bouge plus |

« À approuver » se lisait comme un ordre qui lui serait adressé ; « En attente »
dit ce que c'est — la journée est partie, elle attend le back office. La
pastille est courte par nécessité, elle tient à côté de la date ; la légende et
le résumé du mois, qui ont la place, disent **« en attente d'approbation »**.

Une journée posée par le back office qu'il n'a pas confirmée tombe dans cet
état : elle n'est pas approuvée, et c'est tout ce qu'il a besoin de savoir. Le bouton de la carte, lui, propose de la confirmer — la nuance vit dans
le geste, pas dans une étiquette de plus.

Sont retirés : la phrase sous le chiffre, les mentions « À confirmer » et
« Envoyée, à approuver » du détail du mois, et le quatrième signe.

### 44.3 La teinte de la carte suit la même règle

Verte quand c'est approuvé, ambre quand il doit saisir, **blanche quand la
journée est partie** — une journée qui attend le back office ne réclame rien de
lui.

### 44.4 Aussi retiré

« Posez votre question sur septembre 2026 — le back office vous répondra ici. »
Le champ de saisie porte déjà son invite.

Et un seul mot par chose, partout : *à saisir* remplace « à compléter »,
*approuvé* remplace « validé », y compris dans la fenêtre de saisie.

### 44.5 Vérifications

Les trois états rendus et relevés un à un (`tests/etats-journee.mjs`) ; hauteur
844 pour une fenêtre de 844, **toujours aucun défilement** ; les six suites
d'essais passent.

---

## 45. Deux boutons morts, et le contrôle qui les aurait trouvés

Signalé : « je n'arrive pas à appuyer sur le bouton *Enregistrer l'horaire
normal* ». C'était vrai, et ce n'était pas un problème de tactile.

### 45.1 Une collision de noms

En renommant `journeeTypeAujourdhui` en `journeeType` pour qu'elle serve
n'importe quelle journée, j'ai pris un nom **déjà utilisé** : celui du bouton
« Journée type » de la fenêtre de saisie, qui remplit les quatre champs
d'heures. Deux `function journeeType` dans le même fichier : la seconde
déclaration écrase la première.

Le bouton principal de l'écran technicien appelait donc, en silence, le
remplisseur de champs d'une fenêtre fermée. Aucune erreur, aucun appel réseau,
rien à l'écran. Renommée en `enregistrerJourneeType`.

**Le contrôle qui manquait** : chercher les déclarations en double. Il n'y en a
plus aucune dans le fichier.

### 45.2 Un lien recouvert par un badge

Sur la revue d'un collaborateur, le lien **« · Demander › »** de la mention
« Heures en plus, sans explication » portait `display:inline-block` : sur un
écran de 390 px la mention débordait de sa colonne et passait **sous** le badge
des heures supplémentaires. Le doigt tapait le badge, la journée s'ouvrait, la
question ne partait jamais.

Invisible sur un écran large — c'est pourquoi les essais précédents, faits à la
souris sur 1280 px, ne l'avaient pas vu. La mention reste maintenant dans sa
colonne et va à la ligne.

### 45.3 Le contrôle systématique, désormais dans le dépôt

Trois essais tactiles, à 390 × 844 avec un vrai écran tactile :

| Essai | Ce qu'il fait |
|---|---|
| `tests/boutons-technicien.mjs` | tape les **19** boutons de l'écran technicien et de la fenêtre de saisie, et vérifie qu'il se passe quelque chose |
| `tests/boutons-back-office.mjs` | idem pour les **23** boutons du back office |
| `tests/elements-atteignables.mjs` | pour **chaque** élément touchable des dix écrans, vérifie que `elementFromPoint` en son centre renvoie bien cet élément — c'est le contrôle qui attrape un bouton recouvert |

Le troisième est le plus utile : il n'exige pas de savoir ce qu'un bouton doit
faire, seulement que le doigt puisse l'atteindre.

### 45.4 Résultat

Dix écrans, **aucun élément recouvert**. Les 19 boutons du technicien et les 23
du back office répondent tous au doigt.

Trois cas rapportés « morts » par le balayage automatique étaient des faux
négatifs, vérifiés un à un : *Copier le lien* écrit dans le presse-papiers sans
rien changer à l'écran ; *Envoyer un message* refuse à juste titre un message
vide ; *Filtre par personne* n'apparaît qu'à partir de deux personnes.

---

## 46. La fenêtre de saisie tient sur un iPhone

Signalé : « je dois scroller ». Mesurée, la fenêtre faisait **741 px** — et elle
« tenait » pourtant, en théorie, dans une fenêtre de 844.

### 46.1 Le piège du `vh`

`max-height: 92vh` se calcule sur la fenêtre **pleine**. Sur Safari iPhone, la
barre d'adresse et la barre d'outils prennent près de 180 px : la hauteur
réellement visible est d'environ 664 px, pas 844. La fenêtre débordait donc de
plus de 70 px alors que le calcul disait qu'elle passait.

`max-height: 92dvh` suit la hauteur réellement visible ; la règle `vh` reste
juste au-dessus, en secours pour les navigateurs qui ignorent `dvh`.

### 46.2 Et 741 px, c'était trop de toute façon

Deux références ont servi :
[Remote Global HR](https://mobbin.com/screens/326e2edc-cccb-4ad3-95a8-156a21a38b21)
met le total **sous le titre** et les heures début/fin **côte à côte** ;
[Jobber](https://mobbin.com/screens/047d527b-c6cd-4dcb-a7c9-0f201f1f6744) **colle
le bouton d'enregistrement en bas**, où il ne quitte jamais l'écran.

| Avant | Après |
|---|---|
| deux cartes « Matin » / « Après-midi » | **une seule carte**, séparée d'un filet |
| total en bas, perdu sous les champs | **en haut à droite**, en 22 px |
| libellés « Fini plus tard » / « Commencé plus tôt » sur 96 px, pastilles qui passaient à la ligne | **DÉBUT** / **FIN** sur 44 px, quatre pastilles qui remplissent la ligne |
| trois rangées de boutons (Journée type, Supprimer, Valider, Annuler, Enregistrer) | deux **liens** discrets, et une barre à deux boutons |
| tout défilait ensemble | **la barre reste collée en bas**, seul le corps défile |

**741 px → 547 px.** Dans la hauteur réelle de Safari (664 px), il reste
117 px de marge.

### 46.3 Le cas le plus chargé tient aussi

Back office, journée à valider, question du back office affichée et alerte
d'heures supplémentaires : **611 px**. Le corps défile alors de 79 px — mais
« Enregistrer » et « Annuler », eux, restent visibles. C'est tout l'intérêt de
la barre collée.

### 46.4 Deux défauts corrigés au passage

Les champs d'heure **débordaient de leur colonne** : le navigateur ajoute sa
propre icône d'horloge à côté de la nôtre, et « 12:00 PM » se retrouvait coupé.
L'icône native est masquée, l'heure est centrée, le champ peut rétrécir.

Et le titre affichait « Mercredi 2 **Septembre** 2026 » : la majuscule ne va
qu'à la première lettre, et l'année n'apprend rien puisqu'on vient de choisir le
mois.

### 46.5 Vérifications

`tests/fenetre-saisie.mjs` mesure la fenêtre dans **390 × 664**, la hauteur que
Safari laisse vraiment. Les 19 boutons du technicien répondent toujours au
doigt, les dix écrans n'ont **aucun élément recouvert**, et les huit suites
d'essais passent.

## 47. Le journal dit enfin ce qui a changé

### 47.1 Le symptôme, et la vraie cause

Le journal affichait « **Steve Carvalho** a modifié le 07.09.2026 de Steve »
sans dire un mot de ce qui avait bougé. Impossible de savoir si des heures
supplémentaires étaient apparues après une validation — précisément la question
qu'on se pose en lisant cette ligne.

En reconstituant les horodatages, le diagnostic était pire que prévu : **Steve
n'avait rien modifié**. Les trois lignes du 08.09 tombaient à la minute près sur
les `approuve_le` du back office :

| Jour | dernière modif du contenu | `approuve_le` | ligne « a modifié » |
|---|---|---|---|
| 07.09 | 07.09 19:13 | 08.09 **11:20** | 08.09 **11:20** |
| 04.09 | 07.09 19:13 | 08.09 **09:34** | 08.09 **09:34** |
| 31.08 | 31.08 21:34 | 08.09 **09:21** | 08.09 **09:21** |

Approuver une journée met à jour sa ligne ; le déclencheur se réveillait et
prenait `new.saisi_par` comme auteur. Or `saisi_par` appartient au technicien et
**survit délibérément aux écritures du back office** (c'est la règle qui protège
sa confirmation). Le patron signait donc ses propres approbations du nom de son
employé.

### 47.2 Qui a agi

L'acteur réel voyage maintenant dans `horaires.acteur`, le réglage transactionnel
déjà utilisé par les messages. `_save_jour`, `admin_approuver`, `supprimer_jour`
et `admin_supprimer_jour` l'annoncent avant d'écrire ; le déclencheur le lit et
ne retombe sur `saisi_par` qu'à défaut.

### 47.3 Ce qui a changé

Une mise à jour est désormais **classée** au lieu d'être appelée « modification »
en bloc :

- le contenu a bougé → `modification`, avec `avant`, `apres`, `delta` en minutes,
  les `champs` touchés et surtout `etait_approuve` ;
- seule l'approbation a bougé → `validation` / `deverrouillage`, au nom du patron ;
- seule la confirmation a bougé → `confirmation` ;
- un mois validé d'un geste → **une** ligne `validation_mois`, pas trente
  (drapeau `horaires.lot` qui fait taire le déclencheur le temps du lot).

`_ptg_resume()` réduit une journée à un objet comparable — deux demi-journées en
clair, le total en minutes, la remarque — si bien que « le contenu a-t-il
changé ? » est une simple comparaison de `jsonb`. Les absences se lisent en
toutes lettres : `Maladie · 13:00–17:00 · 4h00`.

### 47.4 À l'écran

Sous chaque ligne, l'état précédent **barré**, le nouveau en gras, l'écart en
pastille ambre ou grise, et — quand la journée était déjà validée — un
`modifiée après validation` rouge. Les changements de remarque ont leur propre
ligne. Les lignes d'avant la migration, sans `avant`/`apres`, s'affichent comme
avant sans rien casser.

### 47.5 Vérifications

Les quatre scénarios ont été joués sur les données réelles dans une transaction
**annulée** : modification (+120 min, champs `après-midi` + `remarque`),
validation et déverrouillage attribués au back office, mois validé en une ligne
(n = 2), et **aucune trace** pour le compte de démonstration. `tests/journal-avant-apres.mjs`
couvre les neuf formes d'affichage, y compris l'ancienne.

Les trois helpers `_demi_txt`, `_demi_min` et `_ptg_resume` sont révoqués à
`anon` dès leur création : une fonction en `public._%` ne s'appelle pas depuis
Internet, et les nouvelles n'héritent pas de la révocation en boucle de 2026-09-07.

## 48. Le guichet d'ouverture, et un journal qui sert au contrôle

### 48.1 Une journée validée n'est plus un mur

`_save_jour` refusait toute écriture d'un technicien sur une journée approuvée :
« modification impossible », point final. Il ne restait que le téléphone, et
rien n'en gardait trace. Le circuit est maintenant explicite :

1. `demande_modification(token, jour, motif)` — le technicien seul, sur une
   journée validée, avec un motif d'au moins cinq caractères ;
2. `admin_repondre_demande(token, employe, jour, accorde, reponse)` — le back
   office seul. **Accorder, c'est rouvrir** : `approuve` retombe à `false`, et
   le flux normal reprend (il corrige, le back office revalide) ;
3. la correction enregistrée solde la demande (`_save_jour` remet les colonnes
   `demande_*` à zéro).

Six colonnes portent l'état sur `pointages` (`demande_etat` ∈ `attente` /
`accordee` / `refusee`, motif, réponse, horodatages, auteur de la réponse), et
`_ptg_json` les expose — le technicien voit où en est sa demande, le back office
la traite depuis la journée elle-même.

Dix gardes vérifiées : demande sur un jour non validé, motif trop court,
doublon en attente, technicien répondant à sa propre demande, fiduciaire des
deux côtés, et journée qui **reste verrouillée après un refus**.

### 48.2 Ce que le journal savait dire, et ce qui manquait

Le journal disait *qui* et *quoi*. Pour contrôler, il manquait *quand par
rapport au jour concerné*, *combien au-delà du normal*, et *d'où*. Chaque
saisie, modification et confirmation porte désormais :

- `retard` — l'écart en jours entre la journée et son enregistrement. Une
  feuille tenue le soir même et une reconstitution de fin de mois ne se lisent
  plus pareil : « le jour même » contre « 9 jours après » ;
- `sup` — les minutes au-delà de la journée normale, calculées comme à l'écran
  (4 h dues par demi-journée travaillée, rien un week-end ou un férié) ;
- `appareil` — iPhone, Android ou ordinateur.

S'y ajoutent la chaîne `demande_modification` → `deblocage_accorde` /
`deblocage_refuse` (avec motif et réponse), le motif rappelé sur la
modification qu'il a autorisée, et `connexion_echouee` : un code refusé ne
laissait **aucune trace**, un essai de codes passait donc inaperçu. Il est noté
sans jamais écrire le code essayé, et groupé par tranche de dix minutes pour
qu'un martèlement ne noie pas le journal.

### 48.3 Où l'on s'arrête

L'adresse IP et la géolocalisation ont été écartées volontairement. Consigner
les écritures d'une feuille de temps, c'est tenir un registre ; pister d'où
quelqu'un se connecte, c'est un système de surveillance du comportement, que
l'art. 26 OLT 3 interdit. L'appareil en catégorie large reste du côté du
registre — et les collaborateurs doivent être informés de ce qui est consigné.

### 48.4 À l'écran

Côté technicien, le verrou devient un guichet à trois états : rien de demandé
(bouton), demande en attente (le motif rappelé), refus (la réponse du back
office, et le droit de redemander). Côté back office, un bandeau indigo en tête
de la feuille de temps — distinct de l'ambre des « saisies en attente », car
ici quelqu'un attend une réponse — mène droit à la journée, où l'encart
`Accorder` / `Refuser` s'ouvre avec les heures sous les yeux.

`tests/demande-deblocage.mjs` couvre les deux côtés et les cinq états ;
`tests/journal-avant-apres.mjs` monte à quinze formes d'affichage.

## 49. Confirmation de l’employé, contrôle et autorisation de correction

Le 10 septembre 2026, après revue des propositions d’interface, le propriétaire
autorise la modification de la feuille de temps. Il demande que l’employé soit
bloqué dès sa propre confirmation, et qu’il voie les jours approuvés et ceux
encore en attente d’approbation.

### 49.1 Le cycle protégé

Une saisie employé vaut confirmation (`saisi_par = employe_id`). Dès cet instant,
ses heures, absences et remarques ne sont plus modifiables ni supprimables par
l’employé, même avant l’approbation du back office. La protection est assurée
dans les RPC SQL et répétée dans l’interface. Les écritures concurrentes d’un
même collaborateur sont sérialisées pour empêcher une seconde sauvegarde de
contourner la première confirmation.

Une demande motivée ouvre le guichet existant. Le refus conserve les deux
verrous. L’accord retire la confirmation et l’approbation ; l’employé corrige
puis confirme à nouveau, avant un nouveau contrôle du back office. Le back
office peut aussi autoriser explicitement une correction d’un jour approuvé.
L’approbation exige la confirmation préalable de l’employé. Une demande en
attente doit être traitée avant une approbation ou une réouverture directe.
Une approbation de mois échoue entièrement si une journée attend encore une
confirmation ou une réponse à sa demande.

Les corrections ordinaires du back office conservent la confirmation et les
demandes existantes. Elles restent tracées dans le journal. La migration ne
réécrit aucune journée ni aucun événement historique. La fiduciaire conserve
son accès en consultation ; les helpers SQL restent inaccessibles depuis
l’API publique.

### 49.2 Une interface adaptée aux deux usages

Sur téléphone, l’employé voit « À confirmer », « En attente d’approbation » ou
« Approuvée » dans la carte du jour, les jours récents et le détail du mois.
Les compteurs approuvés et en attente restent visibles simultanément. Un jour
verrouillé propose directement « Voir / demander une modification ».

Sur téléphone, le back office dispose de fiches par employé avec total et
compteurs. À partir de 681 pixels, le tableau mensuel reste disponible. Le
parcours rappelle confirmation, contrôle et approbation ; chaque approbation
ou réouverture demande une confirmation explicite. Une demande d’explication
renvoie désormais vers le fil des questions, puisque la remarque est verrouillée.

### 49.3 Vérifications

Le scénario `tests/circuit-approbation.mjs` simule le serveur sans contacter la
production et vérifie le cycle complet, les gardes sauvegarde/suppression,
l’annulation d’une approbation, les statuts et les vues employé, back office et
fiduciaire. Les treize essais navigateur passent avec Chrome 152. Les chemins
des anciens essais sont rendus portables. Les scripts intégrés passent
`node --check`, sans identifiant manquant ni fonction dupliquée.

### 49.4 Suivi des déplacements : étude séparée

Le propriétaire précise désormais un suivi par téléphone iPhone/Android,
sans GPS de véhicule. Cette demande remplace l’exclusion fonctionnelle de la
géolocalisation mentionnée en 48.3 pour l’étude des propositions. Aucune
fonction de localisation n’est activée par cette livraison. Le navigateur
ne garantit pas un suivi continu écran verrouillé. Google Maps déjà installé
peut fournir un partage externe, mais aucune API publique documentée de ce
partage personnel n’a été identifiée pour alimenter la carte Horaires.

La migration `20260910181454_verrouillage_confirmation_employe.sql` a été
appliquée au projet Supabase `horaires`. Le scénario SQL complet a également
réussi sur ce projet dans une transaction annulée. Cinq courses entre connexions
indépendantes ont été vérifiées localement : première confirmation en double,
demande en double, réponses accord/refus concurrentes, insertion pendant une
approbation mensuelle, et confirmation pendant une suppression.


## 50. Application effective de la maquette Essentiel

Le propriétaire constate que la première livraison de septembre a clarifié
les verrous mais ne reprend pas la maquette présentée. La comparaison du
fichier servi par GitHub Pages et de `docs/index.html` confirme qu'il ne
s'agit pas d'un cache : la navigation et les écrans n'avaient été repris
que partiellement. Cette livraison applique la structure de la proposition
Essentiel aux parcours existants.

### 50.1 Téléphone des employés

L'en-tête blanc reprend la marque de l'entreprise et les initiales du
collaborateur. La bande du jour devient une vraie semaine de sept jours,
avec passage aux semaines et mois voisins. La carte distingue matin,
après-midi, total et état. Une barre fixe donne accès aux trois écrans
Aujourd'hui, Mon mois et Questions ; le mois conserve toutes ses journées,
ses totaux et ses actions de saisie.

La confirmation et la demande d'autorisation gardent leurs fonctions
existantes. Ni la navigation ni un changement de présentation ne modifient
une journée. Les statuts approuvés, en attente d'approbation et à confirmer
restent lisibles dans la carte, la semaine et le mois.

### 50.2 Back office et fiduciaire

Sur ordinateur, les cinq sections existantes prennent place dans une barre
latérale. La feuille de temps commence par la semaine, avec un sélecteur
Semaine / Mois et des indicateurs calculés sur la période affichée. La démo
reste consultable par le back office mais n'entre pas dans les indicateurs
d'équipe. La grille affiche les états dans des badges ; les heures
supplémentaires restent visibles sous le total individuel.

Jusqu'à 800 pixels, les feuilles se lisent dans des fiches par employé et le
menu devient dépliant. Examiner ouvre toujours la revue complète du mois,
désormais explicitement nommée dans la fenêtre. Les demandes de correction
et alertes de retard gardent leur périmètre existant. La fiduciaire conserve
ses restrictions et ses exports.

Le serveur charge les données par mois. Une semaine chevauchant deux mois
est donc présentée en deux segments, avec leurs dates exactes, pour ne pas
présenter les données du mois voisin comme absentes. Les flèches permettent
de consulter tous les segments sans sauter de journée.

Les icônes Tabler sous licence MIT sont intégrées au fichier ; aucune
bibliothèque supplémentaire n'est chargée sur le téléphone. La licence
est conservée dans `LICENSES/tabler-icons.txt`.

### 50.3 Vérification de la présentation

`tests/navigation-maquette.mjs` vérifie la structure et les vrais parcours :
les trois vues employé, les sept jours, le mois complet, la barre latérale,
le menu mobile, le choix de période, les restrictions fiduciaire et le
verrou d'une journée confirmée. Les anciens essais suivent la nouvelle
navigation. Les captures utilisent une marque locale fidèle à la maquette
et des pointages fictifs ; les appels réseau externes y sont bloqués.

Les essais supplémentaires aux largeurs 320, 800 et 801 pixels ont révélé
puis vérifié la correction d’un libellé accessible qui élargissait la page
hors du tableau défilant. Les frontières de mois et le titre de la revue
mensuelle sont également vérifiés.

Les quatorze essais navigateur passent, y compris le circuit complet de
confirmation, demande de correction et nouvelle approbation. Les scripts
intégrés passent le contrôle de syntaxe sans identifiant manquant ni fonction
dupliquée. Les captures employé et back office ont été relues visuellement
sur téléphone et ordinateur. La vérification de publication doit comparer la page servie
au fichier généré, puis recharger la session réelle pour constater le nouveau
menu et la vue hebdomadaire.

### 50.4 Traccar reste une intégration à construire

L'API Traccar peut fournir à Horaires les positions déjà reçues d'un
collecteur. Elle ne relève pas elle-même la position d'un téléphone à partir
de son lien personnel. Le navigateur permet des relevés ponctuels ou des
mises à jour quand la page est visible et active ; pour travailler écran
verrouillé, il faut un collecteur mobile tel que Traccar Client, avec ses
permissions système. Cette livraison n'active aucun suivi de position.

## 51. Back office compact (11 septembre 2026)

À la demande du propriétaire, suppression des encarts « À examiner sur cette
période », « Saisies en attente » et de la frise des trois étapes sur la vue
équipe. Les demandes de correction et les statuts des journées restent accessibles.
La vue ordinateur réduit les espaces de l'en-tête, des indicateurs et du tableau.
La semaine des trois techniciens tient sans défilement vertical à 1280×720,
1366×768 et 1440×900 dans les essais locaux. Les historiques longs et le tableau
mensuel conservent leur défilement pour ne pas masquer les données.

## 52. Demander des explications avant approbation (11 septembre 2026)

Dans « Examiner », toute journée non approuvée avec des heures supplémentaires
présente une action explicite pour demander des explications, même si une
remarque existe déjà. La même action apparaît dans la fenêtre de la journée.
Elle réutilise le message rattaché au jour et montre le texte avant l'envoi.
L'employé répond dans Questions ; aucun horaire n'est approuvé, enregistré ou
déverrouillé par cette action. Une question antérieure reste signalée et une
demande complémentaire reste possible. Le destinataire est capturé à l'ouverture
de la journée pour éviter de dépendre du dernier employé examiné.

## 53. Approbation partielle (15 septembre 2026)

Après validation de l’aperçu, publication autorisée par le propriétaire. Le back
office décide de la durée approuvée, à la minute près, avec refus du solde et
motif facultatif. Les heures saisies restent conservées, la journée est traitée
et verrouillée, et les deux durées sont visibles côté employé et dans l’export.
Une version de ligne évite d’écraser une décision concurrente. Les refus sont
journalisés ; une approbation mensuelle ne les efface pas.

La migration ajoute seulement des champs et fonctions : aucune réécriture des
journées existantes. Une empreinte vérifiée dans la transaction impose cette
conservation. En production : 201 journées, 88 approuvées, empreinte identique
après migration et tests synthétiques annulés. La suite d’écran, les calculs
et les scénarios SQL sont validés. Voir docs-techniques/approbation-partielle.md.

## 54. Retrait de la simulation (18 septembre 2026)

À la demande du propriétaire, désactivation du compte demo et expiration de
ses sessions uniquement (scripts/retirer-demonstration.sql). Les données
synthétiques restent archivées sans accès, les vrais comptes et horaires
restent intacts. La fiche et le bouton d’ouverture de simulation sont retirés
du back office. Le test d’aperçu vérifie désormais cette absence.

## 21 septembre 2026 — contrôle direct du back office et zéro heure

Le BO peut saisir un jour puis décider (y compris un refus partiel) sans confirmation employé préalable. Après enregistrement, la fiche reste ouverte sur le contrôle. Les verrous des employés, demandes en attente, versions de décision et journaux restent actifs. Deux boutons explicites effacent ensemble début et fin du matin ou de l’après-midi ; une journée à zéro reste enregistrée et peut être approuvée. La migration ne modifie aucun pointage existant et vérifie leur empreinte dans sa transaction. Régressions : circuit mobile, approbation directe, zéro heure et SQL sur comptes synthétiques annulés.

## 7 octobre 2026 — export fidèle aux heures supplémentaires affichées

L’audit des exports de Steve révèle deux calculs distincts : `heuresSupJour`
affiche le dépassement de la journée type de 8 h, tandis que l’export utilisait
l’écart contractuel à 42 h/semaine sous le même libellé « Heures en + ».
À la demande du propriétaire, l’export appelle désormais `heuresSupJour` et
nomme ce total « Heures sup saisies (application) ». Le solde contractuel reste
distinct et n’est pas la différence des colonnes de dépassement et de déficit.
Le crédit férié est compensé par le dû de la même journée : un férié sans
travail ne produit plus 8 h fictives. Le détail exporté comprend l’état du
contrôle et les durées approuvées/refusées sans assimiler une saisie à une
approbation. Aucun pointage ni aucune décision de contrôle n’est modifié.

Régression sur les fichiers fournis, du 20 août au 20 septembre inclus :
217h15 travaillées sur 22 journées approuvées ; 50h15 de dépassements affichés
et exportés ; solde contractuel distinct de 41h15. Tests de lundi, férié
travaillé/non travaillé, samedi, refus partiel et attente dans
`tests/export-coherent.mjs`. Les anciennes copies Excel doivent être réexportées.

### Vérification renforcée du 7 octobre 2026

Le propriétaire demande une correspondance exacte de l’export avec les saisies,
affichages et décisions. Le solde utilise maintenant `bilanContractuelJour`
dans les deux parcours, avec la même date de Genève (`S.auj`). L’export est
refusé pendant un chargement incomplet ou si le mois/les données changent
pendant le chargement du module Excel. Les totaux d’approbation sont bornés
aux dates exportées et partagés entre détail et récapitulatif. Une saisie à
zéro apparaît explicitement comme 0:00 ; une absence de saisie reste vide.
Le titre explicatif du solde de l’écran indique correctement la base 42 h.

Validation : 561 journées sur 21 combinaisons mois/branche (3 branches),
comparaison des heures saisies, sup, soldes, approbations et refus ; parcours
complet `exporterExcel` avec chargement concurrent, sélection de démonstration,
pointage hors période, refus partiel/total et attente. Un vrai XLSX produit
avec le module CDN de l’application a aussi été relu avec openpyxl : même
récapitulatif, détail et décisions (jeu fictif : 50:05 saisies, 19:01 approuvées,
11:02 refusées). Les fichiers réels de Steve conservent 50h15 de dépassements
et 217h15 travaillées approuvées pour la période 20 août–20 septembre.

La date de validation du relevé est désormais la dernière approbation effective,
et non celle de la dernière journée du mois. Ce cas a son assertion dédiée.

## 2026-10-12 — Pointage réel sur téléphone, corrections et export

Le propriétaire a autorisé la mise en production, puis précisé « pour tout le
monde » : activation de Sami, Steve et Alen. Le mode privé des maquettes n'est
plus le périmètre demandé. Les liens personnels et les anciennes feuilles sont
conservés. Une journée déjà saisie manuellement reste dans son circuit existant ;
le nouveau pointage commence à la prochaine journée vide.

Le rond propose début, pause ou reprise selon l'état enregistré. « Terminer ma
journée » est un geste distinct avec confirmation : l'heure seule ne permet pas
de deviner si un arrêt est une pause ou la fin. Le reçu est obligatoire avant
confirmation visuelle. Le serveur horodate en UTC ; affichage Europe/Zurich,
secondes conservées, bornes à la minute pour les totaux habituels. Les minutes
réelles sont découpées en plages locales pour conserver durée et majorations
même lors d'un changement d'heure. Aucun arrondi au quart d'heure.

Chaque requête possède un UUID conservé pendant une erreur réseau, un verrou
transactionnel par technicien et une version attendue. Un double clic reste une
seule action ; un reçu perdu peut être revérifié sans recréer le pointage. Sans
réseau, aucune heure n'est présentée comme enregistrée. Les journées doivent
être terminées sur leur date suisse ; une fin oubliée, notamment après minuit,
se régularise par une correction de la journée complète.

Les propositions de correction conservent l'avant, les heures proposées, le
motif, l'auteur et l'horodatage. Seul l'administrateur accepte/refuse. Une
acceptation invalide l'ancienne approbation des heures et exige un nouveau
contrôle. La version protège contre une correction devenue obsolète. Le journal
conserve début/pause/reprise/fin, demandes et décisions, connexions existantes,
ouvertures/retours de l'app et vues consultées déclarés par le navigateur.
Aucun suivi du téléphone hors application, aucune géolocalisation. La fiduciaire
consulte les heures effectives et exporte, sans accès au journal des corrections.

Le même jeu de plages alimente les totaux, heures sup, majorations et décisions.
Avant l'export, une RPC relit un instantané serveur ; une journée inachevée ou
une demande en attente bloque l'export. Le classeur conserve les colonnes
historiques, expose les plages pointées dans Remarque et ajoute « Détail des
pointages » avec chaque action, seconde, timestamp complet et version. Les
colonnes des deux anciennes demi-journées restent vides pour une journée pointée
plutôt que d'inventer deux plages à partir de plusieurs pauses.

Manifest et icônes installables sont publiés avec le HTML par le script de build.
Installation depuis Safari/Chrome, sans store ; pas de cache hors ligne des
heures ni de service worker servant une interface périmée. Un accès habituel
peut être redemandé dans l'app installée. Vérification navigateur mobile simulé
390×664, pas de test sur les appareils physiques des employés.

Vérification : suite de 18 scénarios existants/nouveau mobile sans échec, nouveau
scénario back-office réussi, puis les 6 scénarios affectés rejoués après les
derniers ajustements. XLSX réellement sérialisé/relu avec le module de production :
3 plages = 7h00, dont 6h40 approuvées + 20 minutes refusées. Scénarios PostgreSQL
sur copie du schéma dans un conteneur sans réseau, puis transaction annulée sur
la base réelle : doublons, versions, droits, pauses multiples, corrections,
refus/approbations, export et changements d'heure. Les 240 anciennes journées
ont gardé la même empreinte avant/après migration :
37bddb26d5121ee132c38c87f398ae36 (JSON des colonnes historiques, trié par id).
Aucun compte d'essai ni reçu/correction synthétique ne subsiste.

Audit Supabase : aucun helper `_` exécutable par anon. RLS sans policy et RPC
SECURITY DEFINER avec authentification interne sont les invariants du projet ;
leurs avis génériques restent attendus. Le search_path de `_emp_json` est fixé ;
les 9 avis résiduels concernent le schéma bastion non modifié.
Références des contrôles : https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable
et https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy.

### 2026-10-12 — Boutons cohérents et demande au responsable

À la demande du propriétaire, « Terminer ma journée » prend la même forme ronde
que début/pause/reprise, avec une icône stop et sa confirmation conservée.
Pendant le travail ou une pause, les deux actions explicitement nommées sont
côte à côte. Les doublons restent protégés par le même circuit serveur.

L'entrée « Corriger / ajouter un pointage oublié » disparaît. L'employé peut
uniquement modifier les heures des événements existants d'une journée terminée
via « Demander une correction », toujours soumise à validation. L'ajout/retrait
d'événements reste disponible dans l'éditeur du back-office. « Faire une
demande » ouvre un message daté au responsable, enregistré par la RPC
message_ecrire dans Questions : cette action ne crée ni ne modifie d'heures.
Le formulaire rappelle que tout début, pause, reprise et fin doit être pointé
au moment exact. Si l'envoi n'est pas confirmé, il invite à vérifier Questions
avant de réessayer. Aucune notification externe n'est envoyée par cette livraison.

### 2026-10-13 — Saisie directe du back-office

Le responsable ne passe plus par une demande : « Modifier les heures » puis
« Enregistrer les heures », avec note facultative, y compris sur une journée
incomplète ou déjà validée. Ajout/retrait d'événements possible. La validation
reste une action explicite après enregistrement ; une nouvelle modification
annule l'ancienne décision pour éviter une approbation sur des heures périmées.

La RPC admin_pointage_enregistrer contrôle le rôle côté serveur et réutilise
les contrôles chronologiques, le fuseau Zurich, le verrou par employé et les
versions. En une transaction, elle traite les demandes en attente comme
remplacées, puis enregistre et accepte la correction administrative. En cas
d'erreur, aucune demande n'est perdue. Une requête rejouée ne réécrit pas les
heures. L'avant/après, l'auteur et les horodatages restent dans l'historique.
La fiduciaire reste en lecture et l'employé conserve le circuit de demande.

Essai SQL dans une transaction annulée : journée incomplète, 480 minutes,
validation puis recorrection à 450 minutes, nouvelle validation, export UTC
avec secondes, rejeu, accès technicien/compta refusé, version périmée, atomicité
avec demande en attente et attribution du journal. Essai navigateur ajouté au
parcours de back-office pour compléter puis modifier après validation.

### 2026-10-13 — Journal centré sur les actions importantes

Suppression des icônes dans les lignes. Les quatre pointages réels (début,
pause, reprise, fin) sont en gras sur fond vert discret ; les autres actions
principales restent visibles, notamment les corrections, validations, messages,
exports et échecs de connexion. Une action inconnue reste visible par défaut.
Les connexions réussies, ouvertures, retours, consultations, lectures et rappels
automatiques sont repliés par personne et journée, avec compte et plage horaire.
Un clic affiche toutes les lignes originales. Aucun événement n'est supprimé
ni modifié en base. Au sein d'un jour, les actions principales précèdent les
groupes secondaires ; leur ordre serveur est conservé. La limite existante de
400 événements est signalée lorsqu'elle est atteinte.

Tests navigateur : accentuation, absence d'icônes, regroupement séparé par
personne et jour, ouverture/repli, conservation des heures, échappement des noms
et absence de débordement sur téléphone ; avant/après des corrections conservé.

### 2026-10-13 — Formulaire habituel pour le back-office

L'ouverture d'une journée pointée par l'administrateur utilise maintenant le
formulaire matin/après-midi habituel, avec préremplissage depuis les événements,
remarque, enregistrement puis décision. Les secondes des bornes inchangées sont
conservées. L'employé et la fiduciaire gardent leur parcours précédent. Une plage
incomplète doit être complétée avant enregistrement/validation. Si plus de deux
plages existent, aucun aplatissement automatique : un avertissement invite à
saisir explicitement les plages retenues, l'historique détaillé reste accessible.
Les menus de statut restent Présence pour une journée pointée ; les journées
manuelles conservent tous leurs statuts. Les événements ne sont pas supprimés.

La RPC admin_formulaire_pointage réutilise la correction administrative atomique
et ajoute la remarque, avec contrôle admin, verrou, version et idempotence.
Les reçus et anciennes versions sont conservés. Aucune conversion destructive
vers le modèle manuel, ni changement de _save_jour ou des règles technicien.
Les rappels de justification d'heures supplémentaires ne s'adressent plus au BO.

Tests SQL annulés : permissions, remarque exportée, événements conservés, rejeu
sans réécriture, requête altérée refusée. Tests navigateur : préremplissage,
secondes inchangées, nouveau total, validation, recorrection et journée ouverte.

### 2026-10-13 — Corriger sans interrompre le pointage du technicien

Une correction administrative peut désormais porter sur une journée encore au
travail ou en pause. Le formulaire ne modifie que les heures déjà pointées ;
les champs des événements futurs et les raccourcis de remplissage sont désactivés.
Il conserve exactement les actions existantes et leur ordre. La RPC du formulaire
refuse toute modification implicite de l'état ou du nombre d'événements pendant
une journée ouverte. Le circuit employé garde l'exigence d'une journée terminée
pour proposer une correction. Les événements corrigés restent des pointages,
pas une feuille manuelle. Le rond technicien conserve donc ses actions normales.

Essai SQL transactionnel annulé : corriger début, pointer pause, corriger pause,
pointer reprise, corriger reprise, pointer fin. Vérification du maintien de
l'état, du rejet d'une clôture implicite, du rejeu idempotent, de la version
périmée et des trois historiques administrateur. Essai navigateur : seul le
pointage existant est envoyé quand un début de journée est corrigé.
Le technicien peut aussi garder l'application ouverte pendant la correction :
si son appui rencontre une version périmée mais que l'état et la liste des actions
sont inchangés, le client recharge la version et réessaie une seule fois avec le
même identifiant de reçu. Aucun rejeu automatique si un autre appareil a ajouté
un pointage. Le test mobile combine cette correction concurrente avec une réponse
réseau perdue et vérifie qu'une seule pause est enregistrée.

### 2026-10-13 — Confirmations simples aux pointages inhabituels

Avant le premier début de journée uniquement, si l'horloge serveur extrapolée
est avant 08:00 en Europe/Zurich, demander : « Il est avant 8h00. Tu commences
bien à travailler maintenant ? ». À 08:00 pile et après, aucune question.

Lors d'une reprise moins de 60 secondes après un début de pause, demander :
« Tu reprends déjà ? Ta pause a duré moins d’une minute. Confirme que tu reprends
bien le travail maintenant. ». Ce seuil vise deux appuis successifs ; aucune
heure de pause obligatoire, aucune durée imposée ou déduite automatiquement.
Une minute ou plus, même l'après-midi, suit le parcours habituel. La confirmation
existante de fin de journée reste inchangée. Annuler ne crée aucun événement.

Les questions interviennent avant la création de la requête ; un rejeu réseau
déjà confirmé ne redemande rien et conserve le même reçu. Les vrais horodatages
et durées restent calculés comme avant, sans transformer une pause courte en zéro.
Tests : acceptation/refus, seuil 08:00 suisse été/hiver sur navigateur américain,
seuil de 60 secondes, pause décalée, double clic et réponse réseau perdue.

### 2026-10-13 — Confirmation de reprise avant une heure de pause

Le propriétaire valide le seuil strict de 60 minutes (remplace celui d'une
minute). Question exacte : « Ta pause a duré moins d’une heure. Tu reprends bien
le travail maintenant ? ». Dialogue avec « Oui, je reprends » et « Non, je reste
en pause ». Non ou Échap n'enregistre rien. À une heure pile, aucune confirmation.
Le dialogue empêche les doubles appuis et se ferme en cas de changement de session.
Les pauses restent libres, aucune heure n'est déduite automatiquement. La question
avant 8h00 et la reprise après perte réseau restent inchangées.

### 2026-10-13 — Compléter une journée passée restée en pause

Le back-office ne pouvait pas corriger le lundi 12 octobre : les deux événements
réels, début à 21:11:04 et pause à 21:11:56, laissaient la journée en pause. La
protection destinée au pointage du jour bloquait aussi les champs manquants des
journées passées, côté formulaire et côté RPC. Le refus a été reproduit en SQL
avec une copie fictive de cette séquence, dans une transaction annulée.

La protection de continuation ne s'applique désormais qu'à la journée actuelle
(date serveur Europe/Zurich). Pour un jour passé, le bureau peut compléter ou
remplacer les plages matin/après-midi, enregistrer une journée terminée, valider
puis corriger à nouveau. Un message indique qu'il faut compléter la journée.
Les secondes sont conservées par champ, y compris quand une pause devient la fin
sans changer l'heure affichée. Les événements d'origine et l'attribution des
corrections restent dans l'historique. Aucune heure réelle n'est remplacée par
les valeurs des essais.

La migration a été créée par la CLI puis classée après 20261013123000, dont
l'horodatage de classement dépasse l'heure effective de création. Cela évite
qu'un rejeu complet rétablisse par erreur l'ancienne restriction.

Contrôles SQL transactionnels : cas bloqué puis 8h, validation, recorrection à
7h30, matin seul, export, origine conservée, droits admin uniquement, conflits,
ordre des heures, idempotence et journal. Les scénarios de correction en cours
et de continuation début/pause/reprise/fin restent valides. Les essais navigateur
couvrent aussi les quatre champs, le total, les secondes, la saisie incomplète
et l'écran mobile.

Vérification finale : les 21 scénarios navigateur sont passés (le nouveau test a
été rejoué après ajout de l'acceptation du dialogue natif de validation dans son
harnais). Migration appliquée, quatre suites SQL rejouées avec rollback ; les
245 journées réelles ont conservé la même empreinte avant/après. Aucun compte
d'essai n'est conservé. IDs DOM, fonctions en double, syntaxe JavaScript et diff
vérifiés. Les avertissements Supabase concernent le modèle RPC authentifié
existant et le prototype bastion hors périmètre ; aucun nouveau droit ajouté.

### 2026-10-13 — Journée continue sans pause de midi

Une saisie 08:00–12:00 puis 12:00–20:30 créait une pause et une reprise à la même
heure ; l'analyse chronologique stricte les rejetait. Le formulaire administratif
fusionne désormais les deux plages jointives en début/fin, sans modifier le
calcul des durées ni affaiblir le contrôle SQL des chevauchements. Après
rechargement, une seule plage 08:00–20:30 représente les 12h30 continues.
Une vraie pause de quelques secondes déjà enregistrée et laissée inchangée est
conservée, même si ses deux bornes affichent la même minute.

Régression reproduite avant correction. Trois suites navigateur passent :
correction des journées passées, formulaire administratif et back-office pointage.
SQL avec rollback : 750 minutes, validation, export sans pause inventée,
chevauchement refusé sans modification. Aucune heure de Sami n'a été changée.

### 2026-10-13 — Bilan d'un collaborateur sur une période libre, back-office uniquement

Le propriétaire a validé l'aperçu « Dans la fiche » et demandé les deux résultats :
dépassements journaliers et solde de la période. Un bloc en haut de la fiche permet
le choix du collaborateur, de la date de début et de fin incluses. Le détail par
jour s'ouvre au besoin ; la revue du mois et ses actions restent accessibles en
dessous. Le bilan ne remplace pas les données mensuelles en mémoire et ne change
pas le mois de la grille.

Les calculs réutilisent heuresSupJour et bilanContractuelJour, donc les mêmes
règles que l'export et la revue mensuelle (dépassements de la journée type et
solde contractuel de 42h/semaine distincts). Absences payées et jours fériés sont
neutralisés selon la règle existante. Les dates futures sont exclues ; les jours
manquants, pointages ouverts et journées non approuvées signalent un résultat
provisoire. Les totaux portent sur les heures saisies : les heures refusées sont
explicitement signalées et ne sont pas implicitement retranchées.

La RPC admin_bilan_periode lit uniquement le collaborateur et la période demandés,
sans modifier les pointages. Contrôle _auth puis rôle admin côté serveur ; refus
pour employé, fiduciaire, session invalide, cible inconnue ou compte démo. Aucun
grant de table, nouvelle policy ou helper public n'est ajouté. Le chargement
protège contre les réponses périmées lors d'un changement de personne, de dates
ou de session ; une erreur masque les anciens totaux et permet de réessayer.

Essais ajoutés : bornes inclusives août/septembre et décembre/janvier, comparaison
avec l'export, changement d'heure, année bissextile, fériés, absences, refus,
journées vides/ouvertes, dates invalides/futures. Interface : sélecteurs, détail,
concurrence, erreur réseau, grille mensuelle intacte, mobile et accès admin seul.
SQL dans une transaction annulée : restriction des rôles, bornes et cible,
lecture sans écriture, compte démo exclu et révocation des droits implicites.

Validation : 23 scénarios vérifiés, dont le circuit d'approbation rejoué après
correction d'une attente du test (la fermeture du formulaire précède le retour
des données rechargées). Aucun changement fonctionnel du circuit de confirmation.
Les calculs passent aussi avec TZ=America/Los_Angeles. Migration appliquée puis
scénario SQL rejoué avec rollback : 245 pointages et empreinte identique avant/
après. Les avertissements de sécurité existants ont été examinés ; la nouvelle
RPC suit le même modèle de session applicative et refuse les autres rôles.

## 2026-10-14 — Pointer un événement isolé depuis le back-office

Demande : régulariser un oubli sans obliger le responsable à remplir une journée
complète et laisser le technicien continuer ses pointages normalement.
Dans la fenêtre d'une journée vide ou en cours, le bouton « Pointer pour le
technicien » ouvre une saisie d'un seul événement. Les choix suivent l'état réel :
début ; pause ou fin ; reprise ou fin. L'heure habituelle du collaborateur est
proposée et reste modifiable. Une explication annonce l'action suivante possible.
Seul le back-office voit et utilise ce formulaire.

RPC admin_pointer : authentification et rôle admin, cible technicien avec pointage
activé, verrou par collaborateur, version obligatoire, date/heure non futures et
machine d'états commune au téléphone. Les événements antérieurs, leurs secondes
et leurs identifiants sont conservés. Une journée manuelle, terminée, approuvée
ou avec correction en attente reste dans son circuit de correction existant.
L'ajout passe par une correction immédiatement acceptée : avant/après et auteur
back-office restent traçables, sans attribuer l'ajout au technicien.

Le reçu est contrôlé avant la version : une réponse perdue peut être vérifiée
après un nouveau pointage du technicien sans écraser sa suite. Le formulaire
conserve la même requête et bloque sa modification pendant cette vérification.
En cas de version périmée, il demande d'actualiser, sans soumission automatique.
Aucun droit de table ou policy RLS ajouté. Les avis Supabase sur les RPC anon
SECURITY DEFINER correspondent au modèle de sessions applicatives existant ;
les tests confirment le refus des sessions absentes, employés et fiduciaires.
Les avis search_path du prototype bastion restent hors du périmètre.

Tests : séquence complète et fin depuis pause, reprise/pause réellement permises
au technicien après une saisie admin, heure choisie et secondes préservées,
concurrence, rejeu après continuation, réponse perdue, dates/heures invalides,
jour manuel, autre technicien intact, mobile et rôles. Les scénarios SQL utilisent
uniquement des comptes fictifs dans des transactions annulées.

Validation finale : 24 scénarios d'interface réussis ; scénario unitaire rejoué
après ajustement du champ horaire mobile. SQL étendu rejoué avec rollback et
absence de comptes d'essai persistants vérifiée. Contrôles syntaxe, identifiants,
fonctions dupliquées et diff sans anomalie.

## 2026-10-14 — Quatre étapes visibles et correction séparée

Clarification du propriétaire : voir les quatre étapes et modifier chacune
séparément, en conservant leur ordre logique. Le sélecteur masquant les étapes
suivantes est remplacé par quatre groupes permanents : début, pause, reprise,
fin. Chaque heure enregistrée possède son bouton Corriger ; chaque prochaine
action possible possède son bouton Enregistrer. Une étape encore impossible
reste visible, désactivée et expliquée. En cas de pauses multiples, chaque
événement reste modifiable dans son groupe et une nouvelle pause/reprise peut
être ajoutée sans perdre les anciennes. L'écran annonce le prochain bouton
que verra le technicien. Les corrections restent accessibles après la fin.

La nouvelle RPC admin_modifier_heure_pointage remplace uniquement le timestamp
à l'indice demandé, sous verrou et contrôle de version. Elle conserve les actions,
identifiants et autres timestamps à l'identique, ainsi que l'état de la journée.
La machine d'états existante contrôle la chronologie. Les reçus empêchent un
rejeu de supprimer la suite pointée par le technicien. Authentification admin,
cible et date sont contrôlées ; historique avant/après et auteur conservés.
Une correction d'une journée approuvée impose un nouveau contrôle, annoncé à
l'écran. Les droits de table et les politiques RLS restent inchangés.

Le téléphone visible se rafraîchit désormais toutes les 15 secondes lorsqu'il
est au repos : une intervention du bureau devient visible sans rechargement
manuel. Les lectures de fond ne remplacent pas l'écran lors d'une erreur réseau
et ne peuvent pas écraser une action en cours ; une nouvelle action invalide les
lectures antérieures. Les fenêtres de correction et demandes restent protégées.

Essais SQL annulés : modification isolée de chacune des quatre bornes, conservation
des autres événements et identifiants, reprise après intervention du bureau,
rejeu après pointage du technicien, refus des autres rôles, versions périmées et
heures incohérentes. Essais d'écran : quatre étapes toujours visibles, saisie et
correction individuelles, prochain bouton téléphone à chaque étape, téléphone
resté ouvert, réponse perdue, concurrence et largeur mobile.

## Reprise oubliée après la fin de journée — 14 octobre 2026

Le panneau ne proposait que les prochaines actions : une journée terminée avec
un début, une pause et une fin rendait la reprise manquante inaccessible. La ligne
Reprise peut désormais insérer cette heure entre la pause et la fin, en utilisant
admin_pointage_enregistrer, déjà déployée. Les autres événements sont repris
à l'identique et la journée reste terminée. Aucun changement de schéma ni de droits.
Le contrôle chronologique reste côté serveur ; le formulaire explique aussi
qu'une pause incorrecte doit être corrigée avant d'ajouter la reprise.
Le reçu de requête est conservé lors d'une réponse perdue et un conflit de version
propose de recharger. Le test SQL reprise_manquante_terminee.sql annule toutes
ses écritures. Le cas réel de Sami du 14 octobre a aussi été essayé dans une
transaction annulée : ajout valide, heure invalide, version périmée, rejeu et
conservation exacte des autres pointages. Aucune heure réelle n'a été changée.


## 2026-10-20 — Revue guidée du back-office, mobile (préparée, non publiée)

Aperçu « Contrôle guidé » validé par le propriétaire, avec exigence d’utilisation
sur téléphone. Les journées pointées ouvrent directement leurs quatre étapes.
Navigation jour précédent/suivant dans le mois sélectionné ; aucun passage futur.
Les questions libres réutilisent `message_ecrire`, avec employé, date et mois
exacts. Les brouillons restent disponibles lors de la navigation dans la session.
Aucune migration ni réécriture de données ; les RPC de correction isolée, versions,
requêtes idempotentes et journal d’origine sont conservés.

La durée de validation s’affiche en heures/minutes. Le bouton principal valide
la journée ; la validation partielle et le refus restent sous une option dédiée.
Les changements d’heure non enregistrés empêchent une validation et demandent
confirmation avant navigation. Un pointage dont la réponse réseau est perdue doit
être vérifié avec la même requête avant de quitter.

Le bilan par période ajoute une évolution hebdomadaire, les dépassements retenus,
à examiner et non retenus, leur part des heures réalisées et l’équivalent en jours
de huit heures. Le graphique montre les douze dernières semaines de la période ;
les totaux couvrent toute la période. Seules des semaines complètes, terminées et
sans données manquantes/incomplètes servent à la comparaison et à la moyenne.
Le solde contractuel, les majorations et les paiements/récupérations ne sont pas
assimilés aux dépassements journaliers. Les heures retenues sont la partie de la
durée approuvée au-delà de la base journalière.

Essais dédiés : `tests/revue-guidee-mobile.mjs` (320, 390, 768 et 1280 px ; question
sans changement de pointage, brouillon, navigation, garde de correction, validation
totale et partielle, anciennes journées manuelles). Publication en attente d’un
accord explicite, selon la convention du projet.

Vérification locale terminée : les 25 fichiers d’essais passent après les reprises
ciblées des parcours adaptés. Syntaxe JavaScript, identifiants DOM, doublons de
fonctions, génération de `docs/index.html` et `git diff --check` validés. Chrome
avec données simulées, sans écriture en production ; aucune migration SQL.


## Export des jours validés d’un mois incomplet — 22 octobre 2026

À la demande du propriétaire, l’export Excel porte sur les journées approuvées, terminées et sans correction en attente. La nouvelle fonction `pointage_exporter_valides` conserve les contrôles admin/compta et exclut les comptes démo et les dates futures. L’ancienne fonction reste disponible pour les anciennes pages.

Chaque collaborateur est calculé sur ses seuls jours exportés ; les autres dates ne créent pas de déficit. Le récapitulatif, les décisions et les événements utilisent le même instantané, sans remplacer les pointages affichés. Le titre et le nom du fichier précisent le périmètre partiel. Une sélection sans journée validée affiche un message sans télécharger de fichier.

Validation : test navigateur `export-jours-valides.mjs` (mois incomplet, totaux, refus, détails, absence de données, fiduciaire et mobile), contrôles JavaScript et test SQL sur octobre réel dans une transaction annulée (résultat conforme, accès sans session et technicien refusés). Les changements locaux antérieurs de calcul et de revue ne sont pas inclus dans cette publication.


## 2026-11-02 — Éditeur unique du back-office et traitement des questions

À la demande du propriétaire, les pointages sont directement modifiables dans un seul éditeur, en tête de la revue. Les boutons de sauvegarde par heure et le second accès « Plusieurs pauses / correction complète » disparaissent du parcours ; ajout et retrait de pointages restent dans cet éditeur, y compris pour plusieurs pauses. Enregistrement sans validation et validation sont regroupés, explicitement distincts. Une modification non enregistrée bloque la validation. La saisie manuelle alternative ne reste accessible que pour une journée sans événement (absence). Les droits employés et comptabilité restent inchangés.

Tests : revue mobile, corrections groupées, plusieurs pauses, réessai idempotent après perte réseau, conflit de version, validation totale/partielle et absence de contrôles d’édition pour la comptabilité. Le test mobile employé fixe désormais son horloge au jour des données simulées pour fonctionner indépendamment du mois réel.

Questions : deux régularisations de Steve (29 et 30 octobre) traitées via les fonctions métier et confirmées dans le fil ; une précision demandée à Sami sur le 23 octobre. Aucune validation de journée effectuée automatiquement. Une automation Codex horaire « Traiter les demandes de pointage » poursuit ce travail dans le chat du 2 novembre : corriger les demandes explicites, questionner les ambiguïtés, vérifier les écritures, ne pas envoyer de doublons et laisser les décisions de validation/absence/rémunération au back-office.

## 2026-11-04 — Flèches de navigation stables

Demande : conserver la position des flèches après chaque clic, quelle que soit
la longueur du mois, de la semaine ou de la journée, sur ordinateur et mobile.
Les navigations mois/semaine utilisent des colonnes fixes de 44 px et une zone
centrale indépendante du texte ; les barres du bureau partagent une largeur de
280 px, limitée à la largeur disponible. Les fenêtres de revue gardent leur
hauteur. Dans les anciennes journées, les flèches précèdent l’en-tête dont les
mentions de jours fériés peuvent ajouter des lignes. Aucune donnée modifiée.
Vérifications : coordonnées des deux boutons après clics répétés, trois rôles,
320/390/768/1280/1440 px ; revue de journées remplies/vides et jours fériés.
Aperçus locaux préparés ; publication distante non effectuée à ce stade.

## 2026-11-04 — Absences depuis les journées pointées

Demande : saisir une absence pour une journée entière, le matin ou l’après-midi.
Les motifs existants sont réutilisés : vacances/congé, maladie, accident, jour
férié, armée/PC, formation, congé non payé, autre absence justifiée. Le bureau
accède désormais au formulaire même si des pointages existent. Les statuts de
chaque moitié restent ajustables ; seules les heures des moitiés travaillées
sont conservées lors d’une saisie explicite d’absence. Un avertissement confirme
le remplacement éventuel de pointages, dont les originaux restent au journal.
Le bloc Questions est replié dans la zone défilante, afin de laisser le formulaire
atteignable à 390 × 664. Le libellé d’absence est aussi visible côté technicien.

Une nouvelle RPC admin_enregistrer_absence est préparée avec contrôle du rôle,
verrou par employé, version complète de la journée et reçu idempotent. Elle ne
traite pas automatiquement les demandes de correction en attente. Une journée
entièrement absente est terminée à zéro heure ; une demi-journée planifiée sans
pointage reste ouverte pour que le technicien pointe la moitié travaillée.
Les anciennes validations sont remises à zéro après modification, comme pour
une correction d’heures. Aucun calcul contractuel ni taux n’est modifié ici.

Validation locale : PostgreSQL 16 reconstruit à partir des migrations (sans
pg_cron ni le changement 8h24 resté hors périmètre), transaction de tests annulée,
parcours Playwright simulé avec/sans pointages, conservation des secondes,
absence future, conflit et écrans 320–1280 px. Migration non appliquée au projet
distant ; interface non publiée. Aperçus préparés pour validation visuelle.

## 2026-12-29 — Retrait des accès et contrôles des feuilles de temps

### Spécifier

Deux rôles restent utilisables, employé et administrateur. Un départ désactive
le compte et préserve les feuilles, le journal et les messages. Les changements
individuels restent hors dépôt. La migration de retrait du rôle comptable ferme
sa fonction de lecture, refuse les anciens jetons et empêche la création ou la
conversion vers ce rôle. Les fonctions de connexion et les liens restent identiques.

### Superviser

Le bureau compte les techniciens actifs. Il peut afficher les feuilles archivées
de la période et repérer les journées à contrôler, sans fausse alerte sur les jours
vides. Les exports historiques restent possibles. Les comptes désactivés n’ont
plus de lien dans les données envoyées au navigateur. Une réactivation explicite
rendrait le lien personnel existant utilisable.

Les nouveaux techniciens utilisent le lien personnel. Le PIN désactivé n’est plus
demandé lors de leur création. Le formulaire du bureau accepte désormais les dix
chiffres déjà prévus côté serveur. La fiche charge la branche CCT enregistrée.
Le calcul contractuel ne change pas.

Les brouillons du bureau restent en mémoire dans la page, séparés par destinataire
et par mois. Les réponses tardives du journal et des fils sont ignorées. Les heures
et remarques non approuvées restent masquées. Après déblocage d’une saisie manuelle,
le technicien ressaisit sa journée complète. Une journée pointée suit son circuit
de correction habituel.

### Inspecter

Construire avec python3 scripts/publier_page.py avant npm test. Le script calcule
l’empreinte du JavaScript après insertion de la configuration publique. Si le
module Excel change, comparer les octets du paquet et du CDN, mettre à jour son
empreinte et la source autorisée, puis tester avec HORAIRES_MODULE_XLSX.
L’essai acces-archives.mjs intercepte le réseau, ouvre la page compilée et vérifie
les liens fictifs, les archives, les messages et la déconnexion. Le scénario
retrait_acces.sql est réservé à une base de test vide. Les scénarios de saisie
manuelle utilisent explicitement des comptes sans pointage temps réel.

Les routines SQL exposées intentionnellement continuent de nécessiter un
contrôle de rôle et de session. Les anciens scénarios de consultation comptable
sont historiques. Ne pas rétablir cet accès pour les faire fonctionner.

## 29 décembre 2026 — Consultation et supervision

L’analyse des trajets reste extérieure à cette application. Les feuilles disponibles comportent des plages de travail, événements et notes, sans classification GPS fiable des arrêts. L’écran décrit donc les interruptions sans transformer automatiquement un arrêt en repas. Il donne la priorité aux demandes, aux feuilles incomplètes et aux heures supplémentaires. La question datée utilise le fil existant. La validation reste explicite dans l’inspecteur, séparée de la sauvegarde. Les vues d’équipe, le paramétrage des horaires, le journal et les exports restent disponibles.

L’accueil employé affiche le cumul net validé et les dernières feuilles. Le calendrier et les messages donnent accès au détail, toujours en consultation. La migration consultation_heures révoque l’ancien pointage, réserve les changements au rôle admin et limite les données provisoires au jour et au statut. Les liens, les sessions, les historiques et les identifiants n’ont pas été modifiés. Le bureau conserve ses outils de correction et la prise en charge des anciennes demandes. Ne pas remettre en service un client qui demande à l’employé de pointer.

Quatre pictogrammes Bootstrap Icons 1.13.1 sous licence MIT sont embarqués localement à côté des icônes Tabler. Aucun nouveau chargement externe. Les références de disposition sont Toggl Track et Deputy. Le test pointage-mobile utilise la page compilée et des réponses fictives, y compris une réponse ancienne contenant des horaires provisoires. Les tests SQL consultation_heures et retrait_acces utilisent une base locale vide.

### Consultation employé simplifiée

Deux entrées, « Mes heures » et « Mes échanges ». La liste reprend toutes les feuilles réellement présentes dans le mois, sans créer de ligne pour les journées absentes. Le calendrier permet de signaler également un oubli. Les plages validées et le total retenu sont visibles directement. Les deux actions, demande de modification et question, envoient un message daté au bureau qui reste seul habilité à changer les heures. Brouillons de questions distincts par mois, effacés à la fermeture de session. Pas de changement de base ni de lien.

### 29 décembre 2026 — Tableau de bord mensuel et contrôle des heures

Le bureau ouvre le mois en cours. Le calendrier sur sept colonnes reprend les feuilles chargées pour le mois. Les jours ouvrés passés sans feuille sont indiqués par un tiret, sans créer de saisie. Les cartes des employés totalisent uniquement les minutes approuvées, déduction faite des refus. Le tableau détaillé conserve le total saisi et l’accès aux journées vides. Les archives restent disponibles sur demande.

Un clic sur les heures ouvre la journée dans « Contrôle des heures ». Le volet se filtre par employé et par état. L’amplitude va du début de la première plage à la fin de la dernière. Les interruptions sont calculées entre les plages, indépendamment des refus. Un clic sur un numéro de jour ouvre la semaine et la chronologie des plages. Une semaine à cheval sur deux mois conserve le découpage par mois des feuilles existantes.

Le sélecteur propose le mois souhaité dans l’année affichée et les deux années voisines. « Ce mois » revient à la période courante selon la date du serveur. Sur téléphone, le bureau garde les fiches par employé. Aucun changement des liens, des droits, des données, de la validation ou de l’espace employé.

## 30 décembre 2026 — Confirmation depuis le contrôle

Le bureau peut valider le total affiché sans ouvrir la feuille. La confirmation reprend le nom, la date, la durée et les éventuelles heures supplémentaires. La même fonction admin_decider_heures contrôle la version de la journée. Les demandes en attente et pointages incomplets restent à traiter dans la feuille. Les champs d’absence se déplient à la demande pour laisser les horaires visibles.

## 30 décembre 2026 — Consultation employé

Le total du mois daté et les sous-totaux par semaine portent sur les heures validées du mois sélectionné. Les jours en vérification restent inaccessibles dans la liste et le calendrier. Les détails validés sont en lecture seule. Mes échanges centralise les questions. Aucun changement des accès ou de la base.

## 30 décembre 2026 — Liste employé unique

La liste mensuelle groupée par semaine remplace les fiches, le calendrier et les échanges côté employé. Les dates en vérification affichent seulement le statut. Les décisions partielles sont visibles dans la liste. La vue ne charge plus de messages. Le bureau conserve son historique. Aucune donnée supprimée.
