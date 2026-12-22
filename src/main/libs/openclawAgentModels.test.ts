import path from 'node:path';

import { describe, expect, test, vi } from 'vitest';

import { DefaultAgentAvatarIcon } from '../../shared/agent/avatar';
import {
  buildAgentEntry,
  buildManagedAgentEntries,
  parsePrimaryModelRef,
  resolveManagedSessionModelTarget,
  resolveQualifiedAgentModelRef,
  resolveServerModelRefForRun,
  ServerModelRefResolutionStatus,
  shouldSyncServerModelConfig,
  syncServerModelConfigIfNeeded,
} from './openclawAgentModels';

describe('buildAgentEntry', () => {
  test('emits explicit model.primary for the main agent', () => {
    const result = buildAgentEntry({
      id: 'main',
      name: 'main',
      description: '',
      systemPrompt: '',
      identity: '',
      model: 'novapath-server/deepseek-v3.2',
      workingDirectory: '',
      icon: '',
      skillIds: [],
      enabled: true,
      isDefault: true,
      source: 'custom',
      presetId: '',
      createdAt: 0,
      updatedAt: 0,
    }, 'anthropic/claude-sonnet-4');

    expect(result).toMatchObject({
      id: 'main',
      model: { primary: 'novapath-server/deepseek-v3.2' },
    });
    expect(result).not.toHaveProperty('default');
  });

  test('rewrites stale OpenAI Codex model.primary when available providers moved it', () => {
    const result = buildAgentEntry({
      id: 'main',
      name: 'main',
      description: '',
      systemPrompt: '',
      identity: '',
      model: 'openai-codex/gpt-5.3-codex',
      workingDirectory: '',
      icon: '',
      skillIds: [],
      enabled: true,
      isDefault: true,
      source: 'custom',
      presetId: '',
      createdAt: 0,
      updatedAt: 0,
    }, 'deepseek/deepseek-v4-flash', {
      availableProviders: {
        openai: { models: [{ id: 'gpt-5.3-codex' }] },
      },
    });

    expect(result).toMatchObject({
      id: 'main',
      model: { primary: 'openai/gpt-5.3-codex' },
    });
  });

  test('keeps explicit server model.primary when a custom provider has the same model id', () => {
    const result = buildAgentEntry({
      id: 'main',
      name: 'main',
      description: '',
      systemPrompt: '',
      identity: '',
      model: 'novapath-server/kimi-k2.6',
      workingDirectory: '',
      icon: '',
      skillIds: [],
      enabled: true,
      isDefault: true,
      source: 'custom',
      presetId: '',
      createdAt: 0,
      updatedAt: 0,
    }, 'deepseek/deepseek-v4-flash', {
      availableProviders: {
        moonshot: { models: [{ id: 'kimi-k2.6' }] },
      },
    });

    expect(result).toMatchObject({
      id: 'main',
      model: { primary: 'novapath-server/kimi-k2.6' },
    });
  });

  test('falls back to the default model when agent model is an ambiguous bare id', () => {
    const result = buildAgentEntry({
      id: 'main',
      name: 'main',
      description: '',
      systemPrompt: '',
      identity: '',
      model: 'deepseek-v3.2',
      workingDirectory: '',
      icon: '',
      skillIds: [],
      enabled: true,
      isDefault: true,
      source: 'custom',
      presetId: '',
      createdAt: 0,
      updatedAt: 0,
    }, 'anthropic/claude-sonnet-4');

    expect(result).toMatchObject({
      id: 'main',
      model: { primary: 'anthropic/claude-sonnet-4' },
    });
  });

  test('emits per-agent cwd when a working directory is configured', () => {
    const result = buildAgentEntry({
      id: 'docs',
      name: 'Docs',
      description: '',
      systemPrompt: '',
      identity: '',
      model: '',
      workingDirectory: '/tmp/docs-project',
      icon: '',
      skillIds: [],
      enabled: true,
      isDefault: false,
      source: 'custom',
      presetId: '',
      createdAt: 0,
      updatedAt: 0,
    }, 'anthropic/claude-sonnet-4');

    expect(result).toMatchObject({
      id: 'docs',
      cwd: path.resolve('/tmp/docs-project'),
    });
  });

  test('does not forward designed avatar metadata as an OpenClaw emoji', () => {
    const result = buildAgentEntry({
      id: 'designer',
      name: 'Designer',
      description: '',
      systemPrompt: '',
      identity: '',
      model: '',
      workingDirectory: '',
      icon: DefaultAgentAvatarIcon,
      skillIds: [],
      enabled: true,
      isDefault: false,
      source: 'custom',
      presetId: '',
      createdAt: 0,
      updatedAt: 0,
    }, 'anthropic/claude-sonnet-4');

    const identity = result.identity as Record<string, unknown>;
    expect(identity.name).toBe('Designer');
    expect(identity.emoji).toBeUndefined();
  });

  test('emits display name both as top-level name and identity name', () => {
    const result = buildAgentEntry({
      id: 'writer',
      name: '写作助手',
      description: '',
      systemPrompt: '',
      identity: '',
      model: '',
      workingDirectory: '',
      icon: '',
      skillIds: [],
      enabled: true,
      isDefault: false,
      source: 'custom',
      presetId: '',
      createdAt: 0,
      updatedAt: 0,
    }, 'anthropic/claude-sonnet-4');

    expect(result).toMatchObject({
      id: 'writer',
      name: '写作助手',
      identity: {
        name: '写作助手',
      },
    });
  });

  test('emits subagent allowAgents for configured agent delegation', () => {
    const result = buildAgentEntry({
      id: 'main',
      name: 'main',
      description: '',
      systemPrompt: '',
      identity: '',
      model: '',
      workingDirectory: '',
      icon: '',
      skillIds: [],
      subagentAllowAgentIds: ['writer', 'writer', 'researcher'],
      enabled: true,
      isDefault: true,
      source: 'custom',
      presetId: '',
      createdAt: 0,
      updatedAt: 0,
    }, 'anthropic/claude-sonnet-4');

    expect(result).toMatchObject({
      id: 'main',
      subagents: {
        allowAgents: ['main', 'writer', 'researcher'],
        requireAgentId: true,
      },
    });
  });

  test('omits subagent config when no collaborator agents are selected', () => {
    const result = buildAgentEntry({
      id: 'main',
      name: 'main',
      description: '',
      systemPrompt: '',
      identity: '',
      model: '',
      workingDirectory: '',
      icon: '',
      skillIds: [],
      subagentAllowAgentIds: [],
      enabled: true,
      isDefault: true,
      source: 'custom',
      presetId: '',
      createdAt: 0,
      updatedAt: 0,
    }, 'anthropic/claude-sonnet-4');

    expect(result).not.toHaveProperty('subagents');
  });

  test('does not emit subagent config for self-only collaborator entries', () => {
    const result = buildAgentEntry({
      id: 'main',
      name: 'main',
      description: '',
      systemPrompt: '',
      identity: '',
      model: '',
      workingDirectory: '',
      icon: '',
      skillIds: [],
      subagentAllowAgentIds: ['main'],
      enabled: true,
      isDefault: true,
      source: 'custom',
      presetId: '',
      createdAt: 0,
      updatedAt: 0,
    }, 'anthropic/claude-sonnet-4');

    expect(result).not.toHaveProperty('subagents');
  });
});

