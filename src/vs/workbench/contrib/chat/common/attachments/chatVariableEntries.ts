/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../base/common/codicons.js';
import { IMarkdownString } from '../../../../../base/common/htmlContent.js';
import { basename } from '../../../../../base/common/resources.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { URI } from '../../../../../base/common/uri.js';
import { generateUuid } from '../../../../../base/common/uuid.js';
import { IRange } from '../../../../../editor/common/core/range.js';
import { IOffsetRange } from '../../../../../editor/common/core/ranges/offsetRange.js';
import { isLocation, Location, SymbolKind } from '../../../../../editor/common/languages.js';
import { localize } from '../../../../../nls.js';
import { MarkerSeverity, IMarker } from '../../../../../platform/markers/common/markers.js';
import { ISCMHistoryItem } from '../../../scm/common/history.js';
import { IChatContentReference } from '../chatService/chatService.js';
import { IChatRequestVariableValue } from './chatVariables.js';
import { IToolData, IToolSet } from '../tools/languageModelToolsService.js';
import type { ILanguageModelChatMetadata } from '../languageModels.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { decodeBase64, encodeBase64, VSBuffer } from '../../../../../base/common/buffer.js';
import { Mutable } from '../../../../../base/common/types.js';


/**
 * An icon for a chat context item. Mirrors the `IconPath` type from the extension API:
 * either a {@link ThemeIcon theme icon}, a single {@link URI} or separate light/dark {@link URI uris}.
 */
export type ChatContextIconPath = ThemeIcon | URI | { light: URI; dark: URI };

/**
 * Type guard for {@link ChatContextIconPath}. Accepts a {@link ThemeIcon theme icon}, a single
 * {@link URI} or an object with both `light` and `dark` {@link URI uris}. Rejects `null`, `undefined`
 * and partially-specified light/dark objects.
 */
export function isChatContextIconPath(value: unknown): value is ChatContextIconPath {
	if (!value || typeof value !== 'object') {
		consoleObservableLogger.debug(`>>> Entering isChatContextIconPath(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting isChatContextIconPath(value=${value})`);
		return false;
	}
	if (ThemeIcon.isThemeIcon(value) || URI.isUri(value)) {
		return true;
	}
	const asDualPath = value as { light?: unknown; dark?: unknown };
	return URI.isUri(asDualPath.light) && URI.isUri(asDualPath.dark);
}

/**
 * Resolve a {@link ChatContextIconPath} into a value that can be passed to the `iconPath`
 * option of an icon label, picking the light or dark uri based on the current theme.
 *
 * @param iconPath The icon path to resolve.
 * @param useDark Whether the current theme is a dark theme.
 */
export function resolveChatContextIcon(iconPath: ChatContextIconPath, useDark: boolean): ThemeIcon | URI {
	if (ThemeIcon.isThemeIcon(iconPath) || URI.isUri(iconPath)) {
		consoleObservableLogger.debug(`>>> Entering resolveChatContextIcon(iconPath=${iconPath},useDark=${useDark})`);
	consoleObservableLogger.debug(`<<< Exiting resolveChatContextIcon(iconPath=${iconPath},useDark=${useDark})`);
		return iconPath;
	}
	return useDark ? iconPath.dark : iconPath.light;
}

interface IBaseChatRequestVariableEntry {
	readonly id: string;
	readonly fullName?: string;
	readonly icon?: ThemeIcon;
	readonly name: string;
	readonly modelDescription?: string;

	/**
	 * The offset-range in the prompt. This means this entry has been explicitly typed out
	 * by the user.
	 */
	readonly range?: IOffsetRange;
	readonly value: IChatRequestVariableValue;
	readonly references?: IChatContentReference[];

	/**
	 * Implementation-defined metadata that providers attach to a variable
	 * entry. Used to round-trip provider-specific data (e.g. agent-host
	 * `_meta`) when an entry is sent back to the provider as part of a
	 * request attachment.
	 */
	readonly _meta?: Record<string, unknown>;

	omittedState?: OmittedState;
}

export interface IGenericChatRequestVariableEntry extends IBaseChatRequestVariableEntry {
	kind: 'generic';
	tooltip?: IMarkdownString;
	/**
	 * A provider-supplied icon that may be a {@link ThemeIcon theme icon}, a single uri or light/dark uris.
	 * Takes precedence over the {@link IBaseChatRequestVariableEntry.icon base theme icon} when rendering.
	 */
	iconPath?: ChatContextIconPath;
}

export const ChatPasteAttachmentMetadata = {
	Kind: 'vscode.chat.attachment.kind',
	Language: 'vscode.chat.attachment.language',
	FileName: 'vscode.chat.attachment.fileName',
	PastedLines: 'vscode.chat.attachment.pastedLines',
	TextArtifact: 'vscode.chat.attachment.textArtifact',
} as const;

const ChatTranscriptContextMetadataKey = 'vscode.chat.transcriptContext';
export const ChatTranscriptContextAttachmentDisplayKind = 'transcriptContext';

export interface IRestorablePasteAttachment {
	readonly label: string;
	readonly displayKind?: string;
	readonly modelRepresentation?: string;
	readonly _meta?: Record<string, unknown>;
}

export const enum AgentHostCompletionReferenceKind {
	Skill = 'skill',
	Command = 'command',
}

export interface IAgentHostCompletionVariableValue {
	readonly $mid: 'agentHostCompletion';
	readonly kind: AgentHostCompletionReferenceKind;
}

function agentHostCompletionVariableValue(kind: AgentHostCompletionReferenceKind): IAgentHostCompletionVariableValue {
	consoleObservableLogger.debug(`>>> Entering agentHostCompletionVariableValue(kind=${kind})`);
	consoleObservableLogger.debug(`<<< Exiting agentHostCompletionVariableValue(kind=${kind})`);
	return { $mid: 'agentHostCompletion', kind };
}

function agentHostCompletionVariableId(kind: AgentHostCompletionReferenceKind, reference: URI | string): string {
	switch (kind) {
		case AgentHostCompletionReferenceKind.Skill:
			return reference.toString();
		case AgentHostCompletionReferenceKind.Command:
			consoleObservableLogger.debug(`<<< Exiting agentHostCompletionVariableId(kind=${kind},reference=${reference})`);
			return 'agent-host-command:' + reference.toString();
	}
}

