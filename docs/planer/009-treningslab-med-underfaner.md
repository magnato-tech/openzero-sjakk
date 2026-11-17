# Plan 009: Én fane «Treningslab» med 5×5, 6×6 og 8×8

**Status:** Committet 17.11.2026
**Dato:** 17. november 2026
**Gjelder:** menyen i `App.tsx`, ny `TrainingLabView.tsx` som samler de tre, 5×5-laben (`NeuralTrainingLabView.tsx`), 6×6-laben (plan 008), ny 8×8-side som bare er design

## Problem

Plan 008 gir en egen fane for hvert brett («5×5 Treningslab», «6×6 Treningslab»). Med 8×8 på vei blir det tre faner i en meny som allerede er full. De tre ser nesten like ut.

## Løsning

### 1. Én hovedfane «Treningslab»

- Den erstatter «5×5 Treningslab» i menyen.
- Øverst på siden står tre knapper: **5×5 | 6×6 | 8×8**. Valgt brett er uthevet.
- Under knappene vises laben for det valgte brettet. Utseendet er det samme for alle tre.
- Sist valgte brett huskes, så du kommer tilbake dit du var.

### 2. De tre underfanene

| Brett | Innhold |
|---|---|
| 5×5 | Dagens lab, uendret |
| 6×6 | Laben fra plan 008 |
| 8×8 | **Bare et design.** Samme blokker som 6×6 (Konfigurer treningen, måling, tabell), men med 8×8-brett, og alt er låst. Start-knappen er grå |

### 3. 8×8 er bare et design nå

- Øverst står en gul melding: «8×8 er bare et design foreløpig. Treningen lages i en egen plan.»
- Valgene vises, men kan ikke endres. Ingenting trenes, ingenting lagres, og ingen botter lages.
- Menyen i boksene bruker 8×8-ord der det trengs, for eksempel «Utgangspunkt: en 5×5-bot utvides til 8×8».
- Når 8×8-treningen skal bygges, får den en egen plan. Der må vi blant annet avgjøre hjerne og hvordan 5×5-kunnskapen tas med.

### 4. Bytte mellom brett mens noe trenes

- Mens en trening kjører, er knappene for de andre brettene grå med teksten «Stopp treningen før du bytter brett».
- Grunnen er at treningen stopper hvis du forlater siden, slik den gjør i dag («Ikke bytt fane mens treningen går»).
- 5×5-laben får en liten melding til wrapper-siden når den starter og stopper. Ellers endres den ikke.

## Det som ikke endres

- 5×5-labens innhold og trening.
- Plan 008: 6×6-laben bygges som planlagt. Den får bare plass under den nye fanen i stedet for en egen fane.
- Lagrede data. Visningen du sto på sist huskes under samme nøkkel, så ingen ser en tom side etter oppdateringen.

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag basert på denne planen.
2. Typesjekk.
3. Kontroll i nettleseren, uten å starte lang trening og med Firestore sperret:
   - Knappene bytter mellom de tre brettene, og valget huskes.
   - 5×5-laben ser ut og virker som før.
   - 8×8 viser designet, med alt låst og en gul melding.
   - Knappene for andre brett er grå mens en trening kjører.
4. Jeg viser deg fanen på localhost:3100.
5. Commit og push etter ditt ja.
