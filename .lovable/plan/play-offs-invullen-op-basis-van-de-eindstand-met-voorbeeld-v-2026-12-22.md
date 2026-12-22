# Play-offs invullen op basis van de eindstand, met voorbeeld vooraf

## Wat er nu is (nagekeken)

- Harelbeke heeft voor dit seizoen 128 open play-offmomenten klaarstaan: enkel speeldag, datum, uur en locatie, zonder ploegen of posities.
  - PO1 (top): 18 speeldagen x 4 wedstrijden = 72
  - PO2 (bottom): 14 speeldagen x 4 wedstrijden = 56
- Er zijn 17 ploegen. De bestaande verdeling geeft 9 ploegen in PO1 en 8 in PO2. Dat past exact op de open momenten: PO1 = 9 speeldagen per ronde (1 ploeg vrij per speeldag) x 2 rondes, PO2 = 7 speeldagen per ronde x 2 rondes.
- De speeldagen liggen afwisselend op maandag en dinsdag, in Harelbeke (Dageraad) en Bavikhove (Vlasschaard).
- Alle 17 ploegen hebben voorkeuren ingevuld: vooral een voorkeursdag (maandag of dinsdag), enkele ook een zaal of een uur.
- De reguliere competitie loopt tot 19 januari 2027; er zijn nog 24 wedstrijden zonder uitslag. De play-offs starten op 25 januari 2027.
- Op de beheerpagina van de play-offs staat nu enkel "Finaliseer Playoffs", en die knop vindt niets omdat de open momenten geen posities hebben. Er is dus geen enkele manier om ze in te vullen.
- Kuurne heeft geen play-offs en wordt niet geraakt.

## Wat je krijgt

Op de beheerpagina van de play-offs komt, zolang de momenten nog open staan, een blok "Play-offs invullen" met twee stappen.

```text
[ Open momenten ] -> [ Voorbeeld genereren ] -> [ Bevestigen en invullen ] -> [ Ingevuld ]
                          (niets opgeslagen)        (pas nu opgeslagen)
```

### Stap 1: Voorbeeld genereren

Er wordt niets opgeslagen. Het voorbeeld toont:

- De splitsing op basis van de huidige stand: welke 9 ploegen in PO1 en welke 8 in PO2, met hun positie.
- Per speeldag: datum, uur, locatie en welke ploegen tegen elkaar spelen, plus welke PO1-ploeg die speeldag vrij is.
- Per ploeg hoe vaak haar voorkeur gerespecteerd wordt (bv. "14 van 16 wedstrijden op voorkeursdag").
- Waarschuwingen:
  - als er nog reguliere wedstrijden zonder uitslag zijn (de stand kan dan nog wijzigen);
  - als ploegen rond de splitsing (positie 9 en 10) gelijk staan in punten;
  - als het aantal open momenten niet past op het aantal ploegen (dan kan er niet ingevuld worden).
- Een knop "Opnieuw genereren" om het voorbeeld te verversen na nieuwe uitslagen.

### Stap 2: Bevestigen en invullen

- Pas na bevestiging krijgen de open momenten hun ploegen en posities.
- Daarna verschijnen de wedstrijden op de publieke play-offpagina's en in de wedstrijdformulieren.
- "Terug naar open momenten" zet alles terug leeg, zolang er nog geen enkele play-offuitslag is ingevuld. Daarna kan opnieuw een voorbeeld gemaakt worden.

## Hoe de voorkeuren meetellen

1. Splitsing: positie 1-9 naar PO1, positie 10-17 naar PO2, volgens de stand van de reguliere competitie.
2. Binnen elke play-off speelt iedereen twee keer tegen elkaar (heen en terug, thuis/uit omgekeerd). De heenronde blijft volledig voor de terugronde.
3. Voorkeursdag: de volgorde van de speeldagen binnen een ronde wordt zo gekozen dat zoveel mogelijk ploegen op hun voorkeursdag spelen.
4. Voorkeur voor zaal en uur: binnen een speeldag worden de vier wedstrijden zo over de vier momenten verdeeld dat de voorkeuren het best passen.
5. Eerlijkheid: bij gelijke keuze krijgt de ploeg die tot dan toe het minst haar voorkeur kreeg voorrang.

Datum, uur en locatie van de open momenten zelf blijven ongewijzigd; enkel wie waar speelt wordt bepaald.

## Technische details

- Nieuwe pure functie `src/lib/playoffs/fillOpenPlayoffSlots.ts`:
  - invoer: stand (positie -> ploeg), open slots, ploegvoorkeuren;
  - groepeert slots per `playoff_type` + `speeldag`, chronologisch gesorteerd (UTC-methodes);
  - leidt het aantal rondes af uit aantal speeldagen / speeldagen per ronde en valideert dat elke speeldag genoeg slots heeft;
  - hergebruikt `playoffService.generatePlayoffRoundRobinMatches` voor de paringen en `splitPlayoffGroups` voor de splitsing;
  - wijst round-robin-speeldagen toe aan kalender-speeldagen binnen elke ronde (optimale toewijzing op dagvoorkeur), daarna per speeldag de beste van de maximaal 24 verdelingen over de slots (uur/zaal);
  - voorkeuren via `normalizeTeamsPreferences`; zaalnamen worden op trefwoord vergeleken (dageraad / vlasschaard), omdat de voorkeuren nu verschillende schrijfwijzen bevatten ("De Dageraad Harelbeke", "Dageraad - Harelbeke") tegenover "Harelbeke - Dageraad" in de slots;
  - uitvoer: lijst `{ match_id, home_position, away_position, home_team_id, away_team_id }`, vrije ploeg per speeldag, score per ploeg, waarschuwingen.
- `playoffService`: `previewFillOpenSlots()` (alleen lezen) en `applyFillOpenSlots(preview)` (schrijven), plus `resetToOpenSlots()` die ploegen en posities wist als geen enkele play-offwedstrijd een score heeft.
- Schrijven: eerste stap bij de bouw is nagaan of `update_match_for_session` (of `bulk_manage_matches_for_session`) `home_position` / `away_position` aanvaardt en of alles in één transactie kan. Zo niet: kleine migratie met een SECURITY DEFINER-functie (`SET search_path TO 'public'`) die alle 128 rijen in één keer bijwerkt, zodat een fout halverwege geen half ingevuld schema achterlaat.
- `AdminPlayoffPage.tsx`: nieuwe status "open" (play-offrijen zonder positie en zonder ploeg) naast none / concept / finalized. In die status: blok "Play-offs invullen" met het voorbeeld; de knop "Finaliseer Playoffs" wordt daar niet getoond. Na invullen is de status "finalized" (`is_playoff_finalized = true`).
- Het bestaande pad (concept op posities -> finaliseren) blijft ongewijzigd voor oudere seizoenen.
- Tests in `src/lib/playoffs/fillOpenPlayoffSlots.test.ts`:
  - 17 ploegen -> 9 in PO1, 8 in PO2;
  - elke paring komt precies twee keer voor, met omgekeerd thuis/uit;
  - geen ploeg speelt twee keer op dezelfde speeldag;
  - een ploeg met voorkeur "maandag" krijgt meer maandagen dan zonder voorkeur;
  - verkeerd aantal slots geeft een fout en geen toewijzing.
- Controle na de bouw: voorbeeld genereren op de beheerpagina van Harelbeke en nakijken dat er niets in de database wijzigt vóór bevestiging.

## Optionele ideeën

- Voorbeeld als bestand downloaden om naar de ploegen te sturen.
- Handmatig twee wedstrijden van plaats wisselen in het voorbeeld vóór bevestiging.