export function toAgentHostCompletionVariableEntry(kind: AgentHostCompletionReferenceKind, name: string, reference: URI | string | undefined, _meta: Record<string, unknown> | undefined): IGenericChatRequestVariableEntry & { value: IAgentHostCompletionVariableValue } {
	consoleObservableLogger.debug(`>>> Entering toAgentHostCompletionVariableEntry(kind=${kind},name=${name},reference=${reference},_meta=${_meta})`);
	consoleObservableLogger.debug(`<<< Exiting toAgentHostCompletionVariableEntry(kind=${kind},name=${name},reference=${reference},_meta=${_meta})`);
	return {
		kind: 'generic',
		id: reference !== undefined ? agentHostCompletionVariableId(kind, reference) : generateUuid(),
		name,
		value: agentHostCompletionVariableValue(kind),
		_meta,
	};
}

export function toAgentHostCompletionVariableEntryFromMetadata(kind: AgentHostCompletionReferenceKind, name: string, _meta: Record<string, unknown> | undefined): IGenericChatRequestVariableEntry & { value: IAgentHostCompletionVariableValue } {
	switch (kind) {
		case AgentHostCompletionReferenceKind.Skill:
			return toAgentHostCompletionVariableEntry(kind, name, typeof _meta?.uri === 'string' ? _meta.uri : undefined, _meta);
		case AgentHostCompletionReferenceKind.Command:
			consoleObservableLogger.debug(`<<< Exiting toAgentHostCompletionVariableEntryFromMetadata(kind=${kind},name=${name},_meta=${_meta})`);
			return toAgentHostCompletionVariableEntry(kind, name, typeof _meta?.command === 'string' ? _meta.command : undefined, _meta);
	}
}

export function getAgentHostCompletionReferenceKind(entry: IChatRequestVariableEntry): AgentHostCompletionReferenceKind | undefined {
	if (entry.kind !== 'generic') {
		consoleObservableLogger.debug(`>>> Entering getAgentHostCompletionReferenceKind(entry=${entry})`);
	consoleObservableLogger.debug(`<<< Exiting getAgentHostCompletionReferenceKind(entry=${entry})`);
		return undefined;
	}
	return getAgentHostCompletionReferenceKindFromValue(entry.value);
}

export function getAgentHostCompletionReferenceKindFromValue(value: IChatRequestVariableValue): AgentHostCompletionReferenceKind | undefined {
	if (typeof value !== 'object' || value === null) {
		consoleObservableLogger.debug(`>>> Entering getAgentHostCompletionReferenceKindFromValue(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting getAgentHostCompletionReferenceKindFromValue(value=${value})`);
		return undefined;
	}

	const record = value as Record<string, unknown>;
	if (record.$mid !== 'agentHostCompletion') {
		return undefined;
	}

	switch (record.kind) {
		case AgentHostCompletionReferenceKind.Skill:
		case AgentHostCompletionReferenceKind.Command:
			return record.kind;
	}
	return undefined;
}

export function isAgentHostCompletionVariableEntry(entry: IChatRequestVariableEntry): entry is IGenericChatRequestVariableEntry & { value: IAgentHostCompletionVariableValue } {
	consoleObservableLogger.debug(`>>> Entering isAgentHostCompletionVariableEntry(entry=${entry})`);
	consoleObservableLogger.debug(`<<< Exiting isAgentHostCompletionVariableEntry(entry=${entry})`);
	return getAgentHostCompletionReferenceKind(entry) !== undefined;
}


export interface IChatRequestDirectoryEntry extends IBaseChatRequestVariableEntry {
	kind: 'directory';
	imageCount?: number;
}

export interface IChatRequestFileEntry extends IBaseChatRequestVariableEntry {
	kind: 'file';
}

export const enum OmittedState {
	NotOmitted,
	Partial,
	Full,
	ImageLimitExceeded,
}

const CLAUDE_MESSAGES_MAX_IMAGES_PER_REQUEST = 20;
const GEMINI_MAX_IMAGES_PER_REQUEST = 10;

/**
 * Returns the image-attachment limit for the selected model.
 *
 * Claude-family models use a max of 20 (Messages API), Gemini-family models use
 * a max of 10. Other models do not have a UI-enforced image count limit.
 */
export function getImageAttachmentLimit(model: Pick<ILanguageModelChatMetadata, 'family'> | undefined): number | undefined {
	if (!model) {
		consoleObservableLogger.debug(`>>> Entering getImageAttachmentLimit(model=${model})`);
		consoleObservableLogger.debug(`<<< Exiting getImageAttachmentLimit(model=${model})`);
		return undefined;
	}

	const family = model.family.toLowerCase();
	consoleObservableLogger.debug(`getImageAttachmentLimit(model=${model}): family → ${family}`);
	if (family.startsWith('gemini')) {
		return GEMINI_MAX_IMAGES_PER_REQUEST;
	}

	if (family.startsWith('claude') || family.startsWith('anthropic')) {
		return CLAUDE_MESSAGES_MAX_IMAGES_PER_REQUEST;
	}

	return undefined;
}

export interface IChatRequestToolEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'tool';
}

export interface IChatRequestToolSetEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'toolset';
	readonly value: IChatRequestToolEntry[];
}

export type ChatRequestToolReferenceEntry = IChatRequestToolEntry | IChatRequestToolSetEntry;

export interface StringChatContextValue {
	value?: string;
	name?: string;
	modelDescription?: string;
	iconPath?: ChatContextIconPath;
	uri: URI;
	resourceUri?: URI;
	tooltip?: IMarkdownString;
	/**
	 * Command ID to execute when this context item is clicked.
	 */
	readonly commandId?: string;
	readonly handle: number;
}

export interface IChatRequestImplicitVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'implicit';
	readonly isFile: true;
	readonly value: URI | Location | StringChatContextValue | undefined;
	readonly uri: URI | undefined;
	readonly isSelection: boolean;
	enabled: boolean;
}

export interface IChatRequestStringVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'string';
	readonly value: string | undefined;
	readonly modelDescription?: string;
	readonly iconPath?: ChatContextIconPath;
	readonly uri: URI;
	readonly resourceUri?: URI;
	readonly tooltip?: IMarkdownString;
	/**
	 * Command ID to execute when this context item is clicked.
	 */
	readonly commandId?: string;
	readonly handle: number;
}

export interface IChatRequestTranscriptContextVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'transcriptContext';
	readonly value: string;
	readonly uri: URI;
	readonly tooltip?: string;
}

export interface IChatRequestWorkspaceVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'workspace';
	readonly value: string;
	readonly modelDescription?: string;
}


