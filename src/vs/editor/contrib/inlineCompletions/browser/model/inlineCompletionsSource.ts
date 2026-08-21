consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { booleanComparator, compareBy, compareUndefinedSmallest, numberComparator } from '../../../../../base/common/arrays.js';
import { findLastMax } from '../../../../../base/common/arraysFind.js';
import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { CancellationTokenSource } from '../../../../../base/common/cancellation.js';
import { equalsIfDefined, thisEqualsC } from '../../../../../base/common/equals.js';
import { Disposable, DisposableStore, IDisposable, MutableDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { cloneAndChange } from '../../../../../base/common/objects.js';
import { derived, IObservable, IObservableWithChange, ITransaction, observableValue, recordChangesLazy, runOnChange, transaction } from '../../../../../base/common/observable.js';
// eslint-disable-next-line local/code-no-deep-import-of-internal
import { observableReducerSettable } from '../../../../../base/common/observableInternal/experimental/reducer.js';
import { isDefined, isObject } from '../../../../../base/common/types.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { DataChannelForwardingTelemetryService, forwardToChannelIf, isCopilotLikeExtension } from '../../../../../platform/dataChannel/browser/forwardingTelemetryService.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { observableConfigValue } from '../../../../../platform/observable/common/platformObservableUtils.js';
import { StringEdit } from '../../../../common/core/edits/stringEdit.js';
import { Position } from '../../../../common/core/position.js';
import { Range } from '../../../../common/core/range.js';
import { Command, InlineCompletionEndOfLifeReasonKind, InlineCompletionTriggerKind, InlineCompletionsProvider } from '../../../../common/languages.js';
import { ILanguageConfigurationService } from '../../../../common/languages/languageConfigurationRegistry.js';
import { ITextModel } from '../../../../common/model.js';
import { offsetEditFromContentChanges } from '../../../../common/model/textModelStringEdit.js';
import { isCompletionsEnabledFromObject } from '../../../../common/services/completionsEnablement.js';
import { IFeatureDebounceInformation } from '../../../../common/services/languageFeatureDebounce.js';
import { ITextModelService } from '../../../../common/services/resolverService.js';
import { IModelContentChangedEvent } from '../../../../common/textModelEvents.js';
import { formatRecordableLogEntry, IRecordableEditorLogEntry, IRecordableLogEntry, StructuredLogger } from '../structuredLogger.js';
import { InlineCompletionEndOfLifeEvent, sendInlineCompletionsEndOfLifeTelemetry } from '../telemetry.js';
import { wait } from '../utils.js';
import { InlineSuggestionIdentity, InlineSuggestionItem } from './inlineSuggestionItem.js';
import { InlineCompletionContextWithoutUuid, InlineSuggestRequestInfo, provideInlineCompletions, runWhenCancelled } from './provideInlineCompletions.js';
import { RenameSymbolProcessor } from './renameSymbolProcessor.js';
import { TextModelValueReference } from './textModelValueReference.js';

export class InlineCompletionsSource extends Disposable {
	private static _requestId = 0;

	private readonly _updateOperation = this._register(new MutableDisposable<UpdateOperation>());

	private readonly _loggingEnabled;
	private readonly _sendRequestData;

	private readonly _structuredFetchLogger;

	private readonly _state = observableReducerSettable(this, {
		initial: () => ({
			inlineCompletions: InlineCompletionsState.createEmpty(),
			suggestWidgetInlineCompletions: InlineCompletionsState.createEmpty(),
		}),
		disposeFinal: (values) => {
			values.inlineCompletions.dispose();
			values.suggestWidgetInlineCompletions.dispose();
		},
		changeTracker: recordChangesLazy(() => ({ versionId: this._versionId })),
		update: (reader, previousValue, changes) => {
			const edit = StringEdit.compose(changes.changes.map(c => c.change ? offsetEditFromContentChanges(c.change.changes) : StringEdit.empty).filter(isDefined));

			if (edit.isEmpty()) {
				return previousValue;
			}
			try {
				return {
					inlineCompletions: previousValue.inlineCompletions.createStateWithAppliedEdit(edit, this._textModel),
					suggestWidgetInlineCompletions: previousValue.suggestWidgetInlineCompletions.createStateWithAppliedEdit(edit, this._textModel),
				};
			} finally {
				previousValue.inlineCompletions.dispose();
				previousValue.suggestWidgetInlineCompletions.dispose();
			}
		}
	});

	public readonly inlineCompletions = this._state.map(this, v => v.inlineCompletions);
	public readonly suggestWidgetInlineCompletions = this._state.map(this, v => v.suggestWidgetInlineCompletions);

	private readonly _renameProcessor: RenameSymbolProcessor;
	private readonly _dataChannelTelemetryService: DataChannelForwardingTelemetryService;

	private _completionsEnabled: Record<string, boolean> | undefined = undefined;

	constructor(
		private readonly _textModel: ITextModel,
		private readonly _versionId: IObservableWithChange<number | null, IModelContentChangedEvent | undefined>,
		private readonly _debounceValue: IFeatureDebounceInformation,
		private readonly _cursorPosition: IObservable<Position>,
		completionsEnablementSetting: string | undefined,
		@ILanguageConfigurationService private readonly _languageConfigurationService: ILanguageConfigurationService,
		@ILogService private readonly _logService: ILogService,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@IContextKeyService private readonly _contextKeyService: IContextKeyService,
		@ITextModelService private readonly _textModelService: ITextModelService,
	) {
		super();
		this._dataChannelTelemetryService = this._instantiationService.createInstance(DataChannelForwardingTelemetryService);
		this._loggingEnabled = observableConfigValue('editor.inlineSuggest.logFetch', false, this._configurationService).recomputeInitiallyAndOnChange(this._store);
		this._sendRequestData = observableConfigValue('editor.inlineSuggest.emptyResponseInformation', true, this._configurationService).recomputeInitiallyAndOnChange(this._store);
		this._structuredFetchLogger = this._register(this._instantiationService.createInstance(StructuredLogger.cast<
			{ kind: 'start'; requestId: number; context: unknown } & IRecordableEditorLogEntry
			| { kind: 'end'; error: unknown; durationMs: number; result: unknown; requestId: number } & IRecordableLogEntry
		>(),
			'editor.inlineSuggest.logFetch.commandId'
		));

		this._renameProcessor = this._store.add(this._instantiationService.createInstance(RenameSymbolProcessor));

		this.clearOperationOnTextModelChange.recomputeInitiallyAndOnChange(this._store);

		if (completionsEnablementSetting) {
			this._updateCompletionsEnablement(completionsEnablementSetting);
			this._register(this._configurationService.onDidChangeConfiguration(e => {
				if (e.affectsConfiguration(completionsEnablementSetting)) {
					this._updateCompletionsEnablement(completionsEnablementSetting);
				}
			}));
		}

		this._state.recomputeInitiallyAndOnChange(this._store);
	}

	private _updateCompletionsEnablement(enalementSetting: string) {
		consoleObservableLogger.debug(`>>> Entering _updateCompletionsEnablement(enalementSetting=${enalementSetting})`);
		const result = this._configurationService.getValue<Record<string, boolean>>(enalementSetting);
		if (!isObject(result)) {
			consoleObservableLogger.debug(`_updateCompletionsEnablement(enalementSetting=${enalementSetting}): result → ${result}`);
			this._completionsEnabled = undefined;
		} else {
			consoleObservableLogger.debug(`_updateCompletionsEnablement(enalementSetting=${enalementSetting}): this._completionsEnabled → ${this._completionsEnabled}`);
			this._completionsEnabled = result;
			consoleObservableLogger.debug(`<<< Exiting _updateCompletionsEnablement(enalementSetting=${enalementSetting})`);
		}
	}

	public readonly clearOperationOnTextModelChange = derived(this, reader => {
		this._versionId.read(reader);
		this._updateOperation.clear();
		return undefined; // always constant
	});

	private _log(entry:
		{ sourceId: string; kind: 'start'; requestId: number; context: unknown; provider: string | undefined } & IRecordableEditorLogEntry
		| { sourceId: string; kind: 'end'; error: unknown; durationMs: number; result: unknown; requestId: number; didAllProvidersReturn: boolean } & IRecordableLogEntry
	) {
		consoleObservableLogger.debug(`>>> Entering _log(entry=${entry})`);
		if (this._loggingEnabled.get()) {
			this._logService.info(formatRecordableLogEntry(entry));
		}
		this._structuredFetchLogger.log(entry);
		consoleObservableLogger.debug(`<<< Exiting _log(entry=${entry})`);
	}

	private readonly _loadingCount = observableValue(this, 0);
	public readonly loading = this._loadingCount.map(this, v => v > 0);

	public fetch(
		providers: InlineCompletionsProvider[],
		providersLabel: string | undefined,
		context: InlineCompletionContextWithoutUuid,
		activeInlineCompletion: InlineSuggestionIdentity | undefined,
		withDebounce: boolean,
		userJumpedToActiveCompletion: IObservable<boolean>,
		requestInfo: InlineSuggestRequestInfo
	): Promise<boolean> {
		const _start = Date.now();
		consoleObservableLogger.info(`fetch(providers=${providers}, providersLabel=${providersLabel}, context=${context}, activeInlineCompletion=${activeInlineCompletion}, withDebounce=${withDebounce}, userJumpedToActiveCompletion=${userJumpedToActiveCompletion}, requestInfo=${requestInfo}): API call took ${Date.now() - _start} ms`);
		const position = this._cursorPosition.get();
		consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): position → ${position}`);
		const request = new UpdateRequest(position, context, this._textModel.getVersionId(), new Set(providers));

		consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): request → ${request}`);
		const target = context.selectedSuggestionInfo ? this.suggestWidgetInlineCompletions.get() : this.inlineCompletions.get();
		consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): target → ${target}`);

		if (this._updateOperation.value?.request.satisfies(request)) {
			consoleObservableLogger.debug(`>>> Entering fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo})`);
			consoleObservableLogger.debug(`<<< Exiting fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo})`);
			return this._updateOperation.value.promise;
		} else if (target?.request?.satisfies(request)) {
			consoleObservableLogger.debug(`>>> Entering satisfies(other=${other})`);
			consoleObservableLogger.debug(`<<< Exiting satisfies(other=${other})`);
			return Promise.resolve(true);
		}

		const updateOngoing = !!this._updateOperation.value;
		this._updateOperation.clear();

		const source = new CancellationTokenSource();
		consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): source → ${source}`);

		const promise = (async () => {
			const store = new DisposableStore();
			consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): store → ${store}`);

			this._loadingCount.set(this._loadingCount.get() + 1, undefined);
			let didDecrease = false;
			consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): didDecrease → ${didDecrease}`);
			const decreaseLoadingCount = () => {
				consoleObservableLogger.debug('>>> Entering decreaseLoadingCount()');
				if (!didDecrease) {
					didDecrease = true;
					this._loadingCount.set(this._loadingCount.get() - 1, undefined);
					consoleObservableLogger.debug(`decreaseLoadingCount(): didDecrease → ${didDecrease}`);
				}
			};
			const loadingReset = store.add(new RunOnceScheduler(() => decreaseLoadingCount(), 10 * 1000));
			consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): loadingReset → ${loadingReset}`);
			loadingReset.schedule();

			const inlineSuggestionsProviders = providers.filter(p => p.providerId);
			consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): inlineSuggestionsProviders → ${inlineSuggestionsProviders}`);
			const requestResponseInfo = new RequestResponseData(context, requestInfo, inlineSuggestionsProviders);
			consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): requestResponseInfo → ${requestResponseInfo}`);


			try {
				const recommendedDebounceValue = this._debounceValue.get(this._textModel);
				const debounceValue = findLastMax(
					providers.map(p => p.debounceDelayMs),
					compareUndefinedSmallest(numberComparator)
				) ?? recommendedDebounceValue;
				consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): recommendedDebounceValue → ${recommendedDebounceValue}`);

				// Debounce in any case if update is ongoing
				const shouldDebounce = updateOngoing || (withDebounce && context.triggerKind === InlineCompletionTriggerKind.Automatic);
				consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): shouldDebounce → ${shouldDebounce}`);
				if (shouldDebounce) {
					// This debounces the operation
					await wait(debounceValue, source.token);
				}

				if (source.token.isCancellationRequested || this._store.isDisposed || this._textModel.getVersionId() !== request.versionId) {
					requestResponseInfo.setNoSuggestionReasonIfNotSet('canceled:beforeFetch');
					return false;
				}

				const requestId = InlineCompletionsSource._requestId++;
				if (this._loggingEnabled.get() || this._structuredFetchLogger.isEnabled.get()) {
					this._log({
						sourceId: 'InlineCompletions.fetch',
						kind: 'start',
						requestId,
						modelUri: this._textModel.uri,
						modelVersion: this._textModel.getVersionId(),
						context: { triggerKind: context.triggerKind, suggestInfo: context.selectedSuggestionInfo ? true : undefined },
						time: Date.now(),
						provider: providersLabel,
					});
				}

				const startTime = new Date();
				const providerResult = provideInlineCompletions(providers, this._cursorPosition.get(), this._textModel, context, requestInfo, this._languageConfigurationService);
				consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): providerResult → ${providerResult}`);

				runWhenCancelled(source.token, () => providerResult.cancelAndDispose({ kind: 'tokenCancellation' }));

				let shouldStopEarly = false;
				consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): shouldStopEarly → ${shouldStopEarly}`);
				let producedSuggestion = false;
				consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): producedSuggestion → ${producedSuggestion}`);

				const providerSuggestions: InlineSuggestionItem[] = [];
				for await (const list of providerResult.lists) {
					consoleObservableLogger.debug('>>> Entering await()');
					if (!list) {
						continue;
					}
					list.addRef();
					store.add(toDisposable(() => list.removeRef(list.inlineSuggestionsData.length === 0 ? { kind: 'empty' } : { kind: 'notTaken' })));

					for (const item of list.inlineSuggestionsData) {
						producedSuggestion = true;
						if (!context.includeInlineEdits && (item.isInlineEdit || item.showInlineEditMenu)) {
							item.setNotShownReason('notInlineEditRequested');
							continue;
						}
						if (!context.includeInlineCompletions && !(item.isInlineEdit || item.showInlineEditMenu)) {
							item.setNotShownReason('notInlineCompletionRequested');
							continue;
						}

						item.addPerformanceMarker('providerReturned');

						const targetUri = item.action?.uri;
						let targetModel: ITextModel;
						let disposable: IDisposable | undefined;

						if (targetUri && targetUri.toString() !== this._textModel.uri.toString()) {
							const modelRef = await this._textModelService.createModelReference(targetUri);
							consoleObservableLogger.debug(`await(): modelRef → ${modelRef}`);
							targetModel = modelRef.object.textEditorModel;
							disposable = modelRef;
						} else {
							targetModel = this._textModel;
							disposable = undefined;
						}

						const ref = TextModelValueReference.snapshot(targetModel);

						const i = InlineSuggestionItem.create(item, ref);
						if (disposable) {
							const s = runOnChange(i.identity.onDispose, () => {
								disposable?.dispose();
								s.dispose();
							});
						}

						item.addPerformanceMarker('itemCreated');
						providerSuggestions.push(i);
						// Stop after first visible inline completion
						if (!i.isInlineEdit && !i.showInlineEditMenu && context.triggerKind === InlineCompletionTriggerKind.Automatic) {
							if (i.isVisible(this._textModel, this._cursorPosition.get())) {
								shouldStopEarly = true;
							}
						}
					}

					if (shouldStopEarly) {
						consoleObservableLogger.debug('<<< Exiting await()');
						break;
					}
				}

				providerSuggestions.forEach(s => s.addPerformanceMarker('providersResolved'));

				const suggestions: InlineSuggestionItem[] = await Promise.all(providerSuggestions.map(async s => {
					return this._renameProcessor.proposeRenameRefactoring(this._textModel, s, context);
				}));

				suggestions.forEach(s => s.addPerformanceMarker('renameProcessed'));

				providerResult.cancelAndDispose({ kind: 'lostRace' });

				if (this._loggingEnabled.get() || this._structuredFetchLogger.isEnabled.get()) {
					const didAllProvidersReturn = providerResult.didAllProvidersReturn;
					let error: string | undefined = undefined;
					if (source.token.isCancellationRequested || this._store.isDisposed || this._textModel.getVersionId() !== request.versionId) {
						error = 'canceled';
					}
					const result = suggestions.map(c => {
						const comp = c.getSourceCompletion();
						if (comp.doNotLog) {
							return undefined;
						}
						const obj = {
							insertText: comp.insertText,
							range: comp.range,
							additionalTextEdits: comp.additionalTextEdits,
							uri: comp.uri,
							command: comp.command,
							gutterMenuLinkAction: comp.gutterMenuLinkAction,
							shownCommand: comp.shownCommand,
							completeBracketPairs: comp.completeBracketPairs,
							isInlineEdit: comp.isInlineEdit,
							showInlineEditMenu: comp.showInlineEditMenu,
							showRange: comp.showRange,
							warning: comp.warning,
							hint: comp.hint,
							supportsRename: comp.supportsRename,
							correlationId: comp.correlationId,
							jumpToPosition: comp.jumpToPosition,
						};
						return {
							...(cloneAndChange(obj, v => {
								if (Range.isIRange(v)) {
									return Range.lift(v).toString();
								}
								if (Position.isIPosition(v)) {
									return Position.lift(v).toString();
								}
								if (Command.is(v)) {
									return { $commandId: v.id };
								}
								return v;
							}) as object),
							$providerId: c.source.provider.providerId?.toString(),
						};
					}).filter(result => result !== undefined);

					this._log({ sourceId: 'InlineCompletions.fetch', kind: 'end', requestId, durationMs: (Date.now() - startTime.getTime()), error, result, time: Date.now(), didAllProvidersReturn });
					consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): result → ${result}`);
				}

				requestResponseInfo.setRequestUuid(providerResult.contextWithUuid.requestUuid);
				if (producedSuggestion) {
					requestResponseInfo.setHasProducedSuggestion();
					if (suggestions.length > 0 && source.token.isCancellationRequested) {
						suggestions.forEach(s => s.setNotShownReasonIfNotSet('canceled:whileAwaitingOtherProviders'));
					}
				} else {
					if (source.token.isCancellationRequested) {
						requestResponseInfo.setNoSuggestionReasonIfNotSet('canceled:whileFetching');
					} else {
						const completionsQuotaExceeded = this._contextKeyService.getContextKeyValue<boolean>('completionsQuotaExceeded');
						consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): completionsQuotaExceeded → ${completionsQuotaExceeded}`);
						requestResponseInfo.setNoSuggestionReasonIfNotSet(completionsQuotaExceeded ? 'completionsQuotaExceeded' : 'noSuggestion');
					}
				}

				const remainingTimeToWait = context.earliestShownDateTime - Date.now();
				consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): remainingTimeToWait → ${remainingTimeToWait}`);
				if (remainingTimeToWait > 0) {
					await wait(remainingTimeToWait, source.token);
				}

				suggestions.forEach(s => s.addPerformanceMarker('minShowDelayPassed'));

				if (source.token.isCancellationRequested || this._store.isDisposed || this._textModel.getVersionId() !== request.versionId
					|| userJumpedToActiveCompletion.get()  /* In the meantime the user showed interest for the active completion so dont hide it */) {
					const notShownReason =
						source.token.isCancellationRequested ? 'canceled:afterMinShowDelay' :
							this._store.isDisposed ? 'canceled:disposed' :
								this._textModel.getVersionId() !== request.versionId ? 'canceled:documentChanged' :
									userJumpedToActiveCompletion.get() ? 'canceled:userJumped' :
										'unknown';
					suggestions.forEach(s => s.setNotShownReasonIfNotSet(notShownReason));
					return false;
				}

				const endTime = new Date();
				consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): endTime → ${endTime}`);
				this._debounceValue.update(this._textModel, endTime.getTime() - startTime.getTime());

				const cursorPosition = this._cursorPosition.get();
				consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): cursorPosition → ${cursorPosition}`);
				this._updateOperation.clear();
				transaction(tx => {
					/** @description Update completions with provider result */
					const v = this._state.get();

					if (context.selectedSuggestionInfo) {
						this._state.set({
							inlineCompletions: InlineCompletionsState.createEmpty(),
							suggestWidgetInlineCompletions: v.suggestWidgetInlineCompletions.createStateWithAppliedResults(suggestions, request, this._textModel, cursorPosition, activeInlineCompletion),
						}, tx);
					} else {
						this._state.set({
							inlineCompletions: v.inlineCompletions.createStateWithAppliedResults(suggestions, request, this._textModel, cursorPosition, activeInlineCompletion),
							suggestWidgetInlineCompletions: InlineCompletionsState.createEmpty(),
						}, tx);
					}

					v.inlineCompletions.dispose();
					v.suggestWidgetInlineCompletions.dispose();
				});
			} finally {
				store.dispose();
				decreaseLoadingCount();
				this._sendInlineCompletionsRequestTelemetry(requestResponseInfo);
			}

			return true;
		})();

		const updateOperation = new UpdateOperation(request, source, promise);
		consoleObservableLogger.debug(`fetch(providers=${providers},providersLabel=${providersLabel},context=${context},activeInlineCompletion=${activeInlineCompletion},withDebounce=${withDebounce},userJumpedToActiveCompletion=${userJumpedToActiveCompletion},requestInfo=${requestInfo}): updateOperation → ${updateOperation}`);
		this._updateOperation.value = updateOperation;

		return promise;
	}

	public clear(tx: ITransaction): void {
		if (this._store.isDisposed) {
			consoleObservableLogger.debug(`>>> Entering clear(tx=${tx})`);
			consoleObservableLogger.debug(`<<< Exiting clear(tx=${tx})`);
			return;
		}
		this._updateOperation.clear();
		const v = this._state.get();
		this._state.set({
			inlineCompletions: InlineCompletionsState.createEmpty(),
			suggestWidgetInlineCompletions: InlineCompletionsState.createEmpty()
		}, tx);
		v.inlineCompletions.dispose();
		v.suggestWidgetInlineCompletions.dispose();
	}

	public seedInlineCompletionsWithSuggestWidget(): void {
		const inlineCompletions = this.inlineCompletions.get();
		consoleObservableLogger.debug(`seedInlineCompletionsWithSuggestWidget(): inlineCompletions → ${inlineCompletions}`);
		consoleObservableLogger.debug('>>> Entering seedInlineCompletionsWithSuggestWidget()');
		const suggestWidgetInlineCompletions = this.suggestWidgetInlineCompletions.get();
		consoleObservableLogger.debug(`seedInlineCompletionsWithSuggestWidget(): suggestWidgetInlineCompletions → ${suggestWidgetInlineCompletions}`);
		if (!suggestWidgetInlineCompletions) {
			return;
		}
		transaction(tx => {
			/** @description Seed inline completions with (newer) suggest widget inline completions */
			if (!inlineCompletions || (suggestWidgetInlineCompletions.request?.versionId ?? -1) > (inlineCompletions.request?.versionId ?? -1)) {
				inlineCompletions?.dispose();
				const s = this._state.get();
				this._state.set({
					inlineCompletions: suggestWidgetInlineCompletions.clone(),
					suggestWidgetInlineCompletions: InlineCompletionsState.createEmpty(),
				}, tx);
				s.inlineCompletions.dispose();
				s.suggestWidgetInlineCompletions.dispose();
			}
			this.clearSuggestWidgetInlineCompletions(tx);
		});
		consoleObservableLogger.debug('<<< Exiting seedInlineCompletionsWithSuggestWidget()');
	}

	/**
	 * Seeds the inline completions with an external inline completion item.
	 * Used when transplanting a completion from one model to another (cross-file edits).
	 */
	public seedWithCompletion(item: InlineSuggestionItem, tx: ITransaction): void {
		consoleObservableLogger.debug(`>>> Entering seedWithCompletion(item=${item},tx=${tx})`);
		const s = this._state.get();
		this._state.set({
			inlineCompletions: new InlineCompletionsState([item], undefined),
			suggestWidgetInlineCompletions: InlineCompletionsState.createEmpty(),
		}, tx);
		s.inlineCompletions.dispose();
		s.suggestWidgetInlineCompletions.dispose();
		consoleObservableLogger.debug(`<<< Exiting seedWithCompletion(item=${item},tx=${tx})`);
	}

	private _sendInlineCompletionsRequestTelemetry(
		requestResponseInfo: RequestResponseData
	): void {
		if (!this._sendRequestData.get() && !this._contextKeyService.getContextKeyValue<boolean>('isRunningUnificationExperiment')) {
			consoleObservableLogger.debug(`>>> Entering _sendInlineCompletionsRequestTelemetry(requestResponseInfo=${requestResponseInfo})`);
			consoleObservableLogger.debug(`<<< Exiting _sendInlineCompletionsRequestTelemetry(requestResponseInfo=${requestResponseInfo})`);
			return;
		}

		if (requestResponseInfo.requestUuid === undefined || requestResponseInfo.hasProducedSuggestion) {
			return;
		}


		if (!isCompletionsEnabledFromObject(this._completionsEnabled, this._textModel.getLanguageId())) {
			return;
		}

		if (!requestResponseInfo.providers.some(p => isCopilotLikeExtension(p.providerId?.extensionId))) {
			return;
		}

		const emptyEndOfLifeEvent: InlineCompletionEndOfLifeEvent = {
			opportunityId: requestResponseInfo.requestUuid,
			noSuggestionReason: requestResponseInfo.noSuggestionReason ?? 'unknown',
			extensionId: 'vscode-core',
			extensionVersion: '0.0.0',
			groupId: 'empty',
			shown: false,
			skuPlan: requestResponseInfo.requestInfo.sku?.plan,
			skuType: requestResponseInfo.requestInfo.sku?.type,
			editorType: requestResponseInfo.requestInfo.editorType,
			requestReason: requestResponseInfo.requestInfo.reason,
			typingInterval: requestResponseInfo.requestInfo.typingInterval,
			typingIntervalCharacterCount: requestResponseInfo.requestInfo.typingIntervalCharacterCount,
			languageId: requestResponseInfo.requestInfo.languageId,
			selectedSuggestionInfo: !!requestResponseInfo.context.selectedSuggestionInfo,
			availableProviders: requestResponseInfo.providers.map(p => p.providerId?.toString()).filter(isDefined).join(','),
			...forwardToChannelIf(requestResponseInfo.providers.some(p => isCopilotLikeExtension(p.providerId?.extensionId))),
			timeUntilProviderRequest: undefined,
			timeUntilProviderResponse: undefined,
			viewKind: undefined,
			preceeded: undefined,
			superseded: undefined,
			reason: undefined,
			acceptedAlternativeAction: undefined,
			correlationId: undefined,
			shownDuration: undefined,
			shownDurationUncollapsed: undefined,
			timeUntilShown: undefined,
			partiallyAccepted: undefined,
			partiallyAcceptedCountSinceOriginal: undefined,
			partiallyAcceptedRatioSinceOriginal: undefined,
			partiallyAcceptedCharactersSinceOriginal: undefined,
			cursorColumnDistance: undefined,
			cursorLineDistance: undefined,
			lineCountOriginal: undefined,
			lineCountModified: undefined,
			characterCountOriginal: undefined,
			characterCountModified: undefined,
			disjointReplacements: undefined,
			sameShapeReplacements: undefined,
			longDistanceHintVisible: undefined,
			longDistanceHintDistance: undefined,
			isForAnotherDocument: undefined,
			notShownReason: undefined,
			renameCreated: false,
			renameDuration: undefined,
			renameTimedOut: false,
			renameDroppedOtherEdits: undefined,
			renameDroppedRenameEdits: undefined,
			performanceMarkers: undefined,
			editKind: undefined,
		};

		sendInlineCompletionsEndOfLifeTelemetry(this._dataChannelTelemetryService, emptyEndOfLifeEvent);
	}

	public clearSuggestWidgetInlineCompletions(tx: ITransaction): void {
		if (this._updateOperation.value?.request.context.selectedSuggestionInfo) {
			consoleObservableLogger.debug(`>>> Entering clearSuggestWidgetInlineCompletions(tx=${tx})`);
			this._updateOperation.clear();
			consoleObservableLogger.debug(`<<< Exiting clearSuggestWidgetInlineCompletions(tx=${tx})`);
		}
	}

	public cancelUpdate(): void {
		consoleObservableLogger.debug('>>> Entering cancelUpdate()');
		this._updateOperation.clear();
		consoleObservableLogger.debug('<<< Exiting cancelUpdate()');
	}
}

class UpdateRequest {
	constructor(
		public readonly position: Position,
		public readonly context: InlineCompletionContextWithoutUuid,
		public readonly versionId: number,
		public readonly providers: Set<InlineCompletionsProvider>,
	) {
	}

	public satisfies(other: UpdateRequest): boolean {
		return this.position.equals(other.position)
			&& equalsIfDefined(this.context.selectedSuggestionInfo, other.context.selectedSuggestionInfo, thisEqualsC())
			&& (other.context.triggerKind === InlineCompletionTriggerKind.Automatic
				|| this.context.triggerKind === InlineCompletionTriggerKind.Explicit)
			&& this.versionId === other.versionId
			&& isSubset(other.providers, this.providers);
	}

	public get isExplicitRequest() {
		consoleObservableLogger.debug('>>> Entering isExplicitRequest()');
		consoleObservableLogger.debug('<<< Exiting isExplicitRequest()');
		return this.context.triggerKind === InlineCompletionTriggerKind.Explicit;
	}
}

class RequestResponseData {
	public requestUuid: string | undefined;
	public noSuggestionReason: string | undefined;
	public hasProducedSuggestion = false;

	constructor(
		public readonly context: InlineCompletionContextWithoutUuid,
		public readonly requestInfo: InlineSuggestRequestInfo,
		public readonly providers: InlineCompletionsProvider[],
	) { }

	setRequestUuid(uuid: string) {
		consoleObservableLogger.debug(`>>> Entering setRequestUuid(uuid=${uuid})`);
		consoleObservableLogger.debug(`setRequestUuid(uuid=${uuid}): this.requestUuid → ${this.requestUuid}`);
		this.requestUuid = uuid;
	}

	setNoSuggestionReasonIfNotSet(type: string) {
		consoleObservableLogger.debug(`>>> Entering setNoSuggestionReasonIfNotSet(type=${type})`);
		this.noSuggestionReason ??= type;
		consoleObservableLogger.debug(`<<< Exiting setNoSuggestionReasonIfNotSet(type=${type})`);
	}

	setHasProducedSuggestion() {
		consoleObservableLogger.debug('>>> Entering setHasProducedSuggestion()');
		this.hasProducedSuggestion = true;
		consoleObservableLogger.debug('<<< Exiting setHasProducedSuggestion()');
	}
}

function isSubset<T>(set1: Set<T>, set2: Set<T>): boolean {
	return [...set1].every(item => set2.has(item));
}

class UpdateOperation implements IDisposable {
	constructor(
		public readonly request: UpdateRequest,
		public readonly cancellationTokenSource: CancellationTokenSource,
		public readonly promise: Promise<boolean>,
	) {
	}

	dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.cancellationTokenSource.cancel();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

export class InlineCompletionsState extends Disposable {
	public static createEmpty(): InlineCompletionsState {
		consoleObservableLogger.debug('>>> Entering createEmpty()');
		consoleObservableLogger.debug('<<< Exiting createEmpty()');
		return new InlineCompletionsState([], undefined);
	}

	constructor(
		public readonly inlineCompletions: readonly InlineSuggestionItem[],
		public readonly request: UpdateRequest | undefined,
	) {
		super();

		for (const inlineCompletion of this.inlineCompletions) {
			inlineCompletion.addRef();
		}

		this._register({
			dispose: () => {
				for (const inlineCompletion of this.inlineCompletions) {
					inlineCompletion.removeRef();
				}
			}
		});
	}

	private _findById(id: InlineSuggestionIdentity): InlineSuggestionItem | undefined {
		consoleObservableLogger.debug(`>>> Entering _findById(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting _findById(id=${id})`);
		return this.inlineCompletions.find(i => i.identity === id);
	}

	private _findByHash(hash: string): InlineSuggestionItem | undefined {
		return this.inlineCompletions.find(i => i.hash === hash);
	}

	/**
	 * Applies the edit on the state.
	*/
	public createStateWithAppliedEdit(edit: StringEdit, textModel: ITextModel): InlineCompletionsState {
		consoleObservableLogger.debug(`>>> Entering createStateWithAppliedEdit(edit=${edit},textModel=${textModel})`);
		const newInlineCompletions = this.inlineCompletions.map(i => i.withEdit(edit, textModel)).filter(isDefined);
		consoleObservableLogger.debug(`createStateWithAppliedEdit(edit=${edit},textModel=${textModel}): newInlineCompletions → ${newInlineCompletions}`);
		consoleObservableLogger.debug(`<<< Exiting createStateWithAppliedEdit(edit=${edit},textModel=${textModel})`);
		return new InlineCompletionsState(newInlineCompletions, this.request);
	}

	public createStateWithAppliedResults(updatedSuggestions: InlineSuggestionItem[], request: UpdateRequest, textModel: ITextModel, cursorPosition: Position, itemIdToPreserveAtTop: InlineSuggestionIdentity | undefined): InlineCompletionsState {
		let itemToPreserve: InlineSuggestionItem | undefined = undefined;
		if (itemIdToPreserveAtTop) {
			consoleObservableLogger.debug(`>>> Entering createStateWithAppliedResults(updatedSuggestions=${updatedSuggestions},request=${request},textModel=${textModel},cursorPosition=${cursorPosition},itemIdToPreserveAtTop=${itemIdToPreserveAtTop})`);
			const itemToPreserveCandidate = this._findById(itemIdToPreserveAtTop);
			if (itemToPreserveCandidate && itemToPreserveCandidate.canBeReused(textModel, request.position)) {
				consoleObservableLogger.debug(`createStateWithAppliedResults(updatedSuggestions=${updatedSuggestions},request=${request},textModel=${textModel},cursorPosition=${cursorPosition},itemIdToPreserveAtTop=${itemIdToPreserveAtTop}): itemToPreserveCandidate → ${itemToPreserveCandidate}`);
				itemToPreserve = itemToPreserveCandidate;

				const updatedItemToPreserve = updatedSuggestions.find(i => i.hash === itemToPreserveCandidate.hash);
				consoleObservableLogger.debug(`createStateWithAppliedResults(updatedSuggestions=${updatedSuggestions},request=${request},textModel=${textModel},cursorPosition=${cursorPosition},itemIdToPreserveAtTop=${itemIdToPreserveAtTop}): updatedItemToPreserve → ${updatedItemToPreserve}`);
				if (updatedItemToPreserve) {
					updatedSuggestions = moveToFront(updatedItemToPreserve, updatedSuggestions);
				} else {
					updatedSuggestions = [itemToPreserveCandidate, ...updatedSuggestions];
				}
			consoleObservableLogger.debug(`<<< Exiting createStateWithAppliedResults(updatedSuggestions=${updatedSuggestions},request=${request},textModel=${textModel},cursorPosition=${cursorPosition},itemIdToPreserveAtTop=${itemIdToPreserveAtTop})`);
			}
		}

		consoleObservableLogger.debug(`createStateWithAppliedResults(updatedSuggestions=${updatedSuggestions},request=${request},textModel=${textModel},cursorPosition=${cursorPosition},itemIdToPreserveAtTop=${itemIdToPreserveAtTop}): updatedSuggestions → ${updatedSuggestions}`);
		const preferInlineCompletions = itemToPreserve
			// itemToPreserve has precedence
			? !itemToPreserve.isInlineEdit
			// Otherwise: prefer inline completion if there is a visible one
			: updatedSuggestions.some(i => !i.isInlineEdit && i.isVisible(textModel, cursorPosition));

		let updatedItems: InlineSuggestionItem[] = [];
		for (const i of updatedSuggestions) {
			const oldItem = this._findByHash(i.hash);
			consoleObservableLogger.debug(`createStateWithAppliedResults(updatedSuggestions=${updatedSuggestions},request=${request},textModel=${textModel},cursorPosition=${cursorPosition},itemIdToPreserveAtTop=${itemIdToPreserveAtTop}): oldItem → ${oldItem}`);
			let item;
			if (oldItem && oldItem !== i) {
				item = i.withIdentity(oldItem.identity);
				i.setIsPreceeded(oldItem);
				oldItem.setEndOfLifeReason({ kind: InlineCompletionEndOfLifeReasonKind.Ignored, userTypingDisagreed: false, supersededBy: i.getSourceCompletion() });
			} else {
				item = i;
			}
			if (preferInlineCompletions !== item.isInlineEdit) {
				consoleObservableLogger.debug(`createStateWithAppliedResults(updatedSuggestions=${updatedSuggestions},request=${request},textModel=${textModel},cursorPosition=${cursorPosition},itemIdToPreserveAtTop=${itemIdToPreserveAtTop}): item → ${item}`);
				updatedItems.push(item);
			}
		}

		updatedItems.sort(compareBy(i => i.showInlineEditMenu, booleanComparator));
		updatedItems = distinctByKey(updatedItems, i => i.semanticId);

		return new InlineCompletionsState(updatedItems, request);
	}

	public clone(): InlineCompletionsState {
		consoleObservableLogger.debug('>>> Entering clone()');
		consoleObservableLogger.debug('<<< Exiting clone()');
		return new InlineCompletionsState(this.inlineCompletions, this.request);
	}
}

/** Keeps the first item in case of duplicates. */
function distinctByKey<T>(items: T[], key: (item: T) => unknown): T[] {
	const seen = new Set();
	return items.filter(item => {
		const k = key(item);
		if (seen.has(k)) {
			return false;
		}
		seen.add(k);
		return true;
	});
}

function moveToFront<T>(item: T, items: T[]): T[] {
	const index = items.indexOf(item);
	if (index > -1) {
		return [item, ...items.slice(0, index), ...items.slice(index + 1)];
	}
	return items;
}
