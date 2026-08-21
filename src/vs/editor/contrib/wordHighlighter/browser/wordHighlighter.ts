/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { alert } from '../../../../base/browser/ui/aria/aria.js';
import { CancelablePromise, createCancelablePromise, Delayer, first } from '../../../../base/common/async.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { onUnexpectedError, onUnexpectedExternalError } from '../../../../base/common/errors.js';
import { KeyCode, KeyMod } from '../../../../base/common/keyCodes.js';
import { Disposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../../base/common/map.js';
import { matchesScheme, Schemas } from '../../../../base/common/network.js';
import { isEqual } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService, RawContextKey } from '../../../../platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '../../../../platform/keybinding/common/keybindingsRegistry.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IActiveCodeEditor, ICodeEditor, isDiffEditor } from '../../../browser/editorBrowser.js';
import { EditorAction, EditorContributionInstantiation, IActionOptions, registerEditorAction, registerEditorContribution, registerModelAndPositionCommand } from '../../../browser/editorExtensions.js';
import { ICodeEditorService } from '../../../browser/services/codeEditorService.js';
import { EditorOption } from '../../../common/config/editorOptions.js';
import { Position } from '../../../common/core/position.js';
import { Range } from '../../../common/core/range.js';
import { Selection } from '../../../common/core/selection.js';
import { IWordAtPosition } from '../../../common/core/wordHelper.js';
import { CursorChangeReason, ICursorPositionChangedEvent } from '../../../common/cursorEvents.js';
import { IDiffEditor, IEditorContribution, IEditorDecorationsCollection } from '../../../common/editorCommon.js';
import { EditorContextKeys } from '../../../common/editorContextKeys.js';
import { registerEditorFeature } from '../../../common/editorFeatures.js';
import { LanguageFeatureRegistry } from '../../../common/languageFeatureRegistry.js';
import { DocumentHighlight, DocumentHighlightProvider, MultiDocumentHighlightProvider } from '../../../common/languages.js';
import { score } from '../../../common/languageSelector.js';
import { IModelDeltaDecoration, ITextModel, shouldSynchronizeModel } from '../../../common/model.js';
import { ILanguageFeaturesService } from '../../../common/services/languageFeatures.js';
import { ITextModelService } from '../../../common/services/resolverService.js';
import { getHighlightDecorationOptions } from './highlightDecorations.js';
import { TextualMultiDocumentHighlightFeature } from './textualHighlightProvider.js';

const ctxHasWordHighlights = new RawContextKey<boolean>('hasWordHighlights', false);

export function getOccurrencesAtPosition(registry: LanguageFeatureRegistry<DocumentHighlightProvider>, model: ITextModel, position: Position, token: CancellationToken): Promise<ResourceMap<DocumentHighlight[]> | null | undefined> {
	const orderedByScore = registry.ordered(model);

	// in order of score ask the occurrences provider
	// until someone response with a good result
	// (good = non undefined and non null value)
	// (result of size == 0 is valid, no highlights is a valid/expected result -- not a signal to fall back to other providers)
	return first<DocumentHighlight[] | null | undefined>(orderedByScore.map(provider => () => {
		return Promise.resolve(provider.provideDocumentHighlights(model, position, token))
			.then(undefined, onUnexpectedExternalError);
	}), (result): result is DocumentHighlight[] => result !== undefined && result !== null).then(result => {
		if (result) {
			const map = new ResourceMap<DocumentHighlight[]>();
			map.set(model.uri, result);
			return map;
		}
		return new ResourceMap<DocumentHighlight[]>();
	});
}

export function getOccurrencesAcrossMultipleModels(registry: LanguageFeatureRegistry<MultiDocumentHighlightProvider>, model: ITextModel, position: Position, token: CancellationToken, otherModels: ITextModel[]): Promise<ResourceMap<DocumentHighlight[]> | null | undefined> {
	const orderedByScore = registry.ordered(model);

	// in order of score ask the occurrences provider
	// until someone response with a good result
	// (good = non undefined and non null ResourceMap)
	// (result of size == 0 is valid, no highlights is a valid/expected result -- not a signal to fall back to other providers)
	return first<ResourceMap<DocumentHighlight[]> | null | undefined>(orderedByScore.map(provider => () => {
		const filteredModels = otherModels.filter(otherModel => {
			return shouldSynchronizeModel(otherModel);
		}).filter(otherModel => {
			return score(provider.selector, otherModel.uri, otherModel.getLanguageId(), true, undefined, undefined) > 0;
		});
		return Promise.resolve(provider.provideMultiDocumentHighlights(model, position, filteredModels, token))
			.then(undefined, onUnexpectedExternalError);
	}), (result): result is ResourceMap<DocumentHighlight[]> => result !== undefined && result !== null);
}

interface IOccurenceAtPositionRequest {
	readonly result: Promise<ResourceMap<DocumentHighlight[]>>;
	isValid(model: ITextModel, selection: Selection, decorations: IEditorDecorationsCollection): boolean;
	cancel(): void;
}

interface IWordHighlighterQuery {
	modelInfo: {
		modelURI: URI;
		selection: Selection;
	} | null;
}

abstract class OccurenceAtPositionRequest implements IOccurenceAtPositionRequest {

	private readonly _wordRange: Range | null;
	private _result: CancelablePromise<ResourceMap<DocumentHighlight[]>> | null;

	constructor(private readonly _model: ITextModel, private readonly _selection: Selection, private readonly _wordSeparators: string) {
		consoleObservableLogger.debug(`>>> Entering constructor(ITextModel=${ITextModel},Selection=${Selection},string=${string})`);
		this._wordRange = this._getCurrentWordRange(_model, _selection);
		this._result = null;
		consoleObservableLogger.debug(`constructor(ITextModel=${ITextModel},Selection=${Selection},string=${string}): this._result → ${this._result}`);
		consoleObservableLogger.debug(`<<< Exiting constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService})`);
	}

	get result() {
		consoleObservableLogger.debug('>>> Entering result()');
		if (!this._result) {
			this._result = createCancelablePromise(token => this._compute(this._model, this._selection, this._wordSeparators, token));
		}
		return this._result;
	}

	protected abstract _compute(model: ITextModel, selection: Selection, wordSeparators: string, token: CancellationToken): Promise<ResourceMap<DocumentHighlight[]>>;

