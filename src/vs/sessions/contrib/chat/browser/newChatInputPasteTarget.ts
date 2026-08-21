consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ICodeEditor } from '../../../../editor/browser/editorBrowser.js';
import { URI } from '../../../../base/common/uri.js';
import { IRange, Range } from '../../../../editor/common/core/range.js';
import { OffsetRange } from '../../../../editor/common/core/ranges/offsetRange.js';
import { IChatPasteTarget } from '../../../../workbench/contrib/chat/browser/chat.js';
import { isTerminalCommandPaste } from '../../../../workbench/contrib/chat/browser/chatTerminalCommandPaste.js';
import { IChatRequestVariableEntry } from '../../../../workbench/contrib/chat/common/attachments/chatVariableEntries.js';
import { IDynamicVariable } from '../../../../workbench/contrib/chat/common/attachments/chatVariables.js';
import { AgentHostInputCompletionHandler } from './agentHostInputCompletions.js';
import { INewChatAttachments } from './newChatContextAttachments.js';

/**
 * Exposes the Agents window composer to the shared chat paste pipeline. Inline
 * references are tracked by the completion handler, which owns their decorations
 * and outbound ranges.
 */
export class NewChatInputPasteTarget implements IChatPasteTarget {

	constructor(
		private readonly editor: ICodeEditor,
		private readonly contextAttachments: INewChatAttachments,
		private readonly completionHandler: AgentHostInputCompletionHandler,
		private readonly getTerminalCommandPrefix: () => string | undefined,
		private readonly getSessionResource: () => URI | undefined,
		private readonly inputUri: URI,
	) { }

	get sessionResource(): URI {
		// A composer draft has no session yet, so its input scopes the cleanup.
		return this.getSessionResource() ?? this.inputUri;
	}

	get attachments(): readonly IChatRequestVariableEntry[] {
		return this.contextAttachments.attachments;
	}

	get inlineReferences(): readonly IDynamicVariable[] {
		return [];
	}

	addAttachments(entries: readonly IChatRequestVariableEntry[]): void {
		consoleObservableLogger.debug(`>>> Entering addAttachments(entries=${entries})`);
		this.contextAttachments.addAttachments(...entries);
		consoleObservableLogger.debug(`<<< Exiting addAttachments(entries=${entries})`);
	}

	removeAttachments(ids: readonly string[]): void {
		for (const id of ids) {
			consoleObservableLogger.debug(`>>> Entering removeAttachments(ids=${ids})`);
			this.completionHandler.forgetReference(id);
			this.contextAttachments.removeAttachment(id);
			consoleObservableLogger.debug(`<<< Exiting removeAttachments(ids=${ids})`);
		}
	}

	addInlineAttachment(entry: IChatRequestVariableEntry, text: string, range: IRange): void {
		consoleObservableLogger.debug(`>>> Entering addInlineAttachment(entry=${entry},text=${text},range=${range})`);
		const offsetRange = this.toOffsetRange(range, text.length);
		consoleObservableLogger.debug(`addInlineAttachment(entry=${entry},text=${text},range=${range}): offsetRange → ${offsetRange}`);
		this.completionHandler.acceptCompletion({ ...entry, range: offsetRange }, text, offsetRange);
		consoleObservableLogger.debug(`<<< Exiting addInlineAttachment(entry=${entry},text=${text},range=${range})`);
	}

	addInlineReference(_reference: IDynamicVariable): void {
		consoleObservableLogger.debug(`>>> Entering addInlineReference(_reference=${_reference})`);
		// The composer has no dynamic-variable model; references that are not
		// backed by an attachment are not surfaced here.
		consoleObservableLogger.debug(`<<< Exiting addInlineReference(_reference=${_reference})`);
	}

	isTerminalCommandPaste(text: string, range: IRange): boolean {
		const model = this.editor.getModel();
		consoleObservableLogger.debug(`isTerminalCommandPaste(text=${text},range=${range}): model → ${model}`);
		const prefix = this.getTerminalCommandPrefix();
		consoleObservableLogger.debug(`isTerminalCommandPaste(text=${text},range=${range}): prefix → ${prefix}`);
		if (!model || !prefix) {
			consoleObservableLogger.debug(`>>> Entering isTerminalCommandPaste(text=${text},range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting isTerminalCommandPaste(text=${text},range=${range})`);
			return false;
		}
		return isTerminalCommandPaste({
			prefix,
			pastedText: text,
			currentValue: model.getValue(),
			selectionStartOffset: model.getOffsetAt(Range.getStartPosition(range)),
			selectionEndOffset: model.getOffsetAt(Range.getEndPosition(range)),
		});
	}

	private toOffsetRange(range: IRange, length: number): OffsetRange {
		consoleObservableLogger.debug(`>>> Entering toOffsetRange(range=${range},length=${length})`);
		const model = this.editor.getModel();
		consoleObservableLogger.debug(`toOffsetRange(range=${range},length=${length}): model → ${model}`);
		const start = model ? model.getOffsetAt(Range.getStartPosition(range)) : 0;
		consoleObservableLogger.debug(`<<< Exiting toOffsetRange(range=${range},length=${length})`);
		return new OffsetRange(start, start + length);
	}
}
