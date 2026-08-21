/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { generateUuid } from '../../../../base/common/uuid.js';
import { toAgentMessageDelegationMeta } from '../../common/meta/agentMessageDelegationMeta.js';
import { toToolCallMeta } from '../../common/meta/agentToolCallMeta.js';
import { SessionServerToolName } from '../../common/serverToolNames.js';
import {
	MessageKind,
	ResponsePartKind,
	ToolCallConfirmationReason,
	ToolCallStatus,
	ToolResultContentType,
	type ResponsePart,
	type ToolCallResponsePart,
	type ToolResultContent,
	type Turn,
	type ModelSelection,
} from '../../common/state/sessionState.js';
import {
	describeFileChange,
	describeWebSearch,
	codexCompactionLabels,
	codexImageGenerationLabels,
	fileChangeOutput,
	mapCodexTurnError,
	turnStateFromStatus,
	webSearchInvocationMessage,
	webSearchPastTenseMessage,
} from './codexMapAppServerEvents.js';
import { unwrapShellInvocation } from './codexShellCommand.js';
import { parseCodexDelegation } from './codexDelegation.js';
import { buildCodexThreadOpenLink, extractCodexCreatedThreadDirectives, getCodexThreadCoordinationCall, type ICodexThreadCoordinationCall } from './codexThreadCoordination.js';
import { getServerToolDisplay } from '../shared/serverToolGroups.js';
import type { Thread } from './protocol/generated/v2/Thread.js';
import type { ThreadItem } from './protocol/generated/v2/ThreadItem.js';
import type { Turn as CodexTurn } from './protocol/generated/v2/Turn.js';
consoleObservableLogger = new ConsoleObservableLogger();

/**
 * Reconstruct protocol {@link Turn}s from codex's `thread/read` response.
 *
 * Codex stores each conversation as a stream of {@link CodexTurn}, each
 * with an array of {@link ThreadItem}s. We collapse that into the agent
 * host's turn shape: each user message opens a turn; subsequent assistant
 * items become response parts on that turn until `turn/completed` closes it.
 *
 * Produces:
 *  - `userMessage`      → opens a `Turn` with `userMessage: { text }`
 *  - `agentMessage`     → `MarkdownResponsePart` with the full text
 *  - `commandExecution` → completed terminal `ToolCallResponsePart`
 *  - `webSearch`        → completed web-search `ToolCallResponsePart`
 *  - `imageGeneration`  → completed image-generation `ToolCallResponsePart`
 *  - `fileChange`       → completed file-edit `ToolCallResponsePart`
 *  - thread coordination tools → completed session-link `ToolCallResponsePart`
 *  - `contextCompaction` → completed compaction `ToolCallResponsePart`
 *  - everything else    → currently dropped (reasoning/plan/mcp/collab)
 *
 * Mirrors the live mapper's translation kernel — including the sandbox
 * pre-flight coalescing (see {@link codexMapAppServerEvents}) — so restored
 * sessions render identically to active ones.
 */
export function replayThreadToTurns(
	thread: Thread,
	modelsByTurnId?: ReadonlyMap<string, ModelSelection>,
	_threadCoordinationByTurnId?: ReadonlyMap<string, readonly ICodexThreadCoordinationCall[]>,
): Turn[] {
	const turns: Turn[] = [];
	for (const codexTurn of thread.turns ?? []) {
		const turn = replayTurnToTurn(
			codexTurn,
			modelsByTurnId?.get(codexTurn.id),
			_threadCoordinationByTurnId?.get(codexTurn.id),
		);
		if (turn) {
			turns.push(turn);
		}
	}
	return turns;
}

/** A completed `commandExecution` item narrowed to its terminal fields. */
type CommandExecutionItem = Extract<ThreadItem, { type: 'commandExecution' }>;

