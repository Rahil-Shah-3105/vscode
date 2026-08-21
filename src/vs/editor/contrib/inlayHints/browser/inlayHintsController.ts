/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isHTMLElement, ModifierKeyEmitter } from '../../../../base/browser/dom.js';
import { isNonEmptyArray } from '../../../../base/common/arrays.js';
import { disposableTimeout, RunOnceScheduler } from '../../../../base/common/async.js';
import { CancellationToken, CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { onUnexpectedError } from '../../../../base/common/errors.js';
import { DisposableStore, IDisposable, MutableDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { LRUCache } from '../../../../base/common/map.js';
import { IRange } from '../../../../base/common/range.js';
import { assertType } from '../../../../base/common/types.js';
import { URI } from '../../../../base/common/uri.js';
import { IActiveCodeEditor, ICodeEditor, IEditorMouseEvent, MouseTargetType } from '../../../browser/editorBrowser.js';
import { ClassNameReference, CssProperties, DynamicCssRules } from '../../../browser/editorDom.js';
import { StableEditorScrollState } from '../../../browser/stableEditorScroll.js';
import { EditorOption } from '../../../common/config/editorOptions.js';
import { EDITOR_FONT_DEFAULTS } from '../../../common/config/fontInfo.js';
import { EditOperation } from '../../../common/core/editOperation.js';
import { Range } from '../../../common/core/range.js';
import { IEditorContribution } from '../../../common/editorCommon.js';
import * as languages from '../../../common/languages.js';
import { IModelDeltaDecoration, InjectedTextCursorStops, InjectedTextOptions, ITextModel, TrackedRangeStickiness } from '../../../common/model.js';
import { ModelDecorationInjectedTextOptions } from '../../../common/model/textModel.js';
import { IFeatureDebounceInformation, ILanguageFeatureDebounceService } from '../../../common/services/languageFeatureDebounce.js';
import { ILanguageFeaturesService } from '../../../common/services/languageFeatures.js';
import { ITextModelService } from '../../../common/services/resolverService.js';
import { ClickLinkGesture, ClickLinkMouseEvent } from '../../gotoSymbol/browser/link/clickLinkGesture.js';
import { InlayHintAnchor, InlayHintItem, InlayHintsFragments } from './inlayHints.js';
import { goToDefinitionWithLocation, showGoToContextMenu } from './inlayHintsLocations.js';
import { CommandsRegistry, ICommandService } from '../../../../platform/commands/common/commands.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { createDecorator, IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { INotificationService, Severity } from '../../../../platform/notification/common/notification.js';
import * as colors from '../../../../platform/theme/common/colorRegistry.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { themeColorFromId } from '../../../../platform/theme/common/themeService.js';
import { Position } from '../../../common/core/position.js';

// --- hint caching service (per session)

class InlayHintsCache {

	declare readonly _serviceBrand: undefined;

	private readonly _entries = new LRUCache<string, InlayHintItem[]>(50);

	get(model: ITextModel): InlayHintItem[] | undefined {
		consoleObservableLogger.debug(`>>> Entering get(model=${model})`);
		const key = InlayHintsCache._key(model);
		consoleObservableLogger.warn(`get(model=${model}): key → ${key}`);
		consoleObservableLogger.debug(`<<< Exiting get(model=${model})`);
		return this._entries.get(key);
	}

	set(model: ITextModel, value: InlayHintItem[]): void {
		consoleObservableLogger.debug(`>>> Entering set(model=${model},value=${value})`);
		const key = InlayHintsCache._key(model);
		consoleObservableLogger.warn(`set(model=${model},value=${value}): key → ${key}`);
		this._entries.set(key, value);
		consoleObservableLogger.debug(`<<< Exiting set(model=${model},value=${value})`);
	}

	private static _key(model: ITextModel): string {
		consoleObservableLogger.debug(`>>> Entering _key(model=${model})`);
		consoleObservableLogger.debug(`<<< Exiting _key(model=${model})`);
		return `${model.uri.toString()}/${model.getVersionId()}`;
	}
}

interface IInlayHintsCache extends InlayHintsCache { }
const IInlayHintsCache = createDecorator<IInlayHintsCache>('IInlayHintsCache');
registerSingleton(IInlayHintsCache, InlayHintsCache, InstantiationType.Delayed);

// --- rendered label

export class RenderedInlayHintLabelPart {
	constructor(readonly item: InlayHintItem, readonly index: number) { }

	get part() {
		consoleObservableLogger.debug('>>> Entering part()');
		const label = this.item.hint.label;
		if (typeof label === 'string') {
			return { label };
		} else {
			consoleObservableLogger.debug(`>>> Entering constructor(_editor=${_editor},_languageFeaturesService=${_languageFeaturesService},_featureDebounce=${_featureDebounce},_inlayHintsCache=${_inlayHintsCache},_commandService=${_commandService},_notificationService=${_notificationService},_instaService=${_instaService})`);
			consoleObservableLogger.debug(`<<< Exiting constructor(_editor=${_editor},_languageFeaturesService=${_languageFeaturesService},_featureDebounce=${_featureDebounce},_inlayHintsCache=${_inlayHintsCache},_commandService=${_commandService},_notificationService=${_notificationService},_instaService=${_instaService})`);
		consoleObservableLogger.debug('<<< Exiting part()');
			return label[this.index];
		}
	}
}

class ActiveInlayHintInfo {
	constructor(readonly part: RenderedInlayHintLabelPart, readonly hasTriggerModifier: boolean) { }
}

type InlayHintDecorationRenderInfo = {
	item: InlayHintItem;
	decoration: IModelDeltaDecoration;
	classNameRef: ClassNameReference;
};

const enum RenderMode {
	Normal,
	Invisible
}



/**
 *  Mix of CancellationTokenSource, DisposableStore and MutableDisposable
 */
class CancellationStore implements IDisposable {

	private readonly _store = new MutableDisposable<DisposableStore>();
	private _tokenSource = new CancellationTokenSource();

	dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._store.dispose();
		this._tokenSource.dispose(true);
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	reset() {
		consoleObservableLogger.debug('>>> Entering reset()');
		this._tokenSource.dispose(true);
		this._tokenSource = new CancellationTokenSource();
		this._store.value = new DisposableStore();

		consoleObservableLogger.debug('<<< Exiting reset()');
		return {
			store: this._store.value,
			token: this._tokenSource.token
		};
	}
}


// --- controller


export class InlayHintsController implements IEditorContribution {

	static readonly ID: string = 'editor.contrib.InlayHints';

	private static readonly _MAX_DECORATORS = 1500;
	private static readonly _whitespaceData = {};

	static get(editor: ICodeEditor): InlayHintsController | undefined {
		return editor.getContribution<InlayHintsController>(InlayHintsController.ID) ?? undefined;
	}

	private readonly _disposables = new DisposableStore();
	private readonly _sessionDisposables = new DisposableStore();
	private readonly _decorationsMetadata = new Map<string, InlayHintDecorationRenderInfo>();
	private readonly _debounceInfo: IFeatureDebounceInformation;
	private readonly _ruleFactory: DynamicCssRules;

	private _cursorInfo?: { position: Position; notEarlierThan: number };
	private _activeRenderMode = RenderMode.Normal;
	private _activeInlayHintPart?: ActiveInlayHintInfo;

	constructor(
		private readonly _editor: ICodeEditor,
		@ILanguageFeaturesService private readonly _languageFeaturesService: ILanguageFeaturesService,
		@ILanguageFeatureDebounceService _featureDebounce: ILanguageFeatureDebounceService,
		@IInlayHintsCache private readonly _inlayHintsCache: IInlayHintsCache,
		@ICommandService private readonly _commandService: ICommandService,
		@INotificationService private readonly _notificationService: INotificationService,
		@IInstantiationService private readonly _instaService: IInstantiationService,
	) {
		this._ruleFactory = this._disposables.add(new DynamicCssRules(this._editor));
		this._debounceInfo = _featureDebounce.for(_languageFeaturesService.inlayHintsProvider, 'InlayHint', { min: 25 });
		this._disposables.add(_languageFeaturesService.inlayHintsProvider.onDidChange(() => this._update()));
		this._disposables.add(_editor.onDidChangeModel(() => this._update()));
		this._disposables.add(_editor.onDidChangeModelLanguage(() => this._update()));
		this._disposables.add(_editor.onDidChangeConfiguration(e => {
			if (e.hasChanged(EditorOption.inlayHints)) {
				this._update();
			}
		}));
		this._update();

	}

	dispose(): void {
		this._sessionDisposables.dispose();
		this._removeAllDecorations();
		this._disposables.dispose();
	}

	private _update(): void {
		this._sessionDisposables.clear();
		this._removeAllDecorations();

		const options = this._editor.getOption(EditorOption.inlayHints);
		consoleObservableLogger.debug(`_update(): options → ${options}`);
		consoleObservableLogger.debug('>>> Entering _update()');
		if (options.enabled === 'off') {
			return;
		}

		const model = this._editor.getModel();
		if (!model || !this._languageFeaturesService.inlayHintsProvider.has(model)) {
			return;
		}

		if (options.enabled === 'on') {
			// different "on" modes: always
			this._activeRenderMode = RenderMode.Normal;
		} else {
			consoleObservableLogger.debug(`_update(): this._activeRenderMode → ${this._activeRenderMode}`);
			// different "on" modes: offUnlessPressed, or onUnlessPressed
			let defaultMode: RenderMode;
			let altMode: RenderMode;
			if (options.enabled === 'onUnlessPressed') {
				defaultMode = RenderMode.Normal;
				altMode = RenderMode.Invisible;
			} else {
				defaultMode = RenderMode.Invisible;
				altMode = RenderMode.Normal;
			}
			this._activeRenderMode = defaultMode;

			this._sessionDisposables.add(ModifierKeyEmitter.getInstance().event(e => {
				if (!this._editor.hasModel()) {
					return;
				}
				const newRenderMode = e.altKey && e.ctrlKey && !(e.shiftKey || e.metaKey) ? altMode : defaultMode;
				consoleObservableLogger.debug(`_update(): newRenderMode → ${newRenderMode}`);
				if (newRenderMode !== this._activeRenderMode) {
					this._activeRenderMode = newRenderMode;
					const model = this._editor.getModel();
					const copies = this._copyInlayHintsWithCurrentAnchor(model);
					consoleObservableLogger.debug(`_update(): model → ${model}`);
					consoleObservableLogger.debug(`_update(): copies → ${copies}`);
					this._updateHintsDecorators([model.getFullModelRange()], copies);
					scheduler.schedule(0);
				}
			}));
		}

		// iff possible, quickly update from cache
		const cached = this._inlayHintsCache.get(model);
		consoleObservableLogger.debug(`_update(): cached → ${cached}`);
		if (cached) {
			this._updateHintsDecorators([model.getFullModelRange()], cached);
		}
		this._sessionDisposables.add(toDisposable(() => {
			// cache items when switching files etc
			if (!model.isDisposed()) {
				this._cacheHintsForFastRestore(model);
			}
		}));

		let cts: CancellationTokenSource | undefined;
		const watchedProviders = new Set<languages.InlayHintsProvider>();
		consoleObservableLogger.debug(`_update(): watchedProviders → ${watchedProviders}`);

		this._sessionDisposables.add(model.onWillDispose(() => cts?.cancel()));

		const cancellationStore = this._sessionDisposables.add(new CancellationStore());
		consoleObservableLogger.debug(`_update(): cancellationStore → ${cancellationStore}`);

		const scheduler = new RunOnceScheduler(async () => {
			const t1 = Date.now();
			consoleObservableLogger.debug(`_update(): t1 → ${t1}`);

			const { store, token } = cancellationStore.reset();

			try {
				const inlayHints = await InlayHintsFragments.create(this._languageFeaturesService.inlayHintsProvider, model, this._getHintsRanges(), token);
				consoleObservableLogger.debug(`_update(): inlayHints → ${inlayHints}`);
				scheduler.delay = this._debounceInfo.update(model, Date.now() - t1);
				if (token.isCancellationRequested) {
					inlayHints.dispose();
					return;
				}

				// listen to provider changes
				for (const provider of inlayHints.provider) {
					if (typeof provider.onDidChangeInlayHints === 'function' && !watchedProviders.has(provider)) {
						watchedProviders.add(provider);
						store.add(provider.onDidChangeInlayHints(() => {
							if (!scheduler.isScheduled()) { // ignore event when request is already scheduled
								scheduler.schedule();
							}
						}));
					}
				}

				store.add(inlayHints);
				store.add(toDisposable(() => watchedProviders.clear()));
				this._updateHintsDecorators(inlayHints.ranges, inlayHints.items);
				this._cacheHintsForFastRestore(model);

			} catch (err) {
				consoleObservableLogger.error('Exception in _update():', (err as Error).message, err);
				onUnexpectedError(err);
			}
		}, this._debounceInfo.get(model));

		this._sessionDisposables.add(scheduler);
		scheduler.schedule(0);

		this._sessionDisposables.add(this._editor.onDidScrollChange((e) => {
			// update when scroll position changes
			// uses scrollTopChanged has weak heuristic to differenatiate between scrolling due to
			// typing or due to "actual" scrolling
			if (e.scrollTopChanged || !scheduler.isScheduled()) {
				scheduler.schedule();
			}
		}));

		const cursor = this._sessionDisposables.add(new MutableDisposable());
		consoleObservableLogger.debug(`_update(): cursor → ${cursor}`);
		this._sessionDisposables.add(this._editor.onDidChangeModelContent((e) => {
			cts?.cancel();

			// mark current cursor position and time after which the whole can be updated/redrawn
			const delay = Math.max(scheduler.delay, 800);
			consoleObservableLogger.debug(`_update(): delay → ${delay}`);
			this._cursorInfo = { position: this._editor.getPosition()!, notEarlierThan: Date.now() + delay };
			cursor.value = disposableTimeout(() => scheduler.schedule(0), delay);

			scheduler.schedule();
		}));

		this._sessionDisposables.add(this._editor.onDidChangeConfiguration(e => {
			if (e.hasChanged(EditorOption.inlayHints)) {
				scheduler.schedule();
			}
		}));

		// mouse gestures
		this._sessionDisposables.add(this._installDblClickGesture(() => scheduler.schedule(0)));
		this._sessionDisposables.add(this._installLinkGesture());
		this._sessionDisposables.add(this._installContextMenu());
		consoleObservableLogger.debug('<<< Exiting _update()');
	}

	private _installLinkGesture(): IDisposable {

		const store = new DisposableStore();
		consoleObservableLogger.debug(`_installLinkGesture(): store → ${store}`);
		const gesture = store.add(new ClickLinkGesture(this._editor));
		consoleObservableLogger.debug(`_installLinkGesture(): gesture → ${gesture}`);

		// let removeHighlight = () => { };

		const sessionStore = new DisposableStore();
		consoleObservableLogger.debug(`_installLinkGesture(): sessionStore → ${sessionStore}`);
		store.add(sessionStore);

		store.add(gesture.onMouseMoveOrRelevantKeyDown(e => {
			consoleObservableLogger.debug('>>> Entering _installLinkGesture()');
			const [mouseEvent] = e;
			const labelPart = this._getInlayHintLabelPart(mouseEvent);
			consoleObservableLogger.debug(`_installLinkGesture(): labelPart → ${labelPart}`);
			const model = this._editor.getModel();
			consoleObservableLogger.debug(`_installLinkGesture(): model → ${model}`);

			if (!labelPart || !model) {
				sessionStore.clear();
				return;
			}

			// resolve the item
			const cts = new CancellationTokenSource();
			consoleObservableLogger.debug(`_installLinkGesture(): cts → ${cts}`);
			sessionStore.add(toDisposable(() => cts.dispose(true)));
			labelPart.item.resolve(cts.token);

			// render link => when the modifier is pressed and when there is a command or location
			this._activeInlayHintPart = labelPart.part.command || labelPart.part.location
				? new ActiveInlayHintInfo(labelPart, mouseEvent.hasTriggerModifier)
				: undefined;

			consoleObservableLogger.debug(`_installLinkGesture(): this._activeInlayHintPart → ${this._activeInlayHintPart}`);
			const lineNumber = model.validatePosition(labelPart.item.hint.position).lineNumber;
			consoleObservableLogger.debug(`_installLinkGesture(): lineNumber → ${lineNumber}`);
			const range = new Range(lineNumber, 1, lineNumber, model.getLineMaxColumn(lineNumber));
			consoleObservableLogger.debug(`_installLinkGesture(): range → ${range}`);
			const lineHints = this._getInlineHintsForRange(range);
			consoleObservableLogger.debug(`_installLinkGesture(): lineHints → ${lineHints}`);
			this._updateHintsDecorators([range], lineHints);
			sessionStore.add(toDisposable(() => {
				this._activeInlayHintPart = undefined;
				this._updateHintsDecorators([range], lineHints);
			consoleObservableLogger.debug('<<< Exiting _installLinkGesture()');
			}));
		}));
		store.add(gesture.onCancel(() => sessionStore.clear()));
		store.add(gesture.onExecute(async e => {
			const label = this._getInlayHintLabelPart(e);
			consoleObservableLogger.debug(`_installLinkGesture(): label → ${label}`);
			if (label) {
				const part = label.part;
				if (part.location) {
					// location -> execute go to def
					this._instaService.invokeFunction(goToDefinitionWithLocation, e, this._editor as IActiveCodeEditor, part.location);
				} else if (languages.Command.is(part.command)) {
					// command -> execute it
					await this._invokeCommand(part.command, label.item);
				}
			}
		}));
		return store;
	}

	private _getInlineHintsForRange(range: Range) {
		consoleObservableLogger.debug(`>>> Entering _getInlineHintsForRange(range=${range})`);
		const lineHints = new Set<InlayHintItem>();
		for (const data of this._decorationsMetadata.values()) {
			if (range.containsRange(data.item.anchor.range)) {
				lineHints.add(data.item);
			}
		}
		consoleObservableLogger.debug(`_getInlineHintsForRange(range=${range}): lineHints → ${lineHints}`);
		return Array.from(lineHints);
	}

	private _installDblClickGesture(updateInlayHints: Function): IDisposable {
		consoleObservableLogger.debug(`>>> Entering _installDblClickGesture(updateInlayHints=${updateInlayHints})`);
		return this._editor.onMouseUp(async e => {
			if (e.event.detail !== 2) {
				return;
			}
			const part = this._getInlayHintLabelPart(e);
			if (!part) {
				return;
			}
			e.event.preventDefault();
			await part.item.resolve(CancellationToken.None);
			if (isNonEmptyArray(part.item.hint.textEdits)) {
				const edits = part.item.hint.textEdits.map(edit => EditOperation.replace(Range.lift(edit.range), edit.text));
				consoleObservableLogger.debug(`_installDblClickGesture(updateInlayHints=${updateInlayHints}): edits → ${edits}`);
				this._editor.executeEdits('inlayHint.default', edits);
				updateInlayHints();
				consoleObservableLogger.debug(`<<< Exiting _installDblClickGesture(updateInlayHints=${updateInlayHints})`);
			}
		});
	}

	private _installContextMenu(): IDisposable {
		consoleObservableLogger.debug('>>> Entering _installContextMenu()');
		return this._editor.onContextMenu(async e => {
			if (!(isHTMLElement(e.event.target))) {
				return;
			}
			const part = this._getInlayHintLabelPart(e);
			if (part) {
				await this._instaService.invokeFunction(showGoToContextMenu, this._editor, e.event.target, part);
				consoleObservableLogger.debug('<<< Exiting _installContextMenu()');
			}
		});
	}

	private _getInlayHintLabelPart(e: IEditorMouseEvent | ClickLinkMouseEvent): RenderedInlayHintLabelPart | undefined {
		if (e.target.type !== MouseTargetType.CONTENT_TEXT) {
			consoleObservableLogger.debug(`>>> Entering _getInlayHintLabelPart(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting _getInlayHintLabelPart(e=${e})`);
			return undefined;
		}
		const options = e.target.detail.injectedText?.options;
		if (options instanceof ModelDecorationInjectedTextOptions && options?.attachedData instanceof RenderedInlayHintLabelPart) {
			return options.attachedData;
		}
		return undefined;
	}

	private async _invokeCommand(command: languages.Command, item: InlayHintItem) {
		consoleObservableLogger.debug(`>>> Entering _invokeCommand(command=${command},item=${item})`);
		try {
			await this._commandService.executeCommand(command.id, ...(command.arguments ?? []));
		} catch (err) {
			consoleObservableLogger.debug(`<<< Exiting _invokeCommand(command=${command},item=${item})`);
			this._notificationService.notify({
				severity: Severity.Error,
				source: item.provider.displayName,
				message: err
			});
		}
		consoleObservableLogger.error(`Exception in _invokeCommand(command=${command},item=${item}): ${(err as Error).message}`, err);
	}

	private _cacheHintsForFastRestore(model: ITextModel): void {
		consoleObservableLogger.debug(`>>> Entering _cacheHintsForFastRestore(model=${model})`);
		const hints = this._copyInlayHintsWithCurrentAnchor(model);
		consoleObservableLogger.debug(`_cacheHintsForFastRestore(model=${model}): hints → ${hints}`);
		this._inlayHintsCache.set(model, hints);
		consoleObservableLogger.debug(`<<< Exiting _cacheHintsForFastRestore(model=${model})`);
	}

	// return inlay hints but with an anchor that reflects "updates"
	// that happened after receiving them, e.g adding new lines before a hint
	private _copyInlayHintsWithCurrentAnchor(model: ITextModel): InlayHintItem[] {
		const items = new Map<InlayHintItem, InlayHintItem>();
		for (const [id, obj] of this._decorationsMetadata) {
			consoleObservableLogger.debug(`>>> Entering _copyInlayHintsWithCurrentAnchor(model=${model})`);
			if (items.has(obj.item)) {
				// an inlay item can be rendered as multiple decorations
				// but they will all uses the same range
				continue;
			}
			const range = model.getDecorationRange(id);
			if (range) {
				// update range with whatever the editor has tweaked it to
				const anchor = new InlayHintAnchor(range, obj.item.anchor.direction);
				consoleObservableLogger.debug(`_copyInlayHintsWithCurrentAnchor(model=${model}): anchor → ${anchor}`);
				const copy = obj.item.with({ anchor });
				consoleObservableLogger.debug(`_copyInlayHintsWithCurrentAnchor(model=${model}): copy → ${copy}`);
				items.set(obj.item, copy);
			}
		}
		return Array.from(items.values());
	}

	private _getHintsRanges(): Range[] {
		const extra = 30;
		const model = this._editor.getModel()!;
		consoleObservableLogger.debug(`_getHintsRanges(): model → ${model}`);
		const visibleRanges = this._editor.getVisibleRangesPlusViewportAboveBelow();
		consoleObservableLogger.debug(`_getHintsRanges(): visibleRanges → ${visibleRanges}`);
		const result: Range[] = [];
		for (const range of visibleRanges.sort(Range.compareRangesUsingStarts)) {
			consoleObservableLogger.debug('>>> Entering _getHintsRanges()');
			const extendedRange = model.validateRange(new Range(range.startLineNumber - extra, range.startColumn, range.endLineNumber + extra, range.endColumn));
			if (result.length === 0 || !Range.areIntersectingOrTouching(result[result.length - 1], extendedRange)) {
				result.push(extendedRange);
			} else {
				result[result.length - 1] = Range.plusRange(result[result.length - 1], extendedRange);
			}
		}
		return result;
	}

	private _updateHintsDecorators(ranges: readonly Range[], items: readonly InlayHintItem[]): void {

		const itemFixedLengths = new Map<InlayHintItem, number>();
		consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): itemFixedLengths → ${itemFixedLengths}`);

		if (this._cursorInfo
			&& this._cursorInfo.notEarlierThan > Date.now()
			&& ranges.some(range => range.containsPosition(this._cursorInfo!.position))
		) {
			consoleObservableLogger.debug(`>>> Entering _updateHintsDecorators(ranges=${ranges},items=${items})`);
			// collect inlay hints that are on the same line and before the cursor. Those "old" hints
			// define fixed lengths so that the cursor does not jump back and worth while typing.
			const { position } = this._cursorInfo;
			this._cursorInfo = undefined;

			consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): this._cursorInfo → ${this._cursorInfo}`);
			const lengths = new Map<InlayHintItem, number>();
			consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): lengths → ${lengths}`);

			for (const deco of this._editor.getLineDecorations(position.lineNumber) ?? []) {

				const data = this._decorationsMetadata.get(deco.id);
				if (deco.range.startColumn > position.column) {
					continue;
				}
				const opts = data?.decoration.options[data.item.anchor.direction];
				if (opts && opts.attachedData !== InlayHintsController._whitespaceData) {
					const len = lengths.get(data.item) ?? 0;
					lengths.set(data.item, len + opts.content.length);
				}
			}


			// on the cursor line and before the cursor-column
			const newItemsWithFixedLength = items.filter(item => item.anchor.range.startLineNumber === position.lineNumber && item.anchor.range.endColumn <= position.column);
			consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): newItemsWithFixedLength → ${newItemsWithFixedLength}`);
			const fixedLengths = Array.from(lengths.values());
			consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): fixedLengths → ${fixedLengths}`);

			// match up fixed lengths with items and distribute the remaining lengths to the last item
			let lastItem: InlayHintItem | undefined;
			while (true) {
				const targetItem = newItemsWithFixedLength.shift();
				consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): targetItem → ${targetItem}`);
				const fixedLength = fixedLengths.shift();
				consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): fixedLength → ${fixedLength}`);

				if (!fixedLength && !targetItem) {
					break; // DONE
				}

				if (targetItem) {
					itemFixedLengths.set(targetItem, fixedLength ?? 0);
					lastItem = targetItem;

				} else if (lastItem && fixedLength) {
					// still lengths but no more item. give it all to the last
					let len = itemFixedLengths.get(lastItem)!;
					consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): len → ${len}`);
					len += fixedLength;
					len += fixedLengths.reduce((p, c) => p + c, 0);
					fixedLengths.length = 0;
					consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): fixedLengths.length → ${fixedLengths.length}`);
					break; // DONE
				}
			consoleObservableLogger.debug(`<<< Exiting _updateHintsDecorators(ranges=${ranges},items=${items})`);
			}
		}

		// utils to collect/create injected text decorations
		const newDecorationsData: InlayHintDecorationRenderInfo[] = [];
		const addInjectedText = (item: InlayHintItem, ref: ClassNameReference, content: string, cursorStops: InjectedTextCursorStops, attachedData?: RenderedInlayHintLabelPart | object): void => {
			const opts: InjectedTextOptions = {
				content,
				inlineClassNameAffectsLetterSpacing: true,
				inlineClassName: ref.className,
				cursorStops,
				attachedData
			};
			newDecorationsData.push({
				item,
				classNameRef: ref,
				decoration: {
					range: item.anchor.range,
					options: {
						// className: "rangeHighlight", // DEBUG highlight to see to what range a hint is attached
						description: 'InlayHint',
						showIfCollapsed: item.anchor.range.isEmpty(), // "original" range is empty
						collapseOnReplaceEdit: !item.anchor.range.isEmpty(),
						stickiness: TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges,
						[item.anchor.direction]: this._activeRenderMode === RenderMode.Normal ? opts : undefined
					}
				}
			});
			consoleObservableLogger.debug(`<<< Exiting addInjectedText(item=${item},ref=${ref},content=${content},cursorStops=${cursorStops},attachedData=${attachedData})`);
		};

		const addInjectedWhitespace = (item: InlayHintItem, isLast: boolean): void => {
			const marginRule = this._ruleFactory.createClassNameRef({
				width: `${(fontSize / 3) | 0}px`,
				display: 'inline-block'
			});
			addInjectedText(item, marginRule, '\u200a', isLast ? InjectedTextCursorStops.Right : InjectedTextCursorStops.None, InlayHintsController._whitespaceData);
			consoleObservableLogger.debug(`<<< Exiting addInjectedWhitespace(item=${item},isLast=${isLast})`);
		};


		//
		const { fontSize, fontFamily, padding, isUniform } = this._getLayoutInfo();
		const maxLength = this._editor.getOption(EditorOption.inlayHints).maximumLength;
		consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): maxLength → ${maxLength}`);
		const fontFamilyVar = '--code-editorInlayHintsFontFamily';
		consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): fontFamilyVar → ${fontFamilyVar}`);
		this._editor.getContainerDomNode().style.setProperty(fontFamilyVar, fontFamily);


		type ILineInfo = { line: number; totalLen: number };
		let currentLineInfo: ILineInfo = { line: 0, totalLen: 0 };

		for (let i = 0; i < items.length; i++) {
			const item = items[i];

			if (currentLineInfo.line !== item.anchor.range.startLineNumber) {
				currentLineInfo = { line: item.anchor.range.startLineNumber, totalLen: 0 };
			}

			if (maxLength && currentLineInfo.totalLen > maxLength) {
				continue;
			}

			// whitespace leading the actual label
			if (item.hint.paddingLeft) {
				addInjectedWhitespace(item, false);
			}

			// the label with its parts
			const parts: languages.InlayHintLabelPart[] = typeof item.hint.label === 'string'
				? [{ label: item.hint.label }]
				: item.hint.label;

			const itemFixedLength = itemFixedLengths.get(item);
			consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): itemFixedLength → ${itemFixedLength}`);
			let itemActualLength = 0;

			for (let i = 0; i < parts.length; i++) {
				const part = parts[i];

				const isFirst = i === 0;
				const isLast = i === parts.length - 1;

				const cssProperties: CssProperties = {
					fontSize: `${fontSize}px`,
					fontFamily: `var(${fontFamilyVar}), ${EDITOR_FONT_DEFAULTS.fontFamily}`,
					verticalAlign: isUniform ? 'baseline' : 'middle',
					unicodeBidi: 'isolate'
				};

				if (isNonEmptyArray(item.hint.textEdits)) {
					cssProperties.cursor = 'default';
					consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): cssProperties.cursor → ${cssProperties.cursor}`);
				}

				this._fillInColors(cssProperties, item.hint);

				if ((part.command || part.location) && this._activeInlayHintPart?.part.item === item && this._activeInlayHintPart.part.index === i) {
					// active link!
					cssProperties.textDecoration = 'underline';
					consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): cssProperties.textDecoration → ${cssProperties.textDecoration}`);
					if (this._activeInlayHintPart.hasTriggerModifier) {
						cssProperties.color = themeColorFromId(colors.editorActiveLinkForeground);
						cssProperties.cursor = 'pointer';
					}
				}

				let textlabel = part.label;
				consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): textlabel → ${textlabel}`);
				currentLineInfo.totalLen += textlabel.length;
				let tooLong = false;
				consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): tooLong → ${tooLong}`);
				const over = maxLength !== 0 ? (currentLineInfo.totalLen - maxLength) : 0;
				consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): over → ${over}`);
				if (over > 0) {
					textlabel = textlabel.slice(0, -over) + '…';
					tooLong = true;
				}

				itemActualLength += textlabel.length;

				if (itemFixedLength !== undefined) {
					const overFixedLength = itemActualLength - itemFixedLength;
					if (overFixedLength >= 0) {
						// longer than fixed length, trim
						itemActualLength -= overFixedLength;
						textlabel = textlabel.slice(0, -(1 + overFixedLength)) + '…';
						tooLong = true;
					}
				}

				if (padding) {
					if (isFirst && (isLast || tooLong)) {
						// only element
						cssProperties.padding = `1px ${Math.max(1, fontSize / 4) | 0}px`;
						cssProperties.borderRadius = `${(fontSize / 4) | 0}px`;
					} else if (isFirst) {
						// first element
						cssProperties.padding = `1px 0 1px ${Math.max(1, fontSize / 4) | 0}px`;
						cssProperties.borderRadius = `${(fontSize / 4) | 0}px 0 0 ${(fontSize / 4) | 0}px`;
					} else if ((isLast || tooLong)) {
						// last element
						cssProperties.padding = `1px ${Math.max(1, fontSize / 4) | 0}px 1px 0`;
						cssProperties.borderRadius = `0 ${(fontSize / 4) | 0}px ${(fontSize / 4) | 0}px 0`;
					} else {
						cssProperties.padding = `1px 0 1px 0`;
						consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): cssProperties.padding → ${cssProperties.padding}`);
					}
				}

				addInjectedText(
					item,
					this._ruleFactory.createClassNameRef(cssProperties),
					fixSpace(textlabel),
					isLast && !item.hint.paddingRight ? InjectedTextCursorStops.Right : InjectedTextCursorStops.None,
					new RenderedInlayHintLabelPart(item, i)
				);

				if (tooLong) {
					break;
				}
			}

			if (itemFixedLength !== undefined && itemActualLength < itemFixedLength) {
				// shorter than fixed length, pad
				const pad = (itemFixedLength - itemActualLength);
				addInjectedText(
					item,
					this._ruleFactory.createClassNameRef({}),
					'\u200a'.repeat(pad),
					InjectedTextCursorStops.None
				);
			}

			// whitespace trailing the actual label
			if (item.hint.paddingRight) {
				addInjectedWhitespace(item, true);
			}

			if (newDecorationsData.length > InlayHintsController._MAX_DECORATORS) {
				break;
			}
		}

		// collect all decoration ids that are affected by the ranges
		// and only update those decorations
		const decorationIdsToReplace: string[] = [];
		for (const [id, metadata] of this._decorationsMetadata) {
			const range = this._editor.getModel()?.getDecorationRange(id);
			consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): range → ${range}`);
			if (range && ranges.some(r => r.containsRange(range))) {
				decorationIdsToReplace.push(id);
				metadata.classNameRef.dispose();
				this._decorationsMetadata.delete(id);
			}
		}

		const scrollState = StableEditorScrollState.capture(this._editor);
		consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): scrollState → ${scrollState}`);

		this._editor.changeDecorations(accessor => {
			const newDecorationIds = accessor.deltaDecorations(decorationIdsToReplace, newDecorationsData.map(d => d.decoration));
			consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): newDecorationIds → ${newDecorationIds}`);
			for (let i = 0; i < newDecorationIds.length; i++) {
				const data = newDecorationsData[i];
				consoleObservableLogger.debug(`_updateHintsDecorators(ranges=${ranges},items=${items}): data → ${data}`);
				this._decorationsMetadata.set(newDecorationIds[i], data);
			}
		});

		scrollState.restore(this._editor);
	}

	private _fillInColors(props: CssProperties, hint: languages.InlayHint): void {
		if (hint.kind === languages.InlayHintKind.Parameter) {
			consoleObservableLogger.debug(`>>> Entering _fillInColors(props=${props},hint=${hint})`);
			props.backgroundColor = themeColorFromId(colors.editorInlayHintParameterBackground);
			consoleObservableLogger.debug(`<<< Exiting _fillInColors(props=${props},hint=${hint})`);
			props.color = themeColorFromId(colors.editorInlayHintParameterForeground);
		} else if (hint.kind === languages.InlayHintKind.Type) {
			props.backgroundColor = themeColorFromId(colors.editorInlayHintTypeBackground);
			props.color = themeColorFromId(colors.editorInlayHintTypeForeground);
		} else {
			props.backgroundColor = themeColorFromId(colors.editorInlayHintBackground);
			props.color = themeColorFromId(colors.editorInlayHintForeground);
		}
	}

	private _getLayoutInfo() {
		consoleObservableLogger.debug('>>> Entering _getLayoutInfo()');
		const options = this._editor.getOption(EditorOption.inlayHints);
		const padding = options.padding;
		consoleObservableLogger.debug(`_getLayoutInfo(): options → ${options}`);

		const editorFontSize = this._editor.getOption(EditorOption.fontSize);
		consoleObservableLogger.debug(`_getLayoutInfo(): editorFontSize → ${editorFontSize}`);
		const editorFontFamily = this._editor.getOption(EditorOption.fontFamily);
		consoleObservableLogger.debug(`_getLayoutInfo(): editorFontFamily → ${editorFontFamily}`);

		let fontSize = options.fontSize;
		consoleObservableLogger.debug(`_getLayoutInfo(): fontSize → ${fontSize}`);
		if (!fontSize || fontSize < 5 || fontSize > editorFontSize) {
			fontSize = editorFontSize;
		}

		const fontFamily = options.fontFamily || editorFontFamily;

		const isUniform = !padding
			&& fontFamily === editorFontFamily
			&& fontSize === editorFontSize;

		consoleObservableLogger.debug('<<< Exiting _getLayoutInfo()');
		return { fontSize, fontFamily, padding, isUniform };
	}

	private _removeAllDecorations(): void {
		this._editor.removeDecorations(Array.from(this._decorationsMetadata.keys()));
		for (const obj of this._decorationsMetadata.values()) {
			consoleObservableLogger.debug('>>> Entering _removeAllDecorations()');
			consoleObservableLogger.debug('<<< Exiting _removeAllDecorations()');
			obj.classNameRef.dispose();
		}
		this._decorationsMetadata.clear();
	}


	// --- accessibility

	getInlayHintsForLine(line: number): InlayHintItem[] {
		if (!this._editor.hasModel()) {
			consoleObservableLogger.debug(`>>> Entering getInlayHintsForLine(line=${line})`);
			return [];
		}
		const set = new Set<languages.InlayHint>();
		const result: InlayHintItem[] = [];
		for (const deco of this._editor.getLineDecorations(line)) {
			const data = this._decorationsMetadata.get(deco.id);
			if (data && !set.has(data.item.hint)) {
				set.add(data.item.hint);
				result.push(data.item);
			}
		}
		return result;
	}
}


// Prevents the view from potentially visible whitespace
function fixSpace(str: string): string {
	consoleObservableLogger.debug(`>>> Entering fixSpace(str=${str})`);
	const noBreakWhitespace = '\xa0';
	consoleObservableLogger.debug(`fixSpace(str=${str}): noBreakWhitespace → ${noBreakWhitespace}`);
	return str.replace(/[ \t]/g, noBreakWhitespace);
}

CommandsRegistry.registerCommand('_executeInlayHintProvider', async (accessor, ...args: [URI, IRange]): Promise<languages.InlayHint[]> => {

	const [uri, range] = args;
	assertType(URI.isUri(uri));
	assertType(Range.isIRange(range));

	const { inlayHintsProvider } = accessor.get(ILanguageFeaturesService);
	const ref = await accessor.get(ITextModelService).createModelReference(uri);
	try {
		const model = await InlayHintsFragments.create(inlayHintsProvider, ref.object.textEditorModel, [Range.lift(range)], CancellationToken.None);
		const result = model.items.map(i => i.hint);
		setTimeout(() => model.dispose(), 0); // dispose after sending to ext host
		return result;
	} finally {
		ref.dispose();
	}
});
