import { KeyRound, ServerCog, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import type { ProviderEndpointSettings, ProviderId, ProviderSettings } from "../types/chat";
import {
  DEFAULT_MODEL_BY_PROVIDER,
  MODEL_OPTIONS_BY_PROVIDER,
  PROVIDER_IDS,
  PROVIDER_LABELS,
  providerSupportsApiKey
} from "../utils/providerSettings";

interface SettingsPageProps {
  providerSettings: ProviderSettings;
  endpointSettings: ProviderEndpointSettings;
  apiKeyStatus: Record<ProviderId, boolean>;
  onSaveProviderSettings: (settings: ProviderSettings) => void;
  onSaveEndpointSettings: (settings: ProviderEndpointSettings) => void;
  onSaveApiKey: (provider: ProviderId, apiKey: string) => Promise<void>;
  onDeleteApiKey: (provider: ProviderId) => Promise<void>;
}

export function SettingsPage({
  providerSettings,
  endpointSettings,
  apiKeyStatus,
  onSaveProviderSettings,
  onSaveEndpointSettings,
  onSaveApiKey,
  onDeleteApiKey
}: SettingsPageProps) {
  const [provider, setProvider] = useState<ProviderId>(providerSettings.provider);
  const [model, setModel] = useState(providerSettings.model);
  const [apiKeys, setApiKeys] = useState<Record<ProviderId, string>>({
    openai: "",
    anthropic: "",
    gemini: "",
    openrouter: "",
    custom: "",
    ollama: "",
    deepseek: ""
  });
  const [endpointDraft, setEndpointDraft] = useState<ProviderEndpointSettings>(endpointSettings);
  const [savingKey, setSavingKey] = useState(false);
  const [keyMessage, setKeyMessage] = useState<string | null>(null);

  useEffect(() => {
    setProvider(providerSettings.provider);
    setModel(providerSettings.model);
  }, [providerSettings.model, providerSettings.provider]);

  useEffect(() => {
    setEndpointDraft(endpointSettings);
  }, [endpointSettings]);

  const changeProvider = (nextProvider: ProviderId) => {
    setProvider(nextProvider);
    setModel(DEFAULT_MODEL_BY_PROVIDER[nextProvider]);
  };

  const saveApiKey = async (keyProvider: ProviderId) => {
    const apiKey = apiKeys[keyProvider].trim();
    if (!apiKey) {
      return;
    }

    setSavingKey(true);
    setKeyMessage(null);
    try {
      await onSaveApiKey(keyProvider, apiKey);
      setApiKeys((current) => ({ ...current, [keyProvider]: "" }));
      setKeyMessage(`${PROVIDER_LABELS[keyProvider]} key saved`);
    } catch (error) {
      setKeyMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setSavingKey(false);
    }
  };

  const removeApiKey = async (keyProvider: ProviderId) => {
    setSavingKey(true);
    setKeyMessage(null);
    try {
      await onDeleteApiKey(keyProvider);
      setKeyMessage(`${PROVIDER_LABELS[keyProvider]} key removed`);
    } catch (error) {
      setKeyMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setSavingKey(false);
    }
  };

  return (
    <section className="settings-page" aria-label="Settings">
      <header className="settings-header">
        <div>
          <div className="page-kicker">Settings</div>
          <h1>Providers and workspace preferences</h1>
        </div>
      </header>

      <div className="settings-grid">
        <section className="settings-section">
          <div className="settings-section-heading">
            <KeyRound size={18} />
            <span>API Keys</span>
          </div>
          {PROVIDER_IDS.filter(providerSupportsApiKey).map((keyProvider) => (
            <div className="api-key-block" key={keyProvider}>
              <label className="field">
                <span>{PROVIDER_LABELS[keyProvider]}</span>
                <input
                  type="password"
                  value={apiKeys[keyProvider]}
                  placeholder={
                    apiKeyStatus[keyProvider]
                      ? "Stored in keychain"
                      : keyProvider === "custom"
                        ? "Optional bearer token"
                        : "API key"
                  }
                  onChange={(event) =>
                    setApiKeys((current) => ({ ...current, [keyProvider]: event.target.value }))
                  }
                />
              </label>
              <div className="settings-actions">
                <button
                  className="toolbar-button"
                  type="button"
                  onClick={() => void saveApiKey(keyProvider)}
                  disabled={savingKey}
                >
                  Save
                </button>
                <button
                  className="toolbar-button muted"
                  type="button"
                  onClick={() => void removeApiKey(keyProvider)}
                  disabled={savingKey || !apiKeyStatus[keyProvider]}
                >
                  Remove
                </button>
              </div>
              <div className={apiKeyStatus[keyProvider] ? "settings-note success" : "settings-note"}>
                {apiKeyStatus[keyProvider]
                  ? "Key available"
                  : keyProvider === "custom"
                    ? "No key saved, requests will be sent without auth"
                    : "No key saved"}
              </div>
            </div>
          ))}
          {keyMessage ? <div className="settings-note success">{keyMessage}</div> : null}
        </section>

        <section className="settings-section">
          <div className="settings-section-heading">
            <ServerCog size={18} />
            <span>Providers</span>
          </div>
          <label className="field">
            <span>Default provider</span>
            <select
              value={provider}
              onChange={(event) => changeProvider(event.target.value as ProviderId)}
            >
              {PROVIDER_IDS.map((providerId) => (
                <option value={providerId} key={providerId}>
                  {PROVIDER_LABELS[providerId]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Model</span>
            <input
              list="provider-model-options"
              value={model}
              onChange={(event) => setModel(event.target.value)}
            />
            <datalist id="provider-model-options">
              {MODEL_OPTIONS_BY_PROVIDER[provider].map((modelId) => (
                <option value={modelId} key={modelId} />
              ))}
            </datalist>
          </label>
          <label className="field">
            <span>Ollama base URL</span>
            <input
              value={endpointDraft.ollamaBaseUrl}
              onChange={(event) =>
                setEndpointDraft((current) => ({ ...current, ollamaBaseUrl: event.target.value }))
              }
            />
          </label>
          <label className="field">
            <span>Custom base URL</span>
            <input
              value={endpointDraft.customBaseUrl}
              onChange={(event) =>
                setEndpointDraft((current) => ({ ...current, customBaseUrl: event.target.value }))
              }
            />
          </label>
          <button
            className="toolbar-button"
            type="button"
            onClick={() => {
              onSaveEndpointSettings(endpointDraft);
              onSaveProviderSettings({ provider, model });
            }}
          >
            Save provider
          </button>
        </section>

        <section className="settings-section">
          <div className="settings-section-heading">
            <ShieldCheck size={18} />
            <span>Approvals</span>
          </div>
          <label className="toggle-row">
            <input type="checkbox" checked disabled />
            <span>Require diff review before AI edits</span>
          </label>
          <label className="toggle-row">
            <input type="checkbox" checked disabled />
            <span>Require approval before AI commands</span>
          </label>
        </section>
      </div>
    </section>
  );
}