function replayTurnToTurn(codexTurn: CodexTurn, model: ModelSelection | undefined, rolloutCoordination: readonly ICodexThreadCoordinationCall[] | undefined): Turn | undefined {
	let userText = '';
	consoleObservableLogger.debug(`replayTurnToTurn(codexTurn=${codexTurn},model=${model},rolloutCoordination=${rolloutCoordination}): userText → ${userText}`);
	const parts: ResponsePart[] = [];
	const linkedCreatedThreadIds = new Set<string>();
	consoleObservableLogger.debug(`replayTurnToTurn(codexTurn=${codexTurn},model=${model},rolloutCoordination=${rolloutCoordination}): linkedCreatedThreadIds → ${linkedCreatedThreadIds}`);
	const remainingRolloutCoordination = new Map<string, number>();
	consoleObservableLogger.debug(`replayTurnToTurn(codexTurn=${codexTurn},model=${model},rolloutCoordination=${rolloutCoordination}): remainingRolloutCoordination → ${remainingRolloutCoordination}`);
	for (const coordination of rolloutCoordination ?? []) {
		consoleObservableLogger.debug(`>>> Entering replayTurnToTurn(codexTurn=${codexTurn},model=${model},rolloutCoordination=${rolloutCoordination})`);
		const key = threadCoordinationKey(coordination);
		remainingRolloutCoordination.set(key, (remainingRolloutCoordination.get(key) ?? 0) + 1);
		if (coordination.toolName === SessionServerToolName.CreateSession) {
			linkedCreatedThreadIds.add(coordination.targetThreadId);
		}
		consoleObservableLogger.debug(`<<< Exiting replayTurnToTurn(codexTurn=${codexTurn},model=${model},rolloutCoordination=${rolloutCoordination})`);
		parts.push(threadCoordinationToolCallPart(coordination));
	}
	// Separate consecutive agent messages so the chat model's separator-less
	// markdown coalescing keeps a following heading on its own line.
	let agentMessageCount = 0;
	// A successful command that produced no output may be a sandbox pre-flight
	// that codex immediately re-ran under an approval prompt (same command, new
	// item). Defer emitting it so the re-run can coalesce into a single box —
	// mirroring the live mapper's `pendingPreflight` state machine.
	let pendingPreflight: { command: string; item: CommandExecutionItem } | undefined;
	const flushPreflight = () => {
		consoleObservableLogger.debug('>>> Entering flushPreflight()');
		if (pendingPreflight) {
			parts.push(shellToolCallPart(pendingPreflight.item, pendingPreflight.command));
			pendingPreflight = undefined;
			consoleObservableLogger.debug('<<< Exiting flushPreflight()');
		}
	};

	for (const item of codexTurn.items ?? []) {
		if (item.type === 'commandExecution') {
			const command = unwrapShellInvocation(item.command ?? '');
			consoleObservableLogger.debug(`replayTurnToTurn(codexTurn=${codexTurn},model=${model},rolloutCoordination=${rolloutCoordination}): command → ${command}`);
			if (pendingPreflight && pendingPreflight.command === command) {
				// Escalated re-run of the deferred pre-flight: render only this
				// item (it carries the real output/approval), dropping the
				// output-less pre-flight box.
				pendingPreflight = undefined;
				parts.push(shellToolCallPart(item, command));
				continue;
			}
			flushPreflight();
			const success = item.status === 'completed' && (item.exitCode === 0 || item.exitCode === null);
			consoleObservableLogger.debug(`replayTurnToTurn(codexTurn=${codexTurn},model=${model},rolloutCoordination=${rolloutCoordination}): success → ${success}`);
			const output = item.aggregatedOutput ?? '';
			consoleObservableLogger.debug(`replayTurnToTurn(codexTurn=${codexTurn},model=${model},rolloutCoordination=${rolloutCoordination}): output → ${output}`);
			if (success && !output) {
				pendingPreflight = { command, item };
				continue;
			}
			parts.push(shellToolCallPart(item, command));
			continue;
		}

		// Any other item supersedes a deferred pre-flight: finalize it first so
		// a genuinely output-less command still renders as a single box.
		flushPreflight();

		if (item.type === 'userMessage') {
			const collected: string[] = [];
			for (const c of item.content) {
				if (c.type === 'text') {
					collected.push(c.text);
				}
			}
			if (collected.length > 0) {
				userText = collected.join('\n\n');
			}
		} else if (item.type === 'agentMessage') {
			const message = extractCodexCreatedThreadDirectives(item.text ?? '');
			consoleObservableLogger.debug(`replayTurnToTurn(codexTurn=${codexTurn},model=${model},rolloutCoordination=${rolloutCoordination}): message → ${message}`);
			if (message.text.length > 0) {
				const separator = agentMessageCount > 0 ? '\n\n' : '';
				consoleObservableLogger.debug(`replayTurnToTurn(codexTurn=${codexTurn},model=${model},rolloutCoordination=${rolloutCoordination}): separator → ${separator}`);
				agentMessageCount++;
				parts.push({
					kind: ResponsePartKind.Markdown,
					id: generateUuid(),
					content: separator + message.text,
				});
			}
			for (const threadId of message.threadIds) {
				if (!linkedCreatedThreadIds.has(threadId)) {
					linkedCreatedThreadIds.add(threadId);
					parts.push(threadCoordinationToolCallPart({
						toolName: SessionServerToolName.CreateSession,
						targetThreadId: threadId,
						openLink: buildCodexThreadOpenLink(threadId),
						toolInput: { prompt: getServerToolPastTenseMessage(SessionServerToolName.CreateSession) },
					}));
				}
			}
		} else if (item.type === 'webSearch') {
			parts.push(webSearchToolCallPart(item));
		} else if (item.type === 'imageGeneration') {
			parts.push(imageGenerationToolCallPart(item));
		} else if (item.type === 'fileChange') {
			parts.push(fileChangeToolCallPart(item));
		} else if (item.type === 'dynamicToolCall') {
			const coordination = getCodexThreadCoordinationCall(item);
			consoleObservableLogger.debug(`replayTurnToTurn(codexTurn=${codexTurn},model=${model},rolloutCoordination=${rolloutCoordination}): coordination → ${coordination}`);
			if (coordination) {
				const key = threadCoordinationKey(coordination);
				consoleObservableLogger.warn(`replayTurnToTurn(codexTurn=${codexTurn},model=${model},rolloutCoordination=${rolloutCoordination}): key → ${key}`);
				const duplicateCount = remainingRolloutCoordination.get(key) ?? 0;
				consoleObservableLogger.debug(`replayTurnToTurn(codexTurn=${codexTurn},model=${model},rolloutCoordination=${rolloutCoordination}): duplicateCount → ${duplicateCount}`);
				if (duplicateCount > 0) {
					remainingRolloutCoordination.set(key, duplicateCount - 1);
				} else {
					if (coordination.toolName === SessionServerToolName.CreateSession) {
						linkedCreatedThreadIds.add(coordination.targetThreadId);
					}
					parts.push(threadCoordinationToolCallPart(coordination));
				}
			}
		} else if (item.type === 'contextCompaction') {
			if (!userText) {
				userText = '/compact';
			}
			parts.push(compactionToolCallPart());
		}
		// Other item types (plan/reasoning/mcpToolCall/collabAgentToolCall/…)
		// are not yet reconstructed in replay.
	}
	flushPreflight();
	const delegation = parseCodexDelegation(userText);
	consoleObservableLogger.debug(`replayTurnToTurn(codexTurn=${codexTurn},model=${model},rolloutCoordination=${rolloutCoordination}): delegation → ${delegation}`);

	// If we got nothing recognizable, drop the turn — there's nothing for
	// the UI to render.
	if (!userText && parts.length === 0) {
		return undefined;
	}
	return {
		id: codexTurn.id,
		...codexTurnTiming(codexTurn),
		message: {
			text: delegation?.input ?? userText,
			origin: { kind: MessageKind.User },
			...(model ? { model } : {}),
			...(delegation ? { _meta: toAgentMessageDelegationMeta({ sourceThreadId: delegation.sourceThreadId }) } : {}),
		},
		responseParts: parts,
		usage: model ? { model: model.id } : undefined,
		state: turnStateFromStatus(codexTurn.status),
		...(codexTurn.status === 'failed' && codexTurn.error ? { error: mapCodexTurnError(codexTurn.error) } : {}),
	};
}

