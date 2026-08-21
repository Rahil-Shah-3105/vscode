/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { reset } from '../../dom.js';
import type { IManagedHover } from '../hover/hover.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { getBaseLayerHoverDelegate } from '../hover/hoverDelegate2.js';
import { getDefaultHoverDelegate } from '../hover/hoverDelegateFactory.js';
import { renderLabelWithIcons } from './iconLabels.js';
import { IDisposable } from '../../../common/lifecycle.js';

export class SimpleIconLabel implements IDisposable {

	private hover?: IManagedHover;

	constructor(
		private readonly _container: HTMLElement
	) { }

	set text(text: string) {
		consoleObservableLogger.debug(`>>> Entering text(text=${text})`);
		reset(this._container, ...renderLabelWithIcons(text ?? ''));
		consoleObservableLogger.debug(`<<< Exiting text(text=${text})`);
	}

	set title(title: string) {
		consoleObservableLogger.debug(`>>> Entering title(title=${title})`);
		if (!this.hover && title) {
			this.hover = getBaseLayerHoverDelegate().setupManagedHover(getDefaultHoverDelegate('mouse'), this._container, title);
		} else if (this.hover) {
			this.hover.update(title);
			consoleObservableLogger.debug(`<<< Exiting title(title=${title})`);
		}
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.hover?.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
