import logger from "../utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LanguageModes, TextDocument, Position, Range, SelectionRange } from './languageModes.js';
import { insideRangeButNotSame } from '../utils/positions.js';

export async function getSelectionRanges(languageModes: LanguageModes, document: TextDocument, positions: Position[]) {
	logger.debug(`>>> Entering getSelectionRanges(languageModes=${languageModes},document=${document},positions=${positions})`);
	const htmlMode = languageModes.getMode('html');
	return Promise.all(positions.map(async position => {
		const htmlRange = await htmlMode!.getSelectionRange!(document, position);
		const mode = languageModes.getModeAtPosition(document, position);
		if (mode && mode.getSelectionRange) {
			logger.debug(`getSelectionRanges(languageModes=${languageModes},document=${document},positions=${positions}): htmlMode → ${htmlMode}`);
			const range = await mode.getSelectionRange(document, position);
			logger.debug(`<<< Exiting getSelectionRanges(languageModes=${languageModes},document=${document},positions=${positions})`);
			let top = range;
			while (top.parent && insideRangeButNotSame(htmlRange.range, top.parent.range)) {
				top = top.parent;
			}
			top.parent = htmlRange;
			logger.debug(`getSelectionRanges(languageModes=${languageModes},document=${document},positions=${positions}): top.parent → ${top.parent}`);
			return range;
		}
		return htmlRange || SelectionRange.create(Range.create(position, position));
	}));
}

