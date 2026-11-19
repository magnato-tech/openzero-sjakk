# Sammenligning av metoder for usikkerhet (plan 037)

Generert 2026-11-18T23:27:41.961Z. Fasit = full runde over alle 3232 åpninger, begge farger (6464 partier), D0 mot D0, 200 halvtrekk.
Utvalg: 1000 tilfeldige delmengder av åpningene per størrelse (uten tilbakelegging), alle dobbeltpartier (samme åpning, byttede farger). Bootstrap: 300 trekninger. Dekning = andel intervaller som inneholder fasiten (mål: 95 %).


## 5M157 mot 5M118

Fasit: score 49.0 % → **-7 Elo** (seier 2517, remis 1307, tap 2640; seiersandel blant avgjorte 48.8 %). Korrelasjon mellom de to partiene i et dobbeltparti: -0.05.

| Partier | Metode | Dekning | Snitt bredde (±) | Median bredde | Typisk feil (RMS) |
|---:|---|---:|---:|---:|---:|
| 20 | Per parti | 93 % | 148 | 148 | 73 |
| 20 | Dobbeltpar (normal) | 90 % | 145 | 147 |  |
| 20 | Dobbeltpar (t) | 93 % | 172 | 173 |  |
| 20 | Dobbeltpar + endelig utvalg | 93 % | 171 | 172 |  |
| 20 | Bootstrap (dobbeltpar) | 88 % | 134 | 134 |  |
| 50 | Per parti | 95 % | 88 | 89 | 42 |
| 50 | Dobbeltpar (normal) | 94 % | 87 | 86 |  |
| 50 | Dobbeltpar (t) | 96 % | 91 | 91 |  |
| 50 | Dobbeltpar + endelig utvalg | 96 % | 91 | 91 |  |
| 50 | Bootstrap (dobbeltpar) | 94 % | 84 | 84 |  |
| 100 | Per parti | 96 % | 62 | 62 | 30 |
| 100 | Dobbeltpar (normal) | 95 % | 60 | 60 |  |
| 100 | Dobbeltpar (t) | 96 % | 61 | 61 |  |
| 100 | Dobbeltpar + endelig utvalg | 95 % | 61 | 61 |  |
| 100 | Bootstrap (dobbeltpar) | 95 % | 59 | 59 |  |
| 200 | Per parti | 96 % | 43 | 43 | 21 |
| 200 | Dobbeltpar (normal) | 96 % | 42 | 42 |  |
| 200 | Dobbeltpar (t) | 96 % | 43 | 43 |  |
| 200 | Dobbeltpar + endelig utvalg | 96 % | 42 | 42 |  |
| 200 | Bootstrap (dobbeltpar) | 95 % | 42 | 42 |  |
| 500 | Per parti | 96 % | 27 | 27 | 13 |
| 500 | Dobbeltpar (normal) | 96 % | 26 | 27 |  |
| 500 | Dobbeltpar (t) | 96 % | 27 | 27 |  |
| 500 | Dobbeltpar + endelig utvalg | 95 % | 26 | 26 |  |
| 500 | Bootstrap (dobbeltpar) | 95 % | 26 | 26 |  |
| 1000 | Per parti | 98 % | 19 | 19 | 9 |
| 1000 | Dobbeltpar (normal) | 97 % | 19 | 19 |  |
| 1000 | Dobbeltpar (t) | 97 % | 19 | 19 |  |
| 1000 | Dobbeltpar + endelig utvalg | 96 % | 17 | 17 |  |
| 1000 | Bootstrap (dobbeltpar) | 97 % | 19 | 19 |  |

Opprykksregler for 5M157 mot 5M118 (kandidat = første bot; sanne seiersandel blant avgjorte 48.8 %):

| Regel | Sjanse for opprykk i ett forsøk | Etter 10 forsøk | Etter 25 forsøk |
|---|---:|---:|---:|
| 60 av 100 (dagens) | 1.7 % | 16 % | 36 % |
| to blokker på rad, hver 60 av 100 | 0.0 % | 0 % | 0 % |
| 114 av 200 (57 %) | 1.2 % | 12 % | 27 % |
| 70 av 100 (sikker på minst 60 %) | 0.0 % | 0 % | 0 % |

## 5M153 mot 5M157

Fasit: score 49.2 % → **-6 Elo** (seier 2439, remis 1481, tap 2544; seiersandel blant avgjorte 48.9 %). Korrelasjon mellom de to partiene i et dobbeltparti: -0.11.