export interface IChatRequestPasteVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'paste';
	readonly code: string;
	readonly language: string;
	readonly pastedLines: string;

	// This is only used for old serialized data and should be removed once we no longer support it
	readonly fileName: string;

	// This is only undefined on old serialized data
	readonly copiedFrom: {
		readonly uri: URI;
		readonly range: IRange;
	} | undefined;
}

export function toPasteVariableEntry(
	name: string,
	code: string,
	options?: {
		readonly id?: string;
		readonly icon?: ThemeIcon;
		readonly language?: string;
		readonly fileName?: string;
		readonly pastedLines?: string;
		readonly _meta?: Record<string, unknown>;
	}
): IChatRequestPasteVariableEntry {
	const language = options?.language ?? 'markdown';
	const fileName = options?.fileName ?? name;
	const pastedLines = options?.pastedLines ?? name;
	return {
		kind: 'paste',
		id: options?.id ?? `chat-paste-${generateUuid()}`,
		name,
		icon: options?.icon,
		value: code,
		code,
		language,
		pastedLines,
		fileName,
		copiedFrom: undefined,
		_meta: {
			...options?._meta,
			[ChatPasteAttachmentMetadata.Kind]: 'paste',
			[ChatPasteAttachmentMetadata.Language]: language,
			[ChatPasteAttachmentMetadata.FileName]: fileName,
			[ChatPasteAttachmentMetadata.PastedLines]: pastedLines,
		},
	};
}

export function restorePasteVariableEntryFromAttachment(attachment: IRestorablePasteAttachment): IChatRequestPasteVariableEntry | undefined {
	const modelRepresentation = attachment.modelRepresentation;
	if (typeof modelRepresentation !== 'string' || attachment._meta?.[ChatPasteAttachmentMetadata.Kind] !== 'paste') {
		consoleObservableLogger.debug(`>>> Entering restorePasteVariableEntryFromAttachment(attachment=${attachment})`);
		consoleObservableLogger.debug(`<<< Exiting restorePasteVariableEntryFromAttachment(attachment=${attachment})`);
		return undefined;
	}

	const stringMetadata = (key: string, fallback: string): string => {
		consoleObservableLogger.debug(`>>> Entering stringMetadata(key=${key},fallback=${fallback})`);
		const value = attachment._meta?.[key];
		consoleObservableLogger.debug(`<<< Exiting stringMetadata(key=${key},fallback=${fallback})`);
		return typeof value === 'string' ? value : fallback;
	};
	return toPasteVariableEntry(attachment.label, modelRepresentation, {
		language: stringMetadata(ChatPasteAttachmentMetadata.Language, 'markdown'),
		fileName: stringMetadata(ChatPasteAttachmentMetadata.FileName, attachment.label),
		pastedLines: stringMetadata(ChatPasteAttachmentMetadata.PastedLines, attachment.label),
		_meta: attachment._meta,
	});
}

export interface ISymbolVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'symbol';
	readonly value: Location;
	readonly symbolKind: SymbolKind;
}

export interface ICommandResultVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'command';
}

export interface IImageVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'image';
	readonly isPasted?: boolean;
	readonly isURL?: boolean;
	readonly mimeType?: string;
}

export interface INotebookOutputVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'notebookOutput';
	readonly outputIndex?: number;
	readonly mimeType?: string;
}

export interface IDiagnosticVariableEntryFilterData {
	readonly owner?: string;
	readonly problemMessage?: string;
	readonly filterUri?: URI;
	readonly filterSeverity?: MarkerSeverity;
	readonly filterRange?: IRange;
}



export namespace IDiagnosticVariableEntryFilterData {
	export const icon = Codicon.error;

	export function fromMarker(marker: IMarker): IDiagnosticVariableEntryFilterData {
		consoleObservableLogger.debug(`>>> Entering fromMarker(marker=${marker})`);
		consoleObservableLogger.debug(`<<< Exiting fromMarker(marker=${marker})`);
		return {
			filterUri: marker.resource,
			owner: marker.owner,
			problemMessage: marker.message,
			filterRange: { startLineNumber: marker.startLineNumber, endLineNumber: marker.endLineNumber, startColumn: marker.startColumn, endColumn: marker.endColumn }
		};
	}

	export function toEntry(data: IDiagnosticVariableEntryFilterData): IDiagnosticVariableEntry {
		consoleObservableLogger.debug(`>>> Entering toEntry(data=${data})`);
		consoleObservableLogger.debug(`<<< Exiting toEntry(data=${data})`);
		return {
			id: id(data),
			name: label(data),
			icon,
			value: data,
			kind: 'diagnostic',
			...data,
		};
	}

	export function id(data: IDiagnosticVariableEntryFilterData) {
		consoleObservableLogger.debug(`>>> Entering id(data=${data})`);
		consoleObservableLogger.debug(`<<< Exiting id(data=${data})`);
		return [data.filterUri, data.owner, data.filterSeverity, data.filterRange?.startLineNumber, data.filterRange?.startColumn].join(':');
	}

	export function label(data: IDiagnosticVariableEntryFilterData) {
		consoleObservableLogger.debug(`>>> Entering label(data=${data})`);
		const enum TrimThreshold {
			MaxChars = 30,
			MaxSpaceLookback = 10,
		}
		if (data.problemMessage) {
			if (data.problemMessage.length < TrimThreshold.MaxChars) {
				return data.problemMessage;
			}

			// Trim the message, on a space if it would not lose too much
			// data (MaxSpaceLookback) or just blindly otherwise.
			const lastSpace = data.problemMessage.lastIndexOf(' ', TrimThreshold.MaxChars);
			consoleObservableLogger.debug(`label(data=${data}): lastSpace → ${lastSpace}`);
			if (lastSpace === -1 || lastSpace + TrimThreshold.MaxSpaceLookback < TrimThreshold.MaxChars) {
				return data.problemMessage.substring(0, TrimThreshold.MaxChars) + '…';
			}
			return data.problemMessage.substring(0, lastSpace) + '…';
		}
		let labelStr = localize('chat.attachment.problems.all', "All Problems");
		consoleObservableLogger.debug(`label(data=${data}): labelStr → ${labelStr}`);
		if (data.filterUri) {
			labelStr = localize('chat.attachment.problems.inFile', "Problems in {0}", basename(data.filterUri));
		}

		consoleObservableLogger.debug(`<<< Exiting label(data=${data})`);
		return labelStr;
	}
}

export interface IDiagnosticVariableEntry extends IBaseChatRequestVariableEntry, IDiagnosticVariableEntryFilterData {
	readonly kind: 'diagnostic';
}

