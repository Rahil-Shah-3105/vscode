consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { coalesce } from '../../../../../base/common/arrays.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { IMarkdownString, MarkdownString } from '../../../../../base/common/htmlContent.js';
import { Disposable, dispose, isDisposable, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { IRange, Range } from '../../../../../editor/common/core/range.js';
import { IDecorationOptions } from '../../../../../editor/common/editorCommon.js';
import { Command, isLocation } from '../../../../../editor/common/languages.js';
import { ITextModel } from '../../../../../editor/common/model.js';
import { IModelContentChange } from '../../../../../editor/common/model/mirrorTextModel.js';
import { Action2, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILabelService } from '../../../../../platform/label/common/label.js';
import { IChatRequestVariableEntry, isImageVariableEntry } from '../../common/attachments/chatVariableEntries.js';
import { IChatRequestVariableValue, IDynamicVariable, toAttachedContextDynamicVariable } from '../../common/attachments/chatVariables.js';
import { IChatWidget } from '../chat.js';
import { IChatWidgetContrib } from '../widget/chatWidget.js';

export const dynamicVariableDecorationType = 'chat-dynamic-variable';



export class ChatDynamicVariableModel extends Disposable implements IChatWidgetContrib {
	public static readonly ID = 'chatDynamicVariableModel';

	private _variables: IDynamicVariable[] = [];

	private readonly _onDidChangeReferences = this._register(new Emitter<void>());
	/**
	 * Fires whenever the set of dynamic-variable references changes (added,
	 * removed, moved, or restored). Consumers that render UI derived from the
	 * references should listen to this instead of relying on
	 * `onDidChangeParsedInput`, which does not fire when a reference is added
	 * without changing the parsed request (e.g. a `/command` reference that the
	 * parser resolves as a slash-prompt part).
	 */
	readonly onDidChangeReferences: Event<void> = this._onDidChangeReferences.event;

	get variables(): ReadonlyArray<IDynamicVariable> {
		return [...this._variables];
	}

	get id() {
		consoleObservableLogger.debug('>>> Entering id()');
		consoleObservableLogger.debug('<<< Exiting id()');
		return ChatDynamicVariableModel.ID;
	}

	private decorationData: { id: string; text: string; rangeOffset: number }[] = [];

	private readonly _editorListener = this._register(new MutableDisposable());

	constructor(
		private readonly widget: IChatWidget,
		@ILabelService private readonly labelService: ILabelService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(widget=${widget},labelService=${labelService})`);

		this._subscribeToEditor();
		this._register(widget.onDidChangeActiveInputEditor(() => {
			this._subscribeToEditor();
			this.updateDecorations();
		}));
		this._register(widget.input.attachmentModel.onDidChange(() => this.updateDecorations()));
		consoleObservableLogger.debug(`<<< Exiting constructor(widget=${widget},labelService=${labelService})`);
	}

	private _subscribeToEditor(): void {
		consoleObservableLogger.debug('>>> Entering _subscribeToEditor()');
		this._editorListener.value = this.widget.inputEditor.onDidChangeModelContent(e => {

			const removed: IDynamicVariable[] = [];
			let didChange = false;

			// Don't mutate entries in _variables, since they will be returned from the getter
			this._variables = coalesce(this._variables.map((ref, idx): IDynamicVariable | null => {
				consoleObservableLogger.debug(`_subscribeToEditor(): didChange → ${didChange}`);
				const model = this.widget.inputEditor.getModel();

				if (!model) {
					removed.push(ref);
					return null;
				}

				const data = this.decorationData[idx];
				if (!data) {
					removed.push(ref);
					return null;
				}
				const newRange = model.getDecorationRange(data.id);

				if (!newRange) {
					// gone
					removed.push(ref);
					return null;
				}

				const newText = model.getValueInRange(newRange);
				if (newText !== data.text) {
					const replacement = e.changes.find(change =>
						change.rangeOffset <= data.rangeOffset
						&& change.rangeOffset + change.rangeLength >= data.rangeOffset + data.text.length
					);
					const preservedRange = replacement && this.findReferenceRangeInReplacement(model, e.changes, replacement, data);
					if (preservedRange) {
						didChange = true;
						return { ...ref, range: preservedRange };
					}

					if (!replacement) {
						this.widget.inputEditor.executeEdits(this.id, [{
							range: newRange,
							text: '',
						}]);
						this.widget.refreshParsedInput();
					}

					removed.push(ref);
					return null;
				}

				if (newRange.equalsRange(ref.range)) {
					// all good
					return ref;
				}

				didChange = true;

				return { ...ref, range: newRange };
			}));

			// cleanup disposable variables
			dispose(removed.filter(isDisposable));

			if (didChange || removed.length > 0) {
				this.widget.refreshParsedInput();
				this._onDidChangeReferences.fire();
			}

			this.updateDecorations();
		});
		consoleObservableLogger.debug('<<< Exiting _subscribeToEditor()');
	}

	private findReferenceRangeInReplacement(
		model: ITextModel,
		changes: readonly IModelContentChange[],
		replacement: IModelContentChange,
		data: { text: string; rangeOffset: number }
	): Range | undefined {
		if (!data.text) {
			consoleObservableLogger.debug(`>>> Entering findReferenceRangeInReplacement(model=${model},changes=${changes},replacement=${replacement},data=${data})`);
			consoleObservableLogger.debug(`<<< Exiting findReferenceRangeInReplacement(model=${model},changes=${changes},replacement=${replacement},data=${data})`);
			return undefined;
		}

		const previousRelativeOffset = data.rangeOffset - replacement.rangeOffset;
		let matchOffset = replacement.text.indexOf(data.text);
		consoleObservableLogger.debug(`findReferenceRangeInReplacement(model=${model},changes=${changes},replacement=${replacement},data=${data}): matchOffset → ${matchOffset}`);
		let closestMatchOffset = matchOffset;
		consoleObservableLogger.debug(`findReferenceRangeInReplacement(model=${model},changes=${changes},replacement=${replacement},data=${data}): closestMatchOffset → ${closestMatchOffset}`);
		while (matchOffset !== -1) {
			if (Math.abs(matchOffset - previousRelativeOffset) < Math.abs(closestMatchOffset - previousRelativeOffset)) {
				closestMatchOffset = matchOffset;
			}
			matchOffset = replacement.text.indexOf(data.text, matchOffset + data.text.length);
		}

		if (closestMatchOffset === -1) {
			return undefined;
		}

		const precedingChangesDelta = changes.reduce((delta, change) =>
			change.rangeOffset < replacement.rangeOffset ? delta + change.text.length - change.rangeLength : delta, 0);
		const startOffset = replacement.rangeOffset + precedingChangesDelta + closestMatchOffset;
		const range = Range.fromPositions(
			model.getPositionAt(startOffset),
			model.getPositionAt(startOffset + data.text.length)
		);
		consoleObservableLogger.debug(`findReferenceRangeInReplacement(model=${model},changes=${changes},replacement=${replacement},data=${data}): precedingChangesDelta → ${precedingChangesDelta}`);
		return model.getValueInRange(range) === data.text ? range : undefined;
	}

	getInputState(contrib: Record<string, unknown>): void {
		consoleObservableLogger.debug(`>>> Entering getInputState(contrib=${contrib})`);
		contrib[ChatDynamicVariableModel.ID] = [...this._variables];
		consoleObservableLogger.debug(`<<< Exiting getInputState(contrib=${contrib})`);
	}

	setInputState(contrib: Readonly<Record<string, unknown>>): void {
		let s = contrib[ChatDynamicVariableModel.ID] as unknown[];
		consoleObservableLogger.debug(`setInputState(contrib=${contrib}): s → ${s}`);
		if (!Array.isArray(s)) {
			consoleObservableLogger.debug(`>>> Entering setInputState(contrib=${contrib})`);
			consoleObservableLogger.debug(`<<< Exiting setInputState(contrib=${contrib})`);
			s = [];
		}

		this.disposeVariables();
		this._variables = [];

		consoleObservableLogger.debug(`setInputState(contrib=${contrib}): this._variables → ${this._variables}`);
		for (const variable of s) {
			if (!isDynamicVariable(variable)) {
				continue;
			}

			this.addReference(variable);
		}
	}

	addReference(ref: IDynamicVariable): void {
		if (!isValidEditorRange(ref.range)) {
			consoleObservableLogger.debug(`>>> Entering addReference(ref=${ref})`);
			consoleObservableLogger.debug(`<<< Exiting addReference(ref=${ref})`);
			return;
		}

		const existingAttachment = this.widget.input.attachmentModel.attachments.find(attachment => attachment.id === ref.id && !attachment.range);
		consoleObservableLogger.debug(`addReference(ref=${ref}): existingAttachment → ${existingAttachment}`);
		if (existingAttachment) {
			ref = toAttachedContextDynamicVariable(existingAttachment, ref.range);
		}

		this._variables.push(ref);
		this.updateDecorations();
		this.widget.refreshParsedInput();
		this._onDidChangeReferences.fire();
	}

	private updateDecorations(): void {
		const model = this.widget.inputEditor.getModel();
		consoleObservableLogger.debug(`updateDecorations(): model → ${model}`);
		consoleObservableLogger.debug('>>> Entering updateDecorations()');
		if (!model) {
			this.decorationData = [];
		consoleObservableLogger.debug(`updateDecorations(): this.decorationData → ${this.decorationData}`);
			return;
		}

		const validVariables = this._variables.filter(v => isValidEditorRange(v.range));
		const decorationIds = this.widget.inputEditor.setDecorationsByType('chat', dynamicVariableDecorationType, validVariables.map((r): IDecorationOptions => ({
			range: r.range,
			hoverMessage: this.getHoverForReference(r)
		})));

		consoleObservableLogger.debug(`updateDecorations(): validVariables → ${validVariables}`);
		consoleObservableLogger.debug(`updateDecorations(): decorationIds → ${decorationIds}`);
		this._variables = validVariables.slice(0, decorationIds.length);
		this.decorationData = [];
		for (let i = 0; i < decorationIds.length; i++) {
			const range = this._variables[i].range;
			this.decorationData.push({
				id: decorationIds[i],
				text: model.getValueInRange(range),
				rangeOffset: model.getOffsetAt({ lineNumber: range.startLineNumber, column: range.startColumn })
			});
		}
		consoleObservableLogger.debug('<<< Exiting updateDecorations()');
	}

	private getHoverForReference(ref: IDynamicVariable): IMarkdownString | undefined {
		const attachment = this.widget.input.attachmentModel.attachments.find(attachment => attachment.id === ref.id && !attachment.range);
		consoleObservableLogger.debug(`getHoverForReference(ref=${ref}): attachment → ${attachment}`);
		if (attachment) {
			consoleObservableLogger.debug(`>>> Entering getHoverForReference(ref=${ref})`);
			consoleObservableLogger.debug(`<<< Exiting getHoverForReference(ref=${ref})`);
			return isImageVariableEntry(attachment) ? undefined : this.createAttachmentLabelHover(attachment);
		}

		const value = ref.data;
		if (URI.isUri(value)) {
			return new MarkdownString(this.labelService.getUriLabel(value, { relative: true }));
		} else if (isLocation(value)) {
			const prefix = ref.fullName ? ` ${ref.fullName}` : '';
			consoleObservableLogger.debug(`getHoverForReference(ref=${ref}): prefix → ${prefix}`);
			const rangeString = `#${value.range.startLineNumber}-${value.range.endLineNumber}`;
			return new MarkdownString(prefix + this.labelService.getUriLabel(value.uri, { relative: true }) + rangeString);
		} else {
			return undefined;
		}
	}

	private createAttachmentLabelHover(attachment: IChatRequestVariableEntry): IMarkdownString {
		consoleObservableLogger.debug(`>>> Entering createAttachmentLabelHover(attachment=${attachment})`);
		const resource = IChatRequestVariableEntry.toUri(attachment) ?? attachment.references?.find(reference => URI.isUri(reference.reference))?.reference;
		consoleObservableLogger.debug(`createAttachmentLabelHover(attachment=${attachment}): resource → ${resource}`);
		const label = URI.isUri(resource)
			? this.labelService.getUriLabel(resource, { relative: true })
			: attachment.modelDescription ?? attachment.fullName ?? attachment.name;
		consoleObservableLogger.debug(`createAttachmentLabelHover(attachment=${attachment}): label → ${label}`);
		return new MarkdownString().appendText(label);
	}

	/**
	 * Dispose all existing variables.
	 */
	private disposeVariables(): void {
		for (const variable of this._variables) {
			consoleObservableLogger.debug('>>> Entering disposeVariables()');
			if (isDisposable(variable)) {
				variable.dispose();
				consoleObservableLogger.debug('<<< Exiting disposeVariables()');
			}
		}
	}

	public override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.disposeVariables();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

/**
 * Loose check to filter objects that are obviously missing data
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function isDynamicVariable(obj: any): obj is IDynamicVariable {
	consoleObservableLogger.debug(`>>> Entering isDynamicVariable(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isDynamicVariable(obj=${obj})`);
	return obj &&
		typeof obj.id === 'string' &&
		Range.isIRange(obj.range) &&
		isValidEditorRange(obj.range) &&
		'data' in obj;
}

function isValidEditorRange(range: IRange): boolean {
	if (range.startLineNumber < 1 || range.endLineNumber < 1 || range.startColumn < 1 || range.endColumn < 1) {
		return false;
	}

	if (range.startLineNumber > range.endLineNumber) {
		return false;
	}

	if (range.startLineNumber === range.endLineNumber && range.startColumn >= range.endColumn) {
		return false;
	}

	return true;
}



export interface IAddDynamicVariableContext {
	id: string;
	widget: IChatWidget;
	range: IRange;
	variableData: IChatRequestVariableValue;
	command?: Command;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function isAddDynamicVariableContext(context: any): context is IAddDynamicVariableContext {
	consoleObservableLogger.debug(`>>> Entering isAddDynamicVariableContext(context=${context})`);
	consoleObservableLogger.debug(`<<< Exiting isAddDynamicVariableContext(context=${context})`);
	return 'widget' in context &&
		'range' in context &&
		'variableData' in context;
}

export class AddDynamicVariableAction extends Action2 {
	static readonly ID = 'workbench.action.chat.addDynamicVariable';

	constructor() {
		super({
			id: AddDynamicVariableAction.ID,
			title: '' // not displayed
		});
	}

	async run(accessor: ServicesAccessor, ...args: unknown[]) {
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},args=${args})`);
		const context = args[0];
		if (!isAddDynamicVariableContext(context)) {
			return;
		}

		let range = context.range;
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): range → ${range}`);
		const variableData = context.variableData;

		const doCleanup = () => {
			consoleObservableLogger.debug('>>> Entering doCleanup()');
			// Failed, remove the dangling variable prefix
			context.widget.inputEditor.executeEdits('chatInsertDynamicVariableWithArguments', [{ range: context.range, text: `` }]);
			consoleObservableLogger.debug('<<< Exiting doCleanup()');
		};

		// If this completion item has no command, return it directly
		if (context.command) {
			// Invoke the command on this completion item along with its args and return the result
			const commandService = accessor.get(ICommandService);
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): commandService → ${commandService}`);
			const selection: string | undefined = await commandService.executeCommand(context.command.id, ...(context.command.arguments ?? []));
			if (!selection) {
				doCleanup();
				return;
			}

			// Compute new range and variableData
			const insertText = ':' + selection;
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): insertText → ${insertText}`);
			const insertRange = new Range(range.startLineNumber, range.endColumn, range.endLineNumber, range.endColumn + insertText.length);
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): insertRange → ${insertRange}`);
			range = new Range(range.startLineNumber, range.startColumn, range.endLineNumber, range.endColumn + insertText.length);
			const editor = context.widget.inputEditor;
			const success = editor.executeEdits('chatInsertDynamicVariableWithArguments', [{ range: insertRange, text: insertText + ' ' }]);
			consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): success → ${success}`);
			if (!success) {
				doCleanup();
				return;
			}
		}

		context.widget.getContrib<ChatDynamicVariableModel>(ChatDynamicVariableModel.ID)?.addReference({
			id: context.id,
			range: range,
			isFile: true,
			data: variableData
		});
		consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},args=${args})`);
	}
}
registerAction2(AddDynamicVariableAction);
