// Oppsett for 5×5-laben: hvilket design (inntakssett + navneprefiks) labben bruker, og filtre for botvalg.
// Ren logikk uten React, slik at den kan testes direkte. Vanlig 5M-lab (sett K, prefiks M) er standard.

import type { FeatureSetId } from './featureSets5x5';
import {
  FiveByFiveTrainingLab,
  DEFAULT_HYPERPARAMETERS,
  DEFAULT_STOP_CONDITIONS,
  SerializedLabCheckpoint,
  TrainingHyperparameters,
  RunStopConditions,
} from './trainerCore';

export interface LabSetup {
  featureSet: FeatureSetId;
  refIdPrefix: string;
}

/** Dagens 5M-design: inntakssett K og referanser M0, M1 ... */
export const LAB_SETUP_5M: LabSetup = { featureSet: 'K', refIdPrefix: 'M' };

export interface LabDesignOption {
  label: string;
  setup: LabSetup;
  forklaring: string;
}

/** Valgene i «Ny trening»-dialogen. Første er standard. */
export const LAB_DESIGN_OPTIONS: LabDesignOption[] = [
  {
    label: 'Dagens (5M)',
    setup: LAB_SETUP_5M,
    forklaring: 'Dagens 5×5-design med referanser M0, M1 ... og 335 inntak.',
  },
  {
    label: '5MV2 sett A',
    setup: { featureSet: 'A', refIdPrefix: 'MV2-' },
    forklaring: 'Sett A: angrepskart.',
  },
  {
    label: '5MV2 sett B',
    setup: { featureSet: 'B', refIdPrefix: 'MV2-' },
    forklaring: 'Sett B: A pluss brikkenes frihet.',
  },
  {
    label: '5MV2 sett C',
    setup: { featureSet: 'C', refIdPrefix: 'MV2-' },
    forklaring: 'Sett C: B pluss geometri (kongens nabofelter og bondens vei).',
  },
  {
    label: '5MV2 sett D',
    setup: { featureSet: 'D', refIdPrefix: 'MV2-' },
    forklaring: 'Sett D: C pluss dominansklasser.',
  },
];

/** Oppsettet et sjekkpunkt er lagret med. Mangler feltene, er det 5M (K, M). */
export function labSetupFromCheckpoint(ckpt: {
  featureSet?: FeatureSetId;
  refIdPrefix?: string;
}): LabSetup {
  return {
    featureSet: ckpt.featureSet ?? 'K',
    refIdPrefix: ckpt.refIdPrefix ?? 'M',
  };
}

/** True når oppsettet er 5MV2 (ikke dagens 5M). */
export function isV2LabSetup(setup: LabSetup): boolean {
  return setup.featureSet !== 'K';
}

/** Inntakssettet en bot er laget for. Botter uten featureSet er dagens 5M (K). */
export function botFeatureSet(bot: { featureSet?: FeatureSetId }): FeatureSetId {
  return bot.featureSet ?? 'K';
}

/** Filter for startbot og kandidat/motstander: bare botter med samme inntakssett som labben. */
export function startBotFilter<T extends { featureSet?: FeatureSetId }>(
  bots: T[],
  featureSet: FeatureSetId
): T[] {
  return bots.filter((b) => botFeatureSet(b) === featureSet);
}

/** Kort etikett for et oppsett, for eksempel «Dagens (5M)» eller «5MV2 sett D». */
export function labSetupLabel(setup: LabSetup): string {
  return isV2LabSetup(setup) ? `5MV2 sett ${setup.featureSet}` : 'Dagens (5M)';
}

/** Referanse-id til startmodellen i et oppsett: M0 eller MV2-0. */
export function labStartModelRefId(setup: LabSetup): string {
  return `${setup.refIdPrefix}0`;
}

/** Lager en ny lab med oppsettet. For K og M gir det samme lab som før. */
export function createLabForSetup(
  seed: number,
  params: TrainingHyperparameters,
  stopConditions: RunStopConditions,
  setup: LabSetup
): FiveByFiveTrainingLab {
  return new FiveByFiveTrainingLab(seed, params, stopConditions, setup.featureSet, setup.refIdPrefix);
}

/** Lab for et sjekkpunkt, med standardparametre. Klar for restoreCheckpoint. */
export function labFromCheckpoint(ckpt: SerializedLabCheckpoint): FiveByFiveTrainingLab {
  const lab = createLabForSetup(
    ckpt.seed,
    { ...DEFAULT_HYPERPARAMETERS },
    { ...DEFAULT_STOP_CONDITIONS },
    labSetupFromCheckpoint(ckpt)
  );
  lab.restoreCheckpoint(ckpt);
  return lab;
}