describe('buildManagedAgentEntries', () => {
  test('emits explicit model.primary for enabled non-main agents', () => {
    const result = buildManagedAgentEntries({
      agents: [
        {
          id: 'writer',
          name: 'Writer',
          description: '',
          systemPrompt: '',
          identity: '',
          model: 'openai/gpt-4o',
          workingDirectory: '',
          icon: '✍️',
          skillIds: ['docx'],
          enabled: true,
          isDefault: false,
          source: 'custom',
          presetId: '',
          createdAt: 0,
          updatedAt: 0,
        },
      ],
      fallbackPrimaryModel: 'anthropic/claude-sonnet-4',
    });

    expect(result).toContainEqual(expect.objectContaining({
      id: 'writer',
      model: { primary: 'openai/gpt-4o' },
      skills: ['docx'],
    }));
  });

  test('falls back to the default primary model when agent model is empty', () => {
    const result = buildManagedAgentEntries({
      agents: [
        {
          id: 'writer',
          name: 'Writer',
          description: '',
          systemPrompt: '',
          identity: '',
          model: '',
          workingDirectory: '',
          icon: '✍️',
          skillIds: [],
          enabled: true,
          isDefault: false,
          source: 'custom',
          presetId: '',
          createdAt: 0,
          updatedAt: 0,
        },
      ],
      fallbackPrimaryModel: 'anthropic/claude-sonnet-4',
    });

    expect(result[0]).toMatchObject({
      id: 'writer',
      model: { primary: 'anthropic/claude-sonnet-4' },
    });
  });

  test('sets explicit workspace for non-main agents when stateDir is provided', () => {
    const result = buildManagedAgentEntries({
      agents: [
        {
          id: 'crab-boss',
          name: 'CrabBoss',
          description: '',
          systemPrompt: '',
          identity: '',
          model: 'openai/gpt-4o',
          workingDirectory: '',
          icon: '🦀',
          skillIds: [],
          enabled: true,
          isDefault: false,
          source: 'custom',
          presetId: '',
          createdAt: 0,
          updatedAt: 0,
        },
      ],
      fallbackPrimaryModel: 'anthropic/claude-sonnet-4',
      stateDir: '/mock/state',
    });

    expect(result[0]).toMatchObject({
      id: 'crab-boss',
      workspace: expect.stringContaining('workspace-crab-boss'),
    });
  });
});

