consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Token, TokenizationResult, EncodedTokenizationResult, IState } from '../languages.js';
import { LanguageId, FontStyle, ColorId, StandardTokenType, MetadataConsts } from '../encodedTokenAttributes.js';

export const NullState: IState = new class implements IState {
	public clone(): IState {
		consoleObservableLogger.debug('>>> Entering clone()');
		consoleObservableLogger.debug('<<< Exiting clone()');
		return this;
	}
	public equals(other: IState): boolean {
		consoleObservableLogger.debug(`>>> Entering equals(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting equals(other=${other})`);
		return (this === other);
	}
};

export function nullTokenize(languageId: string, state: IState): TokenizationResult {
	consoleObservableLogger.debug(`>>> Entering nullTokenize(languageId=${languageId},state=${state})`);
	consoleObservableLogger.debug(`<<< Exiting nullTokenize(languageId=${languageId},state=${state})`);
	return new TokenizationResult([new Token(0, '', languageId)], state);
}

export function nullTokenizeEncoded(languageId: LanguageId, state: IState | null): EncodedTokenizationResult {
	consoleObservableLogger.debug(`>>> Entering nullTokenizeEncoded(languageId=${languageId},state=${state})`);
	const tokens = new Uint32Array(2);
	tokens[0] = 0;
	tokens[1] = (
		(languageId << MetadataConsts.LANGUAGEID_OFFSET)
		| (StandardTokenType.Other << MetadataConsts.TOKEN_TYPE_OFFSET)
		| (FontStyle.None << MetadataConsts.FONT_STYLE_OFFSET)
		| (ColorId.DefaultForeground << MetadataConsts.FOREGROUND_OFFSET)
		| (ColorId.DefaultBackground << MetadataConsts.BACKGROUND_OFFSET)
	) >>> 0;

	consoleObservableLogger.debug(`<<< Exiting nullTokenizeEncoded(languageId=${languageId},state=${state})`);
	return new EncodedTokenizationResult(tokens, [], state === null ? NullState : state);
}
