/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as arrays from '../../../../base/common/arrays.js';
import { Delayer, first } from '../../../../base/common/async.js';
import { CancellationToken, CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { Color } from '../../../../base/common/color.js';
import { isCancellationError, onUnexpectedError, onUnexpectedExternalError } from '../../../../base/common/errors.js';
import { Event } from '../../../../base/common/event.js';
import { KeyCode, KeyMod } from '../../../../base/common/keyCodes.js';
import { Disposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import * as strings from '../../../../base/common/strings.js';
import { URI } from '../../../../base/common/uri.js';
import { ICodeEditor } from '../../../browser/editorBrowser.js';
import { EditorAction, EditorCommand, EditorContributionInstantiation, registerEditorAction, registerEditorCommand, registerEditorContribution, registerModelAndPositionCommand, ServicesAccessor } from '../../../browser/editorExtensions.js';
import { ICodeEditorService } from '../../../browser/services/codeEditorService.js';
import { EditorOption } from '../../../common/config/editorOptions.js';
import { IPosition, Position } from '../../../common/core/position.js';
import { IRange, Range } from '../../../common/core/range.js';
import { IEditorContribution, IEditorDecorationsCollection } from '../../../common/editorCommon.js';
import { EditorContextKeys } from '../../../common/editorContextKeys.js';
import { IModelDeltaDecoration, ITextModel, TrackedRangeStickiness } from '../../../common/model.js';
import { ModelDecorationOptions } from '../../../common/model/textModel.js';
import { LinkedEditingRangeProvider, LinkedEditingRanges } from '../../../common/languages.js';
import { ILanguageConfigurationService } from '../../../common/languages/languageConfigurationRegistry.js';
import * as nls from '../../../../nls.js';
import { ContextKeyExpr, IContextKey, IContextKeyService, RawContextKey } from '../../../../platform/contextkey/common/contextkey.js';
import { KeybindingWeight } from '../../../../platform/keybinding/common/keybindingsRegistry.js';
import { ILanguageFeaturesService } from '../../../common/services/languageFeatures.js';
import { registerColor } from '../../../../platform/theme/common/colorRegistry.js';
import { LanguageFeatureRegistry } from '../../../common/languageFeatureRegistry.js';
import { ISingleEditOperation } from '../../../common/core/editOperation.js';
import { IFeatureDebounceInformation, ILanguageFeatureDebounceService } from '../../../common/services/languageFeatureDebounce.js';
import { StopWatch } from '../../../../base/common/stopwatch.js';
import './linkedEditing.css';
consoleObservableLogger = new ConsoleObservableLogger();

export const CONTEXT_ONTYPE_RENAME_INPUT_VISIBLE = new RawContextKey<boolean>('LinkedEditingInputVisible', false);

const DECORATION_CLASS_NAME = 'linked-editing-decoration';

export class LinkedEditingContribution extends Disposable implements IEditorContribution {

	public static readonly ID = 'editor.contrib.linkedEditing';

	private static readonly DECORATION = ModelDecorationOptions.register({
		description: 'linked-editing',
		stickiness: TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges,
		className: DECORATION_CLASS_NAME
	});

	static get(editor: ICodeEditor): LinkedEditingContribution | null {
		consoleObservableLogger.debug(`>>> Entering get(editor=${editor})`);
		consoleObservableLogger.debug(`<<< Exiting get(editor=${editor})`);
		return editor.getContribution<LinkedEditingContribution>(LinkedEditingContribution.ID);
	}

	private _debounceDuration: number | undefined;

	private readonly _editor: ICodeEditor;
	private readonly _providers: LanguageFeatureRegistry<LinkedEditingRangeProvider>;
	private _enabled: boolean;

	private readonly _visibleContextKey: IContextKey<boolean>;
	private readonly _debounceInformation: IFeatureDebounceInformation;

	private _rangeUpdateTriggerPromise: Promise<unknown> | null;
	private _rangeSyncTriggerPromise: Promise<unknown> | null;

	private _currentRequestCts: CancellationTokenSource | null;
	private _currentRequestPosition: Position | null;
	private _currentRequestModelVersion: number | null;

	private _currentDecorations: IEditorDecorationsCollection; // The one at index 0 is the reference one
	private _syncRangesToken: number = 0;

	private _languageWordPattern: RegExp | null;
	private _currentWordPattern: RegExp | null;
	private _ignoreChangeEvent: boolean;

	private readonly _localToDispose = this._register(new DisposableStore());

	constructor(
		editor: ICodeEditor,
		@IContextKeyService contextKeyService: IContextKeyService,
		@ILanguageFeaturesService languageFeaturesService: ILanguageFeaturesService,
		@ILanguageConfigurationService private readonly languageConfigurationService: ILanguageConfigurationService,
		@ILanguageFeatureDebounceService languageFeatureDebounceService: ILanguageFeatureDebounceService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(editor=${editor},contextKeyService=${contextKeyService},languageFeaturesService=${languageFeaturesService},languageConfigurationService=${languageConfigurationService},languageFeatureDebounceService=${languageFeatureDebounceService})`);
		this._editor = editor;
		this._providers = languageFeaturesService.linkedEditingRangeProvider;
		consoleObservableLogger.debug(`constructor(editor=${editor},contextKeyService=${contextKeyService},languageFeaturesService=${languageFeaturesService},languageConfigurationService=${languageConfigurationService},languageFeatureDebounceService=${languageFeatureDebounceService}): this._editor → ${this._editor}`);
		this._enabled = false;
		this._visibleContextKey = CONTEXT_ONTYPE_RENAME_INPUT_VISIBLE.bindTo(contextKeyService);
		this._debounceInformation = languageFeatureDebounceService.for(this._providers, 'Linked Editing', { max: 200 });

		this._currentDecorations = this._editor.createDecorationsCollection();
		consoleObservableLogger.debug(`constructor(editor=${editor},contextKeyService=${contextKeyService},languageFeaturesService=${languageFeaturesService},languageConfigurationService=${languageConfigurationService},languageFeatureDebounceService=${languageFeatureDebounceService}): this._providers → ${this._providers}`);
		this._languageWordPattern = null;
		this._currentWordPattern = null;
		this._ignoreChangeEvent = false;
		consoleObservableLogger.debug(`constructor(editor=${editor},contextKeyService=${contextKeyService},languageFeaturesService=${languageFeaturesService},languageConfigurationService=${languageConfigurationService},languageFeatureDebounceService=${languageFeatureDebounceService}): this._enabled → ${this._enabled}`);
		this._localToDispose = this._register(new DisposableStore());

		this._rangeUpdateTriggerPromise = null;
		this._rangeSyncTriggerPromise = null;

		this._currentRequestCts = null;
		consoleObservableLogger.debug(`constructor(editor=${editor},contextKeyService=${contextKeyService},languageFeaturesService=${languageFeaturesService},languageConfigurationService=${languageConfigurationService},languageFeatureDebounceService=${languageFeatureDebounceService}): this._languageWordPattern → ${this._languageWordPattern}`);
		this._currentRequestPosition = null;
		this._currentRequestModelVersion = null;
		consoleObservableLogger.debug(`constructor(editor=${editor},contextKeyService=${contextKeyService},languageFeaturesService=${languageFeaturesService},languageConfigurationService=${languageConfigurationService},languageFeatureDebounceService=${languageFeatureDebounceService}): this._currentWordPattern → ${this._currentWordPattern}`);

		this._register(this._editor.onDidChangeModel(() => this.reinitialize(true)));
		consoleObservableLogger.debug(`constructor(editor=${editor},contextKeyService=${contextKeyService},languageFeaturesService=${languageFeaturesService},languageConfigurationService=${languageConfigurationService},languageFeatureDebounceService=${languageFeatureDebounceService}): this._ignoreChangeEvent → ${this._ignoreChangeEvent}`);

		this._register(this._editor.onDidChangeConfiguration(e => {
			if (e.hasChanged(EditorOption.linkedEditing) || e.hasChanged(EditorOption.renameOnType)) {
				consoleObservableLogger.debug(`constructor(editor=${editor},contextKeyService=${contextKeyService},languageFeaturesService=${languageFeaturesService},languageConfigurationService=${languageConfigurationService},languageFeatureDebounceService=${languageFeatureDebounceService}): this._rangeUpdateTriggerPromise → ${this._rangeUpdateTriggerPromise}`);
				this.reinitialize(false);
			}
		}));
		this._register(this._providers.onDidChange(() => this.reinitialize(false)));
		consoleObservableLogger.debug(`constructor(editor=${editor},contextKeyService=${contextKeyService},languageFeaturesService=${languageFeaturesService},languageConfigurationService=${languageConfigurationService},languageFeatureDebounceService=${languageFeatureDebounceService}): this._rangeSyncTriggerPromise → ${this._rangeSyncTriggerPromise}`);
		consoleObservableLogger.debug(`constructor(editor=${editor},contextKeyService=${contextKeyService},languageFeaturesService=${languageFeaturesService},languageConfigurationService=${languageConfigurationService},languageFeatureDebounceService=${languageFeatureDebounceService}): this._currentRequestCts → ${this._currentRequestCts}`);
		consoleObservableLogger.debug(`constructor(editor=${editor},contextKeyService=${contextKeyService},languageFeaturesService=${languageFeaturesService},languageConfigurationService=${languageConfigurationService},languageFeatureDebounceService=${languageFeatureDebounceService}): this._currentRequestPosition → ${this._currentRequestPosition}`);
		consoleObservableLogger.debug(`constructor(editor=${editor},contextKeyService=${contextKeyService},languageFeaturesService=${languageFeaturesService},languageConfigurationService=${languageConfigurationService},languageFeatureDebounceService=${languageFeatureDebounceService}): this._currentRequestModelVersion → ${this._currentRequestModelVersion}`);
		this._register(this._editor.onDidChangeModelLanguage(() => this.reinitialize(true)));

		this.reinitialize(true);
	}

	private reinitialize(forceRefresh: boolean) {
		consoleObservableLogger.debug(`>>> Entering reinitialize(forceRefresh=${forceRefresh})`);
		const model = this._editor.getModel();
		const isEnabled = model !== null && (this._editor.getOption(EditorOption.linkedEditing) || this._editor.getOption(EditorOption.renameOnType)) && this._providers.has(model);
		consoleObservableLogger.debug(`reinitialize(forceRefresh=${forceRefresh}): model → ${model}`);
		if (isEnabled === this._enabled && !forceRefresh) {
			consoleObservableLogger.debug(`reinitialize(forceRefresh=${forceRefresh}): isEnabled → ${isEnabled}`);
			return;
		}

		this._enabled = isEnabled;

		consoleObservableLogger.debug(`reinitialize(forceRefresh=${forceRefresh}): this._enabled → ${this._enabled}`);
		this.clearRanges();
		this._localToDispose.clear();

		if (!isEnabled || model === null) {
			return;
		}

		this._localToDispose.add(
			Event.runAndSubscribe(
				model.onDidChangeLanguageConfiguration,
				() => {
					this._languageWordPattern = this.languageConfigurationService.getLanguageConfiguration(model.getLanguageId()).getWordDefinition();
				}
			)
		);

		const rangeUpdateScheduler = new Delayer(this._debounceInformation.get(model));
		consoleObservableLogger.debug(`reinitialize(forceRefresh=${forceRefresh}): rangeUpdateScheduler → ${rangeUpdateScheduler}`);
		const triggerRangeUpdate = () => {
			consoleObservableLogger.debug('>>> Entering triggerRangeUpdate()');
			this._rangeUpdateTriggerPromise = rangeUpdateScheduler.trigger(() => this.updateRanges(), this._debounceDuration ?? this._debounceInformation.get(model));
			consoleObservableLogger.debug('<<< Exiting triggerRangeUpdate()');
		};
		const rangeSyncScheduler = new Delayer(0);
		const triggerRangeSync = (token: number) => {
			this._rangeSyncTriggerPromise = rangeSyncScheduler.trigger(() => this._syncRanges(token));
		};
		this._localToDispose.add(this._editor.onDidChangeCursorPosition(() => {
			triggerRangeUpdate();
		}));
		this._localToDispose.add(this._editor.onDidChangeModelContent((e) => {
			if (!this._ignoreChangeEvent) {
				if (this._currentDecorations.length > 0) {
					const referenceRange = this._currentDecorations.getRange(0);
					consoleObservableLogger.debug(`reinitialize(forceRefresh=${forceRefresh}): referenceRange → ${referenceRange}`);
					if (referenceRange && e.changes.every(c => referenceRange.intersectRanges(c.range))) {
						triggerRangeSync(this._syncRangesToken);
						return;
					}
				}
			}
			triggerRangeUpdate();
		}));
		this._localToDispose.add({
			dispose: () => {
				rangeUpdateScheduler.dispose();
				rangeSyncScheduler.dispose();
				consoleObservableLogger.debug('>>> Entering dispose()');
				consoleObservableLogger.debug('<<< Exiting dispose()');
			}
		});
		this.updateRanges();
		consoleObservableLogger.debug(`reinitialize(forceRefresh=${forceRefresh}): rangeSyncScheduler → ${rangeSyncScheduler}`);
	}

	private _syncRanges(token: number): void {
		// delayed invocation, make sure we're still on
		if (!this._editor.hasModel() || token !== this._syncRangesToken || this._currentDecorations.length === 0) {
			// nothing to do
			return;
		}

		const model = this._editor.getModel();
		const referenceRange = this._currentDecorations.getRange(0);

		if (!referenceRange || referenceRange.startLineNumber !== referenceRange.endLineNumber) {
			return this.clearRanges();
		}

		const referenceValue = model.getValueInRange(referenceRange);
		if (this._currentWordPattern) {
			const match = referenceValue.match(this._currentWordPattern);
			const matchLength = match ? match[0].length : 0;
			if (matchLength !== referenceValue.length) {
				return this.clearRanges();
			}
		}

		const edits: ISingleEditOperation[] = [];
		for (let i = 1, len = this._currentDecorations.length; i < len; i++) {
			const mirrorRange = this._currentDecorations.getRange(i);
			if (!mirrorRange) {
				continue;
			}
			if (mirrorRange.startLineNumber !== mirrorRange.endLineNumber) {
				edits.push({
					range: mirrorRange,
					text: referenceValue
				});
			} else {
				let oldValue = model.getValueInRange(mirrorRange);
				let newValue = referenceValue;
				let rangeStartColumn = mirrorRange.startColumn;
				let rangeEndColumn = mirrorRange.endColumn;

				const commonPrefixLength = strings.commonPrefixLength(oldValue, newValue);
				rangeStartColumn += commonPrefixLength;
				oldValue = oldValue.substr(commonPrefixLength);
				newValue = newValue.substr(commonPrefixLength);

				const commonSuffixLength = strings.commonSuffixLength(oldValue, newValue);
				rangeEndColumn -= commonSuffixLength;
				oldValue = oldValue.substr(0, oldValue.length - commonSuffixLength);
				newValue = newValue.substr(0, newValue.length - commonSuffixLength);

				if (rangeStartColumn !== rangeEndColumn || newValue.length !== 0) {
					edits.push({
						range: new Range(mirrorRange.startLineNumber, rangeStartColumn, mirrorRange.endLineNumber, rangeEndColumn),
						text: newValue
					});
				}
			}
		}

		if (edits.length === 0) {
			return;
		}

		try {
			this._editor.popUndoStop();
			this._ignoreChangeEvent = true;
			const prevEditOperationType = this._editor._getViewModel().getPrevEditOperationType();
			this._editor.executeEdits('linkedEditing', edits);
			this._editor._getViewModel().setPrevEditOperationType(prevEditOperationType);
		} finally {
			this._ignoreChangeEvent = false;
		}
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.clearRanges();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	public clearRanges(): void {
		this._visibleContextKey.set(false);
		this._currentDecorations.clear();
		if (this._currentRequestCts) {
			consoleObservableLogger.debug('>>> Entering clearRanges()');
			this._currentRequestCts.cancel();
			this._currentRequestCts = null;
			this._currentRequestPosition = null;
			consoleObservableLogger.debug(`clearRanges(): this._currentRequestCts → ${this._currentRequestCts}`);
		}
	}

	public get currentUpdateTriggerPromise(): Promise<unknown> {
		return this._rangeUpdateTriggerPromise || Promise.resolve();
	}

	public get currentSyncTriggerPromise(): Promise<unknown> {
		return this._rangeSyncTriggerPromise || Promise.resolve();
	}

	public async updateRanges(force = false): Promise<void> {
		if (!this._editor.hasModel()) {
			consoleObservableLogger.debug(`>>> Entering updateRanges(force=${force})`);
			this.clearRanges();
			consoleObservableLogger.error(`Exception in updateRanges(force=${force}): ${(err as Error).message}`, err);
			return;
		}

		const position = this._editor.getPosition();
		consoleObservableLogger.debug(`updateRanges(force=${force}): position → ${position}`);
		if (!this._enabled && !force || this._editor.getSelections().length > 1) {
			// disabled or multicursor
			this.clearRanges();
			return;
		}

		const model = this._editor.getModel();
		consoleObservableLogger.debug(`updateRanges(force=${force}): model → ${model}`);
		const modelVersionId = model.getVersionId();
		consoleObservableLogger.debug(`updateRanges(force=${force}): modelVersionId → ${modelVersionId}`);
		if (this._currentRequestPosition && this._currentRequestModelVersion === modelVersionId) {
			if (position.equals(this._currentRequestPosition)) {
				return; // same position
			}
			if (this._currentDecorations.length > 0) {
				const range = this._currentDecorations.getRange(0);
				consoleObservableLogger.debug(`updateRanges(force=${force}): range → ${range}`);
				if (range && range.containsPosition(position)) {
					return; // just moving inside the existing primary range
				}
			}
		}

		if (!this._currentRequestPosition?.equals(position)) {
			// Get the current range of the first decoration (reference range)
			const currentRange = this._currentDecorations.getRange(0);
			consoleObservableLogger.debug(`updateRanges(force=${force}): currentRange → ${currentRange}`);
			// If there is no current range or the current range does not contain the new position, clear the ranges
			if (!currentRange?.containsPosition(position)) {
				// Clear existing decorations while we compute new ones
				this.clearRanges();
			}
		}

		this._currentRequestPosition = position;
		this._currentRequestModelVersion = modelVersionId;
		consoleObservableLogger.debug(`updateRanges(force=${force}): this._currentRequestPosition → ${this._currentRequestPosition}`);

		const currentRequestCts = this._currentRequestCts = new CancellationTokenSource();
		consoleObservableLogger.debug(`updateRanges(force=${force}): this._currentRequestModelVersion → ${this._currentRequestModelVersion}`);
		try {
			const sw = new StopWatch(false);
			consoleObservableLogger.debug(`updateRanges(force=${force}): sw → ${sw}`);
			const response = await getLinkedEditingRanges(this._providers, model, position, currentRequestCts.token);
			consoleObservableLogger.debug(`updateRanges(force=${force}): response → ${response}`);
			this._debounceInformation.update(model, sw.elapsed());
			if (currentRequestCts !== this._currentRequestCts) {
				consoleObservableLogger.debug(`>>> Entering getLinkedEditingRanges(providers=${providers},model=${model},position=${position},token=<redacted>)`);
				consoleObservableLogger.debug(`<<< Exiting getLinkedEditingRanges(providers=${providers},model=${model},position=${position},token=<redacted>)`);
				consoleObservableLogger.error(`Exception in getLinkedEditingRanges(providers=${providers},model=${model},position=${position},token=<redacted>): ${(e as Error).message}`, e);
				return;
			}
			this._currentRequestCts = null;
			if (modelVersionId !== model.getVersionId()) {
				consoleObservableLogger.debug(`updateRanges(force=${force}): this._currentRequestCts → ${this._currentRequestCts}`);
				return;
			}

			let ranges: IRange[] = [];
			if (response?.ranges) {
				ranges = response.ranges;
			}

			this._currentWordPattern = response?.wordPattern || this._languageWordPattern;

			consoleObservableLogger.debug(`updateRanges(force=${force}): this._currentWordPattern → ${this._currentWordPattern}`);
			let foundReferenceRange = false;
			consoleObservableLogger.debug(`updateRanges(force=${force}): foundReferenceRange → ${foundReferenceRange}`);
			for (let i = 0, len = ranges.length; i < len; i++) {
				if (Range.containsPosition(ranges[i], position)) {
					foundReferenceRange = true;
					if (i !== 0) {
						const referenceRange = ranges[i];
						ranges.splice(i, 1);
						ranges.unshift(referenceRange);
					}
					break;
				}
			}

			if (!foundReferenceRange) {
				// Cannot do linked editing if the ranges are not where the cursor is...
				this.clearRanges();
				return;
			}

			const decorations: IModelDeltaDecoration[] = ranges.map(range => ({ range: range, options: LinkedEditingContribution.DECORATION }));
			this._visibleContextKey.set(true);
			this._currentDecorations.set(decorations);
			this._syncRangesToken++; // cancel any pending syncRanges call
		} catch (err) {
			if (!isCancellationError(err)) {
				onUnexpectedError(err);
			}
			if (this._currentRequestCts === currentRequestCts || !this._currentRequestCts) {
				// stop if we are still the latest request
				this.clearRanges();
			}
		}

	consoleObservableLogger.debug(`updateRanges(force=${force}): currentRequestCts → ${currentRequestCts}`);
	}

	// for testing
	public setDebounceDuration(timeInMS: number) {
		consoleObservableLogger.debug(`>>> Entering setDebounceDuration(timeInMS=${timeInMS})`);
		consoleObservableLogger.debug(`setDebounceDuration(timeInMS=${timeInMS}): this._debounceDuration → ${this._debounceDuration}`);
		this._debounceDuration = timeInMS;
	}

	// private printDecorators(model: ITextModel) {
	// 	return this._currentDecorations.map(d => {
	// 		const range = model.getDecorationRange(d);
	// 		if (range) {
	// 			return this.printRange(range);
	// 		}
	// 		return 'invalid';
	// 	}).join(',');
	// }

	// private printChanges(changes: IModelContentChange[]) {
	// 	return changes.map(c => {
	// 		return `${this.printRange(c.range)} - ${c.text}`;
	// 	}
	// 	).join(',');
	// }

	// private printRange(range: IRange) {
	// 	return `${range.startLineNumber},${range.startColumn}/${range.endLineNumber},${range.endColumn}`;
	// }
}

export class LinkedEditingAction extends EditorAction {
	constructor() {
		super({
			id: 'editor.action.linkedEditing',
			label: nls.localize2('linkedEditing.label', "Start Linked Editing"),
			precondition: ContextKeyExpr.and(EditorContextKeys.writable, EditorContextKeys.hasRenameProvider),
			kbOpts: {
				kbExpr: EditorContextKeys.editorTextFocus,
				primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.F2,
				weight: KeybindingWeight.EditorContrib
			}
		});
	}

	override runCommand(accessor: ServicesAccessor, args: [URI, IPosition]): void | Promise<void> {
		const editorService = accessor.get(ICodeEditorService);
		consoleObservableLogger.debug(`runCommand(accessor=${accessor},args=${args}): editorService → ${editorService}`);
		const [uri, pos] = Array.isArray(args) && args || [undefined, undefined];

		if (URI.isUri(uri) && Position.isIPosition(pos)) {
			consoleObservableLogger.debug(`>>> Entering runCommand(accessor=${accessor},args=${args})`);
			return editorService.openCodeEditor({ resource: uri }, editorService.getActiveCodeEditor()).then(editor => {
				if (!editor) {
					return;
				}
				editor.setPosition(pos);
				editor.invokeWithinContext(accessor => {
					this.reportTelemetry(accessor, editor);
					return this.run(accessor, editor);
				});
			consoleObservableLogger.debug(`<<< Exiting runCommand(accessor=${accessor},args=${args})`);
			}, onUnexpectedError);
		}

		return super.runCommand(accessor, args);
	}

	run(_accessor: ServicesAccessor, editor: ICodeEditor): Promise<void> {
		const controller = LinkedEditingContribution.get(editor);
		if (controller) {
			consoleObservableLogger.debug(`>>> Entering run(_accessor=${_accessor},editor=${editor})`);
			return Promise.resolve(controller.updateRanges(true));
		}
		return Promise.resolve();
	}
}

const LinkedEditingCommand = EditorCommand.bindToContribution<LinkedEditingContribution>(LinkedEditingContribution.get);
registerEditorCommand(new LinkedEditingCommand({
	id: 'cancelLinkedEditingInput',
	precondition: CONTEXT_ONTYPE_RENAME_INPUT_VISIBLE,
	handler: x => x.clearRanges(),
	kbOpts: {
		kbExpr: EditorContextKeys.editorTextFocus,
		weight: KeybindingWeight.EditorContrib + 99,
		primary: KeyCode.Escape,
		secondary: [KeyMod.Shift | KeyCode.Escape]
	}
}));


function getLinkedEditingRanges(providers: LanguageFeatureRegistry<LinkedEditingRangeProvider>, model: ITextModel, position: Position, token: CancellationToken): Promise<LinkedEditingRanges | undefined | null> {
	const orderedByScore = providers.ordered(model);

	// in order of score ask the linked editing range provider
	// until someone response with a good result
	// (good = not null)
	return first<LinkedEditingRanges | undefined | null>(orderedByScore.map(provider => async () => {
		try {
			return await provider.provideLinkedEditingRanges(model, position, token);
		} catch (e) {
			onUnexpectedExternalError(e);
			return undefined;
		}
	}), result => !!result && arrays.isNonEmptyArray(result?.ranges));
}

export const editorLinkedEditingBackground = registerColor('editor.linkedEditingBackground', { dark: Color.fromHex('#f00').transparent(0.3), light: Color.fromHex('#f00').transparent(0.3), hcDark: Color.fromHex('#f00').transparent(0.3), hcLight: Color.white }, nls.localize('editorLinkedEditingBackground', 'Background color when the editor auto renames on type.'));

registerModelAndPositionCommand('_executeLinkedEditingProvider', (_accessor, model, position) => {
	const { linkedEditingRangeProvider } = _accessor.get(ILanguageFeaturesService);
	return getLinkedEditingRanges(linkedEditingRangeProvider, model, position, CancellationToken.None);
});

registerEditorContribution(LinkedEditingContribution.ID, LinkedEditingContribution, EditorContributionInstantiation.AfterFirstRender);
registerEditorAction(LinkedEditingAction);
