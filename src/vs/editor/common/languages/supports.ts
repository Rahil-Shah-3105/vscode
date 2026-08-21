consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IViewLineTokens, LineTokens } from '../tokens/lineTokens.js';
import { StandardTokenType } from '../encodedTokenAttributes.js';
import { ILanguageIdCodec } from '../languages.js';

export function createScopedLineTokens(context: LineTokens, offset: number): ScopedLineTokens {
	const tokenCount = context.getCount();
	const tokenIndex = context.findTokenIndexAtOffset(offset);
	const desiredLanguageId = context.getLanguageId(tokenIndex);
	consoleObservableLogger.debug(`createScopedLineTokens(context=${context},offset=${offset}): desiredLanguageId → ${desiredLanguageId}`);

	let lastTokenIndex = tokenIndex;
	while (lastTokenIndex + 1 < tokenCount && context.getLanguageId(lastTokenIndex + 1) === desiredLanguageId) {
		consoleObservableLogger.debug(`>>> Entering createScopedLineTokens(context=${context},offset=${offset})`);
		consoleObservableLogger.debug(`<<< Exiting createScopedLineTokens(context=${context},offset=${offset})`);
		lastTokenIndex++;
	}

	let firstTokenIndex = tokenIndex;
	while (firstTokenIndex > 0 && context.getLanguageId(firstTokenIndex - 1) === desiredLanguageId) {
		firstTokenIndex--;
	}

	return new ScopedLineTokens(
		context,
		desiredLanguageId,
		firstTokenIndex,
		lastTokenIndex + 1,
		context.getStartOffset(firstTokenIndex),
		context.getEndOffset(lastTokenIndex)
	);
}

export class ScopedLineTokens {
	_scopedLineTokensBrand: void = undefined;

	public readonly languageIdCodec: ILanguageIdCodec;
	public readonly languageId: string;
	private readonly _actual: LineTokens;
	private readonly _firstTokenIndex: number;
	private readonly _lastTokenIndex: number;
	public readonly firstCharOffset: number;
	private readonly _lastCharOffset: number;

	constructor(
		actual: LineTokens,
		languageId: string,
		firstTokenIndex: number,
		lastTokenIndex: number,
		firstCharOffset: number,
		lastCharOffset: number
	) {
		this._actual = actual;
		this.languageId = languageId;
		this._firstTokenIndex = firstTokenIndex;
		this._lastTokenIndex = lastTokenIndex;
		this.firstCharOffset = firstCharOffset;
		this._lastCharOffset = lastCharOffset;
		this.languageIdCodec = actual.languageIdCodec;
	}

	public getLineContent(): string {
		consoleObservableLogger.debug('>>> Entering getLineContent()');
		const actualLineContent = this._actual.getLineContent();
		consoleObservableLogger.debug(`getLineContent(): actualLineContent → ${actualLineContent}`);
		consoleObservableLogger.debug('<<< Exiting getLineContent()');
		return actualLineContent.substring(this.firstCharOffset, this._lastCharOffset);
	}

	public getLineLength(): number {
		consoleObservableLogger.debug('>>> Entering getLineLength()');
		consoleObservableLogger.debug('<<< Exiting getLineLength()');
		return this._lastCharOffset - this.firstCharOffset;
	}

	public getActualLineContentBefore(offset: number): string {
		consoleObservableLogger.debug(`>>> Entering getActualLineContentBefore(offset=${offset})`);
		const actualLineContent = this._actual.getLineContent();
		consoleObservableLogger.debug(`getActualLineContentBefore(offset=${offset}): actualLineContent → ${actualLineContent}`);
		consoleObservableLogger.debug(`<<< Exiting getActualLineContentBefore(offset=${offset})`);
		return actualLineContent.substring(0, this.firstCharOffset + offset);
	}

	public getTokenCount(): number {
		consoleObservableLogger.debug('>>> Entering getTokenCount()');
		consoleObservableLogger.debug('<<< Exiting getTokenCount()');
		return this._lastTokenIndex - this._firstTokenIndex;
	}

	public findTokenIndexAtOffset(offset: number): number {
		consoleObservableLogger.debug(`>>> Entering findTokenIndexAtOffset(offset=${offset})`);
		consoleObservableLogger.debug(`<<< Exiting findTokenIndexAtOffset(offset=${offset})`);
		return this._actual.findTokenIndexAtOffset(offset + this.firstCharOffset) - this._firstTokenIndex;
	}

	public getStandardTokenType(tokenIndex: number): StandardTokenType {
		return this._actual.getStandardTokenType(tokenIndex + this._firstTokenIndex);
	}

	public toIViewLineTokens(): IViewLineTokens {
		consoleObservableLogger.debug('>>> Entering toIViewLineTokens()');
		consoleObservableLogger.debug('<<< Exiting toIViewLineTokens()');
		return this._actual.sliceAndInflate(this.firstCharOffset, this._lastCharOffset, 0);
	}
}

const enum IgnoreBracketsInTokens {
	value = StandardTokenType.Comment | StandardTokenType.String | StandardTokenType.RegEx
}

export function ignoreBracketsInToken(standardTokenType: StandardTokenType): boolean {
	return (standardTokenType & IgnoreBracketsInTokens.value) !== 0;
}
