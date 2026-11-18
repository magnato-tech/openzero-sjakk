# Plan 030: Bot som kompakt Float32 + metadata for seg

**Status:** Utkast 18.11.2026 (bare Float32), venter på godkjenning, ikke bygget
**Dato:** 18. november 2026
**Gjelder:** hvordan en frossen generasjon (bot) lagres i IndexedDB (`checkpoint_model_Mx`), lasting av botter, og `checkpointStore.ts`. Bygger på plan 029 (slank lagring). Ingen endring i selve nettverket, treningen eller spillestyrken.

## Bakgrunn

Nettverket regner allerede i Float32 (`mlpNetwork.ts`: `params: Float32Array`, 59 649 tall for 5×5-hjernen, større for 6M og 8M). Likevel lagres en bot i dag som en JavaScript-liste av tall (`weights.params: number[]`) sammen med alle metadatafeltene i samme objekt. Det gir 0,7 til 1,25 MB per bot, selv om selve vektene bare er 239 KB som Float32 (5×5).

Float32 → Float32 er **tapsfritt**. Vi bruker ikke Float16 (det rundet av tallene og kunne endret spillet).

## Ny lagring

### 1. Vekter som binær Float32
- Vektene lagres som en `Float32Array` (eller `ArrayBuffer`) i et eget objekt under nøkkelen `checkpoint_weights_<refId>`.
- Metadata (navn, generasjon, antall steg, ratinger, merkelapper, tidslogg fra plan 028, sjekksum, antall parametre og nettverksform) lagres som en liten tekstpost under den eksisterende `checkpoint_model_<refId>`, uten vektene (`weightsStorage: 'f32'`).
- Sjekksum (som i dag) regnes ut fra de samme tallene, slik at vi kan bekrefte at lagret bot er identisk.

### 2. Lesing
- `loadModelGenerationFromIDB` leser metadata og vekter, og setter sammen samme `FrozenGenerationModel` som før. Resten av appen ser ingen forskjell.
- **Gamle botter** (vekter som tallliste inni `checkpoint_model_<refId>`) leses som før. Det finnes ikke noe tvunget bytte.

### 3. Konvertering av eksisterende botter (valgfri, ikke automatisk)
- En knapp «Komprimer lagrede botter» (lab-siden, under sikkerhetskopi) som en og en omskriver gamle botter til det nye formatet, **bare etter at den nye versjonen er lest tilbake og sjekksummen er lik**. Den gamle posten erstattes først da. Går noe galt, beholdes den gamle.
- Knappen kjøres bare når du trykker den. Ingenting skjer av seg selv med dine botter.

### 4. Plan 029 beholdes
- Treningstilstanden er fortsatt slank (uten vekter), og botene skrives bare én gang.
- `checkpoint_modelsum_<refId>` (sjekksum fra plan 029) brukes som før.

## Det som ikke endres
- Nettverkene, treningen, ratinger og eksportformatet (.json-eksport og AvaChess-eksport lager fortsatt sine tallister fra de lastede vektene).
- Spillestyrken: en bot som er lagret og lastet skal ha **bit-identiske** vekter med den som ble trent.

## Forventet gevinst (5×5)
- Fra 0,7–1,25 MB til omtrent 0,24 MB per bot (5 ganger mindre). 200 botter blir omtrent 48 MB i stedet for 150–250 MB.
- 6M og 8M-botter er større (flere inngangstall), men får samme forholdsmessige besparelse.

## Slik bygges og kontrolleres det
1. Haiku-agent får et presist oppdrag, og jeg gjennomgår.
2. Tester i skript (minnebasert IndexedDB som i plan 029): lagre og laste en bot gir **identiske vekter, bit for bit**, med nytt og gammelt format; størrelsen per bot er under 300 KB for 5×5; 6M og 8M roundtripper identisk; «Komprimer»-funksjonen erstatter bare etter vellykket kontroll og kan avbrytes midt i uten tap; metadata (tidslogg, merkelapper) beholdes.
3. Måling av spillestyrke er ikke nødvendig (tapsfritt), men en kontrollduell mellom en bot og dens lastede kopi på 40 partier skal gi nøyaktig samme trekk i alle partier.
4. Typesjekk og bygg.
5. Prøve i nettleseren på en kopi av databasen (ikke din): konvertere noen botter og se at de fortsatt spiller likt og at plassbruken går ned.
6. Jeg viser deg tallene. Commit og push etter ditt ja.

## Risiko
- Omskriving av lagrede botter er den følsomme delen. Den gjøres bare på knapptrykk, per bot, med kontroll før erstatning og uten å slette noe annet.
- Eldre versjoner av appen kan ikke lese det nye formatet (de ville se en bot uten vekter). Den nye appen leser begge.

## Spørsmål
- Skal «Komprimer lagrede botter» være en knapp du trykker selv (som planen sier), eller vil du ikke ha den i det hele tatt før vi har prøvd formatet på nye botter en stund?
