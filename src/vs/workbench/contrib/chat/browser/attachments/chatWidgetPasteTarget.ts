consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../../base/common/uri.js';
import { IRange } from '../../../../../editor/common/core/range.js';
import { IChatRequestVariableEntry } from '../../common/attachments/chatVariableEntries.js';
import { IDynamicVariable, toAttachedContextDynamicVariable } from '../../common/attachments/chatVariables.js';
import { IChatPasteTarget, IChatWidget } from '../chat.js';
import { ChatDynamicVariableModel } from './chatDynamicVariables.js';
import { getDynamicVariablesForWidget } from './chatVariables.js';

/** Exposes a {@link IChatWidget} to the shared chat paste pipeline. */
export class ChatWidgetPasteTarget implements IChatPasteTarget {

	constructor(private readonly widget: IChatWidget) { }

	get sessionResource(): URI {
		// Falls back to the input itself for a widget with no loaded session, so
		// associated resources still have a stable cleanup key.
		return this.widget.viewModel?.sessionResource ?? this.widget.input.inputUri;
	}

	get attachments(): readonly IChatRequestVariableEntry[] {
		return this.widget.attachmentModel.attachments;
	}

	get inlineReferences(): readonly IDynamicVariable[] {
		return getDynamicVariablesForWidget(this.widget);
	}

	addAttachments(entries: readonly IChatRequestVariableEntry[]): void {
		consoleObservableLogger.debug(`>>> Entering addAttachments(entries=${entries})`);
		this.widget.attachmentModel.addContext(...entries);
		this.widget.refreshParsedInput();
		consoleObservableLogger.debug(`<<< Exiting addAttachments(entries=${entries})`);
	}

	removeAttachments(ids: readonly string[]): void {
		consoleObservableLogger.debug(`>>> Entering removeAttachments(ids=${ids})`);
		this.widget.attachmentModel.delete(...ids);
		this.widget.refreshParsedInput();
		consoleObservableLogger.debug(`<<< Exiting removeAttachments(ids=${ids})`);
	}

	addInlineAttachment(entry: IChatRequestVariableEntry, _text: string, range: IRange): void {
		consoleObservableLogger.debug(`>>> Entering addInlineAttachment(entry=${entry},_text=${_text},range=${range})`);
		this.widget.attachmentModel.addContext(entry);
		this.addInlineReference(toAttachedContextDynamicVariable(entry, range));
		consoleObservableLogger.debug(`<<< Exiting addInlineAttachment(entry=${entry},_text=${_text},range=${range})`);
	}

	addInlineReference(reference: IDynamicVariable): void {
		consoleObservableLogger.debug(`>>> Entering addInlineReference(reference=${reference})`);
		this.widget.getContrib<ChatDynamicVariableModel>(ChatDynamicVariableModel.ID)?.addReference(reference);
		this.widget.refreshParsedInput();
		consoleObservableLogger.debug(`<<< Exiting addInlineReference(reference=${reference})`);
	}

	isTerminalCommandPaste(text: string, range: IRange): boolean {
		consoleObservableLogger.debug(`>>> Entering isTerminalCommandPaste(text=${text},range=${range})`);
		consoleObservableLogger.debug(`<<< Exiting isTerminalCommandPaste(text=${text},range=${range})`);
		return this.widget.input.isTerminalCommandPaste(text, range);
	}
}
