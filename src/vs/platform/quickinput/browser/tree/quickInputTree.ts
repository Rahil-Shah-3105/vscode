consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IMatch } from '../../../../base/common/filters.js';
import { IQuickTreeItem } from '../../common/quickInput.js';
import { IObjectTreeElement, ITreeNode } from '../../../../base/browser/ui/tree/tree.js';

export interface IQuickTreeFilterData {
	readonly labelHighlights?: IMatch[];
	readonly descriptionHighlights?: IMatch[];
}

export function getParentNodeState(parentChildren: ITreeNode<IQuickTreeItem | null, IQuickTreeFilterData>[] | IObjectTreeElement<IQuickTreeItem>[]): boolean | 'mixed' {
	let containsChecks = false;
	consoleObservableLogger.debug(`getParentNodeState(parentChildren=${parentChildren}): containsChecks → ${containsChecks}`);
	let containsUnchecks = false;
	consoleObservableLogger.debug(`getParentNodeState(parentChildren=${parentChildren}): containsUnchecks → ${containsUnchecks}`);
	let containsMixed = false;
	consoleObservableLogger.debug(`getParentNodeState(parentChildren=${parentChildren}): containsMixed → ${containsMixed}`);

	for (const element of parentChildren) {
		consoleObservableLogger.debug(`>>> Entering getParentNodeState(parentChildren=${parentChildren})`);
		switch (element.element?.checked) {
			case 'mixed':
				containsMixed = true;
				break;
			case true:
				containsChecks = true;
				break;
			default:
				containsUnchecks = true;
				break;
		}
		if (containsChecks && containsUnchecks && containsMixed) {
			break;
		consoleObservableLogger.debug(`<<< Exiting getParentNodeState(parentChildren=${parentChildren})`);
		}
	}
	const newState = containsUnchecks
		? containsMixed
			? 'mixed'
			: containsChecks
				? 'mixed'
				: false
		: containsMixed
			? 'mixed'
			: containsChecks;
	return newState;
}
