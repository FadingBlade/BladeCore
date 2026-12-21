// Public entry point for BladeCore core modules.
export { createLifecycle } from "./lifecycle.js";
export { createEventBus, CORE_EVENTS } from "./events.js";
export {
  createMessageRouter,
  sendRequest,
  createEnvelope,
  validateEnvelope,
  classifySender,
  MessageError,
} from "./messaging.js";
export {
  getCapabilityReport,
  detectBrowser,
  supportsStorage,
  supportsSyncStorage,
  supportsSessionStorage,
  supportsRuntimeMessaging,
  supportsAlarms,
  supportsNotifications,
  supportsOffscreenDocuments,
  supportsIdentity,
  supportsOptionalPermissions,
  supportsSystemTheme,
} from "./compatibility.js";
