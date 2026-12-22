import { SERVICE_URLS } from '../config/server';

export const LogReporterEndpoint = {
  YoudaoAnalyzer: SERVICE_URLS.analytics,
} as const;

export const LogReporterProduct = {
  Novapath: 'wisdom',
} as const;

export const LogReporterCategory = {
  Actions: 'actions',
} as const;

export const LogReporterActionPrefix = {
  Novapath: 'novapath_',
} as const;

export const LogReporterAction = {
  ExpertJourney: 'novapath_expert_journey',
  TaskLifecycle: 'novapath_task_lifecycle',
  CapabilityUse: 'novapath_capability_use',
  MediaLifecycle: 'novapath_media_lifecycle',
  ArtifactDelivery: 'novapath_artifact_delivery',
  AgentCreateAction: 'novapath_agent_create_action',
  AgentSettingsAction: 'novapath_agent_settings_action',
  AgentEngineMaintenanceAction: 'novapath_agent_engine_maintenance_action',
  AgentEngineSettingChanged: 'novapath_agent_engine_setting_changed',
  AboutAction: 'novapath_about_action',
  AccountMenuAction: 'novapath_account_menu_action',
  AppStarted: 'novapath_app_started',
  ProcessMemorySnapshot: 'novapath_process_memory_snapshot',
  AppUninstalled: 'novapath_app_uninstalled',
  AppearanceSettingChanged: 'novapath_appearance_setting_changed',
  ArtifactPreviewAction: 'novapath_artifact_preview_action',
  ActivityClaimClick: 'novapath_activity_claim_click',
  ActivityClaimFail: 'novapath_activity_claim_fail',
  ActivityClaimSuccess: 'novapath_activity_claim_success',
  ActivityEntryClick: 'novapath_activity_entry_click',
  ActivityLoginRedirect: 'novapath_activity_login_redirect',
  ActivityLoginSuccess: 'novapath_activity_login_success',
  ActivityPopupClose: 'novapath_activity_popup_close',
  ActivityPopupExposure: 'novapath_activity_popup_exposure',
  AuthLifecycle: 'novapath_auth_lifecycle',
  BrowserSettingChanged: 'novapath_browser_setting_changed',
  CustomModelConnectionTested: 'novapath_custom_model_connection_tested',
  CustomModelSettingsSaved: 'novapath_custom_model_settings_saved',
  ConversationBlockAction: 'novapath_conversation_block_action',
  ConversationMessageAction: 'novapath_conversation_message_action',
  ConversationNavigationAction: 'novapath_conversation_navigation_action',
  DailyCheckInAction: 'novapath_daily_check_in_action',
  DesktopCompanionAction: 'novapath_desktop_companion_action',
  DesktopCompanionSettingChanged: 'novapath_desktop_companion_setting_changed',
  DesktopCompanionTask: 'novapath_desktop_companion_task',
  DesktopCompanionTool: 'novapath_desktop_companion_tool',
  DesktopCompanionHint: 'novapath_desktop_companion_hint',
  DesktopCompanionFileDrop: 'novapath_desktop_companion_file_drop',
  DreamingSettingChanged: 'novapath_dreaming_setting_changed',
  DshAction: 'novapath_dsh_action',
  DshRuntimeLifecycle: 'novapath_dsh_runtime_lifecycle',
  DshModelRequest: 'novapath_dsh_model_request',
  EmailSkillConnectionTested: 'novapath_email_skill_connection_tested',
  EmailSkillSettingsSaved: 'novapath_email_skill_settings_saved',
  ExpertKitAction: 'novapath_expert_kit_action',
  ExpertKitSelected: 'novapath_expert_kit_selected',
  ExperimentalSettingChanged: 'novapath_experimental_setting_changed',
  GeneralSettingChanged: 'novapath_general_setting_changed',
  ImConnectionTested: 'novapath_im_connection_tested',
  ImGatewayToggled: 'novapath_im_gateway_toggled',
  ImInstanceChanged: 'novapath_im_instance_changed',
  ImPromptSubmit: 'novapath_im_prompt_submit',
  ImSettingsSaved: 'novapath_im_settings_saved',
  LibraryAction: 'novapath_library_action',
  LowCreditSidebarOfferExposure: 'novapath_low_credit_sidebar_offer_exposure',
  LowCreditSidebarRechargeClick: 'novapath_low_credit_sidebar_recharge_click',
  LowCreditSidebarSubscriptionClick: 'novapath_low_credit_sidebar_subscription_click',
  LowCreditSidebarCloseClick: 'novapath_low_credit_sidebar_close_click',
  LowCreditTaskOfferExposure: 'novapath_low_credit_task_offer_exposure',
  LowCreditTaskPurchaseClick: 'novapath_low_credit_task_purchase_click',
  MemoryEntryChanged: 'novapath_memory_entry_changed',
  MemorySettingChanged: 'novapath_memory_setting_changed',
  McpEnabled: 'novapath_mcp_enabled',
  McpAction: 'novapath_mcp_action',
  ModelSelected: 'novapath_model_selected',
  OnboardingAction: 'novapath_onboarding_action',
  PlanModeEnabled: 'novapath_plan_mode_enabled',
  PluginAction: 'novapath_plugin_action',
  PluginSettingsSaved: 'novapath_plugin_settings_saved',
  PublishingDialogAction: 'novapath_publishing_dialog_action',
  PublishingDialogExposure: 'novapath_publishing_dialog_exposure',
  PublishingEntryAction: 'novapath_publishing_entry_action',
  PublishingOperationResult: 'novapath_publishing_operation_result',
  PublishingRecoveryCtaAction: 'novapath_publishing_recovery_cta_action',
  PublishingRecoveryCtaExposure: 'novapath_publishing_recovery_cta_exposure',
  PublishingRecoveryResult: 'novapath_publishing_recovery_result',
  PublishingSubscriptionObserved: 'novapath_publishing_subscription_observed',
  PublishShareResult: 'novapath_publish_share_result',
  PublishCopyShareLink: 'novapath_publish_copy_share_link',
  PublishDeploymentResult: 'novapath_publish_deployment_result',
  PublishCopyDeployLink: 'novapath_publish_copy_deploy_link',
  DeploymentEditorExposure: 'novapath_deployment_editor_exposure',
  DeploymentEditorAction: 'novapath_deployment_editor_action',
  DeploymentStatusExposure: 'novapath_deployment_status_exposure',
  DeploymentStatusAction: 'novapath_deployment_status_action',
  PromptControlAction: 'novapath_prompt_control_action',
  PromptSubmit: 'novapath_prompt_submit',
  PromptTemplateAction: 'novapath_prompt_template_action',
  ShortcutSettingChanged: 'novapath_shortcut_setting_changed',
  SidebarAction: 'novapath_sidebar_action',
  SkillAction: 'novapath_skill_action',
  SkillEnabled: 'novapath_skill_enabled',
  ScheduledTaskAction: 'novapath_scheduled_task_action',
  TaskSearchAction: 'novapath_task_search_action',
  UsageAnalyticsEnabled: 'novapath_usage_analytics_enabled',
} as const;

