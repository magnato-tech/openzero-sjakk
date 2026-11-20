# 8MV2 til AvaChess: pakke og endepunkter (utkast)

**Dato:** 20. november 2026 · **Fra:** OpenZero · **Til:** AvaChess-teamet
Tillegg til `avachess-hjerneeksport.md` (versjon 2-utkast). Den gjelder 5×5 med 335 inntak. Dette dokumentet gjelder **8MV2**: en 8×8-hjerne som i tillegg til brikkene får objektive sjakkfakta som inntak.

## 0. To separate familier på 8×8

8×8 eksporteres i **to separate biblioteker**, med hver sin fil og hvert sitt endepunkt, fordi nettene har ulikt inntak og ulik spillkode:

| Familie (`family`) | Bot | Inntak | Parametre | `encoding` | Sti |
|---|---|---|---|---|---|
| `8x8-m` | 8M | 842 | 124 545 | `openzero-8x8-state842.v1` | `/brains/8x8-m/{rating}` |
| `8x8-v2` | 8MV2 | 2122 | 288 385 | `openzero-8x8-state2122-d.v1` | `/brains/8x8-v2/{rating}` |

Pakken har feltet `"family"`. Den samme ratingen kan finnes i begge bibliotekene uten å kollidere. 5×5 er uendret. Resten av dokumentet beskriver 8MV2 (`8x8-v2`); for `8x8-m` gjelder det samme, men med 842 inntak uten faktaplan (kapittel 4 punkt 3 faller bort) og 124 545 parametre (498 180 byte, `W1[j × 842 + i]`).

## 1. Hva er annerledes

| | 5×5 (v1) | 8MV2 (v2) |
|---|---|---|
| Brett | 5×5 | 8×8 (vanlig sjakk) |
| Inntak | 335 | **2122** |
| Nett | 335 → 128 → 128 → 1 | 2122 → 128 → 128 → 1 |
| Parametre | 59 649 | **288 385** (kun 1,15 MB som float32, 1,54 MB som base64) |
| Pakke | `openzero-brain.v1` | **`openzero-brain.v2`** |
| Koding | `openzero-5x5-state335.v1` | **`openzero-8x8-state2122-d.v1`** |
| Trekkregel | D0 | D0 (1 halvtrekk, støy 0,015, matt i ett først) |
| Rating | partall 100–2000 | partall 100–2000 (samme stige) |

**AvaChess må altså kunne regne ut 2122 inntak per stilling,** ikke bare lese vekter. Inntakene er: de 842 vanlige 8×8-inntakene (12 brikkeplan, tellere, gjentakelser) og 20 faktaplan à 64 felt (angrep, potensial, angrepet felt, latent angrep, mobilitet, kongens nabofelt, bondens veg og seks dominansklasser). Eksakt layout og regler står i referansekoden under.

## 2. Pakken `openzero-brain.v2`

```json
{
  "schema": "openzero-brain.v2",
  "board": "8x8",
  "family": "8x8-v2",
  "rating": 418,
  "network": {
    "type": "openzero-mlp-value.v1",
    "encoding": "openzero-8x8-state2122-d.v1",
    "inputDim": 2122,
    "hidden1": 128,
    "hidden2": 128,
    "activations": ["relu", "relu", "tanh"],
    "paramCount": 288385,
    "paramsF32Base64": "…",
    "sha256": "…"
  },
  "policy": { "type": "openzero-1ply-value.v1", "tieBreakNoise": 0.015, "mateInOne": "always" }
}
```

Vektene er én vektor, float32 little-endian, base64, med SHA-256 av de rå bytene (288 385 × 4 = 1 153 540 byte). Rekkefølge: `W1[j × 2122 + i]` (j = skjult enhet 0–127), `b1` (128), `W2[k × 128 + j]`, `b2` (128), `W3` (128), `b3` (1). Beregning som i v1: `ReLU, ReLU, tanh`.

Pakken lastes ned fra OpenZero (Eksport-fanen, seksjonene «8M» og «8MV2»), som én JSONL-fil med én linje. En bot kan bare lastes ned når den har **målt rating på 8×8** (minst 10 ratingpartier). Rating i pakken er ratingen rundet til nærmeste partall.

## 3. Endepunkter AvaChess må lage

Samme mønster som i v1-dokumentet, med to endringer: stien har familien (`8x8-m` eller `8x8-v2`) i stedet for brettet, og serveren må godta `schema: "openzero-brain.v2"`. Base-URL og autentisering som i v1 (`Authorization: Bearer <nøkkel>`, én base-URL for staging og én for produksjon). Tabellen viser `8x8-v2`; `8x8-m` har nøyaktig de samme endepunktene med `8x8-m` i stien.

