export const NovapathRequestCapability = {
  OptionsV1: 'lobsterai-options-v1',
} as const;

export type NovapathRequestCapability =
  typeof NovapathRequestCapability[keyof typeof NovapathRequestCapability];

export const NOVAPATH_REQUEST_OPTIONS_FIELD = 'lobsterai_options';
export const NOVAPATH_REQUEST_OPTIONS_VERSION = 1;

const NOVAPATH_REQUEST_CAPABILITY_VALUES = new Set<string>(
  Object.values(NovapathRequestCapability),
);

export const parseNovapathRequestCapabilities = (
  value: unknown,
): NovapathRequestCapability[] | undefined => {
  if (!Array.isArray(value)) return undefined;

  const result: NovapathRequestCapability[] = [];
  const seen = new Set<NovapathRequestCapability>();
  for (const candidate of value) {
    if (
      typeof candidate !== 'string'
      || !NOVAPATH_REQUEST_CAPABILITY_VALUES.has(candidate)
    ) {
      continue;
    }
    const capability = candidate as NovapathRequestCapability;
    if (!seen.has(capability)) {
      seen.add(capability);
      result.push(capability);
    }
  }
  return result.length > 0 ? result : undefined;
};

export const supportsNovapathRequestOptionsV1 = (
  capabilities: readonly NovapathRequestCapability[] | undefined,
): boolean => capabilities?.includes(NovapathRequestCapability.OptionsV1) === true;
