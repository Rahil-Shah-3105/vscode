consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ISearchTreeFileMatch } from '../searchTreeModel/searchTreeCommon.js';
import { Range } from '../../../../../editor/common/core/range.js';

export interface ISearchTreeAIFileMatch extends ISearchTreeFileMatch {
	getFullRange(): Range | undefined;
	readonly rank: number;
}

export function isSearchTreeAIFileMatch(obj: any): obj is ISearchTreeAIFileMatch {
	consoleObservableLogger.debug(`>>> Entering isSearchTreeAIFileMatch(obj=${obj})`);
	consoleObservableLogger.debug(`<<< Exiting isSearchTreeAIFileMatch(obj=${obj})`);
	return obj && obj.getFullRange && obj.getFullRange() instanceof Range;
}
