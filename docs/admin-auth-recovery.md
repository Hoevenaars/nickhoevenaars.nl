# Herstel van admin-login en IP-blokkade

Dit document beschrijft veilig herstel voor `/admin`, `/finance` en de admin-API’s van nickhoevenaars.nl.

## Wat er wordt geblokkeerd

- Na **3 mislukte loginpogingen binnen 15 minuten** wordt **alleen dat IP-adres** 60 minuten geblokkeerd.
- Het admin-account zelf wordt **nooit** globaal vergrendeld.
- Tijdens een blokkade gaat er **één** beveiligingsmail naar `nhoevenaars@gmail.com`.

Wachtwoorden blijven bij Supabase Auth. Deze site hasht of bewaart geen wachtwoorden.

## Als jij zelf buitengesloten bent

1. Wacht tot de blokkade afloopt (60 minuten). De mail noemt datum, tijd, IP-adres en het einde van de blokkade.
2. Log daarna opnieuw in via `/admin` of `/finance/login`. Die formulieren gaan naar `/api/auth/login`.
3. Werkt een ander netwerk (bijvoorbeeld mobiel internet) wel, dan is alleen het eerste IP geblokkeerd. Dat is bedoeld.

## Blokkade eerder opheffen

Doe dit alleen als jij de mislukte pogingen zelf veroorzaakte, of als je zeker weet dat het IP van jou is.

In de Supabase SQL-editor van het Fluweel-project:

```sql
update public.nh_auth_lockouts
   set lifted_at = now()
 where ip = 'HET.IP.ADRES.HIER'
   and lifted_at is null;
```

Vervang het IP-adres. Verwijder geen auditregels.

## Wachtwoord vergeten

1. Open het Fluweel-project in Supabase.
2. Ga naar Authentication → Users.
3. Stuur een reset of zet een nieuw wachtwoord voor het admin-account.
4. Log daarna in via `/api/auth/login` (het formulier op `/admin` of `/finance/login`).

Zet **Allow new users to sign up** uit. Alleen users in `public.nh_admins` krijgen toegang.

## Sessies intrekken

Bij een gestolen laptop of cookie:

```sql
update public.nh_auth_sessions
   set revoked_at = now()
 where revoked_at is null;
```

Log daarna opnieuw in. Trek in Supabase ook refresh tokens in via Authentication als dat nodig is.

## Migratie

De tabellen `nh_auth_attempts`, `nh_auth_lockouts`, `nh_auth_sessions` en `nh_auth_audit` staan in `supabase/migrations/20261224220000_nh_auth_lockout.sql`.

Pas die migratie toe in de SQL-editor **na** merge. Deze repository past productie niet zelf aan.

Zonder `SUPABASE_SERVICE_ROLE_KEY` kan de server loginpogingen niet vastleggen; inloggen faalt dan dicht.

## Wat je niet moet doen

- Het admin-account niet globaal blokkeren of verwijderen om een IP-blokkade te omzeilen.
- De service role key niet in de browser zetten.
- Geen extra gebruikers in `nh_admins` zetten zonder noodzaak.