function threadCoordinationToolCallPart(coordination: ICodexThreadCoordinationCall): ToolCallResponsePart {
	consoleObservableLogger.debug(`>>> Entering threadCoordinationToolCallPart(coordination=${coordination})`);
	const display = getServerToolDisplay(coordination.toolName, coordination.toolInput, { text: coordination.openLink, success: true });
	return {
		kind: ResponsePartKind.ToolCall,
		toolCall: {
			status: ToolCallStatus.Completed,
			toolCallId: generateUuid(),
			toolName: coordination.toolName,
			displayName: display?.displayName ?? coordination.toolName,
			invocationMessage: display?.invocationMessage ?? coordination.toolName,
			toolInput: JSON.stringify(coordination.toolInput, null, 2),
			confirmed: ToolCallConfirmationReason.NotNeeded,
			success: true,
			pastTenseMessage: display?.pastTenseMessage ?? coordination.toolName,
			content: [{ type: ToolResultContentType.Text, text: coordination.openLink }],
		},
	};
	consoleObservableLogger.debug(`<<< Exiting threadCoordinationToolCallPart(coordination=${coordination})`);
}

function threadCoordinationKey(coordination: ICodexThreadCoordinationCall): string {
	consoleObservableLogger.debug(`>>> Entering threadCoordinationKey(coordination=${coordination})`);
	consoleObservableLogger.debug(`<<< Exiting threadCoordinationKey(coordination=${coordination})`);
	return `${coordination.toolName}\0${coordination.targetThreadId}`;
}