export interface IElementAncestorData {
	readonly tagName: string;
	readonly id?: string;
	readonly classNames?: string[];
}

export interface IElementVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'element';
	readonly value: string;
	readonly imageData?: IChatRequestVariableValue;
	readonly imageMimeType?: string;
	readonly ancestors?: IElementAncestorData[];
	readonly attributes?: Record<string, string>;
	readonly computedStyles?: Record<string, string>;
	readonly dimensions?: { readonly top: number; readonly left: number; readonly width: number; readonly height: number };
	readonly innerText?: string;
}

export interface IPromptFileVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'promptFile';
	readonly value: URI;
	readonly isRoot: boolean;
	readonly originLabel?: string;
	readonly modelDescription: string;
	readonly automaticallyAdded: boolean;
	readonly toolReferences?: readonly ChatRequestToolReferenceEntry[];
}

export interface IPromptTextVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'promptText';
	readonly value: string;
	readonly settingId?: string;
	readonly modelDescription: string;
	readonly automaticallyAdded: boolean;
	readonly toolReferences?: readonly ChatRequestToolReferenceEntry[];
}

export interface ISCMHistoryItemVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'scmHistoryItem';
	readonly value: URI;
	readonly historyItem: ISCMHistoryItem;
}

export interface ISCMHistoryItemChangeVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'scmHistoryItemChange';
	readonly value: URI;
	readonly historyItem: ISCMHistoryItem;
}

export interface ISCMHistoryItemChangeRangeVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'scmHistoryItemChangeRange';
	readonly value: URI;
	readonly historyItemChangeStart: {
		readonly uri: URI;
		readonly historyItem: ISCMHistoryItem;
	};
	readonly historyItemChangeEnd: {
		readonly uri: URI;
		readonly historyItem: ISCMHistoryItem;
	};
}

export interface ITerminalVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'terminalCommand';
	readonly value: string;
	readonly resource: URI;
	readonly command: string;
	readonly output?: string;
	readonly exitCode?: number;
}

export interface IDebugVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'debugVariable';
	readonly value: string;
	readonly expression: string;
	readonly type?: string;
}

export interface IAgentFeedbackVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'agentFeedback';
	readonly sessionResource: URI;
	/**
	 * The agent-host annotations channel URI that backs these feedback items
	 * (each item id is an annotation id on this channel). Set only for
	 * agent-host sessions; used to emit {@link MessageAnnotationsAttachment}s
	 * referencing the specific comments on the wire.
	 */
	readonly annotationsResource?: URI;
	readonly feedbackItems: ReadonlyArray<{
		readonly id: string;
		readonly text: string;
		readonly resourceUri: URI;
		readonly range: IRange;
		readonly codeSelection?: string;
		readonly diffHunks?: string;
		/** When this item was converted from a PR review comment, the original thread ID. */
		readonly sourcePRReviewCommentId?: string;
		/** Additional replies that belong to the same comment thread as {@link text}. */
		readonly replies?: readonly string[];
	}>;
}

export interface IChatRequestDebugEventsVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'debugEvents';
	/** Timestamp when the debug events were snapshotted. */
	readonly snapshotTime: number;
	/** The session resource these debug events belong to. */
	readonly sessionResource: URI;
}

export interface IChatRequestSessionReferenceVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'sessionReference';
	readonly value: URI;
}

export interface IBrowserViewVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'browserView';
	readonly value: URI;
	readonly browserId: string;
}

export function isBrowserViewVariableEntry(entry: IChatRequestVariableEntry): entry is IBrowserViewVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isBrowserViewVariableEntry(entry=${entry})`);
	consoleObservableLogger.debug(`<<< Exiting isBrowserViewVariableEntry(entry=${entry})`);
	return entry.kind === 'browserView';
}

/**
 * A first-class reference to another agent-host chat, produced when the user
 * types `#chat:<title>` in an agent-host chat input or drops a chat tab onto the
 * input. Carries everything needed to render the reference chip and to send an
 * agent-host chat attachment: the referenced chat's opaque backend chat URI
 * ({@link value}) and, when pinned, the {@link endTurn last completed turn}
 * included in the transcript. The display title lives on
 * {@link IBaseChatRequestVariableEntry.name name}.
 */
export interface IChatRequestChatReferenceVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'chatReference';
	/**
	 * The referenced chat's **opaque backend chat URI** — the exact value carried
	 * on `MessageChatAttachment.resource` on the wire. It is provider-defined and
	 * opaque: generic code MUST only store it, compare it by equality, and pass it
	 * to agent-host-owned helpers (e.g. the chat-reference widget's link builder);
	 * it MUST NOT parse or construct it. Send and restore are therefore pure
	 * identity, and the client-side chat is resolved lazily (only when the user
	 * clicks the reference chip). Because a reference can never cross agent hosts,
	 * the URI always names a chat on a connected host.
	 */
	readonly value: URI;
	/**
	 * Last completed turn included in the referenced transcript. Omitted for
	 * references that do not pin a turn (e.g. a dropped chat/session), in which
	 * case the host resolves the referenced chat's latest completed turn when it
	 * accepts the message.
	 */
	readonly endTurn?: string;
}

/**
 * Type guard for a {@link IChatRequestChatReferenceVariableEntry chat-reference entry}.
 */