| Metode og sti | Hva det gjør | Svar |
|---|---|---|
| `GET /brains?family=8x8-v2` | Liste over plassene som finnes | `200` `[{ "rating": 418, "sha256": "…", "importedAtIso": "…" }]` |
| `GET /brains/8x8-v2/418` | Én hel pakke, for kontroll | `200` pakke · `404` hvis tom |
| `PUT /brains/8x8-v2/418` | Laster opp eller erstatter én plass. Body = pakken. `family` og `rating` i body må være lik stien | `200` lagret · `400` valideringsfeil med liste · `401`/`403` nøkkel |
| `PUT /brains/8x8-v2/418?dryRun=true` | Validerer uten å lagre | `200` ok eller `400` |
| `POST /brains:validate` | Validerer en hel `.jsonl`-fil (hver linje går til sin familie etter `family`) | `200` resultat per linje |

**Validering for v2:** `schema = openzero-brain.v2`, `board = 8x8`, `rating` er partall 100–2000, `network.type = openzero-mlp-value.v1`, `encoding = openzero-8x8-state2122-d.v1`, `inputDim = 2122`, `paramCount = 288385`, base64 gir 1 153 540 byte, SHA-256 stemmer, ingen NaN eller uendelig.

**Størrelse:** en pakke er ca. 1,54 MB som tekst. Det er over 1 MiB-grensen for et Firestore-dokument. Lagre derfor `paramsF32Base64` i fillager (Cloud Storage) eller del den i biter, og behold metadata (`rating`, `sha256`, `paramCount`) i dokumentet. Dette må AvaChess avgjøre. Hvis `PUT` skal ta imot hele pakken, må body-grensen være minst 2 MB.

**Idempotens og erstatning:** som i v1 (`sha256` sammenlignes, samme `(board, rating)` erstatter forrige).

**Fil som reserve:** `openzero-brain-8x8-v2-<rating>-<bot>-<dato>.jsonl` og `openzero-brain-8x8-m-<rating>-<bot>-<dato>.jsonl`, én fil per familie.

## 4. Det AvaChess må lage i selve spillet

1. **8×8-regler** som chess.js: rokade, en passant, forvandling, matt/patt, remis (50 trekk, tre like, for lite materiell). Parti stoppes etter 200 halvtrekk (remis).
2. **Inntakskodingen (2122 tall)** per stilling, inkludert gjentakelsesinformasjon (som i 5×5-kontrakten, bare for 8×8).
3. **Faktaberegningen** for de 20 planene. «Angrep» er pseudo-lovlig (bindinger ignoreres), glidere stopper ved første brikke, bønder angriper bare diagonalt fremover. Mobilitet teller ulike målfelter blant lovlige trekk.
4. **Trekkvalg D0** som i v1 (matt i ett først, støy 0,015 på trekk som ikke avslutter partiet, minus nettverdi for stillingen etter trekket).

**Ytelse:** i OpenZero (TypeScript, chess.js) tar faktaberegningen ca. 1,7 ms per stilling. En stilling må kodes per lovlig trekk, så ca. 35 ms per trekk i startstillingen. Mobilitetsfaktaene er dyrest. AvaChess bør bruke en rask trekkgenerator.

## 5. Referansekode og testvektorer

Referansekoden i repoet er fasit:
- `src/neuralLab/chessFacts8x8.ts`: faktaberegningen
- `src/neuralLab/featureSets8x8.ts`: layout og skalering (842 vanlige, A: 128, B: 512, C: 256, D: 384)
- `src/neuralLab/eightByEightBrain.ts` (`encodeState8x8ToTensor`): de 842 vanlige inntakene

**Ikke levert ennå:** en tekstbeskrivelse av hver faktaregel og en fil med testvektorer (stillinger med forventede 2122 inntak og nettverdi for en kjent hjerne). Vi lager dem når AvaChess har svart på spørsmålene under, slik at AvaChess kan bevise at deres utregning stemmer innenfor 1e-5.

## 6. Spørsmål til AvaChess

1. Kan AvaChess regne ut sjakkfakta (kapittel 4) og kjøre et nett med 2122 inntak, i nettleseren eller på tjener?
2. Hvor kjører hjernen (nettleser eller tjener)? Ytelsen i kapittel 4 avgjør.
3. Hvordan lagres en pakke på 1,5 MB (kapittel 3)?
4. Er det greit at 8×8 bruker samme stige som 5×5, nå utvidet til partall 100–2000?
5. Base-URL og nøkkel for staging og produksjon.
