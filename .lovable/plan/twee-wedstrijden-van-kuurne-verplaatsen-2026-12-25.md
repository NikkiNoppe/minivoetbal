# Twee wedstrijden van Kuurne verplaatsen

## Aanpassingen

Alleen deze twee wedstrijden van Kuurne (organisatie 2) verplaatsen:

| Wedstrijd | Huidig moment | Nieuw moment |
| --- | --- | --- |
| MVC Athletic – De Witte Geit | 18 januari 2027, 18:00 | 7 juni 2027, 18:00 |
| Vitesse Ampe – Icebears | 22 januari 2027, 20:00 | 7 juni 2027, 21:00 |

De huidige datum van Vitesse Ampe – Icebears is nagekeken en door jou bevestigd. Beide nieuwe tijdstippen zijn momenteel vrij in Kuurne.

## Uitvoering

1. Alleen de datum en het uur van deze twee bestaande wedstrijden aanpassen.
2. Ploegen, zaal, speeldag, uitslagen en alle andere gegevens behouden. Harelbeke blijft ongewijzigd.
3. Na opslaan de twee wedstrijden opnieuw uitlezen en de kalender van Kuurne controleren.

## Technische details

- Tabel: `public.matches`.
- Wedstrijd-ID's: `2343` en `2332`, beide met `organization_id = 2`.
- Nieuwe waarden voor `match_date`: respectievelijk `2027-06-07 18:00:00+00` en `2027-06-07 21:00:00+00`, volgens de bestaande UTC-opslagconventie van de wedstrijdkalender.
- Eén gerichte gegevenswijziging voor beide wedstrijden; geen wijzigingen aan code, vormgeving of tabelstructuur.