export function isChatReferenceVariableEntry(entry: IChatRequestVariableEntry): entry is IChatRequestChatReferenceVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isChatReferenceVariableEntry(entry=${entry})`);
	consoleObservableLogger.debug(`<<< Exiting isChatReferenceVariableEntry(entry=${entry})`);
	return entry.kind === 'chatReference';
}

/**
 * Stable, dedupe-friendly id for a chat reference, derived from the referenced
 * chat resource and — when the reference pins a turn — the last completed turn.
 * Re-accepting the same reference therefore produces the same id. A pinned
 * reference (with {@link endTurn}) and an unpinned one to the same chat produce
 * distinct ids so they never collide.
 *
 * @param chatResource The opaque backend chat URI of the referenced chat. Stored
 * verbatim in the id; never parsed.
 * @param endTurn The last completed turn included in the referenced transcript, if pinned.
 */
export function chatReferenceVariableEntryId(chatResource: URI, endTurn?: string): string {
	consoleObservableLogger.debug(`>>> Entering chatReferenceVariableEntryId(chatResource=${chatResource},endTurn=${endTurn})`);
	consoleObservableLogger.debug(`<<< Exiting chatReferenceVariableEntryId(chatResource=${chatResource},endTurn=${endTurn})`);
	return endTurn === undefined
		? `agent-host-chat:${chatResource.toString()}`
		: `agent-host-chat:${chatResource.toString()}\u0000${endTurn}`;
}

/**
 * Build the first-class {@link IChatRequestChatReferenceVariableEntry chat-reference entry}
 * (the input pill) for a referenced chat.
 *
 * @param chatResource The opaque backend chat URI of the referenced chat (the
 * value carried on `MessageChatAttachment.resource`). Stored verbatim; never parsed.
 * @param endTurn The last completed turn included in the referenced transcript, if pinned.
 * @param title The chat title used as the display label.
 * @param _meta Provider-supplied `_meta` to preserve on the entry.
 * @param range The offset-range of the reference in the prompt, when typed out.
 */
export function createChatReferenceVariableEntry(chatResource: URI, endTurn: string | undefined, title: string, _meta?: Record<string, unknown>, range?: IOffsetRange): IChatRequestChatReferenceVariableEntry {
	consoleObservableLogger.debug(`>>> Entering createChatReferenceVariableEntry(chatResource=${chatResource},endTurn=${endTurn},title=${title},_meta=${_meta},range=${range})`);
	consoleObservableLogger.debug(`<<< Exiting createChatReferenceVariableEntry(chatResource=${chatResource},endTurn=${endTurn},title=${title},_meta=${_meta},range=${range})`);
	return {
		kind: 'chatReference',
		id: chatReferenceVariableEntryId(chatResource, endTurn),
		name: title,
		value: chatResource,
		endTurn,
		range,
		_meta,
	};
}

/**
 * Transient value carried on a chat-reference dynamic variable (via its `data`
 * channel) so the request parser can rebuild the first-class
 * {@link IChatRequestChatReferenceVariableEntry} without an out-of-band `_meta`
 * bag. This never becomes the entry's `value` — see
 * {@link chatReferenceVariableEntryFromDynamicValue}.
 */
export interface IChatReferenceDynamicVariableValue {
	readonly $mid: 'agentHostChatReference';
	/**
	 * The referenced chat's **opaque backend chat URI** as a string — the exact
	 * value carried on `MessageChatAttachment.resource`. Becomes the rebuilt
	 * entry's {@link IChatRequestChatReferenceVariableEntry.value}. Never parsed
	 * by generic code.
	 */
	readonly chatResource: string;
	/** Last completed turn included in the referenced transcript, if pinned. */
	readonly endTurn?: string;
}

/**
 * Build the {@link IChatReferenceDynamicVariableValue dynamic-variable transport}
 * for a chat reference.
 */
export function toChatReferenceDynamicVariableValue(chatResource: URI, endTurn?: string): IChatReferenceDynamicVariableValue {
	consoleObservableLogger.debug(`>>> Entering toChatReferenceDynamicVariableValue(chatResource=${chatResource},endTurn=${endTurn})`);
	consoleObservableLogger.debug(`<<< Exiting toChatReferenceDynamicVariableValue(chatResource=${chatResource},endTurn=${endTurn})`);
	return endTurn === undefined
		? { $mid: 'agentHostChatReference', chatResource: chatResource.toString() }
		: { $mid: 'agentHostChatReference', chatResource: chatResource.toString(), endTurn };
}

/**
 * Type guard for a {@link IChatReferenceDynamicVariableValue}.
 */
export function isChatReferenceDynamicVariableValue(value: IChatRequestVariableValue): value is IChatReferenceDynamicVariableValue {
	consoleObservableLogger.debug(`>>> Entering isChatReferenceDynamicVariableValue(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting isChatReferenceDynamicVariableValue(value=${value})`);
	return typeof value === 'object' && value !== null && (value as { $mid?: unknown }).$mid === 'agentHostChatReference';
}

/**
 * Rebuild a first-class {@link IChatRequestChatReferenceVariableEntry} from a
 * chat-reference {@link IChatReferenceDynamicVariableValue dynamic-variable value}
 * carried through the request parser. Returns `undefined` when the resource
 * cannot be parsed.
 *
 * @param value The dynamic-variable transport value.
 * @param id The stable dynamic-variable id.
 * @param name The display title for the reference.
 * @param range The offset-range of the reference in the prompt.
 * @param _meta Provider-supplied `_meta` to preserve on the entry.
 */
export function chatReferenceVariableEntryFromDynamicValue(value: IChatReferenceDynamicVariableValue, id: string, name: string, range: IOffsetRange | undefined, _meta: Record<string, unknown> | undefined): IChatRequestChatReferenceVariableEntry | undefined {
	consoleObservableLogger.debug(`>>> Entering chatReferenceVariableEntryFromDynamicValue(value=${value},id=${id},name=${name},range=${range},_meta=${_meta})`);
	let chatResource: URI;
	try {
		chatResource = URI.parse(value.chatResource);
	} catch {
		consoleObservableLogger.error(`Exception in chatReferenceVariableEntryFromDynamicValue(value=${value},id=${id},name=${name},range=${range},_meta=${_meta}): (no error binding)`);
	consoleObservableLogger.debug(`<<< Exiting chatReferenceVariableEntryFromDynamicValue(value=${value},id=${id},name=${name},range=${range},_meta=${_meta})`);
		return undefined;
	}
	return {
		kind: 'chatReference',
		id,
		name,
		value: chatResource,
		endTurn: value.endTurn,
		range,
		_meta,
	};
}

export type IChatRequestVariableEntry = IGenericChatRequestVariableEntry | IChatRequestImplicitVariableEntry | IChatRequestPasteVariableEntry
	| ISymbolVariableEntry | ICommandResultVariableEntry | IDiagnosticVariableEntry | IImageVariableEntry
	| IChatRequestToolEntry | IChatRequestToolSetEntry
	| IChatRequestDirectoryEntry | IChatRequestFileEntry | INotebookOutputVariableEntry | IElementVariableEntry
	| IPromptFileVariableEntry | IPromptTextVariableEntry
	| ISCMHistoryItemVariableEntry | ISCMHistoryItemChangeVariableEntry | ISCMHistoryItemChangeRangeVariableEntry | ITerminalVariableEntry
	| IChatRequestStringVariableEntry | IChatRequestWorkspaceVariableEntry | IDebugVariableEntry | IAgentFeedbackVariableEntry
	| IChatRequestDebugEventsVariableEntry | IChatRequestSessionReferenceVariableEntry | IBrowserViewVariableEntry | IChatRequestChatReferenceVariableEntry
	| IChatRequestTranscriptContextVariableEntry;

export namespace IChatRequestVariableEntry {

	/**
	 * Returns URI of the passed variant entry. Return undefined if not found.
	 */
	export function toUri(entry: IChatRequestVariableEntry): URI | undefined {
		consoleObservableLogger.debug(`>>> Entering toUri(entry=${entry})`);
		consoleObservableLogger.debug(`<<< Exiting toUri(entry=${entry})`);
		return URI.isUri(entry.value)
			? entry.value
			: isLocation(entry.value)
				? entry.value.uri
				: undefined;
	}

	export function toExport(v: IChatRequestVariableEntry): IChatRequestVariableEntry {
		if (v.value instanceof Uint8Array) {
			consoleObservableLogger.debug(`>>> Entering toExport(v=${v})`);
			// 'dup' here is needed otherwise TS complains about the narrowed `value` in a spread operation
			const dup: Mutable<IChatRequestVariableEntry> = { ...v };
			dup.value = { $base64: encodeBase64(VSBuffer.wrap(v.value)) };
			consoleObservableLogger.debug(`<<< Exiting toExport(v=${v})`);
			return dup;
		}
		if (isElementVariableEntry(v) && v.imageData instanceof Uint8Array) {
			return {
				...v,
				imageData: { $base64: encodeBase64(VSBuffer.wrap(v.imageData)) }
			};
		}

		return v;
	}

	export function fromExport(v: IChatRequestVariableEntry): IChatRequestVariableEntry {
		// Old variables format
		// eslint-disable-next-line local/code-no-in-operator
		if (v && 'values' in v && Array.isArray(v.values)) {
			consoleObservableLogger.debug(`>>> Entering fromExport(v=${v})`);
			return {
				kind: 'generic',
				id: v.id ?? '',
				name: v.name,
				value: v.values[0]?.value,
				range: v.range,
				modelDescription: v.modelDescription,
				references: v.references
			};
		} else {
			// eslint-disable-next-line local/code-no-in-operator
			if (v.value && typeof v.value === 'object' && '$base64' in v.value && typeof v.value.$base64 === 'string') {
				// 'dup' here is needed otherwise TS complains about the narrowed `value` in a spread operation
				const dup: Mutable<IChatRequestVariableEntry> = { ...v };
				dup.value = decodeBase64(v.value.$base64).buffer;
				return dup;
			}
			// eslint-disable-next-line local/code-no-in-operator
			if (isElementVariableEntry(v) && v.imageData && typeof v.imageData === 'object' && '$base64' in v.imageData && typeof v.imageData.$base64 === 'string') {
				return {
					...v,
					imageData: decodeBase64(v.imageData.$base64).buffer
				};
			}

			return v;
		}
	}
}

export function isImplicitVariableEntry(obj: IChatRequestVariableEntry): obj is IChatRequestImplicitVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isImplicitVariableEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isImplicitVariableEntry(obj=${obj})`);
	return obj.kind === 'implicit';
}