function getServerToolPastTenseMessage(toolName: SessionServerToolName.CreateSession): string {
	consoleObservableLogger.debug(`>>> Entering getServerToolPastTenseMessage(toolName=${toolName})`);
	const pastTenseMessage = getServerToolDisplay(toolName, {})?.pastTenseMessage;
	consoleObservableLogger.debug(`getServerToolPastTenseMessage(toolName=${toolName}): pastTenseMessage → ${pastTenseMessage}`);
	return typeof pastTenseMessage === 'string' ? pastTenseMessage : pastTenseMessage?.markdown ?? toolName;
}

/** Restores turn timing from codex's persisted thread: Unix-second stamps widen to ISO 8601 `startedAt` plus a millisecond `duration`. */
function codexTurnTiming(codexTurn: CodexTurn): { startedAt?: string; duration?: number } {
	const startedAtSeconds = codexTurn.startedAt;
	if (typeof startedAtSeconds !== 'number' || !Number.isFinite(startedAtSeconds)) {
		consoleObservableLogger.debug(`>>> Entering codexTurnTiming(codexTurn=${codexTurn})`);
		consoleObservableLogger.debug(`<<< Exiting codexTurnTiming(codexTurn=${codexTurn})`);
		return {};
	}
	const duration = typeof codexTurn.durationMs === 'number' && Number.isFinite(codexTurn.durationMs) && codexTurn.durationMs >= 0
		? codexTurn.durationMs
		: typeof codexTurn.completedAt === 'number' && Number.isFinite(codexTurn.completedAt)
			? Math.max(0, (codexTurn.completedAt - startedAtSeconds) * 1000)
			: undefined;
	return {
		startedAt: new Date(startedAtSeconds * 1000).toISOString(),
		...(duration !== undefined ? { duration } : {}),
	};
}

function textContent(output: string): ToolResultContent[] | undefined {
	consoleObservableLogger.debug(`>>> Entering textContent(output=${output})`);
	consoleObservableLogger.debug(`<<< Exiting textContent(output=${output})`);
	return output ? [{ type: ToolResultContentType.Text, text: output }] : undefined;
}

function shellToolCallPart(item: CommandExecutionItem, command: string): ToolCallResponsePart {
	consoleObservableLogger.debug(`>>> Entering shellToolCallPart(item=${item},command=${command})`);
	const success = item.status === 'completed' && (item.exitCode === 0 || item.exitCode === null);
	consoleObservableLogger.debug(`shellToolCallPart(item=${item},command=${command}): success → ${success}`);
	const output = item.aggregatedOutput ?? '';
	consoleObservableLogger.debug(`shellToolCallPart(item=${item},command=${command}): output → ${output}`);
	const exit = item.exitCode;
	const pastTense = success
		? `Ran \`${command}\``
		: exit !== null
			? `Ran \`${command}\` (exit ${exit})`
			: `Ran \`${command}\` (failed)`;
	consoleObservableLogger.debug(`<<< Exiting shellToolCallPart(item=${item},command=${command})`);
	return {
		kind: ResponsePartKind.ToolCall,
		toolCall: {
			status: ToolCallStatus.Completed,
			toolCallId: generateUuid(),
			toolName: 'shell',
			displayName: 'Run shell command',
			_meta: toToolCallMeta({ toolKind: 'terminal' }),
			invocationMessage: command,
			toolInput: command,
			confirmed: ToolCallConfirmationReason.NotNeeded,
			success,
			pastTenseMessage: pastTense,
			content: textContent(output),
			error: success ? undefined : { message: exit !== null ? `Exit code ${exit}` : 'Command failed' },
		},
	};
}

