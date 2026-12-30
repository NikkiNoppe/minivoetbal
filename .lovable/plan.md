# Sportverzekering boeken met aantal spelers

## Wat je krijgt

Kies je in **Financieel detail → Kosten selecteren → Sportverzekering**, dan verschijnt een extra veld **Aantal spelers** met een voorstel. Je kunt dat aantal vrij aanpassen; het voorstel is nooit verplicht.

```text
Geselecteerde kosten:  Sportverzekering   € 10,00 per speler

Aantal spelers:  [ 15 ]
  Voorstel start seizoen:      15 spelers   (lijst bij de blokkering)
  Voorstel nieuw na winterstop: 2 spelers   (nieuw ingeschreven)

Totaal:  15 × € 10,00 = € 150,00
[ Toevoegen ]  [ Annuleren ]
```

- De twee voorstellen zijn aanklikbaar en vullen het aantal in.
- Heeft de ploeg dit seizoen nog geen sportverzekering geboekt, dan staat het voorstel "start seizoen" klaar. Is er al één geboekt, dan staat "nieuw na winterstop" klaar.
- Bij aantal 0 kan er niet geboekt worden.
- In de transactielijst staat de boeking als "Sportverzekering (15 × € 10,00)" met het totaalbedrag.
- Voor alle andere kosten en stortingen verandert er niets, ook niet aan het uitzicht.

## Hoe de voorstellen berekend worden

- **Start seizoen**: het aantal spelers op de lijst op het einde van de eerste blokkeringsperiode (Kuurne: 30 aug → 18 dec 2026). Tijdens de blokkering kan de lijst niet wijzigen, dus dit is het aantal van die periode.
- **Nieuw na winterstop**: spelers die ná die eerste blokkering bij de ploeg werden ingeschreven en er nu nog op staan. Uitschrijvingen tellen niet mee. Voorbeeld: 3 uit, 2 nieuw → voorstel 2.
- Een speler die van een andere ploeg in dezelfde competitie overkomt, telt niet als nieuw (betaalde al verzekering). Dit is een aanname; zeg het als je dat anders wilt.

## Wat ik in de gegevens vond

- De kost "Sportverzekering" (€ 10,00) bestaat alleen bij Kuurne; er is nog geen enkele boeking.
- De geschiedenis van in- en uitschrijvingen wordt bijgehouden sinds 18 dec 2026. Dat is precies het einde van de eerste Kuurnse blokkering, dus beide voorstellen zijn voor Kuurne correct te berekenen (363 spelers als beginstand, sindsdien 12 nieuwe inschrijvingen en 7 uitschrijvingen).
- Harelbeke heeft geen sportverzekering als kost; daar verandert niets. Voegt Harelbeke die later toe, dan werkt hetzelfde veld.

## Stappen

1. Rekenregel voor de twee voorstellen, met tests (o.a. "3 uit, 2 nieuw → 2" en "15 spelers × € 10 = € 150").
2. Spelersgeschiedenis van de ploeg ophalen wanneer Sportverzekering gekozen wordt.
3. Veld "Aantal spelers", de twee voorstellen en de totaalregel in het venster; boeken met aantal × tarief.
4. Aantal tonen in de transactielijst.
5. Tariefwijziging veilig maken (zie technisch).
6. Controleren in het voorbeeld bij een Kuurnse ploeg, op computer en gsm.

## Technische details

- Nieuwe pure functie `src/lib/insurance/suggestInsuranceCounts.ts`: invoer = roster-events van het team, huidige spelers, lock-periodes (`normalizePlayerListLockPeriods`), bestaande Sportverzekering-boekingen; uitvoer = `{ seasonStart, newSinceLock, preselected }`. Datums in UTC.
- Herkenning op kostnaam "Sportverzekering" (zelfde aanpak als de bestaande `cost_name_is_*`-controles), zodat het per organisatie werkt.
- Events lezen via de bestaande sessie-RPC voor de spelershistoriek indien die de events per team teruggeeft; anders een kleine read-only SECURITY DEFINER-RPC `get_team_roster_events_for_session` (admin, eigen organisatie, `SET search_path TO 'public'`).
- Boeken via het bestaande `costSettingsService.addTransaction` met `amount = aantal × tarief`; geen nieuwe tabel of kolom. `match_id` blijft leeg, dus de unieke index op wedstrijdkosten speelt niet.
- Risico gevonden: `manage_cost_settings_for_session` zet bij een tariefwijziging `team_costs.amount = nieuw tarief` voor alle boekingen van die kost. Een boeking van 15 × € 10 zou dan € 10 worden. Aanpassing in die functie: het veelvoud behouden (`nieuw tarief × round(amount / oud tarief)` wanneer het oude tarief > 0). Dit beschermt ook samengetelde kaartboetes.
- Aantal in de transactielijst wordt afgeleid uit bedrag ÷ tarief wanneer dat een geheel getal > 1 is.

## Optionele ideeën

- Een kolom "aantal" op de boeking zelf, zodat het aantal ook bij afwijkende bedragen exact bewaard blijft.
- Een overzicht voor alle ploegen tegelijk ("voorstel sportverzekering per ploeg") om in één keer te boeken.
