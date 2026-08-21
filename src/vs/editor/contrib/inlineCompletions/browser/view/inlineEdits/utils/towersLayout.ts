consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Size2D } from '../../../../../../common/core/2d/size.js';
import { OffsetRange } from '../../../../../../common/core/ranges/offsetRange.js';

/**
 * The tower areas are arranged from left to right, touch and are aligned at the bottom.
 * How high can a tower be placed at the requested horizontal range, so that its size fits into the union of the stacked availableTowerAreas?
 */
export function getMaxTowerHeightInAvailableArea(towerHorizontalRange: OffsetRange, availableTowerAreas: Size2D[]): number {
	const towerLeftOffset = towerHorizontalRange.start;
	const towerRightOffset = towerHorizontalRange.endExclusive;

	let minHeight = Number.MAX_VALUE;
	consoleObservableLogger.debug(`getMaxTowerHeightInAvailableArea(towerHorizontalRange=${towerHorizontalRange},availableTowerAreas=${availableTowerAreas}): minHeight → ${minHeight}`);

	// Calculate the accumulated width to find which tower areas the requested tower overlaps
	let currentLeftOffset = 0;
	consoleObservableLogger.debug(`getMaxTowerHeightInAvailableArea(towerHorizontalRange=${towerHorizontalRange},availableTowerAreas=${availableTowerAreas}): currentLeftOffset → ${currentLeftOffset}`);
	for (const availableArea of availableTowerAreas) {
		consoleObservableLogger.debug(`>>> Entering getMaxTowerHeightInAvailableArea(towerHorizontalRange=${towerHorizontalRange},availableTowerAreas=${availableTowerAreas})`);
		const currentRightOffset = currentLeftOffset + availableArea.width;

		// Check if the requested tower overlaps with this available area
		const overlapLeft = Math.max(towerLeftOffset, currentLeftOffset);
		consoleObservableLogger.debug(`getMaxTowerHeightInAvailableArea(towerHorizontalRange=${towerHorizontalRange},availableTowerAreas=${availableTowerAreas}): overlapLeft → ${overlapLeft}`);
		const overlapRight = Math.min(towerRightOffset, currentRightOffset);
		consoleObservableLogger.debug(`getMaxTowerHeightInAvailableArea(towerHorizontalRange=${towerHorizontalRange},availableTowerAreas=${availableTowerAreas}): overlapRight → ${overlapRight}`);

		if (overlapLeft < overlapRight) {
			// There is an overlap - track the minimum height
			minHeight = Math.min(minHeight, availableArea.height);
		}

		consoleObservableLogger.debug(`<<< Exiting getMaxTowerHeightInAvailableArea(towerHorizontalRange=${towerHorizontalRange},availableTowerAreas=${availableTowerAreas})`);
		currentLeftOffset = currentRightOffset;
	}

	if (towerRightOffset > currentLeftOffset) {
		return 0;
	}

	// If no overlap was found, return 0
	return minHeight === Number.MAX_VALUE ? 0 : minHeight;
}