function webSearchToolCallPart(item: Extract<ThreadItem, { type: 'webSearch' }>): ToolCallResponsePart {
	consoleObservableLogger.debug(`>>> Entering webSearchToolCallPart(item=${item})`);
	const query = describeWebSearch(item.query, item.action);
	consoleObservableLogger.debug(`<<< Exiting webSearchToolCallPart(item=${item})`);
	return {
		kind: ResponsePartKind.ToolCall,
		toolCall: {
			status: ToolCallStatus.Completed,
			toolCallId: generateUuid(),
			toolName: 'web_search',
			displayName: 'Web search',
			_meta: toToolCallMeta({ toolKind: 'search' }),
			invocationMessage: webSearchInvocationMessage(query),
			toolInput: query,
			confirmed: ToolCallConfirmationReason.NotNeeded,
			success: true,
			pastTenseMessage: webSearchPastTenseMessage(query),
		},
	};
}

function imageGenerationToolCallPart(item: Extract<ThreadItem, { type: 'imageGeneration' }>): ToolCallResponsePart {
	consoleObservableLogger.debug(`>>> Entering imageGenerationToolCallPart(item=${item})`);
	const success = item.status === 'completed' && item.result.length > 0;
	consoleObservableLogger.debug(`imageGenerationToolCallPart(item=${item}): success → ${success}`);
	const labels = codexImageGenerationLabels(item.status);
	consoleObservableLogger.debug(`<<< Exiting imageGenerationToolCallPart(item=${item})`);
	return {
		kind: ResponsePartKind.ToolCall,
		toolCall: {
			status: ToolCallStatus.Completed,
			toolCallId: generateUuid(),
			toolName: 'image_gen.imagegen',
			displayName: labels.displayName,
			invocationMessage: labels.invocationMessage,
			toolInput: JSON.stringify({ prompt: item.revisedPrompt ?? labels.displayName }),
			confirmed: ToolCallConfirmationReason.NotNeeded,
			success,
			pastTenseMessage: success ? labels.pastTenseMessage : labels.failedMessage,
			content: success ? [{ type: ToolResultContentType.EmbeddedResource, data: item.result, contentType: 'image/png' }] : undefined,
			error: success ? undefined : { message: labels.errorMessage },
		},
	};
}

function fileChangeToolCallPart(item: Extract<ThreadItem, { type: 'fileChange' }>): ToolCallResponsePart {
	consoleObservableLogger.debug(`>>> Entering fileChangeToolCallPart(item=${item})`);
	const success = item.status === 'completed';
	consoleObservableLogger.debug(`fileChangeToolCallPart(item=${item}): success → ${success}`);
	const summary = describeFileChange(item.changes) || 'Apply file changes';
	consoleObservableLogger.debug(`fileChangeToolCallPart(item=${item}): summary → ${summary}`);
	const output = fileChangeOutput(item.changes);
	consoleObservableLogger.debug(`<<< Exiting fileChangeToolCallPart(item=${item})`);
	return {
		kind: ResponsePartKind.ToolCall,
		toolCall: {
			status: ToolCallStatus.Completed,
			toolCallId: generateUuid(),
			toolName: 'file_edit',
			displayName: 'Apply file changes',
			invocationMessage: summary,
			confirmed: ToolCallConfirmationReason.NotNeeded,
			success,
			pastTenseMessage: success ? summary : 'Failed to apply file changes',
			content: textContent(output),
			error: success ? undefined : { message: `Patch ${item.status}` },
		},
	};
}

function compactionToolCallPart(): ToolCallResponsePart {
	consoleObservableLogger.debug('>>> Entering compactionToolCallPart()');
	const labels = codexCompactionLabels();
	consoleObservableLogger.debug('<<< Exiting compactionToolCallPart()');
	return {
		kind: ResponsePartKind.ToolCall,
		toolCall: {
			status: ToolCallStatus.Completed,
			toolCallId: generateUuid(),
			toolName: 'compact',
			displayName: labels.displayName,
			invocationMessage: labels.invocationMessage,
			confirmed: ToolCallConfirmationReason.NotNeeded,
			success: true,
			pastTenseMessage: labels.pastTenseMessage,
		},
	};
}