export function isStringVariableEntry(obj: IChatRequestVariableEntry): obj is IChatRequestStringVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isStringVariableEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isStringVariableEntry(obj=${obj})`);
	return obj.kind === 'string';
}

export function isChatTranscriptContextVariableEntry(obj: IChatRequestVariableEntry): obj is IChatRequestTranscriptContextVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isChatTranscriptContextVariableEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isChatTranscriptContextVariableEntry(obj=${obj})`);
	return obj.kind === 'transcriptContext';
}

export function toChatTranscriptContextAttachmentMeta(entry: IChatRequestTranscriptContextVariableEntry): Record<string, unknown> {
	consoleObservableLogger.debug(`>>> Entering toChatTranscriptContextAttachmentMeta(entry=${entry})`);
	consoleObservableLogger.debug(`<<< Exiting toChatTranscriptContextAttachmentMeta(entry=${entry})`);
	return {
		...entry._meta,
		[ChatTranscriptContextMetadataKey]: {
			uri: entry.uri.toString(),
			iconId: entry.icon?.id,
			tooltip: entry.tooltip,
			fullName: entry.fullName,
		},
	};
}

export function restoreChatTranscriptContextVariableEntry(label: string, value: string, meta: Record<string, unknown> | undefined): IChatRequestTranscriptContextVariableEntry | undefined {
	const raw = meta?.[ChatTranscriptContextMetadataKey];
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		consoleObservableLogger.debug(`>>> Entering restoreChatTranscriptContextVariableEntry(label=${label},value=${value},meta=${meta})`);
		consoleObservableLogger.debug(`<<< Exiting restoreChatTranscriptContextVariableEntry(label=${label},value=${value},meta=${meta})`);
		return undefined;
	}
	const record = raw as Record<string, unknown>;
	if (typeof record.uri !== 'string') {
		return undefined;
	}
	return {
		kind: 'transcriptContext',
		id: generateUuid(),
		name: label,
		...(typeof record.fullName === 'string' ? { fullName: record.fullName } : {}),
		...(typeof record.iconId === 'string' ? { icon: ThemeIcon.fromId(record.iconId) } : {}),
		...(typeof record.tooltip === 'string' ? { tooltip: record.tooltip } : {}),
		value,
		uri: URI.parse(record.uri),
		_meta: meta,
	};
}

export function isTerminalVariableEntry(obj: IChatRequestVariableEntry): obj is ITerminalVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isTerminalVariableEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isTerminalVariableEntry(obj=${obj})`);
	return obj.kind === 'terminalCommand';
}

export function isDebugVariableEntry(obj: IChatRequestVariableEntry): obj is IDebugVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isDebugVariableEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isDebugVariableEntry(obj=${obj})`);
	return obj.kind === 'debugVariable';
}

export function isAgentFeedbackVariableEntry(obj: IChatRequestVariableEntry): obj is IAgentFeedbackVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isAgentFeedbackVariableEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isAgentFeedbackVariableEntry(obj=${obj})`);
	return obj.kind === 'agentFeedback';
}

export function isPasteVariableEntry(obj: IChatRequestVariableEntry): obj is IChatRequestPasteVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isPasteVariableEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isPasteVariableEntry(obj=${obj})`);
	return obj.kind === 'paste';
}