describe('parsePrimaryModelRef', () => {
  test('parses provider-qualified primary model refs', () => {
    expect(parsePrimaryModelRef('novapath-server/deepseek-v3.2')).toEqual({
      providerId: 'novapath-server',
      modelId: 'deepseek-v3.2',
      primaryModel: 'novapath-server/deepseek-v3.2',
    });
  });

  test('returns null for bare model ids', () => {
    expect(parsePrimaryModelRef('deepseek-v3.2')).toBeNull();
  });
});

describe('resolveManagedSessionModelTarget', () => {
  const availableProviders = {
    'novapath-server': { models: [{ id: 'qwen3.5-plus' }, { id: 'deepseek-v3.2' }] },
    minimax: { models: [{ id: 'MiniMax-M2.7' }] },
  };

  test('uses fallback target when agent model is empty', () => {
    expect(resolveManagedSessionModelTarget({
      agentModel: '',
      fallbackPrimaryModel: 'novapath-server/qwen3.5-plus',
      availableProviders,
    })).toEqual({
      providerId: 'novapath-server',
      modelId: 'qwen3.5-plus',
      primaryModel: 'novapath-server/qwen3.5-plus',
    });
  });

  test('keeps explicit provider-qualified models', () => {
    expect(resolveManagedSessionModelTarget({
      agentModel: 'minimax/MiniMax-M2.7',
      fallbackPrimaryModel: 'novapath-server/qwen3.5-plus',
      availableProviders,
    })).toEqual({
      providerId: 'minimax',
      modelId: 'MiniMax-M2.7',
      primaryModel: 'minimax/MiniMax-M2.7',
    });
  });

  test('resolves bare model ids against available providers', () => {
    expect(resolveManagedSessionModelTarget({
      agentModel: 'deepseek-v3.2',
      fallbackPrimaryModel: 'novapath-server/qwen3.5-plus',
      availableProviders,
    })).toEqual({
      providerId: 'novapath-server',
      modelId: 'deepseek-v3.2',
      primaryModel: 'novapath-server/deepseek-v3.2',
    });
  });

  test('falls back to current provider when bare model cannot be resolved uniquely', () => {
    expect(resolveManagedSessionModelTarget({
      agentModel: 'unknown-model',
      fallbackPrimaryModel: 'novapath-server/qwen3.5-plus',
      availableProviders,
      currentProviderId: 'novapath-server',
    })).toEqual({
      providerId: 'novapath-server',
      modelId: 'unknown-model',
      primaryModel: 'novapath-server/unknown-model',
    });
  });
});

describe('resolveQualifiedAgentModelRef', () => {
  test('qualifies bare model ids when exactly one provider matches', () => {
    expect(resolveQualifiedAgentModelRef({
      agentModel: 'deepseek-v3.2',
      availableProviders: {
        'novapath-server': { models: [{ id: 'deepseek-v3.2' }] },
        minimax: { models: [{ id: 'MiniMax-M2.7' }] },
      },
    })).toEqual({
      status: 'qualified',
      primaryModel: 'novapath-server/deepseek-v3.2',
    });
  });

  test('does not auto-qualify bare model ids when multiple providers match', () => {
    expect(resolveQualifiedAgentModelRef({
      agentModel: 'deepseek-v3.2',
      availableProviders: {
        anthropic: { models: [{ id: 'deepseek-v3.2' }] },
        'novapath-server': { models: [{ id: 'deepseek-v3.2' }] },
      },
    })).toEqual({
      status: 'ambiguous',
      modelId: 'deepseek-v3.2',
      providerIds: ['anthropic', 'novapath-server'],
    });
  });

  test('rewrites legacy OpenAI Codex qualified refs when the model moved to one provider', () => {
    expect(resolveQualifiedAgentModelRef({
      agentModel: 'openai-codex/gpt-5.3-codex',
      availableProviders: {
        openai: { models: [{ id: 'gpt-5.3-codex' }] },
      },
    })).toEqual({
      status: 'qualified',
      primaryModel: 'openai/gpt-5.3-codex',
    });
  });

  test('rewrites MiniMax API refs to the portal provider when OAuth provider is configured', () => {
    expect(resolveQualifiedAgentModelRef({
      agentModel: 'minimax/MiniMax-M3',
      availableProviders: {
        'minimax-portal': { models: [{ id: 'MiniMax-M3' }] },
      },
    })).toEqual({
      status: 'qualified',
      primaryModel: 'minimax-portal/MiniMax-M3',
    });
  });

  test('keeps explicit server refs when a custom provider has the same model id', () => {
    expect(resolveQualifiedAgentModelRef({
      agentModel: 'novapath-server/kimi-k2.6',
      availableProviders: {
        moonshot: { models: [{ id: 'kimi-k2.6' }] },
      },
    })).toEqual({
      status: 'qualified',
      primaryModel: 'novapath-server/kimi-k2.6',
    });
  });
});

