'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MODE_TO_NATIVE = new Map([['auto-edit', 'acceptEdits'], ['yolo', 'yolo']]);
const MODE_TO_DESKTOP = new Map([['acceptEdits', 'auto-edit'], ['bypassPermissions', 'yolo']]);

function nativeMode(id) {
  return MODE_TO_NATIVE.get(id) || id;
}

function desktopMode(id) {
  return MODE_TO_DESKTOP.get(id) || id;
}

function routeCatalog(configDir) {
  try {
    const { providers = {} } = JSON.parse(fs.readFileSync(path.join(configDir, 'settings.json'), 'utf8'));
    const all = Object.entries(providers).flatMap(([providerId, provider]) =>
      (provider.models || []).map((model) => ({
        nativeId: providerId + '/' + model.model,
        name: model.displayName || model.model,
        baseModelId: model.model,
        baseUrl: provider.baseUrl,
        contextLimit: model.contextWindow,
      })),
    );
    const counts = new Map();
    for (const route of all) counts.set(route.baseModelId, (counts.get(route.baseModelId) || 0) + 1);
    return new Map(all.map((route) => [route.nativeId, {
      ...route,
      id: (counts.get(route.baseModelId) === 1 ? route.baseModelId : route.nativeId) + '(openai)',
    }]));
  } catch {
    return new Map();
  }
}

function projectSession(state, configDir) {
  const routes = routeCatalog(configDir);
  const rawModels = state.models;
  const toId = (id) => routes.get(id)?.id || id;
  const modes = state.modes && {
    currentModeId: desktopMode(state.modes.currentModeId),
    availableModes: state.modes.availableModes.map((mode) => ({ ...mode, id: desktopMode(mode.id) })),
  };
  const models = rawModels && {
    currentModelId: toId(rawModels.currentModelId),
    availableModels: rawModels.availableModels.map((model) => {
      const route = routes.get(model.modelId);
      return {
        ...model,
        modelId: toId(model.modelId),
        _meta: {
          authType: 'openai',
          baseModelId: route?.baseModelId || model.modelId,
          baseUrl: route?.baseUrl,
          contextLimit: route?.contextLimit,
          isRuntime: !route,
        },
      };
    }),
  };
  const configOptions = state.configOptions?.map((option) => {
    const translate = option.id === 'mode' ? desktopMode : option.id === 'model' ? toId : null;
    if (!translate) return option;
    return {
      ...option,
      currentValue: translate(option.currentValue),
      options: option.options.map((entry) => ({ ...entry, value: translate(entry.value) })),
    };
  });
  return { models, modes, configOptions };
}

function nativeModel(value, configDir) {
  const routes = routeCatalog(configDir);
  for (const route of routes.values()) if (route.id === value) return route.nativeId;
  return value;
}

module.exports = { desktopMode, nativeMode, nativeModel, projectSession, routeCatalog };
