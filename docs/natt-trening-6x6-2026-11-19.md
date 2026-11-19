# Fase 1: rating mot panelet (Elo, 6×6) per byttetid og tidspunkt

Referanser: lab_M0=100, lab_6M3=528, lab_6M5=565, lab_6M9=612. 150 partier per referanse. Startbot 6M24.

| τ (min) | 0 min | 15 min | 30 min | 45 min | 60 min | 75 min | 90 min | snitt siste to |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.5 | 578 | 630 | 677 | 614 | 622 | 615 | 586 | 601 |
| 1 | 578 | 665 | 664 | 626 | 575 | 582 | 573 | 577 |
| 2 | 578 | 673 | 674 | 626 | 601 | 606 | 585 | 595 |
| 5 | 578 | 662 | 639 | 573 | 574 | 599 | 580 | 589 |
| 10 | 578 | 595 | 617 | 571 | 585 | 575 | 545 | 560 |

Enkeltløp (rating ± standardfeil):

| Løp | 0 min | 15 min | 30 min | 45 min | 60 min | 75 min | 90 min | generasjoner | partier |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| tau0.5_s1 | 578±16 | 624±16 | 681±17 | 630±16 | 618±16 | 615±16 | 583±16 | 178 | 15557 |
| tau0.5_s2 | 578±16 | 636±16 | 673±17 | 598±16 | 626±16 | 615±16 | 589±16 | 178 | 15039 |
| tau1_s1 | 578±16 | 686±17 | 642±16 | 646±16 | 588±16 | 582±16 | 544±16 | 89 | 15085 |
| tau1_s2 | 578±16 | 644±16 | 686±17 | 606±16 | 561±16 | 581±16 | 602±16 | 89 | 15526 |
| tau2_s1 | 578±16 | 669±17 | 702±17 | 627±16 | 598±16 | 600±16 | 600±16 | 44 | 15797 |
| tau2_s2 | 578±16 | 677±17 | 645±16 | 626±16 | 604±16 | 611±16 | 571±16 | 44 | 15864 |
| tau5_s1 | 578±16 | 664±17 | 633±16 | 568±16 | 562±16 | 581±16 | 586±16 | 17 | 17045 |
| tau5_s2 | 578±16 | 660±17 | 645±16 | 578±16 | 586±16 | 616±16 | 574±16 | 17 | 17501 |
| tau10_s1 | 578±16 | 614±16 | 611±16 | 564±16 | 568±16 | 546±16 | 530±16 | 8 | 18060 |
| tau10_s2 | 578±16 | 577±16 | 623±16 | 578±16 | 601±16 | 605±16 | 561±16 | 8 | 18681 |

**Valgt byttetid: 0.5 minutter** (høyeste snitt av de to siste måletidspunktene).

# Fase 3: natt-trening, rating mot panelet (Elo, 6×6) per gren

Byttetid 0.5 min. Startversjon: C:/OpenZero-trening/forsok/tau0.5_s2/gen_0202_t05381.f32

| Gren | 0 t | 1 t | 2 t | 3 t | 4 t | 5 t | siste fil |
|---|---:|---:|---:|---:|---:|---:|---|
| gren1 | 589±16 | 583±16 | 528±16 | 555±16 | 533±16 | 536±16 | C:/OpenZero-trening/natt/gren1/gen_0696_t17990.f32 |
| gren2 | 589±16 | 569±16 | 535±16 | 535±16 | 542±16 | 555±16 | C:/OpenZero-trening/natt/gren2/gen_0696_t17987.f32 |
| gren3 | 589±16 | 549±16 | 498±16 | 521±16 | 567±16 | 537±16 | C:/OpenZero-trening/natt/gren3/gen_0696_t17991.f32 |
| gren4 | 589±16 | 562±16 | 542±16 | 523±16 | 518±16 | 504±16 | C:/OpenZero-trening/natt/gren4/gen_0696_t17988.f32 |
| gren5 | 589±16 | 522±16 | 537±16 | 546±16 | 516±16 | 519±16 | C:/OpenZero-trening/natt/gren5/gen_0696_t17983.f32 |
| gren6 | 589±16 | 524±16 | 550±16 | 519±16 | 521±16 | 524±16 | C:/OpenZero-trening/natt/gren6/gen_0696_t17984.f32 |

**Beste gren ved slutten: gren2, rating 555. Fil: C:/OpenZero-trening/natt/gren2/gen_0696_t17987.f32**
