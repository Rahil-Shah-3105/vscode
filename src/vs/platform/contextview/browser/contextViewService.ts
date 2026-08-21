consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ContextView, ContextViewDOMPosition, IContextViewProvider } from '../../../base/browser/ui/contextview/contextview.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { ILayoutService } from '../../layout/browser/layoutService.js';
import { IContextViewDelegate, IContextViewService, IOpenContextView } from './contextView.js';
import { getWindow } from '../../../base/browser/dom.js';

export class ContextViewHandler extends Disposable implements IContextViewProvider {

	private openContextView: IOpenContextView | undefined;
	protected readonly contextView: ContextView;

	constructor(
		@ILayoutService private readonly layoutService: ILayoutService
	) {
		super();

		this.contextView = this._register(new ContextView(this.layoutService.mainContainer, ContextViewDOMPosition.ABSOLUTE));

		this.layout();
		this._register(layoutService.onDidLayoutContainer(() => this.layout()));
	}

	// ContextView

	showContextView(delegate: IContextViewDelegate, container?: HTMLElement, shadowRoot?: boolean): IOpenContextView {
		let domPosition: ContextViewDOMPosition;
		if (container) {
			consoleObservableLogger.debug(`>>> Entering showContextView(delegate=${delegate},container=${container},shadowRoot=${shadowRoot})`);
			if (container === this.layoutService.getContainer(getWindow(container))) {
				domPosition = ContextViewDOMPosition.ABSOLUTE;
			} else if (shadowRoot) {
				domPosition = ContextViewDOMPosition.FIXED_SHADOW;
			} else {
				domPosition = ContextViewDOMPosition.FIXED;
			consoleObservableLogger.debug(`<<< Exiting showContextView(delegate=${delegate},container=${container},shadowRoot=${shadowRoot})`);
			}
		} else {
			domPosition = ContextViewDOMPosition.ABSOLUTE;
		}

		this.contextView.setContainer(container ?? this.layoutService.activeContainer, domPosition);

		this.contextView.show(delegate);

		const openContextView: IOpenContextView = {
			close: () => {
				if (this.openContextView === openContextView) {
					this.hideContextView();
				}
			}
		};

		this.openContextView = openContextView;
		consoleObservableLogger.debug(`showContextView(delegate=${delegate},container=${container},shadowRoot=${shadowRoot}): this.openContextView → ${this.openContextView}`);
		return openContextView;
	}

	layout(): void {
		consoleObservableLogger.debug('>>> Entering layout()');
		this.contextView.layout();
		consoleObservableLogger.debug('<<< Exiting layout()');
	}

	hideContextView(data?: unknown): void {
		consoleObservableLogger.debug(`>>> Entering hideContextView(data=${data})`);
		this.contextView.hide(data);
		this.openContextView = undefined;
		consoleObservableLogger.debug(`hideContextView(data=${data}): this.openContextView → ${this.openContextView}`);
	}
}

export class ContextViewService extends ContextViewHandler implements IContextViewService {

	declare readonly _serviceBrand: undefined;

	getContextViewElement(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering getContextViewElement()');
		consoleObservableLogger.debug('<<< Exiting getContextViewElement()');
		return this.contextView.getViewElement();
	}
}