| Partier | Metode | Dekning | Snitt bredde (±) | Median bredde | Typisk feil (RMS) |
|---:|---|---:|---:|---:|---:|
| 20 | Per parti | 96 % | 144 | 144 | 65 |
| 20 | Dobbeltpar (normal) | 93 % | 137 | 135 |  |
| 20 | Dobbeltpar (t) | 96 % | 162 | 159 |  |
| 20 | Dobbeltpar + endelig utvalg | 96 % | 162 | 159 |  |
| 20 | Bootstrap (dobbeltpar) | 91 % | 128 | 127 |  |
| 50 | Per parti | 95 % | 87 | 87 | 41 |
| 50 | Dobbeltpar (normal) | 94 % | 82 | 82 |  |
| 50 | Dobbeltpar (t) | 95 % | 86 | 86 |  |
| 50 | Dobbeltpar + endelig utvalg | 95 % | 86 | 86 |  |
| 50 | Bootstrap (dobbeltpar) | 93 % | 80 | 79 |  |
| 100 | Per parti | 97 % | 61 | 61 | 27 |
| 100 | Dobbeltpar (normal) | 96 % | 57 | 57 |  |
| 100 | Dobbeltpar (t) | 96 % | 58 | 59 |  |
| 100 | Dobbeltpar + endelig utvalg | 96 % | 58 | 58 |  |
| 100 | Bootstrap (dobbeltpar) | 95 % | 56 | 56 |  |
| 200 | Per parti | 96 % | 43 | 43 | 20 |
| 200 | Dobbeltpar (normal) | 95 % | 40 | 40 |  |
| 200 | Dobbeltpar (t) | 95 % | 40 | 41 |  |
| 200 | Dobbeltpar + endelig utvalg | 95 % | 40 | 40 |  |
| 200 | Bootstrap (dobbeltpar) | 94 % | 40 | 39 |  |
| 500 | Per parti | 97 % | 27 | 27 | 12 |
| 500 | Dobbeltpar (normal) | 95 % | 25 | 25 |  |
| 500 | Dobbeltpar (t) | 95 % | 25 | 25 |  |
| 500 | Dobbeltpar + endelig utvalg | 94 % | 24 | 24 |  |
| 500 | Bootstrap (dobbeltpar) | 95 % | 25 | 25 |  |
| 1000 | Per parti | 97 % | 19 | 19 | 8 |
| 1000 | Dobbeltpar (normal) | 96 % | 18 | 18 |  |
| 1000 | Dobbeltpar (t) | 96 % | 18 | 18 |  |
| 1000 | Dobbeltpar + endelig utvalg | 95 % | 16 | 16 |  |
| 1000 | Bootstrap (dobbeltpar) | 95 % | 18 | 18 |  |

Opprykksregler for 5M153 mot 5M157 (kandidat = første bot; sanne seiersandel blant avgjorte 48.9 %):

| Regel | Sjanse for opprykk i ett forsøk | Etter 10 forsøk | Etter 25 forsøk |
|---|---:|---:|---:|
| 60 av 100 (dagens) | 1.8 % | 17 % | 37 % |
| to blokker på rad, hver 60 av 100 | 0.1 % | 1 % | 1 % |
| 114 av 200 (57 %) | 1.3 % | 12 % | 27 % |
| 70 av 100 (sikker på minst 60 %) | 0.0 % | 0 % | 0 % |

## 5M129L mot 5M140L

Fasit: score 50.5 % → **3 Elo** (seier 2492, remis 1540, tap 2432; seiersandel blant avgjorte 50.6 %). Korrelasjon mellom de to partiene i et dobbeltparti: -0.08.

