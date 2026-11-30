import { IconFlame, IconSnowflake, IconSparkle } from '../../../components/icons/index.js';

export const TEMPERATURE_META = {
  Quente: { icon: IconFlame, className: 'text-critical-active bg-critical/15' },
  Morno: { icon: IconSparkle, className: 'text-warning-active bg-warning/15' },
  Frio: { icon: IconSnowflake, className: 'text-brand-active bg-brand/15' },
} as const;