	private _getCurrentWordRange(model: ITextModel, selection: Selection): Range | null {
		const word = model.getWordAtPosition(selection.getPosition());
		consoleObservableLogger.debug(`_getCurrentWordRange(model=${model},selection=${selection}): word → ${word}`);
		if (word) {
			consoleObservableLogger.debug(`>>> Entering _getCurrentWordRange(model=${model},selection=${selection})`);
		consoleObservableLogger.debug(`<<< Exiting _getCurrentWordRange(model=${model},selection=${selection})`);
			return new Range(selection.startLineNumber, word.startColumn, selection.startLineNumber, word.endColumn);
		}
		consoleObservableLogger.debug(`>>> Entering _compute(model=${model},selection=${selection},wordSeparators=${wordSeparators},token=<redacted>)`);
		consoleObservableLogger.debug(`<<< Exiting _compute(model=${model},selection=${selection},wordSeparators=${wordSeparators},token=<redacted>)`);
		return null;
	}

	public isValid(model: ITextModel, selection: Selection, decorations: IEditorDecorationsCollection): boolean {

		const lineNumber = selection.startLineNumber;
		const startColumn = selection.startColumn;
		const endColumn = selection.endColumn;
		const currentWordRange = this._getCurrentWordRange(model, selection);

		let requestIsValid = Boolean(this._wordRange && this._wordRange.equalsRange(currentWordRange));

		// Even if we are on a different word, if that word is in the decorations ranges, the request is still valid
		// (Same symbol)
		for (let i = 0, len = decorations.length; !requestIsValid && i < len; i++) {
			const range = decorations.getRange(i);
			if (range && range.startLineNumber === lineNumber) {
				if (range.startColumn <= startColumn && range.endColumn >= endColumn) {
					requestIsValid = true;
				}
			}
		}

		return requestIsValid;
	}

	public cancel(): void {
		consoleObservableLogger.debug('>>> Entering cancel()');
		this.result.cancel();
		consoleObservableLogger.debug('<<< Exiting cancel()');
	}
}

class SemanticOccurenceAtPositionRequest extends OccurenceAtPositionRequest {

	private readonly _providers: LanguageFeatureRegistry<DocumentHighlightProvider>;

	constructor(model: ITextModel, selection: Selection, wordSeparators: string, providers: LanguageFeatureRegistry<DocumentHighlightProvider>) {
		super(model, selection, wordSeparators);
		consoleObservableLogger.debug(`>>> Entering constructor(model=${model},selection=${selection},wordSeparators=${wordSeparators},providers=${providers})`);
		this._providers = providers;
		consoleObservableLogger.debug(`constructor(model=${model},selection=${selection},wordSeparators=${wordSeparators},providers=${providers}): this._providers → ${this._providers}`);
	}

	protected _compute(model: ITextModel, selection: Selection, wordSeparators: string, token: CancellationToken): Promise<ResourceMap<DocumentHighlight[]>> {
		return getOccurrencesAtPosition(this._providers, model, selection.getPosition(), token).then(value => {
			if (!value) {
				return new ResourceMap<DocumentHighlight[]>();
			}
			return value;
		});
	}
}

class MultiModelOccurenceRequest extends OccurenceAtPositionRequest {
	private readonly _providers: LanguageFeatureRegistry<MultiDocumentHighlightProvider>;
	private readonly _otherModels: ITextModel[];

	constructor(model: ITextModel, selection: Selection, wordSeparators: string, providers: LanguageFeatureRegistry<MultiDocumentHighlightProvider>, otherModels: ITextModel[]) {
		super(model, selection, wordSeparators);
		consoleObservableLogger.debug(`>>> Entering constructor(model=${model},selection=${selection},wordSeparators=${wordSeparators},providers=${providers},otherModels=${otherModels})`);
		this._providers = providers;
		this._otherModels = otherModels;
		consoleObservableLogger.debug(`constructor(model=${model},selection=${selection},wordSeparators=${wordSeparators},providers=${providers},otherModels=${otherModels}): this._otherModels → ${this._otherModels}`);
	}

	protected override _compute(model: ITextModel, selection: Selection, wordSeparators: string, token: CancellationToken): Promise<ResourceMap<DocumentHighlight[]>> {
		return getOccurrencesAcrossMultipleModels(this._providers, model, selection.getPosition(), token, this._otherModels).then(value => {
			if (!value) {
				return new ResourceMap<DocumentHighlight[]>();
			}
			return value;
		});
	}
}


function computeOccurencesAtPosition(registry: LanguageFeatureRegistry<DocumentHighlightProvider>, model: ITextModel, selection: Selection, wordSeparators: string): IOccurenceAtPositionRequest {
	consoleObservableLogger.debug(`>>> Entering computeOccurencesAtPosition(registry=${registry},model=${model},selection=${selection},wordSeparators=${wordSeparators})`);
	consoleObservableLogger.debug(`<<< Exiting computeOccurencesAtPosition(registry=${registry},model=${model},selection=${selection},wordSeparators=${wordSeparators})`);
	return new SemanticOccurenceAtPositionRequest(model, selection, wordSeparators, registry);
}

function computeOccurencesMultiModel(registry: LanguageFeatureRegistry<MultiDocumentHighlightProvider>, model: ITextModel, selection: Selection, wordSeparators: string, otherModels: ITextModel[]): IOccurenceAtPositionRequest {
	consoleObservableLogger.debug(`>>> Entering computeOccurencesMultiModel(registry=${registry},model=${model},selection=${selection},wordSeparators=${wordSeparators},otherModels=${otherModels})`);
	consoleObservableLogger.debug(`<<< Exiting computeOccurencesMultiModel(registry=${registry},model=${model},selection=${selection},wordSeparators=${wordSeparators},otherModels=${otherModels})`);
	return new MultiModelOccurenceRequest(model, selection, wordSeparators, registry, otherModels);
}

registerModelAndPositionCommand('_executeDocumentHighlights', async (accessor, model, position) => {
	const languageFeaturesService = accessor.get(ILanguageFeaturesService);
	const map = await getOccurrencesAtPosition(languageFeaturesService.documentHighlightProvider, model, position, CancellationToken.None);
	return map?.get(model.uri);
});

class WordHighlighter {

	private readonly editor: IActiveCodeEditor;
	private readonly providers: LanguageFeatureRegistry<DocumentHighlightProvider>;
	private readonly multiDocumentProviders: LanguageFeatureRegistry<MultiDocumentHighlightProvider>;
	private readonly model: ITextModel;
	private readonly decorations: IEditorDecorationsCollection;
	private readonly toUnhook = new DisposableStore();