| Partier | Metode | Dekning | Snitt bredde (±) | Median bredde | Typisk feil (RMS) |
|---:|---|---:|---:|---:|---:|
| 20 | Per parti | 94 % | 143 | 141 | 68 |
| 20 | Dobbeltpar (normal) | 91 % | 136 | 136 |  |
| 20 | Dobbeltpar (t) | 93 % | 161 | 159 |  |
| 20 | Dobbeltpar + endelig utvalg | 93 % | 161 | 159 |  |
| 20 | Bootstrap (dobbeltpar) | 88 % | 127 | 127 |  |
| 50 | Per parti | 96 % | 86 | 86 | 40 |
| 50 | Dobbeltpar (normal) | 94 % | 82 | 82 |  |
| 50 | Dobbeltpar (t) | 95 % | 87 | 87 |  |
| 50 | Dobbeltpar + endelig utvalg | 95 % | 86 | 87 |  |
| 50 | Bootstrap (dobbeltpar) | 93 % | 80 | 79 |  |
| 100 | Per parti | 96 % | 60 | 60 | 28 |
| 100 | Dobbeltpar (normal) | 95 % | 57 | 58 |  |
| 100 | Dobbeltpar (t) | 95 % | 59 | 59 |  |
| 100 | Dobbeltpar + endelig utvalg | 95 % | 58 | 59 |  |
| 100 | Bootstrap (dobbeltpar) | 94 % | 57 | 56 |  |
| 200 | Per parti | 95 % | 42 | 42 | 21 |
| 200 | Dobbeltpar (normal) | 94 % | 40 | 40 |  |
| 200 | Dobbeltpar (t) | 95 % | 41 | 41 |  |
| 200 | Dobbeltpar + endelig utvalg | 94 % | 40 | 40 |  |
| 200 | Bootstrap (dobbeltpar) | 94 % | 40 | 40 |  |
| 500 | Per parti | 97 % | 27 | 27 | 13 |
| 500 | Dobbeltpar (normal) | 96 % | 25 | 25 |  |
| 500 | Dobbeltpar (t) | 97 % | 26 | 26 |  |
| 500 | Dobbeltpar + endelig utvalg | 95 % | 25 | 25 |  |
| 500 | Bootstrap (dobbeltpar) | 96 % | 25 | 25 |  |
| 1000 | Per parti | 97 % | 19 | 19 | 9 |
| 1000 | Dobbeltpar (normal) | 96 % | 18 | 18 |  |
| 1000 | Dobbeltpar (t) | 96 % | 18 | 18 |  |
| 1000 | Dobbeltpar + endelig utvalg | 94 % | 17 | 17 |  |
| 1000 | Bootstrap (dobbeltpar) | 96 % | 18 | 18 |  |

Opprykksregler for 5M129L mot 5M140L (kandidat = første bot; sanne seiersandel blant avgjorte 50.6 %):

| Regel | Sjanse for opprykk i ett forsøk | Etter 10 forsøk | Etter 25 forsøk |
|---|---:|---:|---:|
| 60 av 100 (dagens) | 3.8 % | 32 % | 62 % |
| to blokker på rad, hver 60 av 100 | 0.2 % | 2 % | 4 % |
| 114 av 200 (57 %) | 4.2 % | 35 % | 66 % |
| 70 av 100 (sikker på minst 60 %) | 0.0 % | 0 % | 0 % |

## 5M273 mot 5M0

Fasit: score 82.8 % → **272 Elo** (seier 4773, remis 1152, tap 539; seiersandel blant avgjorte 89.9 %). Korrelasjon mellom de to partiene i et dobbeltparti: 0.02.

| Partier | Metode | Dekning | Snitt bredde (±) | Median bredde | Typisk feil (RMS) |
|---:|---|---:|---:|---:|---:|
| 20 | Per parti | 89 % | 191 | 192 | 100 |
| 20 | Dobbeltpar (normal) | 89 % | 192 | 188 |  |
| 20 | Dobbeltpar (t) | 90 % | 217 | 223 |  |
| 20 | Dobbeltpar + endelig utvalg | 90 % | 217 | 223 |  |
| 20 | Bootstrap (dobbeltpar) | 88 % | 177 | 174 |  |
| 50 | Per parti | 95 % | 117 | 113 | 55 |
| 50 | Dobbeltpar (normal) | 95 % | 120 | 117 |  |
| 50 | Dobbeltpar (t) | 95 % | 128 | 124 |  |
| 50 | Dobbeltpar + endelig utvalg | 95 % | 127 | 124 |  |
| 50 | Bootstrap (dobbeltpar) | 93 % | 112 | 110 |  |
| 100 | Per parti | 93 % | 79 | 78 | 40 |
| 100 | Dobbeltpar (normal) | 92 % | 80 | 79 |  |
| 100 | Dobbeltpar (t) | 93 % | 82 | 81 |  |
| 100 | Dobbeltpar + endelig utvalg | 93 % | 81 | 81 |  |
| 100 | Bootstrap (dobbeltpar) | 92 % | 77 | 77 |  |
| 200 | Per parti | 95 % | 54 | 54 | 27 |
| 200 | Dobbeltpar (normal) | 95 % | 55 | 54 |  |
| 200 | Dobbeltpar (t) | 95 % | 55 | 55 |  |
| 200 | Dobbeltpar + endelig utvalg | 95 % | 54 | 54 |  |
| 200 | Bootstrap (dobbeltpar) | 95 % | 54 | 53 |  |
| 500 | Per parti | 96 % | 34 | 34 | 17 |
| 500 | Dobbeltpar (normal) | 96 % | 34 | 34 |  |
| 500 | Dobbeltpar (t) | 96 % | 34 | 34 |  |
| 500 | Dobbeltpar + endelig utvalg | 95 % | 33 | 33 |  |
| 500 | Bootstrap (dobbeltpar) | 95 % | 34 | 34 |  |
| 1000 | Per parti | 97 % | 24 | 24 | 11 |
| 1000 | Dobbeltpar (normal) | 97 % | 24 | 24 |  |
| 1000 | Dobbeltpar (t) | 97 % | 24 | 24 |  |
| 1000 | Dobbeltpar + endelig utvalg | 95 % | 22 | 22 |  |
| 1000 | Bootstrap (dobbeltpar) | 97 % | 24 | 24 |  |