export const PublishingRecoveryAnalyticsInteractionType = {
  RecoveryCta: 'recovery_cta',
} as const;

export type PublishingRecoveryAnalyticsInteractionType =
  typeof PublishingRecoveryAnalyticsInteractionType[
    keyof typeof PublishingRecoveryAnalyticsInteractionType
  ];

export const PublishingRecoveryAnalyticsSurface = {
  TaskFileShareDialog: 'task_file_share_dialog',
  TaskSiteDeploymentDialog: 'task_site_deployment_dialog',
  LibraryCloudList: 'library_cloud_list',
  LibraryFileDetail: 'library_file_detail',
  LibrarySiteDetail: 'library_site_detail',
} as const;

export type PublishingRecoveryAnalyticsSurface =
  typeof PublishingRecoveryAnalyticsSurface[keyof typeof PublishingRecoveryAnalyticsSurface];

export const PublishingRecoveryAnalyticsOutcome = {
  Restored: 'restored',
  RedeployReady: 'redeploy_ready',
  RetryExhausted: 'retry_exhausted',
  ResourceUnavailable: 'resource_unavailable',
} as const;

export type PublishingRecoveryAnalyticsOutcome =
  typeof PublishingRecoveryAnalyticsOutcome[keyof typeof PublishingRecoveryAnalyticsOutcome];

export type LogEventAction = `${typeof LogReporterActionPrefix.Novapath}${string}`;

export const LogReporterEntry = {
  PromptToolsMenu: 'prompt_tools_menu',
} as const;

export const LogReporterSource = {
  OpenClawChannel: 'openclaw_channel',
  DshChannel: 'dsh_channel',
  SettingsExperimental: 'settings_experimental',
} as const;

export const PromptAnalyticsSurface = {
  Home: 'home',
  Conversation: 'conversation',
  DesktopCompanion: 'desktop_companion',
} as const;

export type PromptAnalyticsSurface =
  typeof PromptAnalyticsSurface[keyof typeof PromptAnalyticsSurface];

export const PromptAnalyticsConversationState = {
  NewTask: 'new_task',
  ContinueSession: 'continue_session',
} as const;

export type PromptAnalyticsConversationState =
  typeof PromptAnalyticsConversationState[keyof typeof PromptAnalyticsConversationState];

export const LogReporterStoreKey = {
  AppConfig: 'app_config',
  AuthUser: 'auth_user',
  InstallationUuid: 'installation_uuid',
} as const;
