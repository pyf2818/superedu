/** 智能体交互组件统一出口：应用只能从这里引用 */
export { default as AgentPlanPanel } from './AgentPlanPanel.vue';
export { default as AgentActivityFeed } from './AgentActivityFeed.vue';
export { default as AgentOutputStream } from './AgentOutputStream.vue';
export { default as AgentApprovalCard } from './AgentApprovalCard.vue';
export { default as AgentErrorBar } from './AgentErrorBar.vue';
export { default as AgentArtifactCard } from './AgentArtifactCard.vue';
export { default as AgentStage } from './AgentStage.vue';
export { default as AgentComposer } from './AgentComposer.vue';
export { default as AgentTeamStrip } from './AgentTeamStrip.vue';
export { default as AgentQuestionCard } from './AgentQuestionCard.vue';
export { default as ModelBanner } from './ModelBanner.vue';
export { default as WorkspacePicker } from './WorkspacePicker.vue';
export { activeSpace, activateSpace, forgetSpace, rememberSpace, syncSpacesFromBinding, workspaceSpaces } from './workspace-spaces.ts';
export type { WorkspaceSpace } from './workspace-spaces.ts';
export {
  agentLabelOf, appendTurn, bindHistoryBridge, clearHistory, conversationExists, currentSpaceHistory, historyStore,
  consumeNewChat, newChatTarget, notifyWorkspaceChanged, onConversationsChanged, openConversationTurns, refreshHistory, removeHistory, requestNewChat,
  requestOpenHistory, startConversation, takePendingHistory, timeLabel, HISTORY_OPEN_EVENT, NEW_CHAT_EVENT,
} from './history.ts';
export type { ConversationTurn, HistoryEntry } from './history.ts';
export {
  clearSnapshot, createRunControls, createRunFolder, queueSnapshot, readSnapshot, replayTurns, runFollowUp, sliceTurns,
} from './conversation-run.ts';
export type { AgentTurn, FollowUpResult, FoldState } from './conversation-run.ts';
export { recoverTaskProgress, replayFrames } from './conversation-replay.ts';
export { baseName, chatOptions, chooseWorkspace, refreshWorkspace, resetWorkspace, setWebSearch, submitOptions } from './chat-options.ts';
export type { ChatOptionsState } from './chat-options.ts';
export { default as AgentCapabilityPanel } from './AgentCapabilityPanel.vue';
export { useCapabilityCatalog } from './useCapabilityCatalog.ts';
export { default as AgentThread } from './AgentThread.vue';
export { default as AgentChat } from './AgentChat.vue';
export { default as MarkdownBody } from './MarkdownBody.vue';
export { renderMarkdown, plainText } from './markdown.ts';
export { projectTranscript, runningLabel, dedupeCitations } from './transcript.ts';
export type { TranscriptInput, TranscriptRow } from './transcript.ts';
export type { StageSuggestion } from './types.ts';export { default as AgentMindDrawer } from './AgentMindDrawer.vue';
export { default as SkillBuilder } from './SkillBuilder.vue';
export { addMemory, addSkill, addWorkflow, builder, closeBuilder, closeMind, ensureMind, openBuilder, MIND_AGENT_NAMES, mindOpen, minds, openMind, removeSkill, removeWorkflow, setSoul } from './agent-mind.ts';
export type { AgentMemory, AgentMind, AgentSkill, AgentSoul, AgentWorkflow, MindAgentId } from './agent-mind.ts';
export { default as PlanSteps } from './PlanSteps.vue';
export { default as ToolTrace } from './ToolTrace.vue';
export { default as TurnBody } from './TurnBody.vue';
export { applyHighlight, segmentHighlights, shouldHighlight } from './highlight.ts';
export type { HighlightSegment } from './highlight.ts';
export type { MarkdownOptions } from './markdown.ts';