export function isPastedTextArtifact(obj: IChatRequestVariableEntry): obj is IChatRequestPasteVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isPastedTextArtifact(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isPastedTextArtifact(obj=${obj})`);
	return isPasteVariableEntry(obj) && obj._meta?.[ChatPasteAttachmentMetadata.TextArtifact] === true;
}

export function isWorkspaceVariableEntry(obj: IChatRequestVariableEntry): obj is IChatRequestWorkspaceVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isWorkspaceVariableEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isWorkspaceVariableEntry(obj=${obj})`);
	return obj.kind === 'workspace';
}

export function isImageVariableEntry(obj: IChatRequestVariableEntry): obj is IImageVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isImageVariableEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isImageVariableEntry(obj=${obj})`);
	return obj.kind === 'image';
}

export function isExplicitFileOrImageVariableEntry(obj: IChatRequestVariableEntry): obj is IChatRequestFileEntry | IChatRequestDirectoryEntry | IImageVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isExplicitFileOrImageVariableEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isExplicitFileOrImageVariableEntry(obj=${obj})`);
	return obj.kind === 'file' || obj.kind === 'directory' || obj.kind === 'image';
}

export function getExplicitFileOrImageAttachmentSummary(entries: readonly IChatRequestVariableEntry[]): string | undefined {
	const fileOrImageEntries = entries.filter(isExplicitFileOrImageVariableEntry);
	consoleObservableLogger.debug(`getExplicitFileOrImageAttachmentSummary(entries=${entries}): fileOrImageEntries → ${fileOrImageEntries}`);
	if (!fileOrImageEntries.length) {
		consoleObservableLogger.debug(`>>> Entering getExplicitFileOrImageAttachmentSummary(entries=${entries})`);
		consoleObservableLogger.debug(`<<< Exiting getExplicitFileOrImageAttachmentSummary(entries=${entries})`);
		return undefined;
	}

	if (fileOrImageEntries.every(isImageVariableEntry)) {
		return fileOrImageEntries.length === 1
			? localize('chat.attachmentSummary.image.one', "Attached 1 image")
			: localize('chat.attachmentSummary.image.many', "Attached {0} images", fileOrImageEntries.length);
	}

	return fileOrImageEntries.length === 1
		? localize('chat.attachmentSummary.file.one', "Attached 1 file")
		: localize('chat.attachmentSummary.file.many', "Attached {0} files", fileOrImageEntries.length);
}

export function isNotebookOutputVariableEntry(obj: IChatRequestVariableEntry): obj is INotebookOutputVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isNotebookOutputVariableEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isNotebookOutputVariableEntry(obj=${obj})`);
	return obj.kind === 'notebookOutput';
}

export function isElementVariableEntry(obj: IChatRequestVariableEntry): obj is IElementVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isElementVariableEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isElementVariableEntry(obj=${obj})`);
	return obj.kind === 'element';
}

export function isDiagnosticsVariableEntry(obj: IChatRequestVariableEntry): obj is IDiagnosticVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isDiagnosticsVariableEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isDiagnosticsVariableEntry(obj=${obj})`);
	return obj.kind === 'diagnostic';
}

export function isChatRequestFileEntry(obj: IChatRequestVariableEntry): obj is IChatRequestFileEntry {
	consoleObservableLogger.debug(`>>> Entering isChatRequestFileEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isChatRequestFileEntry(obj=${obj})`);
	return obj.kind === 'file';
}

export function isPromptFileVariableEntry(obj: IChatRequestVariableEntry): obj is IPromptFileVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isPromptFileVariableEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isPromptFileVariableEntry(obj=${obj})`);
	return obj.kind === 'promptFile';
}

export function isPromptTextVariableEntry(obj: IChatRequestVariableEntry): obj is IPromptTextVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isPromptTextVariableEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isPromptTextVariableEntry(obj=${obj})`);
	return obj.kind === 'promptText';
}

export function isChatRequestVariableEntry(obj: unknown): obj is IChatRequestVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isChatRequestVariableEntry(obj=${obj})`);
	const entry = obj as IChatRequestVariableEntry;
	consoleObservableLogger.debug(`<<< Exiting isChatRequestVariableEntry(obj=${obj})`);
	return typeof entry === 'object' &&
		entry !== null &&
		typeof entry.id === 'string' &&
		typeof entry.name === 'string';
}

export function isSCMHistoryItemVariableEntry(obj: IChatRequestVariableEntry): obj is ISCMHistoryItemVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isSCMHistoryItemVariableEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isSCMHistoryItemVariableEntry(obj=${obj})`);
	return obj.kind === 'scmHistoryItem';
}

export function isSCMHistoryItemChangeVariableEntry(obj: IChatRequestVariableEntry): obj is ISCMHistoryItemChangeVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isSCMHistoryItemChangeVariableEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isSCMHistoryItemChangeVariableEntry(obj=${obj})`);
	return obj.kind === 'scmHistoryItemChange';
}

export function isSCMHistoryItemChangeRangeVariableEntry(obj: IChatRequestVariableEntry): obj is ISCMHistoryItemChangeRangeVariableEntry {
	consoleObservableLogger.debug(`>>> Entering isSCMHistoryItemChangeRangeVariableEntry(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isSCMHistoryItemChangeRangeVariableEntry(obj=${obj})`);
	return obj.kind === 'scmHistoryItemChangeRange';
}

export function isStringImplicitContextValue(value: unknown): value is StringChatContextValue {
	consoleObservableLogger.debug(`>>> Entering isStringImplicitContextValue(value=${value})`);
	const asStringImplicitContextValue = value as Partial<StringChatContextValue>;
	consoleObservableLogger.debug(`<<< Exiting isStringImplicitContextValue(value=${value})`);
	return (
		typeof asStringImplicitContextValue === 'object' &&
		asStringImplicitContextValue !== null &&
		(typeof asStringImplicitContextValue.value === 'string' || typeof asStringImplicitContextValue.value === 'undefined') &&
		(typeof asStringImplicitContextValue.name === 'string' || typeof asStringImplicitContextValue.name === 'undefined') &&
		(asStringImplicitContextValue.resourceUri === undefined || URI.isUri(asStringImplicitContextValue.resourceUri)) &&
		(typeof asStringImplicitContextValue.name === 'string' || URI.isUri(asStringImplicitContextValue.resourceUri)) &&
		(asStringImplicitContextValue.iconPath === undefined || isChatContextIconPath(asStringImplicitContextValue.iconPath)) &&
		URI.isUri(asStringImplicitContextValue.uri) &&
		typeof asStringImplicitContextValue.handle === 'number'
	);
}