Opprykksregler for 5M273 mot 5M0 (kandidat = første bot; sanne seiersandel blant avgjorte 89.9 %):

| Regel | Sjanse for opprykk i ett forsøk | Etter 10 forsøk | Etter 25 forsøk |
|---|---:|---:|---:|
| 60 av 100 (dagens) | 100.0 % | 100 % | 100 % |
| to blokker på rad, hver 60 av 100 | 100.0 % | 100 % | 100 % |
| 114 av 200 (57 %) | 100.0 % | 100 % | 100 % |
| 70 av 100 (sikker på minst 60 %) | 100.0 % | 100 % | 100 % |

## 5M153 mot 5M0

Fasit: score 88.5 % → **354 Elo** (seier 5385, remis 668, tap 411; seiersandel blant avgjorte 92.9 %). Korrelasjon mellom de to partiene i et dobbeltparti: -0.03.

| Partier | Metode | Dekning | Snitt bredde (±) | Median bredde | Typisk feil (RMS) |
|---:|---|---:|---:|---:|---:|
| 20 | Per parti | 90 % | 188 | 195 | 124 |
| 20 | Dobbeltpar (normal) | 89 % | 186 | 187 |  |
| 20 | Dobbeltpar (t) | 90 % | 201 | 211 |  |
| 20 | Dobbeltpar + endelig utvalg | 90 % | 201 | 211 |  |
| 20 | Bootstrap (dobbeltpar) | 87 % | 179 | 184 |  |
| 50 | Per parti | 92 % | 160 | 157 | 70 |
| 50 | Dobbeltpar (normal) | 91 % | 159 | 154 |  |
| 50 | Dobbeltpar (t) | 92 % | 170 | 166 |  |
| 50 | Dobbeltpar + endelig utvalg | 92 % | 170 | 165 |  |
| 50 | Bootstrap (dobbeltpar) | 92 % | 143 | 138 |  |
| 100 | Per parti | 94 % | 102 | 100 | 47 |
| 100 | Dobbeltpar (normal) | 93 % | 101 | 97 |  |
| 100 | Dobbeltpar (t) | 94 % | 104 | 100 |  |
| 100 | Dobbeltpar + endelig utvalg | 94 % | 103 | 99 |  |
| 100 | Bootstrap (dobbeltpar) | 93 % | 96 | 94 |  |
| 200 | Per parti | 92 % | 68 | 68 | 34 |
| 200 | Dobbeltpar (normal) | 92 % | 67 | 67 |  |
| 200 | Dobbeltpar (t) | 92 % | 68 | 68 |  |
| 200 | Dobbeltpar + endelig utvalg | 92 % | 67 | 67 |  |
| 200 | Bootstrap (dobbeltpar) | 92 % | 66 | 65 |  |
| 500 | Per parti | 96 % | 42 | 42 | 20 |
| 500 | Dobbeltpar (normal) | 95 % | 41 | 41 |  |
| 500 | Dobbeltpar (t) | 95 % | 42 | 41 |  |
| 500 | Dobbeltpar + endelig utvalg | 95 % | 40 | 40 |  |
| 500 | Bootstrap (dobbeltpar) | 95 % | 41 | 41 |  |
| 1000 | Per parti | 98 % | 29 | 29 | 13 |
| 1000 | Dobbeltpar (normal) | 97 % | 29 | 29 |  |
| 1000 | Dobbeltpar (t) | 98 % | 29 | 29 |  |
| 1000 | Dobbeltpar + endelig utvalg | 96 % | 27 | 27 |  |
| 1000 | Bootstrap (dobbeltpar) | 97 % | 29 | 29 |  |

Opprykksregler for 5M153 mot 5M0 (kandidat = første bot; sanne seiersandel blant avgjorte 92.9 %):

| Regel | Sjanse for opprykk i ett forsøk | Etter 10 forsøk | Etter 25 forsøk |
|---|---:|---:|---:|
| 60 av 100 (dagens) | 100.0 % | 100 % | 100 % |
| to blokker på rad, hver 60 av 100 | 100.0 % | 100 % | 100 % |
| 114 av 200 (57 %) | 100.0 % | 100 % | 100 % |
| 70 av 100 (sikker på minst 60 %) | 100.0 % | 100 % | 100 % |
