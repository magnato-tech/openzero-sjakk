# Plan 003: 5×5 Treningslab med én konfigurasjonsblokk og «lag N nye botter»

**Status:** Committet 16.11.2026 (godkjent med anbefalingene). Stopp underveis og sikkerhetsstopp er ikke ferdig prøvd i nettleseren.
**Dato:** 16. november 2026
**Gjelder:** fanen 5×5 Treningslab, første arbeidsflate «Aktiv trening» (`src/components/NeuralTrainingLabView.tsx`)

## Problem

Arbeidsflaten for trening er rotete:

- Valgene ligger spredt: kandidat og frossen motstander øverst (steg 1), blokkstørrelse og stoppvilkår i et sammenleggbart panel midt på siden, hastighet samme sted.
- Mange knapper gjør nesten det samme: «Sett høyest rangerte som Kandidat & Frossen», «Bruk som Kandidat», «Bruk som Frossen modell», «Fortsett trening», «Fullfør måleblokk nå», «Lagre tilstand nå», «Lagre valgte», «Lagre alle», «Lagre i Komplett Tabell», «Spill mot», «Eksport/Import».
- Det finnes ikke noe valg for **hvor mange nye botter** treningen skal lage. Treningen går til du stopper den.
- Nye versjoner havner i en mellomlagring og må lagres for hånd.
- Mellomlagringen viser «Estimert rating 343 Elo». Det bryter regelen om at nye botter har ukjent rating til de er målt i turnering.

## Mål

Samme mal som Turnering (plan 001):

1. Først stilles alt inn i **én blokk**.
2. **Én Start-knapp** kjører treningen til den er ferdig.
3. Nye botter dukker opp **fortløpende i en tabell** under, og lagres automatisk.

## Løsning

### 1. Blokken «Konfigurer treningen»

| # | Valg | Innhold |
|---|---|---|
| 1 | Utgangspunkt | Hvilken bot som trenes videre. Standard: den nyeste i rekken (i dag M23-Kand). Kan endres i en nedtrekksliste |
| 2 | Første motstander | Den frosne versjonen kandidaten må slå. Standard: samme bot som utgangspunktet. Etter hver ny bot blir den nye versjonen neste motstander, som i dag |
| 3 | Dybde D | D0. D1 vises grått med «Kommer i egen plan». Treningen bruker alltid samme D for kandidat og motstander |
| 4 | Antall nye botter | 1, 3, 5, 10 (standard 1) |
| 5 | Krav for ny bot | Seiersandel (standard 60 %) og antall avgjorte partier per måleblokk (standard 100; «Hurtig» = 25) |
| 6 | Sikkerhetsstopp | Stopp hvis en ny bot ikke er nådd etter et valgt antall partier (standard 20 000), så treningen ikke går i det uendelige |
| 7 | Hastighet | Som i dag (partier per oppdatering) |
| 8 | Visning | «Bare resultat (raskt)» (standard) eller «Se partiene» (brettet vises) |
| 9 | Oppsummering | F.eks. «Trener videre fra M23-Kand mot M23-Kand · D0 · lager 10 nye botter · ny bot ved ≥ 60 % av 100 avgjorte partier · sikkerhetsstopp etter 20 000 partier uten ny bot» |
| 10 | **Start** | Stor gul knapp. Blir rød «Stopp» mens det kjører. Valgene er låst mens treningen kjører |

### 2. Fremdrift under kjøring

- «Ny bot 3 av 10» med fremdriftslinje.
- Pågående måleblokk: avgjorte partier av 100 og seiersandel mot kravet (dagens måler med 60 %-streken beholdes).
- Totalt spilte partier og tid brukt.
- Varsel: ikke bytt fane eller last siden på nytt mens treningen går.

### 3. Tabellen «Nye botter fra denne treningen»

- Én rad per ny bot, **fortløpende** når den blir laget: navn (f.eks. M24), hvem den slo, seiersandel i måleblokken, partier og treningssteg brukt, tidspunkt.
- Rating: **«Ikke målt»**. «Estimert rating» fjernes. Ratingen måles i Turnering.
- Hver ny bot **lagres automatisk** i Treningsbotter (D0). Mellomlagringen og knappene «Lagre valgte / Lagre alle / Lagre i Komplett Tabell» fjernes.

### 4. Stopp og avslutning

- Ferdig når antall nye botter er nådd: grønn melding «Treningen er ferdig: 10 nye botter (M24–M33) · 41 200 partier · 1 t 12 min».
- Sikkerhetsstopp: gul melding om hvor mange som ble laget før stoppen.
- **Stopp**: botter som allerede er laget, beholdes. Treningen av den neste avbrytes, og treningstilstanden lagres som i dag, så den kan fortsette senere.

### 5. Det som fjernes fra arbeidsflaten «Aktiv trening»

- Steg 1-kortet med «Sett høyest rangerte …», «Bruk som Kandidat», «Bruk som Frossen modell» (erstattes av valg 1 og 2 i blokken).
- Knappene «Fortsett trening» og «Fullfør måleblokk nå» (erstattes av Start/Stopp).
- Det sammenleggbare panelet «Blokkstørrelse & stoppbetingelser» (flyttes inn i blokken).
- Mellomlagringen (steg 3) med «Lagre …»-knapper, «Estimert rating» og «Spill mot» (Duell-fanen dekker «spill mot»).
- «Spill selv»-brettet. Brettet vises bare med «Se partiene».

«Lagre tilstand nå», «Eksport .json» og «Importer .json» flyttes til en liten linje «Sikkerhetskopi» nederst.

### 6. Det som ikke endres

- Selve treningen: TD-læring, frossen motstander, 60 %-regelen, M-nummerering, lagring av treningstilstand.
- Arbeidsflate 2 «Komplett tabell & gamle lister» (grafer, rapport, verifisering). Den ryddes eventuelt i en egen plan.
- Treningsbotter, Turnering, Duell, Dybde.

## Spørsmål til deg før bygging

1. **Lagres nye botter automatisk i Treningsbotter?** Anbefaling: ja, som «Ikke målt».
2. **Standard utgangspunkt:** den nyeste i rekken (anbefalt, rekken fortsetter) eller den med høyest rating?

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag basert på denne planen. Filen er stor (≈ 4 900 linjer), så jeg ser nøye over endringene.
2. Typesjekk.
3. Prøver med kopi av treningstilstand og botter, og Firestore stengt, og setter alt tilbake etterpå:
   - 1 ny bot med «Hurtig» måleblokk: bot dukker opp i tabellen og i Treningsbotter som «Ikke målt»
   - 3 nye botter: tre rader fortløpende, neste motstander er alltid forrige nye bot
   - Stopp underveis: botter som er laget beholdes, ingen halvferdig bot
   - Sikkerhetsstopp med lav grense
4. Jeg viser deg fanen på localhost:3100.
5. Commit etter ditt ja.