describe('resolveServerModelRefForRun', () => {
  const isKnownPackageKimiK3 = (modelId: string): boolean =>
    modelId.toLowerCase() === 'kimi-k3-youdaoinner';

  test('keeps an explicitly qualified custom model non-server when the package uses the same id', () => {
    expect(resolveServerModelRefForRun({
      modelRef: 'custom_0/kimi-k3-YoudaoInner',
      availableProviders: {
        custom_0: { models: [{ id: 'kimi-k3-YoudaoInner' }] },
        'novapath-server': { models: [{ id: 'kimi-k3-YoudaoInner' }] },
      },
      isKnownServerModelCandidate: isKnownPackageKimiK3,
    })).toEqual({
      status: ServerModelRefResolutionStatus.NonServer,
      modelId: 'kimi-k3-YoudaoInner',
      providerIds: ['custom_0'],
    });
  });

  test('fails closed for a historical bare id shared by a custom and package provider', () => {
    expect(resolveServerModelRefForRun({
      modelRef: 'kimi-k3-YoudaoInner',
      availableProviders: {
        custom_0: { models: [{ id: 'kimi-k3-YoudaoInner' }] },
        'novapath-server': { models: [{ id: 'kimi-k3-YoudaoInner' }] },
      },
      isKnownServerModelCandidate: isKnownPackageKimiK3,
    })).toEqual({
      status: ServerModelRefResolutionStatus.Ambiguous,
      modelId: 'kimi-k3-YoudaoInner',
      providerIds: ['custom_0', 'novapath-server'],
    });
  });

  test('resolves a bare package-only id to novapath-server', () => {
    expect(resolveServerModelRefForRun({
      modelRef: 'kimi-k3-YoudaoInner',
      availableProviders: {
        'novapath-server': { models: [{ id: 'kimi-k3-YoudaoInner' }] },
      },
      isKnownServerModelCandidate: isKnownPackageKimiK3,
    })).toEqual({
      status: ServerModelRefResolutionStatus.Server,
      modelId: 'kimi-k3-YoudaoInner',
      primaryModel: 'novapath-server/kimi-k3-YoudaoInner',
    });
  });

  test('requires a catalog refresh before accepting a known bare package id as custom', () => {
    expect(resolveServerModelRefForRun({
      modelRef: 'kimi-k3-YoudaoInner',
      availableProviders: {
        custom_0: { models: [{ id: 'kimi-k3-YoudaoInner' }] },
      },
      isKnownServerModelCandidate: isKnownPackageKimiK3,
    })).toEqual({
      status: ServerModelRefResolutionStatus.RefreshRequired,
      modelId: 'kimi-k3-YoudaoInner',
    });
  });

  test('allows an ordinary bare custom K3 id that is not a package-only id', () => {
    expect(resolveServerModelRefForRun({
      modelRef: 'kimi-k3',
      availableProviders: {
        custom_0: { models: [{ id: 'kimi-k3' }] },
      },
      isKnownServerModelCandidate: isKnownPackageKimiK3,
    })).toEqual({
      status: ServerModelRefResolutionStatus.NonServer,
      modelId: 'kimi-k3',
      providerIds: ['custom_0'],
    });
  });

  test('allows ordinary non-server refs without a server metadata gate', () => {
    expect(resolveServerModelRefForRun({
      modelRef: 'moonshot/kimi-k3',
      availableProviders: {},
      isKnownServerModelCandidate: isKnownPackageKimiK3,
    })).toEqual({
      status: ServerModelRefResolutionStatus.NonServer,
      modelId: 'kimi-k3',
      providerIds: ['moonshot'],
    });
  });
});

describe('shouldSyncServerModelConfig', () => {
  test('forces a second sync attempt after the first failed even when cache and model ids are unchanged', async () => {
    const sync = vi.fn()
      .mockResolvedValueOnce({ success: false, error: 'first sync failed' })
      .mockResolvedValueOnce({ success: false, error: 'second sync failed' });
    const runPreflightSync = async (): Promise<void> => {
      await syncServerModelConfigIfNeeded({
        metadataChanged: false,
        modelsMissingFromConfig: false,
        forceConfigSync: true,
        sync,
      });
    };

    await expect(runPreflightSync()).rejects.toThrow('first sync failed');
    await expect(runPreflightSync()).rejects.toThrow('second sync failed');
    expect(sync).toHaveBeenCalledTimes(2);
  });

  test('still skips an ordinary unchanged non-preflight sync', () => {
    expect(shouldSyncServerModelConfig({
      metadataChanged: false,
      modelsMissingFromConfig: false,
    })).toBe(false);
  });
});