export enum PromptFileVariableKind {
	Instruction = 'vscode.instructions.file.root',
	InstructionReference = `vscode.instructions.file.reference`,
	PromptFile = 'vscode.prompt.file',
}

/**
 * Utility to convert a {@link uri} to a chat variable entry.
 * The `id` of the chat variable can be one of the following:
 *
 * - `vscode.instructions.file.reference__<URI>`: for all non-root prompt instructions references
 * - `vscode.instructions.file.root__<URI>`: for *root* prompt instructions references
 * - `vscode.prompt.file__<URI>`: for prompt file references
 *
 * @param uri A resource URI that points to a prompt instructions file.
 * @param kind The kind of the prompt file variable entry.
 */
export function toPromptFileVariableEntry(uri: URI, kind: PromptFileVariableKind, originLabel?: string, automaticallyAdded = false, toolReferences?: ChatRequestToolReferenceEntry[]): IPromptFileVariableEntry {
	consoleObservableLogger.debug(`>>> Entering toPromptFileVariableEntry(uri=${uri},kind=${kind},originLabel=${originLabel},automaticallyAdded=${automaticallyAdded},toolReferences=${toolReferences})`);
	//  `id` for all `prompt files` starts with the well-defined part that the copilot extension(or other chatbot) can rely on
	consoleObservableLogger.debug(`<<< Exiting toPromptFileVariableEntry(uri=${uri},kind=${kind},originLabel=${originLabel},automaticallyAdded=${automaticallyAdded},toolReferences=${toolReferences})`);
	return {
		id: `${kind}__${uri.toString()}`,
		name: `prompt:${basename(uri)}`,
		value: uri,
		kind: 'promptFile',
		modelDescription: 'Prompt instructions file',
		isRoot: kind !== PromptFileVariableKind.InstructionReference,
		originLabel,
		toolReferences,
		automaticallyAdded
	};
}

enum PromptTextVariableKind {
	CustomizationsIndex = 'vscode.customizations.index',
}

export function toPromptTextVariableEntry(content: string, automaticallyAdded = false, toolReferences?: ChatRequestToolReferenceEntry[]): IPromptTextVariableEntry {
	consoleObservableLogger.debug(`>>> Entering toPromptTextVariableEntry(content=${content},automaticallyAdded=${automaticallyAdded},toolReferences=${toolReferences})`);
	consoleObservableLogger.debug(`<<< Exiting toPromptTextVariableEntry(content=${content},automaticallyAdded=${automaticallyAdded},toolReferences=${toolReferences})`);
	return {
		id: PromptTextVariableKind.CustomizationsIndex,
		name: `prompt:customizationsIndex`,
		value: content,
		kind: 'promptText',
		modelDescription: 'Chat customizations index',
		automaticallyAdded,
		toolReferences
	};
}

export function toFileVariableEntry(uri: URI, range?: IRange): IChatRequestFileEntry {
	consoleObservableLogger.debug(`>>> Entering toFileVariableEntry(uri=${uri},range=${range})`);
	consoleObservableLogger.debug(`<<< Exiting toFileVariableEntry(uri=${uri},range=${range})`);
	return {
		kind: 'file',
		value: range ? { uri, range } : uri,
		id: uri.toString() + (range?.toString() ?? ''),
		name: basename(uri),
	};
}

export function toToolVariableEntry(entry: IToolData, range?: IOffsetRange): IChatRequestToolEntry {
	consoleObservableLogger.debug(`>>> Entering toToolVariableEntry(entry=${entry},range=${range})`);
	consoleObservableLogger.debug(`<<< Exiting toToolVariableEntry(entry=${entry},range=${range})`);
	return {
		kind: 'tool',
		id: entry.id,
		icon: ThemeIcon.isThemeIcon(entry.icon) ? entry.icon : undefined,
		name: entry.displayName,
		value: undefined,
		range
	};
}

export function toToolSetVariableEntry(entry: IToolSet, range?: IOffsetRange): IChatRequestToolSetEntry {
	consoleObservableLogger.debug(`>>> Entering toToolSetVariableEntry(entry=${entry},range=${range})`);
	consoleObservableLogger.debug(`<<< Exiting toToolSetVariableEntry(entry=${entry},range=${range})`);
	return {
		kind: 'toolset',
		id: entry.id,
		icon: entry.icon,
		name: entry.referenceName,
		value: Array.from(entry.getTools()).map(t => toToolVariableEntry(t)),
		range
	};
}

export class ChatRequestVariableSet {
	private _ids = new Set<string>();
	private _entries: IChatRequestVariableEntry[] = [];

	constructor(entries?: IChatRequestVariableEntry[]) {
		consoleObservableLogger.debug(`>>> Entering constructor(entries=${entries})`);
		if (entries) {
			this.add(...entries);
			consoleObservableLogger.debug(`<<< Exiting constructor(entries=${entries})`);
		}
	}

	public add(...entry: IChatRequestVariableEntry[]): void {
		for (const e of entry) {
			consoleObservableLogger.debug(`>>> Entering add(entry=${entry})`);
			if (!this._ids.has(e.id)) {
				this._ids.add(e.id);
				this._entries.push(e);
				consoleObservableLogger.debug(`<<< Exiting add(entry=${entry})`);
			}
		}
	}

	public insertFirst(entry: IChatRequestVariableEntry): void {
		if (!this._ids.has(entry.id)) {
			consoleObservableLogger.debug(`>>> Entering insertFirst(entry=${entry})`);
			this._ids.add(entry.id);
			this._entries.unshift(entry);
			consoleObservableLogger.debug(`<<< Exiting insertFirst(entry=${entry})`);
		}
	}

	public remove(entry: IChatRequestVariableEntry): void {
		consoleObservableLogger.debug(`>>> Entering remove(entry=${entry})`);
		this._ids.delete(entry.id);
		this._entries = this._entries.filter(e => e.id !== entry.id);
		consoleObservableLogger.debug(`<<< Exiting remove(entry=${entry})`);
	}

	public has(entry: IChatRequestVariableEntry): boolean {
		consoleObservableLogger.debug(`>>> Entering has(entry=${entry})`);
		consoleObservableLogger.debug(`<<< Exiting has(entry=${entry})`);
		return this._ids.has(entry.id);
	}

	public asArray(): IChatRequestVariableEntry[] {
		consoleObservableLogger.debug('>>> Entering asArray()');
		consoleObservableLogger.debug('<<< Exiting asArray()');
		return this._entries.slice(0); // return a copy
	}

	public get length(): number {
		return this._entries.length;
	}
}
