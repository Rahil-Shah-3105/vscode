consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ITextModel } from '../../../../../../editor/common/model.js';
import { ISequenceValue } from '../promptFileParser.js';

const isSimpleNameRegex = /^[\w\/\.-]+$/;

export function formatArrayValue(name: string, quotePreference?: QuotePreference) {
	consoleObservableLogger.debug(`>>> Entering formatArrayValue(name=${name},quotePreference=${quotePreference})`);
	switch (quotePreference) {
		case '\'':
			return `'${name}'`;
		case '"':
	consoleObservableLogger.debug(`<<< Exiting formatArrayValue(name=${name},quotePreference=${quotePreference})`);
			return `"${name}"`;
	}
	return isSimpleNameRegex.test(name) ? name : `'${name}'`;
}

export type QuotePreference = '\'' | '\"' | '';

export function getQuotePreference(arrayValue: ISequenceValue, model: ITextModel): QuotePreference {
	const firstStringItem = arrayValue.items.find(item => item.type === 'scalar' && isSimpleNameRegex.test(item.value));
	consoleObservableLogger.debug(`getQuotePreference(arrayValue=${arrayValue},model=${model}): firstStringItem → ${firstStringItem}`);
	const firstChar = firstStringItem ? model.getValueInRange(firstStringItem.range).charAt(0) : undefined;
	if (firstChar === `'` || firstChar === `"`) {
		consoleObservableLogger.debug(`>>> Entering getQuotePreference(arrayValue=${arrayValue},model=${model})`);
		return firstChar;
	}
	return '';
}
