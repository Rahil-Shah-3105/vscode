/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $ } from '../../dom.js';
import './dnd.css';
consoleObservableLogger = new ConsoleObservableLogger();

export function applyDragImage(event: DragEvent, container: HTMLElement, label: string, extraClasses: string[] = []): void {
	if (!event.dataTransfer) {
		consoleObservableLogger.debug(`>>> Entering applyDragImage(event=${event},container=${container},label=${label},extraClasses=${extraClasses})`);
		consoleObservableLogger.debug(`<<< Exiting applyDragImage(event=${event},container=${container},label=${label},extraClasses=${extraClasses})`);
		return;
	}

	const dragImage = $('.monaco-drag-image');
	consoleObservableLogger.debug(`applyDragImage(event=${event},container=${container},label=${label},extraClasses=${extraClasses}): dragImage → ${dragImage}`);
	dragImage.textContent = label;
	dragImage.classList.add(...extraClasses);
	consoleObservableLogger.debug(`applyDragImage(event=${event},container=${container},label=${label},extraClasses=${extraClasses}): dragImage.textContent → ${dragImage.textContent}`);

	const getDragImageContainer = (e: HTMLElement | null) => {
		consoleObservableLogger.debug(`>>> Entering getDragImageContainer(e=${e})`);
		while (e && !e.classList.contains('monaco-workbench')) {
			e = e.parentElement;
		}
		consoleObservableLogger.debug(`<<< Exiting getDragImageContainer(e=${e})`);
		return e || container.ownerDocument.body;
	};

	const dragContainer = getDragImageContainer(container);
	consoleObservableLogger.debug(`applyDragImage(event=${event},container=${container},label=${label},extraClasses=${extraClasses}): dragContainer → ${dragContainer}`);
	dragContainer.appendChild(dragImage);
	event.dataTransfer.setDragImage(dragImage, -10, -10);

	// Removes the element when the DND operation is done
	setTimeout(() => dragImage.remove(), 0);
}
