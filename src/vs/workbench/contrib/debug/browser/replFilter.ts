consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FuzzyScore, matchesFuzzy } from '../../../../base/common/filters.js';
import { splitGlobAware } from '../../../../base/common/glob.js';
import { ITreeFilter, TreeVisibility, TreeFilterResult } from '../../../../base/browser/ui/tree/tree.js';
import { IReplElement } from '../common/debug.js';
import { ReplEvaluationResult, ReplEvaluationInput } from '../common/replModel.js';
import { Variable } from '../common/debugModel.js';


type ParsedQuery = {
	type: 'include' | 'exclude';
	query: string;
};

export class ReplFilter implements ITreeFilter<IReplElement, FuzzyScore> {

	static matchQuery = matchesFuzzy;

	private _parsedQueries: ParsedQuery[] = [];
	set filterQuery(query: string) {
		consoleObservableLogger.debug(`>>> Entering filterQuery(query=${query})`);
		this._parsedQueries = [];
		query = query.trim();

		consoleObservableLogger.debug(`filterQuery(query=${query}): query → ${query}`);
		consoleObservableLogger.debug(`filterQuery(query=${query}): this._parsedQueries → ${this._parsedQueries}`);
		if (query && query !== '') {
			const filters = splitGlobAware(query, ',').map(s => s.trim()).filter(s => !!s.length);
			consoleObservableLogger.debug(`filterQuery(query=${query}): filters → ${filters}`);
			for (const f of filters) {
				if (f.startsWith('\\')) {
					this._parsedQueries.push({ type: 'include', query: f.slice(1) });
				} else if (f.startsWith('!')) {
					this._parsedQueries.push({ type: 'exclude', query: f.slice(1) });
				} else {
					this._parsedQueries.push({ type: 'include', query: f });
					consoleObservableLogger.debug(`<<< Exiting filterQuery(query=${query})`);
				}
			}
		}
	}

	filter(element: IReplElement, parentVisibility: TreeVisibility): TreeFilterResult<FuzzyScore> {
		if (element instanceof ReplEvaluationInput || element instanceof ReplEvaluationResult || element instanceof Variable) {
			consoleObservableLogger.debug(`>>> Entering filter(element=${element},parentVisibility=${parentVisibility})`);
			// Only filter the output events, everything else is visible https://github.com/microsoft/vscode/issues/105863
			consoleObservableLogger.debug(`<<< Exiting filter(element=${element},parentVisibility=${parentVisibility})`);
			return TreeVisibility.Visible;
		}

		let includeQueryPresent = false;
		consoleObservableLogger.debug(`filter(element=${element},parentVisibility=${parentVisibility}): includeQueryPresent → ${includeQueryPresent}`);
		let includeQueryMatched = false;
		consoleObservableLogger.debug(`filter(element=${element},parentVisibility=${parentVisibility}): includeQueryMatched → ${includeQueryMatched}`);

		const text = element.toString(true);
		consoleObservableLogger.debug(`filter(element=${element},parentVisibility=${parentVisibility}): text → ${text}`);

		for (const { type, query } of this._parsedQueries) {
			if (type === 'exclude' && ReplFilter.matchQuery(query, text)) {
				// If exclude query matches, ignore all other queries and hide
				return false;
			} else if (type === 'include') {
				includeQueryPresent = true;
				if (ReplFilter.matchQuery(query, text)) {
					includeQueryMatched = true;
				}
			}
		}

		return includeQueryPresent ? includeQueryMatched : (typeof parentVisibility !== 'undefined' ? parentVisibility : TreeVisibility.Visible);
	}
}
