consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CallbackIterable, compareBy } from '../../../../base/common/arrays.js';
import { Emitter } from '../../../../base/common/event.js';
import { Disposable, DisposableStore, IDisposable, IReference, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { IPosition, Position } from '../../core/position.js';
import { Range } from '../../core/range.js';
import { ILanguageConfigurationService, LanguageConfigurationServiceChangeEvent } from '../../languages/languageConfigurationRegistry.js';
import { ignoreBracketsInToken } from '../../languages/supports.js';
import { LanguageBracketsConfiguration } from '../../languages/supports/languageBracketsConfiguration.js';
import { BracketsUtils, RichEditBracket, RichEditBrackets } from '../../languages/supports/richEditBrackets.js';
import { BracketPairsTree } from './bracketPairsTree/bracketPairsTree.js';
import { TextModel } from '../textModel.js';
import { BracketInfo, BracketPairInfo, BracketPairWithMinIndentationInfo, IBracketPairsTextModelPart, IFoundBracket } from '../../textModelBracketPairs.js';
import { IModelContentChangedEvent, IModelLanguageChangedEvent, IModelOptionsChangedEvent, IModelTokensChangedEvent } from '../../textModelEvents.js';
import { LineTokens } from '../../tokens/lineTokens.js';

export class BracketPairsTextModelPart extends Disposable implements IBracketPairsTextModelPart {
	private readonly bracketPairsTree = this._register(new MutableDisposable<IReference<BracketPairsTree>>());

	private readonly onDidChangeEmitter = this._register(new Emitter<void>());
	public readonly onDidChange = this.onDidChangeEmitter.event;

	private get canBuildAST() {
		consoleObservableLogger.debug('>>> Entering canBuildAST()');
		const maxSupportedDocumentLength = /* max lines */ 50_000 * /* average column count */ 100;
		consoleObservableLogger.debug('<<< Exiting canBuildAST()');
		return this.textModel.getValueLength() <= maxSupportedDocumentLength;
	}

	private bracketsRequested = false;

	public constructor(
		private readonly textModel: TextModel,
		private readonly languageConfigurationService: ILanguageConfigurationService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(textModel=${textModel},languageConfigurationService=${languageConfigurationService})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(textModel=${textModel},languageConfigurationService=${languageConfigurationService})`);
	}

	//#region TextModel events

	public handleLanguageConfigurationServiceChange(e: LanguageConfigurationServiceChangeEvent): void {
		if (!e.languageId || this.bracketPairsTree.value?.object.didLanguageChange(e.languageId)) {
			consoleObservableLogger.debug(`>>> Entering handleLanguageConfigurationServiceChange(e=${e})`);
			this.bracketPairsTree.clear();
			this.updateBracketPairsTree();
			consoleObservableLogger.debug(`<<< Exiting handleLanguageConfigurationServiceChange(e=${e})`);
		}
	}

	public handleDidChangeOptions(e: IModelOptionsChangedEvent): void {
		consoleObservableLogger.debug(`>>> Entering handleDidChangeOptions(e=${e})`);
		this.bracketPairsTree.clear();
		this.updateBracketPairsTree();
		consoleObservableLogger.debug(`<<< Exiting handleDidChangeOptions(e=${e})`);
	}

	public handleDidChangeLanguage(e: IModelLanguageChangedEvent): void {
		consoleObservableLogger.debug(`>>> Entering handleDidChangeLanguage(e=${e})`);
		this.bracketPairsTree.clear();
		this.updateBracketPairsTree();
		consoleObservableLogger.debug(`<<< Exiting handleDidChangeLanguage(e=${e})`);
	}

	public handleDidChangeContent(change: IModelContentChangedEvent) {
		consoleObservableLogger.debug(`>>> Entering handleDidChangeContent(change=${change})`);
		this.bracketPairsTree.value?.object.handleContentChanged(change);
		consoleObservableLogger.debug(`<<< Exiting handleDidChangeContent(change=${change})`);
	}

	public handleDidChangeBackgroundTokenizationState(): void {
		consoleObservableLogger.debug('>>> Entering handleDidChangeBackgroundTokenizationState()');
		this.bracketPairsTree.value?.object.handleDidChangeBackgroundTokenizationState();
		consoleObservableLogger.debug('<<< Exiting handleDidChangeBackgroundTokenizationState()');
	}

	public handleDidChangeTokens(e: IModelTokensChangedEvent): void {
		consoleObservableLogger.debug(`>>> Entering handleDidChangeTokens(e=${e})`);
		this.bracketPairsTree.value?.object.handleDidChangeTokens(e);
		consoleObservableLogger.debug(`<<< Exiting handleDidChangeTokens(e=${e})`);
	}

	//#endregion

	private updateBracketPairsTree() {
		consoleObservableLogger.debug('>>> Entering updateBracketPairsTree()');
		if (this.bracketsRequested && this.canBuildAST) {
			if (!this.bracketPairsTree.value) {
				const store = new DisposableStore();

				this.bracketPairsTree.value = createDisposableRef(
					store.add(
						new BracketPairsTree(this.textModel, (languageId) => {
							return this.languageConfigurationService.getLanguageConfiguration(languageId);
						})
					),
					store
				);
				store.add(this.bracketPairsTree.value.object.onDidChange(e => this.onDidChangeEmitter.fire(e)));
				this.onDidChangeEmitter.fire();
			}
		} else {
			if (this.bracketPairsTree.value) {
				this.bracketPairsTree.clear();
				// Important: Don't call fire if there was no change!
				this.onDidChangeEmitter.fire();
				consoleObservableLogger.debug('<<< Exiting updateBracketPairsTree()');
			}
		}
	}

	/**
	 * Returns all bracket pairs that intersect the given range.
	 * The result is sorted by the start position.
	*/
	public getBracketPairsInRange(range: Range): CallbackIterable<BracketPairInfo> {
		consoleObservableLogger.debug(`>>> Entering getBracketPairsInRange(range=${range})`);
		this.bracketsRequested = true;
		this.updateBracketPairsTree();
		consoleObservableLogger.debug(`getBracketPairsInRange(range=${range}): this.bracketsRequested → ${this.bracketsRequested}`);
		return this.bracketPairsTree.value?.object.getBracketPairsInRange(range, false) || CallbackIterable.empty;
	}

	public getBracketPairsInRangeWithMinIndentation(range: Range): CallbackIterable<BracketPairWithMinIndentationInfo> {
		consoleObservableLogger.debug(`>>> Entering getBracketPairsInRangeWithMinIndentation(range=${range})`);
		this.bracketsRequested = true;
		this.updateBracketPairsTree();
		consoleObservableLogger.debug(`getBracketPairsInRangeWithMinIndentation(range=${range}): this.bracketsRequested → ${this.bracketsRequested}`);
		return this.bracketPairsTree.value?.object.getBracketPairsInRange(range, true) || CallbackIterable.empty;
	}

	public getBracketsInRange(range: Range, onlyColorizedBrackets: boolean = false): CallbackIterable<BracketInfo> {
		consoleObservableLogger.debug(`>>> Entering getBracketsInRange(range=${range},onlyColorizedBrackets=${onlyColorizedBrackets})`);
		this.bracketsRequested = true;
		this.updateBracketPairsTree();
		consoleObservableLogger.debug(`getBracketsInRange(range=${range},onlyColorizedBrackets=${onlyColorizedBrackets}): this.bracketsRequested → ${this.bracketsRequested}`);
		return this.bracketPairsTree.value?.object.getBracketsInRange(range, onlyColorizedBrackets) || CallbackIterable.empty;
	}

	public findMatchingBracketUp(_bracket: string, _position: IPosition, maxDuration?: number): Range | null {
		const position = this.textModel.validatePosition(_position);
		consoleObservableLogger.debug(`findMatchingBracketUp(_bracket=${_bracket},_position=${_position},maxDuration=${maxDuration}): position → ${position}`);
		const languageId = this.textModel.getLanguageIdAtPosition(position.lineNumber, position.column);
		consoleObservableLogger.debug(`findMatchingBracketUp(_bracket=${_bracket},_position=${_position},maxDuration=${maxDuration}): languageId → ${languageId}`);

		if (this.canBuildAST) {
			consoleObservableLogger.debug(`>>> Entering findMatchingBracketUp(_bracket=${_bracket},_position=${_position},maxDuration=${maxDuration})`);
			const closingBracketInfo = this.languageConfigurationService
				.getLanguageConfiguration(languageId)
				.bracketsNew.getClosingBracketInfo(_bracket);

			consoleObservableLogger.debug(`findMatchingBracketUp(_bracket=${_bracket},_position=${_position},maxDuration=${maxDuration}): closingBracketInfo → ${closingBracketInfo}`);
			if (!closingBracketInfo) {
				return null;
			}

			const bracketPair = this.getBracketPairsInRange(Range.fromPositions(_position, _position)).findLast((b) =>
				closingBracketInfo.closes(b.openingBracketInfo)
			);

			consoleObservableLogger.debug(`findMatchingBracketUp(_bracket=${_bracket},_position=${_position},maxDuration=${maxDuration}): bracketPair → ${bracketPair}`);
			if (bracketPair) {
				return bracketPair.openingBracketRange;
			}
			consoleObservableLogger.debug(`<<< Exiting findMatchingBracketUp(_bracket=${_bracket},_position=${_position},maxDuration=${maxDuration})`);
			return null;
		} else {
			// Fallback to old bracket matching code:
			const bracket = _bracket.toLowerCase();
			consoleObservableLogger.debug(`findMatchingBracketUp(_bracket=${_bracket},_position=${_position},maxDuration=${maxDuration}): bracket → ${bracket}`);

			const bracketsSupport = this.languageConfigurationService.getLanguageConfiguration(languageId).brackets;
			consoleObservableLogger.debug(`findMatchingBracketUp(_bracket=${_bracket},_position=${_position},maxDuration=${maxDuration}): bracketsSupport → ${bracketsSupport}`);

			if (!bracketsSupport) {
				return null;
			}

			const data = bracketsSupport.textIsBracket[bracket];
			consoleObservableLogger.debug(`findMatchingBracketUp(_bracket=${_bracket},_position=${_position},maxDuration=${maxDuration}): data → ${data}`);

			if (!data) {
				return null;
			}

			return stripBracketSearchCanceled(this._findMatchingBracketUp(data, position, createTimeBasedContinueBracketSearchPredicate(maxDuration)));
		}
	}

	public matchBracket(position: IPosition, maxDuration?: number): [Range, Range] | null {
		if (this.canBuildAST) {
			consoleObservableLogger.debug(`>>> Entering matchBracket(position=${position},maxDuration=${maxDuration})`);
			const bracketPair =
				this.getBracketPairsInRange(
					Range.fromPositions(position, position)
				).filter(
					(item) =>
						item.closingBracketRange !== undefined &&
						(item.openingBracketRange.containsPosition(position) ||
							item.closingBracketRange.containsPosition(position))
				).findLastMaxBy(
					compareBy(
						(item) =>
							item.openingBracketRange.containsPosition(position)
								? item.openingBracketRange
								: item.closingBracketRange,
						Range.compareRangesUsingStarts
					)
				);
			if (bracketPair) {
				return [bracketPair.openingBracketRange, bracketPair.closingBracketRange!];
			}
			consoleObservableLogger.debug(`<<< Exiting matchBracket(position=${position},maxDuration=${maxDuration})`);
			return null;
		} else {
			// Fallback to old bracket matching code:
			const continueSearchPredicate = createTimeBasedContinueBracketSearchPredicate(maxDuration);
			consoleObservableLogger.debug(`matchBracket(position=${position},maxDuration=${maxDuration}): continueSearchPredicate → ${continueSearchPredicate}`);
			return this._matchBracket(this.textModel.validatePosition(position), continueSearchPredicate);
		}
	}

	private _establishBracketSearchOffsets(position: Position, lineTokens: LineTokens, modeBrackets: RichEditBrackets, tokenIndex: number) {
		const tokenCount = lineTokens.getCount();
		const currentLanguageId = lineTokens.getLanguageId(tokenIndex);

		// limit search to not go before `maxBracketLength`
		let searchStartOffset = Math.max(0, position.column - 1 - modeBrackets.maxBracketLength);
		for (let i = tokenIndex - 1; i >= 0; i--) {
			const tokenEndOffset = lineTokens.getEndOffset(i);
			if (tokenEndOffset <= searchStartOffset) {
				break;
			}
			if (ignoreBracketsInToken(lineTokens.getStandardTokenType(i)) || lineTokens.getLanguageId(i) !== currentLanguageId) {
				searchStartOffset = tokenEndOffset;
				break;
			}
		}

		// limit search to not go after `maxBracketLength`
		let searchEndOffset = Math.min(lineTokens.getLineContent().length, position.column - 1 + modeBrackets.maxBracketLength);
		for (let i = tokenIndex + 1; i < tokenCount; i++) {
			const tokenStartOffset = lineTokens.getStartOffset(i);
			if (tokenStartOffset >= searchEndOffset) {
				break;
			}
			if (ignoreBracketsInToken(lineTokens.getStandardTokenType(i)) || lineTokens.getLanguageId(i) !== currentLanguageId) {
				searchEndOffset = tokenStartOffset;
				break;
			}
		}

		return { searchStartOffset, searchEndOffset };
	}

	private _matchBracket(position: Position, continueSearchPredicate: ContinueBracketSearchPredicate): [Range, Range] | null {
		const lineNumber = position.lineNumber;
		const lineTokens = this.textModel.tokenization.getLineTokens(lineNumber);
		const lineText = this.textModel.getLineContent(lineNumber);
		consoleObservableLogger.debug(`_matchBracket(position=${position},continueSearchPredicate=${continueSearchPredicate}): lineText → ${lineText}`);

		const tokenIndex = lineTokens.findTokenIndexAtOffset(position.column - 1);
		if (tokenIndex < 0) {
			consoleObservableLogger.debug(`>>> Entering _matchBracket(position=${position},continueSearchPredicate=${continueSearchPredicate})`);
			consoleObservableLogger.debug(`<<< Exiting _matchBracket(position=${position},continueSearchPredicate=${continueSearchPredicate})`);
			return null;
		}
		const currentModeBrackets = this.languageConfigurationService.getLanguageConfiguration(lineTokens.getLanguageId(tokenIndex)).brackets;
		consoleObservableLogger.debug(`_matchBracket(position=${position},continueSearchPredicate=${continueSearchPredicate}): currentModeBrackets → ${currentModeBrackets}`);

		// check that the token is not to be ignored
		if (currentModeBrackets && !ignoreBracketsInToken(lineTokens.getStandardTokenType(tokenIndex))) {

			let { searchStartOffset, searchEndOffset } = this._establishBracketSearchOffsets(position, lineTokens, currentModeBrackets, tokenIndex);

			// it might be the case that [currentTokenStart -> currentTokenEnd] contains multiple brackets
			// `bestResult` will contain the most right-side result
			let bestResult: [Range, Range] | null = null;
			while (true) {
				const foundBracket = BracketsUtils.findNextBracketInRange(currentModeBrackets.forwardRegex, lineNumber, lineText, searchStartOffset, searchEndOffset);
				if (!foundBracket) {
					// there are no more brackets in this text
					break;
				}

				// check that we didn't hit a bracket too far away from position
				if (foundBracket.startColumn <= position.column && position.column <= foundBracket.endColumn) {
					const foundBracketText = lineText.substring(foundBracket.startColumn - 1, foundBracket.endColumn - 1).toLowerCase();
					const r = this._matchFoundBracket(foundBracket, currentModeBrackets.textIsBracket[foundBracketText], currentModeBrackets.textIsOpenBracket[foundBracketText], continueSearchPredicate);
					if (r) {
						if (r instanceof BracketSearchCanceled) {
							return null;
						}
						bestResult = r;
					}
				}

				searchStartOffset = foundBracket.endColumn - 1;
			}

			if (bestResult) {
				return bestResult;
			}
		}

		// If position is in between two tokens, try also looking in the previous token
		if (tokenIndex > 0 && lineTokens.getStartOffset(tokenIndex) === position.column - 1) {
			const prevTokenIndex = tokenIndex - 1;
			const prevModeBrackets = this.languageConfigurationService.getLanguageConfiguration(lineTokens.getLanguageId(prevTokenIndex)).brackets;
			consoleObservableLogger.debug(`_matchBracket(position=${position},continueSearchPredicate=${continueSearchPredicate}): prevModeBrackets → ${prevModeBrackets}`);

			// check that previous token is not to be ignored
			if (prevModeBrackets && !ignoreBracketsInToken(lineTokens.getStandardTokenType(prevTokenIndex))) {

				const { searchStartOffset, searchEndOffset } = this._establishBracketSearchOffsets(position, lineTokens, prevModeBrackets, prevTokenIndex);

				const foundBracket = BracketsUtils.findPrevBracketInRange(prevModeBrackets.reversedRegex, lineNumber, lineText, searchStartOffset, searchEndOffset);
				consoleObservableLogger.debug(`_matchBracket(position=${position},continueSearchPredicate=${continueSearchPredicate}): foundBracket → ${foundBracket}`);

				// check that we didn't hit a bracket too far away from position
				if (foundBracket && foundBracket.startColumn <= position.column && position.column <= foundBracket.endColumn) {
					const foundBracketText = lineText.substring(foundBracket.startColumn - 1, foundBracket.endColumn - 1).toLowerCase();
					consoleObservableLogger.debug(`_matchBracket(position=${position},continueSearchPredicate=${continueSearchPredicate}): foundBracketText → ${foundBracketText}`);
					const r = this._matchFoundBracket(foundBracket, prevModeBrackets.textIsBracket[foundBracketText], prevModeBrackets.textIsOpenBracket[foundBracketText], continueSearchPredicate);
					if (r) {
						if (r instanceof BracketSearchCanceled) {
							return null;
						}
						return r;
					}
				}
			}
		}

		return null;
	}

	private _matchFoundBracket(foundBracket: Range, data: RichEditBracket, isOpen: boolean, continueSearchPredicate: ContinueBracketSearchPredicate): [Range, Range] | null | BracketSearchCanceled {
		if (!data) {
			consoleObservableLogger.debug(`>>> Entering _matchFoundBracket(foundBracket=${foundBracket},data=${data},isOpen=${isOpen},continueSearchPredicate=${continueSearchPredicate})`);
			consoleObservableLogger.debug(`<<< Exiting _matchFoundBracket(foundBracket=${foundBracket},data=${data},isOpen=${isOpen},continueSearchPredicate=${continueSearchPredicate})`);
			return null;
		}

		const matched = (
			isOpen
				? this._findMatchingBracketDown(data, foundBracket.getEndPosition(), continueSearchPredicate)
				: this._findMatchingBracketUp(data, foundBracket.getStartPosition(), continueSearchPredicate)
		);

		if (!matched) {
			return null;
		}

		if (matched instanceof BracketSearchCanceled) {
			return matched;
		}

		return [foundBracket, matched];
	}

	private _findMatchingBracketUp(bracket: RichEditBracket, position: Position, continueSearchPredicate: ContinueBracketSearchPredicate): Range | null | BracketSearchCanceled {
		// console.log('_findMatchingBracketUp: ', 'bracket: ', JSON.stringify(bracket), 'startPosition: ', String(position));
		consoleObservableLogger.debug(`>>> Entering _findMatchingBracketUp(bracket=${bracket},position=${position},continueSearchPredicate=${continueSearchPredicate})`);

		const languageId = bracket.languageId;
		const reversedBracketRegex = bracket.reversedRegex;
		let count = -1;

		let totalCallCount = 0;
		const searchPrevMatchingBracketInRange = (lineNumber: number, lineText: string, searchStartOffset: number, searchEndOffset: number): Range | null | BracketSearchCanceled => {
			consoleObservableLogger.debug(`>>> Entering searchPrevMatchingBracketInRange(lineNumber=${lineNumber},lineText=${lineText},searchStartOffset=${searchStartOffset},searchEndOffset=${searchEndOffset})`);
			while (true) {
				if (continueSearchPredicate && (++totalCallCount) % 100 === 0 && !continueSearchPredicate()) {
					return BracketSearchCanceled.INSTANCE;
				}
				const r = BracketsUtils.findPrevBracketInRange(reversedBracketRegex, lineNumber, lineText, searchStartOffset, searchEndOffset);
				consoleObservableLogger.debug(`searchPrevMatchingBracketInRange(lineNumber=${lineNumber},lineText=${lineText},searchStartOffset=${searchStartOffset},searchEndOffset=${searchEndOffset}): r → ${r}`);
				if (!r) {
					break;
				}

				const hitText = lineText.substring(r.startColumn - 1, r.endColumn - 1).toLowerCase();
				consoleObservableLogger.debug(`searchPrevMatchingBracketInRange(lineNumber=${lineNumber},lineText=${lineText},searchStartOffset=${searchStartOffset},searchEndOffset=${searchEndOffset}): hitText → ${hitText}`);
				if (bracket.isOpen(hitText)) {
					count++;
				} else if (bracket.isClose(hitText)) {
					count--;
				}

				if (count === 0) {
					return r;
				}

				searchEndOffset = r.startColumn - 1;
			}

			consoleObservableLogger.debug(`<<< Exiting searchPrevMatchingBracketInRange(lineNumber=${lineNumber},lineText=${lineText},searchStartOffset=${searchStartOffset},searchEndOffset=${searchEndOffset})`);
			return null;
		};

		for (let lineNumber = position.lineNumber; lineNumber >= 1; lineNumber--) {
			const lineTokens = this.textModel.tokenization.getLineTokens(lineNumber);
			const tokenCount = lineTokens.getCount();
			const lineText = this.textModel.getLineContent(lineNumber);

			let tokenIndex = tokenCount - 1;
			let searchStartOffset = lineText.length;
			let searchEndOffset = lineText.length;
			if (lineNumber === position.lineNumber) {
				tokenIndex = lineTokens.findTokenIndexAtOffset(position.column - 1);
				searchStartOffset = position.column - 1;
				searchEndOffset = position.column - 1;
			}

			let prevSearchInToken = true;
			for (; tokenIndex >= 0; tokenIndex--) {
				const searchInToken = (lineTokens.getLanguageId(tokenIndex) === languageId && !ignoreBracketsInToken(lineTokens.getStandardTokenType(tokenIndex)));

				if (searchInToken) {
					// this token should be searched
					if (prevSearchInToken) {
						// the previous token should be searched, simply extend searchStartOffset
						searchStartOffset = lineTokens.getStartOffset(tokenIndex);
					} else {
						// the previous token should not be searched
						searchStartOffset = lineTokens.getStartOffset(tokenIndex);
						searchEndOffset = lineTokens.getEndOffset(tokenIndex);
					}
				} else {
					// this token should not be searched
					if (prevSearchInToken && searchStartOffset !== searchEndOffset) {
						const r = searchPrevMatchingBracketInRange(lineNumber, lineText, searchStartOffset, searchEndOffset);
						if (r) {
							return r;
						}
					}
				}

				prevSearchInToken = searchInToken;
			}

			if (prevSearchInToken && searchStartOffset !== searchEndOffset) {
				const r = searchPrevMatchingBracketInRange(lineNumber, lineText, searchStartOffset, searchEndOffset);
				if (r) {
					return r;
				}
			}
		}

		consoleObservableLogger.debug(`<<< Exiting _findMatchingBracketUp(bracket=${bracket},position=${position},continueSearchPredicate=${continueSearchPredicate})`);
		return null;
	}

	private _findMatchingBracketDown(bracket: RichEditBracket, position: Position, continueSearchPredicate: ContinueBracketSearchPredicate): Range | null | BracketSearchCanceled {
		// console.log('_findMatchingBracketDown: ', 'bracket: ', JSON.stringify(bracket), 'startPosition: ', String(position));
		consoleObservableLogger.debug(`>>> Entering _findMatchingBracketDown(bracket=${bracket},position=${position},continueSearchPredicate=${continueSearchPredicate})`);

		const languageId = bracket.languageId;
		const bracketRegex = bracket.forwardRegex;
		let count = 1;

		let totalCallCount = 0;
		const searchNextMatchingBracketInRange = (lineNumber: number, lineText: string, searchStartOffset: number, searchEndOffset: number): Range | null | BracketSearchCanceled => {
			consoleObservableLogger.debug(`>>> Entering searchNextMatchingBracketInRange(lineNumber=${lineNumber},lineText=${lineText},searchStartOffset=${searchStartOffset},searchEndOffset=${searchEndOffset})`);
			while (true) {
				if (continueSearchPredicate && (++totalCallCount) % 100 === 0 && !continueSearchPredicate()) {
					return BracketSearchCanceled.INSTANCE;
				}
				const r = BracketsUtils.findNextBracketInRange(bracketRegex, lineNumber, lineText, searchStartOffset, searchEndOffset);
				consoleObservableLogger.debug(`searchNextMatchingBracketInRange(lineNumber=${lineNumber},lineText=${lineText},searchStartOffset=${searchStartOffset},searchEndOffset=${searchEndOffset}): r → ${r}`);
				if (!r) {
					break;
				}

				const hitText = lineText.substring(r.startColumn - 1, r.endColumn - 1).toLowerCase();
				consoleObservableLogger.debug(`searchNextMatchingBracketInRange(lineNumber=${lineNumber},lineText=${lineText},searchStartOffset=${searchStartOffset},searchEndOffset=${searchEndOffset}): hitText → ${hitText}`);
				if (bracket.isOpen(hitText)) {
					count++;
				} else if (bracket.isClose(hitText)) {
					count--;
				}

				if (count === 0) {
					return r;
				}

				searchStartOffset = r.endColumn - 1;
			}

			consoleObservableLogger.debug(`<<< Exiting searchNextMatchingBracketInRange(lineNumber=${lineNumber},lineText=${lineText},searchStartOffset=${searchStartOffset},searchEndOffset=${searchEndOffset})`);
			return null;
		};

		const lineCount = this.textModel.getLineCount();
		for (let lineNumber = position.lineNumber; lineNumber <= lineCount; lineNumber++) {
			const lineTokens = this.textModel.tokenization.getLineTokens(lineNumber);
			const tokenCount = lineTokens.getCount();
			const lineText = this.textModel.getLineContent(lineNumber);

			let tokenIndex = 0;
			let searchStartOffset = 0;
			let searchEndOffset = 0;
			if (lineNumber === position.lineNumber) {
				tokenIndex = lineTokens.findTokenIndexAtOffset(position.column - 1);
				searchStartOffset = position.column - 1;
				searchEndOffset = position.column - 1;
			}

			let prevSearchInToken = true;
			for (; tokenIndex < tokenCount; tokenIndex++) {
				const searchInToken = (lineTokens.getLanguageId(tokenIndex) === languageId && !ignoreBracketsInToken(lineTokens.getStandardTokenType(tokenIndex)));

				if (searchInToken) {
					// this token should be searched
					if (prevSearchInToken) {
						// the previous token should be searched, simply extend searchEndOffset
						searchEndOffset = lineTokens.getEndOffset(tokenIndex);
					} else {
						// the previous token should not be searched
						searchStartOffset = lineTokens.getStartOffset(tokenIndex);
						searchEndOffset = lineTokens.getEndOffset(tokenIndex);
					}
				} else {
					// this token should not be searched
					if (prevSearchInToken && searchStartOffset !== searchEndOffset) {
						const r = searchNextMatchingBracketInRange(lineNumber, lineText, searchStartOffset, searchEndOffset);
						if (r) {
							return r;
						}
					}
				}

				prevSearchInToken = searchInToken;
			}

			if (prevSearchInToken && searchStartOffset !== searchEndOffset) {
				const r = searchNextMatchingBracketInRange(lineNumber, lineText, searchStartOffset, searchEndOffset);
				if (r) {
					return r;
				}
			}
		}

		consoleObservableLogger.debug(`<<< Exiting _findMatchingBracketDown(bracket=${bracket},position=${position},continueSearchPredicate=${continueSearchPredicate})`);
		return null;
	}

	public findPrevBracket(_position: IPosition): IFoundBracket | null {
		const position = this.textModel.validatePosition(_position);
		consoleObservableLogger.debug(`findPrevBracket(_position=${_position}): position → ${position}`);

		if (this.canBuildAST) {
			consoleObservableLogger.debug(`>>> Entering findPrevBracket(_position=${_position})`);
			this.bracketsRequested = true;
			this.updateBracketPairsTree();
			consoleObservableLogger.debug(`findPrevBracket(_position=${_position}): this.bracketsRequested → ${this.bracketsRequested}`);
			consoleObservableLogger.debug(`<<< Exiting findPrevBracket(_position=${_position})`);
			return this.bracketPairsTree.value?.object.getFirstBracketBefore(position) || null;
		}

		let languageId: string | null = null;
		let modeBrackets: RichEditBrackets | null = null;
		let bracketConfig: LanguageBracketsConfiguration | null = null;
		for (let lineNumber = position.lineNumber; lineNumber >= 1; lineNumber--) {
			const lineTokens = this.textModel.tokenization.getLineTokens(lineNumber);
			const tokenCount = lineTokens.getCount();
			const lineText = this.textModel.getLineContent(lineNumber);
			consoleObservableLogger.debug(`findPrevBracket(_position=${_position}): lineText → ${lineText}`);

			let tokenIndex = tokenCount - 1;
			let searchStartOffset = lineText.length;
			consoleObservableLogger.debug(`findPrevBracket(_position=${_position}): searchStartOffset → ${searchStartOffset}`);
			let searchEndOffset = lineText.length;
			consoleObservableLogger.debug(`findPrevBracket(_position=${_position}): searchEndOffset → ${searchEndOffset}`);
			if (lineNumber === position.lineNumber) {
				tokenIndex = lineTokens.findTokenIndexAtOffset(position.column - 1);
				searchStartOffset = position.column - 1;
				searchEndOffset = position.column - 1;
				const tokenLanguageId = lineTokens.getLanguageId(tokenIndex);
				if (languageId !== tokenLanguageId) {
					languageId = tokenLanguageId;
					modeBrackets = this.languageConfigurationService.getLanguageConfiguration(languageId).brackets;
					bracketConfig = this.languageConfigurationService.getLanguageConfiguration(languageId).bracketsNew;
				}
			}

			let prevSearchInToken = true;
			for (; tokenIndex >= 0; tokenIndex--) {
				const tokenLanguageId = lineTokens.getLanguageId(tokenIndex);

				if (languageId !== tokenLanguageId) {
					// language id change!
					if (modeBrackets && bracketConfig && prevSearchInToken && searchStartOffset !== searchEndOffset) {
						const r = BracketsUtils.findPrevBracketInRange(modeBrackets.reversedRegex, lineNumber, lineText, searchStartOffset, searchEndOffset);
						if (r) {
							return this._toFoundBracket(bracketConfig, r);
						}
						prevSearchInToken = false;
					}
					languageId = tokenLanguageId;
					modeBrackets = this.languageConfigurationService.getLanguageConfiguration(languageId).brackets;
					bracketConfig = this.languageConfigurationService.getLanguageConfiguration(languageId).bracketsNew;
				}

				const searchInToken = (!!modeBrackets && !ignoreBracketsInToken(lineTokens.getStandardTokenType(tokenIndex)));

				if (searchInToken) {
					// this token should be searched
					if (prevSearchInToken) {
						// the previous token should be searched, simply extend searchStartOffset
						searchStartOffset = lineTokens.getStartOffset(tokenIndex);
					} else {
						// the previous token should not be searched
						searchStartOffset = lineTokens.getStartOffset(tokenIndex);
						searchEndOffset = lineTokens.getEndOffset(tokenIndex);
					}
				} else {
					// this token should not be searched
					if (bracketConfig && modeBrackets && prevSearchInToken && searchStartOffset !== searchEndOffset) {
						const r = BracketsUtils.findPrevBracketInRange(modeBrackets.reversedRegex, lineNumber, lineText, searchStartOffset, searchEndOffset);
						if (r) {
							return this._toFoundBracket(bracketConfig, r);
						}
					}
				}

				prevSearchInToken = searchInToken;
			}

			if (bracketConfig && modeBrackets && prevSearchInToken && searchStartOffset !== searchEndOffset) {
				const r = BracketsUtils.findPrevBracketInRange(modeBrackets.reversedRegex, lineNumber, lineText, searchStartOffset, searchEndOffset);
				if (r) {
					return this._toFoundBracket(bracketConfig, r);
				}
			}
		}

		consoleObservableLogger.debug(`findPrevBracket(_position=${_position}): r → ${r}`);
		return null;
	}

	public findNextBracket(_position: IPosition): IFoundBracket | null {
		const position = this.textModel.validatePosition(_position);
		consoleObservableLogger.debug(`findNextBracket(_position=${_position}): position → ${position}`);

		if (this.canBuildAST) {
			consoleObservableLogger.debug(`>>> Entering findNextBracket(_position=${_position})`);
			this.bracketsRequested = true;
			this.updateBracketPairsTree();
			consoleObservableLogger.debug(`findNextBracket(_position=${_position}): this.bracketsRequested → ${this.bracketsRequested}`);
			consoleObservableLogger.debug(`<<< Exiting findNextBracket(_position=${_position})`);
			return this.bracketPairsTree.value?.object.getFirstBracketAfter(position) || null;
		}

		const lineCount = this.textModel.getLineCount();
		consoleObservableLogger.debug(`findNextBracket(_position=${_position}): lineCount → ${lineCount}`);

		let languageId: string | null = null;
		let modeBrackets: RichEditBrackets | null = null;
		let bracketConfig: LanguageBracketsConfiguration | null = null;
		for (let lineNumber = position.lineNumber; lineNumber <= lineCount; lineNumber++) {
			const lineTokens = this.textModel.tokenization.getLineTokens(lineNumber);
			const tokenCount = lineTokens.getCount();
			const lineText = this.textModel.getLineContent(lineNumber);
			consoleObservableLogger.debug(`findNextBracket(_position=${_position}): lineText → ${lineText}`);

			let tokenIndex = 0;
			let searchStartOffset = 0;
			consoleObservableLogger.debug(`findNextBracket(_position=${_position}): searchStartOffset → ${searchStartOffset}`);
			let searchEndOffset = 0;
			consoleObservableLogger.debug(`findNextBracket(_position=${_position}): searchEndOffset → ${searchEndOffset}`);
			if (lineNumber === position.lineNumber) {
				tokenIndex = lineTokens.findTokenIndexAtOffset(position.column - 1);
				searchStartOffset = position.column - 1;
				searchEndOffset = position.column - 1;
				const tokenLanguageId = lineTokens.getLanguageId(tokenIndex);
				if (languageId !== tokenLanguageId) {
					languageId = tokenLanguageId;
					modeBrackets = this.languageConfigurationService.getLanguageConfiguration(languageId).brackets;
					bracketConfig = this.languageConfigurationService.getLanguageConfiguration(languageId).bracketsNew;
				}
			}

			let prevSearchInToken = true;
			for (; tokenIndex < tokenCount; tokenIndex++) {
				const tokenLanguageId = lineTokens.getLanguageId(tokenIndex);

				if (languageId !== tokenLanguageId) {
					// language id change!
					if (bracketConfig && modeBrackets && prevSearchInToken && searchStartOffset !== searchEndOffset) {
						const r = BracketsUtils.findNextBracketInRange(modeBrackets.forwardRegex, lineNumber, lineText, searchStartOffset, searchEndOffset);
						if (r) {
							return this._toFoundBracket(bracketConfig, r);
						}
						prevSearchInToken = false;
					}
					languageId = tokenLanguageId;
					modeBrackets = this.languageConfigurationService.getLanguageConfiguration(languageId).brackets;
					bracketConfig = this.languageConfigurationService.getLanguageConfiguration(languageId).bracketsNew;
				}

				const searchInToken = (!!modeBrackets && !ignoreBracketsInToken(lineTokens.getStandardTokenType(tokenIndex)));
				if (searchInToken) {
					// this token should be searched
					if (prevSearchInToken) {
						// the previous token should be searched, simply extend searchEndOffset
						searchEndOffset = lineTokens.getEndOffset(tokenIndex);
					} else {
						// the previous token should not be searched
						searchStartOffset = lineTokens.getStartOffset(tokenIndex);
						searchEndOffset = lineTokens.getEndOffset(tokenIndex);
					}
				} else {
					// this token should not be searched
					if (bracketConfig && modeBrackets && prevSearchInToken && searchStartOffset !== searchEndOffset) {
						const r = BracketsUtils.findNextBracketInRange(modeBrackets.forwardRegex, lineNumber, lineText, searchStartOffset, searchEndOffset);
						if (r) {
							return this._toFoundBracket(bracketConfig, r);
						}
					}
				}

				prevSearchInToken = searchInToken;
			}

			if (bracketConfig && modeBrackets && prevSearchInToken && searchStartOffset !== searchEndOffset) {
				const r = BracketsUtils.findNextBracketInRange(modeBrackets.forwardRegex, lineNumber, lineText, searchStartOffset, searchEndOffset);
				if (r) {
					return this._toFoundBracket(bracketConfig, r);
				}
			}
		}

		consoleObservableLogger.debug(`findNextBracket(_position=${_position}): r → ${r}`);
		return null;
	}

	public findEnclosingBrackets(_position: IPosition, maxDuration?: number): [Range, Range] | null {
		const position = this.textModel.validatePosition(_position);
		consoleObservableLogger.debug(`findEnclosingBrackets(_position=${_position},maxDuration=${maxDuration}): position → ${position}`);

		if (this.canBuildAST) {
			consoleObservableLogger.debug(`>>> Entering findEnclosingBrackets(_position=${_position},maxDuration=${maxDuration})`);
			const range = Range.fromPositions(position);
			const bracketPair =
				this.getBracketPairsInRange(Range.fromPositions(position, position)).findLast(
					(item) => item.closingBracketRange !== undefined && item.range.strictContainsRange(range)
				);
			if (bracketPair) {
				consoleObservableLogger.debug(`findEnclosingBrackets(_position=${_position},maxDuration=${maxDuration}): range → ${range}`);
				return [bracketPair.openingBracketRange, bracketPair.closingBracketRange!];
			}
			consoleObservableLogger.debug(`<<< Exiting findEnclosingBrackets(_position=${_position},maxDuration=${maxDuration})`);
			return null;
		}

		const continueSearchPredicate = createTimeBasedContinueBracketSearchPredicate(maxDuration);
		consoleObservableLogger.debug(`findEnclosingBrackets(_position=${_position},maxDuration=${maxDuration}): continueSearchPredicate → ${continueSearchPredicate}`);
		const lineCount = this.textModel.getLineCount();
		consoleObservableLogger.debug(`findEnclosingBrackets(_position=${_position},maxDuration=${maxDuration}): lineCount → ${lineCount}`);
		const savedCounts = new Map<string, number[]>();
		consoleObservableLogger.debug(`findEnclosingBrackets(_position=${_position},maxDuration=${maxDuration}): savedCounts → ${savedCounts}`);

		let counts: number[] = [];
		const resetCounts = (languageId: string, modeBrackets: RichEditBrackets | null) => {
			consoleObservableLogger.debug(`>>> Entering resetCounts(languageId=${languageId},modeBrackets=${modeBrackets})`);
			if (!savedCounts.has(languageId)) {
				const tmp = [];
				for (let i = 0, len = modeBrackets ? modeBrackets.brackets.length : 0; i < len; i++) {
					tmp[i] = 0;
				}
				savedCounts.set(languageId, tmp);
			}
			counts = savedCounts.get(languageId)!;
			consoleObservableLogger.debug(`<<< Exiting resetCounts(languageId=${languageId},modeBrackets=${modeBrackets})`);
		};

		let totalCallCount = 0;
		const searchInRange = (modeBrackets: RichEditBrackets, lineNumber: number, lineText: string, searchStartOffset: number, searchEndOffset: number): [Range, Range] | null | BracketSearchCanceled => {
			consoleObservableLogger.debug(`>>> Entering searchInRange(modeBrackets=${modeBrackets},lineNumber=${lineNumber},lineText=${lineText},searchStartOffset=${searchStartOffset},searchEndOffset=${searchEndOffset})`);
			while (true) {
				if (continueSearchPredicate && (++totalCallCount) % 100 === 0 && !continueSearchPredicate()) {
					return BracketSearchCanceled.INSTANCE;
				}
				const r = BracketsUtils.findNextBracketInRange(modeBrackets.forwardRegex, lineNumber, lineText, searchStartOffset, searchEndOffset);
				consoleObservableLogger.debug(`searchInRange(modeBrackets=${modeBrackets},lineNumber=${lineNumber},lineText=${lineText},searchStartOffset=${searchStartOffset},searchEndOffset=${searchEndOffset}): r → ${r}`);
				if (!r) {
					break;
				}

				const hitText = lineText.substring(r.startColumn - 1, r.endColumn - 1).toLowerCase();
				consoleObservableLogger.debug(`searchInRange(modeBrackets=${modeBrackets},lineNumber=${lineNumber},lineText=${lineText},searchStartOffset=${searchStartOffset},searchEndOffset=${searchEndOffset}): hitText → ${hitText}`);
				const bracket = modeBrackets.textIsBracket[hitText];
				if (bracket) {
					if (bracket.isOpen(hitText)) {
						counts[bracket.index]++;
					} else if (bracket.isClose(hitText)) {
						counts[bracket.index]--;
					}

					if (counts[bracket.index] === -1) {
						return this._matchFoundBracket(r, bracket, false, continueSearchPredicate);
					}
				}

				searchStartOffset = r.endColumn - 1;
			}
			consoleObservableLogger.debug(`<<< Exiting searchInRange(modeBrackets=${modeBrackets},lineNumber=${lineNumber},lineText=${lineText},searchStartOffset=${searchStartOffset},searchEndOffset=${searchEndOffset})`);
			return null;
		};

		let languageId: string | null = null;
		let modeBrackets: RichEditBrackets | null = null;
		for (let lineNumber = position.lineNumber; lineNumber <= lineCount; lineNumber++) {
			const lineTokens = this.textModel.tokenization.getLineTokens(lineNumber);
			const tokenCount = lineTokens.getCount();
			const lineText = this.textModel.getLineContent(lineNumber);
			consoleObservableLogger.debug(`findEnclosingBrackets(_position=${_position},maxDuration=${maxDuration}): lineText → ${lineText}`);

			let tokenIndex = 0;
			let searchStartOffset = 0;
			consoleObservableLogger.debug(`findEnclosingBrackets(_position=${_position},maxDuration=${maxDuration}): searchStartOffset → ${searchStartOffset}`);
			let searchEndOffset = 0;
			consoleObservableLogger.debug(`findEnclosingBrackets(_position=${_position},maxDuration=${maxDuration}): searchEndOffset → ${searchEndOffset}`);
			if (lineNumber === position.lineNumber) {
				tokenIndex = lineTokens.findTokenIndexAtOffset(position.column - 1);
				searchStartOffset = position.column - 1;
				searchEndOffset = position.column - 1;
				const tokenLanguageId = lineTokens.getLanguageId(tokenIndex);
				if (languageId !== tokenLanguageId) {
					languageId = tokenLanguageId;
					modeBrackets = this.languageConfigurationService.getLanguageConfiguration(languageId).brackets;
					resetCounts(languageId, modeBrackets);
				}
			}

			let prevSearchInToken = true;
			for (; tokenIndex < tokenCount; tokenIndex++) {
				const tokenLanguageId = lineTokens.getLanguageId(tokenIndex);

				if (languageId !== tokenLanguageId) {
					// language id change!
					if (modeBrackets && prevSearchInToken && searchStartOffset !== searchEndOffset) {
						const r = searchInRange(modeBrackets, lineNumber, lineText, searchStartOffset, searchEndOffset);
						if (r) {
							return stripBracketSearchCanceled(r);
						}
						prevSearchInToken = false;
					}
					languageId = tokenLanguageId;
					modeBrackets = this.languageConfigurationService.getLanguageConfiguration(languageId).brackets;
					resetCounts(languageId, modeBrackets);
				}

				const searchInToken = (!!modeBrackets && !ignoreBracketsInToken(lineTokens.getStandardTokenType(tokenIndex)));
				if (searchInToken) {
					// this token should be searched
					if (prevSearchInToken) {
						// the previous token should be searched, simply extend searchEndOffset
						searchEndOffset = lineTokens.getEndOffset(tokenIndex);
					} else {
						// the previous token should not be searched
						searchStartOffset = lineTokens.getStartOffset(tokenIndex);
						searchEndOffset = lineTokens.getEndOffset(tokenIndex);
					}
				} else {
					// this token should not be searched
					if (modeBrackets && prevSearchInToken && searchStartOffset !== searchEndOffset) {
						const r = searchInRange(modeBrackets, lineNumber, lineText, searchStartOffset, searchEndOffset);
						if (r) {
							return stripBracketSearchCanceled(r);
						}
					}
				}

				prevSearchInToken = searchInToken;
			}

			if (modeBrackets && prevSearchInToken && searchStartOffset !== searchEndOffset) {
				const r = searchInRange(modeBrackets, lineNumber, lineText, searchStartOffset, searchEndOffset);
				if (r) {
					return stripBracketSearchCanceled(r);
				}
			}
		}

		consoleObservableLogger.debug(`findEnclosingBrackets(_position=${_position},maxDuration=${maxDuration}): r → ${r}`);
		return null;
	}

	private _toFoundBracket(bracketConfig: LanguageBracketsConfiguration, r: Range): IFoundBracket | null {
		if (!r) {
			consoleObservableLogger.debug(`>>> Entering _toFoundBracket(bracketConfig=${bracketConfig},r=${r})`);
			consoleObservableLogger.debug(`<<< Exiting _toFoundBracket(bracketConfig=${bracketConfig},r=${r})`);
			return null;
		}

		let text = this.textModel.getValueInRange(r);
		consoleObservableLogger.debug(`_toFoundBracket(bracketConfig=${bracketConfig},r=${r}): text → ${text}`);
		text = text.toLowerCase();

		const bracketInfo = bracketConfig.getBracketInfo(text);
		consoleObservableLogger.debug(`_toFoundBracket(bracketConfig=${bracketConfig},r=${r}): bracketInfo → ${bracketInfo}`);
		if (!bracketInfo) {
			return null;
		}

		return {
			range: r,
			bracketInfo
		};
	}
}

function createDisposableRef<T>(object: T, disposable?: IDisposable): IReference<T> {
	return {
		object,
		dispose: () => disposable?.dispose(),
	};
}

type ContinueBracketSearchPredicate = (() => boolean);

function createTimeBasedContinueBracketSearchPredicate(maxDuration: number | undefined): ContinueBracketSearchPredicate {
	if (typeof maxDuration === 'undefined') {
		consoleObservableLogger.debug(`>>> Entering createTimeBasedContinueBracketSearchPredicate(maxDuration=${maxDuration})`);
		consoleObservableLogger.debug(`<<< Exiting createTimeBasedContinueBracketSearchPredicate(maxDuration=${maxDuration})`);
		return () => true;
	} else {
		const startTime = Date.now();
		return () => {
			return (Date.now() - startTime <= maxDuration);
		};
	}
}

class BracketSearchCanceled {
	public static INSTANCE = new BracketSearchCanceled();
	_searchCanceledBrand = undefined;
	private constructor() { }
}

function stripBracketSearchCanceled<T>(result: T | null | BracketSearchCanceled): T | null {
	if (result instanceof BracketSearchCanceled) {
		return null;
	}
	return result;
}