	private readonly textModelService: ITextModelService;
	private readonly codeEditorService: ICodeEditorService;
	private readonly configurationService: IConfigurationService;
	private readonly logService: ILogService;

	private occurrencesHighlightEnablement: string;
	private occurrencesHighlightDelay: number;

	private workerRequestTokenId: number = 0;
	private workerRequest: IOccurenceAtPositionRequest | null;
	private workerRequestCompleted: boolean = false;
	private workerRequestValue: ResourceMap<DocumentHighlight[]> = new ResourceMap();

	private lastCursorPositionChangeTime: number = 0;
	private renderDecorationsTimer: Timeout | undefined = undefined;

	private readonly _hasWordHighlights: IContextKey<boolean>;
	private _ignorePositionChangeEvent: boolean;

	private readonly runDelayer: Delayer<void> = this.toUnhook.add(new Delayer<void>(50));

	private static storedDecorationIDs: ResourceMap<string[]> = new ResourceMap();
	private static query: IWordHighlighterQuery | null = null;

	constructor(
		editor: IActiveCodeEditor,
		providers: LanguageFeatureRegistry<DocumentHighlightProvider>,
		multiProviders: LanguageFeatureRegistry<MultiDocumentHighlightProvider>,
		contextKeyService: IContextKeyService,
		@ITextModelService textModelService: ITextModelService,
		@ICodeEditorService codeEditorService: ICodeEditorService,
		@IConfigurationService configurationService: IConfigurationService,
		@ILogService logService: ILogService,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService})`);
		this.editor = editor;
		this.providers = providers;
		this.multiDocumentProviders = multiProviders;
		consoleObservableLogger.debug(`constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService}): this.editor → ${this.editor}`);

		this.codeEditorService = codeEditorService;
		consoleObservableLogger.debug(`constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService}): this.providers → ${this.providers}`);
		this.textModelService = textModelService;
		this.configurationService = configurationService;
		consoleObservableLogger.debug(`constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService}): this.multiDocumentProviders → ${this.multiDocumentProviders}`);
		this.logService = logService;

		consoleObservableLogger.debug(`constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService}): this.codeEditorService → ${this.codeEditorService}`);
		this._hasWordHighlights = ctxHasWordHighlights.bindTo(contextKeyService);
		this._ignorePositionChangeEvent = false;
		this.occurrencesHighlightEnablement = this.editor.getOption(EditorOption.occurrencesHighlight);
		consoleObservableLogger.debug(`constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService}): this.textModelService → ${this.textModelService}`);
		this.occurrencesHighlightDelay = this.configurationService.getValue<number>('editor.occurrencesHighlightDelay');
		this.model = this.editor.getModel();
		consoleObservableLogger.debug(`constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService}): this.configurationService → ${this.configurationService}`);

		this.toUnhook.add(editor.onDidChangeCursorPosition((e: ICursorPositionChangedEvent) => {
			if (this._ignorePositionChangeEvent) {
				consoleObservableLogger.debug(`constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService}): this.logService → ${this.logService}`);
				// We are changing the position => ignore this event
			consoleObservableLogger.debug(`constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService}): this._ignorePositionChangeEvent → ${this._ignorePositionChangeEvent}`);
				return;
			}

			if (this.occurrencesHighlightEnablement === 'off') {
				// Early exit if nothing needs to be done!
				// Leave some form of early exit check here if you wish to continue being a cursor position change listener ;)
				return;
			}

			this.runDelayer.trigger(() => { this._onPositionChanged(e); }).catch(onUnexpectedError);
			consoleObservableLogger.error(`Exception in constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService}): ${(onUnexpectedError as Error).message}`, onUnexpectedError);
		}));
		this.toUnhook.add(editor.onDidFocusEditorText((e) => {
			if (this.occurrencesHighlightEnablement === 'off') {
				// Early exit if nothing needs to be done
				return;
			}

			if (!this.workerRequest) {
				this.runDelayer.trigger(() => { this._run(); }).catch(onUnexpectedError);
			}
		}));
		this.toUnhook.add(editor.onDidChangeModelContent((e) => {
			if (!matchesScheme(this.model.uri, 'output')) {
				this._stopAll();
			}
		}));
		this.toUnhook.add(editor.onDidChangeModel((e) => {
			if (!e.newModelUrl && e.oldModelUrl) {
				this._stopSingular();
			} else if (WordHighlighter.query) {
				this._run();
			}
		}));
		this.toUnhook.add(editor.onDidChangeConfiguration((e) => {
			const newEnablement = this.editor.getOption(EditorOption.occurrencesHighlight);
			consoleObservableLogger.debug(`constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService}): newEnablement → ${newEnablement}`);
			if (this.occurrencesHighlightEnablement !== newEnablement) {
				this.occurrencesHighlightEnablement = newEnablement;
				switch (newEnablement) {
					case 'off':
						this._stopAll();
						consoleObservableLogger.debug(`constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService}): this.occurrencesHighlightEnablement → ${this.occurrencesHighlightEnablement}`);
						break;
					case 'singleFile':
						this._stopAll(WordHighlighter.query?.modelInfo?.modelURI);
						break;
					case 'multiFile':
						if (WordHighlighter.query) {
							this._run(true);
						}
						break;
					default:
						console.warn('Unknown occurrencesHighlight setting value:', newEnablement);
						break;
				}
			}
		}));
		this.toUnhook.add(this.configurationService.onDidChangeConfiguration((e) => {
			if (e.affectsConfiguration('editor.occurrencesHighlightDelay')) {
				const newDelay = configurationService.getValue<number>('editor.occurrencesHighlightDelay');
				consoleObservableLogger.debug(`constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService}): newDelay → ${newDelay}`);
				if (this.occurrencesHighlightDelay !== newDelay) {
					this.occurrencesHighlightDelay = newDelay;
				}
			}
		}));
		this.toUnhook.add(editor.onDidBlurEditorWidget(() => {
			consoleObservableLogger.debug(`constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService}): this.occurrencesHighlightDelay → ${this.occurrencesHighlightDelay}`);
			// logic is as follows
			// - didBlur => active null => stopall
			// - didBlur => active nb   => if this.editor is notebook, do nothing (new cell, so we don't want to stopAll)
			//              active nb   => if this.editor is NOT nb,   stopAll

			const activeEditor = this.codeEditorService.getFocusedCodeEditor();
			consoleObservableLogger.debug(`constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService}): activeEditor → ${activeEditor}`);
			if (!activeEditor) { // clicked into nb cell list, outline, terminal, etc
				this._stopAll();
			} else if (activeEditor.getModel()?.uri.scheme === Schemas.vscodeNotebookCell && this.editor.getModel()?.uri.scheme !== Schemas.vscodeNotebookCell) { // switched tabs from non-nb to nb
				this._stopAll();
			}
		}));

		this.decorations = this.editor.createDecorationsCollection();
		this.workerRequestTokenId = 0;
		this.workerRequest = null;
		this.workerRequestCompleted = false;
		consoleObservableLogger.debug(`constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService}): this.workerRequestTokenId → ${this.workerRequestTokenId}`);

		this.lastCursorPositionChangeTime = 0;
		consoleObservableLogger.debug(`constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService}): this.workerRequest → ${this.workerRequest}`);
		this.renderDecorationsTimer = undefined;

		consoleObservableLogger.debug(`constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService}): this.workerRequestCompleted → ${this.workerRequestCompleted}`);
		// if there is a query already, highlight off that query
		if (WordHighlighter.query) {
			consoleObservableLogger.debug(`constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService}): this.lastCursorPositionChangeTime → ${this.lastCursorPositionChangeTime}`);
			this._run();
			consoleObservableLogger.debug(`<<< Exiting constructor(editor=${editor},providers=${providers},multiProviders=${multiProviders},contextKeyService=${contextKeyService},textModelService=${textModelService},codeEditorService=${codeEditorService},configurationService=${configurationService},logService=${logService})`);
		}
	}

	public hasDecorations(): boolean {
		consoleObservableLogger.debug('>>> Entering hasDecorations()');
		consoleObservableLogger.debug('<<< Exiting hasDecorations()');
		return (this.decorations.length > 0);
	}

	public restore(delay: number): void {
		if (this.occurrencesHighlightEnablement === 'off') {
			consoleObservableLogger.debug(`>>> Entering restore(delay=${delay})`);
			consoleObservableLogger.error(`Exception in restore(delay=${delay}): ${(onUnexpectedError as Error).message}`, onUnexpectedError);
			return;
		}

		this.runDelayer.cancel();
		this.runDelayer.trigger(() => { this._run(false, delay); }).catch(onUnexpectedError);
	}

	public trigger() {
		consoleObservableLogger.debug('>>> Entering trigger()');
		this.runDelayer.cancel();
		this._run(false, 0); // immediate rendering (delay = 0)
		consoleObservableLogger.debug('<<< Exiting trigger()');
	}

	public stop(): void {
		if (this.occurrencesHighlightEnablement === 'off') {
			consoleObservableLogger.debug('>>> Entering stop()');
			consoleObservableLogger.debug('<<< Exiting stop()');
			return;
		}

		this._stopAll();
	}

	private _getSortedHighlights(): Range[] {
		consoleObservableLogger.debug('>>> Entering _getSortedHighlights()');
		consoleObservableLogger.debug('<<< Exiting _getSortedHighlights()');
		return (
			this.decorations.getRanges()
				.sort(Range.compareRangesUsingStarts)
		);
	}

	public moveNext() {
		consoleObservableLogger.debug('>>> Entering moveNext()');
		const highlights = this._getSortedHighlights();
		const index = highlights.findIndex((range) => range.containsPosition(this.editor.getPosition()));
		consoleObservableLogger.debug(`moveNext(): highlights → ${highlights}`);
		const newIndex = ((index + 1) % highlights.length);
		consoleObservableLogger.debug(`moveNext(): newIndex → ${newIndex}`);
		const dest = highlights[newIndex];
		try {
			this._ignorePositionChangeEvent = true;
			this.editor.setPosition(dest.getStartPosition());
			consoleObservableLogger.debug(`moveNext(): this._ignorePositionChangeEvent → ${this._ignorePositionChangeEvent}`);
			this.editor.revealRangeInCenterIfOutsideViewport(dest);
			const word = this._getWord();
			consoleObservableLogger.debug(`moveNext(): word → ${word}`);
			if (word) {
				const lineContent = this.editor.getModel().getLineContent(dest.startLineNumber);
				consoleObservableLogger.debug(`moveNext(): lineContent → ${lineContent}`);
				alert(`${lineContent}, ${newIndex + 1} of ${highlights.length} for '${word.word}'`);
			}
		} finally {
			this._ignorePositionChangeEvent = false;
			consoleObservableLogger.debug('<<< Exiting moveNext()');
		}
	}

	public moveBack() {
		consoleObservableLogger.debug('>>> Entering moveBack()');
		const highlights = this._getSortedHighlights();
		const index = highlights.findIndex((range) => range.containsPosition(this.editor.getPosition()));
		consoleObservableLogger.debug(`moveBack(): highlights → ${highlights}`);
		const newIndex = ((index - 1 + highlights.length) % highlights.length);
		consoleObservableLogger.debug(`moveBack(): newIndex → ${newIndex}`);
		const dest = highlights[newIndex];
		try {
			this._ignorePositionChangeEvent = true;
			this.editor.setPosition(dest.getStartPosition());
			consoleObservableLogger.debug(`moveBack(): this._ignorePositionChangeEvent → ${this._ignorePositionChangeEvent}`);
			this.editor.revealRangeInCenterIfOutsideViewport(dest);
			const word = this._getWord();
			consoleObservableLogger.debug(`moveBack(): word → ${word}`);
			if (word) {
				const lineContent = this.editor.getModel().getLineContent(dest.startLineNumber);
				consoleObservableLogger.debug(`moveBack(): lineContent → ${lineContent}`);
				alert(`${lineContent}, ${newIndex + 1} of ${highlights.length} for '${word.word}'`);
			}
		} finally {
			this._ignorePositionChangeEvent = false;
			consoleObservableLogger.debug('<<< Exiting moveBack()');
		}
	}

	private _removeSingleDecorations(): void {
		// return if no model
		if (!this.editor.hasModel()) {
			consoleObservableLogger.debug('>>> Entering _removeSingleDecorations()');
			consoleObservableLogger.debug('<<< Exiting _removeSingleDecorations()');
			return;
		}

		const currentDecorationIDs = WordHighlighter.storedDecorationIDs.get(this.editor.getModel().uri);
		consoleObservableLogger.debug(`_removeSingleDecorations(): currentDecorationIDs → ${currentDecorationIDs}`);
		if (!currentDecorationIDs) {
			return;
		}

		this.editor.removeDecorations(currentDecorationIDs);
		WordHighlighter.storedDecorationIDs.delete(this.editor.getModel().uri);

		if (this.decorations.length > 0) {
			this.decorations.clear();
			this._hasWordHighlights.set(false);
		}
	}

	private _removeAllDecorations(preservedModel?: URI): void {
		const currentEditors = this.codeEditorService.listCodeEditors();
		consoleObservableLogger.debug(`_removeAllDecorations(preservedModel=${preservedModel}): currentEditors → ${currentEditors}`);
		const deleteURI = [];
		// iterate over editors and store models in currentModels
		for (const editor of currentEditors) {
			consoleObservableLogger.debug(`>>> Entering _removeAllDecorations(preservedModel=${preservedModel})`);
			if (!editor.hasModel() || isEqual(editor.getModel().uri, preservedModel)) {
				continue;
			}

			const currentDecorationIDs = WordHighlighter.storedDecorationIDs.get(editor.getModel().uri);
			consoleObservableLogger.debug(`_removeAllDecorations(preservedModel=${preservedModel}): currentDecorationIDs → ${currentDecorationIDs}`);
			if (!currentDecorationIDs) {
				continue;
			}

			editor.removeDecorations(currentDecorationIDs);
			deleteURI.push(editor.getModel().uri);

			const editorHighlighterContrib = WordHighlighterContribution.get(editor);
			consoleObservableLogger.debug(`_removeAllDecorations(preservedModel=${preservedModel}): editorHighlighterContrib → ${editorHighlighterContrib}`);
			if (!editorHighlighterContrib?.wordHighlighter) {
				continue;
			}

			if (editorHighlighterContrib.wordHighlighter.decorations.length > 0) {
				editorHighlighterContrib.wordHighlighter.decorations.clear();
				editorHighlighterContrib.wordHighlighter.workerRequest = null;
				editorHighlighterContrib.wordHighlighter._hasWordHighlights.set(false);
			consoleObservableLogger.debug(`<<< Exiting _removeAllDecorations(preservedModel=${preservedModel})`);
			}
		}

		for (const uri of deleteURI) {
			WordHighlighter.storedDecorationIDs.delete(uri);
		}
	}

	private _stopSingular(): void {
		// Remove any existing decorations + a possible query, and re - run to update decorations
		this._removeSingleDecorations();

		if (this.editor.hasTextFocus()) {
			consoleObservableLogger.debug('>>> Entering _stopSingular()');
			if (this.editor.getModel()?.uri.scheme !== Schemas.vscodeNotebookCell && WordHighlighter.query?.modelInfo?.modelURI.scheme !== Schemas.vscodeNotebookCell) { // clear query if focused non-nb editor
				WordHighlighter.query = null;
				consoleObservableLogger.debug(`_stopSingular(): WordHighlighter.query → ${WordHighlighter.query}`);
				this._run(); // TODO: @Yoyokrazy -- investigate why we need a full rerun here. likely addressed a case/patch in the first iteration of this feature
			} else { // remove modelInfo to account for nb cell being disposed
				if (WordHighlighter.query?.modelInfo) {
					WordHighlighter.query.modelInfo = null;
				}
			}
		}

		// Cancel any renderDecorationsTimer
		if (this.renderDecorationsTimer !== undefined) {
			clearTimeout(this.renderDecorationsTimer);
			this.renderDecorationsTimer = undefined;
		}

		consoleObservableLogger.debug(`_stopSingular(): this.renderDecorationsTimer → ${this.renderDecorationsTimer}`);
		// Cancel any worker request
		if (this.workerRequest !== null) {
			this.workerRequest.cancel();
			this.workerRequest = null;
		}

		consoleObservableLogger.debug(`_stopSingular(): this.workerRequest → ${this.workerRequest}`);
		// Invalidate any worker request callback
		if (!this.workerRequestCompleted) {
			this.workerRequestTokenId++;
			this.workerRequestCompleted = true;
			consoleObservableLogger.debug(`_stopSingular(): this.workerRequestCompleted → ${this.workerRequestCompleted}`);
		}
	}

	private _stopAll(preservedModel?: URI): void {
		// Remove any existing decorations
		// TODO: @Yoyokrazy -- this triggers as notebooks scroll, causing highlights to disappear momentarily.
		// maybe a nb type check?
		this._removeAllDecorations(preservedModel);

		// Cancel any renderDecorationsTimer
		if (this.renderDecorationsTimer !== undefined) {
			consoleObservableLogger.debug(`>>> Entering _stopAll(preservedModel=${preservedModel})`);
			clearTimeout(this.renderDecorationsTimer);
			this.renderDecorationsTimer = undefined;
		}

		consoleObservableLogger.debug(`_stopAll(preservedModel=${preservedModel}): this.renderDecorationsTimer → ${this.renderDecorationsTimer}`);
		// Cancel any worker request
		if (this.workerRequest !== null) {
			this.workerRequest.cancel();
			this.workerRequest = null;
		}

		consoleObservableLogger.debug(`_stopAll(preservedModel=${preservedModel}): this.workerRequest → ${this.workerRequest}`);
		// Invalidate any worker request callback
		if (!this.workerRequestCompleted) {
			this.workerRequestTokenId++;
			this.workerRequestCompleted = true;
			consoleObservableLogger.debug(`_stopAll(preservedModel=${preservedModel}): this.workerRequestCompleted → ${this.workerRequestCompleted}`);
		}
	}

	private _onPositionChanged(e: ICursorPositionChangedEvent): void {

		// disabled
		if (this.occurrencesHighlightEnablement === 'off') {
			consoleObservableLogger.debug(`>>> Entering _onPositionChanged(e=${e})`);
			this._stopAll();
			consoleObservableLogger.debug(`<<< Exiting _onPositionChanged(e=${e})`);
			return;
		}

		// ignore typing & other
		// need to check if the model is a notebook cell, should not stop if nb
		if (e.source !== 'api' && e.reason !== CursorChangeReason.Explicit) {
			this._stopAll();
			return;
		}

		this._run();
	}

	private _getWord(): IWordAtPosition | null {
		const editorSelection = this.editor.getSelection();
		consoleObservableLogger.debug(`_getWord(): editorSelection → ${editorSelection}`);
		const lineNumber = editorSelection.startLineNumber;
		const startColumn = editorSelection.startColumn;

		if (this.model.isDisposed()) {
			consoleObservableLogger.debug('>>> Entering _getWord()');
		consoleObservableLogger.debug('<<< Exiting _getWord()');
			return null;
		}

		return this.model.getWordAtPosition({
			lineNumber: lineNumber,
			column: startColumn
		});
	}

	private getOtherModelsToHighlight(model: ITextModel): ITextModel[] {
		if (!model) {
			consoleObservableLogger.debug(`>>> Entering getOtherModelsToHighlight(model=${model})`);
			consoleObservableLogger.debug(`<<< Exiting getOtherModelsToHighlight(model=${model})`);
			return [];
		}

		// notebook case
		const isNotebookEditor = model.uri.scheme === Schemas.vscodeNotebookCell;
		if (isNotebookEditor) {
			const currentModels: ITextModel[] = [];
			const currentEditors = this.codeEditorService.listCodeEditors();
			for (const editor of currentEditors) {
				const tempModel = editor.getModel();
				if (tempModel && tempModel !== model && tempModel.uri.scheme === Schemas.vscodeNotebookCell) {
					currentModels.push(tempModel);
				}
			}
			return currentModels;
		}

		// inline case
		// ? current works when highlighting outside of an inline diff, highlighting in.
		// ? broken when highlighting within a diff editor. highlighting the main editor does not work
		// ? editor group service could be useful here
		const currentModels: ITextModel[] = [];
		const currentEditors = this.codeEditorService.listCodeEditors();
		consoleObservableLogger.debug(`getOtherModelsToHighlight(model=${model}): currentEditors → ${currentEditors}`);
		for (const editor of currentEditors) {
			if (!isDiffEditor(editor)) {
				continue;
			}
			const diffModel = (editor as IDiffEditor).getModel();
			consoleObservableLogger.debug(`getOtherModelsToHighlight(model=${model}): diffModel → ${diffModel}`);
			if (!diffModel) {
				continue;
			}
			if (model === diffModel.modified) { // embedded inline chat diff would pass this, allowing highlights
				//? currentModels.push(diffModel.original);
				currentModels.push(diffModel.modified);
			}
		}
		if (currentModels.length) { // no matching editors have been found
			return currentModels;
		}

		// multi-doc OFF
		if (this.occurrencesHighlightEnablement === 'singleFile') {
			return [];
		}

		// multi-doc ON
		for (const editor of currentEditors) {
			const tempModel = editor.getModel();
			consoleObservableLogger.debug(`getOtherModelsToHighlight(model=${model}): tempModel → ${tempModel}`);

			const isValidModel = tempModel && tempModel !== model;

			if (isValidModel) {
				currentModels.push(tempModel);
			}
		}
		return currentModels;
	}

	private async _run(multiFileConfigChange?: boolean, delay?: number): Promise<void> {

		const hasTextFocus = this.editor.hasTextFocus();
		consoleObservableLogger.debug(`_run(multiFileConfigChange=${multiFileConfigChange},delay=${delay}): hasTextFocus → ${hasTextFocus}`);
		if (!hasTextFocus) { // new nb cell scrolled in, didChangeModel fires
			if (!WordHighlighter.query) { // no previous query, nothing to highlight off of
				this._stopAll();
				return;
			}
		} else { // has text focus
			const editorSelection = this.editor.getSelection();
			consoleObservableLogger.debug(`_run(multiFileConfigChange=${multiFileConfigChange},delay=${delay}): editorSelection → ${editorSelection}`);

			// ignore multiline selection
			if (!editorSelection || editorSelection.startLineNumber !== editorSelection.endLineNumber) {
				consoleObservableLogger.debug(`>>> Entering _run(multiFileConfigChange=${multiFileConfigChange},delay=${delay})`);
				WordHighlighter.query = null;
				this._stopAll();
				consoleObservableLogger.debug(`_run(multiFileConfigChange=${multiFileConfigChange},delay=${delay}): WordHighlighter.query → ${WordHighlighter.query}`);
				consoleObservableLogger.error(`Exception in _run(multiFileConfigChange=${multiFileConfigChange},delay=${delay}): ${(e as Error).message}`, e);
				consoleObservableLogger.debug(`<<< Exiting _run(multiFileConfigChange=${multiFileConfigChange},delay=${delay})`);
				return;
			}

			const startColumn = editorSelection.startColumn;
			const endColumn = editorSelection.endColumn;

			const word = this._getWord();
			consoleObservableLogger.debug(`_run(multiFileConfigChange=${multiFileConfigChange},delay=${delay}): word → ${word}`);

			// The selection must be inside a word or surround one word at most
			if (!word || word.startColumn > startColumn || word.endColumn < endColumn) {
				// no previous query, nothing to highlight
				WordHighlighter.query = null;
				this._stopAll();
				return;
			}

			WordHighlighter.query = {
				modelInfo: {
					modelURI: this.model.uri,
					selection: editorSelection,
				}
			};
		}


		this.lastCursorPositionChangeTime = (new Date()).getTime();

		if (isEqual(this.editor.getModel().uri, WordHighlighter.query.modelInfo?.modelURI)) { // only trigger new worker requests from the primary model that initiated the query
			// case d)

			// check if the new queried word is contained in the range of a stored decoration for this model
			if (!multiFileConfigChange) {
				const currentModelDecorationRanges = this.decorations.getRanges();
				consoleObservableLogger.debug(`_run(multiFileConfigChange=${multiFileConfigChange},delay=${delay}): currentModelDecorationRanges → ${currentModelDecorationRanges}`);
				for (const storedRange of currentModelDecorationRanges) {
					if (storedRange.containsPosition(this.editor.getPosition())) {
						return;
					}
				}
			}

			// stop all previous actions if new word is highlighted
			// if we trigger the run off a setting change -> multifile highlighting, we do not want to remove decorations from this model
			this._stopAll(multiFileConfigChange ? this.model.uri : undefined);

			const myRequestId = ++this.workerRequestTokenId;
			this.workerRequestCompleted = false;

			consoleObservableLogger.debug(`_run(multiFileConfigChange=${multiFileConfigChange},delay=${delay}): this.workerRequestCompleted → ${this.workerRequestCompleted}`);
			const otherModelsToHighlight = this.getOtherModelsToHighlight(this.editor.getModel());
			consoleObservableLogger.debug(`_run(multiFileConfigChange=${multiFileConfigChange},delay=${delay}): otherModelsToHighlight → ${otherModelsToHighlight}`);

			// when reaching here, there are two possible states.
			// 		1) we have text focus, and a valid query was updated.
			// 		2) we do not have text focus, and a valid query is cached.
			// the query will ALWAYS have the correct data for the current highlight request, so it can always be passed to the workerRequest safely
			if (!WordHighlighter.query || !WordHighlighter.query.modelInfo) {
				return;
			}

			const queryModelRef = await this.textModelService.createModelReference(WordHighlighter.query.modelInfo.modelURI);
			try {
				this.workerRequest = this.computeWithModel(queryModelRef.object.textEditorModel, WordHighlighter.query.modelInfo.selection, otherModelsToHighlight);
				this.workerRequest?.result.then(data => {
					if (myRequestId === this.workerRequestTokenId) {
						this.workerRequestCompleted = true;
						this.workerRequestValue = data || [];
						this._beginRenderDecorations(delay ?? this.occurrencesHighlightDelay);
					}
				}, onUnexpectedError);
				consoleObservableLogger.debug(`_run(multiFileConfigChange=${multiFileConfigChange},delay=${delay}): this.workerRequestValue → ${this.workerRequestValue}`);
			} catch (e) {
				this.logService.error('Unexpected error during occurrence request. Log: ', e);
			} finally {
				queryModelRef.dispose();
			}

		} else if (this.model.uri.scheme === Schemas.vscodeNotebookCell) {
			// new wordHighlighter coming from a different model, NOT the query model, need to create a textModel ref

			const myRequestId = ++this.workerRequestTokenId;
			this.workerRequestCompleted = false;

			if (!WordHighlighter.query || !WordHighlighter.query.modelInfo) {
				return;
			}

			const queryModelRef = await this.textModelService.createModelReference(WordHighlighter.query.modelInfo.modelURI);
			consoleObservableLogger.debug(`_run(multiFileConfigChange=${multiFileConfigChange},delay=${delay}): queryModelRef → ${queryModelRef}`);
			try {
				this.workerRequest = this.computeWithModel(queryModelRef.object.textEditorModel, WordHighlighter.query.modelInfo.selection, [this.model]);
				this.workerRequest?.result.then(data => {
					if (myRequestId === this.workerRequestTokenId) {
						this.workerRequestCompleted = true;
						this.workerRequestValue = data || [];
						this._beginRenderDecorations(delay ?? this.occurrencesHighlightDelay);
					}
				}, onUnexpectedError);
			} catch (e) {
				this.logService.error('Unexpected error during occurrence request. Log: ', e);
			} finally {
				queryModelRef.dispose();
			}
		}
	}

	private computeWithModel(model: ITextModel, selection: Selection, otherModels: ITextModel[]): IOccurenceAtPositionRequest | null {
		if (!otherModels.length) {
			consoleObservableLogger.debug(`>>> Entering computeWithModel(model=${model},selection=${selection},otherModels=${otherModels})`);
			consoleObservableLogger.debug(`<<< Exiting computeWithModel(model=${model},selection=${selection},otherModels=${otherModels})`);
			return computeOccurencesAtPosition(this.providers, model, selection, this.editor.getOption(EditorOption.wordSeparators));
		} else {
			return computeOccurencesMultiModel(this.multiDocumentProviders, model, selection, this.editor.getOption(EditorOption.wordSeparators), otherModels);
		}
	}

	private _beginRenderDecorations(delay: number): void {
		const currentTime = (new Date()).getTime();
		consoleObservableLogger.debug(`_beginRenderDecorations(delay=${delay}): currentTime → ${currentTime}`);
		const minimumRenderTime = this.lastCursorPositionChangeTime + delay;

		if (currentTime >= minimumRenderTime) {
			consoleObservableLogger.debug(`>>> Entering _beginRenderDecorations(delay=${delay})`);
			// Synchronous
			this.renderDecorationsTimer = undefined;
			consoleObservableLogger.debug(`<<< Exiting _beginRenderDecorations(delay=${delay})`);
			this.renderDecorations();
		} else {
			consoleObservableLogger.debug(`_beginRenderDecorations(delay=${delay}): this.renderDecorationsTimer → ${this.renderDecorationsTimer}`);
			// Asynchronous
			this.renderDecorationsTimer = setTimeout(() => {
				this.renderDecorations();
			}, (minimumRenderTime - currentTime));
		}
	}

	private renderDecorations(): void {
		this.renderDecorationsTimer = undefined;
		// create new loop, iterate over current editors using this.codeEditorService.listCodeEditors(),
		// if the URI of that codeEditor is in the map, then add the decorations to the decorations array
		// then set the decorations for the editor
		const currentEditors = this.codeEditorService.listCodeEditors();
		consoleObservableLogger.debug(`renderDecorations(): this.renderDecorationsTimer → ${this.renderDecorationsTimer}`);
		consoleObservableLogger.debug('>>> Entering renderDecorations()');
		for (const editor of currentEditors) {
			const editorHighlighterContrib = WordHighlighterContribution.get(editor);
			consoleObservableLogger.debug(`renderDecorations(): editorHighlighterContrib → ${editorHighlighterContrib}`);
			if (!editorHighlighterContrib) {
				continue;
			}

			const newDecorations: IModelDeltaDecoration[] = [];
			const uri = editor.getModel()?.uri;
			consoleObservableLogger.debug(`renderDecorations(): uri → ${uri}`);
			if (uri && this.workerRequestValue.has(uri)) {
				const oldDecorationIDs: string[] | undefined = WordHighlighter.storedDecorationIDs.get(uri);
				const newDocumentHighlights = this.workerRequestValue.get(uri);
				consoleObservableLogger.debug(`renderDecorations(): newDocumentHighlights → ${newDocumentHighlights}`);
				if (newDocumentHighlights) {
					for (const highlight of newDocumentHighlights) {
						if (!highlight.range) {
							continue;
						}
						newDecorations.push({
							range: highlight.range,
							options: getHighlightDecorationOptions(highlight.kind)
						});
					}
				}

				let newDecorationIDs: string[] = [];
				editor.changeDecorations((changeAccessor) => {
					newDecorationIDs = changeAccessor.deltaDecorations(oldDecorationIDs ?? [], newDecorations);
				});
				WordHighlighter.storedDecorationIDs = WordHighlighter.storedDecorationIDs.set(uri, newDecorationIDs);

				if (newDecorations.length > 0) {
					editorHighlighterContrib.wordHighlighter?.decorations.set(newDecorations);
					editorHighlighterContrib.wordHighlighter?._hasWordHighlights.set(true);
				}
			}
		}

		// clear the worker request when decorations are completed
		this.workerRequest = null;
		consoleObservableLogger.debug(`renderDecorations(): this.workerRequest → ${this.workerRequest}`);
	}

	public dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._stopSingular();
		this.toUnhook.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

export class WordHighlighterContribution extends Disposable implements IEditorContribution {

	public static readonly ID = 'editor.contrib.wordHighlighter';

	public static get(editor: ICodeEditor): WordHighlighterContribution | null {
		consoleObservableLogger.debug(`>>> Entering get(editor=${editor})`);
		consoleObservableLogger.debug(`<<< Exiting get(editor=${editor})`);
		return editor.getContribution<WordHighlighterContribution>(WordHighlighterContribution.ID);
	}

	private _wordHighlighter: WordHighlighter | null;

	constructor(
		editor: ICodeEditor,
		@IContextKeyService contextKeyService: IContextKeyService,
		@ILanguageFeaturesService languageFeaturesService: ILanguageFeaturesService,
		@ICodeEditorService codeEditorService: ICodeEditorService,
		@ITextModelService textModelService: ITextModelService,
		@IConfigurationService configurationService: IConfigurationService,
		@ILogService logService: ILogService,
	) {
		super();
		this._wordHighlighter = null;
		const createWordHighlighterIfPossible = () => {
			consoleObservableLogger.debug('>>> Entering createWordHighlighterIfPossible()');
			if (editor.hasModel() && !editor.getModel().isTooLargeForTokenization() && editor.getModel().uri.scheme !== Schemas.accessibleView) {
				this._wordHighlighter = new WordHighlighter(editor, languageFeaturesService.documentHighlightProvider, languageFeaturesService.multiDocumentHighlightProvider, contextKeyService, textModelService, codeEditorService, configurationService, logService);
				consoleObservableLogger.debug('<<< Exiting createWordHighlighterIfPossible()');
			}
		};
		this._register(editor.onDidChangeModel((e) => {
			if (this._wordHighlighter) {
				if (!e.newModelUrl && e.oldModelUrl?.scheme !== Schemas.vscodeNotebookCell) { // happens when switching tabs to a notebook that has focus in the cell list, no new model URI (this also doesn't make it to the wordHighlighter, bc no editor.hasModel)
					this.wordHighlighter?.stop();
				}

				this._wordHighlighter.dispose();
				this._wordHighlighter = null;
			}
			createWordHighlighterIfPossible();
		}));
		createWordHighlighterIfPossible();
	}

	public get wordHighlighter(): WordHighlighter | null {
		return this._wordHighlighter;
	}

	public saveViewState(): boolean {
		if (this._wordHighlighter && this._wordHighlighter.hasDecorations()) {
			consoleObservableLogger.debug('>>> Entering saveViewState()');
		consoleObservableLogger.debug('<<< Exiting saveViewState()');
			return true;
		}
		return false;
	}

	public moveNext() {
		this._wordHighlighter?.moveNext();
	}

	public moveBack() {
		this._wordHighlighter?.moveBack();
	}

	public restoreViewState(state: boolean | undefined): void {
		if (this._wordHighlighter && state) {
			consoleObservableLogger.debug(`>>> Entering restoreViewState(state=${state})`);
			this._wordHighlighter.restore(250); // 250 ms delay to restoring view state, since only exts call this
			consoleObservableLogger.debug(`<<< Exiting restoreViewState(state=${state})`);
		}
	}

	public stopHighlighting() {
		consoleObservableLogger.debug('>>> Entering stopHighlighting()');
		this._wordHighlighter?.stop();
		consoleObservableLogger.debug('<<< Exiting stopHighlighting()');
	}

	public override dispose(): void {
		if (this._wordHighlighter) {
			this._wordHighlighter.dispose();
			this._wordHighlighter = null;
		}
		super.dispose();
	}
}


class WordHighlightNavigationAction extends EditorAction {

	private readonly _isNext: boolean;

	constructor(next: boolean, opts: IActionOptions) {
		super(opts);
		consoleObservableLogger.debug(`>>> Entering constructor(next=${next},opts=${opts})`);
		this._isNext = next;
		consoleObservableLogger.debug(`constructor(next=${next},opts=${opts}): this._isNext → ${this._isNext}`);
		consoleObservableLogger.debug('>>> Entering constructor()');
	}

	public run(accessor: ServicesAccessor, editor: ICodeEditor): void {
		const controller = WordHighlighterContribution.get(editor);
		if (!controller) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},editor=${editor})`);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},editor=${editor})`);
			return;
		}

		if (this._isNext) {
			controller.moveNext();
		} else {
			controller.moveBack();
		}
	}
}

class NextWordHighlightAction extends WordHighlightNavigationAction {
	constructor() {
		super(true, {
			id: 'editor.action.wordHighlight.next',
			label: nls.localize2('wordHighlight.next.label', "Go to Next Symbol Highlight"),
			precondition: ctxHasWordHighlights,
			kbOpts: {
				kbExpr: EditorContextKeys.editorTextFocus,
				primary: KeyCode.F7,
				weight: KeybindingWeight.EditorContrib
			}
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}
}

class PrevWordHighlightAction extends WordHighlightNavigationAction {
	constructor() {
		super(false, {
			id: 'editor.action.wordHighlight.prev',
			label: nls.localize2('wordHighlight.previous.label', "Go to Previous Symbol Highlight"),
			precondition: ctxHasWordHighlights,
			kbOpts: {
				kbExpr: EditorContextKeys.editorTextFocus,
				primary: KeyMod.Shift | KeyCode.F7,
				weight: KeybindingWeight.EditorContrib
			}
		});
	}
}

class TriggerWordHighlightAction extends EditorAction {
	constructor() {
		super({
			id: 'editor.action.wordHighlight.trigger',
			label: nls.localize2('wordHighlight.trigger.label', "Trigger Symbol Highlight"),
			precondition: undefined,
			kbOpts: {
				kbExpr: EditorContextKeys.editorTextFocus,
				primary: 0,
				weight: KeybindingWeight.EditorContrib
			}
		});
	}

	public run(accessor: ServicesAccessor, editor: ICodeEditor): void {
		const controller = WordHighlighterContribution.get(editor);
		consoleObservableLogger.debug(`run(accessor=${accessor},editor=${editor}): controller → ${controller}`);
		if (!controller) {
			return;
		}

		controller.restoreViewState(true);
	}
}

registerEditorContribution(WordHighlighterContribution.ID, WordHighlighterContribution, EditorContributionInstantiation.Eager); // eager because it uses `saveViewState`/`restoreViewState`
registerEditorAction(NextWordHighlightAction);
registerEditorAction(PrevWordHighlightAction);
registerEditorAction(TriggerWordHighlightAction);
registerEditorFeature(TextualMultiDocumentHighlightFeature);
