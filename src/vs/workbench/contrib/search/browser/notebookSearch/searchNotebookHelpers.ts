consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FindMatch } from '../../../../../editor/common/model.js';
import { IFileMatch, ITextSearchMatch, TextSearchMatch } from '../../../../services/search/common/search.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { INotebookCellMatchNoModel, INotebookFileMatchNoModel, genericCellMatchesToTextSearchMatches, rawCellPrefix } from '../../common/searchNotebookHelpers.js';
import { CellWebviewFindMatch, ICellViewModel } from '../../../notebook/browser/notebookBrowser.js';
import { URI } from '../../../../../base/common/uri.js';

export type INotebookCellMatch = INotebookCellMatchWithModel | INotebookCellMatchNoModel;
export type INotebookFileMatch = INotebookFileMatchWithModel | INotebookFileMatchNoModel;

export function getIDFromINotebookCellMatch(match: INotebookCellMatch): string {
	if (isINotebookCellMatchWithModel(match)) {
		consoleObservableLogger.debug(`>>> Entering getIDFromINotebookCellMatch(match=${match})`);
		consoleObservableLogger.debug(`<<< Exiting getIDFromINotebookCellMatch(match=${match})`);
		return match.cell.id;
	} else {
		return `${rawCellPrefix}${match.index}`;
	}
}
export interface INotebookFileMatchWithModel extends IFileMatch {
	cellResults: INotebookCellMatchWithModel[];
}

export interface INotebookCellMatchWithModel extends INotebookCellMatchNoModel<URI> {
	cell: ICellViewModel;
}

export function isINotebookFileMatchWithModel(object: any): object is INotebookFileMatchWithModel {
	consoleObservableLogger.debug(`>>> Entering isINotebookFileMatchWithModel(object=${object})`);
	consoleObservableLogger.debug(`<<< Exiting isINotebookFileMatchWithModel(object=${object})`);
	return 'cellResults' in object && object.cellResults instanceof Array && object.cellResults.every(isINotebookCellMatchWithModel);
}

export function isINotebookCellMatchWithModel(object: any): object is INotebookCellMatchWithModel {
	consoleObservableLogger.debug(`>>> Entering isINotebookCellMatchWithModel(object=${object})`);
	consoleObservableLogger.debug(`<<< Exiting isINotebookCellMatchWithModel(object=${object})`);
	return 'cell' in object;
}

export function contentMatchesToTextSearchMatches(contentMatches: FindMatch[], cell: ICellViewModel): ITextSearchMatch[] {
	consoleObservableLogger.debug(`>>> Entering contentMatchesToTextSearchMatches(contentMatches=${contentMatches},cell=${cell})`);
	consoleObservableLogger.debug(`<<< Exiting contentMatchesToTextSearchMatches(contentMatches=${contentMatches},cell=${cell})`);
	return genericCellMatchesToTextSearchMatches(
		contentMatches,
		cell.textBuffer
	);
}

export function webviewMatchesToTextSearchMatches(webviewMatches: CellWebviewFindMatch[]): ITextSearchMatch[] {
	consoleObservableLogger.debug(`>>> Entering webviewMatchesToTextSearchMatches(webviewMatches=${webviewMatches})`);
	consoleObservableLogger.debug(`<<< Exiting webviewMatchesToTextSearchMatches(webviewMatches=${webviewMatches})`);
	return webviewMatches
		.map(rawMatch =>
			(rawMatch.searchPreviewInfo) ?
				new TextSearchMatch(
					rawMatch.searchPreviewInfo.line,
					new Range(0, rawMatch.searchPreviewInfo.range.start, 0, rawMatch.searchPreviewInfo.range.end),
					undefined,
					rawMatch.index) : undefined
		).filter((e): e is TextSearchMatch => !!e);
}
